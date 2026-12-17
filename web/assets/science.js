import { POPULATION as P } from '../shared/population-data.js';
import { SOURCES } from '../shared/evidence.js';
import { lengthHistogram } from '../app/charts.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (id) => document.getElementById(id);
const n = (x) => x.toLocaleString('en');

$('ds-desc').innerHTML = `${esc(P.source.authors)}. ${n(P.counts.cycles)} charted cycles from ${P.counts.women} women. ${esc(P.source.note)} <a href="${esc(P.source.url)}" target="_blank" rel="noopener noreferrer">Original record</a>. File SHA-256 <code>${P.source.sha256.slice(0, 16)}…</code>`;
$('ds-facts').innerHTML = [
  [`${P.cycleLength.mean} d`, `mean cycle length (SD ${P.cycleLength.sd})`],
  [`${P.cycleLength.pctExactly28} %`, 'of cycles are exactly 28 days'],
  [`${P.lutealPhase.mean} d`, `mean luteal phase (SD ${P.lutealPhase.sd})`],
  [`${P.menses.mean} d`, `mean period length; ${P.menses.pctOver8Days} % over 8 days`],
].map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
$('hist').innerHTML = lengthHistogram(P.cycleLength.histogram, []).s;
$('hist-cap').textContent = `Cycle lengths in days. 80 % of cycles fall between ${P.cycleLength.p10} and ${P.cycleLength.p90} days; ${P.cycleLength.pctWithin24to38} % are inside FIGO's normal range of 24–38 days. ${P.regularity.pctVariationOver7Days} % of women with 3+ cycles had cycles varying by more than 7 days.`;

const bt = P.backtest;
$('bt-design').textContent = `Design: ${bt.design}. Prior statistics for each fold are learnt from the other four folds of women.`;
$('bt').innerHTML = Object.entries(bt.methods).map(([k, m]) => `<tr class="${k === 'vesprel' ? 'hi' : ''}"><td>${esc(m.label)}</td><td class="num">${n(m.n)}</td><td class="num">${m.mae.toFixed(2)} d</td><td class="num">${m.medianAE} d</td><td class="num">${m.within1} %</td><td class="num">${m.within2} %</td><td class="num">${m.within3} %</td><td class="num">${m.coverage80 !== undefined ? `${m.coverage80} %` : '—'}</td></tr>`).join('');
const gain = Math.round(100 * (1 - bt.methods.vesprel.mae / bt.methods.naive28.mae));
$('bt-note').textContent = `From history alone Vesprel misses by ${gain} % less than a fixed 28-day count. Once ovulation is confirmed the average miss falls to ${bt.methods.vesprelOv.mae.toFixed(2)} days. ${bt.methods.vesprelOv.note} The 80 % window is slightly conservative: it contains the real start date in about ${bt.methods.vesprel.coverage80} % of cycles.`;

// by-history grouped bars
{
  const rows = bt.byHistory, W = 560, H = 210, padL = 36, padB = 40, padT = 18;
  const max = Math.ceil(Math.max(...rows.flatMap((r) => [r.naive28, r.vesprel])));
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const gw = (W - padL - 10) / rows.length;
  let s = `<svg class="chart" style="min-width:420px" viewBox="0 0 ${W} ${H}" role="img" aria-label="Average miss in days by number of earlier cycles">`;
  for (let v = 0; v <= max; v++) s += `<line x1="${padL}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" class="lab">${v}</text>`;
  rows.forEach((r, i) => {
    const x0 = padL + i * gw + gw * 0.18, bw = gw * 0.3;
    s += `<rect x="${x0}" y="${y(r.naive28)}" width="${bw}" height="${y(0) - y(r.naive28)}" rx="4" class="bar-muted"><title>28-day assumption: ${r.naive28} d</title></rect>`;
    s += `<rect x="${x0 + bw + 3}" y="${y(r.vesprel)}" width="${bw}" height="${y(0) - y(r.vesprel)}" rx="4" class="bar-heat"><title>Vesprel: ${r.vesprel} d</title></rect>`;
    s += `<text x="${x0 + bw + 3 + bw / 2}" y="${y(r.vesprel) - 5}" text-anchor="middle" class="val">${r.vesprel.toFixed(1)}</text>`;
    s += `<text x="${x0 + bw}" y="${H - 22}" text-anchor="middle" class="lab strong">${esc(r.history)}</text><text x="${x0 + bw}" y="${H - 8}" text-anchor="middle" class="lab">n=${r.n}</text>`;
  });
  $('byhist').innerHTML = s + '</svg>';
}

const pr = P.prior;
$('prior').innerHTML = `<p class="eyebrow">Prior learnt from the data</p><div class="tbl" style="margin-top:.8rem"><table style="min-width:0"><tbody>
  <tr><td>Population mean cycle μ₀</td><td class="num">${pr.cycleMean.toFixed(2)} d</td></tr>
  <tr><td>Between-woman SD τ</td><td class="num">${pr.betweenSD.toFixed(2)} d</td></tr>
  <tr><td>Within-woman SD σ₀</td><td class="num">${pr.withinSD.toFixed(2)} d</td></tr>
  <tr><td>Luteal mean</td><td class="num">${pr.lutealMean.toFixed(2)} d</td></tr>
  <tr><td>Luteal between / within SD</td><td class="num">${pr.lutealBetweenSD.toFixed(2)} / ${pr.lutealWithinSD.toFixed(2)} d</td></tr>
  <tr><td>Cycles used for the prior</td><td class="num">${pr.minValid}–${pr.maxValid} d</td></tr>
</tbody></table></div><p class="small muted" style="margin-top:.8rem">Between- and within-woman spread are about equal, so after roughly ${Math.round(pr.withinSD ** 2 / pr.betweenSD ** 2 * 1)} logged cycle the forecast already weighs your history as much as the population. Reference: Bull et al. report a mean of 29.3 days and a luteal phase of 12.4 days in 612,613 app-tracked cycles.</p>`;

$('bleed').innerHTML = P.bleedingProfile.slice(0, 9).map((b) => `<tr><td>Day ${b.day}</td><td class="num">${Math.round(b.pBleeding * 100)} %</td><td class="num">${b.meanScore ?? '—'}</td></tr>`).join('');
$('age').innerHTML = P.ageGroups.map((a) => `<tr><td>${esc(a.label)}</td><td class="num">${a.women}</td><td class="num">${a.cycles}</td><td class="num">${a.meanLength ?? '—'}</td></tr>`).join('');
$('sources').innerHTML = Object.values(SOURCES).map((s) => `<tr><td><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.short)}</a><br><span class="small muted">${esc(s.cite)}</span></td><td>${esc(s.kind)}</td><td class="small">${esc(s.used)}</td></tr>`).join('');
