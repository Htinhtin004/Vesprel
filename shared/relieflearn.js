// ReliefLearn: which programme works best for this person?
//
// Each finished session gives relief = pain before − pain after (0–10 scale).
// For each programme we keep a Bayesian normal model of the mean relief:
//   prior mean 1.4 points  — Cochrane CD013331 (2024): high-frequency TENS
//                            lowered period pain by about 1.4/10 vs control
//   prior SD 1.2, observation SD 1.6
// The app recommends the programme with the highest posterior mean among the
// ones the safety gate allows, and reports how sure it is (probability best,
// by seeded Monte Carlo so the same data always gives the same answer).

export const PROGRAMMES = Object.freeze([
  { id: 'full', name: 'Full Relief', heat: 2, mode: 1, level: 4, minutes: 30, blurb: 'Heat 39 °C + high-frequency TENS' },
  { id: 'warmth', name: 'Warmth', heat: 2, mode: 0, level: 0, minutes: 45, blurb: 'Heat 39 °C only' },
  { id: 'tens', name: 'TENS Focus', heat: 0, mode: 1, level: 5, minutes: 30, blurb: 'High-frequency TENS, no heat' },
  { id: 'deep', name: 'Deep Heat', heat: 3, mode: 2, level: 3, minutes: 20, blurb: 'Heat 40.5 °C + burst TENS, 20 min' },
]);
export const PROGRAMME_BY_ID = Object.freeze(Object.fromEntries(PROGRAMMES.map((p) => [p.id, p])));

export const PRIOR_MEAN = 1.4;
export const PRIOR_SD = 1.2;
export const OBS_SD = 1.6;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(rand) {
  const u = Math.max(1e-12, rand()), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function relief(session) {
  if (!Number.isFinite(session.painBefore) || !Number.isFinite(session.painAfter)) return null;
  return session.painBefore - session.painAfter;
}

/** Posterior for each programme. Optionally only sessions at one placement. */
export function learn(sessions, { placement = null, allowed = null } = {}) {
  const rows = PROGRAMMES.map((p) => {
    const rs = sessions
      .filter((s) => s.programme === p.id && (!placement || s.placement === placement))
      .map(relief)
      .filter((r) => r !== null);
    const n = rs.length;
    const precision = 1 / PRIOR_SD ** 2 + n / OBS_SD ** 2;
    const mean = (PRIOR_MEAN / PRIOR_SD ** 2 + rs.reduce((a, b) => a + b, 0) / OBS_SD ** 2) / precision;
    const sd = Math.sqrt(1 / precision);
    return { id: p.id, name: p.name, n, mean, sd, lo: mean - 1.645 * sd, hi: mean + 1.645 * sd, raw: n ? rs.reduce((a, b) => a + b, 0) / n : null, allowed: !allowed || allowed.includes(p.id) };
  });
  // probability each allowed programme is best
  const cand = rows.filter((r) => r.allowed);
  const wins = Object.fromEntries(cand.map((r) => [r.id, 0]));
  const rand = mulberry32(20240613);
  const draws = 4000;
  for (let i = 0; i < draws; i++) {
    let best = null, bestV = -Infinity;
    for (const r of cand) { const v = r.mean + r.sd * gauss(rand); if (v > bestV) { bestV = v; best = r.id; } }
    if (best) wins[best]++;
  }
  for (const r of rows) r.pBest = r.allowed ? wins[r.id] / draws : 0;
  const ranked = [...cand].sort((a, b) => b.mean - a.mean);
  const best = ranked[0] ?? null;
  const total = rows.reduce((a, r) => a + r.n, 0);
  // Suggest exploring an allowed programme with < 2 rated sessions once there is some data.
  const explore = total >= 4 ? cand.filter((r) => r.n < 2 && r.id !== best?.id).sort((a, b) => b.hi - a.hi)[0] ?? null : null;
  let confidence = 'learning';
  if (best && best.pBest >= 0.7 && best.n >= 3) confidence = 'confident';
  else if (best && best.pBest >= 0.45 && best.n >= 2) confidence = 'leaning';
  return { rows, best: best ? { ...best, programme: PROGRAMME_BY_ID[best.id] } : null, explore, confidence, totalRated: total };
}
