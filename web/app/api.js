// Two interchangeable backends with the same methods:
//  RemoteBackend — talks HTTPS to the Vesprel server (normal use)
//  LocalBackend  — runs the same shared/service.js in the browser and keeps the
//                  record in localStorage (offline demo, static hosting, native shell without a server)
import * as S from '../shared/service.js';
import { makeDemoUser, makeEmptyUser } from '../shared/demo.js';
import { renderReport } from '../shared/report.js';
import { buildICS } from '../shared/ics.js';

const TOKEN_KEY = 'vesprel.token';
const LOCAL_KEY = 'vesprel.local.v1';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: keep working in memory */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

export class ApiError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}

export class RemoteBackend {
  constructor(base = '') { this.base = base; this.mode = 'server'; this.token = store.get(TOKEN_KEY); }
  get signedIn() { return !!this.token; }
  async req(method, path, body, { text = false } = {}) {
    const headers = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    // A wrong password (401 from /api/auth/login) must not sign out the current session.
    if (res.status === 401 && !path.startsWith('/api/auth/')) { this.token = null; store.del(TOKEN_KEY); }
    if (!res.ok) {
      let e = {};
      try { e = await res.json(); } catch { /* not JSON */ }
      throw new ApiError(res.status, e.error ?? `Request failed (${res.status})`, e.details);
    }
    return text ? res.text() : res.json();
  }
  q(today) { return `?today=${encodeURIComponent(today)}`; }
  async demoLogin() { const r = await this.req('POST', '/api/auth/demo', {}); this.token = r.token; store.set(TOKEN_KEY, r.token); return r; }
  async createAccount(name) { const r = await this.req('POST', '/api/auth/anonymous', { name }); this.token = r.token; store.set(TOKEN_KEY, r.token); return r; }
  get accounts() { return true; }
  setToken(r) { this.token = r.token; store.set(TOKEN_KEY, r.token); return r; }
  async register(email, password, name) { return this.setToken(await this.req('POST', '/api/auth/register', { email, password, name })); }
  async login(email, password) { return this.setToken(await this.req('POST', '/api/auth/login', { email, password })); }
  forgotPassword(email) { return this.req('POST', '/api/auth/forgot', { email }); }
  async resetPassword(token, password) { return this.setToken(await this.req('POST', '/api/auth/reset', { token, password })); }
  changePassword(current, password) { return this.req('POST', '/api/auth/password', { current, password }); }
  async logoutEverywhere() { await this.req('DELETE', '/api/auth/all'); this.token = null; store.del(TOKEN_KEY); }
  async logout() { try { await this.req('DELETE', '/api/auth'); } catch { /* already gone */ } this.token = null; store.del(TOKEN_KEY); }
  me() { return this.req('GET', '/api/me'); }
  summary(today) { return this.req('GET', `/api/summary${this.q(today)}`); }
  cycle(today) { return this.req('GET', `/api/cycle${this.q(today)}`); }
  insights(today) { return this.req('GET', `/api/insights${this.q(today)}`); }
  care(today) { return this.req('GET', `/api/care${this.q(today)}`); }
  saveCare(answers, today) { return this.req('POST', `/api/care${this.q(today)}`, { answers }); }
  logDay(body, today) { return this.req('POST', `/api/days${this.q(today)}`, body); }
  addPeriod(body, today) { return this.req('POST', `/api/periods${this.q(today)}`, body); }
  endPeriod(body, today) { return this.req('PATCH', `/api/periods${this.q(today)}`, body); }
  deletePeriod(start, today) { return this.req('DELETE', `/api/periods/${start}${this.q(today)}`); }
  startTherapy(body) { return this.req('POST', '/api/therapy/start', body); }
  finishTherapy(id, body) { return this.req('POST', `/api/therapy/${id}/finish`, body); }
  updateProfile(body) { return this.req('PATCH', '/api/me/profile', body); }
  exportData() { return this.req('GET', '/api/me/export'); }
  deleteAccount(password) { return this.req('DELETE', '/api/me', password === undefined ? undefined : { password }).then((r) => { this.token = null; store.del(TOKEN_KEY); return r; }); }
  calendar(today) { return this.req('GET', `/api/calendar.ics${this.q(today)}`, undefined, { text: true }); }
  shareReport(today) { return this.req('POST', `/api/report/share${this.q(today)}`, {}); }
  revokeShares() { return this.req('DELETE', '/api/report/shares'); }
  /** Opens a fresh short-lived link in a new tab. */
  async openReport(today) { const r = await this.shareReport(today); return { url: r.url }; }
}

export class LocalBackend {
  constructor() {
    this.mode = 'offline';
    const saved = store.get(LOCAL_KEY);
    this.user = saved ? JSON.parse(saved) : null;
  }
  get signedIn() { return !!this.user; }
  persist() { if (this.user) store.set(LOCAL_KEY, JSON.stringify(this.user)); else store.del(LOCAL_KEY); }
  run(fn) {
    if (!this.user) return Promise.reject(new ApiError(401, 'Not signed in'));
    try { const r = fn(this.user); this.persist(); return Promise.resolve(JSON.parse(JSON.stringify(r))); } catch (e) {
      return Promise.reject(e instanceof S.ServiceError ? new ApiError(e.status, e.message, e.details) : e);
    }
  }
  async demoLogin(today) { this.user = makeDemoUser(today, S.newId()); this.persist(); return { demo: true }; }
  async createAccount(name) { this.user = makeEmptyUser(S.newId(), name ?? ''); this.persist(); return { demo: false }; }
  async logout() { this.user = null; this.persist(); }
  get accounts() { return false; }
  noAccounts() { return Promise.reject(new ApiError(501, 'Accounts need the Vesprel server. In offline mode your data stays in this browser.')); }
  register() { return this.noAccounts(); }
  login() { return this.noAccounts(); }
  forgotPassword() { return this.noAccounts(); }
  resetPassword() { return this.noAccounts(); }
  changePassword() { return this.noAccounts(); }
  logoutEverywhere() { return this.logout(); }
  me() { return this.run((u) => ({ id: u.id, demo: !!u.demo, profile: u.profile, account: null })); }
  summary(today) { return this.run((u) => S.summary(u, today)); }
  cycle(today) { return this.run((u) => S.cycleView(u, today)); }
  insights(today) { return this.run((u) => S.insights(u, today)); }
  care(today) { return this.run((u) => S.careView(u, today)); }
  saveCare(answers, today) { return this.run((u) => S.saveScreening(u, { answers }, today)); }
  logDay(body, today) { return this.run((u) => S.logDay(u, body, today)); }
  addPeriod(body, today) { return this.run((u) => S.addPeriod(u, body, today)); }
  endPeriod(body, today) { return this.run((u) => S.endPeriod(u, body, today)); }
  deletePeriod(start) { return this.run((u) => S.deletePeriod(u, start)); }
  startTherapy(body) { return this.run((u) => S.startTherapy(u, body)); }
  finishTherapy(id, body) { return this.run((u) => S.finishTherapy(u, id, body)); }
  updateProfile(body) { return this.run((u) => S.updateProfile(u, body)); }
  exportData() { return this.run((u) => S.exportData(u)); }
  async deleteAccount() { this.user = null; this.persist(); return { ok: true, deleted: true }; }
  calendar(today) { return this.run((u) => { const f = S.computeForecast(u, today, 42); return buildICS({ days: f.days, window: f.prediction?.window }); }); }
  async shareReport() { throw new ApiError(501, 'Sharing a link needs the Vesprel server. Use “Open report” and print or save it as PDF.'); }
  async revokeShares() { return { ok: true }; }
  async reportHtml(today) { if (!this.user) throw new ApiError(401, 'Not signed in'); return renderReport(this.user, today); }
  async openReport(today) {
    const htmlText = renderReport(this.user, today);
    return { url: URL.createObjectURL(new Blob([htmlText], { type: 'text/html' })) };
  }
}

/** Use the server if it answers quickly, otherwise run fully in the browser. */
export async function pickBackend() {
  const forced = new URLSearchParams(location.search).get('mode');
  const isStatic = document.querySelector('meta[name="vesprel-static"]');
  if (forced === 'offline' || isStatic || location.protocol === 'file:') return new LocalBackend();
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch('/api/health', { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) return new RemoteBackend('');
  } catch { /* no server */ }
  return new LocalBackend();
}
