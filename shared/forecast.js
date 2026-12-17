// Vesprel Forecast: when the next period starts, and how much it is likely to hurt.
//
// 1. Cycle length. A normal–normal (empirical Bayes) model. The population prior
//    (mean, between-person SD, within-person SD) comes from 1,665 real cycles in
//    the Marquette University Fehring dataset (see scripts/build-data.mjs). Each
//    logged cycle pulls the estimate toward the user's own history.
// 2. Morning temperature. The "three-over-six" rule finds the post-ovulation
//    temperature shift. Once ovulation is known, next period = ovulation day +
//    luteal phase, which varies much less than whole cycles do.
// 3. Pain. The start-day distribution is convolved with a pain-by-period-day
//    curve. The curve starts from the clinical description of primary
//    dysmenorrhoea (pain from just before bleeding, peak on day 1, fading over
//    days 2–3) and is personalised from the user's own pain logs.

import { addDays, diffDays, compareISO } from './dates.js';

/** Pain shape relative to period day 1 (index 0 = first bleeding day), as a
 *  fraction of the person's typical peak. Literature-shaped prior. */
export const PAIN_SHAPE_PRIOR = Object.freeze({ '-2': 0.05, '-1': 0.3, 0: 1.0, 1: 0.7, 2: 0.35, 3: 0.12, 4: 0.04 });
export const PAIN_SHAPE_DAYS = [-2, -1, 0, 1, 2, 3, 4];
/** Typical peak pain prior (0–10) before the user has logged any periods. */
export const SEVERITY_PRIOR = 5;
/** Fraction of peak above which a day counts as a "cramp day". */
const CRAMP_FRACTION = 0.3;

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---------------------------------------------------------------- normal maths
export function normCdf(x) {
  // Abramowitz–Stegun 7.1.26 via erf, |error| < 1.5e-7
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** P(day = k) for a normal(mu, sd) rounded to integer days. */
export function discreteNormal(mu, sd, k) {
  return normCdf((k + 0.5 - mu) / sd) - normCdf((k - 0.5 - mu) / sd);
}

// -------------------------------------------------------------- cycle lengths
/** Cycle lengths from a sorted list of period start dates. Gaps longer than
 *  `prior.maxValid` are treated as missed logs, not real cycles. */
export function cycleLengths(starts, prior) {
  const sorted = [...starts].sort(compareISO);
  const out = [];
  for (let i = 1; i < sorted.length; i++) {
    const L = diffDays(sorted[i], sorted[i - 1]);
    if (L >= prior.minValid && L <= prior.maxValid) out.push(L);
  }
  return out;
}

/** Shrinkage estimate of a person's quantity (cycle or luteal length).
 *  Returns the predictive mean and SD for their next value. */
export function personalEstimate(values, { mu0, tau, sigma0, k0 = 4, recent = 12 }) {
  const xs = values.slice(-recent);
  const n = xs.length;
  const xbar = n ? mean(xs) : mu0;
  const ss = xs.reduce((a, x) => a + (x - xbar) ** 2, 0);
  // Within-person spread: pooled with k0 pseudo-observations at the population value.
  const sigma = Math.sqrt((k0 * sigma0 ** 2 + ss) / (k0 + Math.max(n - 1, 0)));
  const precision = 1 / tau ** 2 + n / sigma ** 2;
  const post = (mu0 / tau ** 2 + (n ? xbar * n : 0) / sigma ** 2) / precision;
  return { mean: post, sd: Math.sqrt(sigma ** 2 + 1 / precision), within: sigma, n, weightOwn: (n / sigma ** 2) / precision };
}

export function personalCycle(lengths, prior) {
  return personalEstimate(lengths, { mu0: prior.cycleMean, tau: prior.betweenSD, sigma0: prior.withinSD });
}

export function personalLuteal(luteals, prior) {
  return personalEstimate(luteals, { mu0: prior.lutealMean, tau: prior.lutealBetweenSD, sigma0: prior.lutealWithinSD });
}

// ------------------------------------------------------- morning temperature
/** Three-over-six rule. `readings` = [{ day: cycleDay, temp: °C }].
 *  Returns { ovulationDay, shiftDay, coverline } or null. */
export function detectOvulation(readings) {
  const r = readings
    .filter((x) => Number.isFinite(x.temp) && x.temp > 34 && x.temp < 39 && Number.isInteger(x.day) && x.day >= 1)
    .sort((a, b) => a.day - b.day);
  for (let i = 6; i + 2 < r.length; i++) {
    const prev = r.slice(i - 6, i);
    // the six "low" readings must span no more than 8 days (allow two missed mornings)
    if (r[i - 1].day - r[i - 6].day > 7) continue;
    if (r[i + 2].day - r[i].day !== 2) continue; // three consecutive mornings
    const coverline = Math.max(...prev.map((x) => x.temp));
    const three = [r[i], r[i + 1], r[i + 2]];
    if (three.every((x) => x.temp > coverline) && r[i + 2].temp >= coverline + 0.2 - 1e-9) {
      return { ovulationDay: r[i].day - 1, shiftDay: r[i].day, coverline: Math.round(coverline * 100) / 100 };
    }
  }
  return null;
}

// --------------------------------------------------------------- prediction
/** Combine a history-based cycle-length estimate with a known ovulation day
 *  (cycle day number). Cycle length = ovulation day + luteal length. */
export function withOvulation(mu, sd, ovulationDay, luteals, prior) {
  const lut = personalLuteal(luteals, prior);
  const muB = ovulationDay + lut.mean;
  const sdB = Math.sqrt(lut.sd ** 2 + prior.ovulationDetectSD ** 2);
  const w1 = 1 / sd ** 2, w2 = 1 / sdB ** 2;
  return { mu: (mu * w1 + muB * w2) / (w1 + w2), sd: Math.sqrt(1 / (w1 + w2)) };
}

/**
 * Predict the next period start.
 * @param {object} p
 * @param {string[]} p.starts      period start dates (any order)
 * @param {Array}    p.bbt         [{date, temp}] morning temperatures
 * @param {number[]} p.luteals     user's past luteal lengths (from earlier temperature-confirmed cycles)
 * @param {string}   p.today
 * @param {object}   prior         population prior
 */
export function predictNextStart({ starts, bbt = [], luteals = [], today }, prior) {
  const sorted = [...starts].sort(compareISO).filter((s) => compareISO(s, today) <= 0);
  if (!sorted.length) return null;
  const lastStart = sorted[sorted.length - 1];
  const lengths = cycleLengths(sorted, prior);
  const hist = personalCycle(lengths, prior);
  let mu = hist.mean;
  let sd = hist.sd;
  let method = lengths.length ? 'history' : 'population';
  let ovulation = null;

  const cycleBbt = bbt
    .filter((x) => compareISO(x.date, lastStart) >= 0 && compareISO(x.date, today) <= 0)
    .map((x) => ({ day: diffDays(x.date, lastStart) + 1, temp: x.temp }));
  const ov = detectOvulation(cycleBbt);
  if (ov) {
    ({ mu, sd } = withOvulation(mu, sd, ov.ovulationDay, luteals, prior));
    method = 'temperature';
    ovulation = { ...ov, date: addDays(lastStart, ov.ovulationDay - 1) };
  }

  // Distribution over start offsets (days after lastStart), conditioned on the
  // period not having started before today (today itself is still possible).
  const todayOffset = diffDays(today, lastStart);
  const lo = Math.max(todayOffset, Math.floor(mu - 4.5 * sd));
  const hi = Math.max(lo + 1, Math.ceil(mu + 4.5 * sd));
  let dist = [];
  for (let k = lo; k <= hi; k++) dist.push({ offset: k, p: discreteNormal(mu, sd, k) });
  let total = dist.reduce((a, x) => a + x.p, 0);
  const overdue = todayOffset > mu + 2 * sd;
  if (total < 1e-6) {
    // Far past every plausible date: spread over the next few days.
    dist = [0, 1, 2, 3].map((d) => ({ offset: todayOffset + d, p: 0.25 }));
    total = 1;
  }
  dist = dist.map((x) => ({ ...x, p: x.p / total, date: addDays(lastStart, x.offset) })).filter((x) => x.p > 1e-5);
  const kept = dist.reduce((a, x) => a + x.p, 0);
  dist = dist.map((x) => ({ ...x, p: x.p / kept }));

  // 80 % window from the conditional distribution
  let acc = 0, wStart = null, wEnd = null, best = dist[0];
  for (const x of dist) {
    if (x.p > best.p) best = x;
    acc += x.p;
    if (wStart === null && acc >= 0.1) wStart = x.date;
    if (wEnd === null && acc >= 0.9) wEnd = x.date;
  }
  return {
    lastStart,
    cycleDay: todayOffset + 1,
    meanLength: mu,
    sd,
    method,
    ovulation,
    overdue,
    mostLikely: best.date,
    window: [wStart ?? dist[0].date, wEnd ?? dist[dist.length - 1].date],
    dist,
    history: { n: hist.n, mean: hist.mean, weightOwn: hist.weightOwn, lengths },
  };
}

// --------------------------------------------------------------------- pain
/** Learn typical peak pain and per-day shape from logs. `periods` = sorted starts,
 *  `painByDate` = Map/obj date -> 0..10 */
export function learnPain(starts, painByDate, today) {
  const peaks = [];
  const byRel = Object.fromEntries(PAIN_SHAPE_DAYS.map((d) => [d, []]));
  for (const s of starts) {
    if (compareISO(s, today) > 0) continue;
    const vals = [];
    for (const d of PAIN_SHAPE_DAYS) {
      const date = addDays(s, d);
      const v = painByDate[date];
      if (Number.isFinite(v)) { vals.push([d, v]); }
    }
    const inPeak = vals.filter(([d]) => d >= 0 && d <= 1).map(([, v]) => v);
    if (inPeak.length) {
      const pk = Math.max(...inPeak);
      peaks.push(pk);
      if (pk > 0) for (const [d, v] of vals) byRel[d].push(Math.min(1.2, v / pk));
    }
  }
  const k0 = 2;
  const severity = (SEVERITY_PRIOR * k0 + peaks.reduce((a, b) => a + b, 0)) / (k0 + peaks.length);
  const shape = {};
  for (const d of PAIN_SHAPE_DAYS) {
    const xs = byRel[d];
    shape[d] = (PAIN_SHAPE_PRIOR[d] * 3 + xs.reduce((a, b) => a + b, 0)) / (3 + xs.length);
  }
  const lastPeaks = peaks.slice(-6);
  return { severity, shape, nPeriods: peaks.length, peaks: lastPeaks };
}

/** Daily pain forecast for `days` days from `today`. */
export function painForecast(prediction, pain, today, days = 21) {
  const shapeAt = (rel) => (rel >= -2 && rel <= 4 ? pain.shape[rel] : 0);
  // possible start dates with probabilities: the current period (certain), next, and the one after
  const sources = [];
  if (prediction) {
    sources.push({ date: prediction.lastStart, p: 1 });
    for (const x of prediction.dist) sources.push({ date: x.date, p: x.p });
    // second start ≈ next + another cycle; approximate with a shifted, widened normal
    const muNext = prediction.meanLength, sd2 = prediction.sd * Math.SQRT2;
    for (const x of prediction.dist) {
      if (x.p < 0.01) continue;
      for (let k = Math.floor(muNext - 3 * sd2); k <= Math.ceil(muNext + 3 * sd2); k++) {
        const p = x.p * discreteNormal(muNext, sd2, k);
        if (p > 1e-4) sources.push({ date: addDays(x.date, k), p });
      }
    }
  }
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    let expected = 0, pCramp = 0, pBleed = 0;
    for (const s of sources) {
      const rel = diffDays(date, s.date);
      if (rel < -2 || rel > 4) continue;
      const f = shapeAt(rel);
      expected += s.p * f;
      if (f >= CRAMP_FRACTION) pCramp += s.p;
      if (rel >= 0 && rel <= 4) pBleed += s.p;
    }
    out.push({
      date,
      expected: Math.min(10, pain.severity * expected),
      pCramp: Math.min(1, pCramp),
      pBleed: Math.min(1, pBleed),
    });
  }
  return out;
}

/** Probability that at least one cramp day falls in [today, today + nDays − 1],
 *  and how strong the peak would be. Days are not independent (they share one
 *  start date), so this sums over start dates rather than multiplying days. */
export function crampOutlook(prediction, pain, today, nDays = 2) {
  const peakIfCramps = Math.max(1, Math.min(10, Math.round(pain.severity * Math.max(...PAIN_SHAPE_DAYS.map((d) => pain.shape[d])))));
  if (!prediction) return { pCramp: 0, peakIfCramps };
  const crampRels = PAIN_SHAPE_DAYS.filter((d) => pain.shape[d] >= CRAMP_FRACTION);
  const hits = (start) => crampRels.some((rel) => {
    const off = diffDays(addDays(start, rel), today);
    return off >= 0 && off < nDays;
  });
  let p = hits(prediction.lastStart) ? 1 : 0;
  if (p < 1) for (const x of prediction.dist) if (hits(x.date)) p += x.p;
  return { pCramp: Math.min(1, p), peakIfCramps };
}
