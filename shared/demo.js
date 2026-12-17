// Demo account "Maya". Built relative to today, so whenever the demo is shown
// Maya is on cycle day 28 with her period most likely to start tomorrow.
// Everything is invented demo data; no real person's records are used.
import { addDays } from './dates.js';

export const DEMO_LENGTHS = [29, 28, 30, 28, 29, 31, 28, 29]; // oldest → newest completed cycles
const PAIN = [
  { '-1': 2, 0: 6, 1: 5, 2: 3, 3: 1 },
  { '-1': 1, 0: 5, 1: 4, 2: 2, 3: 1 },
  { '-1': 2, 0: 6, 1: 6, 2: 3, 3: 1 },
  { '-1': 3, 0: 7, 1: 5, 2: 3, 3: 2 },
  { '-1': 2, 0: 5, 1: 4, 2: 2, 3: 0 },
  { '-1': 2, 0: 6, 1: 5, 2: 2, 3: 1 },
  { '-1': 1, 0: 6, 1: 4, 2: 2, 3: 1 },
  { '-1': 2, 0: 5, 1: 5, 2: 3, 3: 1 },
  { '-1': 2, 0: 6, 1: 4, 2: 2, 3: 1 },
];
const BLEED = [3, 3, 2, 1, 1];
// [programme, painBefore, painAfter, placement] per period, newest periods last
const SESSIONS = [
  [],
  [],
  [],
  [['warmth', 6, 4, 'front'], ['tens', 5, 4, 'front']],
  [['full', 7, 4, 'front'], ['warmth', 5, 3, 'front']],
  [['tens', 5, 3, 'back'], ['full', 6, 3, 'front'], ['deep', 5, 3, 'front']],
  [['full', 6, 3, 'front'], ['warmth', 5, 4, 'front']],
  [['full', 5, 2, 'front'], ['tens', 4, 3, 'front'], ['warmth', 4, 2, 'back']],
  [['full', 6, 3, 'front'], ['deep', 5, 2, 'front']],
];

/** Morning temperature for one cycle: low phase, then a rise after ovulation. */
function bbtCycle(start, length, ovulationDay, seed) {
  const out = [];
  for (let d = 1; d <= length; d++) {
    const wiggle = (((seed * 31 + d * 17) % 11) - 5) * 0.02; // −0.10 … +0.10, deterministic
    const temp = d <= ovulationDay ? 36.4 + wiggle * 0.8 : 36.78 + wiggle * 0.6;
    if ((d + seed) % 9 === 0) continue; // a missed morning now and then
    out.push({ date: addDays(start, d - 1), temp: Math.round(temp * 100) / 100 });
  }
  return out;
}

export function makeDemoUser(today, id = 'demo') {
  const lastStart = addDays(today, -27); // today = cycle day 28
  const starts = [lastStart];
  for (let i = DEMO_LENGTHS.length - 1; i >= 0; i--) starts.unshift(addDays(starts[0], -DEMO_LENGTHS[i]));
  const periods = starts.map((s, i) => ({ start: s, end: i === starts.length - 1 ? addDays(s, 4) : addDays(s, 4 + (i % 2)) }));

  const days = {};
  const put = (date, patch) => { days[date] = { ...(days[date] ?? {}), ...patch }; };
  starts.forEach((s, i) => {
    const pain = PAIN[i];
    for (const [rel, v] of Object.entries(pain)) put(addDays(s, Number(rel)), { pain: v });
    BLEED.forEach((b, k) => put(addDays(s, k), { bleeding: b }));
    if (i === 3) put(addDays(s, 5), { bleeding: 1 });
  });
  // a few ordinary days
  put(addDays(lastStart, 6), { pain: 0, symptoms: ['tired'] });
  put(addDays(lastStart, 13), { pain: 1, symptoms: ['bloating'], note: 'Mild twinge on the right side' });
  put(addDays(lastStart, 24), { pain: 0, symptoms: ['breast tenderness'] });
  put(addDays(lastStart, 26), { pain: 1, symptoms: ['bloating', 'low mood'] });

  // morning temperatures: two complete earlier cycles and the current one
  const bbt = [
    ...bbtCycle(starts[starts.length - 3], DEMO_LENGTHS[DEMO_LENGTHS.length - 2], 15, 3),
    ...bbtCycle(starts[starts.length - 2], DEMO_LENGTHS[DEMO_LENGTHS.length - 1], 16, 5),
    ...bbtCycle(lastStart, 27, 15, 7),
  ];
  for (const r of bbt) put(r.date, { bbt: r.temp });

  const sessions = [];
  starts.forEach((s, i) => {
    SESSIONS[i].forEach(([programme, before, after, placement], k) => {
      const date = addDays(s, k === 0 ? 0 : 1);
      sessions.push({
        id: `demo-${i}-${k}`, programme, placement, painBefore: before, painAfter: after,
        startedAt: `${date}T${k === 0 ? '08:10' : '18:40'}:00.000Z`, minutes: programme === 'deep' ? 20 : programme === 'warmth' ? 45 : 30,
        status: 'finished', endedReason: 'completed', command: null,
      });
    });
  });

  return {
    id,
    demo: true,
    createdAt: `${starts[0]}T09:00:00.000Z`,
    profile: {
      name: 'Maya',
      placement: 'front',
      sleepMode: false,
      eveningNudge: '20:00',
      health: { pacemaker: false, pregnancyPossible: false, epilepsy: false, epilepsyCleared: false, reducedSensation: false, skinIrritation: false },
      onboarded: true,
    },
    periods,
    days,
    sessions,
    screening: { answers: { missesActivities: true, painkillersFail: false }, at: addDays(today, -40) },
  };
}

export function makeEmptyUser(id, name = '') {
  return {
    id,
    demo: false,
    createdAt: new Date().toISOString(),
    profile: {
      name, placement: 'front', sleepMode: false, eveningNudge: '20:00', onboarded: false,
      health: { pacemaker: false, pregnancyPossible: false, epilepsy: false, epilepsyCleared: false, reducedSensation: false, skinIrritation: false },
    },
    periods: [],
    days: {},
    sessions: [],
    screening: null,
  };
}
