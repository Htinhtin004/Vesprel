# Running the live demo

## 5-minute tour

Start the server (`npm start`), open <http://localhost:8080>, then:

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

## Static build

`npm run build:static` produces a fully in-browser version (offline mode, demo data, simulator)
for any static host such as GitHub Pages or Netlify. In that version downloads (calendar file,
data export) and share links are switched off, and the doctor report opens inside the page.

## Show it at https://vesprel.com on a demo laptop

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
