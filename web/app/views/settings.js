import { html, render, onAct, toast, confirmSheet, download, ls } from '../ui.js';
import { HEALTH_QUESTIONS } from '../../shared/safety-gate.js';

export async function mount(root, ctx) {
  const me = await ctx.api.me();
  const p = me.profile;
  const theme = ls.get('vesprel.theme') ?? 'auto';
  render(root, html`
    <section class="hello"><div><p class="eyebrow">Settings</p><h1>You and your data</h1></div></section>

    <section class="card">
      <h3>Profile</h3>
      <div class="field"><label class="label" for="name">Name (optional)</label><input id="name" maxlength="40" value="${p.name}" autocomplete="given-name"></div>
      <div class="field"><span class="label">Usual placement</span><div class="seg" role="group" aria-label="Usual placement">
        ${['front', 'back'].map((v) => html`<button data-act="place" data-v="${v}" aria-pressed="${p.placement === v}">${v === 'front' ? 'Lower belly' : 'Lower back'}</button>`)}</div></div>
      <div class="field"><label class="label" for="nudge">Evening-before reminder</label><input id="nudge" type="time" value="${p.eveningNudge}"></div>
      <label class="switch"><input type="checkbox" id="sleep" ${p.sleepMode ? 'checked' : ''}><span>Sleep mode: block all therapy until I turn it off</span></label>
      <div class="row-btns" style="margin-top:1rem"><button class="btn primary" data-act="saveProfile">Save</button></div>
    </section>

    <section class="card">
      <h3>Health profile (safety gate)</h3>
      <p class="muted small" style="margin:.3rem 0 .8rem">Vesprel checks these before every session. They never leave your account and are not used for anything else.</p>
      <form data-h class="qs">${HEALTH_QUESTIONS.map((q) => html`<label class="q"><input type="checkbox" name="${q.id}" ${p.health[q.id] ? 'checked' : ''}><span>${q.label}${q.blocks === 'tens' ? html` <span class="tiny muted">(turns TENS off)</span>` : q.blocks === 'all' ? html` <span class="tiny muted">(pauses all therapy)</span>` : q.limits ? html` <span class="tiny muted">(limits heat to 38 °C)</span>` : ''}</span></label>`)}</form>
      <div class="row-btns"><button class="btn primary" data-act="saveHealth">Save health profile</button></div>
    </section>

    <section class="card">
      <h3>Appearance</h3>
      <div class="seg" role="group" aria-label="Theme">${['auto', 'dark', 'light'].map((t) => html`<button data-act="theme" data-v="${t}" aria-pressed="${theme === t}">${t[0].toUpperCase() + t.slice(1)}</button>`)}</div>
    </section>

    <section class="card">
      <h3>Privacy</h3>
      <ul class="small muted plain">
        <li>${ctx.api.mode === 'server' ? 'Your data is stored encrypted (AES-256-GCM) on the Vesprel server and sent over HTTPS.' : 'Offline mode: your data stays in this browser only.'}</li>
        <li>No advertising trackers, no data sale. Fonts and scripts are served by Vesprel, not third parties.</li>
        <li>Your doctor sees a report only if you share a link, and links expire after 14 days.</li>
      </ul>
      <div class="row-btns" style="margin-top:.8rem"><button class="btn" data-act="export">Export my data</button><button class="btn danger" data-act="delete">Delete everything</button></div>
    </section>

    <section class="card">
      <h3>About this prototype</h3>
      <p class="small muted">Mode: <b>${ctx.api.mode === 'server' ? 'connected to the Vesprel server' : 'offline (runs fully in your browser)'}</b>${me.demo ? ' · demo account' : ''}. Vesprel is a prototype, not a certified medical device. The patch hardware is a concept design; the simulator follows the firmware’s safety rules.</p>
      <div class="row-btns" style="margin-top:.8rem">${me.demo ? html`<button class="btn" data-act="resetDemo">Reset demo data</button>` : ''}<button class="btn ghost" data-act="logout">Sign out</button></div>
    </section>
  `);

  return onAct(root, {
    async place(el) { await ctx.api.updateProfile({ placement: el.dataset.v }); toast('Placement saved'); ctx.refresh(); },
    async saveProfile() {
      await ctx.api.updateProfile({ name: root.querySelector('#name').value, eveningNudge: root.querySelector('#nudge').value || '20:00', sleepMode: root.querySelector('#sleep').checked });
      ctx.state.summary = null; toast('Saved');
    },
    async saveHealth() {
      const f = root.querySelector('[data-h]');
      await ctx.api.updateProfile({ health: Object.fromEntries(HEALTH_QUESTIONS.map((q) => [q.id, f.elements[q.id].checked])) });
      ctx.state.summary = null; toast('Health profile saved. The safety gate uses it from now on.');
    },
    async theme(el) { ctx.setTheme(el.dataset.v); ctx.refresh(); },
    async export() { download('vesprel-export.json', JSON.stringify(await ctx.api.exportData(), null, 2), 'application/json'); },
    async delete() {
      if (!(await confirmSheet('Delete everything?', 'Your cycles, logs, sessions and settings will be permanently deleted. Shared report links stop working.', { ok: 'Delete permanently', danger: true }))) return;
      await ctx.api.deleteAccount(); toast('All data deleted'); ctx.signedOut();
    },
    async resetDemo() { await ctx.api.logout(); await ctx.api.demoLogin(ctx.today()); ctx.state.summary = null; toast('Demo reset'); location.hash = '#/today'; ctx.refresh(); },
    async logout() { await ctx.api.logout(); ctx.signedOut(); },
  });
}
