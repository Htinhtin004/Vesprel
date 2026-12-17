import { html, render, onAct, toast, askPain, sheet } from '../ui.js';
import { liveChart } from '../charts.js';
import { PROGRAMMES, PROGRAMME_BY_ID } from '../../shared/relieflearn.js';
import { fromHex, encodeStop, encodePause, encodeResume, encodeSetTens, encodeNudge, HEAT_TARGET_C, MODE_NAME, decodeTelemetry, describeFlags } from '../../shared/protocol.js';
import { REASON_TEXT } from '../../shared/rules.js';
import { WebBluetoothTransport, NativeBleTransport } from '../patch.js';

const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export async function mount(root, ctx) {
  const today = ctx.today();
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const summary = ctx.state.summary ?? await ctx.api.summary(today);
  ctx.state.summary = summary;
  const rec = summary.recommendation;
  const allowed = new Set(rec.allowed);
  let selected = q.get('p') && PROGRAMME_BY_ID[q.get('p')] ? q.get('p') : rec.id;
  let placement = (await ctx.api.me()).profile.placement ?? 'front';
  const patch = ctx.patch;
  const bleOk = NativeBleTransport.available() || WebBluetoothTransport.available();

  const metrics = () => {
    const t = patch.last;
    const on = patch.connected && t;
    const target = on && t.running ? HEAT_TARGET_C[t.heat] : null;
    return html`
      <div class="metric"><span class="k">Skin</span><b class="mono">${on && !t.sensorFault ? `${t.skin.toFixed(1)}°` : '—'}</b><span class="tiny muted">${target ? `target ${target}°` : 'TMP117 sensor'}</span></div>
      <div class="metric"><span class="k">TENS</span><b class="mono">${on && t.running && t.mode ? `${t.tens}/10` : on && t.running ? 'off' : '—'}</b><span class="tiny muted">${on && t.running && t.mode ? MODE_NAME[t.mode] : 'level'}</span></div>
      <div class="metric"><span class="k">Timer</span><b class="mono">${on && t.running ? mmss(t.left) : '—'}</b><span class="tiny muted">${on && t.paused ? 'paused' : 'remaining'}</span></div>
      <div class="metric"><span class="k">Battery</span><b class="mono">${on ? `${t.battery}%` : '—'}</b><span class="tiny muted">${on && t.charging ? 'charging' : on ? '≈ 2 h per charge' : ''}</span></div>`;
  };
  const alerts = () => {
    const t = patch.last;
    if (!patch.connected || !t) return '';
    const out = [];
    if (t.heatCutoff) out.push(['alert', 'Heat cut-off', 'A temperature limit was reached and the patch switched its heater off by itself. Take the patch off and check your skin.']);
    if (t.sensorFault) out.push(['alert', 'Sensor fault', REASON_TEXT[1]]);
    if (t.running && t.mode && !t.contact) out.push(['warn', 'Pads not touching skin', REASON_TEXT[8]]);
    if (t.charging) out.push(['info', 'Charging', REASON_TEXT[3]]);
    if (t.lowBattery && !t.charging) out.push(['warn', 'Battery low', 'Charge soon. At 5 % the patch stops everything.']);
    return html`${out.map(([k, a, b]) => html`<div class="banner ${k}" role="${k === 'alert' ? 'alert' : 'status'}"><b>${a}</b> ${b}</div>`)}`;
  };
  const status = () => {
    const t = patch.last;
    if (!patch.connected) return 'Not connected';
    if (!t) return 'Connected, waiting for data…';
    return `${patch.isSim ? 'Simulator' : 'Vesprel Patch'} · ${describeFlags(t.flags)} · element ${t.element.toFixed(1)}°`;
  };
  const logRows = () => html`${patch.log.slice(0, 14).map((l) => {
    let note = '';
    if (l.dir === 'rx') { try { const t = decodeTelemetry(fromHex(l.hex)); note = `skin ${t.skin.toFixed(2)} · left ${t.left}s · flags ${t.flags.toString(16).padStart(2, '0')}`; } catch { note = ''; } }
    return html`<li><span class="dir ${l.dir}">${l.dir === 'tx' ? 'App → patch' : 'Patch → app'}</span><code>${l.hex}</code><span class="tiny muted">${note}</span></li>`;
  })}`;

  const running = () => patch.connected && patch.last?.running;

  const draw = () => {
    const t = patch.last;
    const sim = patch.isSim ? patch.transport.sim : null;
    render(root, html`
      <section class="hello"><div><p class="eyebrow">Relief</p><h1>Patch control</h1></div>
        <span class="pill ${patch.connected ? 'ok' : ''}">${patch.connected ? (patch.isSim ? 'Simulator connected' : 'Patch connected') : 'Not connected'}</span></section>

      <section class="card">
        ${patch.connected
          ? html`<div class="card-head"><div><h3>${patch.isSim ? 'Patch simulator' : 'Vesprel Patch'}</h3><p class="tiny muted" id="status">${status()}</p></div><button class="btn small ghost" data-act="disconnect">Disconnect</button></div>`
          : html`<h3>Connect</h3><p class="muted small" style="margin:.3rem 0 .8rem">The simulator runs the same safety rules and byte protocol as the patch firmware, so everything below works without hardware.</p>
            <div class="row-btns"><button class="btn primary" data-act="sim">Use the patch simulator</button>
            <button class="btn" data-act="ble" ${bleOk ? '' : 'disabled'}>Connect real patch</button></div>
            ${bleOk ? '' : html`<p class="tiny muted" style="margin-top:.6rem">Bluetooth from a web page needs Chrome or Edge on Android, Windows, macOS or ChromeOS over HTTPS. On iPhone, use the Vesprel app.</p>`}`}
        <div class="metrics" id="metrics">${metrics()}</div>
        <div id="alerts">${alerts()}</div>
        <div class="live" id="chart">${liveChart(patch.history, t?.running ? HEAT_TARGET_C[t.heat] : null)}</div>
        <p class="tiny muted legend"><span class="sw skin"></span>skin (controls the heat) <span class="sw element"></span>heater element</p>
      </section>

      ${running()
        ? html`<section class="card">
            <div class="card-head"><h3>${PROGRAMME_BY_ID[ctx.state.session?.programme]?.name ?? 'Session'} running</h3><span class="pill heat">${t.paused ? 'Paused' : 'On'}</span></div>
            <div class="row-btns">
              <button class="btn" data-act="pause">${t.paused ? 'Resume' : 'Pause'}</button>
              <button class="btn danger" data-act="stop">Stop</button>
              ${t.mode ? html`<span class="stepper" role="group" aria-label="TENS level"><button class="btn small" data-act="tens" data-d="-1" aria-label="Lower TENS">−</button><span class="mono">TENS ${t.tens || ctx.state.session?.tens || ''}</span><button class="btn small" data-act="tens" data-d="1" aria-label="Raise TENS">+</button></span>` : ''}
            </div>
            <p class="tiny muted" style="margin-top:.6rem">The pod button does the same: press to pause, hold 2 s to stop. You will be asked to rate your pain when the session ends.</p>
          </section>`
        : html`<section class="card">
            <h3>Choose a programme</h3>
            <div class="progs" role="radiogroup" aria-label="Programme">
              ${PROGRAMMES.map((p) => {
                const row = summary.recommendation && p.id === rec.id;
                const dis = !allowed.has(p.id);
                return html`<button class="prog ${selected === p.id ? 'on' : ''}" role="radio" aria-checked="${selected === p.id}" data-act="pick" data-id="${p.id}" ${dis ? 'disabled' : ''}>
                  <span class="name">${p.name}${row ? html` <span class="pill heat">Best for you</span>` : ''}</span>
                  <span class="tiny muted">${p.blurb}</span>
                  <span class="tiny">${p.minutes} min${dis ? ' · not available for your health profile' : ''}</span></button>`;
              })}
            </div>
            <div class="field" style="margin-top:1rem"><span class="label">Placement</span>
              <div class="seg" role="group" aria-label="Placement">${['front', 'back'].map((pl) => html`<button data-act="place" data-v="${pl}" aria-pressed="${placement === pl}">${pl === 'front' ? 'Lower belly' : 'Lower back'}</button>`)}</div></div>
            <div class="row-btns" style="margin-top:1rem"><button class="btn primary big" data-act="start" ${allowed.size ? '' : 'disabled'}>Start ${PROGRAMME_BY_ID[selected].name}</button>
            ${patch.connected ? html`<button class="btn ghost" data-act="nudge">Test vibration</button>` : ''}</div>
            ${allowed.size ? '' : html`<p class="banner warn">No programme can run with your current settings (sleep mode or skin irritation). Check Settings.</p>`}
            <p class="tiny muted" style="margin-top:.6rem">Two independent checks: the server checks your health profile before sending a command, then the patch clamps time and intensity and cuts heat at 42 °C on its own.</p>
          </section>`}

      ${sim ? html`<details class="card sim" ${ctx.state.simOpen ? 'open' : ''} data-sim>
        <summary><h3>Simulator controls</h3><span class="tiny muted">for demos and testing</span></summary>
        <div class="field"><span class="label">Time</span><div class="seg" role="group" aria-label="Demo speed">${[1, 10, 60].map((n) => html`<button data-act="speed" data-n="${n}" aria-pressed="${patch.transport.speed === n}">${n}×</button>`)}</div></div>
        <div class="field"><span class="label">Inject a fault</span><div class="chips wrap">
          <button data-act="fault" data-f="heaterShort" aria-pressed="${sim.faults.heaterShort}">Heater short circuit</button>
          <button data-act="fault" data-f="hotWaterBottle" aria-pressed="${sim.faults.hotWaterBottle}">Hot-water bottle on top</button>
          <button data-act="fault" data-f="skinSensorUnplugged" aria-pressed="${sim.faults.skinSensorUnplugged}">Unplug skin sensor</button>
          <button data-act="contact" aria-pressed="${!sim.contact}">Lift pads off skin</button>
        </div></div>
        <div class="field"><span class="label">Power and link</span><div class="chips wrap">
          <button data-act="charge" aria-pressed="${sim.charging}">Charger plugged in</button>
          <button data-act="battery5">Battery to 6 %</button>
          <button data-act="battery100">Battery to 92 %</button>
          <button data-act="linklost">Drop Bluetooth link</button>
        </div></div>
        <div class="field"><span class="label">Pod button</span><div class="chips wrap">
          <button data-act="press" data-h="0">Press</button><button data-act="press" data-h="2">Hold 2 s</button><button data-act="press" data-h="5">Hold 5 s (pairing)</button>
        </div></div>
        ${sim.fuseBlown ? html`<p class="banner alert">The 45 °C thermal fuse has blown: the heater is dead until the arc is replaced. <button class="btn small" data-act="arc">Replace arc</button></p>` : ''}
      </details>` : ''}

      ${patch.connected ? html`<details class="card"><summary><h3>Bluetooth log</h3><span class="tiny muted">every byte between app and patch</span></summary>
        <ul class="blelog" id="blelog">${logRows()}</ul>
        <p class="tiny muted">Command START = 01 · heat · mode · TENS level · minutes (2 bytes, little-endian). Telemetry = 12 bytes once a second. Spec: shared/protocol.js.</p></details>` : ''}
    `);
    root.querySelector('[data-sim]')?.addEventListener('toggle', (e) => { ctx.state.simOpen = e.target.open; });
  };
  draw();

  let lastRunning = running();
  const offT = patch.on('telemetry', (t) => {
    if (ctx.state.session && t.running) ctx.state.session.maxSkin = Math.max(ctx.state.session.maxSkin ?? 0, t.skin);
    if (running() !== lastRunning) { lastRunning = running(); draw(); return; }
    const m = root.querySelector('#metrics'); if (m) render(m, metrics());
    const a = root.querySelector('#alerts'); if (a) render(a, alerts());
    const c = root.querySelector('#chart'); if (c) render(c, liveChart(patch.history, t.running ? HEAT_TARGET_C[t.heat] : null));
    const st = root.querySelector('#status'); if (st) st.textContent = status();
    const l = root.querySelector('#blelog'); if (l) render(l, logRows());
    const pauseBtn = root.querySelector('[data-act="pause"]'); if (pauseBtn) pauseBtn.textContent = t.paused ? 'Resume' : 'Pause';
  });
  const offS = patch.on('state', () => { lastRunning = running(); draw(); });
  const offAct = onAct(root, {
    async sim() { await patch.connect('simulator'); toast('Simulator connected'); },
    async ble() {
      try { await patch.connect(NativeBleTransport.available() ? 'native' : 'bluetooth'); toast('Vesprel Patch connected'); }
      catch (e) { if (e.name !== 'NotFoundError') throw e; toast('No patch chosen'); }
    },
    async disconnect() { await patch.disconnect(); },
    async pick(el) { selected = el.dataset.id; draw(); },
    async place(el) { placement = el.dataset.v; draw(); },
    async nudge() { await patch.send(encodeNudge()); toast('Vibration sent'); },
    async start() {
      if (!patch.connected) {
        const go = await sheet(html`<h2>Connect first</h2><p class="muted" style="margin:.6rem 0 1rem">No patch is connected. Use the simulator to try this programme?</p>
          <div class="row-btns"><button class="btn primary" data-resolve="sim">Use the simulator</button><button class="btn ghost" data-resolve="no">Cancel</button></div>`);
        if (go !== 'sim') return;
        await patch.connect('simulator');
      }
      const painBefore = await askPain('How bad is the pain right now?', 'ReliefLearn compares this with how you feel afterwards.');
      if (painBefore === null) return;
      let r;
      try { r = await ctx.api.startTherapy({ programme: selected, placement, painBefore }); }
      catch (e) {
        if (e.status === 403) {
          await sheet(html`<h2>Blocked by the safety gate</h2><ul class="reasons">${(e.details?.blocked ?? [e.message]).map((b) => html`<li>${b}</li>`)}</ul><button class="btn primary" data-resolve="ok">OK</button>`);
          return;
        }
        throw e;
      }
      ctx.state.session = { id: r.session.id, programme: selected, painBefore, tens: r.command.level, maxSkin: 0, startedAt: Date.now() };
      try { await patch.send(fromHex(r.hex)); }
      catch (e) { await ctx.api.finishTherapy(r.session.id, { endedReason: 'abandoned' }); ctx.state.session = null; throw e; }
      for (const a of r.adjusted) toast(a);
      toast(`${PROGRAMME_BY_ID[selected].name} started · command ${r.hex}`);
      patch.history = [];
      if (patch.isSim) patch.transport.sim.step(0);
    },
    async stop() { if (ctx.state.session) ctx.state.session.stopRequested = true; await patch.send(encodeStop()); },
    async pause() { await patch.send(patch.last?.paused ? encodeResume() : encodePause()); },
    async tens(el) {
      const cur = patch.last?.tens || ctx.state.session?.tens || 1;
      const next = Math.max(1, Math.min(10, cur + Number(el.dataset.d)));
      await patch.send(encodeSetTens(next));
      if (ctx.state.session) ctx.state.session.tens = next;
      toast(`TENS level ${next}`);
    },
    async speed(el) { patch.transport.setSpeed(Number(el.dataset.n)); draw(); },
    async fault(el) { const sim = patch.transport.sim; const f = el.dataset.f; sim.inject(f, !sim.faults[f]); draw(); },
    async contact() { const sim = patch.transport.sim; sim.setContact(!sim.contact); draw(); },
    async charge() { const sim = patch.transport.sim; sim.setCharging(!sim.charging); draw(); },
    async battery5() { patch.transport.sim.setBattery(6); draw(); },
    async battery100() { patch.transport.sim.setBattery(92); draw(); },
    async linklost() { await patch.disconnect(); toast('Link dropped. The patch stopped everything on its own.'); },
    async press(el) { patch.transport.sim.button(Number(el.dataset.h)); toast(el.textContent.trim()); },
    async arc() { patch.transport.sim.replaceArc(); draw(); },
  });
  return () => { offT(); offS(); offAct(); };
}
