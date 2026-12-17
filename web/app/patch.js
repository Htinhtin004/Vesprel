// PatchLink: one interface over three transports.
//  - SimTransport: the in-browser simulator (shared/simulator.js), same bytes as the real patch
//  - WebBluetoothTransport: Chrome / Edge on Android, Windows, macOS, ChromeOS
//  - NativeBleTransport: the iPhone/Android shell app (Capacitor + @capacitor-community/bluetooth-le)
// Every byte in both directions is logged so the demo can show the protocol live.
import { PatchSimulator } from '../shared/simulator.js';
import { SERVICE_UUID, COMMAND_UUID, TELEMETRY_UUID, DEVICE_NAME, decodeTelemetry, toHex, fromHex } from '../shared/protocol.js';

class Emitter {
  constructor() { this.l = {}; }
  on(k, f) { (this.l[k] ??= new Set()).add(f); return () => this.l[k].delete(f); }
  emit(k, v) { for (const f of this.l[k] ?? []) { try { f(v); } catch (e) { console.error(e); } } }
}

export class SimTransport {
  constructor() {
    this.kind = 'simulator';
    this.sim = new PatchSimulator({ battery: 92 });
    this.speed = 1;
    this.timer = null;
  }
  async connect(onPacket, onDisconnect) {
    this.sim.connect();
    this.offT = this.sim.on('telemetry', (b) => onPacket(b));
    this.offE = this.sim.on('event', (e) => { if (e.type === 'disconnected') onDisconnect('link'); });
    this.timer = setInterval(() => this.sim.step(this.speed), 1000);
    this.sim.step(1);
  }
  async write(bytes) { const r = this.sim.write(bytes); if (!r.ok) throw new Error(`Patch refused the command (${r.error})`); return r; }
  async disconnect() { clearInterval(this.timer); this.timer = null; this.sim.disconnect(); this.offT?.(); this.offE?.(); }
  setSpeed(n) { this.speed = n; }
}

export class WebBluetoothTransport {
  static available() { return typeof navigator !== 'undefined' && !!navigator.bluetooth && window.isSecureContext; }
  constructor() { this.kind = 'bluetooth'; }
  async connect(onPacket, onDisconnect) {
    this.device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE_UUID] }, { name: DEVICE_NAME }], optionalServices: [SERVICE_UUID] });
    this.device.addEventListener('gattserverdisconnected', () => onDisconnect('link'));
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(SERVICE_UUID);
    this.cmd = await svc.getCharacteristic(COMMAND_UUID);
    this.tel = await svc.getCharacteristic(TELEMETRY_UUID);
    this.tel.addEventListener('characteristicvaluechanged', (e) => onPacket(new Uint8Array(e.target.value.buffer.slice(e.target.value.byteOffset, e.target.value.byteOffset + e.target.value.byteLength))));
    await this.tel.startNotifications();
  }
  async write(bytes) { await this.cmd.writeValueWithResponse(bytes); return { ok: true }; }
  async disconnect() { try { this.device?.gatt?.disconnect(); } catch { /* already gone */ } }
}

/** Capacitor native shell. Uses the bluetooth-le plugin's raw bridge (hex strings on native). */
export class NativeBleTransport {
  static plugin() {
    const C = globalThis.Capacitor;
    if (!C?.isNativePlatform?.()) return null;
    return C.Plugins?.BluetoothLe ?? C.registerPlugin?.('BluetoothLe') ?? null;
  }
  static available() { return !!NativeBleTransport.plugin(); }
  constructor() { this.kind = 'native'; this.ble = NativeBleTransport.plugin(); }
  async connect(onPacket, onDisconnect) {
    await this.ble.initialize({ androidNeverForLocation: true });
    const dev = await this.ble.requestDevice({ services: [SERVICE_UUID], namePrefix: 'Vesprel' });
    this.id = dev.deviceId;
    this.subs = [await this.ble.addListener(`disconnected|${this.id}`, () => onDisconnect('link'))];
    await this.ble.connect({ deviceId: this.id });
    this.subs.push(await this.ble.addListener(`notification|${this.id}|${SERVICE_UUID}|${TELEMETRY_UUID}`, (ev) => {
      const v = ev?.value;
      onPacket(typeof v === 'string' ? fromHex(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    }));
    await this.ble.startNotifications({ deviceId: this.id, service: SERVICE_UUID, characteristic: TELEMETRY_UUID });
  }
  async write(bytes) {
    await this.ble.write({ deviceId: this.id, service: SERVICE_UUID, characteristic: COMMAND_UUID, value: toHex(bytes).replace(/ /g, '') });
    return { ok: true };
  }
  async disconnect() { for (const s of this.subs ?? []) await s.remove?.(); try { await this.ble.disconnect({ deviceId: this.id }); } catch { /* ignore */ } }
}

export class PatchLink extends Emitter {
  constructor() {
    super();
    this.transport = null;
    this.last = null;
    this.history = [];   // [{t, skin, element}] for the live chart
    this.log = [];       // [{dir, hex, at}]
    this.state = 'disconnected';
  }
  get connected() { return this.state === 'connected'; }
  get isSim() { return this.transport?.kind === 'simulator'; }
  pushLog(dir, bytes) {
    this.log.unshift({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.log.length > 60) this.log.length = 60;
    this.emit('log', this.log);
  }
  async connect(kind) {
    if (this.transport) await this.disconnect();
    const T = kind === 'simulator' ? SimTransport : kind === 'native' ? NativeBleTransport : WebBluetoothTransport;
    const t = new T();
    this.state = 'connecting'; this.emit('state', this.state);
    try {
      await t.connect((bytes) => this.onPacket(bytes), (why) => this.onLost(why));
    } catch (e) {
      this.state = 'disconnected'; this.emit('state', this.state);
      throw e;
    }
    this.transport = t;
    this.history = [];
    this.state = 'connected'; this.emit('state', this.state);
  }
  onPacket(bytes) {
    this.pushLog('rx', bytes);
    let t;
    try { t = decodeTelemetry(bytes); } catch { return; }
    const prev = this.last;
    this.last = t;
    if (t.running) {
      this.history.push({ skin: t.skin, element: t.element, left: t.left });
      if (this.history.length > 900) this.history.shift();
    }
    this.emit('telemetry', t);
    if (prev?.running && !t.running) this.emit('ended', { prev, now: t });
  }
  onLost() {
    const wasRunning = this.last?.running;
    this.transport = null; this.state = 'disconnected';
    this.emit('state', this.state);
    if (wasRunning) this.emit('ended', { prev: this.last, now: null, link: true });
  }
  async send(bytes) {
    if (!this.transport) throw new Error('Connect the patch first');
    this.pushLog('tx', bytes);
    return this.transport.write(bytes);
  }
  async disconnect() {
    const t = this.transport;
    this.transport = null;
    if (t) await t.disconnect();
    if (this.state !== 'disconnected') { this.state = 'disconnected'; this.emit('state', this.state); }
  }
}
