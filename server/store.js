// Encrypted JSON store. The whole database is one AES-256-GCM encrypted file,
// written atomically (temp file + rename). Good for a prototype and a few
// thousand users; swap for Postgres with column encryption before launch.
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync, chmodSync } from 'node:fs';
import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { dirname, join } from 'node:path';

function loadKey(dataDir) {
  const env = process.env.VESPREL_DATA_KEY;
  if (env) {
    if (/^[0-9a-fA-F]{64}$/.test(env)) return Buffer.from(env, 'hex');
    // Hosting dashboards generate secrets as base64 or random text: derive 32 bytes from it.
    if (env.length >= 32) return createHash('sha256').update(env, 'utf8').digest();
    throw new Error('VESPREL_DATA_KEY must be 64 hex characters, or a random secret of at least 32 characters');
  }
  const keyFile = join(dataDir, '.key');
  if (existsSync(keyFile)) return Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'hex');
  const key = randomBytes(32);
  writeFileSync(keyFile, key.toString('hex') + '\n', { mode: 0o600 });
  console.warn(`[store] created a new data key in ${keyFile}. Set VESPREL_DATA_KEY in production and keep it out of the repository.`);
  return key;
}

export const hashToken = (t) => createHash('sha256').update(String(t)).digest('hex');

export class Store {
  constructor(file) {
    this.file = file;
    mkdirSync(dirname(file), { recursive: true });
    try { chmodSync(dirname(file), 0o700); } catch { /* not all filesystems support it */ }
    this.key = loadKey(dirname(file));
    this.db = { v: 1, users: {}, sessions: {}, shares: {}, waitlist: [], emails: {}, resets: {} };
    if (existsSync(file)) this.db = { emails: {}, resets: {}, ...this.decrypt(readFileSync(file, 'utf8')) };
    this.timer = null;
  }

  encrypt(obj) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return JSON.stringify({ v: 1, alg: 'aes-256-gcm', iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
  }

  decrypt(text) {
    const box = JSON.parse(text);
    const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(box.iv, 'base64'));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    const plain = Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8');
    return JSON.parse(plain);
  }

  /** Debounced, atomic save. */
  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 150);
  }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, this.encrypt(this.db), { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  /** Drop expired login tokens, share links and old demo accounts. */
  sweep(now = Date.now()) {
    const DAY = 86400000;
    for (const [h, s] of Object.entries(this.db.sessions)) {
      const u = this.db.users[s.userId];
      // demo: 1 day; with a password (can sign in again): 30 days; device-only account: 90 days
      const ttl = u?.demo ? DAY : u?.account ? 30 * DAY : 90 * DAY;
      if (!u || now - s.lastSeen > ttl || (s.expires && now > s.expires)) delete this.db.sessions[h];
    }
    for (const [h, s] of Object.entries(this.db.shares)) if (s.expires < now || !this.db.users[s.userId]) delete this.db.shares[h];
    const live = new Set(Object.values(this.db.sessions).map((s) => s.userId));
    for (const [id, u] of Object.entries(this.db.users)) if (u.demo && !live.has(id)) delete this.db.users[id];
    this.save();
  }
}
