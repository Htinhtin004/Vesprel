// Vesprel's application logic, written once and used in two places:
//  - server/index.js runs it behind the HTTPS API with an encrypted store
//  - web/app/api.js runs it in the browser for the offline / no-server demo
// Every function takes the user record and returns plain JSON.

import { PRIOR, POPULATION } from './population-data.js';
import { addDays, diffDays, compareISO, isISODate, fmtShort, fmtRange } from './dates.js';
import { predictNextStart, learnPain, painForecast, crampOutlook, detectOvulation, cycleLengths } from './forecast.js';
import { learn, PROGRAMMES, PROGRAMME_BY_ID } from './relieflearn.js';
import { checkTherapy, allowedProgrammes, HEALTH_QUESTIONS } from './safety-gate.js';
import { screen, QUESTIONS } from './screening.js';

export class ServiceError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}
const bad = (msg, details) => new ServiceError(400, msg, details);

export const SYMPTOMS = Object.freeze(['cramps', 'back pain', 'headache', 'bloating', 'nausea', 'tired', 'low mood', 'breast tenderness', 'acne', 'diarrhoea', 'leg pain', 'trouble sleeping']);
const PLACEMENTS = ['front', 'back'];
const PROGRAMME_IDS = PROGRAMMES.map((p) => p.id);

export function newId() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

// ----------------------------------------------------------------- helpers
export function periodStarts(user) {
  return [...new Set(user.periods.map((p) => p.start))].sort(compareISO);
}
function painByDate(user) {
  const out = {};
  for (const [d, v] of Object.entries(user.days)) if (Number.isFinite(v.pain)) out[d] = v.pain;
  return out;
}
function bbtList(user) {
  return Object.entries(user.days).filter(([, v]) => Number.isFinite(v.bbt)).map(([date, v]) => ({ date, temp: v.bbt })).sort((a, b) => compareISO(a.date, b.date));
}
/** Luteal lengths from completed cycles where morning temperature showed ovulation. */
export function lutealHistory(user) {
  const starts = periodStarts(user), bbt = bbtList(user), out = [];
  for (let i = 1; i < starts.length; i++) {
    const L = diffDays(starts[i], starts[i - 1]);
    const rs = bbt.filter((x) => compareISO(x.date, starts[i - 1]) >= 0 && compareISO(x.date, starts[i]) < 0).map((x) => ({ day: diffDays(x.date, starts[i - 1]) + 1, temp: x.temp }));
    const ov = detectOvulation(rs);
    if (ov) { const lut = L - ov.ovulationDay; if (lut >= 6 && lut <= 20) out.push(lut); }
  }
  return out;
}
function currentPeriod(user, today) {
  const p = [...user.periods].sort((a, b) => compareISO(a.start, b.start)).filter((x) => compareISO(x.start, today) <= 0).pop();
  if (!p) return null;
  const end = p.end ?? addDays(p.start, 4);
  return compareISO(today, end) <= 0 && diffDays(today, p.start) <= 10 ? { ...p, day: diffDays(today, p.start) + 1 } : null;
}

// ---------------------------------------------------------------- forecast
export function computeForecast(user, today, days = 21) {
  const starts = periodStarts(user);
  const prediction = predictNextStart({ starts, bbt: bbtList(user), luteals: lutealHistory(user), today }, PRIOR);
  const pain = learnPain(starts, painByDate(user), today);
  const daily = prediction ? painForecast(prediction, pain, today, days) : [];
  const outlook = crampOutlook(prediction, pain, today, 2);
  let phase = 'unknown';
  const inPeriod = currentPeriod(user, today);
  if (inPeriod) phase = 'period';
  else if (prediction) {
    const ovDay = prediction.ovulation?.ovulationDay ?? Math.round(prediction.meanLength - PRIOR.lutealMean);
    const cd = prediction.cycleDay;
    const toNext = diffDays(prediction.mostLikely, today);
    if (toNext <= 3) phase = 'premenstrual';
    else if (cd < ovDay - 1) phase = 'follicular';
    else if (cd <= ovDay + 1) phase = 'ovulation';
    else phase = 'luteal';
  }
  const strip = prediction ? { ...prediction, dist: prediction.dist.filter((x) => x.p >= 0.01).map((x) => ({ date: x.date, p: Math.round(x.p * 1000) / 1000 })) } : null;
  return { prediction: strip, pain, days: daily, outlook, phase, inPeriod };
}

function headlineFor(f, today) {
  const p = f.prediction;
  if (!p) return { title: 'Log your last period to start', sub: 'Vesprel needs one period start date to forecast.' };
  if (f.inPeriod) return { title: `Period day ${f.inPeriod.day}`, sub: f.inPeriod.day <= 2 ? 'Cramps are most likely today and tomorrow.' : 'The worst is usually over by now.' };
  if (p.overdue) return { title: 'Your period is late', sub: `Expected around ${fmtShort(p.mostLikely)}. If you might be pregnant, a test is a good idea.` };
  const d = diffDays(p.mostLikely, today);
  const when = d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`;
  return { title: `Period likely ${when}`, sub: `Cycle day ${p.cycleDay} · window ${fmtRange(p.window[0], p.window[1])}` };
}

function planFor(f, rec, today) {
  const p = f.prediction;
  if (!p) return null;
  const peak = f.outlook.peakIfCramps;
  const recName = rec?.programme?.name ?? 'your usual programme';
  if (f.inPeriod && f.inPeriod.day <= 3) {
    return { mode: 'now', title: 'Cramp days', text: `Start ${recName} at the first twinge. Heat works best when it is already on as pain builds.`, items: ['Rate your pain before and after each session so ReliefLearn learns', 'Keep your usual pain reliever with you', 'Swap to the back placement if your lower back hurts more'] };
  }
  if (f.outlook.pCramp >= 0.4) {
    return {
      mode: 'prepare', title: 'Cramps are likely soon',
      text: `Pain could reach about ${peak}/10 in the next 48 hours. Get ready tonight.`,
      items: ['Charge the patch tonight', 'Keep your usual pain reliever within reach', `Tomorrow, put the patch on in the morning and start ${recName} at the first twinge`, 'Move anything hard to the day after if you can'],
    };
  }
  const next = f.days.find((d) => d.pCramp >= 0.4);
  if (next) {
    const n = diffDays(next.date, today);
    return { mode: 'soon', title: `Next likely cramp day: ${fmtShort(next.date)}`, text: `About ${n} day${n === 1 ? '' : 's'} away. Vesprel will nudge you the evening before.`, items: ['Add the forecast to your calendar to plan exams, shifts and travel'] };
  }
  return { mode: 'calm', title: 'A calm stretch', text: 'No cramp days expected in the next three weeks.', items: [] };
}

function recommendation(user) {
  const allowed = allowedProgrammes(user.profile, PROGRAMME_IDS);
  const rl = learn(user.sessions.filter((s) => s.status === 'finished'), { allowed });
  let gate = null;
  const pick = rl.best?.id ?? (allowed[0] ?? 'warmth');
  gate = checkTherapy(user.profile, pick);
  return { ...rl, pick, gate, programme: PROGRAMME_BY_ID[pick], allowed };
}

// ----------------------------------------------------------------- reads
export function summary(user, today) {
  const f = computeForecast(user, today, 21);
  const rec = recommendation(user);
  const log = user.days[today] ?? {};
  return {
    today,
    name: user.profile.name,
    nudge: user.profile.eveningNudge ?? '20:00',
    demo: !!user.demo,
    onboarded: !!user.profile.onboarded,
    headline: headlineFor(f, today),
    phase: f.phase,
    forecast: f,
    plan: planFor(f, rec, today),
    recommendation: { id: rec.pick, programme: rec.programme, confidence: rec.confidence, pBest: rec.best?.pBest ?? null, meanRelief: rec.best?.mean ?? null, n: rec.best?.n ?? 0, gate: rec.gate, explore: rec.explore ? { id: rec.explore.id, name: rec.explore.name } : null, allowed: rec.allowed },
    todayLog: log,
    lastSession: user.sessions.filter((s) => s.status === 'finished').slice(-1)[0] ?? null,
  };
}

export function cycleView(user, today) {
  const starts = periodStarts(user);
  const lengths = cycleLengths(starts, PRIOR);
  const f = computeForecast(user, today, 35);
  const periods = [...user.periods].sort((a, b) => compareISO(a.start, b.start));
  const rows = periods.map((p, i) => {
    const next = periods[i + 1];
    const peak = Math.max(-1, ...[0, 1].map((k) => user.days[addDays(p.start, k)]?.pain).filter(Number.isFinite));
    return { start: p.start, end: p.end ?? null, length: next ? diffDays(next.start, p.start) : null, days: p.end ? diffDays(p.end, p.start) + 1 : null, peakPain: peak >= 0 ? peak : null };
  });
  const mean = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : null;
  const sd = lengths.length > 1 ? Math.sqrt(lengths.reduce((a, x) => a + (x - mean) ** 2, 0) / (lengths.length - 1)) : null;
  const lastStart = starts[starts.length - 1];
  const currentBbt = lastStart ? bbtList(user).filter((x) => compareISO(x.date, lastStart) >= 0).map((x) => ({ ...x, day: diffDays(x.date, lastStart) + 1 })) : [];
  return {
    rows: rows.reverse(), lengths, mean, sd,
    population: { mean: POPULATION.cycleLength.mean, sd: POPULATION.cycleLength.sd, p10: POPULATION.cycleLength.p10, p90: POPULATION.cycleLength.p90, histogram: POPULATION.cycleLength.histogram },
    forecast: f, days: user.days, bbt: currentBbt, coverline: f.prediction?.ovulation?.coverline ?? null,
    luteals: lutealHistory(user),
  };
}

/** How Vesprel would have done on this person's own past cycles. */
export function personalBacktest(user) {
  const starts = periodStarts(user);
  const errs = [], naive = [];
  for (let k = 2; k < starts.length; k++) {
    const hist = starts.slice(0, k);
    const pred = predictNextStart({ starts: hist, today: hist[hist.length - 1] }, PRIOR);
    const truth = diffDays(starts[k], hist[hist.length - 1]);
    if (truth > PRIOR.maxValid) continue;
    errs.push(Math.abs(truth - Math.round(pred.meanLength)));
    naive.push(Math.abs(truth - 28));
  }
  const m = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return { n: errs.length, mae: m(errs), naiveMae: m(naive) };
}

export function insights(user, today) {
  const finished = user.sessions.filter((s) => s.status === 'finished');
  const allowed = allowedProgrammes(user.profile, PROGRAMME_IDS);
  const all = learn(finished, { allowed });
  const byPlacement = Object.fromEntries(PLACEMENTS.map((pl) => [pl, { n: finished.filter((s) => s.placement === pl).length, best: learn(finished, { allowed, placement: pl }).best?.name ?? null }]));
  const starts = periodStarts(user);
  const peaks = starts.map((s) => {
    const v = [0, 1].map((k) => user.days[addDays(s, k)]?.pain).filter(Number.isFinite);
    return { start: s, peak: v.length ? Math.max(...v) : null };
  }).filter((x) => x.peak !== null).slice(-8);
  return {
    relief: all,
    byPlacement,
    peaks,
    personalBacktest: personalBacktest(user),
    population: { counts: POPULATION.counts, cycleLength: { ...POPULATION.cycleLength, histogram: undefined }, backtest: POPULATION.backtest, lutealPhase: POPULATION.lutealPhase, regularity: POPULATION.regularity },
    sessions: finished.slice(-10).reverse(),
    today,
  };
}

export function careView(user, today) {
  const answers = user.screening?.answers ?? {};
  return { result: screen(answers, user, today), questions: QUESTIONS, answeredAt: user.screening?.at ?? null };
}

// ---------------------------------------------------------------- writes
function int(v, lo, hi, name) {
  if (!Number.isInteger(v) || v < lo || v > hi) throw bad(`${name} must be a whole number from ${lo} to ${hi}`);
  return v;
}
function dateNotFuture(d, today, name = 'date') {
  if (!isISODate(d)) throw bad(`${name} must be a date like 2026-12-01`);
  if (compareISO(d, today) > 0) throw bad(`${name} cannot be in the future`);
  if (diffDays(today, d) > 3650) throw bad(`${name} is more than 10 years ago`);
  return d;
}

export function logDay(user, body, today) {
  const date = dateNotFuture(body?.date, today);
  const cur = { ...(user.days[date] ?? {}) };
  if ('pain' in body) { if (body.pain === null) delete cur.pain; else cur.pain = int(body.pain, 0, 10, 'pain'); }
  if ('bleeding' in body) { if (body.bleeding === null) delete cur.bleeding; else cur.bleeding = int(body.bleeding, 0, 3, 'bleeding'); }
  if ('bbt' in body) {
    if (body.bbt === null) delete cur.bbt;
    else {
      const t = Number(body.bbt);
      if (!Number.isFinite(t) || t < 34.5 || t > 38.5) throw bad('Morning temperature must be between 34.5 and 38.5 °C');
      cur.bbt = Math.round(t * 100) / 100;
    }
  }
  if ('symptoms' in body) {
    if (!Array.isArray(body.symptoms) || body.symptoms.some((s) => !SYMPTOMS.includes(s))) throw bad('Unknown symptom');
    cur.symptoms = [...new Set(body.symptoms)];
  }
  if ('note' in body) {
    if (typeof body.note !== 'string' || body.note.length > 500) throw bad('Note must be text up to 500 characters');
    if (body.note.trim()) cur.note = body.note.trim(); else delete cur.note;
  }
  if (Object.keys(cur).length) user.days[date] = cur; else delete user.days[date];
  return { date, log: user.days[date] ?? {} };
}

export function addPeriod(user, body, today) {
  const start = dateNotFuture(body?.start, today, 'start');
  let end = null;
  if (body.end != null) {
    end = dateNotFuture(body.end, today, 'end');
    if (compareISO(end, start) < 0 || diffDays(end, start) > 20) throw bad('End must be 0–20 days after the start');
  }
  const clash = user.periods.find((p) => Math.abs(diffDays(p.start, start)) < 10);
  if (clash) throw new ServiceError(409, `A period starting ${fmtShort(clash.start)} is already logged within 10 days`);
  user.periods.push({ start, end });
  user.periods.sort((a, b) => compareISO(a.start, b.start));
  const d = user.days[start] ?? {};
  if (!Number.isFinite(d.bleeding)) user.days[start] = { ...d, bleeding: 2 };
  return { periods: user.periods };
}

export function endPeriod(user, body, today) {
  const start = body?.start;
  const p = user.periods.find((x) => x.start === start);
  if (!p) throw new ServiceError(404, 'No period with that start date');
  const end = dateNotFuture(body.end, today, 'end');
  if (compareISO(end, start) < 0 || diffDays(end, start) > 20) throw bad('End must be 0–20 days after the start');
  p.end = end;
  return { periods: user.periods };
}

export function deletePeriod(user, start) {
  const n = user.periods.length;
  user.periods = user.periods.filter((p) => p.start !== start);
  if (user.periods.length === n) throw new ServiceError(404, 'No period with that start date');
  return { periods: user.periods };
}

export function startTherapy(user, body, now = new Date()) {
  if (!PROGRAMME_IDS.includes(body?.programme)) throw bad('Unknown programme');
  const placement = body.placement ?? user.profile.placement;
  if (!PLACEMENTS.includes(placement)) throw bad('Placement must be front or back');
  const painBefore = int(body.painBefore, 0, 10, 'painBefore');
  const opts = {};
  if (body.tensLevel != null) opts.tensLevel = int(body.tensLevel, 1, 10, 'tensLevel');
  if (body.minutes != null) opts.minutes = int(body.minutes, 5, 60, 'minutes');
  const gate = checkTherapy(user.profile, body.programme, opts);
  if (!gate.allowed) throw new ServiceError(403, 'Blocked by the safety gate', { blocked: gate.blocked, warnings: gate.warnings });
  // only one open session at a time
  for (const s of user.sessions) if (s.status === 'approved') { s.status = 'abandoned'; }
  const session = {
    id: newId(), programme: body.programme, placement, painBefore, painAfter: null,
    startedAt: now.toISOString(), minutes: gate.command.minutes, status: 'approved', command: gate.command, hex: gate.hex, endedReason: null,
  };
  user.sessions.push(session);
  if (user.sessions.length > 2000) user.sessions.splice(0, user.sessions.length - 2000);
  return { session, hex: gate.hex, command: gate.command, warnings: gate.warnings, adjusted: gate.adjusted };
}

const END_REASONS = ['completed', 'user', 'button', 'link', 'safety', 'battery', 'charging', 'abandoned'];
export function finishTherapy(user, id, body) {
  const s = user.sessions.find((x) => x.id === id);
  if (!s) throw new ServiceError(404, 'Session not found');
  if (s.status === 'finished') throw new ServiceError(409, 'Session already finished');
  if (body?.painAfter != null) s.painAfter = int(body.painAfter, 0, 10, 'painAfter');
  if (body?.endedReason != null) {
    if (!END_REASONS.includes(body.endedReason)) throw bad('Unknown endedReason');
    s.endedReason = body.endedReason;
  }
  if (body?.minutesRun != null) s.minutesRun = int(body.minutesRun, 0, 60, 'minutesRun');
  if (body?.maxSkin != null) {
    const t = Number(body.maxSkin);
    if (!Number.isFinite(t) || t < 20 || t > 60) throw bad('maxSkin out of range');
    s.maxSkin = Math.round(t * 100) / 100;
  }
  s.status = s.painAfter === null ? 'unrated' : 'finished';
  return { session: s };
}

export function updateProfile(user, body) {
  const p = user.profile;
  if ('name' in body) {
    if (typeof body.name !== 'string' || body.name.length > 40) throw bad('Name must be up to 40 characters');
    p.name = body.name.trim();
  }
  if ('placement' in body) { if (!PLACEMENTS.includes(body.placement)) throw bad('Placement must be front or back'); p.placement = body.placement; }
  if ('sleepMode' in body) p.sleepMode = !!body.sleepMode;
  if ('onboarded' in body) p.onboarded = !!body.onboarded;
  if ('eveningNudge' in body) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.eveningNudge)) throw bad('eveningNudge must be HH:MM');
    p.eveningNudge = body.eveningNudge;
  }
  if ('health' in body) {
    if (typeof body.health !== 'object' || body.health === null) throw bad('health must be an object');
    for (const q of HEALTH_QUESTIONS) if (q.id in body.health) p.health[q.id] = !!body.health[q.id];
    if (!p.health.epilepsy) p.health.epilepsyCleared = false;
  }
  return { profile: p };
}

export function saveScreening(user, body, today) {
  const answers = {};
  for (const q of QUESTIONS) if (body?.answers && q.id in body.answers) answers[q.id] = body.answers[q.id] === true;
  user.screening = { answers, at: today };
  return careView(user, today);
}

export function exportData(user) {
  // The password hash never leaves the server, not even in the user's own export.
  const { account, ...rest } = user;
  const out = { format: 'vesprel-export-v1', exportedAt: new Date().toISOString(), ...rest };
  if (account) out.account = { email: account.email, created: new Date(account.created).toISOString() };
  return JSON.parse(JSON.stringify(out));
}

export { PROGRAMMES, HEALTH_QUESTIONS, QUESTIONS };
