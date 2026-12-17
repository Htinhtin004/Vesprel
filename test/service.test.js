import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../shared/service.js';
import { renderReport } from '../shared/report.js';
import { buildICS } from '../shared/ics.js';
import { demo, empty, TODAY } from './helpers.js';
import { addDays } from '../shared/dates.js';

test('demo user: period likely tomorrow, cycle day 28, Full Relief recommended', () => {
  const s = S.summary(demo(), TODAY);
  assert.equal(s.headline.title, 'Period likely tomorrow');
  assert.equal(s.headline.sub, 'Cycle day 28 · window Dec 1–4');
  assert.equal(s.plan.mode, 'prepare');
  assert.equal(s.recommendation.id, 'full');
  assert.equal(s.recommendation.gate.hex, '01 02 01 04 1E 00');
  assert.equal(s.forecast.prediction.method, 'temperature');
});

test('demo stays on cycle day 28 whatever the date', () => {
  for (const d of ['2027-03-15', '2028-02-29', '2026-01-01']) assert.equal(S.summary(demo(d), d).forecast.prediction.cycleDay, 28);
});

test('new user with no data gets a helpful empty state, not an error', () => {
  const s = S.summary(empty(), TODAY);
  assert.equal(s.forecast.prediction, null); assert.match(s.headline.title, /Log your last period/);
  assert.equal(S.cycleView(empty(), TODAY).rows.length, 0);
  assert.equal(S.insights(empty(), TODAY).personalBacktest.n, 0);
});

test('logging validates every field', () => {
  const u = empty();
  assert.throws(() => S.logDay(u, { date: '2026-12-02', pain: 3 }, TODAY), /future/);
  assert.throws(() => S.logDay(u, { date: TODAY, pain: 11 }, TODAY), /pain/);
  assert.throws(() => S.logDay(u, { date: TODAY, pain: 2.5 }, TODAY), /pain/);
  assert.throws(() => S.logDay(u, { date: TODAY, bbt: 40 }, TODAY), /temperature/);
  assert.throws(() => S.logDay(u, { date: TODAY, symptoms: ['<script>'] }, TODAY), /symptom/);
  assert.throws(() => S.logDay(u, { date: '2026-02-30' }, TODAY), /date/);
  const r = S.logDay(u, { date: TODAY, pain: 4, bleeding: 2, bbt: 36.456, symptoms: ['cramps', 'cramps'] }, TODAY);
  assert.deepEqual(r.log, { pain: 4, bleeding: 2, bbt: 36.46, symptoms: ['cramps'] });
  S.logDay(u, { date: TODAY, pain: null, bleeding: null, bbt: null, symptoms: [] }, TODAY);
  assert.deepEqual(u.days[TODAY], { symptoms: [] });
});

test('periods: add, reject near-duplicates, end, delete', () => {
  const u = empty();
  S.addPeriod(u, { start: '2026-11-01' }, TODAY);
  assert.throws(() => S.addPeriod(u, { start: '2026-11-05' }, TODAY), (e) => e.status === 409);
  assert.throws(() => S.endPeriod(u, { start: '2026-11-01', end: '2026-10-30' }, TODAY), /End/);
  S.endPeriod(u, { start: '2026-11-01', end: '2026-11-05' }, TODAY);
  assert.equal(u.periods[0].end, '2026-11-05');
  assert.throws(() => S.deletePeriod(u, '2026-01-01'), (e) => e.status === 404);
  S.deletePeriod(u, '2026-11-01'); assert.equal(u.periods.length, 0);
});

test('therapy: start returns the gate-approved command, finish records relief and feeds ReliefLearn', () => {
  const u = demo();
  const before = S.insights(u, TODAY).relief.rows.find((r) => r.id === 'tens').n;
  const r = S.startTherapy(u, { programme: 'tens', placement: 'front', painBefore: 7 });
  assert.equal(r.hex, '01 00 01 05 1E 00');
  S.finishTherapy(u, r.session.id, { painAfter: 3, endedReason: 'completed', minutesRun: 30, maxSkin: 34.9 });
  assert.equal(S.insights(u, TODAY).relief.rows.find((x) => x.id === 'tens').n, before + 1);
  assert.throws(() => S.finishTherapy(u, r.session.id, { painAfter: 3 }), (e) => e.status === 409);
  assert.throws(() => S.startTherapy(u, { programme: 'full', painBefore: 12 }), /painBefore/);
});

test('therapy is refused with reasons when the health profile forbids it', () => {
  const u = demo();
  S.updateProfile(u, { health: { pacemaker: true } });
  assert.throws(() => S.startTherapy(u, { programme: 'tens', painBefore: 5 }), (e) => e.status === 403 && e.details.blocked.length === 1);
  assert.equal(S.startTherapy(u, { programme: 'full', painBefore: 5 }).command.mode, 0);
  assert.equal(S.summary(u, TODAY).recommendation.id, 'warmth');
});

test('profile updates are validated and epilepsy clearance resets with epilepsy', () => {
  const u = empty();
  assert.throws(() => S.updateProfile(u, { placement: 'side' }));
  assert.throws(() => S.updateProfile(u, { eveningNudge: '25:00' }));
  S.updateProfile(u, { health: { epilepsy: true, epilepsyCleared: true } });
  S.updateProfile(u, { health: { epilepsy: false } });
  assert.equal(u.profile.health.epilepsyCleared, false);
});

test('doctor report escapes user text and contains the key sections', () => {
  const u = demo(); u.profile.name = '<img src=x onerror=alert(1)>';
  const h = renderReport(u, TODAY, { nonce: 'abc' });
  assert.ok(!h.includes('<img src=x')); assert.ok(h.includes('&lt;img'));
  for (const s of ['Warning signs', 'Recent cycles', 'Drug-free relief sessions', 'nonce="abc"']) assert.ok(h.includes(s), s);
});

test('calendar export is valid iCalendar with the period window and cramp days', () => {
  const f = S.computeForecast(demo(), TODAY, 42);
  const ics = buildICS({ days: f.days, window: f.prediction.window, stamp: '2026-12-01T20:00:00.000Z' });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes('SUMMARY:Vesprel: period window'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261201'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, (ics.match(/END:VEVENT/g) ?? []).length);
  assert.ok(ics.split('\r\n').every((l) => l.length <= 75));
});

test('export contains everything and is detached from the live record', () => {
  const u = demo(); const e = S.exportData(u);
  assert.equal(e.format, 'vesprel-export-v1'); e.periods.length = 0; assert.ok(u.periods.length > 0);
  assert.equal(addDays(TODAY, 0), TODAY);
});
