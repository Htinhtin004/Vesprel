// Vesprel Patch simulator. It behaves like the firmware: it accepts the same
// command bytes, runs the same safety rules (shared/rules.js, mirrored from the
// C core), drives a two-node thermal model of the heater and the skin, and
// emits the same 12-byte telemetry packets.
//
// Thermal model (lumped, per unit of patch):
//   C_e dTe/dt = P·u − g_es (Te − Ts)                 heater element
//   C_s dTs/dt = g_es (Te − Ts) − g_sb (Ts − Tbody)    skin under the patch
// Constants are chosen so 39 °C needs ≈40 % heater duty and full power would
// pass 42 °C, which is exactly why the cut-offs exist.

import { decodeCommand, encodeTelemetry, OP, HEAT_TARGET_C, FLAG } from './protocol.js';
import { clampCommand, evaluate, LIMITS, REASON } from './rules.js';

const P_MAX = 4.0;      // W, heater film at 100 % duty
const P_FAULT = 9.0;    // W, shorted heater track (fault injection)
const C_E = 6;          // J/K
const C_S = 45;         // J/K
const G_ES = 0.6;       // W/K element → skin
const G_SB = 0.36;      // W/K skin → body/air
const BATTERY_J = 1.1 * 3.7 * 3600; // 1,100 mAh Li-Po
const BASE_W = 0.05;
const TENS_W_PER_LEVEL = 0.012;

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

export class PatchSimulator {
  constructor({ seed = 7, battery = 92, bodySkin = 34.6 } = {}) {
    this.rand = mulberry32(seed);
    this.bodySkin = bodySkin;
    this.extraHeat = 0;     // °C added to the surroundings (e.g. hot-water bottle on top)
    this.skin = bodySkin;
    this.element = bodySkin + 0.2;
    this.batteryJ = BATTERY_J * battery / 100;
    this.charging = false;
    this.link = false;
    this.contact = true;
    this.faults = { heaterShort: false, skinSensorUnplugged: false, hotWaterBottle: false };
    this.fuseBlown = false;
    this.pairingUntil = 0;
    this.time = 0;
    this.seq = 0;
    this.listeners = { telemetry: new Set(), event: new Set() };
    this.resetSession();
  }

  resetSession() {
    this.session = { running: false, paused: false, heat: 0, mode: 0, level: 0, limit: 0, elapsed: 0, latchSkin: false, latchElement: false, integral: 0, reason: REASON.OK, pausedFor: 0 };
    this.u = 0;
    this.tensOn = false;
    this.heatSwitch = false;
  }

  on(kind, cb) { this.listeners[kind].add(cb); return () => this.listeners[kind].delete(cb); }
  emit(kind, payload) { for (const cb of this.listeners[kind]) cb(payload); }

  get batteryPct() { return Math.max(0, Math.min(100, (100 * this.batteryJ) / BATTERY_J)); }

  connect() { this.link = true; this.emit('event', { type: 'connected' }); }
  disconnect() {
    this.link = false;
    if (this.session.running) this.stopSession(REASON.LINK_LOST);
    this.emit('event', { type: 'disconnected' });
  }

  /** Bytes arriving on the COMMAND characteristic. Returns what the firmware did (for tests and logs). */
  write(bytes) {
    if (!this.link) return { ok: false, error: 'not connected' };
    const cmd = decodeCommand(bytes);
    if (cmd.error) return { ok: false, error: cmd.error };
    switch (cmd.op) {
      case OP.START: {
        const c = clampCommand(cmd);
        if (!c.valid) return { ok: false, error: 'invalid command' };
        this.resetSession();
        Object.assign(this.session, { running: true, heat: c.heat, mode: c.mode, level: c.level, limit: c.minutes * 60 });
        // Refuse to start in a state the rules would stop immediately.
        const d = this.rules();
        if (d.stop) { this.stopSession(d.reason); return { ok: false, error: 'blocked', reason: d.reason }; }
        this.emit('event', { type: 'started', clamped: c.clamped, command: c });
        return { ok: true, clamped: c.clamped, command: c };
      }
      case OP.STOP: if (this.session.running) this.stopSession(REASON.OK, 'user'); return { ok: true };
      case OP.PAUSE: if (this.session.running) this.session.paused = true; return { ok: true };
      case OP.RESUME: this.session.paused = false; this.session.pausedFor = 0; return { ok: true };
      case OP.SET_TENS: {
        if (!this.session.running || this.session.mode === 0) return { ok: false, error: 'no TENS running' };
        this.session.level = Math.max(1, Math.min(LIMITS.MAX_TENS, cmd.level));
        return { ok: true, level: this.session.level };
      }
      case OP.NUDGE: this.emit('event', { type: 'nudge' }); return { ok: true };
      default: return { ok: false, error: 'unknown op' };
    }
  }

  /** Physical button: short press pauses/resumes, a 2 s hold stops, a 5 s hold opens pairing. */
  button(holdSeconds = 0) {
    if (holdSeconds >= 5) { this.pairingUntil = this.time + 60; this.emit('event', { type: 'pairing' }); }
    else if (holdSeconds >= 2) { if (this.session.running) this.stopSession(REASON.OK, 'button'); }
    else if (this.session.running) this.session.paused = !this.session.paused;
  }

  setCharging(on) { this.charging = !!on; }
  setContact(on) { this.contact = !!on; }
  setBattery(pct) { this.batteryJ = BATTERY_J * Math.max(0, Math.min(100, pct)) / 100; }
  inject(fault, on) {
    if (!(fault in this.faults)) throw new Error(`unknown fault ${fault}`);
    this.faults[fault] = !!on;
  }
  replaceArc() { this.fuseBlown = false; this.faults.heaterShort = false; }

  stopSession(reason, by = 'rules') {
    const s = this.session;
    const summary = { type: 'stopped', reason, by, elapsed: s.elapsed };
    s.running = false; s.paused = false; s.reason = reason;
    this.u = 0; this.tensOn = false; this.heatSwitch = false;
    this.emit('event', summary);
  }

  sensorReading() {
    const noise = () => (this.rand() - 0.5) * 0.04;
    return {
      skin: this.faults.skinSensorUnplugged ? -40 : this.skin + noise(),
      element: this.element + noise(),
      skinOk: !this.faults.skinSensorUnplugged,
    };
  }

  rules(reading = this.sensorReading()) {
    const s = this.session;
    return evaluate({
      skin: Math.round(reading.skin * 100), element: Math.round(reading.element * 100),
      skinOk: reading.skinOk, elementOk: true, contact: this.contact, link: this.link,
      charging: this.charging, battery: Math.round(this.batteryPct), elapsed: s.elapsed, limit: s.limit,
      heat: s.heat, tens: s.level, latchSkin: s.latchSkin, latchElement: s.latchElement,
    });
  }

  /** Advance one simulated second: firmware control loop, then physics. */
  tick() {
    const s = this.session;
    const reading = this.sensorReading();
    if (s.running) {
      const d = this.rules(reading);
      const newlyTripped = (d.latchSkin && !s.latchSkin) || (d.latchElement && !s.latchElement);
      s.latchSkin = d.latchSkin; s.latchElement = d.latchElement;
      if (newlyTripped) this.emit('event', { type: 'cutoff', reason: d.reason });
      if (d.stop) this.stopSession(d.reason);
      else {
        s.reason = d.reason;
        const target = HEAT_TARGET_C[s.heat];
        if (d.heatAllowed && !s.paused && target) {
          // PI control on skin temperature, with a comfort ceiling on the element.
          // Feed-forward for the expected duty, P on the error, I only while not saturated (anti-windup).
          const err = target - reading.skin;
          const ff = (G_SB * (target - this.bodySkin)) / P_MAX;
          let u = ff + 0.3 * err + 0.004 * s.integral;
          if (u > 0 && u < 1) s.integral = Math.max(-60, Math.min(60, s.integral + err));
          if (reading.element > 46.5) u = Math.min(u, Math.max(0, (47.5 - reading.element) / 1.0) * 0.4);
          this.u = Math.max(0, Math.min(1, u));
        } else this.u = 0;
        this.heatSwitch = d.heatAllowed && !s.paused;
        this.tensOn = d.tensAllowed && !s.paused;
        if (s.paused) {
          s.pausedFor++;
          if (s.pausedFor >= 600) this.stopSession(REASON.OK, 'pause timeout');
        } else s.elapsed++;
      }
    } else { this.u = 0; this.tensOn = false; this.heatSwitch = false; }

    // physics, 10 sub-steps
    // A shorted heater track bypasses the PWM: full fault power whenever the load switch is closed.
    // Only the firmware opening the switch (element cut-off) stops it.
    const short = this.faults.heaterShort && this.heatSwitch;
    const watts = this.fuseBlown ? 0 : short ? P_FAULT : P_MAX * this.u;
    this.extraHeat = this.faults.hotWaterBottle ? Math.min(8.5, this.extraHeat + 0.08) : Math.max(0, this.extraHeat - 0.05);
    const ambient = this.bodySkin + this.extraHeat;
    for (let k = 0; k < 10; k++) {
      const dt = 0.1;
      const q = G_ES * (this.element - this.skin);
      this.element += dt * (watts - q) / C_E;
      this.skin += dt * (q - G_SB * (this.skin - ambient)) / C_S;
    }
    if (!this.fuseBlown && this.skin >= LIMITS.FUSE / 100) { this.fuseBlown = true; this.emit('event', { type: 'fuse' }); }

    // battery
    const load = BASE_W + watts + (this.tensOn ? TENS_W_PER_LEVEL * s.level : 0);
    if (this.charging) this.batteryJ = Math.min(BATTERY_J, this.batteryJ + 5.0);
    else this.batteryJ = Math.max(0, this.batteryJ - load);
    this.time++;
    this.seq = (this.seq + 1) & 0xff;
  }

  telemetry() {
    const s = this.session;
    const r = this.sensorReading();
    let flags = 0;
    if (this.contact) flags |= FLAG.SKIN_CONTACT;
    if (this.time < this.pairingUntil) flags |= FLAG.PAIRING;
    if (this.charging) flags |= FLAG.CHARGING;
    if (s.running) flags |= FLAG.RUNNING;
    if (s.latchSkin || s.latchElement) flags |= FLAG.HEAT_CUTOFF;
    if (!r.skinOk) flags |= FLAG.SENSOR_FAULT;
    if (this.batteryPct <= 15) flags |= FLAG.LOW_BATTERY;
    if (s.paused) flags |= FLAG.PAUSED;
    return encodeTelemetry({
      skin: r.skinOk ? r.skin : -40, element: r.element,
      heat: s.running ? s.heat : 0, tens: s.running && this.tensOn ? s.level : 0, mode: s.running ? s.mode : 0,
      battery: this.batteryPct, flags, seq: this.seq, left: s.running ? s.limit - s.elapsed : 0,
    });
  }

  /** Advance n seconds; emits the telemetry of the last second (one packet per call). */
  step(n = 1) {
    for (let i = 0; i < n; i++) this.tick();
    const packet = this.telemetry();
    if (this.link) this.emit('telemetry', packet);
    return packet;
  }
}
