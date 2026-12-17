import { html, render } from '../ui.js';
import { reliefChart, peaksChart } from '../charts.js';
import { SOURCES } from '../../shared/evidence.js';
import { PROGRAMME_BY_ID } from '../../shared/relieflearn.js';
import { fmtShort } from '../../shared/dates.js';

const CONF = { confident: 'Confident', leaning: 'Leaning', learning: 'Still learning' };

export async function mount(root, ctx) {
  const today = ctx.today();
  const ins = await ctx.api.insights(today);
  const rl = ins.relief;
  const bt = ins.population.backtest;
  const pb = ins.personalBacktest;
  const best = rl.best;
  render(root, html`
    <section class="hello"><div><p class="eyebrow">Insights</p><h1>What works for you</h1></div></section>

    <section class="card">
      <div class="card-head"><h3>ReliefLearn</h3><span class="pill ${rl.confidence === 'confident' ? 'ok' : ''}">${CONF[rl.confidence]}</span></div>
      ${best ? html`<p>${rl.totalRated ? html`From <b>${rl.totalRated}</b> rated sessions, <b>${best.name}</b> helps you most: about <b>${best.mean.toFixed(1)} points</b> less pain on a 0–10 scale. It is ${Math.round(best.pBest * 100)} % likely to be your best option.` : 'Rate your pain before and after each session. After a few sessions Vesprel will know which programme helps you most.'}</p>` : html`<p>No programme is available with your current safety settings.</p>`}
      <div class="scroll-x" style="margin-top:.8rem">${reliefChart(rl.rows, best?.id)}</div>
      <p class="tiny muted">Bars: estimated average drop in pain per session. Lines: 90 % range. Every programme starts from the 1.4-point average reported for TENS in the 2024 Cochrane review and moves toward your own results as you rate sessions.</p>
      ${rl.explore ? html`<p class="small" style="margin-top:.6rem">Try <b>${rl.explore.name}</b> once or twice: it has too few ratings to rule out.</p>` : ''}
      <p class="small muted" style="margin-top:.6rem">Placement: ${Object.entries(ins.byPlacement).map(([k, v]) => `${k === 'front' ? 'lower belly' : 'lower back'} ${v.n} sessions${v.best && v.n ? ` (best: ${v.best})` : ''}`).join(' · ')}</p>
    </section>

    <section class="card">
      <h3>Your period pain over time</h3>
      <div class="scroll-x" style="margin-top:.6rem">${peaksChart(ins.peaks)}</div>
      <p class="tiny muted">Highest pain logged on day 1–2 of each period. Pain that keeps rising over months is worth showing a doctor; the Care tab checks this for you.</p>
    </section>

    <section class="card">
      <h3>How accurate is the forecast?</h3>
      <p class="muted small" style="margin:.3rem 0 .8rem">Tested on ${ins.population.counts.cycles.toLocaleString('en')} real cycles from ${ins.population.counts.women} women (Marquette University dataset). ${bt.design}.</p>
      <div class="tbl"><table><thead><tr><th>Method</th><th class="num">Average miss</th><th class="num">Within ±2 days</th></tr></thead><tbody>
        ${Object.entries(bt.methods).map(([k, m]) => html`<tr class="${k === 'vesprel' ? 'hi' : ''}"><td>${m.label}</td><td class="num">${m.mae.toFixed(2)} d</td><td class="num">${m.within2} %</td></tr>`)}
      </tbody></table></div>
      <p class="tiny muted" style="margin-top:.5rem">${bt.methods.vesprelOv.note}</p>
      ${pb.n ? html`<p class="small" style="margin-top:.8rem">On your own last ${pb.n} cycles Vesprel’s forecast missed by <b>${pb.mae.toFixed(1)} days</b> on average (a fixed 28-day count: ${pb.naiveMae.toFixed(1)} days).</p>` : ''}
    </section>

    <section class="card">
      <h3>Recent sessions</h3>
      <div class="tbl"><table><thead><tr><th>Date</th><th>Programme</th><th class="num">Before</th><th class="num">After</th></tr></thead><tbody>
        ${ins.sessions.length ? ins.sessions.map((s) => html`<tr><td>${fmtShort(s.startedAt.slice(0, 10))}</td><td>${PROGRAMME_BY_ID[s.programme]?.name ?? s.programme}<span class="tiny muted"> · ${s.placement === 'back' ? 'back' : 'belly'}</span></td><td class="num">${s.painBefore}</td><td class="num">${s.painAfter ?? '—'}</td></tr>`) : html`<tr><td colspan="4" class="muted">No sessions yet.</td></tr>`}
      </tbody></table></div>
    </section>

    <section class="card">
      <h3>Sources</h3>
      <ul class="sources">${Object.values(SOURCES).map((s) => html`<li><a href="${s.url}" target="_blank" rel="noopener noreferrer">${s.short}</a> <span class="pill">${s.kind}</span><br><span class="tiny muted">${s.used}</span></li>`)}</ul>
    </section>
  `);
}
