import { pickBackend } from './api.js';
import { PatchLink } from './patch.js';
import { localToday } from '../shared/dates.js';
import { html, render, toast, askPain, LOGO, raw, ls } from './ui.js';
import { encodeNudge } from '../shared/protocol.js';
import * as today from './views/today.js';
import * as relief from './views/relief.js';
import * as cycle from './views/cycle.js';
import * as insights from './views/insights.js';
import * as care from './views/care.js';
import * as settings from './views/settings.js';
import * as welcome from './views/welcome.js';

const ROUTES = { today, relief, cycle, insights, care, settings };
const NAV = [
  ['today', 'Today', '<path d="M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/><circle cx="12" cy="12" r="4.2"/>'],
  ['relief', 'Relief', '<path d="M4 15c3-6 13-6 16 0"/><path d="M7 15.5c2.5-3 7.5-3 10 0"/><circle cx="12" cy="11" r="1.6"/>'],
  ['cycle', 'Cycle', '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'],
  ['insights', 'Insights', '<path d="M5 20V11M12 20V5M19 20v-6"/>'],
  ['care', 'Care', '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'],
];

const app = document.getElementById('app');
const state = { summary: null, session: null, simOpen: false };
let api, cleanup = null, current = null;
const patch = new PatchLink();

function setTheme(t) {
  ls.set('vesprel.theme', t);
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#1a1024');
}
setTheme(ls.get('vesprel.theme') ?? 'auto');

const ctx = {
  get api() { return api; },
  patch, state, today: () => localToday(),
  refresh: () => { state.summary = null; route(true); },
  setTheme,
  // Leave a reset link (#/reset/…) before drawing the signed-in layout.
  signedIn: () => { state.summary = null; history.replaceState(null, '', `${location.pathname}#/today`); shell(); route(true); },
  signedOut: () => { state.summary = null; patch.disconnect(); shell(); route(true); },
  enableReminders,
};

function shell() {
  if (!api.signedIn || /^#\/reset\//.test(location.hash)) { render(app, html`<main id="view" class="view solo" tabindex="-1"></main>`); return; }
  render(app, html`
    <header class="topbar">
      <a class="logo" href="#/today">${LOGO}<span>Vesprel</span></a>
      <div class="top-right">
        <span class="mode ${api.mode}" title="${api.mode === 'server' ? 'Connected to the Vesprel server' : 'Offline: running entirely in this browser'}">${api.mode === 'server' ? 'Synced' : 'Offline'}</span>
        <a class="chip" id="patchchip" href="#/relief" aria-label="Patch status"></a>
        <a class="iconbtn" href="#/settings" aria-label="Settings"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></a>
      </div>
    </header>
    <nav class="tabs" aria-label="Sections">${NAV.map(([id, label, icon]) => html`<a href="#/${id}" data-tab="${id}"><svg viewBox="0 0 24 24" aria-hidden="true">${raw(icon)}</svg><span>${label}</span></a>`)}</nav>
    <main id="view" class="view" tabindex="-1"></main>`);
  updateChip();
}

function updateChip() {
  const el = document.getElementById('patchchip');
  if (!el) return;
  const t = patch.last;
  if (!patch.connected) { el.className = 'chip'; el.textContent = 'Patch off'; return; }
  el.className = `chip on ${t?.running ? 'run' : ''} ${t?.heatCutoff || t?.sensorFault ? 'bad' : ''}`;
  el.textContent = t ? (t.running ? `${t.skin.toFixed(1)}° · ${t.battery}%` : `Ready · ${t.battery}%`) : 'Connecting';
}

async function route(force = false) {
  const view = document.getElementById('view');
  if (!view) return;
  // A password-reset link (#/reset/<token>) always opens the reset form, even when signed in.
  const resetLink = /^#\/reset\/[\w-]+$/.test(location.hash);
  const name = api.signedIn && !resetLink ? ((location.hash.match(/^#\/(\w+)/) ?? [])[1] ?? 'today') : 'welcome';
  const mod = name === 'welcome' ? welcome : ROUTES[name] ?? today;
  if (!force && current === location.hash) return;
  current = location.hash;
  cleanup?.(); cleanup = null;
  for (const a of document.querySelectorAll('[data-tab]')) a.toggleAttribute('aria-current', a.dataset.tab === name);
  // Each screen gets its own container: if an older screen finishes loading late,
  // it renders into a detached element instead of over the new screen.
  const host = document.createElement('div');
  host.className = 'screen';
  host.innerHTML = '<div class="loading" aria-busy="true"><span></span><span></span><span></span></div>';
  view.replaceChildren(host);
  try {
    const c = await mod.mount(host, ctx);
    if (!host.isConnected) { if (typeof c === 'function') c(); return; }
    cleanup = typeof c === 'function' ? c : null;
    if (!force) { view.focus({ preventScroll: true }); window.scrollTo(0, 0); }
    maybeNudge();
  } catch (e) {
    console.error(e);
    if (e.status === 401) { ctx.signedOut(); return; }
    if (!host.isConnected) return;
    render(host, html`<section class="card"><h3>Something went wrong</h3><p class="muted">${e.message}</p><a class="btn" href="${location.pathname}">Reload</a></section>`);
  }
}

// When a session ends for any reason, ask for the "after" rating so ReliefLearn can learn.
patch.on('telemetry', updateChip);
patch.on('state', updateChip);
patch.on('ended', async ({ prev, now, link }) => {
  const s = state.session;
  if (!s) return;
  state.session = null;
  let reason = 'user';
  if (link) reason = 'link';
  else if (now?.charging) reason = 'charging';
  else if (now?.sensorFault || now?.heatCutoff || prev?.heatCutoff) reason = 'safety';
  else if (prev && prev.battery <= 6) reason = 'battery';
  else if (prev && prev.left <= 2) reason = 'completed';
  else if (!s.stopRequested) reason = 'button';
  const msg = { completed: 'Session complete.', user: 'Session stopped.', button: 'Stopped from the pod button.', link: 'Bluetooth link lost: the patch stopped everything by itself.', safety: 'The patch stopped for safety.', charging: 'Stopped because the patch is charging.', battery: 'Stopped: battery too low.' }[reason];
  toast(msg, reason === 'safety' || reason === 'link' ? 'error' : 'info');
  const minutesRun = Math.round((Date.now() - s.startedAt) / 60000);
  const painAfter = await askPain('How is the pain now?', `${msg} Rating it teaches ReliefLearn what works for you.`);
  try {
    await api.finishTherapy(s.id, { painAfter, endedReason: reason, minutesRun: Math.min(60, minutesRun), maxSkin: s.maxSkin > 20 ? s.maxSkin : undefined });
    if (painAfter !== null) toast(`Saved: ${s.painBefore} → ${painAfter}. ReliefLearn updated.`);
    state.summary = null;
  } catch (e) { toast(e.message, 'error'); }
});

// Evening-before reminder while the app is open; a vibration nudge if the patch is connected.
async function enableReminders() {
  if (!('Notification' in window)) { toast('This browser cannot show notifications', 'error'); return; }
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? 'Reminders on. Vesprel will remind you the evening before a likely cramp day.' : 'Notifications are blocked in your browser settings.');
  ls.set('vesprel.remind', p === 'granted' ? '1' : '0');
}
async function maybeNudge() {
  const s = state.summary;
  if (!s?.plan || s.plan.mode !== 'prepare') return;
  const key = `vesprel.nudged.${s.today}`;
  if (ls.get(key)) return;
  const [hh, mm] = (s.nudge ?? '20:00').split(':').map(Number);
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < hh * 60 + mm) return;
  ls.set(key, '1');
  if (ls.get('vesprel.remind') === '1' && 'Notification' in window && Notification.permission === 'granted') {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    const body = `${s.plan.text} Charge the patch tonight.`;
    if (reg) reg.showNotification('Vesprel: cramps likely tomorrow', { body, icon: '/assets/icon-192.png', tag: key });
    else new Notification('Vesprel: cramps likely tomorrow', { body });
  }
  if (patch.connected) { try { await patch.send(encodeNudge()); } catch { /* ignore */ } }
}

window.addEventListener('hashchange', () => route());
(async () => {
  api = await pickBackend();
  shell();
  await route(true);
  if ('serviceWorker' in navigator && location.protocol !== 'file:' && api.mode === 'server') {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* optional */ });
  }
})();
