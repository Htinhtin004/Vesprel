import { html, render, onAct, toast, sheet, confirmSheet } from '../ui.js';
import { bbtChart, lengthHistogram } from '../charts.js';
import { addDays, compareISO, fmtShort, toMs } from '../../shared/dates.js';
import { POPULATION } from '../../shared/population-data.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const BLEED = ['None', 'Light', 'Medium', 'Heavy'];

function monthGrid(year, month, info) {
  const first = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const dow = (new Date(toMs(first)).getUTCDay() + 6) % 7; // Monday first
  const daysIn = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < dow; i++) cells.push(html`<span class="cal-empty"></span>`);
  for (let d = 1; d <= daysIn; d++) {
    const date = addDays(first, d - 1);
    const c = info(date);
    cells.push(html`<button class="cal-day ${c.cls}" data-act="day" data-date="${date}" ${c.future ? 'data-future="1"' : ''} aria-label="${fmtShort(date)}${c.label ? ': ' + c.label : ''}">${d}${c.dot ? html`<i class="dot ${c.dot}"></i>` : ''}</button>`);
  }
  return html`<div class="cal-month"><h4>${MONTHS[month]} ${year}</h4>
    <div class="cal-grid" role="group" aria-label="${MONTHS[month]} ${year}">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => html`<span class="cal-dow" aria-hidden="true">${x}</span>`)}${cells}</div></div>`;
}

export async function mount(root, ctx) {
  const today = ctx.today();
  let cv = await ctx.api.cycle(today);

  const info = (date) => {
    const f = cv.forecast;
    const p = f.prediction;
    const log = cv.days[date] ?? {};
    const inLogged = cv.rows.some((r) => compareISO(date, r.start) >= 0 && compareISO(date, r.end ?? addDays(r.start, 4)) <= 0);
    const fd = f.days.find((d) => d.date === date);
    const cls = [];
    const labels = [];
    if (inLogged && compareISO(date, today) <= 0) { cls.push('period'); labels.push('period'); }
    if (p && compareISO(date, p.window[0]) >= 0 && compareISO(date, p.window[1]) <= 0) { cls.push('window'); labels.push('period window'); }
    if (p && date === p.mostLikely) { cls.push('likely'); labels.push('most likely start'); }
    if (fd && fd.pCramp >= 0.4 && compareISO(date, today) >= 0) { cls.push('cramp'); labels.push(`${Math.round(fd.pCramp * 100)} % chance of cramps`); }
    if (p?.ovulation && date === p.ovulation.date) { cls.push('ov'); labels.push('ovulation (temperature)'); }
    if (date === today) { cls.push('today'); labels.push('today'); }
    let dot = null;
    if (Number.isFinite(log.pain) && log.pain >= 4) { dot = 'pain'; labels.push(`pain ${log.pain}/10`); }
    return { cls: cls.join(' '), label: labels.join(', '), dot, future: compareISO(date, today) > 0 };
  };

  const draw = () => {
    const d = new Date(toMs(today));
    const y = d.getUTCFullYear(), m = d.getUTCMonth();
    const p = cv.forecast.prediction;
    render(root, html`
      <section class="hello"><div><p class="eyebrow">Cycle</p><h1>Your cycle</h1></div></section>

      <section class="card">
        <div class="cal">${monthGrid(y, m, info)}${monthGrid(m === 11 ? y + 1 : y, (m + 1) % 12, info)}</div>
        <p class="tiny muted cal-key"><span class="k period"></span>logged period <span class="k window"></span>forecast window <span class="k cramp"></span>likely cramp day <span class="k ov"></span>ovulation <span class="k pain"></span>pain ≥ 4</p>
        <p class="tiny muted">Tap a past day to log it.</p>
      </section>

      <section class="stats">
        <div class="stat"><b class="mono">${cv.mean ? cv.mean.toFixed(1) : '—'}</b><span>your average cycle (days)</span></div>
        <div class="stat"><b class="mono">${cv.sd != null ? `±${cv.sd.toFixed(1)}` : '—'}</b><span>variation between your cycles</span></div>
        <div class="stat"><b class="mono">${p ? p.meanLength.toFixed(1) : '—'}</b><span>forecast for this cycle</span></div>
        <div class="stat"><b class="mono">${POPULATION.cycleLength.mean}</b><span>average in ${POPULATION.counts.cycles.toLocaleString('en')} real cycles</span></div>
      </section>

      <section class="card">
        <h3>Morning temperature this cycle</h3>
        <p class="muted small" style="margin:.3rem 0 .6rem">After ovulation, progesterone lifts resting temperature by about 0.2–0.5 °C. Vesprel uses the three-over-six rule to spot the rise, then forecasts your period from the luteal phase, which varies far less than whole cycles.</p>
        <div class="scroll-x">${bbtChart(cv.bbt, cv.coverline, p?.ovulation?.ovulationDay, Math.max(28, Math.round(p?.meanLength ?? 28)))}</div>
        ${cv.luteals.length ? html`<p class="tiny muted">Your luteal phases from earlier temperature-confirmed cycles: ${cv.luteals.join(', ')} days (dataset average ${POPULATION.lutealPhase.mean}).</p>` : ''}
      </section>

      <section class="card">
        <h3>How your cycles compare</h3>
        <p class="muted small" style="margin:.3rem 0 .6rem">Bars: cycle lengths of ${POPULATION.counts.women} women in the Marquette University dataset. Only ${POPULATION.cycleLength.pctExactly28} % of cycles are exactly 28 days. Violet: lengths you have had.</p>
        <div class="scroll-x">${lengthHistogram(POPULATION.cycleLength.histogram, cv.lengths)}</div>
      </section>

      <section class="card">
        <div class="card-head"><h3>Periods</h3><button class="btn small" data-act="add">Add a period</button></div>
        <div class="tbl"><table><thead><tr><th>Start</th><th class="num">Cycle</th><th class="num">Days</th><th class="num">Peak pain</th><th></th></tr></thead><tbody>
          ${cv.rows.length ? cv.rows.map((r) => html`<tr><td style="white-space:nowrap">${fmtShort(r.start)}<span class="tiny muted"> ’${r.start.slice(2, 4)}</span></td><td class="num">${r.length ?? '—'}</td><td class="num">${r.days ?? html`<button class="btn small ghost" data-act="end" data-start="${r.start}">Set</button>`}</td><td class="num">${r.peakPain ?? '—'}</td>
            <td class="num"><button class="btn small ghost icon-del" data-act="del" data-start="${r.start}" aria-label="Delete period starting ${fmtShort(r.start)}" title="Delete">×</button></td></tr>`)
            : html`<tr><td colspan="5" class="muted">No periods logged yet.</td></tr>`}
        </tbody></table></div>
      </section>
    `);
  };
  draw();

  const reload = async () => { cv = await ctx.api.cycle(today); ctx.state.summary = null; draw(); };
  const pickDate = (title, def, min) => sheet(html`<h2>${title}</h2>
    <input type="date" id="pd" value="${def}" max="${today}" ${min ? `min="${min}"` : ''} style="margin:1rem 0;width:100%">
    <div class="row-btns"><button class="btn primary" data-act-ok>Save</button><button class="btn ghost" data-resolve="cancel">Cancel</button></div>`,
  { onMount: (el, close) => el.querySelector('[data-act-ok]').addEventListener('click', () => close(el.querySelector('#pd').value || null)) }).then((v) => (v && v !== 'cancel' && v !== true ? v : null));

  return onAct(root, {
    async add() {
      const start = await pickDate('When did it start?', addDays(today, -28));
      if (!start) return;
      await ctx.api.addPeriod({ start, end: compareISO(addDays(start, 4), today) <= 0 ? addDays(start, 4) : null }, today);
      toast('Period added. Adjust the end date in the table if needed.'); await reload();
    },
    async end(el) {
      const end = await pickDate('When did it end?', compareISO(addDays(el.dataset.start, 4), today) <= 0 ? addDays(el.dataset.start, 4) : today, el.dataset.start);
      if (!end) return;
      await ctx.api.endPeriod({ start: el.dataset.start, end }, today); toast('Saved'); await reload();
    },
    async del(el) {
      if (!(await confirmSheet('Delete this period?', `The period starting ${fmtShort(el.dataset.start)} will be removed from your forecast.`, { ok: 'Delete', danger: true }))) return;
      await ctx.api.deletePeriod(el.dataset.start, today); toast('Deleted'); await reload();
    },
    async day(el) {
      const date = el.dataset.date;
      if (el.dataset.future) { toast('You can only log days up to today'); return; }
      const log = cv.days[date] ?? {};
      const hasStart = cv.rows.some((r) => r.start === date);
      let pain = log.pain ?? null, bleeding = log.bleeding ?? null;
      const res = await sheet(html`<h2>${fmtShort(date)}</h2>
        <div class="field"><span class="label">Pain</span><div class="chips pain" data-g="pain">${Array.from({ length: 11 }, (_, i) => html`<button data-v="${i}" aria-pressed="${pain === i}" style="--i:${i}">${i}</button>`)}</div></div>
        <div class="field"><span class="label">Bleeding</span><div class="chips" data-g="bleeding">${BLEED.map((b, i) => html`<button data-v="${i}" aria-pressed="${bleeding === i}">${b}</button>`)}</div></div>
        <div class="row-btns" style="margin-top:1rem"><button class="btn primary" data-resolve="save">Save</button>
        ${hasStart ? '' : html`<button class="btn" data-resolve="start">Period started this day</button>`}<button class="btn ghost" data-resolve="cancel">Cancel</button></div>`,
      { onMount: (el2) => el2.addEventListener('click', (e) => {
        const b = e.target.closest('[data-g] button'); if (!b) return;
        const g = b.parentElement.dataset.g; const v = Number(b.dataset.v);
        if (g === 'pain') pain = pain === v ? null : v; else bleeding = bleeding === v ? null : v;
        for (const x of b.parentElement.children) x.setAttribute('aria-pressed', String(Number(x.dataset.v) === (g === 'pain' ? pain : bleeding)));
      }) });
      if (res === 'save' || res === 'start') {
        await ctx.api.logDay({ date, pain, bleeding }, today);
        if (res === 'start') await ctx.api.addPeriod({ start: date, end: compareISO(addDays(date, 4), today) <= 0 ? addDays(date, 4) : null }, today);
        toast('Saved'); await reload();
      }
    },
  });
}
