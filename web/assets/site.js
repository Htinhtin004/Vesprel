// Website: fill numbers from the generated dataset module (one source of truth) and handle the waitlist.
import { POPULATION } from '../shared/population-data.js';

const get = (path) => path.split('.').reduce((o, k) => o?.[k], POPULATION);
for (const el of document.querySelectorAll('[data-pop]')) {
  const v = get(el.dataset.pop);
  if (v !== undefined) el.textContent = typeof v === 'number' ? v.toLocaleString('en') : v;
}

const rows = document.getElementById('bt-rows');
if (rows) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  rows.innerHTML = Object.entries(POPULATION.backtest.methods).map(([k, m]) =>
    `<tr class="${k === 'vesprel' ? 'hi' : ''}"><td>${esc(m.label)}</td><td class="num">${m.mae.toFixed(2)} days</td><td class="num">${m.within2} %</td></tr>`).join('');
}

const form = document.getElementById('wl');
if (form) {
  const msg = document.getElementById('wl-msg');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Please enter a valid email address.'; form.email.focus(); return; }
    // On the static website (e.g. GitHub Pages) the waitlist goes to the app server named in
    // <meta name="vesprel-api">; without one, sign-ups are not stored.
    const api = document.querySelector('meta[name="vesprel-api"]')?.content ?? '';
    if (document.querySelector('meta[name="vesprel-static"]') && !api) { msg.textContent = 'The waitlist opens soon. Please check back in a few days.'; return; }
    msg.textContent = 'Joining…';
    try {
      const r = await fetch(`${api}/api/waitlist`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, role: form.role.value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'Could not join right now.');
      msg.textContent = `You are on the list (number ${j.position}). We will only email you about Vesprel.`;
      form.reset();
    } catch (err) {
      msg.textContent = err.message.includes('fetch') || err.message.includes('JSON') ? 'The waitlist needs the Vesprel server, which is not running here.' : err.message;
    }
  });
}
