// Copies the web app and the shared engine into mobile/www for Capacitor.
// The native app opens straight into the app (not the marketing site) and, with
// no Vesprel server reachable, runs the shared engine on the device (offline mode).
// To sync with a server instead, set VESPREL_SERVER=https://vesprel.com before building.
import { cpSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const www = join(here, 'www');
rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const d of ['app', 'assets']) cpSync(join(root, 'web', d), join(www, d), { recursive: true });
cpSync(join(root, 'shared'), join(www, 'shared'), { recursive: true });
cpSync(join(root, 'web', 'manifest.webmanifest'), join(www, 'manifest.webmanifest'));
const server = process.env.VESPREL_SERVER ?? '';
writeFileSync(join(www, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Vesprel</title><style>html,body{background:#1a1024;margin:0}</style><script>location.replace(${JSON.stringify(server ? server.replace(/\/$/, '') + '/app/' : 'app/index.html?mode=offline')});</script>`);
console.log(`mobile/www ready (${server ? 'server ' + server : 'offline, on-device engine'})`);
