// Care: warning-sign screening. Not a diagnosis. Combines a short
// questionnaire with signals Vesprel can see in the user's own logs.
//
// Sources:
//  NICE NG73 Endometriosis: diagnosis and management (2017, updated 2024), 1.1.1 — symptoms that should raise suspicion
//  FIGO AUB System 1 (Munro et al., Int J Gynaecol Obstet 2018) — normal limits for cycle frequency (24–38 d),
//    regularity (variation ≤ 7–9 d) and duration (≤ 8 d)
//  CDC, About Heavy Menstrual Bleeding — changing a pad/tampon about every hour, clots the size of a quarter or larger
//  ACOG FAQ046 Dysmenorrhea — pain that gets worse over time or is not relieved by NSAIDs suggests secondary causes

import { addDays, diffDays, compareISO } from './dates.js';

export const LEVELS = ['ok', 'mention', 'doctor', 'urgent'];
const SRC = {
  nice: 'NICE NG73 (2017, updated 2024)',
  figo: 'FIGO AUB System 1 (2018)',
  cdc: 'CDC: Heavy menstrual bleeding',
  acog: 'ACOG FAQ: Dysmenorrhea',
  gen: 'General medical guidance',
};

export const QUESTIONS = Object.freeze([
  // urgent
  { id: 'feverPain', level: 'urgent', text: 'Belly or pelvic pain together with a fever (38 °C or higher)', detail: 'Pain with fever can mean an infection such as pelvic inflammatory disease. Get medical care today.', source: SRC.gen },
  { id: 'pregnantSeverePain', level: 'urgent', text: 'Severe or one-sided pain and you might be pregnant', detail: 'This needs urgent checking to rule out an ectopic pregnancy.', source: SRC.gen },
  { id: 'soaking', level: 'urgent', text: 'Soaking through one or more pads or tampons every hour for several hours in a row', detail: 'This is heavy bleeding. If you also feel faint or dizzy, seek urgent care.', source: SRC.cdc },
  { id: 'faint', level: 'urgent', text: 'Fainting, or feeling dizzy or short of breath with your period', detail: 'This can be a sign of significant blood loss or anaemia.', source: SRC.gen },
  { id: 'suddenSevere', level: 'urgent', text: 'Sudden, severe pain that is different from your usual period pain', detail: 'New or very different pain should be checked the same day.', source: SRC.gen },
  // see a doctor
  { id: 'missesActivities', level: 'doctor', nice: true, text: 'Period pain makes you miss school, work or plans', detail: 'Period pain that affects daily life is one of the symptoms NICE lists for suspecting endometriosis.', source: SRC.nice },
  { id: 'deepDyspareunia', level: 'doctor', nice: true, text: 'Deep pain during or after sex', detail: 'Listed by NICE as a symptom that should raise suspicion of endometriosis.', source: SRC.nice },
  { id: 'bowelPain', level: 'doctor', nice: true, text: 'Painful bowel movements around your period', detail: 'Period-related bowel symptoms are listed by NICE for suspecting endometriosis.', source: SRC.nice },
  { id: 'urinePain', level: 'doctor', nice: true, text: 'Pain passing urine, or blood in your urine, around your period', detail: 'Period-related urinary symptoms are listed by NICE for suspecting endometriosis.', source: SRC.nice },
  { id: 'chronicPelvic', level: 'doctor', nice: true, text: 'Pelvic pain on many days outside your period, for 6 months or more', detail: 'Chronic pelvic pain is listed by NICE for suspecting endometriosis.', source: SRC.nice },
  { id: 'betweenBleeding', level: 'doctor', text: 'Bleeding between periods or after sex', detail: 'Bleeding outside your period should be checked by a doctor.', source: SRC.figo },
  { id: 'postMenopause', level: 'doctor', text: 'Any bleeding after your periods had stopped for 12 months', detail: 'Bleeding after menopause always needs a doctor’s check.', source: SRC.gen },
  { id: 'painkillersFail', level: 'doctor', text: 'Ibuprofen or your usual painkiller does not control the pain', detail: 'Pain that does not respond to anti-inflammatory painkillers can point to a cause other than ordinary period pain.', source: SRC.acog },
  { id: 'trying', level: 'mention', text: 'You have been trying to get pregnant for 12 months or more (6 months if 35 or older)', detail: 'Mention this to your doctor, especially together with painful periods.', source: SRC.nice },
  { id: 'clots', level: 'mention', text: 'Blood clots about the size of a quarter (2.5 cm) or larger', detail: 'Large clots are a sign of heavy menstrual bleeding.', source: SRC.cdc },
]);

const rank = (l) => LEVELS.indexOf(l);

/** Signals from the user's own logs. */
export function logSignals(user, today) {
  const out = [];
  const starts = [...(user.periods ?? [])].map((p) => p.start).sort(compareISO).filter((s) => compareISO(s, today) <= 0);
  const lengths = [];
  for (let i = 1; i < starts.length; i++) {
    const L = diffDays(starts[i], starts[i - 1]);
    if (L <= 90) lengths.push(L);
  }
  const recent = lengths.slice(-6);
  if (recent.length >= 3) {
    const sorted = [...recent].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (median < 24 || median > 38) {
      out.push({ id: 'logFrequency', level: 'doctor', title: `Your typical cycle is ${median} days`, detail: 'FIGO counts 24–38 days as the normal range. Cycles outside it are worth discussing.', source: SRC.figo });
    }
    const spread = Math.max(...recent) - Math.min(...recent);
    if (spread > 9) {
      out.push({ id: 'logIrregular', level: 'mention', title: `Your cycle length varies by ${spread} days`, detail: 'FIGO describes variation of more than 7–9 days between cycles as irregular.', source: SRC.figo });
    }
  }
  const periods = [...(user.periods ?? [])].sort((a, b) => compareISO(a.start, b.start)).slice(-3);
  const long = periods.filter((p) => p.end && diffDays(p.end, p.start) + 1 > 8);
  if (long.length) {
    out.push({ id: 'logLong', level: 'doctor', title: `A recent period lasted ${diffDays(long[long.length - 1].end, long[long.length - 1].start) + 1} days`, detail: 'Periods longer than 8 days are outside FIGO’s normal limits.', source: SRC.figo });
  }
  // pain outside the period window in the last 90 days
  const days = user.days ?? {};
  const near = (date) => starts.some((s) => { const r = diffDays(date, s); return r >= -3 && r <= 6; });
  const offPain = Object.entries(days).filter(([date, d]) => Number.isFinite(d.pain) && d.pain >= 4 && diffDays(today, date) <= 90 && diffDays(today, date) >= 0 && !near(date));
  if (offPain.length >= 3) {
    out.push({ id: 'logPainBetween', level: 'doctor', title: `Pain of 4/10 or more on ${offPain.length} days outside your period`, detail: 'Pain between periods is not typical period pain and is worth checking.', source: SRC.nice });
  }
  // rising peak pain
  const peaks = [];
  for (const s of starts.slice(-6)) {
    const vals = [0, 1].map((k) => days[addDays(s, k)]?.pain).filter(Number.isFinite);
    if (vals.length) peaks.push(Math.max(...vals));
  }
  if (peaks.length >= 4) {
    const n = peaks.length, xm = (n - 1) / 2, ym = peaks.reduce((a, b) => a + b, 0) / n;
    const slope = peaks.reduce((a, y, x) => a + (x - xm) * (y - ym), 0) / peaks.reduce((a, _, x) => a + (x - xm) ** 2, 0);
    if (slope >= 0.4 && peaks[n - 1] >= 6) {
      out.push({ id: 'logWorsening', level: 'doctor', title: 'Your period pain has been getting worse', detail: `Peak pain went from ${peaks[0]} to ${peaks[n - 1]} out of 10 over your last ${n} periods. Pain that worsens over time can point to a cause such as endometriosis or adenomyosis.`, source: SRC.acog });
    }
    if (ym >= 7) out.push({ id: 'logSevere', level: 'doctor', title: `Your peak pain averages ${ym.toFixed(1)} out of 10`, detail: 'Severe period pain deserves a proper check, even if it has always been like this.', source: SRC.nice });
  }
  return out;
}

/** answers: { [questionId]: boolean } */
export function screen(answers = {}, user = {}, today) {
  const items = [];
  for (const q of QUESTIONS) {
    if (answers[q.id] === true) items.push({ id: q.id, level: q.level, title: q.text, detail: q.detail, source: q.source, nice: !!q.nice, from: 'answer' });
  }
  for (const s of logSignals(user, today)) items.push({ ...s, from: 'logs' });
  items.sort((a, b) => rank(b.level) - rank(a.level));
  const level = items.reduce((acc, it) => (rank(it.level) > rank(acc) ? it.level : acc), 'ok');
  const niceCount = items.filter((i) => i.nice).length;
  const endometriosis = niceCount > 0;
  const headline = {
    urgent: 'Please get medical care today.',
    doctor: 'Book an appointment with a doctor or gynaecologist.',
    mention: 'Worth mentioning at your next check-up.',
    ok: 'No warning signs found.',
  }[level];
  return { level, headline, items, endometriosis, niceCount, answers: { ...answers }, at: today };
}
