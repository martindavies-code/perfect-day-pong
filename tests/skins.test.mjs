// (derived) Round 5 checks in headless Chromium: route map label overlaps, voice + commentary + Flawless Victory
// firing through the real game loop (speechSynthesis stubbed to record what would be spoken),
// title clock and screenshots. Usage: PDP_SCREENSHOT_DIR=dir node tests/r6-shots.mjs [desktop|wide|phone|landscape]
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { applySilence } from './test-silence.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SHOTS = process.env.PDP_SCREENSHOT_DIR || '';
const MODE = process.argv[2] || 'desktop';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
const HOOK = '\nwindow.__pdp = { m: () => matchState, screen: () => screen, ROOM, setScreen: () => renderOverlay() };\n';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = http.createServer((req, res) => {
  const u = (req.url || '/').split('?')[0];
  const fp = path.resolve(ROOT, '.' + (u === '/' ? '/index.html' : u));
  if (!fp.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  try {
    let data = fs.readFileSync(fp);
    if (u === '/main.js') data = Buffer.concat([data, Buffer.from(HOOK)]);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp-r6-'));
const port = 9300 + Math.floor(Math.random() * 400);
const findChrome = () => [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p)) || '/usr/bin/google-chrome';
const chrome = spawn(findChrome(), ['--headless=new', '--mute-audio', '--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
async function ws() {
  for (let i = 0; i < 60; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const p = l.find((t) => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch {} await sleep(150); }
  throw new Error('no cdp');
}
const sock = new WebSocket(await ws());
await new Promise((r) => { sock.onopen = r; });
let id = 1; const pend = new Map();
sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = id++; pend.set(i, { res, rej }); sock.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result.value; };
const shot = async (name, clip, scale = 1) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const s = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale } } : {}) }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); };
const shotEl = async (name, sel) => { const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({block:'center'}); const b = e.getBoundingClientRect(); return {x: b.left + scrollX, y: b.top + scrollY, width: b.width, height: b.height}; })()`); await shot(name, r); };


await send('Page.enable'); await send('Runtime.enable');
await applySilence(send);
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: base + '/' }); await sleep(1200);
const q = (e) => ev(e);
// Locked by default
assert.equal(await q('document.body.dataset.skin'), 'bbc88');
assert.equal(await q('document.getElementById("title-skin-bbc97").disabled'), true, '1997 look locked at first');
assert.match(await q('document.getElementById("title-skin-bbc97").textContent'), /Beat Lou Reed/);
assert.equal(await q('!!document.querySelector(".vidiprinter")'), true);
// Unlock via save, reload
await q(`localStorage.setItem('pdp3d_save_v1', JSON.stringify({ stats: { louReedWins: 1 }, settings: {}, upgradeLevels: {}, totalEarned: 0 }))`);
await send('Page.navigate', { url: base + '/' }); await sleep(1200);
assert.equal(await q('document.body.dataset.skin'), 'bbc88', 'unlocking does not switch the look by itself');
assert.equal(await q('document.getElementById("title-skin-bbc97").disabled'), false);
await q('document.getElementById("title-skin-bbc97").click()'); await sleep(400);
assert.equal(await q('document.body.dataset.skin'), 'bbc97');
assert.equal(JSON.parse(await q('localStorage.getItem("pdp3d_save_v1")')).settings.skin, 'bbc97', 'choice persisted');
await send('Page.navigate', { url: base + '/' }); await sleep(1200);
assert.equal(await q('document.body.dataset.skin'), 'bbc97', 'choice survives reload');
assert.equal(await q('getComputedStyle(document.querySelector(".bbc-blocks i")).transform'), 'none');
// Settings picker
await q('document.getElementById("btn-open-settings").click()'); await sleep(400);
assert.equal(await q('!!document.getElementById("set-skin-bbc88")'), true);
await q('document.getElementById("set-skin-bbc88").click()'); await sleep(400);
assert.equal(await q('document.body.dataset.skin'), 'bbc88');
// A tampered save cannot claim the locked skin
await q(`localStorage.setItem('pdp3d_save_v1', JSON.stringify({ stats: { louReedWins: 0 }, settings: { skin: 'bbc97' }, upgradeLevels: {}, totalEarned: 0 }))`);
await send('Page.navigate', { url: base + '/' }); await sleep(1200);
assert.equal(await q('document.body.dataset.skin'), 'bbc88', 'locked skin cannot be forced');
console.log('skins ok');
chrome.kill(); server.close(); process.exit(0);
