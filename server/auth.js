// Accounts: email + password sign-in, sessions, password change and reset.
// Node standard library only.
//
// Design notes
// - Passwords are hashed with scrypt (N = 2^15, r = 8, p = 1, 16-byte salt, 32-byte key), the
//   parameters OWASP recommends for scrypt. The parameters are stored with each hash, so they
//   can be raised later and old hashes are upgraded on the next successful sign-in.
// - Login answers are identical for "no such email" and "wrong password", and both run one
//   scrypt, so response time does not reveal whether an email has an account.
// - Repeated failures lock the email (not the account record), so locking also happens for
//   emails that do not exist and reveals nothing.
// - Session tokens and reset tokens are 256-bit random values; only their SHA-256 hashes are
//   stored. Reset tokens expire after 30 minutes and work once.
// - Changing or resetting a password signs out every other device.
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { hashToken } from './store.js';

const SCRYPT_LOG_N = 15, SCRYPT_R = 8, SCRYPT_P = 1, KEY_LEN = 32;
const scryptAsync = (pw, salt, logN, r, p) => new Promise((resolve, reject) =>
  scrypt(pw, salt, KEY_LEN, { N: 2 ** logN, r, p, maxmem: 256 * 2 ** logN * r }, (e, k) => (e ? reject(e) : resolve(k))));

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 128;
const DAY = 86400000;
export const SESSION_IDLE_MS = 30 * DAY;      // signed out after 30 days without use
export const SESSION_MAX_MS = 90 * DAY;       // and in any case after 90 days
export const RESET_TTL_MS = 30 * 60 * 1000;   // reset links work for 30 minutes

const idleLimit = (user) => (user?.demo ? DAY : user?.account ? SESSION_IDLE_MS : 90 * DAY);

/** Unicode-normalise so the same password typed on different keyboards matches. */
const norm = (pw) => String(pw).normalize('NFKC');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(norm(password), salt, SCRYPT_LOG_N, SCRYPT_R, SCRYPT_P);
  return `scrypt$${SCRYPT_LOG_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

/** Returns { ok, rehash }: rehash is true when the stored hash uses older, weaker parameters. */
export async function verifyPassword(password, stored) {
  const m = /^scrypt\$(\d{1,2})\$(\d{1,2})\$(\d{1,2})\$([\w-]{16,})\$([\w-]{32,})$/.exec(String(stored ?? ''));
  if (!m) return { ok: false, rehash: false };
  const [, logN, r, p, salt, key] = m;
  const expected = Buffer.from(key, 'base64url');
  const got = await scryptAsync(norm(password), Buffer.from(salt, 'base64url'), Number(logN), Number(r), Number(p));
  const ok = got.length === expected.length && timingSafeEqual(got, expected);
  return { ok, rehash: ok && (Number(logN) < SCRYPT_LOG_N || Number(r) !== SCRYPT_R || Number(p) !== SCRYPT_P) };
}

// A real hash of a random password, used to spend the same time when an email is unknown.
let dummy = null;
const dummyHash = async () => (dummy ??= await hashPassword(randomBytes(16).toString('hex')));

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/;
/** Lower-cased, trimmed email, or null when it does not look like an address. */
export function normalizeEmail(email) {
  const e = String(email ?? '').normalize('NFKC').trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

// The most common passwords that also meet the length rule (from public breach corpora).
const COMMON = new Set(['1234567890', '0123456789', '12345678910', '1q2w3e4r5t', 'qwertyuiop', 'password1', 'password12', 'password123',
  'password1234', 'passwort123', 'iloveyou12', 'qwerty1234', 'qwerty12345', 'abcdefghij', 'abc1234567', 'letmein123', 'welcome123',
  'football123', 'princess12', 'sunshine12', 'monkey1234', 'dragon1234', 'baseball12', 'superman12', 'trustno123', 'administrator',
  'changeme123', 'qazwsxedcrfv', '1qaz2wsx3edc', 'zaq12wsxcde', '1111111111', '0000000000', '9876543210', 'asdfghjkl1',
  'passw0rd123', 'p@ssw0rd123', 'hallo12345', 'schatz12345', 'vesprel123', 'vesprel1234']);

/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(password, { email = '', name = '' } = {}) {
  if (typeof password !== 'string') return 'Please choose a password';
  const pw = norm(password);
  const length = [...pw].length;
  if (length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters`;
  if (length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters`;
  const lower = pw.toLowerCase();
  if (COMMON.has(lower)) return 'That password is too common. Try a short sentence you will remember';
  if (/^(.)\1+$/.test(pw)) return 'That password is too easy to guess';
  const local = String(email).split('@')[0].toLowerCase();
  if (local.length >= 4 && lower.includes(local)) return 'Do not use your email address in your password';
  const n = String(name).trim().toLowerCase();
  if (n.length >= 4 && lower.includes(n)) return 'Do not use your name in your password';
  return null;
}

/**
 * Counts failed sign-ins per email. After 5 failures in 15 minutes the email is locked for
 * 15 minutes, doubling with each further lock (at most 24 h). In memory on purpose: a restart
 * clears it, the per-IP rate limit still applies, and nothing about guessing is written to disk.
 */
export class LoginThrottle {
  constructor({ limit = 5, windowMs = 15 * 60000, lockMs = 15 * 60000, maxLockMs = DAY } = {}) {
    Object.assign(this, { limit, windowMs, lockMs, maxLockMs });
    this.map = new Map();
  }
  lockedFor(key, now = Date.now()) { const e = this.map.get(key); return e && e.until > now ? e.until - now : 0; }
  fail(key, now = Date.now()) {
    const e = this.map.get(key) ?? { fails: [], locks: 0, until: 0 };
    e.fails = e.fails.filter((t) => now - t < this.windowMs);
    e.fails.push(now);
    if (e.fails.length >= this.limit) { e.until = now + Math.min(this.maxLockMs, this.lockMs * 2 ** e.locks); e.locks += 1; e.fails = []; }
    this.map.set(key, e);
  }
  success(key) { this.map.delete(key); }
  prune(now = Date.now()) { for (const [k, e] of this.map) if (e.until < now && !e.fails.some((t) => now - t < this.windowMs)) this.map.delete(k); }
}

export class AuthError extends Error {
  constructor(status, message, retryAfterSeconds) { super(message); this.status = status; this.retryAfter = retryAfterSeconds; }
}

/**
 * All account operations over the store's database object:
 *   db.users[id].account = { email, password, created, passwordChanged }
 *   db.emails[email] = userId
 *   db.sessions[sha256(token)] = { userId, created, lastSeen, expires }
 *   db.resets[sha256(token)] = { userId, expires }
 */
export class Accounts {
  constructor(store, { throttle = new LoginThrottle() } = {}) {
    this.store = store;
    this.throttle = throttle;
    const db = store.db;
    db.emails ??= {};
    db.resets ??= {};
    db.sessions ??= {};
    dummyHash().catch(() => {});   // warm up, so the first unknown-email login is not faster
  }
  get db() { return this.store.db; }

  newSession(user, now = Date.now()) {
    const token = randomBytes(32).toString('base64url');
    // Accounts with a password expire and sign in again; device-only accounts cannot sign in
    // again, so their session only ends after long disuse (see idleLimit).
    const s = { userId: user.id, created: now, lastSeen: now };
    if (user.account) s.expires = now + SESSION_MAX_MS;
    this.db.sessions[hashToken(token)] = s;
    return token;
  }

  /** Looks up a bearer token. Returns { user, tokenHash } or null; expired sessions are removed. */
  session(token, now = Date.now()) {
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(String(token ?? ''))) return null;
    const h = hashToken(token);
    const s = this.db.sessions[h];
    if (!s) return null;
    const user = this.db.users[s.userId];
    const idle = idleLimit(user);
    if (!user || now - s.lastSeen > idle || (s.expires && now > s.expires)) { delete this.db.sessions[h]; return null; }
    s.lastSeen = now;
    return { user, tokenHash: h };
  }

  endSession(tokenHash) { delete this.db.sessions[tokenHash]; }
  endAllSessions(userId, { except = null } = {}) {
    for (const [h, s] of Object.entries(this.db.sessions)) if (s.userId === userId && h !== except) delete this.db.sessions[h];
  }

  /**
   * Creates an account. If `current` is a signed-in, non-demo user without an account (someone
   * who started without signing up), the account is attached to it so their data is kept.
   */
  async register({ email, password, name = '' }, { current = null, makeUser }) {
    const e = normalizeEmail(email);
    if (!e) throw new AuthError(400, 'Please enter a valid email address');
    const problem = passwordProblem(password, { email: e, name: name || current?.profile?.name });
    if (problem) throw new AuthError(400, problem);
    if (this.db.emails[e]) throw new AuthError(409, 'An account with this email already exists. Sign in instead');
    const hash = await hashPassword(password);
    if (this.db.emails[e]) throw new AuthError(409, 'An account with this email already exists. Sign in instead');
    const keep = current && !current.demo && !current.account;
    const user = keep ? current : makeUser(String(name ?? '').slice(0, 40).trim());
    const now = Date.now();
    user.account = { email: e, password: hash, created: now, passwordChanged: now };
    this.db.users[user.id] = user;
    this.db.emails[e] = user.id;
    if (keep) this.endAllSessions(user.id);   // fresh token after the account changes hands
    return { user, token: this.newSession(user), kept: !!keep };
  }

  async login({ email, password }) {
    const e = normalizeEmail(email);
    const key = e ?? String(email ?? '').trim().toLowerCase().slice(0, 254);
    const wait = this.throttle.lockedFor(key);
    if (wait) throw new AuthError(429, 'Too many attempts. Try again later or reset your password', Math.ceil(wait / 1000));
    const user = e ? this.db.users[this.db.emails[e]] : null;
    const stored = user?.account?.password ?? (await dummyHash());
    const { ok, rehash } = typeof password === 'string' && password.length <= 4 * MAX_PASSWORD
      ? await verifyPassword(password, stored) : { ok: false, rehash: false };
    if (!ok || !user) {
      this.throttle.fail(key);
      throw new AuthError(401, 'Email or password is incorrect');
    }
    this.throttle.success(key);
    if (rehash) user.account.password = await hashPassword(password);
    return { user, token: this.newSession(user) };
  }

  async changePassword(user, { current, password }, { tokenHash }) {
    if (!user.account) throw new AuthError(400, 'This account has no password yet');
    const { ok } = typeof current === 'string' ? await verifyPassword(current, user.account.password) : { ok: false };
    if (!ok) throw new AuthError(403, 'Your current password is incorrect');
    const problem = passwordProblem(password, { email: user.account.email, name: user.profile?.name });
    if (problem) throw new AuthError(400, problem);
    user.account.password = await hashPassword(password);
    user.account.passwordChanged = Date.now();
    this.endAllSessions(user.id, { except: tokenHash });
    this.clearResets(user.id);
  }

  async confirmPassword(user, password) {
    if (!user.account) return true;
    const { ok } = typeof password === 'string' ? await verifyPassword(password, user.account.password) : { ok: false };
    return ok;
  }

  /** Returns a reset token for the email, or null when there is no such account. */
  startReset(email, now = Date.now()) {
    const e = normalizeEmail(email);
    const user = e ? this.db.users[this.db.emails[e]] : null;
    if (!user) return null;
    this.clearResets(user.id);   // only the newest link works
    const token = randomBytes(32).toString('base64url');
    this.db.resets[hashToken(token)] = { userId: user.id, expires: now + RESET_TTL_MS };
    return { token, email: e, user };
  }

  async finishReset({ token, password }, now = Date.now()) {
    const bad = new AuthError(400, 'This reset link has expired or was already used. Ask for a new one');
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(String(token ?? ''))) throw bad;
    const h = hashToken(token);
    const r = this.db.resets[h];
    const user = r && r.expires > now ? this.db.users[r.userId] : null;
    if (!user?.account) { if (r) delete this.db.resets[h]; throw bad; }
    const problem = passwordProblem(password, { email: user.account.email, name: user.profile?.name });
    if (problem) throw new AuthError(400, problem);
    user.account.password = await hashPassword(password);
    user.account.passwordChanged = now;
    this.clearResets(user.id);
    this.endAllSessions(user.id);
    this.throttle.success(user.account.email);
    return { user, token: this.newSession(user) };
  }

  clearResets(userId) { for (const [h, r] of Object.entries(this.db.resets)) if (r.userId === userId) delete this.db.resets[h]; }

  /** Removes everything that belongs to a user's sign-in (used when the account is deleted). */
  forget(user) {
    if (user.account) delete this.db.emails[user.account.email];
    this.endAllSessions(user.id);
    this.clearResets(user.id);
  }

  sweep(now = Date.now()) {
    for (const [h, r] of Object.entries(this.db.resets)) if (r.expires < now || !this.db.users[r.userId]) delete this.db.resets[h];
    for (const [e, id] of Object.entries(this.db.emails)) if (!this.db.users[id]) delete this.db.emails[e];
    this.throttle.prune(now);
  }
}
