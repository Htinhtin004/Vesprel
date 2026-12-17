# Vesprel

**Relief that arrives before the cramp does.**

Vesprel forecasts period pain days ahead and tells you the evening before. On the day, the
Vesprel Patch, a thin heat + TENS wearable, holds a measured 39 °C and adds gentle TENS. Then
it learns which drug-free programme works for *your* body.

> **Status:** working software prototype. The app, server with user accounts, simulator and
> firmware safety core run and are tested (154 automated checks). The patch hardware is a complete concept design
> that has not been built yet. Vesprel is not a certified medical device and does not diagnose.

**Website:** <https://htinhtin004.github.io/Vesprel/> (soon www.vesprel.com) · includes a demo of the app that runs in your browser.

![Vesprel app: the Today screen the evening before a forecast cramp day](docs/screenshots/app-today.png)

## The problem

Period pain is common, and it costs real days.

- **71.1 %** of young women have period pain (Armour et al., 2019; 38 studies, 21,573 women)
- **20.1 %** miss school or university because of it (same meta-analysis)
- **8.9 days** of productivity lost per woman each year (Schoep et al., 2019; 32,748 women)

## The insight

**Period pain is predictable, yet treatment still waits for it.** Pain arrives with bleeding,
peaks on day one and fades over two or three days. But heat pads and pills come out once the
cramp is already rising, and relief takes time: in a clinical trial, noticeable relief came
after a median 1.5 hours with heat and ibuprofen (Akin et al., 2001).

Vesprel moves treatment earlier, to the evening before:

1. **Forecast:** next period and expected pain for each of the next 21 days.
2. **Prepare:** the evening before a likely cramp day: charge the patch, plan the day.
3. **Treat:** one tap starts heat, TENS or both. Every command is checked twice, by the server
   and by the patch itself.
4. **Learn:** before/after pain ratings teach *ReliefLearn* which of four programmes helps you most.
5. **Care:** flags guideline warning signs (such as NICE's for endometriosis) and builds a
   one-page doctor report.

**For whom:** students and young professionals with regular period pain, starting with the
1 in 5 who miss university or work because of it.

## Does the forecast work?

Tested on **1,665 real cycles from 159 women** (Marquette University dataset). Each cycle was
predicted only from that woman's *earlier* cycles, with the population prior learnt from
*other* women (5-fold cross-validation by woman).

| Method | Average miss | Within ±2 days |
|---|---|---|
| Assume 28 days | 2.82 days | 59.4 % |
| Average of your past cycles | 2.19 days | 68.4 % |
| **Vesprel** (history + population prior) | **2.13 days** | **69.5 %** |
| Vesprel + ovulation detected | 1.32 days | 87.6 % |

That is 24 % smaller error than counting 28 days. Details in [Real-world data and evidence](#real-world-data-and-evidence).

## What is built

| Part | Where | Status |
|---|---|---|
| Website (landing, science, patch design, privacy) | `web/` | working |
| Web app, installable on Android/desktop (PWA) | `web/app/` | working, end-to-end tested |
| Server: HTTPS API, encrypted store, doctor share links | `server/` | working, tested |
| Accounts: email + password, sessions, password reset | `server/auth.js` | working, tested |
| Deployment: website on GitHub Pages, app server on Render | `.github/`, `render.yaml` | website live; server ready to deploy ([guide](docs/DEPLOY.md)) |
| Engine: forecast, ReliefLearn, safety gate, screening, report | `shared/` | working, tested |
| Patch simulator (thermal model + firmware rules) | `shared/simulator.js` | working, tested |
| Firmware for ESP32-C3 | `firmware/` | safety core tested in C; sketch syntax-checked, not yet run on hardware |
| Real-data pipeline + backtest | `scripts/build-data.mjs`, `data/` | working |
| iPhone/Android native shell (Bluetooth on iPhone) | `mobile/` | configured; native build not yet produced |
| Patch hardware | [design page](web/patch.html) | concept design: form, spec, bill of materials, R&D plan |

**154 automated checks:** 106 unit, integration and API tests, 33 firmware safety vectors shared
between the C firmware and the JavaScript simulator, and 15 end-to-end browser steps.

<table>
<tr>
<td><img src="docs/screenshots/app-relief-cutoff.png" alt="Relief screen: the simulated patch cuts heat by itself after a heater fault"></td>
<td><img src="docs/screenshots/app-insights.png" alt="Insights screen: ReliefLearn results and forecast accuracy"></td>
<td><img src="docs/screenshots/app-care.png" alt="Care screen: warning-sign check and doctor report"></td>
</tr>
<tr>
<td align="center">Relief: the patch cuts heat on its own after a fault</td>
<td align="center">Insights: what works for you</td>
<td align="center">Care: warning signs and doctor report</td>
</tr>
</table>

## How it compares

| What it does | Heat wraps | TENS period pads | Cycle apps | Vesprel |
|---|---|---|---|---|
| Forecasts pain days ahead | No | No | Period dates only | Pain per day |
| Heat held to a measured skin temperature | Fixed chemical heat | Some models | No | Yes, 3 levels |
| High-frequency TENS | No | Yes | No | Yes, under the heat |
| Learns which programme works for you | No | No | No | Yes |
| Warning-sign check and doctor report | No | No | Some | Yes |

## Next 6 months

The software side is done; the next step is turning the patch from a design into hardware and
testing the idea with real people. Full plan in [`docs/ROADMAP.md`](docs/ROADMAP.md).

- **Prove the heat (gate G1):** build three heater layouts and map them with a thermal camera
  on a skin model. G1 passes only if the arc holds 39 °C within ±0.5 °C across the band.
- **First real board:** compile and run the firmware on hardware (today it is syntax-checked
  only) and add bonded-only Bluetooth pairing.
- **Talk to users:** 50 interviews with students and young professionals who have period pain,
  and recruit 30 wear-testers for comfort testing.
- **App:** background reminders so the evening-before nudge arrives with the app closed.

## Try it

Needs **Node.js 20 or newer**. No `npm install`: the server and app use only the Node
standard library and plain browser JavaScript.

```bash
npm start
```

Open <http://localhost:8080> (website) and <http://localhost:8080/app/> (app). Tap
**Explore with demo data** to meet the demo user, Maya, **Create an account**, or
**Try without an account**. Locally, password-reset emails are printed to the server log.
A 5-minute guided tour is in [`docs/DEMO.md`](docs/DEMO.md).

Run the checks:

```bash
npm test                 # 106 unit, integration and API tests (Node's built-in test runner)
npm run test:firmware    # compiles the C safety core with gcc and runs 33 shared test vectors
npm run check:firmware   # strict syntax check of the ESP32 sketch against stub headers
npm run test:e2e         # 15 end-to-end steps in Chromium (needs Playwright installed)
```

## Honest limits

- The **patch hardware has not been built**. The firmware sketch is syntax-checked but has not
  been compiled for or run on an ESP32; its safety core is compiled and tested on the host.
  Bonded-only pairing is a marked TODO for the engineering build.
- **Not a medical device** and not a diagnosis. Screening follows published guidelines and
  says when to see a doctor. No pain-relief claims are made before regulatory clearance.
- **No public dataset of daily period-pain scores** was available, so the pain-by-day curve is
  literature-based and personalised from each user's own logs. The planned pilot study should
  measure it.
- **Reminders** fire while the app is open (and as a patch vibration). Background push is the
  next software task.
- The JSON-file store suits a prototype and a first pilot; it moves to a managed database with
  per-field encryption, audit logs and backups before public launch, with a GDPR review.
- Accounts use email + password. Email verification, passkeys and two-factor sign-in are not
  built yet.

---

# Technical details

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
5. **backtests the forecast** and writes `shared/population-data.js`, which the app,
   server and website all import, so every number on screen has one source.

The dataset's mean (29.3 days) matches the 612,613-cycle study by Bull et al. (2019), which
the app uses as a published cross-check.

### Backtest notes

The "+ ovulation" row in the [backtest table](#does-the-forecast-work) is a shorter-range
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
reachable (mcPHASES and KI-EndoLIST on PhysioNet need a data-use agreement). With PhysioNet
credentials, mcPHASES would be the next dataset to add.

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
Set `VESPREL_DATA_KEY` (64 hex chars, or any random secret of 32+ characters) in production;
otherwise a key file is created in `data/store/.key`. Deployment: [`docs/DEPLOY.md`](docs/DEPLOY.md).

### Accounts (`server/auth.js`)

- **Passwords** hashed with scrypt (N = 2^15, r = 8, p = 1, per-user salt), parameters stored with
  each hash and upgraded on sign-in if they are ever raised. Unicode-normalised, 10–128
  characters, common passwords and ones containing the email or name refused.
- **No account discovery:** sign-in answers the same, in about the same time, for an unknown
  email and a wrong password; "forgot password" always answers the same.
- **Brute force:** per-IP rate limits on every account route, plus a per-email lock after
  5 failures in 15 minutes (15 min, doubling up to 24 h), also for emails without an account.
- **Sessions:** 256-bit random bearer tokens, stored only as SHA-256 hashes; end after 30 days
  unused or 90 days in total. Sign out here, or on all devices.
- **Password change** needs the current password and signs out every other device. **Reset links**
  are single-use, valid 30 minutes, only the newest works, and using one signs out everywhere.
  Links use the configured `PUBLIC_ORIGIN`, never the request's Host header.
- **Device-only users** (who started without signing up) keep all their data when they add an
  email and password. Deleting an account needs the password.
- The password hash never leaves the server, not even in the user's own data export.
- Reset emails go through Resend's API when `RESEND_API_KEY` and `MAIL_FROM` are set
  (`server/mailer.js`); in development they are printed to the log.

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | create account / sign in with email + password → token |
| POST | `/api/auth/forgot`, `/api/auth/reset` | email a reset link / set a new password with it |
| POST | `/api/auth/password`; DELETE `/api/auth`, `/api/auth/all` | change password; sign out here / everywhere |
| POST | `/api/auth/demo`, `/api/auth/anonymous` | demo or device-only account → token |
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
server/            index.js (HTTP/HTTPS + API), store.js (encrypted store), auth.js (accounts), mailer.js
shared/            forecast, relieflearn, safety-gate, screening, rules, simulator,
                   protocol, service (app logic), report, ics, demo, evidence, dates,
                   population-data.js (generated)
web/               index.html, science.html, patch.html, privacy.html, 404.html,
                   manifest.webmanifest, sw.js, assets/ (css, fonts, icons, site/science js)
web/app/           index.html, app.css, main.js, api.js, patch.js, ui.js, charts.js, views/
firmware/          vesprel_patch/ (sketch, safety_core.c/h, protocol.h), test/ (C test, vectors, stubs)
mobile/            Capacitor shell (see mobile/README.md)
data/              raw/ (source CSV), processed/ (cycles.csv, summary.json)
scripts/           build-data.mjs, build-static.mjs, e2e.mjs
tools/             certificate and vesprel.com demo scripts
test/              node:test suites
docs/              ROADMAP.md, DEMO.md, DEPLOY.md, screenshots/
.github/workflows/ pages.yml (publishes the website to GitHub Pages)
render.yaml        Render blueprint for the app server
```

## Fonts and licences

Bricolage Grotesque, Instrument Sans and JetBrains Mono are self-hosted under the SIL Open Font
License 1.1. Check the licence terms of the Marquette dataset before commercial use of the
raw data. All other code and designs in this repository: all rights reserved.
