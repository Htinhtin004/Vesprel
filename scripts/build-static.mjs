#!/usr/bin/env node
// Builds dist/: the website + app as plain static files with relative links, running the
// shared engine in the browser (offline mode). Used for the shareable demo link and for
// any static host (GitHub Pages, Netlify, S3). The full product still uses server/.
import { cpSync, rmSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP_ORIGIN = (process.env.APP_ORIGIN ?? '').trim().replace(/\/+$/, '');
if (APP_ORIGIN && !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(APP_ORIGIN)) throw new Error('APP_ORIGIN must look like https://app.vesprel.com');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(join(root, 'web'), dist, { recursive: true, filter: (src) => !src.endsWith('sw.js') && !src.endsWith('404.html') });
cpSync(join(root, 'shared'), join(dist, 'shared'), { recursive: true });

const PAGE = { '/': 'index.html', '/app/': 'app/index.html', '/science': 'science.html', '/patch': 'patch.html', '/privacy': 'privacy.html' };
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const file of walk(dist).filter((f) => f.endsWith('.html'))) {
  const depth = relative(dist, file).split(sep).length - 1;
  const up = '../'.repeat(depth);
  let s = readFileSync(file, 'utf8');
  s = s.replace(/(href|src)="(\/[^"]*)"/g, (m, attr, url) => {
    const [path, hash = ''] = url.split('#');
    // the site root is linked as a directory ("./" or "../") so it works on any static host
    const target = path === '/' ? '' : PAGE[path] ?? path.slice(1);
    return `${attr}="${up + target || './'}${hash ? '#' + hash : ''}"`;
  });
  if (depth === 0) s = s.replace(/href="(app\/|science|patch|privacy)"/g, (m, p) => `href="${p === 'app/' ? 'app/index.html' : p + '.html'}"`);
  let meta = '<meta name="vesprel-static" content="1">';
  // APP_ORIGIN (e.g. https://app.vesprel.com): the website's "Open the app" links and the
  // waitlist go to the live app server instead of the in-browser demo.
  if (APP_ORIGIN && !relative(dist, file).startsWith('app' + sep)) {
    s = s.replace(/href="(?:\.\.\/|\.\/)*app\/(?:index\.html)?"/g, `href="${APP_ORIGIN}/app/"`);
    meta += `\n<meta name="vesprel-api" content="${APP_ORIGIN}">`;
  }
  s = s.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n${meta}`);
  writeFileSync(file, s);
}
// GitHub Pages: serve files as they are (no Jekyll) and show the site's own 404 page.
if (process.argv.includes('--pages')) {
  writeFileSync(join(dist, '.nojekyll'), '');
  cpSync(join(root, 'web', '404.html'), join(dist, '404.html'));
  const nf = join(dist, '404.html');
  // the 404 page is served at any depth, so it needs absolute links to the site root
  writeFileSync(nf, readFileSync(nf, 'utf8').replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta name="vesprel-static" content="1">`));
}
// --artifact: extra steps for the shareable claude.ai link (fonts embedded, the landing page
// written as page content because the host adds its own document skeleton).
if (process.argv.includes('--artifact')) {
  const fontsCss = join(dist, 'assets', 'fonts.css');
  writeFileSync(fontsCss, readFileSync(fontsCss, 'utf8').replace(/url\("fonts\/([^"]+)"\)/g, (m, f) =>
    `url("data:font/woff2;base64,${readFileSync(join(dist, 'assets', 'fonts', f)).toString('base64')}")`));
  rmSync(join(dist, 'assets', 'fonts'), { recursive: true, force: true });
  const idx = join(dist, 'index.html');
  let h = readFileSync(idx, 'utf8');
  h = h.replace(/<!doctype html>\s*<html[^>]*>\s*<head>\s*/i, '').replace(/<\/head>\s*<body>/i, '').replace(/<\/body>\s*<\/html>\s*$/i, '');
  h = h.replace(/<meta charset="utf-8">\s*/, '').replace(/<meta name="viewport"[^>]*>\s*/, '');
  h = h.replace(/(<title>[^<]*<\/title>)/, '$1\n<meta name="claude:viewport-fit-sides" content="cover">');
  const t = h.indexOf('<title>');
  if (t > 0) { const title = h.slice(t, h.indexOf('</title>') + 8); h = title + '\n' + h.replace(title, ''); }
  h = h.replace(/<title>[^<]*<\/title>/, '<title>Vesprel</title>');
  writeFileSync(idx, h);
}
console.log(`dist/ ready: ${walk(dist).length} files`);
