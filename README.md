# Vesprel

**Relief that arrives before the cramp does.** Vesprel forecasts period pain days ahead, tells
you the evening before, runs the Vesprel Patch Arc (a smart heat + TENS wearable), learns which
drug-free programme works for *your* body, and flags warning signs (such as those NICE lists for
endometriosis) with a one-page doctor report.

This repository is the working prototype: website, installable web app, server, Bluetooth
protocol, patch simulator, firmware, native mobile shell, real-data pipeline and tests.

| Part | Where | Status |
|---|---|---|
| Website (landing, science, patch design, privacy) | `web/` | working |
| Web app, installable on Android/desktop (PWA) | `web/app/` | working, end-to-end tested |
| iPhone/Android native shell (for Bluetooth on iPhone) | `mobile/` | configured; native build needs Xcode / Android Studio |
| Server: HTTPS API, encrypted store, share links | `server/` | working, tested |
| Shared engine: forecast, ReliefLearn, safety gate, screening, report | `shared/` | working, tested |
| Patch simulator (thermal model + firmware rules) | `shared/simulator.js` | working, tested |
| Firmware for ESP32-C3 | `firmware/` | safety core tested in C; sketch syntax-checked, not run on hardware |
| Real-data pipeline + backtest | `scripts/build-data.mjs`, `data/` | working |

---

![Vesprel app: Today screen with demo data](docs/screenshots/app-desktop.png)

## Quick start

Needs **Node.js 20 or newer**. No `npm install` is needed: the server and app use only the
Node standard library and plain browser JavaScript.

```bash
npm start
```

Open <http://localhost:8080> (website) and <http://localhost:8080/app/> (app). Tap
**Explore with demo data** to meet the demo user, Maya, or **Start with my own cycle**.

Run the checks:

```bash
npm test                 # 87 unit, integration and API tests (Node's built-in test runner)
npm run test:firmware    # compiles the C safety core with gcc and runs 33 shared test vectors
npm run check:firmware   # strict syntax check of the ESP32 sketch against stub headers
npm run test:e2e         # 15 end-to-end steps in Chromium (needs Playwright installed)
```

## Show it at https://vesprel.com

The address bar can read `https://vesprel.com` on your demo laptop. Your laptop answers for
that name locally; nothing on the internet changes.

**1. Make a certificate** (once). Install [mkcert](https://github.com/FiloSottile/mkcert)
first for a normal padlock with no warning; otherwise the script makes a self-signed one and
the browser will warn.

```bash
npm run cert
```

**2. Start the HTTPS server** on port 8443:

```bash
npm run start:vesprel.com
```

**3a. Open a Chrome window that maps vesprel.com to this laptop** (no admin rights, no hosts
file; uses a separate Chrome profile so your normal browsing is untouched):

```bash
sh tools/open-chrome-vesprel.sh
```

On Windows run `tools/open-chrome-vesprel.ps1` in PowerShell.

**3b. Or use the hosts file** so every browser on the laptop goes to the demo: add
`127.0.0.1 vesprel.com www.vesprel.com` to `/etc/hosts` (macOS/Linux) or
`C:\Windows\System32\drivers\etc\hosts` (Windows), then start the server on port 443:

```bash
PORT=443 npm run start:vesprel.com
```

Remove the hosts line after the demo, otherwise you cannot reach the real vesprel.com.

Verified on 1 December 2026 in a real (headed) Chromium window, following exactly these steps
(screenshots in `docs/screenshots/real-chrome-*.png`): the address bar shows `vesprel.com` with a
valid padlock, Chrome offers **Install** for the app, `https://vesprel.com/app/` is a secure
context, a simulated session runs, and doctor share links come out as `https://vesprel.com/r/…`.

What you will see on stage, and how to avoid it:

- Chrome shows a yellow bar "You are using an unsupported command-line flag". Close it with ×,
  or use the hosts-file method (3b), which needs no flag.
- The Chrome window ignores any system proxy (needed on many company and university networks,
  otherwise Chrome sends `vesprel.com` to the proxy and fails).
- Web Bluetooth (connecting a real patch) works in Chrome and Edge on Windows, macOS, ChromeOS
  and Android. On Linux it is off unless you enable `chrome://flags/#enable-experimental-web-platform-features`.
  There is no patch hardware yet, so the demo uses the built-in simulator either way.

> **Name and domain status.** "Vesprel" (from *vesper*, evening, + *relief*) returned no
> companies, apps or trademark records in web searches on 1 December 2026. That is not a legal
> clearance. Before you spend money on the brand: (1) check `vesprel.com` at a registrar and buy it
> together with `vesprel.app` and `vesprel.health` if free; (2) search USPTO, EUIPO and WIPO Global
> Brand Database in Nice classes 9, 10 and 44; (3) have a trademark attorney file. Until you own
> `vesprel.com`, the address-bar demo above works only on your own laptop.

## Shareable demo link

<https://claude.ai/artifact/Kqyyhqg7gwBkN5muXbUehd> runs the website and the app fully in the
browser (offline mode, demo data, simulator). It is private until you share it from the page's
Share menu. Built with `npm run build:static -- --artifact` (or `npm run build:static` for any
static host such as GitHub Pages or Netlify). In that version downloads (calendar file, data
export) and share links are switched off, and the doctor report opens inside the page.

## Demo script (5 minutes)

1. **Website** `/`: problem stats, the "act the evening before" insight, the real backtest table.
2. **App → Today**: "Period likely tomorrow · Cycle day 28 · window Dec 1–4". The ring shows
   the cycle; the evening-before plan says pain could reach about 6/10; Full Relief is
   recommended because ReliefLearn measured it works best for Maya. Tap **Add to calendar**.
3. **Relief**: *Use the patch simulator* → *Start Full Relief* → rate pain 6. Watch the skin
   temperature climb to 39 °C. Open *Simulator controls* → 60× → *Heater short circuit*: the
   element hits 50 °C and the patch cuts heat **by itself**. Open the *Bluetooth log* to show
   the real bytes (`01 02 01 04 1E 00`). Stop and rate pain 3.
4. **Insights**: ReliefLearn updated; forecast accuracy on 1,665 real cycles.
5. **Care**: warning-sign check → *Open report* (one-page doctor report) → *Create share link*.
6. **Settings → Health profile**: tick *pacemaker* → back in Relief, TENS programmes are blocked.

Maya's data is generated relative to today, so the demo always shows the same situation.
Each demo sign-in gets a fresh copy; demo accounts are deleted 24 h after last use.

---

## What makes it different

- **Pain forecast, not just a period date.** Probability of a cramp day, and expected pain,
  for each of the next 21 days.
- **The evening-before plan.** Treatment usually starts once pain is already rising; heat
  plus ibuprofen took a median 1.5 h to bring noticeable relief in the Akin 2001 trial.
- **A closed loop.** Forecast → device → before/after rating → better recommendation.
- **Two independent safety checks** on every command (server gate + patch firmware).
- **Care built in.** Guideline-based warning signs and a doctor report, with sources.
- **Privacy first.** Encrypted at rest, no third-party scripts/fonts/analytics, offline mode,
  one-tap export and delete.

## Real-world data and evidence

### Dataset used directly: Marquette University menstrual-cycle data

`data/raw/FedCycleData071012.csv`: **1,665 cycles from 159 women** charted with the
Marquette Model of natural family planning (Fehring, Marquette University; original record:
<https://epublications.marquette.edu/data_nfp/7/>; this copy came from a public GitHub mirror,
SHA-256 `9fa76583…`). `npm run data` (`scripts/build-data.mjs`):

1. parses the raw CSV and re-keys women as W001…W159;
2. writes `data/processed/cycles.csv` with **only cycle columns** (demographic, religious,
   income and sexual-activity columns are dropped);
3. computes the population prior with a random-effects variance decomposition: mean cycle
   **29.27 days**, between-woman SD 2.80, within-woman SD 2.73, luteal phase 13.1 days;
4. computes descriptive stats used in the app: only **14.2 %** of cycles are exactly 28 days,
   95.6 % fall in FIGO's 24–38-day range, bleeding profile by day, cycle length by age;
5. **backtests the forecast** (below) and writes `shared/population-data.js`, which the app,
   server and website all import, so every number on screen has one source.

The dataset's mean (29.3 days) matches the 612,613-cycle study by Bull et al. (2019), which
the app uses as a published cross-check.

### Backtest: does the forecast work?

5-fold cross-validation **by woman**: each cycle is predicted only from that woman's earlier
cycles, with the population prior learnt from the *other* women.

| Method | Average miss | Within ±2 days |
|---|---|---|
| Assume 28 days | 2.82 days | 59.4 % |
| Average of your past cycles | 2.19 days | 68.4 % |
| **Vesprel** (history + population prior) | **2.13 days** | **69.5 %** |
| Vesprel + ovulation detected | 1.32 days | 87.6 % |

That is 24 % smaller error than a 28-day count. The "+ ovulation" row is a shorter-range
forecast (made after ovulation is confirmed) and uses the dataset's ovulation estimate
(fertility monitor + mucus) in place of the app's temperature rule. The 80 % window contains
the real start in about 88 % of cycles, so it is slightly conservative rather than over-confident.

### Published evidence encoded in the app (`shared/evidence.js`)

| Source | Used for |
|---|---|
| Armour et al., J Women's Health 2019 (21,573 women) | 71.1 % have period pain; 20.1 % miss school/university |
| Schoep et al., BMJ Open 2019 (32,748 women) | 8.9 productive days lost per year |
| Akin et al., Obstet Gynecol 2001 | 38.9 °C heat ≈ ibuprofen; heat target 39 °C |
| Cochrane CD002123 (2002) and **Han et al., Cochrane CD013331 (2024)** | TENS effect; ReliefLearn's starting expectation of about 1.4 points |
| Bull et al., npj Digital Medicine 2019 | Cross-check of cycle statistics |
| NICE NG73 (2017, updated 2024) | Symptoms that should raise suspicion of endometriosis |
| FIGO AUB System 1 (2018) | Normal limits: cycle 24–38 d, variation, period ≤ 8 d |
| CDC, Heavy menstrual bleeding | Heavy-bleeding warning signs |
| ACOG FAQ046 | Pain shape; signs of secondary dysmenorrhoea |
| Marshall, Lancet 1968 | Three-over-six temperature rule |

**Not available as open data:** no public dataset of *daily* dysmenorrhoea scores was
reachable (mcPHASES and KI-EndoLIST on PhysioNet need a data-use agreement). The pain-by-day
curve is therefore literature-based and personalised from each user's logs. The planned pilot
study should measure it; with PhysioNet credentials, mcPHASES would be the next dataset to add.

## How it works

### Forecast (`shared/forecast.js`)

- **Cycle length**: empirical-Bayes shrinkage of the user's last 12 cycles toward the dataset
  prior; the user's own spread is pooled with 4 pseudo-cycles so one odd cycle does not dominate.
  Gaps over 50 days count as missed logs.
- **Morning temperature**: the three-over-six rule detects the post-ovulation rise; then
  next period = ovulation day + personal luteal length (learnt from earlier
  temperature-confirmed cycles), combined with the history estimate by precision weighting.
- **Start-date distribution**: discretised normal, conditioned on the period not having
  started before today; 80 % window from its 10th–90th percentiles; "late" flag when overdue.
- **Pain**: the start distribution (current, next and following period) convolved with a
  pain-by-period-day curve, scaled by the user's typical peak (shrunk toward 5/10).
- **Cramp outlook**: P(at least one cramp day in the next 48 h), summed over start dates,
  because days share one start date and are not independent.

### ReliefLearn (`shared/relieflearn.js`)

Four programmes: **Full Relief** (39 °C + 100 Hz TENS, 30 min), **Warmth** (39 °C, 45 min),
**TENS Focus** (TENS level 5, 30 min) and **Deep Heat** (40.5 °C + burst TENS, 20 min).
Relief = pain before − pain after. Each programme has a normal posterior (prior 1.4 ± 1.2
points). The app recommends the highest posterior mean among programmes the safety gate
allows, reports P(best) from a seeded Monte Carlo (same data, same answer) and suggests trying
under-tested programmes. It also tracks front vs back placement.

### Safety: two independent checks

1. **Server safety gate** (`shared/safety-gate.js`): TENS off with a pacemaker or implanted
   device, possible pregnancy or uncleared epilepsy; heat capped at 38 °C with reduced skin
   sensation; everything blocked in sleep mode or with irritated skin.
2. **Patch firmware rules** (`firmware/vesprel_patch/safety_core.c`, mirrored in
   `shared/rules.js`): skin ≥ 42 °C → heat off (latched); element ≥ 50 °C → heat off;
   implausible or missing sensor → everything off; ≤ 60 min (≤ 20 min at 40.5 °C); TENS only
   with skin contact; link lost, battery ≤ 5 % or charging → everything off. The simulator
   models the 45 °C thermal fuse.

The C core and the JavaScript mirror run **the same test vectors**
(`firmware/test/safety_vectors.txt`), so the simulator cannot drift from the firmware.

### Bluetooth protocol (`shared/protocol.js`, `firmware/vesprel_patch/protocol.h`)

- START: `01 heat mode level minutes(LE16)`. Full Relief = `01 02 01 04 1E 00`.
  STOP `02`, PAUSE `03`, RESUME `04`, SET_TENS `05 n`, NUDGE `06` (vibration reminder).
- Telemetry, 12 bytes once a second: skin °C×100, element °C×100, heat, TENS, mode,
  battery, flags, sequence, seconds left. The example in the design docs
  (`9A 0E 30 0F 02 04 01 5C 09 1E EA 06`) decodes exactly as documented; a test checks it.
- A test checks that `protocol.h` and `protocol.js` agree on every UUID, op code and flag.

### Simulator (`shared/simulator.js`)

Two-node thermal model (heater element ↔ skin ↔ body), a PI controller with feed-forward and
anti-windup, battery model, fault injection (heater short, hot-water bottle on top, unplugged
sensor, pads off skin, charger, low battery, link loss) and the pod button. Tested results:
39 °C reached in about 90 s, overshoot under 0.4 °C, about 2 h of Full Relief per charge.

### Server (`server/`)

Node standard library only. Static site + JSON API, bearer tokens stored as SHA-256 hashes,
AES-256-GCM encrypted database written atomically, per-IP rate limits, 64 KB body limit,
strict Content-Security-Policy (scripts from self only; nonce for the report page),
`nosniff`, no-referrer, path-traversal protection, 14-day revocable report links, waitlist.
Set `VESPREL_DATA_KEY` (64 hex chars) in production; otherwise a key file is created in
`data/store/.key`.

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/auth/demo`, `/api/auth/anonymous` | demo or new account → token |
| GET | `/api/summary`, `/api/cycle`, `/api/insights`, `/api/care` | screens (`?today=YYYY-MM-DD`) |
| POST | `/api/days`, `/api/periods`; PATCH `/api/periods`; DELETE `/api/periods/:start` | logging |
| POST | `/api/therapy/start`, `/api/therapy/:id/finish` | safety gate → command bytes; rating |
| POST/DELETE | `/api/report/share`, `/api/report/shares`; GET `/r/:token` | doctor report links |
| GET | `/api/calendar.ics` | forecast as a calendar file |
| GET/PATCH/DELETE | `/api/me`, `/api/me/profile`, `/api/me/export` | profile, export, delete |
| POST | `/api/waitlist` | website sign-up |

### App (`web/app/`)

Plain ES modules, no build step, no framework. Five screens: **Today** (cycle ring, plan,
recommendation, 7/21-day pain forecast, quick log, calendar export, reminders), **Relief**
(simulator or real patch, live temperature chart, programme picker, safety alerts, simulator
controls, Bluetooth log), **Cycle** (two-month calendar, temperature chart with coverline,
comparison with 1,665 real cycles, period table), **Insights** (ReliefLearn, pain trend,
forecast accuracy, sources), **Care** (screening, doctor report, share links), plus Settings
and onboarding. The app finds the server automatically; with no server (or `?mode=offline`)
it runs the same shared engine in the browser and stores data locally. Installable as a PWA,
works offline, light and dark themes, keyboard and screen-reader labels, fits 360 px phones.

## Project layout

```
server/            index.js (HTTP/HTTPS + API), store.js (encrypted store)
shared/            forecast, relieflearn, safety-gate, screening, rules, simulator,
                   protocol, service (app logic), report, ics, demo, evidence, dates,
                   population-data.js (generated)
web/               index.html, science.html, patch.html, privacy.html, 404.html,
                   manifest.webmanifest, sw.js, assets/ (css, fonts, icons, site/science js)
web/app/           index.html, app.css, main.js, api.js, patch.js, ui.js, charts.js, views/
firmware/          vesprel_patch/ (sketch, safety_core.c/h, protocol.h), test/ (C test, vectors, stubs)
mobile/            Capacitor shell (see mobile/README.md)
data/              raw/ (source CSV), processed/ (cycles.csv, summary.json)
scripts/           build-data.mjs, e2e.mjs
tools/             certificate and vesprel.com demo scripts
test/              node:test suites
```

## Honest limits

- The **patch hardware has not been built**. The firmware sketch is syntax-checked but has not
  been compiled for or run on an ESP32; its safety core is compiled and tested on the host.
  Bonded-only pairing is a marked TODO for the engineering build.
- **Not a medical device** and not a diagnosis. Screening follows published guidelines and
  says when to see a doctor.
- **Reminders** fire while the app is open (and as a patch vibration). Background push needs
  a push service (Web Push / APNs), the next software task.
- The JSON-file store suits a prototype; move to a managed database with per-field
  encryption, audit logs and backups before real users, and get a GDPR/HIPAA review.
- Native iOS/Android builds were not produced here (no Xcode / Android SDK in the build
  environment).

## Roadmap to market

See [`docs/ROADMAP.md`](docs/ROADMAP.md): the next 90 days, the 24-month plan with gates,
regulatory path, go-to-market, KPIs and the decisions that need you.

## Fonts and licences

Bricolage Grotesque, Instrument Sans and JetBrains Mono are self-hosted under the SIL Open Font
License 1.1. Check the licence terms of the Marquette dataset before commercial use of the
raw data.
