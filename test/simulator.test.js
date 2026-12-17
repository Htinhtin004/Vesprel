import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PatchSimulator } from '../shared/simulator.js';
import { encodeStart, encodeStop, decodeTelemetry, encodeSetTens } from '../shared/protocol.js';
import { REASON } from '../shared/rules.js';

function run(sim, seconds, each) { let t; for (let i = 0; i < seconds; i++) { t = decodeTelemetry(sim.step(1)); each?.(t, i); } return t; }
const started = (cmd = { heat: 2, mode: 1, level: 4, minutes: 30 }, opts) => { const s = new PatchSimulator(opts); s.connect(); assert.ok(s.write(encodeStart(cmd)).ok); return s; };

test('holds 39 °C within ±0.5 °C after warm-up, never above 40', () => {
  const s = started();
  let max = 0, reached = null;
  run(s, 1500, (t, i) => { max = Math.max(max, t.skin); if (reached === null && t.skin >= 38.9) reached = i; if (i > 300) assert.ok(Math.abs(t.skin - 39) <= 0.5, `skin ${t.skin} at ${i}s`); });
  assert.ok(reached !== null && reached < 240, `warm-up took ${reached}s`);
  assert.ok(max < 40, `overshoot to ${max}`);
});

test('a shorted heater trips the 50 °C element cut-off and heat stays off', () => {
  const s = started();
  const events = []; s.on('event', (e) => events.push(e));
  run(s, 300);
  s.inject('heaterShort', true);
  const t = run(s, 120);
  assert.ok(events.some((e) => e.type === 'cutoff' && e.reason === REASON.ELEMENT_OVERTEMP));
  assert.ok(t.heatCutoff && t.running, 'session continues, heat latched off');
  assert.ok(t.element < 50, 'element cools after cut-off');
  assert.ok(!s.fuseBlown);
});

test('external heat on top trips the 42 °C skin cut-off before the 45 °C fuse', () => {
  const s = started({ heat: 2, mode: 1, level: 4, minutes: 60 });
  const events = []; s.on('event', (e) => events.push(e));
  run(s, 200); s.inject('hotWaterBottle', true); run(s, 1200);
  assert.ok(events.some((e) => e.type === 'cutoff' && e.reason === REASON.SKIN_OVERTEMP));
  assert.equal(s.fuseBlown, false);
});

test('Deep Heat is clamped to 20 minutes even if 60 are requested', () => {
  const s = new PatchSimulator(); s.connect();
  const r = s.write(encodeStart({ heat: 3, mode: 2, level: 3, minutes: 60 }));
  assert.equal(r.command.minutes, 20); assert.ok(r.clamped);
  const t = run(s, 1201);
  assert.equal(t.running, false); assert.equal(s.session.reason, REASON.TIME_LIMIT);
});

test('Bluetooth link loss stops everything at once', () => {
  const s = started(); run(s, 60); s.disconnect();
  assert.equal(s.session.running, false); assert.equal(s.session.reason, REASON.LINK_LOST);
});

test('charging blocks a start and stops a running session', () => {
  const s = new PatchSimulator(); s.connect(); s.setCharging(true);
  assert.equal(s.write(encodeStart({ heat: 2, mode: 0, level: 0, minutes: 30 })).ok, false);
  const s2 = started(); run(s2, 30); s2.setCharging(true); run(s2, 2);
  assert.equal(s2.session.running, false); assert.equal(s2.session.reason, REASON.CHARGING);
});

test('TENS output stops when pads leave the skin and resumes on contact', () => {
  const s = started(); run(s, 10);
  s.setContact(false); let t = run(s, 2); assert.equal(t.tens, 0); assert.equal(t.contact, false); assert.ok(t.running);
  s.setContact(true); t = run(s, 2); assert.equal(t.tens, 4);
});

test('unplugged skin sensor stops the session with a sensor fault', () => {
  const s = started(); run(s, 20); s.inject('skinSensorUnplugged', true); const t = run(s, 2);
  assert.equal(t.running, false); assert.ok(t.sensorFault); assert.equal(s.session.reason, REASON.SENSOR_FAULT);
});

test('battery at 5 % stops therapy', () => {
  const s = started(undefined, { battery: 6 }); const t = run(s, 1200);
  assert.equal(t.running, false); assert.equal(s.session.reason, REASON.LOW_BATTERY);
});

test('a full charge gives about 2 hours of Full Relief', () => {
  const s = new PatchSimulator({ battery: 100 }); s.connect();
  let secs = 0;
  while (s.batteryPct > 5 && secs < 6 * 3600) { if (!s.session.running) s.write(encodeStart({ heat: 2, mode: 1, level: 4, minutes: 30 })); s.tick(); secs++; }
  const h = secs / 3600; assert.ok(h > 1.8 && h < 2.8, `${h.toFixed(2)} h`);
});

test('stop, pause and TENS level commands work; time does not run while paused', () => {
  const s = started(); run(s, 10);
  s.button(0); const left = run(s, 30).left; assert.equal(run(s, 30).left, left); s.button(0);
  assert.equal(s.write(encodeSetTens(7)).level, 7); assert.equal(run(s, 1).tens, 7);
  s.write(encodeStop()); assert.equal(run(s, 1).running, false);
});
