#!/usr/bin/env node
// Vesprel server: website, web app, HTTPS JSON API and shared doctor reports.
// Zero dependencies: Node 20+ standard library only.
//
//   npm start                          http://localhost:8080
//   PORT=443 TLS_CERT=… TLS_KEY=… npm start   https (e.g. https://vesprel.com on a demo laptop, see README)
import http from 'node:http';
import https from 'node:https';
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, extname, sep } from 'node:path';
import { Store, hashToken } from './store.js';
import { Accounts, AuthError } from './auth.js';
import { sendMail, resetEmail } from './mailer.js';
import * as S from '../shared/service.js';
import { makeDemoUser, makeEmptyUser } from '../shared/demo.js';
import { renderReport } from '../shared/report.js';
import { buildICS } from '../shared/ics.js';
import { POPULATION } from '../shared/population-data.js';
import { isISODate, diffDays } from '../shared/dates.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');
const SHARED = join(ROOT, 'shared');
const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA_FILE = process.env.VESPREL_DB ?? join(ROOT, 'data', 'store', 'vesprel.db.enc');
const PUBLIC_ORIGIN = (process.env.PUBLIC_ORIGIN ?? '').replace(/\/+$/, '');
const PRODUCTION = process.env.NODE_ENV === 'production';
// Behind a hosting proxy (Render, Fly, nginx) set TRUST_PROXY to the number of proxies in
// front of the app, so rate limits see the visitor's address and not the proxy's.
const TRUST_PROXY = Math.max(0, Number(process.env.TRUST_PROXY ?? 0) || 0);
// Websites allowed to post to the waitlist from another origin, comma-separated.
const WEBSITE_ORIGINS = (process.env.WEBSITE_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
if (PRODUCTION && !PUBLIC_ORIGIN) console.warn('[config] Set PUBLIC_ORIGIN (e.g. https://app.vesprel.com): password-reset links need it.');
const SHARE_DAYS = 14;

const store = new Store(DATA_FILE);
const accounts = new Accounts(store);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.ics': 'text/calendar; charset=utf-8' };
const PAGES = { '/': 'index.html', '/app/': 'app/index.html', '/patch': 'patch.html', '/science': 'science.html', '/privacy': 'privacy.html' };

// ------------------------------------------------------------------ helpers
function securityHeaders(res, { nonce = null } = {}) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", `script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ''}`, "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self'", "manifest-src 'self'", "worker-src 'self'",
    "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  if (process.env.TLS_CERT) res.setHeader('Strict-Transport-Security', 'max-age=300');
  else if (PUBLIC_ORIGIN.startsWith('https://')) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(data);
}
const json = (res, status, body) => send(res, status, body);
const fail = (res, status, error, details) => json(res, status, details ? { error, details } : { error });

async function readJson(req, limit = 64 * 1024) {
  const type = req.headers['content-type'] ?? '';
  if (!type.startsWith('application/json')) throw new S.ServiceError(415, 'Send JSON (Content-Type: application/json)');
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new S.ServiceError(413, 'Request too large');
    chunks.push(c);
  }
  if (!size) return {};
  try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); return v && typeof v === 'object' ? v : {}; } catch { throw new S.ServiceError(400, 'Invalid JSON'); }
}

// simple per-IP token bucket
const buckets = new Map();
function allow(ip, key, perMinute) {
  const id = `${key}:${ip}`, now = Date.now();
  const b = buckets.get(id) ?? { tokens: perMinute, at: now };
  b.tokens = Math.min(perMinute, b.tokens + ((now - b.at) / 60000) * perMinute);
  b.at = now;
  if (b.tokens < 1) { buckets.set(id, b); return false; }
  b.tokens -= 1; buckets.set(id, b);
  return true;
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (now - b.at > 600000) buckets.delete(k); }, 600000).unref();

/** The client sends its local date; accept it if within ±2 days of the server's UTC date. */
function todayFrom(url) {
  const server = new Date().toISOString().slice(0, 10);
  const t = url.searchParams.get('today');
  return t && isISODate(t) && Math.abs(diffDays(t, server)) <= 2 ? t : server;
}

function clientIp(req) {
  if (TRUST_PROXY) {
    const hops = String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (hops.length >= TRUST_PROXY) return hops[hops.length - TRUST_PROXY];
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function bearer(req) {
  const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(req.headers.authorization ?? '');
  return m ? m[1] : null;
}
const auth = (req) => accounts.session(bearer(req));
const newLogin = (user) => accounts.newSession(user);
const accountInfo = (user) => (user.account ? { email: user.account.email, created: new Date(user.account.created).toISOString() } : null);

/** Where links in emails point. Never built from the request's Host header in production. */
function publicOrigin(req) {
  if (PUBLIC_ORIGIN) return PUBLIC_ORIGIN;
  if (PRODUCTION) return null;
  return `${process.env.TLS_CERT ? 'https' : 'http'}://${req.headers.host}`;
}

function serveFile(res, file, { cache = 'no-cache' } = {}) {
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  const st = statSync(file);
  const headers = { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': cache, 'Last-Modified': st.mtime.toUTCString() };
  if (file.endsWith('sw.js')) headers['Service-Worker-Allowed'] = '/';
  res.writeHead(200, headers);
  createReadStream(file).pipe(res);
}

function safeJoin(base, rel) {
  const p = normalize(join(base, rel));
  return p === base || p.startsWith(base + sep) ? p : null;
}

// --------------------------------------------------------------------- API
async function api(req, res, url) {
  const ip = clientIp(req);
  if (!allow(ip, 'api', 240)) return fail(res, 429, 'Too many requests, slow down a little');
  const path = url.pathname, method = req.method;
  const today = todayFrom(url);

  if (path === '/api/health' && method === 'GET') return json(res, 200, PRODUCTION ? { ok: true, version: 1 } : { ok: true, version: 1, users: Object.keys(store.db.users).length });

  // The static website (e.g. https://www.vesprel.com on GitHub Pages) may post to the waitlist
  // from another origin. Only origins listed in WEBSITE_ORIGINS are allowed, and only here.
  if (path === '/api/waitlist') {
    const origin = req.headers.origin;
    if (origin && WEBSITE_ORIGINS.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      if (method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
        return res.end();
      }
    }
  }
  if (path === '/api/population' && method === 'GET') return json(res, 200, POPULATION);

  if (path === '/api/waitlist' && method === 'POST') {
    if (!allow(ip, 'waitlist', 5)) return fail(res, 429, 'Too many sign-ups from this address');
    const b = await readJson(req, 4096);
    const email = String(b.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/.test(email)) return fail(res, 400, 'Please enter a valid email address');
    const role = ['student', 'professional', 'clinician', 'investor', 'other'].includes(b.role) ? b.role : 'other';
    if (!store.db.waitlist.some((w) => w.email === email)) store.db.waitlist.push({ email, role, at: new Date().toISOString() });
    store.save();
    return json(res, 201, { ok: true, position: store.db.waitlist.findIndex((w) => w.email === email) + 1 });
  }

  if (path === '/api/auth/demo' && method === 'POST') {
    if (!allow(ip, 'login', 30)) return fail(res, 429, 'Too many logins');
    const id = S.newId();
    const user = makeDemoUser(today, id);
    store.db.users[id] = user;
    const token = newLogin(user);
    store.save();
    return json(res, 201, { token, demo: true });
  }
  if (path === '/api/auth/anonymous' && method === 'POST') {
    if (!allow(ip, 'login', 30)) return fail(res, 429, 'Too many logins');
    const b = await readJson(req, 4096);
    const id = S.newId();
    const user = makeEmptyUser(id, typeof b.name === 'string' ? b.name.slice(0, 40).trim() : '');
    store.db.users[id] = user;
    const token = newLogin(user);
    store.save();
    return json(res, 201, { token, demo: false });
  }

  // ---- accounts: email + password
  if (path === '/api/auth/register' && method === 'POST') {
    if (!allow(ip, 'register', 10)) return fail(res, 429, 'Too many sign-ups from this address. Try again in a minute');
    const b = await readJson(req, 4096);
    const current = auth(req)?.user ?? null;
    const r = await accounts.register({ email: b.email, password: b.password, name: b.name }, { current, makeUser: (name) => makeEmptyUser(S.newId(), name) });
    store.save();
    return json(res, 201, { token: r.token, demo: false, account: accountInfo(r.user), keptData: r.kept });
  }
  if (path === '/api/auth/login' && method === 'POST') {
    if (!allow(ip, 'login', 20)) return fail(res, 429, 'Too many sign-in attempts. Try again in a minute');
    const b = await readJson(req, 4096);
    const r = await accounts.login({ email: b.email, password: b.password });
    store.save();
    return json(res, 200, { token: r.token, demo: false, account: accountInfo(r.user) });
  }
  if (path === '/api/auth/forgot' && method === 'POST') {
    if (!allow(ip, 'forgot', 5)) return fail(res, 429, 'Too many requests. Try again in a minute');
    const b = await readJson(req, 4096);
    const origin = publicOrigin(req);
    // Same answer whether or not the email has an account; at most 3 emails per address per minute.
    const key = String(b.email ?? '').trim().toLowerCase().slice(0, 254);
    if (origin && allow(key, 'forgot-email', 3)) {
      const r = accounts.startReset(b.email);
      if (r) {
        store.save();
        // not awaited: response time must not depend on whether the account exists
        sendMail({ to: r.email, ...resetEmail(`${origin}/app/#/reset/${r.token}`) });
      }
    }
    return json(res, 202, { ok: true, message: 'If that email has a Vesprel account, a reset link is on its way.' });
  }
  if (path === '/api/auth/reset' && method === 'POST') {
    if (!allow(ip, 'reset', 10)) return fail(res, 429, 'Too many attempts. Try again in a minute');
    const b = await readJson(req, 4096);
    const r = await accounts.finishReset({ token: b.token, password: b.password });
    store.save();
    return json(res, 200, { token: r.token, demo: false, account: accountInfo(r.user) });
  }

  const a = auth(req);
  if (!a) return fail(res, 401, 'Not signed in');
  const { user } = a;
  const done = (status, body) => { store.save(); return json(res, status, body); };

  if (path === '/api/auth' && method === 'DELETE') { accounts.endSession(a.tokenHash); return done(200, { ok: true }); }
  if (path === '/api/auth/all' && method === 'DELETE') { accounts.endAllSessions(user.id); return done(200, { ok: true }); }
  if (path === '/api/auth/password' && method === 'POST') {
    if (!allow(ip, 'password', 10)) return fail(res, 429, 'Too many attempts. Try again in a minute');
    const b = await readJson(req, 4096);
    await accounts.changePassword(user, { current: b.current, password: b.password }, { tokenHash: a.tokenHash });
    return done(200, { ok: true });
  }
  if (path === '/api/me' && method === 'GET') return json(res, 200, { id: user.id, demo: !!user.demo, profile: user.profile, account: accountInfo(user) });
  if (path === '/api/me' && method === 'DELETE') {
    if (user.account) {
      if (!allow(ip, 'password', 10)) return fail(res, 429, 'Too many attempts. Try again in a minute');
      const b = await readJson(req, 4096);
      if (!(await accounts.confirmPassword(user, b.password))) return fail(res, 403, 'Enter your password to delete your account');
    }
    accounts.forget(user);
    delete store.db.users[user.id];
    for (const [h, s] of Object.entries(store.db.shares)) if (s.userId === user.id) delete store.db.shares[h];
    return done(200, { ok: true, deleted: true });
  }
  if (path === '/api/me/profile' && method === 'PATCH') return done(200, S.updateProfile(user, await readJson(req)));
  if (path === '/api/me/export' && method === 'GET') return send(res, 200, JSON.stringify(S.exportData(user), null, 2), 'application/json; charset=utf-8', { 'Content-Disposition': 'attachment; filename="vesprel-export.json"' });
  if (path === '/api/summary' && method === 'GET') return json(res, 200, S.summary(user, today));
  if (path === '/api/cycle' && method === 'GET') return json(res, 200, S.cycleView(user, today));
  if (path === '/api/insights' && method === 'GET') return json(res, 200, S.insights(user, today));
  if (path === '/api/care' && method === 'GET') return json(res, 200, S.careView(user, today));
  if (path === '/api/care' && method === 'POST') return done(200, S.saveScreening(user, await readJson(req), today));
  if (path === '/api/days' && method === 'POST') return done(200, S.logDay(user, await readJson(req), today));
  if (path === '/api/periods' && method === 'POST') return done(201, S.addPeriod(user, await readJson(req), today));
  if (path === '/api/periods' && method === 'PATCH') return done(200, S.endPeriod(user, await readJson(req), today));
  const pm = /^\/api\/periods\/(\d{4}-\d{2}-\d{2})$/.exec(path);
  if (pm && method === 'DELETE') return done(200, S.deletePeriod(user, pm[1]));
  if (path === '/api/therapy/start' && method === 'POST') return done(201, S.startTherapy(user, await readJson(req)));
  const tm = /^\/api\/therapy\/([A-Za-z0-9-]{8,64})\/finish$/.exec(path);
  if (tm && method === 'POST') return done(200, S.finishTherapy(user, tm[1], await readJson(req)));
  if (path === '/api/calendar.ics' && method === 'GET') {
    const f = S.computeForecast(user, today, 42);
    return send(res, 200, buildICS({ days: f.days, window: f.prediction?.window }), MIME['.ics'], { 'Content-Disposition': 'attachment; filename="vesprel-forecast.ics"' });
  }
  if (path === '/api/report/share' && method === 'POST') {
    const token = randomBytes(18).toString('base64url');
    const expires = Date.now() + SHARE_DAYS * 86400000;
    store.db.shares[hashToken(token)] = { userId: user.id, expires, created: Date.now(), today };
    const origin = PUBLIC_ORIGIN || `${req.headers['x-forwarded-proto'] ?? (process.env.TLS_CERT ? 'https' : 'http')}://${req.headers.host}`;
    return done(201, { url: `${origin}/r/${token}`, expiresAt: new Date(expires).toISOString() });
  }
  if (path === '/api/report/shares' && method === 'DELETE') {
    for (const [h, s] of Object.entries(store.db.shares)) if (s.userId === user.id) delete store.db.shares[h];
    return done(200, { ok: true });
  }
  return fail(res, 404, 'Unknown API route');
}

// ------------------------------------------------------------------ server
async function handle(req, res) {
  const started = Date.now();
  const url = new URL(req.url, 'http://local');
  if (process.env.LOG !== '0') res.on('finish', () => console.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`));
  try {
    if (url.pathname.startsWith('/api/')) {
      securityHeaders(res);
      await api(req, res, url);
    } else if (req.method !== 'GET' && req.method !== 'HEAD') {
      securityHeaders(res);
      fail(res, 405, 'Method not allowed');
    } else if (url.pathname.startsWith('/r/')) {
      const token = url.pathname.slice(3);
      const share = /^[A-Za-z0-9_-]{20,40}$/.test(token) ? store.db.shares[hashToken(token)] : null;
      const user = share && share.expires > Date.now() ? store.db.users[share.userId] : null;
      const nonce = randomBytes(12).toString('base64');
      securityHeaders(res, { nonce });
      if (!user) send(res, 404, '<!doctype html><meta charset="utf-8"><title>Report not found</title><p style="font-family:system-ui;padding:2rem">This report link has expired or was withdrawn.</p>', MIME['.html']);
      else send(res, 200, renderReport(user, new Date().toISOString().slice(0, 10), { shared: true, nonce }), MIME['.html']);
    } else {
      securityHeaders(res);
      if (url.pathname === '/app') { res.writeHead(301, { Location: '/app/' + url.search }); res.end(); return; }
      let file = null;
      if (PAGES[url.pathname]) file = join(WEB, PAGES[url.pathname]);
      else if (url.pathname.startsWith('/shared/')) file = safeJoin(SHARED, decodeURIComponent(url.pathname.slice('/shared/'.length)));
      else file = safeJoin(WEB, decodeURIComponent(url.pathname.slice(1)));
      if (file && existsSync(file) && statSync(file).isFile()) {
        const immutable = /\/assets\/fonts\//.test(file);
        serveFile(res, file, { cache: immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
      } else {
        const nf = join(WEB, '404.html');
        res.writeHead(404, { 'Content-Type': MIME['.html'] });
        res.end(existsSync(nf) ? readFileSync(nf) : 'Not found');
      }
    }
  } catch (err) {
    if (err instanceof AuthError) {
      if (err.retryAfter) res.setHeader('Retry-After', String(err.retryAfter));
      fail(res, err.status, err.message);
    } else if (err instanceof S.ServiceError) fail(res, err.status, err.message, err.details);
    else { console.error(err); if (!res.headersSent) fail(res, 500, 'Something went wrong on our side'); else res.end(); }
  }
}

const tls = process.env.TLS_CERT && process.env.TLS_KEY ? { cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) } : null;
const server = tls ? https.createServer(tls, handle) : http.createServer(handle);
server.listen(PORT, HOST, () => {
  const proto = tls ? 'https' : 'http';
  const port = server.address().port;
  console.log(`Vesprel is running at ${proto}://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${port}`);
  console.log(`  website ${proto}://localhost:${port}/   app ${proto}://localhost:${port}/app/   science ${proto}://localhost:${port}/science`);
});
setInterval(() => { accounts.sweep(); store.sweep(); }, 3600000).unref();
accounts.sweep();
store.sweep();
const shutdown = () => { try { store.flush(); } finally { process.exit(0); } };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
export { server, store, accounts };
