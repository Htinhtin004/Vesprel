# Vesprel mobile app (iPhone + Android)

The phone app is the **same web app** (`web/app` + `shared/`) inside a thin native shell made
with [Capacitor](https://capacitorjs.com). The shell exists for one reason: Safari on iPhone
cannot talk to Bluetooth devices from a web page. In the shell, `web/app/patch.js` switches
to `NativeBleTransport`, which uses `@capacitor-community/bluetooth-le` (Core Bluetooth on iOS,
Android BLE on Android). Everything else (forecast, ReliefLearn, safety gate, Care, report)
is the identical code.

Android users do not need the shell: Chrome on Android can install the website as an app
(menu → *Install app*) and use Web Bluetooth directly.

## Build

Requirements: Node 20+. Android: Android Studio. iPhone: a Mac with Xcode 16+.

```bash
cd mobile
npm install
npm run build            # copies web/app, web/assets and shared/ into mobile/www
npx cap add android      # once
npx cap add ios          # once, on a Mac
npm run android          # opens Android Studio → Run
npm run ios              # opens Xcode → Run on a device (BLE does not work in the simulator)
```

By default the native app runs **offline**: the shared engine runs on the phone and data stays
on the device. To sync with your Vesprel server instead, build with
`VESPREL_SERVER=https://your-server npm run build` (the server must then send CORS headers for
`capacitor://localhost` / `https://localhost`; not needed in offline mode).

## Permissions to add after `cap add`

iOS, `ios/App/App/Info.plist`:

```xml
<key>NSBluetoothAlwaysUsageDescription</key>
<string>Vesprel uses Bluetooth to connect to your Vesprel Patch.</string>
```

Android: the Bluetooth plugin merges `BLUETOOTH_SCAN` / `BLUETOOTH_CONNECT` into the manifest.
The app requests devices with `androidNeverForLocation: true`, so no location permission is needed on Android 12+.

## What was verified

- `npm install` and `npx cap add android` succeed and detect the Bluetooth plugin (Capacitor 7).
- `cap add ios` needs CocoaPods/Xcode, so it was not run in the Linux build environment.
- No APK/IPA was built (no Android SDK or Xcode there), and the native BLE path has not been run
  against hardware, because the patch hardware does not exist yet. The web app itself is tested
  end to end (see the main README).
