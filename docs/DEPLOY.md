# Going live: www.vesprel.com and the app server

Vesprel runs in two places:

| What | Where | Address | Cost |
|---|---|---|---|
| Website (landing, science, patch, privacy) and an in-browser demo of the app | GitHub Pages, built by `.github/workflows/pages.yml` on every push | `https://www.vesprel.com` (until then `https://htinhtin004.github.io/Vesprel/`) | free |
| App server: app, API, accounts, doctor reports, waitlist | Render, from `render.yaml` | `https://app.vesprel.com` (until then `https://<name>.onrender.com`) | Starter plan with 1 GB disk, about $7.25 a month |

Do the steps in this order. Steps 1 and 2 work today; the rest need the domain.

## 1. Website on GitHub Pages (already set up)

Every push to `main` that touches `web/`, `shared/` or the build script publishes the site.
Watch it under the repository's **Actions** tab. While the app server is not live, "Open the app"
opens the in-browser demo, which keeps data only in the visitor's browser.

## 2. App server on Render

1. Sign up at <https://render.com> with your GitHub account.
2. **New → Blueprint**, pick the `Vesprel` repository. Render reads `render.yaml` and creates the
   service `vesprel` with a 1 GB disk in Frankfurt.
3. Fill in the variables it asks for:
   - `PUBLIC_ORIGIN`: for now the address Render shows for the service, e.g.
     `https://vesprel.onrender.com`. Later `https://app.vesprel.com`.
   - `WEBSITE_ORIGINS`: `https://htinhtin004.github.io`, later also `https://www.vesprel.com`
     (comma-separated).
   - `RESEND_API_KEY` and `MAIL_FROM`: leave empty until step 5. Without them, sign-up and sign-in
     work, but password-reset emails are not sent.
4. Deploy. Open `https://<name>.onrender.com/api/health`; it should answer `{"ok":true,...}`.
5. **Back up `VESPREL_DATA_KEY`** (service → Environment). It encrypts the database. If it is
   lost, every account is unreadable. Store it in a password manager, never in the repository.
6. Point the website's buttons at the server: repository **Settings → Secrets and variables →
   Actions → Variables → New variable** `APP_ORIGIN` = `https://<name>.onrender.com`, then run the
   **Website** workflow again (Actions → Website → Run workflow).

## 3. Buy the domain

Buy `vesprel.com` at any registrar (Cloudflare Registrar, Namecheap, IONOS, INWX). Turn on
the registrar's free WHOIS privacy. Do not buy hosting or email add-ons; nothing here needs them.

## 4. DNS records

Add these at the registrar (or Cloudflare) DNS settings:

| Type | Name | Value | For |
|---|---|---|---|
| `CNAME` | `www` | `htinhtin004.github.io` | website |
| `A` | `@` | `185.199.108.153` | website (bare vesprel.com) |
| `A` | `@` | `185.199.109.153` | |
| `A` | `@` | `185.199.110.153` | |
| `A` | `@` | `185.199.111.153` | |
| `CNAME` | `app` | `<name>.onrender.com` | app server |

If you use Cloudflare DNS, set these records to **DNS only** (grey cloud) so GitHub and Render
can issue HTTPS certificates.

Then:

1. **GitHub:** repository **Settings → Pages → Custom domain** → `www.vesprel.com` → Save. When the
   check is green, tick **Enforce HTTPS**. Verify the domain under your GitHub account's
   **Settings → Pages → Add a domain**, so nobody else can claim it for their Pages site.
2. **Render:** service → **Settings → Custom Domains** → add `app.vesprel.com`. Render issues the
   certificate by itself.
3. Update the variables: on Render `PUBLIC_ORIGIN=https://app.vesprel.com` and
   `WEBSITE_ORIGINS=https://www.vesprel.com`; on GitHub `APP_ORIGIN=https://app.vesprel.com`.
   Run the Website workflow again.

DNS changes can take from a few minutes to a few hours.

## 5. Password-reset emails

1. Sign up at <https://resend.com> (free: 3,000 emails a month).
2. **Domains → Add domain** `vesprel.com`, add the DNS records Resend shows (SPF, DKIM), wait for
   "Verified".
3. **API Keys → Create** with "Sending access" only.
4. On Render set `RESEND_API_KEY` to that key and `MAIL_FROM` to `Vesprel <hello@vesprel.com>`.
5. Test it: the app's sign-in screen → **Forgot your password?**

## Before real users

The server is built for a prototype and a first pilot. Before you invite the public:

- **Legal:** a privacy policy and imprint (Impressum) that match how you run it, a data-processing
  agreement with Render and Resend, and a data-protection impact assessment. Period data is
  special-category health data under GDPR (Art. 9).
- **Backups:** the database is one encrypted file on the Render disk. Render snapshots disks
  daily; also download a copy regularly, kept with the key separately.
- **Scale:** the single-file store suits a few thousand users. Move to Postgres with per-field
  encryption before that.
- **Not a medical device:** keep the disclaimers; make no pain-relief claims before clearance.
