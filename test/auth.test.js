// Unit tests for server/auth.js: hashing, password rules, lockout, sessions and resets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, passwordProblem, normalizeEmail, LoginThrottle, Accounts, AuthError, SESSION_IDLE_MS, RESET_TTL_MS } from '../server/auth.js';
import { makeEmptyUser } from '../shared/demo.js';

const fakeStore = () => ({ db: { users: {}, sessions: {}, shares: {}, waitlist: [] } });
let n = 0;
const makeUser = (name) => makeEmptyUser(`u${++n}`, name);
const GOOD = 'correct horse battery';

test('scrypt hashes: salted, self-describing, verifiable, constant format', async () => {
  const a = await hashPassword(GOOD), b = await hashPassword(GOOD);
  assert.match(a, /^scrypt\$15\$8\$1\$[\w-]+\$[\w-]+$/);
  assert.notEqual(a, b, 'each hash has its own salt');
  assert.deepEqual(await verifyPassword(GOOD, a), { ok: true, rehash: false });
  assert.equal((await verifyPassword('correct horse batterz', a)).ok, false);
  assert.equal((await verifyPassword(GOOD, 'garbage')).ok, false);
  assert.equal((await verifyPassword(GOOD, null)).ok, false);
});

test('passwords are Unicode-normalised (same password typed differently still matches)', async () => {
  const h = await hashPassword('café au lait 42');
  assert.equal((await verifyPassword('café au lait 42', h)).ok, true);
});

test('weaker stored parameters are flagged for re-hashing', async () => {
  const { scryptSync, randomBytes } = await import('node:crypto');
  const salt = randomBytes(16);
  const old = `scrypt$14$8$1$${salt.toString('base64url')}$${scryptSync(GOOD, salt, 32, { N: 2 ** 14, r: 8, p: 1 }).toString('base64url')}`;
  assert.deepEqual(await verifyPassword(GOOD, old), { ok: true, rehash: true });
});

test('password rules', () => {
  assert.match(passwordProblem('short'), /at least 10/);
  assert.match(passwordProblem('x'.repeat(129) + 'y'), /at most 128/);
  assert.match(passwordProblem('Password123'), /too common/);
  assert.match(passwordProblem('aaaaaaaaaaaa'), /too easy/);
  assert.match(passwordProblem('maya.lindqvist2026', { email: 'maya.lindqvist@uni.de' }), /email/);
  assert.match(passwordProblem('i am Annika forever', { name: 'Annika' }), /name/);
  assert.equal(passwordProblem(GOOD, { email: 'ada@example.com', name: 'Ada' }), null);
  assert.equal(passwordProblem(undefined) !== null, true);
});

test('emails are normalised and validated', () => {
  assert.equal(normalizeEmail('  Ada@Example.COM '), 'ada@example.com');
  for (const bad of ['', 'ada', 'ada@', '@x.de', 'a b@x.de', null, `${'a'.repeat(250)}@x.de`]) assert.equal(normalizeEmail(bad), null, String(bad));
});

test('throttle locks an email after 5 failures and backs off', () => {
  const t = new LoginThrottle();
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) t.fail('a@x.de', t0 + i);
  assert.equal(t.lockedFor('a@x.de', t0 + 10), 0);
  t.fail('a@x.de', t0 + 10);
  assert.ok(t.lockedFor('a@x.de', t0 + 11) > 14 * 60000);
  assert.equal(t.lockedFor('a@x.de', t0 + 16 * 60000), 0, 'lock ends');
  for (let i = 0; i < 5; i++) t.fail('a@x.de', t0 + 16 * 60000 + i);
  assert.ok(t.lockedFor('a@x.de', t0 + 16 * 60000 + 10) > 29 * 60000, 'second lock is longer');
  t.success('a@x.de');
  assert.equal(t.lockedFor('a@x.de', t0 + 16 * 60000 + 10), 0);
});

test('register, login, wrong password, duplicate email', async () => {
  const acc = new Accounts(fakeStore());
  const r = await acc.register({ email: 'Ada@Example.com', password: GOOD, name: 'Ada' }, { makeUser });
  assert.equal(r.user.account.email, 'ada@example.com');
  assert.ok(acc.session(r.token));
  await assert.rejects(acc.register({ email: 'ada@example.com', password: GOOD }, { makeUser }), (e) => e instanceof AuthError && e.status === 409);
  await assert.rejects(acc.register({ email: 'bob@example.com', password: 'short' }, { makeUser }), (e) => e.status === 400);
  const ok = await acc.login({ email: 'ADA@example.com', password: GOOD });
  assert.equal(ok.user.id, r.user.id);
  await assert.rejects(acc.login({ email: 'ada@example.com', password: 'wrong password!' }), (e) => e.status === 401 && e.message === 'Email or password is incorrect');
  await assert.rejects(acc.login({ email: 'nobody@example.com', password: GOOD }), (e) => e.status === 401 && e.message === 'Email or password is incorrect');
  await assert.rejects(acc.login({ email: 'ada@example.com', password: { $ne: 1 } }), (e) => e.status === 401);
});

test('unknown and known emails take a similar time to reject', async () => {
  const acc = new Accounts(fakeStore());
  await acc.register({ email: 'ada@example.com', password: GOOD }, { makeUser });
  const time = async (email) => { const t = process.hrtime.bigint(); await acc.login({ email, password: 'wrong password!' }).catch(() => {}); return Number(process.hrtime.bigint() - t) / 1e6; };
  await time('warm@example.com');
  const known = await time('ada@example.com'), unknown = await time('nobody@example.com');
  assert.ok(unknown > known * 0.4 && unknown < known * 2.5, `known ${known.toFixed(1)} ms vs unknown ${unknown.toFixed(1)} ms`);
});

test('lockout after repeated failures, also for emails without an account', async () => {
  const acc = new Accounts(fakeStore());
  await acc.register({ email: 'ada@example.com', password: GOOD }, { makeUser });
  for (const email of ['ada@example.com', 'ghost@example.com']) {
    for (let i = 0; i < 5; i++) await acc.login({ email, password: 'wrong password!' }).catch(() => {});
    await assert.rejects(acc.login({ email, password: GOOD }), (e) => e.status === 429 && e.retryAfter > 0, email);
  }
});

test('anonymous user keeps their data when they create an account; demo users do not', async () => {
  const acc = new Accounts(fakeStore());
  const anon = makeUser('Kim');
  anon.periods = [{ start: '2026-11-01', end: '2026-11-05' }];
  acc.store.db.users[anon.id] = anon;
  const oldToken = acc.newSession(anon);
  const r = await acc.register({ email: 'kim@example.com', password: GOOD }, { current: anon, makeUser });
  assert.equal(r.kept, true);
  assert.equal(r.user.id, anon.id);
  assert.equal(r.user.periods.length, 1);
  assert.equal(acc.session(oldToken), null, 'old device-only token replaced');
  const demo = { ...makeUser(''), demo: true };
  const d = await acc.register({ email: 'demo@example.com', password: GOOD }, { current: demo, makeUser });
  assert.equal(d.kept, false);
  assert.notEqual(d.user.id, demo.id);
});

test('sessions: idle timeout, absolute expiry, sign out everywhere', async () => {
  const acc = new Accounts(fakeStore());
  const { user, token } = await acc.register({ email: 'ada@example.com', password: GOOD }, { makeUser });
  const now = Date.now();
  assert.ok(acc.session(token, now + 1000));
  assert.equal(acc.session(token, now + 1000 + SESSION_IDLE_MS + 1), null, 'idle too long');
  const t2 = acc.newSession(user), t3 = acc.newSession(user);
  acc.endAllSessions(user.id);
  assert.equal(acc.session(t2), null); assert.equal(acc.session(t3), null);
  assert.equal(acc.session('not a token'), null);
});

test('change password: needs the current one, signs out other devices only', async () => {
  const acc = new Accounts(fakeStore());
  const { user, token } = await acc.register({ email: 'ada@example.com', password: GOOD }, { makeUser });
  const other = acc.newSession(user);
  const here = acc.session(token);
  await assert.rejects(acc.changePassword(user, { current: 'nope nope nope', password: 'a brand new secret' }, here), (e) => e.status === 403);
  await acc.changePassword(user, { current: GOOD, password: 'a brand new secret' }, here);
  assert.ok(acc.session(token), 'this device stays signed in');
  assert.equal(acc.session(other), null, 'other devices signed out');
  await assert.rejects(acc.login({ email: 'ada@example.com', password: GOOD }));
  assert.ok(await acc.login({ email: 'ada@example.com', password: 'a brand new secret' }));
});

test('password reset: single use, expires, signs out everywhere, only newest link works', async () => {
  const acc = new Accounts(fakeStore());
  const { token: session } = await acc.register({ email: 'ada@example.com', password: GOOD }, { makeUser });
  assert.equal(acc.startReset('nobody@example.com'), null);
  const first = acc.startReset('ADA@example.com');
  const second = acc.startReset('ada@example.com');
  await assert.rejects(acc.finishReset({ token: first.token, password: 'a brand new secret' }), (e) => e.status === 400, 'older link is void');
  await assert.rejects(acc.finishReset({ token: second.token, password: 'short' }), (e) => /at least/.test(e.message));
  const done = await acc.finishReset({ token: second.token, password: 'a brand new secret' });
  assert.ok(acc.session(done.token));
  assert.equal(acc.session(session), null, 'old sessions ended');
  await assert.rejects(acc.finishReset({ token: second.token, password: 'another new secret' }), (e) => e.status === 400, 'link works once');
  const late = acc.startReset('ada@example.com');
  await assert.rejects(acc.finishReset({ token: late.token, password: 'another new secret' }, Date.now() + RESET_TTL_MS + 1), (e) => e.status === 400, 'link expires');
});

test('stored data holds only hashes of tokens and passwords', async () => {
  const acc = new Accounts(fakeStore());
  const { token } = await acc.register({ email: 'ada@example.com', password: GOOD }, { makeUser });
  const reset = acc.startReset('ada@example.com');
  const dump = JSON.stringify(acc.store.db);
  for (const secret of [GOOD, token, reset.token]) assert.ok(!dump.includes(secret));
});
