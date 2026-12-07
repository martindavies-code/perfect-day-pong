// Round 5 checks in headless Chromium: route map label overlaps, voice + commentary + Flawless Victory
// firing through the real game loop (speechSynthesis stubbed to record what would be spoken),
// title clock and screenshots. Usage: CHROME_PATH=... PDP_SCREENSHOT_DIR=dir node tests/round5.mjs [desktop|touch]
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
const HOOK = '\nwindow.__pdp = { m: () => matchState, screen: () => screen, ROOM, voice: () => scoreAnnouncer.voiceInfo(), setScreen: () => renderOverlay() };\n';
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp-r5-'));
const port = 9300 + Math.floor(Math.random() * 400);
const chrome = spawn(process.env.CHROME_PATH || '/usr/bin/google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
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

const touchMode = MODE === 'touch';
const W = touchMode ? 390 : 1280, H = touchMode ? 844 : 800;
await send('Page.enable'); await send('Runtime.enable');
await applySilence(send);
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: touchMode ? 2 : 1, mobile: touchMode });
if (touchMode) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
// Record what the game asks the browser to speak. Only an online voice is offered, to prove the fallback.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__spoken = []; window.__cancels = 0;
  const voices = [{ name: 'Stub Online English', lang: 'en-GB', localService: false }];
  const stub = { getVoices: () => voices, addEventListener() {}, removeEventListener() {}, cancel() { window.__cancels++; }, speak(u) { window.__spoken.push({ t: Math.round(performance.now()), text: u.text }); } };
  Object.defineProperty(window, 'speechSynthesis', { value: stub, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
` });
await send('Page.navigate', { url: base + '/' });
await sleep(1500);
const center = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({block:"center"}); const r = e.getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2]; })()`);
const tap = async (sel) => { const [x, y] = await center(sel); if (touchMode) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await sleep(60); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); } await sleep(350); };

const results = {};
await shotEl(`r5-${MODE}-title-top.png`, '.title-card');
// Title panel
assert.equal(await ev('document.querySelectorAll(".mode-card .mode-check svg").length'), 2);
results.visibleTicks = await ev('[...document.querySelectorAll(".mode-card")].map(c => getComputedStyle(c.querySelector(".mode-check svg")).visibility + ":" + c.classList.contains("sel")).join(",")');
assert.match(results.visibleTicks, /visible:true/); assert.match(results.visibleTicks, /hidden:false/);
// Settings: Hear the announcer
await tap('#btn-open-settings');
await tap('#btn-test-voice');
results.testVoice = await ev('JSON.stringify({spoken: window.__spoken.map(s => s.text), status: document.getElementById("voice-status").textContent})');
assert.ok((await ev('window.__spoken.length')) >= 1, 'Hear the announcer button speaks');
await shot(`r5-${MODE}-settings-voice.png`);
await ev('document.querySelector("#btn-close-settings, .btn-back, #btn-settings-back")?.click()');
await ev('location.reload()'); await sleep(1500);
await tap('#btn-new-run'); await sleep(500);
// Route map overlap check
const overlaps = await ev(`(() => {
  const svg = document.querySelector('svg.route-svg:not([style*="none"])') ; const out = [];
  for (const s of document.querySelectorAll('svg.route-svg')) {
    if (s.getBoundingClientRect().width === 0) continue;
    const items = [...s.querySelectorAll('.rm-name, .rm-pickup-lbl, .rm-act-label, .rm-act-sub')].map(t => ({ t: t.textContent, r: t.getBBox(), g: t.parentNode }));
    const shapes = [...s.querySelectorAll('.rm-shape')].map(c => ({ t: 'node', r: c.getBBox(), g: c.parentNode }));
    const all = items.concat(shapes);
    for (let i = 0; i < items.length; i++) for (let j = 0; j < all.length; j++) {
      const a = items[i].r, b = all[j].r; if (items[i] === all[j] || items[i].g === all[j].g) continue;
      if (a.x < b.x + b.width + 2 && a.x + a.width > b.x - 2 && a.y < b.y + b.height + 2 && a.y + a.height > b.y - 2) out.push(items[i].t + ' x ' + all[j].t);
    }
  }
  return out;
})()`);
results.routeOverlaps = overlaps;
if (overlaps.length) console.log('OVERLAPS', JSON.stringify(overlaps));
assert.deepEqual(overlaps, [], 'no overlapping route labels');
await shotEl(`r5-${MODE}-route.png`, '.run-route');
await tap('.btn-pick-opp');
// Pickup stage view after a win is covered by the route-map unit test; here we shoot the match.
for (let i = 0; i < 3 && await ev('!!document.querySelector(".btn-pick-up")'); i++) await tap('.btn-pick-up');
for (let i = 0; i < 3 && !(await ev('document.getElementById("screen-overlay").classList.contains("hidden")')); i++) {
  if (!(await ev('!!document.querySelector("#screen-overlay button.primary")'))) break;
  await tap('#screen-overlay button.primary');
}
assert.equal(await ev('window.__pdp.screen()'), 'playing');
await sleep(1500);
await shot(`r5-${MODE}-play-act1.png`);
await shotEl(`r5-${MODE}-ladder.png`, '.ladder-wrap').catch(() => {});
// Back wall themes
for (const [tag, o] of [['act2', { id: 'x', act: 2 }], ['act3', { id: 'x', act: 3 }], ['lou', { id: 'lou_reed', act: 3 }]]) {
  await ev(`(() => { const m = window.__pdp.m(); window.__orig = window.__orig || m.oppDef; m.oppDef = Object.assign({}, window.__orig, ${JSON.stringify(o)}); })()`);
  await sleep(500);
  await shot(`r5-${MODE}-wall-${tag}.png`);
  await shot(`r5-${MODE}-wallzoom-${tag}.png`, { x: W / 2 - 150, y: H * 0.36, width: 300, height: 230 }, 2);
}
await ev('(() => { const m = window.__pdp.m(); m.oppDef = window.__orig; })()');
// Commentary through the real loop: play a 3-0 lead and win the 4th point with the opponent missing.
await ev(`(() => { window.__spoken.length = 0; const m = window.__pdp.m(); m.score.playerPoints = 3; m.score.opponentPoints = 0; m.score.pointNumber = 3; m.phase = 'rally'; m.ball.x = 0; m.ball.y = 0.2; m.ball.z = window.__pdp.ROOM.opponentZ - 0.4; m.ball.vx = 0; m.ball.vy = 0; m.ball.vz = 6; m.opponentPaddle.x = 40; m.ai && (m.ai.targetX = 40); })()`);
await sleep(700);
results.flawless = await ev('JSON.stringify({spoken: window.__spoken.map(s => s.text), banner: document.getElementById("flawless-banner")?.className, announcer: window.__pdp.m().announcer, flag: window.__pdp.m().flawless, winner: window.__pdp.m().score.winner})');
await shot(`r5-${MODE}-flawless.png`);
console.log(JSON.stringify(results, null, 1));
const f = JSON.parse(results.flawless);
assert.equal(f.winner, 'player'); assert.ok(f.spoken.includes('Flawless victory!'), 'flawless spoken'); assert.match(f.banner || '', /show/);
// Normal play: ordinary point, speech must survive the serve (no cancel on serve)
chrome.kill(); server.close(); process.exit(0);
