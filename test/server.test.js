import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let proc, base, dir;
const KEY = 'a'.repeat(64);
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'vesprel-test-'));
  proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: '0', LOG: '0', VESPREL_DB: join(dir, 'db.enc'), VESPREL_DATA_KEY: KEY } });
  base = await new Promise((res, rej) => {
    let out = '';
    proc.stdout.on('data', (d) => { out += d; const m = out.match(/running at (http:\/\/[^\s]+)/); if (m) res(m[1]); });
    proc.on('exit', (c) => rej(new Error(`server exited ${c}`)));
    setTimeout(() => rej(new Error('server did not start')), 8000);
  });
});
after(async () => {
  const exited = new Promise((r) => proc.once('exit', r));
  proc.kill('SIGTERM');
  await exited;
  rmSync(dir, { recursive: true, force: true });
});

const call = async (method, path, { token, body, raw } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + path, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: 'manual' });
  const type = r.headers.get('content-type') ?? '';
  return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : await r.text() };
};

test('pages are served with security headers', async () => {
  for (const p of ['/', '/app/', '/science', '/patch', '/privacy', '/manifest.webmanifest', '/sw.js', '/shared/forecast.js']) {
    const r = await call('GET', p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  }
  assert.equal((await call('GET', '/app')).status, 301);
  assert.equal((await call('GET', '/nope')).status, 404);
});

test('path traversal is refused', async () => {
  for (const p of ['/shared/..%2Fserver%2Fstore.js', '/..%2Fpackage.json', '/assets/..%2F..%2Fdata%2Fstore%2F.key']) assert.equal((await call('GET', p)).status, 404, p);
});

test('API needs a token, rejects bad JSON and wrong content types', async () => {
  assert.equal((await call('GET', '/api/summary')).status, 401);
  const { body } = await call('POST', '/api/auth/demo', { body: {} });
  assert.equal((await call('POST', '/api/days', { token: body.token, raw: '{bad', body: undefined })).status, 415);
  const r = await fetch(`${base}/api/days`, { method: 'POST', headers: { Authorization: `Bearer ${body.token}`, 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(r.status, 400);
});

test('full demo flow: summary, therapy start/finish, safety gate, report link, export, delete', async () => {
  const { body: login } = await call('POST', '/api/auth/demo', { body: {} });
  const t = login.token;
  const today = new Date().toISOString().slice(0, 10);
  const s = await call('GET', `/api/summary?today=${today}`, { token: t });
  assert.equal(s.status, 200); assert.equal(s.body.headline.title, 'Period likely tomorrow');
  const start = await call('POST', '/api/therapy/start', { token: t, body: { programme: 'full', placement: 'front', painBefore: 6 } });
  assert.equal(start.status, 201); assert.equal(start.body.hex, '01 02 01 04 1E 00');
  const fin = await call('POST', `/api/therapy/${start.body.session.id}/finish`, { token: t, body: { painAfter: 3, endedReason: 'completed' } });
  assert.equal(fin.body.session.status, 'finished');
  await call('PATCH', '/api/me/profile', { token: t, body: { health: { pregnancyPossible: true } } });
  const blocked = await call('POST', '/api/therapy/start', { token: t, body: { programme: 'tens', painBefore: 6 } });
  assert.equal(blocked.status, 403); assert.match(blocked.body.details.blocked[0], /pregnancy/);
  const share = await call('POST', '/api/report/share', { token: t, body: {} });
  assert.equal(share.status, 201);
  const report = await call('GET', new URL(share.body.url).pathname);
  assert.equal(report.status, 200); assert.match(report.body, /Period pain report/);
  assert.match(report.headers.get('content-security-policy'), /'nonce-/);
  const ics = await call('GET', `/api/calendar.ics?today=${today}`, { token: t });
  assert.match(ics.body, /BEGIN:VCALENDAR/);
  const exp = await call('GET', '/api/me/export', { token: t });
  assert.equal(exp.body.format, 'vesprel-export-v1');
  assert.equal((await call('DELETE', '/api/me', { token: t })).status, 200);
  assert.equal((await call('GET', '/api/me', { token: t })).status, 401);
  assert.equal((await call('GET', new URL(share.body.url).pathname)).status, 404, 'share links die with the account');
});

test('new account onboarding flow works end to end', async () => {
  const { body } = await call('POST', '/api/auth/anonymous', { body: { name: 'Ada' } });
  const t = body.token;
  assert.equal((await call('POST', '/api/periods', { token: t, body: { start: '2026-11-10', end: '2026-11-14' } })).status, 201);
  const s = await call('GET', '/api/summary?today=2026-12-01', { token: t });
  assert.equal(s.status, 200); assert.ok(s.body.forecast.prediction);
  assert.equal((await call('POST', '/api/days', { token: t, body: { date: '2099-01-01', pain: 3 } })).status, 400);
});

test('waitlist validates and de-duplicates', async () => {
  assert.equal((await call('POST', '/api/waitlist', { body: { email: 'nope' } })).status, 400);
  const a = await call('POST', '/api/waitlist', { body: { email: 'First@Example.com', role: 'investor' } });
  const b = await call('POST', '/api/waitlist', { body: { email: 'first@example.com' } });
  assert.equal(a.status, 201); assert.equal(a.body.position, b.body.position);
});

test('the database file on disk is encrypted', async () => {
  await new Promise((r) => setTimeout(r, 400));
  const text = readFileSync(join(dir, 'db.enc'), 'utf8');
  const box = JSON.parse(text);
  assert.equal(box.alg, 'aes-256-gcm');
  assert.ok(!text.includes('Maya') && !text.includes('example.com'));
});
