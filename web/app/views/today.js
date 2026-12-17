import { html, render, onAct, toast, greeting, download, raw, ls } from '../ui.js';
import { forecastBars } from '../charts.js';
import { fmtShort, fmtRange, diffDays } from '../../shared/dates.js';
import { SYMPTOMS } from '../../shared/service.js';
import { POPULATION } from '../../shared/population-data.js';

const PHASE = { period: 'Period', follicular: 'Follicular phase', ovulation: 'Around ovulation', luteal: 'Luteal phase', premenstrual: 'Pre-period', unknown: 'Getting started' };
const BLEED = ['None', 'Light', 'Medium', 'Heavy'];

function cycleRing(s) {
  const p = s.forecast.prediction;
  if (!p) return '';
  const L = Math.max(p.meanLength, p.cycleDay + 1);
  const R = 52, C = 2 * Math.PI * R;
  const frac = (d) => Math.min(1, (d - 1) / L);
  const winA = diffDays(p.window[0], p.lastStart) + 1, winB = diffDays(p.window[1], p.lastStart) + 1;
  const arc = (a, b) => `stroke-dasharray="${(C * Math.max(0.005, frac(b) - frac(a))).toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-C * frac(a)).toFixed(1)}"`;
  const angle = frac(p.cycleDay) * 2 * Math.PI - Math.PI / 2;
  const ov = p.ovulation?.ovulationDay;
  return raw(`<svg class="ring" viewBox="0 0 140 140" role="img" aria-label="Cycle day ${p.cycleDay} of about ${Math.round(p.meanLength)}">
    <g transform="rotate(-90 70 70)">
      <circle cx="70" cy="70" r="${R}" class="ring-track"/>
      <circle cx="70" cy="70" r="${R}" class="ring-done" ${arc(1, p.cycleDay)}/>
      <circle cx="70" cy="70" r="${R}" class="ring-window" ${arc(winA, Math.min(winB + 1, L + 1))}/>
      ${ov ? `<circle cx="70" cy="70" r="${R}" class="ring-ov" ${arc(ov, ov + 1)}/>` : ''}
    </g>
    <circle cx="${(70 + R * Math.cos(angle)).toFixed(1)}" cy="${(70 + R * Math.sin(angle)).toFixed(1)}" r="7" class="ring-now"/>
    <text x="70" y="66" text-anchor="middle" class="ring-big">${p.cycleDay}</text>
    <text x="70" y="86" text-anchor="middle" class="ring-small">cycle day</text>
  </svg>`);
}

export async function mount(root, ctx) {
  let days = 7;
  const today = ctx.today();
  const s = await ctx.api.summary(today);
  ctx.state.summary = s;
  let checks = [];
  try { checks = JSON.parse(ls.get(`vesprel.plan.${today}`) ?? '[]'); } catch { checks = []; }
  const log = s.todayLog ?? {};
  const p = s.forecast.prediction;
  const rec = s.recommendation;
  const inPeriod = s.forecast.inPeriod;

  const draw = () => render(root, html`
    <section class="hello">
      <div><p class="eyebrow">${PHASE[s.phase] ?? ''}</p><h1>${greeting()}${s.name ? `, ${s.name}` : ''}</h1></div>
      ${s.demo ? html`<span class="pill">Demo data</span>` : ''}
    </section>

    <section class="card hero-card">
      ${cycleRing(s)}
      <div class="hero-text">
        <h2>${s.headline.title}</h2>
        <p class="muted">${s.headline.sub}</p>
        ${p ? html`<p class="tiny muted" style="margin-top:.5rem">${p.method === 'temperature' ? `Ovulation confirmed by morning temperature on ${fmtShort(p.ovulation.date)}. ` : ''}Forecast from ${p.history.n} of your cycles + ${POPULATION.counts.cycles.toLocaleString('en')} real cycles in the Marquette dataset.</p>` : ''}
      </div>
    </section>

    ${s.plan ? html`<section class="card plan ${s.plan.mode}">
      <div class="card-head"><h3>${s.plan.title}</h3>${s.plan.mode === 'prepare' ? html`<span class="pill heat">Evening-before plan</span>` : ''}</div>
      <p>${s.plan.text}</p>
      ${s.plan.items.length ? html`<ul class="checklist">${s.plan.items.map((it, i) => html`<li><button class="check ${checks.includes(i) ? 'on' : ''}" data-act="check" data-i="${i}" aria-pressed="${checks.includes(i)}"><span class="box" aria-hidden="true"></span>${it}</button></li>`)}</ul>` : ''}
    </section>` : ''}

    ${p ? html`<section class="card rec">
      <div class="card-head"><div><p class="eyebrow">Recommended</p><h3>${rec.programme.name}</h3></div>
        <a class="btn primary" href="#/relief?p=${rec.id}">Start</a></div>
      <p class="muted small">${rec.programme.blurb}${rec.gate?.adjusted?.length ? ` · ${rec.gate.adjusted.join(' ')}` : ''}</p>
      <p class="small">${rec.n ? html`ReliefLearn: on average <b>${rec.meanRelief.toFixed(1)} points</b> less pain for you after ${rec.n} sessions · ${Math.round(rec.pBest * 100)} % likely your best option` : 'ReliefLearn will learn what works for you from your before/after ratings.'}</p>
      ${rec.explore ? html`<p class="tiny muted">To learn faster, try ${rec.explore.name} once or twice.</p>` : ''}
    </section>` : ''}

    ${p ? html`<section class="card">
      <div class="card-head"><h3>Pain forecast</h3>
        <div class="seg" role="group" aria-label="Days shown"><button data-act="days" data-n="7" aria-pressed="${days === 7}">7 days</button><button data-act="days" data-n="21" aria-pressed="${days === 21}">21 days</button></div></div>
      <div class="scroll-x">${forecastBars(s.forecast.days.slice(0, days))}</div>
      <p class="tiny muted">Bar height: expected pain (0–10). Darker: more likely to be a cramp day. Window ${fmtRange(p.window[0], p.window[1])} covers 80 % of likely start dates.</p>
      <div class="row-btns"><button class="btn small" data-act="ics">Add to calendar</button><button class="btn small ghost" data-act="notify">Evening-before reminder</button></div>
    </section>` : ''}

    <section class="card log">
      <div class="card-head"><h3>Today</h3><span class="tiny muted">${fmtShort(today)}</span></div>
      <div class="field"><span class="label">Pain</span>
        <div class="chips pain" role="group" aria-label="Pain today, 0 to 10">${Array.from({ length: 11 }, (_, i) => html`<button data-act="pain" data-v="${i}" aria-pressed="${log.pain === i}" style="--i:${i}">${i}</button>`)}</div></div>
      <div class="field"><span class="label">Bleeding</span>
        <div class="chips" role="group" aria-label="Bleeding today">${BLEED.map((b, i) => html`<button data-act="bleed" data-v="${i}" aria-pressed="${log.bleeding === i}">${b}</button>`)}</div></div>
      <div class="field"><label class="label" for="bbt">Morning temperature</label>
        <div class="inline"><input id="bbt" type="number" inputmode="decimal" step="0.01" min="34.5" max="38.5" placeholder="36.45" value="${log.bbt ?? ''}"><span class="muted">°C</span><button class="btn small" data-act="bbt">Save</button></div></div>
      <div class="field"><span class="label">Symptoms</span>
        <div class="chips wrap" role="group" aria-label="Symptoms today">${SYMPTOMS.map((sym) => html`<button data-act="sym" data-v="${sym}" aria-pressed="${(log.symptoms ?? []).includes(sym)}">${sym}</button>`)}</div></div>
      <div class="row-btns">
        ${inPeriod ? (inPeriod.end ? '' : html`<button class="btn" data-act="periodEnd">My period ended today</button>`) : html`<button class="btn" data-act="periodStart">My period started today</button>`}
        <a class="btn ghost" href="#/cycle">Log an earlier period</a>
      </div>
    </section>
  `);
  draw();

  const save = async (body, msg) => {
    const r = await ctx.api.logDay({ date: today, ...body }, today);
    Object.assign(log, r.log); for (const k of Object.keys(log)) if (!(k in r.log)) delete log[k];
    toast(msg);
  };
  return onAct(root, {
    async check(el) {
      const i = Number(el.dataset.i);
      const k = checks.indexOf(i); if (k >= 0) checks.splice(k, 1); else checks.push(i);
      ls.set(`vesprel.plan.${today}`, JSON.stringify(checks)); draw();
    },
    async days(el) { days = Number(el.dataset.n); draw(); },
    async pain(el) { await save({ pain: Number(el.dataset.v) }, `Pain ${el.dataset.v}/10 saved`); ctx.refresh(); },
    async bleed(el) { await save({ bleeding: Number(el.dataset.v) }, 'Bleeding saved'); draw(); },
    async bbt() {
      const v = root.querySelector('#bbt').value.trim();
      await save({ bbt: v === '' ? null : Number(v) }, v === '' ? 'Temperature cleared' : `${v} °C saved`);
      ctx.refresh();
    },
    async sym(el) {
      const cur = new Set(log.symptoms ?? []);
      if (cur.has(el.dataset.v)) cur.delete(el.dataset.v); else cur.add(el.dataset.v);
      await save({ symptoms: [...cur] }, 'Symptoms saved'); draw();
    },
    async periodStart() { await ctx.api.addPeriod({ start: today }, today); toast('Period logged. Forecast updated.'); ctx.refresh(); },
    async periodEnd() { await ctx.api.endPeriod({ start: inPeriod.start, end: today }, today); toast('Period end saved'); ctx.refresh(); },
    async ics() { if (download('vesprel-forecast.ics', await ctx.api.calendar(today), 'text/calendar')) toast('Calendar file downloaded. Open it to add the days.'); },
    async notify() { await ctx.enableReminders(); },
  });
}
