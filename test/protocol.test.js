import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../shared/protocol.js';

test('START command for Full Relief is the 6 bytes shown in the design docs', () => {
  assert.equal(P.toHex(P.encodeStart({ heat: 2, mode: 1, level: 4, minutes: 30 })), '01 02 01 04 1E 00');
  assert.equal(P.toHex(P.encodeStop()), '02');
});

test('START rejects out-of-range values before they reach the patch', () => {
  assert.throws(() => P.encodeStart({ heat: 4, mode: 1, level: 4, minutes: 30 }), RangeError);
  assert.throws(() => P.encodeStart({ heat: 2, mode: 1, level: 11, minutes: 30 }), RangeError);
  assert.throws(() => P.encodeStart({ heat: 2, mode: 1, level: 4, minutes: 61 }), RangeError);
  assert.throws(() => P.encodeStart({ heat: 2, mode: 1, level: 4.5, minutes: 30 }), RangeError);
});

test('the telemetry packet in the design docs decodes to the documented values', () => {
  const t = P.decodeTelemetry(P.fromHex('9A 0E 30 0F 02 04 01 5C 09 1E EA 06'));
  assert.equal(t.skin, 37.38); assert.equal(t.element, 38.88);
  assert.equal(t.heat, 2); assert.equal(t.tens, 4); assert.equal(t.mode, 1); assert.equal(t.battery, 92);
  assert.equal(t.flags, 0x09); assert.ok(t.contact && t.running && !t.heatCutoff);
  assert.equal(t.seq, 30); assert.equal(t.left, 1770);
});

test('telemetry round-trips, including negative temperatures (sensor fault value)', () => {
  const src = { skin: -40, element: 41.27, heat: 3, tens: 0, mode: 0, battery: 7, flags: 0x60, seq: 255, left: 65535 };
  const t = P.decodeTelemetry(P.encodeTelemetry(src));
  for (const k of Object.keys(src)) assert.equal(t[k], src[k], k);
  assert.throws(() => P.decodeTelemetry(new Uint8Array(11)), RangeError);
});

test('decodeCommand flags malformed input instead of trusting it', () => {
  assert.equal(P.decodeCommand([1, 2, 3]).error, 'length');
  assert.equal(P.decodeCommand([0x99]).error, 'unknown op');
  assert.equal(P.decodeCommand([]).error, 'empty');
  assert.deepEqual(P.decodeCommand([1, 2, 1, 4, 30, 0]), { op: 1, heat: 2, mode: 1, level: 4, minutes: 30 });
});

test('firmware protocol.h matches shared/protocol.js', () => {
  const h = readFileSync(new URL('../firmware/vesprel_patch/protocol.h', import.meta.url), 'utf8');
  const def = (name) => (h.match(new RegExp(`#define ${name}\\s+(\\S+)`)) ?? [])[1];
  assert.equal(def('LP_SERVICE_UUID'), JSON.stringify(P.SERVICE_UUID));
  assert.equal(def('LP_COMMAND_UUID'), JSON.stringify(P.COMMAND_UUID));
  assert.equal(def('LP_TELEMETRY_UUID'), JSON.stringify(P.TELEMETRY_UUID));
  for (const [k, v] of Object.entries(P.OP)) assert.equal(Number(def(`LP_OP_${k}`)), v, k);
  for (const [k, v] of Object.entries(P.FLAG)) assert.equal(Number(def(`LP_FLAG_${k}`)), v, k);
});
