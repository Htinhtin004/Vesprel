// Vesprel Patch Bluetooth LE protocol (v1). Shared by the app, the server, the
// simulator and documented for the firmware (firmware/vesprel_patch/protocol.h).
//
// GATT service  : SERVICE_UUID
//   COMMAND     : write (with response), bonded devices only in production
//   TELEMETRY   : notify, 12 bytes, once per second

export const SERVICE_UUID = '7a1e0001-5665-7370-7265-6c5061746368';
export const COMMAND_UUID = '7a1e0002-5665-7370-7265-6c5061746368';
export const TELEMETRY_UUID = '7a1e0003-5665-7370-7265-6c5061746368';
export const DEVICE_NAME = 'Vesprel Patch';

export const OP = Object.freeze({ START: 0x01, STOP: 0x02, PAUSE: 0x03, RESUME: 0x04, SET_TENS: 0x05, NUDGE: 0x06 });
export const HEAT_TARGET_C = Object.freeze({ 0: null, 1: 38.0, 2: 39.0, 3: 40.5 });
export const MODE = Object.freeze({ OFF: 0, HF: 1, BURST: 2 });
export const MODE_NAME = Object.freeze({ 0: 'off', 1: 'HF', 2: 'burst' });

export const FLAG = Object.freeze({
  SKIN_CONTACT: 0x01, // electrodes see skin impedance
  PAIRING: 0x02,      // pairing window open (button held 5 s)
  CHARGING: 0x04,
  RUNNING: 0x08,      // a session is active (may be paused)
  HEAT_CUTOFF: 0x10,  // skin 42 °C or element 50 °C limit tripped, heat latched off
  SENSOR_FAULT: 0x20,
  LOW_BATTERY: 0x40,
  PAUSED: 0x80,
});

export function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

export function fromHex(hex) {
  const clean = String(hex).replace(/[^0-9a-f]/gi, '');
  if (clean.length % 2) throw new RangeError('Odd hex length');
  return Uint8Array.from(clean.match(/../g) ?? [], (h) => parseInt(h, 16));
}

function intIn(v, lo, hi, name) {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${name} must be an integer ${lo}–${hi}, got ${v}`);
  return v;
}

/** START: [01, heat 0–3, mode 0–2, TENS level 0–10, minutes LE16 1–60] */
export function encodeStart({ heat, mode, level, minutes }) {
  intIn(heat, 0, 3, 'heat'); intIn(mode, 0, 2, 'mode'); intIn(level, 0, 10, 'level'); intIn(minutes, 1, 60, 'minutes');
  return Uint8Array.of(OP.START, heat, mode, level, minutes & 0xff, (minutes >> 8) & 0xff);
}
export const encodeStop = () => Uint8Array.of(OP.STOP);
export const encodePause = () => Uint8Array.of(OP.PAUSE);
export const encodeResume = () => Uint8Array.of(OP.RESUME);
export const encodeNudge = () => Uint8Array.of(OP.NUDGE);
export function encodeSetTens(level) { intIn(level, 0, 10, 'level'); return Uint8Array.of(OP.SET_TENS, level); }

/** Decodes without trusting the sender; range limits are enforced later by the firmware rules. */
export function decodeCommand(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!b.length) return { op: null, error: 'empty' };
  switch (b[0]) {
    case OP.START:
      if (b.length !== 6) return { op: OP.START, error: 'length' };
      return { op: OP.START, heat: b[1], mode: b[2], level: b[3], minutes: b[4] | (b[5] << 8) };
    case OP.SET_TENS:
      if (b.length !== 2) return { op: OP.SET_TENS, error: 'length' };
      return { op: OP.SET_TENS, level: b[1] };
    case OP.STOP: case OP.PAUSE: case OP.RESUME: case OP.NUDGE:
      return b.length === 1 ? { op: b[0] } : { op: b[0], error: 'length' };
    default:
      return { op: b[0], error: 'unknown op' };
  }
}

/** Telemetry, 12 bytes:
 *  0-1 skin °C ×100 (int16 LE) · 2-3 element °C ×100 (int16 LE) · 4 heat level · 5 TENS level
 *  6 mode · 7 battery % · 8 flags · 9 sequence · 10-11 seconds left (uint16 LE) */
export function encodeTelemetry(t) {
  const b = new Uint8Array(12);
  const dv = new DataView(b.buffer);
  const c = (x) => Math.max(-32768, Math.min(32767, Math.round(x * 100)));
  dv.setInt16(0, c(t.skin), true);
  dv.setInt16(2, c(t.element), true);
  b[4] = t.heat & 0xff; b[5] = t.tens & 0xff; b[6] = t.mode & 0xff;
  b[7] = Math.max(0, Math.min(100, Math.round(t.battery)));
  b[8] = t.flags & 0xff; b[9] = t.seq & 0xff;
  dv.setUint16(10, Math.max(0, Math.min(65535, Math.round(t.left))), true);
  return b;
}

export function decodeTelemetry(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer ? bytes.buffer.slice(bytes.byteOffset ?? 0, (bytes.byteOffset ?? 0) + bytes.byteLength) : bytes);
  if (b.length !== 12) throw new RangeError(`Telemetry must be 12 bytes, got ${b.length}`);
  const dv = new DataView(b.buffer, b.byteOffset, 12);
  const flags = b[8];
  return {
    skin: dv.getInt16(0, true) / 100,
    element: dv.getInt16(2, true) / 100,
    heat: b[4], tens: b[5], mode: b[6], battery: b[7], flags, seq: b[9],
    left: dv.getUint16(10, true),
    contact: !!(flags & FLAG.SKIN_CONTACT),
    pairing: !!(flags & FLAG.PAIRING),
    charging: !!(flags & FLAG.CHARGING),
    running: !!(flags & FLAG.RUNNING),
    heatCutoff: !!(flags & FLAG.HEAT_CUTOFF),
    sensorFault: !!(flags & FLAG.SENSOR_FAULT),
    lowBattery: !!(flags & FLAG.LOW_BATTERY),
    paused: !!(flags & FLAG.PAUSED),
  };
}

export function describeFlags(flags) {
  const names = { SKIN_CONTACT: 'on skin', PAIRING: 'pairing', CHARGING: 'charging', RUNNING: 'running', HEAT_CUTOFF: 'heat cut-off', SENSOR_FAULT: 'sensor fault', LOW_BATTERY: 'low battery', PAUSED: 'paused' };
  return Object.entries(FLAG).filter(([, bit]) => flags & bit).map(([k]) => names[k]).join(' · ') || 'idle';
}
