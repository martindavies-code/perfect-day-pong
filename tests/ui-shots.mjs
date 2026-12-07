// Screenshot harness (before/after UI rounds). Usage: PDP_SCREENSHOT_DIR=dir node tests/ui-shots.mjs [desktop|touch] [prefix]
// Derived from failure-paths.mjs: same server and CDP helpers.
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
const MODE = process.argv[2] || 'desktop';
const PREFIX = process.argv[3] || 'shot';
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
const findChrome = () => [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p)) || '/usr/bin/google-chrome';
const chrome = spawn(findChrome(), ['--headless=new', '--mute-audio', '--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });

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
  await send('Emulation.setDeviceMetricsOverride', { width: +(process.env.VW||844), height: +(process.env.VH||390), deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
} else {
  await send('Emulation.setDeviceMetricsOverride', { width: +(process.env.VW||1280), height: +(process.env.VH||720), deviceScaleFactor: 1, mobile: false });
}
await send('Page.navigate', { url: base + '/' });
await sleep(1500);

const center = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({block:"center"}); const r = e.getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2]; })()`);
const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const tap = async (sel) => { const [x, y] = await center(sel); if (touchMode) { await touch('touchStart', [[x, y]]); await sleep(60); await touch('touchEnd', []); } else { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); } await sleep(350); };


await shot(`${PREFIX}-${MODE}-title.png`);
await tap('#btn-new-run');
await sleep(500);
await shot(`${PREFIX}-${MODE}-select.png`);
await tap('.btn-pick-opp');
for (let i = 0; i < 3 && await ev('!!document.querySelector(".btn-pick-up")'); i++) await tap('.btn-pick-up');
for (let i = 0; i < 3 && !(await ev('document.getElementById("screen-overlay").classList.contains("hidden")')); i++) {
  if (!(await ev('!!document.querySelector("#screen-overlay button.primary")'))) break;
  await shot(`${PREFIX}-${MODE}-card${i}.png`);
  await tap('#screen-overlay button.primary');
}
assert.equal(await ev('window.__pdp.screen()'), 'playing', 'in match');
await sleep(1200);
await shot(`${PREFIX}-${MODE}-play.png`);
await ev('(() => { const m = window.__pdp.m(); m.score.playerPoints = 3; m.score.opponentPoints = 3; m.announcer = "Deuce."; })()');
await sleep(400);
await shot(`${PREFIX}-${MODE}-deuce.png`);
const geo = await ev(`JSON.stringify(['#hud-left','#hud-center','#hud-right','#announcer-hud','#game-canvas'].map(s=>{const e=document.querySelector(s);if(!e)return [s];const r=e.getBoundingClientRect();return [s,Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)]}))`);
console.log(geo);
chrome.kill(); server.close(); process.exit(0);
