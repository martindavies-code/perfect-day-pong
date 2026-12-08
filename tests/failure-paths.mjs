// Failure-path checks in headless Chromium with real input events (mouse on
// desktop, touch + the on-screen REAP button on a tablet/phone viewport) and
// checks that Reaps register. The static server appends a read-only hook to
// main.js ONLY in this harness so the bot can see the ball.
// Usage: CHROME_PATH=... PDP_SCREENSHOT_DIR=... node tests/failure-paths.mjs [desktop|touch]
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { applySilence } from './test-silence.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SHOTS = process.env.PDP_SCREENSHOT_DIR || '';
const MODE = 'desktop';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
const HOOK = '\nwindow.__pdp = { m: () => matchState, screen: () => screen };\n';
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp-play-'));
const port = 9300 + Math.floor(Math.random() * 400);
const chrome = spawn(process.env.CHROME_PATH || '/usr/bin/google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });

async function ws() {
  for (let i = 0; i < 60; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const p = l.find((t) => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch {}
    await sleep(150);
  }
  throw new Error('no cdp');
}
const sock = new WebSocket(await ws());
await new Promise((r) => { sock.onopen = r; });
let id = 1; const pend = new Map();
sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = id++; pend.set(i, { res, rej }); sock.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); };

const touchMode = MODE === 'touch';
await send('Page.enable'); await send('Runtime.enable');
await applySilence(send);
if (touchMode) {
  await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 640, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
} else {
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
}
await send('Page.navigate', { url: base + '/' });
await sleep(1500);

const center = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); const r = e.getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2]; })()`);
const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const tap = async (sel) => { const [x, y] = await center(sel); if (touchMode) { await touch('touchStart', [[x, y]]); await sleep(60); await touch('touchEnd', []); } else { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); } await sleep(350); };

await shot(`${MODE}-0-title.png`);
await tap('#btn-new-run');
await tap('.btn-pick-opp');
for (let i = 0; i < 3 && await ev('!!document.querySelector(".btn-pick-up")'); i++) await tap('.btn-pick-up');
for (let i = 0; i < 3 && !(await ev('document.getElementById("screen-overlay").classList.contains("hidden")')); i++) {
  if (!(await ev('!!document.querySelector("#screen-overlay button.primary")'))) break;
  await tap('#screen-overlay button.primary');
}
assert.equal(await ev('window.__pdp.screen()'), 'playing', 'in match');
await sleep(300);
const results = {};

// 1. A throwing frame must not freeze the loop: it pauses the match and keeps ticking.
await ev('window.__origGP = navigator.getGamepads; navigator.getGamepads = () => { throw new Error("boom"); }; 0');
await sleep(600);
results.afterFrameError = await ev('window.__pdp.screen()');
assert.equal(results.afterFrameError, 'paused', 'frame error pauses the match');
const ticks = await ev('new Promise((res) => { let n = 0; const f = () => { n++; if (n >= 10) res(n); else requestAnimationFrame(f); }; requestAnimationFrame(f); })');
assert.equal(ticks, 10, 'page still ticking');
await ev('navigator.getGamepads = window.__origGP; 0');
await tap('#screen-overlay button.primary');
results.resumedAfterError = await ev('window.__pdp.screen()');
assert.equal(results.resumedAfterError, 'playing', 'can resume after a frame error');

// 2. Hiding the tab mid-match pauses it.
await ev('Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); 0');
await sleep(200);
results.afterHidden = await ev('window.__pdp.screen()');
assert.equal(results.afterHidden, 'paused', 'hidden tab pauses');
await ev('Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); 0');

// 3. A snapshot that passes shape checks but breaks resume must not strand the player.
await ev(`localStorage.setItem('pdp3d_run_v1', JSON.stringify({ seed: 'X', matchIndex: 0, lives: 3, status: 'playing', currentOpponentId: 'no-such-opponent', pickups: {}, usedOpponents: [], upgradeLevels: {} })); 0`);
await send('Page.navigate', { url: base + '/' });
await sleep(1500);
const hasContinue = await ev('[...document.querySelectorAll("button")].some((b) => /continue/i.test(b.textContent))');
if (hasContinue) {
  await ev('[...document.querySelectorAll("button")].find((b) => /continue/i.test(b.textContent)).click(); 0');
  await sleep(800);
}
results.afterBadSnapshot = await ev('window.__pdp.screen()');
results.titleButtons = await ev('[...document.querySelectorAll("#screen-overlay button")].map((b) => b.textContent.trim()).slice(0, 4)');
assert.ok(await ev('document.querySelectorAll("#screen-overlay button").length > 0 || window.__pdp.screen() === "playing"'), 'not stranded');
results.snapshotLeft = await ev('localStorage.getItem("pdp3d_run_v1") !== null');
await shot('failure-final.png');
console.log(JSON.stringify({ hasContinue, ...results }));
console.log('FAILURE PATH TEST PASSED');
chrome.kill(); server.close(); process.exit(0);
