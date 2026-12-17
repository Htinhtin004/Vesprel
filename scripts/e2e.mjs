#!/usr/bin/env node
// End-to-end test in a real browser (Playwright + Chromium): website, app in server
// mode and offline mode, a full simulated therapy session with a safety fault,
// onboarding, doctor report, and a no-horizontal-scroll check at phone width.
//   npm run test:e2e            (SHOTS=dir to also save screenshots)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium'); process.exit(2); }

const SHOTS = process.env.SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'vesprel-e2e-'));
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: '0', LOG: '0', VESPREL_DB: join(dir, 'db.enc'), VESPREL_DATA_KEY: 'b'.repeat(64) } });
const base = await new Promise((res, rej) => {
  let out = '';
  server.stdout.on('data', (d) => { out += d; const m = out.match(/running at (http:\/\/[^\s]+)/); if (m) res(m[1]); });
  setTimeout(() => rej(new Error('server did not start')), 8000);
});

let failures = 0, passes = 0, browser;
async function step(name, fn) {
  try { await fn(); passes++; console.log(`ok   ${name}`); }
  catch (e) {
    failures++; console.log(`FAIL ${name}\n     ${e.message.split('\n')[0]}`);
    if (SHOTS) for (const c of browser?.contexts?.() ?? []) for (const [i, pg] of c.pages().entries()) await pg.screenshot({ path: join(SHOTS, `fail-${failures}-${i}.png`) }).catch(() => {});
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

browser = await chromium.launch();
async function newPage(viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark' });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  return page;
}
const noErrors = (p) => expect(p.errors.length === 0, `console errors: ${p.errors.join(' | ')}`);
const shot = async (p, name, full = true) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: full }); };
const noHScroll = async (p, where) => {
  const w = await p.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(w[0] <= w[1] + 1, `${where}: page is ${w[0]}px wide at ${w[1]}px viewport`);
};

// ------------------------------------------------------------------ website
await step('website: landing page renders real backtest numbers and the waitlist works', async () => {
  const p = await newPage({ width: 1280, height: 860 });
  await p.goto(base + '/');
  await p.waitForSelector('#bt-rows tr.hi');
  const txt = await p.textContent('#bt-rows');
  expect(/Vesprel/.test(txt) && /days/.test(txt), 'backtest rows missing');
  await shot(p, 'site-desktop');
  await p.fill('#wl-email', 'e2e@example.com');
  await p.click('#wl button[type=submit]');
  await p.waitForFunction(() => /on the list/.test(document.getElementById('wl-msg').textContent));
  noErrors(p);
  await p.setViewportSize({ width: 360, height: 780 });
  await noHScroll(p, 'landing @360');
  await shot(p, 'site-mobile');
  await p.context().close();
});
for (const [path, sel] of [['/science', '#bt tr'], ['/patch', '#spec'], ['/privacy', 'h1']]) {
  await step(`website: ${path} renders without errors at phone width`, async () => {
    const p = await newPage({ width: 360, height: 780 });
    await p.goto(base + path);
    await p.waitForSelector(sel);
    noErrors(p);
    if (path !== '/patch') await noHScroll(p, path);
    await shot(p, `site${path.replace('/', '-')}`);
    await p.context().close();
  });
}

// ------------------------------------------------------------------ app, server mode
const p = await newPage();
await step('app: demo sign-in shows the evening-before forecast', async () => {
  await p.goto(base + '/app/');
  await p.click('text=Explore with demo data');
  await p.waitForSelector('.hero-card h2');
  expect((await p.textContent('.hero-card h2')) === 'Period likely tomorrow', 'headline');
  expect(/Cramps are likely soon/.test(await p.textContent('.plan')), 'plan card');
  expect((await p.textContent('.mode')).trim() === 'Synced', 'should be in server mode');
  await shot(p, 'app-today');
  noErrors(p);
});
await step('app: logging pain and a symptom saves', async () => {
  await p.click('.chips.pain button[data-v="3"]');
  await p.waitForSelector('.chips.pain button[data-v="3"][aria-pressed="true"]');
  await p.click('.chips.wrap button[data-v="bloating"]');
  await p.waitForSelector('button[data-v="bloating"][aria-pressed="true"]');
});
await step('app: simulated session runs, a heater fault trips the cut-off, rating feeds ReliefLearn', async () => {
  await p.goto(base + '/app/#/relief');
  await p.click('text=Use the patch simulator');
  await p.waitForSelector('#status');
  await p.click('[data-act="start"]');
  await p.click('.pp[data-resolve="6"]');
  await p.waitForSelector('[data-act="stop"]');
  if (!(await p.$('details[data-sim][open]'))) await p.click('summary:has-text("Simulator controls")');
  await p.click('[data-act="speed"][data-n="60"]');
  await p.waitForFunction(() => parseFloat(document.querySelector('.metric b')?.textContent) >= 38.5, null, { timeout: 15000 });
  await p.click('[data-act="fault"][data-f="heaterShort"]');
  await p.waitForSelector('.banner.alert:has-text("Heat cut-off")', { timeout: 15000 });
  await shot(p, 'app-relief-cutoff');
  const log = await p.textContent('#blelog');
  expect(log.includes('01 02 01 04 1E 00'), 'START bytes should appear in the Bluetooth log');
  await p.click('[data-act="stop"]');
  await p.waitForSelector('.pp[data-resolve="3"]');
  await p.click('.pp[data-resolve="3"]');
  await p.waitForSelector('#toast.show:has-text("ReliefLearn updated")');
  await p.goto(base + '/app/#/insights');
  await p.waitForSelector('text=What works for you');
  expect(/From 15 rated sessions/.test(await p.textContent('.card')), 'session count should grow from 14 to 15');
  await shot(p, 'app-insights');
  noErrors(p);
});
await step('app: link loss mid-session stops the patch and asks for a rating', async () => {
  await p.goto(base + '/app/#/relief');
  await p.waitForSelector('[data-act="start"]');
  await p.click('[data-act="start"]');
  await p.click('.pp[data-resolve="5"]');
  await p.waitForSelector('[data-act="stop"]');
  if (!(await p.$('details[data-sim][open]'))) await p.click('summary:has-text("Simulator controls")');
  await p.click('[data-act="linklost"]');
  await p.waitForSelector('.sheet:has-text("Bluetooth link lost")');
  await p.click('.pp[data-resolve="4"]');
});
await step('app: cycle calendar, temperature chart and day logging', async () => {
  await p.goto(base + '/app/#/cycle');
  await p.waitForSelector('.cal-day.likely');
  await p.waitForSelector('.line-tens');
  await shot(p, 'app-cycle');
  const past = await p.$('.cal-day:not([data-future])');
  await past.click();
  await p.click('.sheet [data-g="pain"] button[data-v="2"]');
  await p.click('.sheet [data-resolve="save"]');
  await p.waitForSelector('#toast.show:has-text("Saved")');
  noErrors(p);
});
await step('app: Care screening, doctor report and share link', async () => {
  await p.goto(base + '/app/#/care');
  await p.waitForSelector('text=Book an appointment');
  await shot(p, 'app-care');
  const [popup] = await Promise.all([p.waitForEvent('popup'), p.click('[data-act="open"]')]);
  await popup.waitForSelector('text=Period pain report');
  await popup.close();
  await p.click('[data-act="share"]');
  await p.waitForSelector('#sharebox a');
  const href = await p.getAttribute('#sharebox a', 'href');
  const r = await fetch(href);
  expect(r.status === 200, `share link returned ${r.status}`);
  noErrors(p);
});
await step('app: every screen fits a 360 px phone without sideways scrolling', async () => {
  await p.setViewportSize({ width: 360, height: 760 });
  for (const t of ['today', 'relief', 'cycle', 'insights', 'care', 'settings']) {
    await p.goto(base + `/app/#/${t}`);
    await p.waitForSelector('.hello');
    await noHScroll(p, t);
  }
});
await step('app: desktop layout uses the side rail', async () => {
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.goto(base + '/app/#/today');
  await p.waitForSelector('.hero-card');
  const pos = await p.$eval('.tabs', (el) => getComputedStyle(el).position);
  expect(pos === 'sticky', `tabs position ${pos}`);
  await shot(p, 'app-desktop', false);
});
await step('app: health profile makes the safety gate block TENS', async () => {
  await p.goto(base + '/app/#/settings');
  await p.check('input[name="pacemaker"]');
  await p.click('[data-act="saveHealth"]');
  await p.waitForSelector('#toast.show:has-text("Health profile saved")');
  await p.goto(base + '/app/#/relief');
  await p.waitForSelector('.prog[data-id="tens"][disabled]');
  expect(await p.$eval('.prog[data-id="warmth"]', (b) => b.classList.contains('on')), 'Warmth should be the pick');
  noErrors(p);
});
await p.context().close();

// ------------------------------------------------------------------ onboarding + offline
await step('app: new user onboarding produces a forecast', async () => {
  const q = await newPage();
  await q.goto(base + '/app/');
  await q.click('[data-act="own"]');   // "Try without an account" (with server) / "Start with my own cycle" (offline)
  await q.fill('#name', 'Ada');
  await q.click('[data-act="next"]');
  await q.click('[data-act="finish"]');
  await q.waitForSelector('.hero-card h2');
  expect(/Period|late/.test(await q.textContent('.hero-card h2')), 'expected a forecast headline');
  noErrors(q);
  await q.context().close();
});
await step('app: offline mode runs entirely in the browser', async () => {
  const q = await newPage();
  await q.goto(base + '/app/?mode=offline');
  await q.click('text=Explore with demo data');
  await q.waitForSelector('.hero-card h2');
  expect((await q.textContent('.mode')).trim() === 'Offline', 'offline badge');
  await q.goto(base + '/app/?mode=offline#/relief');
  await q.click('[data-act="start"]');
  await q.click('.sheet [data-resolve="sim"]');
  await q.click('.pp[data-resolve="5"]');
  await q.waitForSelector('[data-act="stop"]');
  await q.goto(base + '/app/?mode=offline#/care');
  await q.click('[data-act="open"]');
  await q.waitForSelector('.report-view >> text=Period pain report');
  await q.click('text=Close report');
  noErrors(q);
  await q.context().close();
});

await browser.close();
server.kill('SIGTERM');
await new Promise((r) => server.once('exit', r));
rmSync(dir, { recursive: true, force: true });
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
