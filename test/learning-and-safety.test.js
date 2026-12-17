import { test } from 'node:test';
import assert from 'node:assert/strict';
import { learn, PRIOR_MEAN } from '../shared/relieflearn.js';
import { checkTherapy, allowedProgrammes } from '../shared/safety-gate.js';
import { screen } from '../shared/screening.js';
import { demo, TODAY } from './helpers.js';

const profile = (health = {}, sleepMode = false) => ({ sleepMode, health: { pacemaker: false, pregnancyPossible: false, epilepsy: false, epilepsyCleared: false, reducedSensation: false, skinIrritation: false, ...health } });

test('ReliefLearn starts from the evidence prior and finds the programme that works', () => {
  const none = learn([]);
  assert.ok(none.rows.every((r) => Math.abs(r.mean - PRIOR_MEAN) < 1e-9));
  assert.equal(none.confidence, 'learning');
  const sessions = [];
  for (let i = 0; i < 5; i++) sessions.push({ programme: 'warmth', painBefore: 6, painAfter: 2 }, { programme: 'tens', painBefore: 6, painAfter: 6 });
  const r = learn(sessions);
  assert.equal(r.best.id, 'warmth'); assert.equal(r.confidence, 'confident');
  assert.ok(Math.abs(r.rows.reduce((a, x) => a + x.pBest, 0) - 1) < 1e-9);
  assert.deepEqual(learn(sessions), r, 'deterministic');
});

test('ReliefLearn never recommends a programme the safety gate removed', () => {
  const sessions = Array.from({ length: 6 }, () => ({ programme: 'tens', painBefore: 7, painAfter: 1 }));
  assert.notEqual(learn(sessions, { allowed: ['warmth', 'full'] }).best.id, 'tens');
});

test('safety gate: Full Relief is approved with the documented command', () => {
  const r = checkTherapy(profile(), 'full');
  assert.ok(r.allowed); assert.equal(r.hex, '01 02 01 04 1E 00');
});

test('safety gate: pacemaker, pregnancy and uncleared epilepsy remove TENS', () => {
  for (const h of [{ pacemaker: true }, { pregnancyPossible: true }, { epilepsy: true }]) {
    assert.equal(checkTherapy(profile(h), 'tens').allowed, false);
    const full = checkTherapy(profile(h), 'full');
    assert.ok(full.allowed); assert.equal(full.command.mode, 0); assert.equal(full.command.level, 0);
  }
  assert.ok(checkTherapy(profile({ epilepsy: true, epilepsyCleared: true }), 'tens').allowed);
  assert.deepEqual(allowedProgrammes(profile({ pacemaker: true }), ['full', 'warmth', 'tens', 'deep']), ['warmth']);
});

test('safety gate: sleep mode and irritated skin block everything; reduced sensation caps heat', () => {
  for (const id of ['full', 'warmth', 'tens', 'deep']) assert.equal(checkTherapy(profile({}, true), id).allowed, false);
  assert.equal(checkTherapy(profile({ skinIrritation: true }), 'warmth').allowed, false);
  assert.equal(checkTherapy(profile({ reducedSensation: true }), 'deep').command.heat, 1);
  assert.equal(checkTherapy(profile(), 'nope').allowed, false);
});

test('screening: urgent answers outrank everything, NICE symptoms raise the endometriosis note', () => {
  const u = demo();
  assert.equal(screen({ feverPain: true, bowelPain: true }, u, TODAY).level, 'urgent');
  const d = screen({ deepDyspareunia: true }, { periods: [], days: {} }, TODAY);
  assert.equal(d.level, 'doctor'); assert.ok(d.endometriosis);
  const ok = screen({}, { periods: [], days: {} }, TODAY);
  assert.equal(ok.level, 'ok'); assert.equal(ok.items.length, 0);
});

test('screening reads the logs: worsening pain and long periods are flagged', () => {
  const periods = [], days = {};
  const starts = ['2026-05-01', '2026-05-30', '2026-06-28', '2026-07-27', '2026-08-25', '2026-09-23'];
  starts.forEach((s, i) => { periods.push({ start: s, end: i === 5 ? '2026-10-02' : null }); days[s] = { pain: 3 + i }; });
  const r = screen({}, { periods, days }, '2026-10-10');
  const ids = r.items.map((i) => i.id);
  assert.ok(ids.includes('logWorsening'), ids.join());
  assert.ok(ids.includes('logLong'), ids.join());
});
