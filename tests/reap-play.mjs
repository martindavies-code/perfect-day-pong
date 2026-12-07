// Plays real rallies in headless Chromium with real input events (mouse on
// desktop, touch + the on-screen REAP button on a tablet/phone viewport) and
// checks that Reaps register. The static server appends a read-only hook to
// main.js ONLY in this harness so the bot can see the ball.
// Usage: CHROME_PATH=... PDP_SCREENSHOT_DIR=... node tests/reap-play.mjs [desktop|touch]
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
await shot(`${MODE}-1-await-serve.png`);

const rect = await ev('(() => { const r = document.getElementById("game-canvas").getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()');
const [cl, ct, cw, ch] = rect;
const reapVisible = await ev('(() => { const b = document.getElementById("btn-reap"); const r = b.getBoundingClientRect(); return getComputedStyle(b).display !== "none" && r.width > 0; })()');
console.log(MODE, 'REAP button visible:', reapVisible);
if (touchMode) assert.ok(reapVisible, 'REAP button is visible on touch'); else assert.ok(!reapVisible, 'REAP button hidden on desktop');

const st = () => ev(`(() => { const m = window.__pdp.m(); const b = m.ball; return { phase: m.phase, bz: b.z, bx: b.x, by: b.y, vz: b.vz, px: m.playerPaddle.x, py: m.playerPaddle.y, streak: m.timed.streak, hits: m.timed.timedHits, act: m.timed.activations, fire: m.onFire, rc: m.telemetry ? m.telemetry.timed.rallyClicks : -1, sp: window.__pdp.m().score.playerPoints, so: window.__pdp.m().score.opponentPoints, elapsed: m.elapsed }; })()`);
const cfg = await ev('(() => { const m = window.__pdp.m(); return null; })()');
// Calibrate: pointer position -> paddle position, so the bot can track the ball.
let ux = cl + cw / 2, uy = ct + ch / 2; // current pointer
let finger = false;
async function pointerTo(x, y) {
  ux = x; uy = y;
  if (touchMode) {
    if (!finger) { await touch('touchStart', [[x, y]]); finger = true; } else await touch('touchMove', [[x, y]]);
  } else await mouse('mouseMoved', x, y, { button: 'none' });
}
async function serve() {
  if (touchMode) { // quick tap on the court by the bat finger serves
    if (finger) { await touch('touchEnd', []); finger = false; }
    await touch('touchStart', [[ux, uy]]); await sleep(50); await touch('touchEnd', []);
  } else { await mouse('mousePressed', ux, uy); await mouse('mouseReleased', ux, uy); }
}
await pointerTo(cl + cw / 2, ct + ch / 2); await sleep(200);
const s0 = await st();
await pointerTo(cl + cw * 0.7, ct + ch * 0.3); await sleep(300);
const s1 = await st();
const gx = (s1.px - s0.px) / (cw * 0.2), gy = (s1.py - s0.py) / (ch * -0.2);
console.log('calibration paddle units/px', gx.toFixed(5), gy.toFixed(5), 'paddle', s0.px.toFixed(2), s1.px.toFixed(2));
assert.ok(Math.abs(gx) > 1e-5 && Math.abs(gy) > 1e-5, 'paddle responds to pointer');

let clicks = 0, shotsTaken = { cue: false, reap: false, fire: false };
let lastClickFor = -1;
const t0 = Date.now();
let served = false;
while (Date.now() - t0 < (touchMode ? 60000 : 120000)) {
  const s = await st();
  if (s.phase !== 'rally') {
    if (s.phase === 'awaiting_serve') { await serve(); served = true; await sleep(150); continue; }
    if (s.phase === 'match_over' || s.act >= 1 && s.fire === false && shotsTaken.fire) break;
    await sleep(100); continue;
  }
  // Track ball with the pointer (closed loop).
  const ex = s.bx - s.px, ey = s.by - s.py;
  const nx = Math.max(cl + 8, Math.min(cl + cw - 8, ux + ex / gx * 0.9));
  const ny = Math.max(ct + 8, Math.min(ct + ch - 8, uy + ey / gy * 0.9));
  await pointerTo(nx, ny);
  if (s.vz < 0) {
    const ttc = (s.bz - 0) / -s.vz; // player plane is z=0 in ROOM (checked below)
    if (ttc < 0.2 && ttc > 0.05 && lastClickFor !== s.hits + '|' + s.rc) {
      if (!shotsTaken.cue && ttc < 0.19) { shotsTaken.cue = true; await shot(`${MODE}-2-cue-ring-gold.png`); }
      lastClickFor = s.hits + '|' + s.rc;
      if (touchMode) { const [bx, by] = await center('#btn-reap'); await touch('touchStart', [[ux, uy], [bx, by]]); await sleep(30); await touch('touchEnd', [[ux, uy]]); }
      else { await mouse('mousePressed', ux, uy); await mouse('mouseReleased', ux, uy); }
      clicks++;
      await sleep(60);
      const a = await st();
      if (a.hits > s.hits && !shotsTaken.reap) { shotsTaken.reap = true; await shot(`${MODE}-3-reap-registered.png`); }
      if (a.fire && !shotsTaken.fire) { shotsTaken.fire = true; await shot(`${MODE}-4-on-fire.png`); }
    }
  }
  if (shotsTaken.fire) break;
}
const fin = await st();
const announcer = await ev('document.getElementById("announcer-hud").textContent');
const pips = await ev('[...document.querySelectorAll("#streak-hud i")].map(i => i.className)');
console.log(MODE, JSON.stringify({ clicks, timedHits: fin.hits, activations: fin.act, rallyClicksLogged: fin.rc, streak: fin.streak, fire: fin.fire, announcer, pips }));
await shot(`${MODE}-5-final.png`);
assert.ok(fin.rc >= clicks - 1 && fin.rc > 0, 'rally clicks are logged in telemetry');
assert.ok(fin.hits >= 1, 'at least one Reap registered through real input');
console.log(MODE, 'PLAY TEST PASSED');
chrome.kill(); server.close();
process.exit(0);
