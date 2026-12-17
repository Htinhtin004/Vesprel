// One-page doctor report. Same HTML from the server (shared link) and from the
// browser (offline demo). Self-contained: inline CSS and SVG, prints on A4/Letter.
import { cycleView, insights, careView, computeForecast } from './service.js';
import { fmtShort, addDays, diffDays } from './dates.js';
import { PROGRAMME_BY_ID } from './relieflearn.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtLong = (iso) => { const [y] = iso.split('-'); return `${fmtShort(iso)} ${y}`; };

function painChart(user, starts) {
  // pain around each of the last 6 periods, day −2 … +4
  const W = 640, H = 200, padL = 34, padB = 26, padT = 12;
  const rel = [-2, -1, 0, 1, 2, 3, 4];
  const x = (i) => padL + (i * (W - padL - 12)) / (rel.length - 1);
  const y = (v) => padT + (H - padT - padB) * (1 - v / 10);
  const recent = starts.slice(-6);
  let lines = '';
  recent.forEach((s, k) => {
    const pts = rel.map((r, i) => { const v = user.days[addDays(s, r)]?.pain; return Number.isFinite(v) ? `${x(i).toFixed(1)},${y(v).toFixed(1)}` : null; }).filter(Boolean);
    const shade = 0.25 + (0.75 * (k + 1)) / recent.length;
    if (pts.length > 1) lines += `<polyline points="${pts.join(' ')}" fill="none" stroke="#b8442c" stroke-opacity="${shade.toFixed(2)}" stroke-width="${k === recent.length - 1 ? 2.6 : 1.4}"/>`;
  });
  let grid = '';
  for (const v of [0, 2, 4, 6, 8, 10]) grid += `<line x1="${padL}" x2="${W - 12}" y1="${y(v)}" y2="${y(v)}" stroke="#ddd"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#666">${v}</text>`;
  const xl = rel.map((r, i) => `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#666">${r === 0 ? 'Day 1' : r < 0 ? `${r}` : `+${r}`}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Pain score from two days before to four days after the start of each of the last ${recent.length} periods">${grid}${xl}${lines}</svg>`;
}

export function renderReport(user, today, { shared = false, nonce = '' } = {}) {
  const cv = cycleView(user, today);
  const ins = insights(user, today);
  const care = careView(user, today);
  const f = computeForecast(user, today, 21);
  const starts = cv.rows.map((r) => r.start).reverse();
  const from = starts[Math.max(0, starts.length - 7)] ?? today;
  const rows = cv.rows.slice(0, 8).map((r) => `<tr><td>${fmtLong(r.start)}</td><td class="n">${r.length ?? '—'}</td><td class="n">${r.days ?? '—'}</td><td class="n">${r.peakPain ?? '—'}</td></tr>`).join('');
  const relief = ins.relief.rows.filter((r) => r.n > 0).map((r) => `<tr><td>${esc(r.name)}<br><span class="m">${esc(PROGRAMME_BY_ID[r.id].blurb)}</span></td><td class="n">${r.n}</td><td class="n">${r.raw.toFixed(1)}</td></tr>`).join('') || '<tr><td colspan="3">No rated sessions yet</td></tr>';
  const flags = care.result.items.length
    ? care.result.items.map((i) => `<li><b>${esc(i.title)}</b> <span class="lvl ${i.level}">${i.level === 'urgent' ? 'urgent' : i.level === 'doctor' ? 'discuss' : 'note'}</span><br><span class="m">${esc(i.detail)} (${esc(i.source)}; ${i.from === 'logs' ? 'from logs' : 'patient answer'})</span></li>`).join('')
    : '<li>No warning signs reported or detected.</li>';
  const symptomCounts = {};
  for (const [d, v] of Object.entries(user.days)) if (diffDays(today, d) <= 180 && diffDays(today, d) >= 0) for (const s of v.symptoms ?? []) symptomCounts[s] = (symptomCounts[s] ?? 0) + 1;
  const sym = Object.entries(symptomCounts).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${esc(s)} (${n})`).join(', ') || 'none logged';
  const p = f.prediction;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Vesprel period pain report</title>
<style>
:root{color-scheme:light}body{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1d1424;background:#fff;margin:0}
main{max-width:780px;margin:0 auto;padding:28px 20px 40px}h1{font-size:22px;margin:0 0 2px}h2{font-size:15px;margin:22px 0 8px;border-bottom:1px solid #e4dbe3;padding-bottom:4px}
.m{color:#5d5068;font-size:12px}table{width:100%;border-collapse:collapse;font-size:13px}td,th{text-align:left;padding:5px 6px;border-bottom:1px solid #eee;vertical-align:top}th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#5d5068}
.n{text-align:right;font-variant-numeric:tabular-nums}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.k{border:1px solid #e4dbe3;border-radius:8px;padding:8px}.k b{display:block;font-size:20px}
ul{padding-left:18px;margin:6px 0}li{margin-bottom:6px}.lvl{font-size:11px;border-radius:9px;padding:1px 7px;border:1px solid #ccc}.lvl.urgent{background:#fde2e6;border-color:#d23355}.lvl.doctor{background:#fff1dc;border-color:#c47a0f}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}button{font:inherit;padding:6px 12px;border-radius:8px;border:1px solid #bbb;background:#fff;cursor:pointer}
footer{margin-top:24px;font-size:11px;color:#5d5068}@media print{button{display:none}main{padding:0}}@media(max-width:560px){.grid{grid-template-columns:repeat(2,1fr)}}
</style></head><body><main>
<div class="top"><div><h1>Period pain report${user.profile.name ? `: ${esc(user.profile.name)}` : ''}</h1>
<div class="m">Created ${fmtLong(today)} by the Vesprel app · covers ${fmtLong(from)} to ${fmtLong(today)}${shared ? ' · shared read-only link' : ''}</div></div>
<button id="print" type="button">Print</button></div>
<div class="grid" style="margin-top:16px">
<div class="k"><b>${cv.mean ? cv.mean.toFixed(1) : '—'} d</b><span class="m">average cycle (${cv.lengths.length} cycles)</span></div>
<div class="k"><b>${cv.sd != null ? '±' + cv.sd.toFixed(1) : '—'} d</b><span class="m">cycle-to-cycle variation (SD)</span></div>
<div class="k"><b>${f.pain.peaks.length ? (f.pain.peaks.reduce((a, b) => a + b, 0) / f.pain.peaks.length).toFixed(1) : '—'}/10</b><span class="m">average peak pain, last ${f.pain.peaks.length} periods</span></div>
<div class="k"><b>${p ? fmtShort(p.mostLikely) : '—'}</b><span class="m">next period, most likely${p ? ` (${fmtShort(p.window[0])}–${fmtShort(p.window[1])})` : ''}</span></div>
</div>
<h2>Warning signs</h2><ul>${flags}</ul>
${care.result.endometriosis ? '<p class="m">One or more answers match symptoms listed in NICE NG73 for suspecting endometriosis. This report is not a diagnosis.</p>' : ''}
<h2>Pain around each period (0–10, darker = more recent)</h2>${painChart(user, starts)}
<h2>Recent cycles</h2><table><thead><tr><th>Period start</th><th class="n">Cycle length (d)</th><th class="n">Bleeding days</th><th class="n">Peak pain</th></tr></thead><tbody>${rows}</tbody></table>
<h2>Drug-free relief sessions (heat / TENS), self-rated</h2><table><thead><tr><th>Programme</th><th class="n">Sessions</th><th class="n">Avg. drop in pain</th></tr></thead><tbody>${relief}</tbody></table>
<h2>Other symptoms logged, last 6 months</h2><p>${sym}</p>
<footer>Generated by Vesprel, a prototype app. Patient-reported data; not a medical device and not a diagnosis. Screening criteria: NICE NG73, FIGO AUB System 1 (2018), CDC guidance on heavy menstrual bleeding, ACOG FAQ046.</footer>
</main><script${nonce ? ` nonce="${esc(nonce)}"` : ''}>document.getElementById('print').addEventListener('click', () => window.print());</script></body></html>`;
}
