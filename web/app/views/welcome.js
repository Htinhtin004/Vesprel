import { html, render, onAct, toast, LOGO } from '../ui.js';
import { addDays, compareISO } from '../../shared/dates.js';
import { HEALTH_QUESTIONS } from '../../shared/safety-gate.js';
import { POPULATION } from '../../shared/population-data.js';

/** Shown when nobody is signed in: try the demo, or set up your own account in three steps. */
export async function mount(root, ctx) {
  let step = 0;
  const data = { name: '', start: addDays(ctx.today(), -14), length: 5, health: {} };
  const draw = () => {
    if (step === 0) {
      render(root, html`<section class="welcome">
        <div class="welcome-logo">${LOGO}</div>
        <p class="eyebrow">Vesprel</p>
        <h1>Relief that arrives <em>before</em> the cramp does.</h1>
        <p class="muted">Vesprel forecasts period pain days ahead, tells you the evening before, runs the Vesprel Patch, and learns which drug-free programme works for you.</p>
        <div class="welcome-btns">
          <button class="btn primary big" data-act="demo">Explore with demo data</button>
          <button class="btn big" data-act="own">Start with my own cycle</button>
        </div>
        <p class="tiny muted">The forecast starts from ${POPULATION.counts.cycles.toLocaleString('en')} real cycles and learns from yours. ${ctx.api.mode === 'server' ? 'Data is encrypted on the Vesprel server.' : 'Offline mode: everything stays in this browser.'}</p>
      </section>`);
    } else if (step === 1) {
      render(root, html`<section class="welcome narrow"><p class="eyebrow">Step 1 of 2</p><h2>Your last period</h2>
        <div class="field"><label class="label" for="name">What should we call you? (optional)</label><input id="name" maxlength="40" value="${data.name}"></div>
        <div class="field"><label class="label" for="start">When did your last period start?</label><input id="start" type="date" max="${ctx.today()}" value="${data.start}"></div>
        <div class="field"><label class="label" for="len">How many days did it last?</label><input id="len" type="number" min="1" max="14" value="${data.length}"></div>
        <p class="tiny muted">Add earlier periods later in the Cycle tab. Each one makes the forecast more personal.</p>
        <div class="row-btns"><button class="btn primary" data-act="next">Next</button><button class="btn ghost" data-act="back">Back</button></div></section>`);
    } else {
      render(root, html`<section class="welcome narrow"><p class="eyebrow">Step 2 of 2</p><h2>Safety questions</h2>
        <p class="muted small">Vesprel’s safety gate uses these before every session. Tick any that apply.</p>
        <form class="qs" data-h>${HEALTH_QUESTIONS.filter((q) => q.id !== 'skinIrritation').map((q) => html`<label class="q"><input type="checkbox" name="${q.id}" ${data.health[q.id] ? 'checked' : ''}><span>${q.label}</span></label>`)}</form>
        <div class="row-btns"><button class="btn primary" data-act="finish">Finish</button><button class="btn ghost" data-act="back">Back</button></div></section>`);
    }
  };
  draw();
  return onAct(root, {
    async demo() { await ctx.api.demoLogin(ctx.today()); ctx.signedIn(); },
    async own() { step = 1; draw(); },
    async back() { step = Math.max(0, step - 1); draw(); },
    async next() {
      data.name = root.querySelector('#name').value.trim();
      data.start = root.querySelector('#start').value;
      data.length = Math.max(1, Math.min(14, Number(root.querySelector('#len').value) || 5));
      if (!data.start || compareISO(data.start, ctx.today()) > 0) { toast('Pick a start date up to today', 'error'); return; }
      step = 2; draw();
    },
    async finish() {
      const f = root.querySelector('[data-h]');
      for (const q of HEALTH_QUESTIONS) if (f.elements[q.id]) data.health[q.id] = f.elements[q.id].checked;
      const today = ctx.today();
      await ctx.api.createAccount(data.name);
      const end = addDays(data.start, data.length - 1);
      await ctx.api.addPeriod({ start: data.start, end: compareISO(end, today) <= 0 ? end : null }, today);
      await ctx.api.updateProfile({ health: data.health, onboarded: true, name: data.name });
      ctx.signedIn();
    },
  });
}
