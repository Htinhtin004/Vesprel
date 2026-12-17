import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personalCycle, detectOvulation, predictNextStart, learnPain, painForecast, crampOutlook, cycleLengths, normCdf } from '../shared/forecast.js';
import { PRIOR } from '../shared/population-data.js';
import { addDays } from '../shared/dates.js';

test('normCdf is accurate', () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-4);
  assert.ok(Math.abs(normCdf(-1.2816) - 0.1) < 1e-4);
});

test('with no history the forecast is the population mean; history pulls it toward the person', () => {
  assert.ok(Math.abs(personalCycle([], PRIOR).mean - PRIOR.cycleMean) < 1e-9);
  const long = personalCycle([34, 35, 33, 34, 35, 34], PRIOR);
  assert.ok(long.mean > 33 && long.mean < 34.5, String(long.mean));
  assert.ok(long.weightOwn > 0.8);
  const one = personalCycle([34], PRIOR);
  assert.ok(one.mean > PRIOR.cycleMean && one.mean < 34);
});

test('cycle lengths ignore gaps that are really missed logs', () => {
  assert.deepEqual(cycleLengths(['2026-01-01', '2026-01-30', '2026-05-01', '2026-05-29'], PRIOR), [29, 28]);
});

test('three-over-six detects the temperature shift and ignores noise', () => {
  const r = []; for (let d = 1; d <= 26; d++) r.push({ day: d, temp: d <= 14 ? 36.4 + (d % 3) * 0.03 : 36.8 });
  assert.equal(detectOvulation(r).ovulationDay, 14);
  assert.equal(detectOvulation(r.slice(0, 15)), null, 'needs three high readings');
  const flat = Array.from({ length: 25 }, (_, i) => ({ day: i + 1, temp: 36.4 + (i % 4) * 0.04 }));
  assert.equal(detectOvulation(flat), null);
});

test('prediction window is ordered and conditioned on today', () => {
  const starts = ['2026-07-01', '2026-07-30', '2026-08-28', '2026-09-26', '2026-10-25'];
  const p = predictNextStart({ starts, today: '2026-11-20' }, PRIOR);
  assert.equal(p.cycleDay, 27);
  assert.ok(p.window[0] <= p.mostLikely && p.mostLikely <= p.window[1]);
  assert.ok(p.dist.every((x) => x.date >= '2026-11-20'));
  assert.ok(Math.abs(p.dist.reduce((a, x) => a + x.p, 0) - 1) < 1e-6);
});

test('a temperature-confirmed ovulation narrows the forecast', () => {
  const starts = ['2026-07-01', '2026-07-30', '2026-08-28', '2026-09-26', '2026-10-25'];
  const bbt = []; for (let d = 1; d <= 22; d++) bbt.push({ date: addDays('2026-10-25', d - 1), temp: d <= 15 ? 36.4 : 36.8 });
  const a = predictNextStart({ starts, today: '2026-11-15' }, PRIOR);
  const b = predictNextStart({ starts, bbt, today: '2026-11-15' }, PRIOR);
  assert.equal(b.method, 'temperature'); assert.ok(b.sd < a.sd);
});

test('pain forecast peaks around the expected start and is personalised', () => {
  const starts = ['2026-09-01', '2026-09-30', '2026-10-29'];
  const pain = {}; for (const s of starts) { pain[s] = 8; pain[addDays(s, 1)] = 6; }
  const learned = learnPain(starts, pain, '2026-11-20');
  assert.ok(learned.severity > 6.5 && learned.severity < 8);
  const p = predictNextStart({ starts, today: '2026-11-20' }, PRIOR);
  const days = painForecast(p, learned, '2026-11-20', 21);
  const peak = days.reduce((a, d) => (d.expected > a.expected ? d : a));
  assert.ok(Math.abs((new Date(peak.date) - new Date(p.mostLikely)) / 864e5) <= 1);
  assert.ok(days.every((d) => d.expected >= 0 && d.expected <= 10 && d.pCramp >= 0 && d.pCramp <= 1));
  const o = crampOutlook(p, learned, addDays(p.mostLikely, -1), 2);
  assert.ok(o.pCramp > 0.4 && o.pCramp <= 1);
});
