#!/usr/bin/env node
// Builds Vesprel's population priors and forecast backtest from the real
// Marquette University menstrual-cycle dataset (Fehring et al.).
//
//   input : data/raw/FedCycleData071012.csv   (1,665 cycles, 159 women)
//   output: data/processed/cycles.csv         (only the cycle columns we use; no demographics)
//           data/processed/summary.json       (everything below, for humans)
//           shared/population-data.js         (the same, as an ES module the app imports)
//
// Run: npm run data
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { predictNextStart, withOvulation, personalLuteal } from '../shared/forecast.js';
import { addDays } from '../shared/dates.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(root, 'data/raw/FedCycleData071012.csv');

// ------------------------------------------------------------------ CSV parse
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const rawText = readFileSync(RAW, 'utf8').replace(/^﻿/, '');
const sha256 = createHash('sha256').update(readFileSync(RAW)).digest('hex');
const [header, ...body] = parseCSV(rawText);
const col = Object.fromEntries(header.map((h, i) => [h.trim(), i]));
const num = (r, name) => {
  const v = (r[col[name]] ?? '').trim();
  if (v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const DAY_COLS = ['MensesScoreDayOne', 'MensesScoreDayTwo', 'MensesScoreDayThree', 'MensesScoreDayFour', 'MensesScoreDayFive',
  'MensesScoreDaySix', 'MensesScoreDaySeven', 'MensesScoreDayEight', 'MensesScoreDayNine', 'MensesScoreDayTen',
  'MensesScoreDay11', 'MensesScoreDay12', 'MensesScoreDay13', 'MensesScoreDay14', 'MensesScoreDay15'];

// --------------------------------------------------------------- tidy cycles
const idMap = new Map();
const ageOf = new Map();
const cycles = [];
for (const r of body) {
  const cid = (r[col.ClientID] ?? '').trim();
  if (!cid) continue;
  if (!idMap.has(cid)) idMap.set(cid, `W${String(idMap.size + 1).padStart(3, '0')}`);
  const woman = idMap.get(cid);
  const age = num(r, 'Age');
  if (age !== null && !ageOf.has(woman)) ageOf.set(woman, age);
  const length = num(r, 'LengthofCycle');
  if (length === null) continue;
  cycles.push({
    woman,
    cycle: num(r, 'CycleNumber'),
    length,
    ovulationDay: num(r, 'EstimatedDayofOvulation'),
    luteal: num(r, 'LengthofLutealPhase'),
    menses: num(r, 'LengthofMenses'),
    unusualBleeding: num(r, 'UnusualBleeding'),
    bleeding: DAY_COLS.map((c) => num(r, c)),
  });
}
for (const c of cycles) c.age = ageOf.get(c.woman) ?? null;
cycles.sort((a, b) => (a.woman < b.woman ? -1 : a.woman > b.woman ? 1 : a.cycle - b.cycle));

const byWoman = new Map();
for (const c of cycles) {
  if (!byWoman.has(c.woman)) byWoman.set(c.woman, []);
  byWoman.get(c.woman).push(c);
}

// ---------------------------------------------------------------- statistics
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)); };
const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); const p = (s.length - 1) * q; const lo = Math.floor(p); return s[lo] + (s[Math.ceil(p)] - s[lo]) * (p - lo); };
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const pct = (n, d) => r1((100 * n) / d);

const MIN_VALID = 18, MAX_VALID = 50;

/** One-way random-effects variance decomposition (method of moments). */
function decompose(groups) {
  const gs = groups.filter((g) => g.length >= 2);
  const all = gs.flat();
  const grand = mean(all);
  let ssw = 0, dfw = 0;
  for (const g of gs) { const m = mean(g); ssw += g.reduce((a, x) => a + (x - m) ** 2, 0); dfw += g.length - 1; }
  const within = ssw / dfw;
  const means = gs.map(mean);
  const avgInvN = mean(gs.map((g) => 1 / g.length));
  const between = Math.max(0.25, sd(means) ** 2 - within * avgInvN);
  return { mean: grand, withinSD: Math.sqrt(within), betweenSD: Math.sqrt(between), women: gs.length, n: all.length };
}

function priorFrom(womenIds) {
  const lengthGroups = [], lutealGroups = [];
  for (const w of womenIds) {
    const cs = byWoman.get(w);
    lengthGroups.push(cs.map((c) => c.length).filter((L) => L >= MIN_VALID && L <= MAX_VALID));
    lutealGroups.push(cs.map((c) => c.luteal).filter((x) => x !== null && x >= 6 && x <= 20));
  }
  const L = decompose(lengthGroups), T = decompose(lutealGroups);
  return {
    cycleMean: L.mean, betweenSD: L.betweenSD, withinSD: L.withinSD,
    lutealMean: T.mean, lutealBetweenSD: T.betweenSD, lutealWithinSD: T.withinSD,
    minValid: MIN_VALID, maxValid: MAX_VALID, ovulationDetectSD: 1.0,
  };
}

const allWomen = [...byWoman.keys()];
const priorAll = priorFrom(allWomen);
const lengths = cycles.map((c) => c.length);
const ovs = cycles.map((c) => c.ovulationDay).filter((x) => x !== null);
const luteals = cycles.map((c) => c.luteal).filter((x) => x !== null && x >= 6 && x <= 20);
const menses = cycles.map((c) => c.menses).filter((x) => x !== null);

const hist = {};
for (const L of lengths) { const k = L >= 45 ? '45+' : L <= 21 ? '≤21' : String(L); hist[k] = (hist[k] ?? 0) + 1; }
const histogram = ['≤21', ...Array.from({ length: 23 }, (_, i) => String(22 + i)), '45+'].map((k) => ({ bin: k, n: hist[k] ?? 0 }));

const bleedingProfile = Array.from({ length: 10 }, (_, d) => {
  const withPeriodThatLong = cycles.filter((c) => c.menses !== null);
  const scores = withPeriodThatLong.map((c) => c.bleeding[d]).filter((x) => x !== null && x > 0);
  return { day: d + 1, pBleeding: r2(scores.length / withPeriodThatLong.length), meanScore: scores.length ? r2(mean(scores)) : null };
});

const ageGroups = [['under 25', 0, 25], ['25–29', 25, 30], ['30–34', 30, 35], ['35–39', 35, 40], ['40+', 40, 99]].map(([label, lo, hi]) => {
  const xs = cycles.filter((c) => c.age !== null && c.age >= lo && c.age < hi).map((c) => c.length);
  const women = new Set(cycles.filter((c) => c.age !== null && c.age >= lo && c.age < hi).map((c) => c.woman)).size;
  return { label, cycles: xs.length, women, meanLength: xs.length ? r1(mean(xs)) : null };
});

// Per-woman regularity (FIGO 2018: variation of more than 7–9 days = irregular)
let irregular = 0, eligible = 0;
for (const cs of byWoman.values()) {
  if (cs.length < 3) continue;
  eligible++;
  const xs = cs.map((c) => c.length);
  if (Math.max(...xs) - Math.min(...xs) > 7) irregular++;
}

// ------------------------------------------------------------------ backtest
// 5-fold by woman: priors are learnt from the other 80 % of women, so nobody's
// own cycles are used to build the prior that predicts them.
const fold = (w) => parseInt(createHash('sha256').update(w).digest('hex').slice(0, 8), 16) % 5;
const priors = [0, 1, 2, 3, 4].map((f) => priorFrom(allWomen.filter((w) => fold(w) !== f)));

const rec = { naive28: [], calendarMean: [], vesprel: [], vesprelOv: [] };
const covered = { vesprel: [0, 0], vesprelOv: [0, 0] };
const byHistory = {};
const T0 = '2020-01-01';
for (const [w, cs] of byWoman) {
  const prior = priors[fold(w)];
  const starts = [T0];
  for (const c of cs) starts.push(addDays(starts[starts.length - 1], c.length));
  for (let k = 1; k < cs.length; k++) {
    const truth = cs[k].length;
    const histStarts = starts.slice(0, k + 1); // starts of cycles 0..k → k complete lengths known
    const today = histStarts[histStarts.length - 1];
    const pred = predictNextStart({ starts: histStarts, today }, prior);
    const prevLengths = cs.slice(0, k).map((c) => c.length);
    const calMean = mean(prevLengths.slice(-12));
    const e28 = Math.abs(truth - 28), eCal = Math.abs(truth - Math.round(calMean)), eL = Math.abs(truth - Math.round(pred.meanLength));
    rec.naive28.push(e28); rec.calendarMean.push(eCal); rec.vesprel.push(eL);
    const inWin = (lo, hi) => { const t = addDays(today, truth); return t >= lo && t <= hi; };
    covered.vesprel[0] += inWin(pred.window[0], pred.window[1]) ? 1 : 0; covered.vesprel[1]++;
    const bucket = k === 1 ? '1' : k === 2 ? '2' : k <= 5 ? '3–5' : k <= 11 ? '6–11' : '12+';
    (byHistory[bucket] ??= { naive28: [], vesprel: [] });
    byHistory[bucket].naive28.push(e28); byHistory[bucket].vesprel.push(eL);

    const ov = cs[k].ovulationDay;
    if (ov !== null && ov >= 6 && ov < truth) {
      const pastLuteal = cs.slice(0, k).map((c) => c.luteal).filter((x) => x !== null && x >= 6 && x <= 20);
      const { mu, sd: s } = withOvulation(pred.meanLength, pred.sd, ov, pastLuteal, prior);
      rec.vesprelOv.push(Math.abs(truth - Math.round(mu)));
      const lo = Math.round(mu - 1.2816 * s), hi = Math.round(mu + 1.2816 * s);
      covered.vesprelOv[0] += truth >= lo && truth <= hi ? 1 : 0; covered.vesprelOv[1]++;
    }
  }
}
const summarise = (errs) => ({
  n: errs.length,
  mae: r2(mean(errs)),
  medianAE: quantile(errs, 0.5),
  within1: pct(errs.filter((e) => e <= 1).length, errs.length),
  within2: pct(errs.filter((e) => e <= 2).length, errs.length),
  within3: pct(errs.filter((e) => e <= 3).length, errs.length),
});
const backtest = {
  design: '5-fold cross-validation by woman; each cycle predicted from that woman’s earlier cycles only',
  methods: {
    naive28: { label: 'Assume 28 days', ...summarise(rec.naive28) },
    calendarMean: { label: 'Average of your past cycles', ...summarise(rec.calendarMean) },
    vesprel: { label: 'Vesprel (history + population prior)', ...summarise(rec.vesprel), coverage80: pct(...covered.vesprel) },
    vesprelOv: { label: 'Vesprel + ovulation detected', ...summarise(rec.vesprelOv), coverage80: pct(...covered.vesprelOv), note: 'Prediction made after ovulation is confirmed, so it is a shorter-range forecast. The dataset’s ovulation day (fertility monitor + cervical mucus) stands in for the temperature-detected day.' },
  },
  byHistory: ['1', '2', '3–5', '6–11', '12+'].filter((b) => byHistory[b]).map((b) => ({ history: b, n: byHistory[b].vesprel.length, naive28: r2(mean(byHistory[b].naive28)), vesprel: r2(mean(byHistory[b].vesprel)) })),
};

// -------------------------------------------------------------------- output
const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v]));
const summary = {
  source: {
    name: 'Menstrual Cycle Data (FedCycleData071012)',
    authors: 'Fehring RJ, Marquette University College of Nursing, Institute for Natural Family Planning',
    url: 'https://epublications.marquette.edu/data_nfp/7/',
    mirror: 'https://raw.githubusercontent.com/technojam/Data-crew/main/FedCycleData071012.csv',
    sha256,
    note: 'De-identified cycle charts from women using the Marquette Model of natural family planning. Only cycle columns are kept in data/processed; demographic and sexual-activity columns are dropped.',
  },
  counts: { cycles: cycles.length, women: byWoman.size },
  cycleLength: {
    mean: r1(mean(lengths)), sd: r1(sd(lengths)), median: quantile(lengths, 0.5),
    p10: quantile(lengths, 0.1), p90: quantile(lengths, 0.9), min: Math.min(...lengths), max: Math.max(...lengths),
    pctExactly28: pct(lengths.filter((L) => L === 28).length, lengths.length),
    pctWithin24to38: pct(lengths.filter((L) => L >= 24 && L <= 38).length, lengths.length),
    histogram,
  },
  ovulationDay: { mean: r1(mean(ovs)), sd: r1(sd(ovs)), n: ovs.length },
  lutealPhase: { mean: r1(mean(luteals)), sd: r1(sd(luteals)), n: luteals.length },
  menses: { mean: r1(mean(menses)), sd: r1(sd(menses)), pctOver8Days: pct(menses.filter((m) => m > 8).length, menses.length) },
  bleedingProfile,
  ageGroups,
  regularity: { women: eligible, pctVariationOver7Days: pct(irregular, eligible) },
  prior: round(priorAll),
  backtest,
};

writeFileSync(join(root, 'data/processed/summary.json'), JSON.stringify(summary, null, 2) + '\n');
const csvOut = ['woman,cycle,length,ovulation_day,luteal_length,menses_length,unusual_bleeding,' + DAY_COLS.map((_, i) => `bleed_d${i + 1}`).join(',')]
  .concat(cycles.map((c) => [c.woman, c.cycle, c.length, c.ovulationDay ?? '', c.luteal ?? '', c.menses ?? '', c.unusualBleeding ?? '', ...c.bleeding.map((x) => x ?? '')].join(',')));
writeFileSync(join(root, 'data/processed/cycles.csv'), csvOut.join('\n') + '\n');
writeFileSync(join(root, 'shared/population-data.js'),
  `// GENERATED by scripts/build-data.mjs from data/raw/FedCycleData071012.csv. Do not edit by hand.\n` +
  `export const POPULATION = ${JSON.stringify(summary, null, 2)};\n` +
  `export const PRIOR = POPULATION.prior;\n`);

console.log(`cycles ${summary.counts.cycles} · women ${summary.counts.women} · mean ${summary.cycleLength.mean} d (sd ${summary.cycleLength.sd})`);
console.log('prior', summary.prior);
for (const m of Object.values(backtest.methods)) console.log(`${m.label.padEnd(40)} MAE ${m.mae}  ±2d ${m.within2}%  n=${m.n}${m.coverage80 !== undefined ? `  80%-window coverage ${m.coverage80}%` : ''}`);
console.log('by history', backtest.byHistory);
