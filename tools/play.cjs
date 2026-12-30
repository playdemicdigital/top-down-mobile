// Opens the game in headless Chromium for scripted tests and screenshots, without a web server.
//   const { open } = require('./play.cjs');
//   const { page, browser, shot } = await open({ width: 844, height: 390 });
// The project folder is served as http://cinder.test/ and the three.js CDN URL is answered from
// node_modules (npm i three@0.170.0). Headless Chromium draws WebGL in software (a few frames a
// second), so judge looks from screenshots and logic from game state, not speed.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' };

async function open({ width = 844, height = 390, touch = true, scale = 1, quiet = false } = {}) {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    const t = m.text();
    if (/GL Driver Message|GPU stall|Automatic fallback to software/.test(t)) return;
    if (m.type() === 'error' || m.type() === 'warning') errors.push(t);
    if (!quiet) console.log(`[page ${m.type()}]`, t);
  });
  page.on('pageerror', (e) => { errors.push(e.message); console.log('[page error]', e.message, (e.stack || '').split('\n').slice(0, 4).join(' | ')); });
  await page.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', (route) => {
    const rel = new URL(route.request().url()).pathname.replace('/npm/three@0.170.0/', '');
    const file = path.join(path.dirname(require.resolve('three')), '..', rel);
    route.fulfill({ body: fs.readFileSync(file), contentType: 'text/javascript' });
  });
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ status: 200, body: '', contentType: 'text/css' }));
  await page.route('http://cinder.test/**', (route) => {
    const file = path.join(root, decodeURIComponent(new URL(route.request().url()).pathname));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: 'not found' });
    route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  });
  await page.goto('http://cinder.test/index.html');
  await page.waitForFunction(() => window.cinder && window.cinder.mode === 'menu', null, { timeout: 120000 });
  const shot = async (file) => { await page.screenshot({ path: file }); console.log('saved', file); };
  return { browser, page, shot, errors };
}

module.exports = { open };
