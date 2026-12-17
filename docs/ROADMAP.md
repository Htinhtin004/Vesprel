# Vesprel: roadmap to market

Status in December 2026: the software works (website, app, server, simulator, firmware safety
core; 135 automated checks pass) and the patch is a complete concept design. Nothing has been
built in hardware, nothing is cleared, and no pain-relief claim may be made yet.

The plan runs over 24 months with three go/no-go gates (G1–G3). Items marked **[verify]** are to
be confirmed with a regulatory specialist.

## 1. Next 90 days (feasibility, gate G1 at month 3)

**Hardware**
- Build 3 heater layouts; thermal-camera map on a skin model. G1 passes only if the arc holds
  39 °C within ±0.5 °C across the band.
- Order the first 20 engineering (EVT) units; move the radio to the nRF52840.
- Compile the firmware for the real board (today it is syntax-checked only); add bonded-only
  pairing (marked TODO in the code) and move BLE commands into a queue.

**Software**
- Background reminders (Web Push / APNs) so the evening-before nudge arrives with the app closed.
- Move the store to a managed database with field encryption, audit logs and backups.
- Build and test the iPhone shell on a Mac; accessibility audit (WCAG 2.2 AA).

**Customers**
- 50 interviews with students and young professionals who have period pain: what they use now,
  what they would pay, whether "the evening before" changes behaviour.
- Waitlist live on `vesprel.com`; recruit 30 wear-testers for comfort testing (no therapy claims).

## 2. The 24-month plan

| Months | Phase | Exit test |
|---|---|---|
| 0–3 | Feasibility | G1: 39 °C ± 0.5 °C across the band on a skin model |
| 3–7 | Engineering build, 20 units | 2 h runtime, ±0.1 °C sensor, comfort ≥ 4/5 from 30 wear-testers |
| 7–12 | Design build, 100 units | IEC 60601-1, -1-2, -1-11, -2-10 pre-scans; ISO 10993; IEC 62366-1. G2: design freeze |
| 9–15 | Pilot study, about 40 people | Crossover: starting the evening before vs at pain onset; primary result pain at 2 h |
| 10–18 | Certification | G3: FDA 510(k) clearance and CE mark |
| 18–24 | Production and launch | ≥ 97 % first-pass yield; < 3 % returns in 90 days |

## 3. Regulatory path

**United States.** Over-the-counter TENS for period pain is a Class II device under 21 CFR
882.5890, product code NUH, cleared through a 510(k). Devices with a menstrual-pain indication are
already cleared, for example Livia (K183110) and a heated TENS device, FT-615 (K232675), which
makes them candidate predicates. **[verify]** with a regulatory consultant whether the heater changes the
predicate strategy. Request an FDA Pre-Submission (Q-Sub) meeting around month 9. Because the patch
connects over Bluetooth, plan the cybersecurity file required for "cyber devices" under section
524B of the FD&C Act (threat model, SBOM, update plan).

**European Union.** Under the MDR (Regulation (EU) 2017/745), active therapeutic devices that
deliver energy are classified under Annex VIII Rule 9, normally class IIa. A notified body must
certify the quality system and technical file; reviews often take a year or more, so book one
early. **[verify]** class and notified-body slot.

**The app.** The warning-sign screening and the therapy recommendation may make the app medical
device software (EU MDR Rule 11; FDA device software functions policy). Plan to include the app
in the same submissions. Before clearance, ship only general wellness features (tracking,
forecast, calendar) and keep screening and therapy advice behind the clearance. **[verify]**

**Quality system from the design build:** ISO 13485, ISO 14971 risk management, IEC 62304
software life cycle, IEC 62366-1 usability, IEC 60601 electrical safety and EMC, ISO 10993
biocompatibility.

**Privacy.** Period data is special-category health data under GDPR. In the US, the FTC Health
Breach Notification Rule covers health apps, and some states (for example Washington's My Health
My Data Act) add consent rules. The prototype already encrypts at rest, has no trackers, and offers
export and delete. Add a data-protection impact assessment and consent records before real users.

## 4. Clinical plan

- Ethics approval and registration on ClinicalTrials.gov before recruiting.
- Primary endpoint: pain (0–10) at 2 hours, evening-before start vs start at onset, crossover.
- Secondary: forecast accuracy measured prospectively, the real pain-by-day curve (replacing the
  literature-based curve the app uses today), skin safety, comfort, days of school or work missed.
- Use results for the 510(k)/CE file and for every marketing claim after clearance.

## 5. Go-to-market

1. **Campus launch (months 18–24):** web shop and app, student ambassadors at about 10
   universities, waitlist converted first.
2. **Clinicians (from month 18):** the doctor report gives gynaecologists and campus health
   services a reason to recommend Vesprel; pilot sites refer first.
3. **Employers and insurers (year 3):** a women's-health benefit backed by pilot data on days lost.
   Pharmacy retail only once returns are below 3 %.

Before clearance: market "drug-free warmth and TENS" and the app; make no pain-relief claims.

## 6. Unit economics (planning estimates)

| Item | Price | Materials | Gross margin |
|---|---|---|---|
| Patch kit | $159 | $47.50 at 10,000 units | about 70 % |
| Vesprel Gel Pads, 3 pairs | $15 | $3.30 | about 78 % |

Before shipping, returns and retail fees. Replace with supplier quotes during the engineering
build.

## 7. Numbers to track

| Stage | Metric | Target |
|---|---|---|
| Feasibility | Temperature spread across the band | ≤ ±0.5 °C |
| EVT | Runtime per charge | ≥ 2 h |
| Wear-testing | Comfort rating | ≥ 4/5 |
| App | Users who log 2+ periods | ≥ 60 % |
| App | Forecast average miss (live users) | ≤ 2.2 days (backtest: 2.13) |
| Pilot | Pain reduction vs at-onset start | pre-registered |
| Launch | Returns in 90 days | < 3 % |
| Launch | Pad refill rate in year 1 | ≥ 50 % |
