// Small SVG charts. Thin marks, rounded data ends, recessive grid, text in text
// tokens, a <title> on every mark for hover/screen readers, and colours from CSS tokens.
import { raw, esc } from './ui.js';
import { fmtWeekday, fmtShort } from '../shared/dates.js';

const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);

/** Bar path with a 4px rounded top, square at the baseline. */
function bar(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/** Pain forecast: expected pain per day; opacity carries the cramp probability. */
export function forecastBars(days, { height = 170 } = {}) {
  const n = days.length;
  const W = Math.max(320, n * 44), H = height, padT = 22, padB = 38, padL = 4;
  const bw = Math.min(26, (W - padL * 2) / n - 10);
  const step = (W - padL * 2) / n;
  const y = (v) => padT + (H - padT - padB) * (1 - v / 10);
  let s = `<svg class="chart" style="min-width:${n * 42}px" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pain forecast for the next ${n} days">`;
  for (const v of [5, 10]) s += `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`;
  s += `<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="axis"/>`;
  days.forEach((d, i) => {
    const cx = padL + step * i + step / 2;
    const h = y(0) - y(Math.max(0.15, d.expected));
    const op = 0.35 + 0.65 * Math.min(1, d.pCramp);
    const label = `${fmtWeekday(d.date)} ${fmtShort(d.date)}: expected pain ${f1(d.expected)}/10, ${Math.round(d.pCramp * 100)} % chance of cramps`;
    s += `<g class="hit"><title>${esc(label)}</title><rect x="${cx - step / 2}" y="0" width="${step}" height="${H}" fill="transparent"/>`;
    s += `<path d="${bar(cx - bw / 2, y(0) - h, bw, h)}" class="bar-heat" fill-opacity="${op.toFixed(2)}"/>`;
    if (d.expected >= 1) s += `<text x="${cx}" y="${y(0) - h - 6}" text-anchor="middle" class="val">${f1(d.expected)}</text>`;
    s += `<text x="${cx}" y="${H - 20}" text-anchor="middle" class="lab">${i === 0 ? 'Today' : fmtWeekday(d.date)}</text>`;
    s += `<text x="${cx}" y="${H - 6}" text-anchor="middle" class="lab dim">${fmtShort(d.date).split(' ')[1]}</text></g>`;
  });
  return raw(s + '</svg>');
}

/** Live session: skin and heater-element temperature, the target and the 42 °C cut-off. */
export function liveChart(history, target) {
  const W = 440, H = 200, padL = 34, padR = 78, padT = 12, padB = 12;
  const lo = 33, hi = 52;
  const pts = history.slice(-600);
  const n = Math.max(pts.length, 60);
  const x = (i) => padL + (i * (W - padL - padR)) / (n - 1);
  const y = (v) => padT + (H - padT - padB) * (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo));
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Live skin temperature${target ? `, target ${target} °C` : ''}, safety cut-off 42 °C">`;
  for (const v of [35, 40, 45, 50]) s += `<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" class="lab">${v}°</text>`;
  s += `<line x1="${padL}" x2="${W - padR}" y1="${y(42)}" y2="${y(42)}" class="cutoff"/><text x="${W - padR + 6}" y="${y(42) + 4}" class="lab alert">42° cut-off</text>`;
  s += `<line x1="${padL}" x2="${W - padR}" y1="${y(50)}" y2="${y(50)}" class="cutoff dim"/><text x="${W - padR + 6}" y="${y(50) + 4}" class="lab dim">50° element</text>`;
  if (target) s += `<line x1="${padL}" x2="${W - padR}" y1="${y(target)}" y2="${y(target)}" class="target"/><text x="${W - padR + 6}" y="${y(target) + 4}" class="lab">${target}° target</text>`;
  if (pts.length > 1) {
    const line = (key) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
    s += `<path d="${line('element')}" class="line-element"/><path d="${line('skin')}" class="line-skin"/>`;
    const last = pts[pts.length - 1];
    s += `<circle cx="${x(pts.length - 1)}" cy="${y(last.skin)}" r="4.5" class="dot-skin"><title>Skin ${last.skin.toFixed(2)} °C</title></circle>`;
  } else {
    s += `<text x="${(W - padR + padL) / 2}" y="${H / 2}" text-anchor="middle" class="lab">Start a programme to see live temperatures</text>`;
  }
  return raw(s + '</svg>');
}

/** Morning temperature for the current cycle, with the coverline. */
export function bbtChart(points, coverline, ovulationDay, cycleLen = 30) {
  const W = 640, H = 200, padL = 44, padR = 16, padT = 14, padB = 28;
  if (!points.length) return raw('<p class="muted small">No morning temperatures logged this cycle. Log one each morning before getting up to let Vesprel confirm ovulation.</p>');
  const temps = points.map((p) => p.temp);
  const lo = Math.min(36.0, Math.floor((Math.min(...temps) - 0.1) * 10) / 10), hi = Math.max(37.2, Math.ceil((Math.max(...temps) + 0.1) * 10) / 10);
  const maxDay = Math.max(cycleLen, ...points.map((p) => p.day));
  const x = (d) => padL + ((d - 1) * (W - padL - padR)) / (maxDay - 1);
  const y = (v) => padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo));
  let s = `<svg class="chart" style="min-width:460px" viewBox="0 0 ${W} ${H}" role="img" aria-label="Morning temperature by cycle day">`;
  for (let v = Math.ceil(lo * 5) / 5; v <= hi + 1e-9; v += 0.2) s += `<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" class="lab">${v.toFixed(1)}</text>`;
  for (let d = 1; d <= maxDay; d += 7) s += `<text x="${x(d)}" y="${H - 8}" text-anchor="middle" class="lab">CD ${d}</text>`;
  if (coverline) s += `<line x1="${padL}" x2="${W - padR}" y1="${y(coverline)}" y2="${y(coverline)}" class="target"/><text x="${W - padR}" y="${y(coverline) - 6}" text-anchor="end" class="lab">coverline ${coverline.toFixed(2)}°</text>`;
  if (ovulationDay) s += `<line x1="${x(ovulationDay)}" x2="${x(ovulationDay)}" y1="${padT}" y2="${H - padB}" class="ov"/><text x="${x(ovulationDay) - 5}" y="${padT + 10}" text-anchor="end" class="lab">ovulation ≈ CD ${ovulationDay}</text>`;
  s += `<path d="${points.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)},${y(p.temp).toFixed(1)}`).join('')}" class="line-tens"/>`;
  for (const p of points) s += `<circle cx="${x(p.day)}" cy="${y(p.temp)}" r="4" class="dot-tens"><title>Cycle day ${p.day}: ${p.temp.toFixed(2)} °C</title></circle>`;
  return raw(s + '</svg>');
}

/** Population cycle lengths (bars) with this user's own cycles marked. */
export function lengthHistogram(hist, mine = []) {
  const W = 640, H = 190, padL = 8, padR = 8, padT = 16, padB = 30;
  const max = Math.max(...hist.map((h) => h.n));
  const step = (W - padL - padR) / hist.length;
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const binOf = (L) => (L <= 21 ? '≤21' : L >= 45 ? '45+' : String(L));
  const mineCount = {};
  for (const L of mine) mineCount[binOf(L)] = (mineCount[binOf(L)] ?? 0) + 1;
  const total = hist.reduce((a, h) => a + h.n, 0);
  let s = `<svg class="chart" style="min-width:460px" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cycle lengths in ${total.toLocaleString('en')} real cycles, with your cycles marked">`;
  s += `<line x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}" class="axis"/>`;
  hist.forEach((h, i) => {
    const x0 = padL + i * step + 1;
    const isMine = mineCount[h.bin];
    s += `<g class="hit"><title>${esc(h.bin)} days: ${h.n} of ${total} cycles (${((100 * h.n) / total).toFixed(1)} %)${isMine ? ` · you: ${isMine}` : ''}</title>`;
    s += `<path d="${bar(x0, y(h.n), step - 2, y(0) - y(h.n), 3)}" class="${isMine ? 'bar-tens' : 'bar-muted'}"/>`;
    if (isMine) s += `<circle cx="${x0 + (step - 2) / 2}" cy="${y(h.n) - 9}" r="4.5" class="dot-tens"/>`;
    if (i % 3 === 0 || h.bin === '28') s += `<text x="${x0 + (step - 2) / 2}" y="${H - 12}" text-anchor="middle" class="lab">${esc(h.bin)}</text>`;
    s += '</g>';
  });
  return raw(s + '</svg>');
}

/** ReliefLearn: estimated average relief per programme with a 90 % interval. */
export function reliefChart(rows, bestId) {
  const W = 480, rowH = 44, padL = 104, padR = 78, padT = 16;
  const H = padT + rows.length * rowH + 22;
  const lo = -1, hi = 5;
  const x = (v) => padL + ((Math.max(lo, Math.min(hi, v)) - lo) * (W - padL - padR)) / (hi - lo);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Estimated pain relief per programme">`;
  for (let v = 0; v <= 4; v++) s += `<line x1="${x(v)}" x2="${x(v)}" y1="${padT - 6}" y2="${H - 22}" class="grid"/><text x="${x(v)}" y="${H - 6}" text-anchor="middle" class="lab">${v}</text>`;
  rows.forEach((r, i) => {
    const cy = padT + i * rowH + rowH / 2;
    const cls = r.id === bestId ? 'bar-heat' : r.allowed ? 'bar-tens' : 'bar-muted';
    s += `<g class="hit"><title>${esc(r.name)}: average relief ${f1(r.mean)} points (90 % range ${f1(r.lo)} to ${f1(r.hi)}), ${r.n} rated session${r.n === 1 ? '' : 's'}${r.allowed ? '' : ' · not allowed for your health profile'}</title>`;
    s += `<text x="${padL - 10}" y="${cy + 4}" text-anchor="end" class="lab strong">${esc(r.name)}</text>`;
    s += `<line x1="${x(r.lo)}" x2="${x(r.hi)}" y1="${cy}" y2="${cy}" class="whisker"/>`;
    s += `<rect x="${x(0)}" y="${cy - 7}" width="${Math.max(2, x(r.mean) - x(0))}" height="14" rx="4" class="${cls}"/>`;
    s += `<text x="${W - padR + 8}" y="${cy + 4}" class="lab mono">${f1(r.mean)} · n=${r.n}</text></g>`;
  });
  return raw(s + '</svg>');
}

/** Peak pain per period, oldest → newest. */
export function peaksChart(peaks) {
  const W = 480, H = 180, padL = 28, padR = 16, padT = 16, padB = 28;
  if (peaks.length < 2) return raw('<p class="muted small">Log pain on at least two periods to see a trend.</p>');
  const x = (i) => padL + (i * (W - padL - padR)) / (peaks.length - 1);
  const y = (v) => padT + (H - padT - padB) * (1 - v / 10);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Peak period pain over your last ${peaks.length} periods">`;
  for (const v of [0, 5, 10]) s += `<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" class="lab">${v}</text>`;
  s += `<path d="${peaks.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.peak)}`).join('')}" class="line-skin"/>`;
  peaks.forEach((p, i) => {
    s += `<circle cx="${x(i)}" cy="${y(p.peak)}" r="5" class="dot-skin"><title>Period starting ${fmtShort(p.start)}: peak pain ${p.peak}/10</title></circle>`;
    s += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="lab">${fmtShort(p.start)}</text>`;
  });
  return raw(s + '</svg>');
}
