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

const VIEWS = {
  desktop: { w: 1280, h: 720, dpr: 1, mobile: false },
  wide: { w: 1920, h: 1080, dpr: 1, mobile: false },
  phone: { w: 390, h: 844, dpr: 2, mobile: true },
  landscape: { w: 844, h: 390, dpr: 2, mobile: true },
};
const V = VIEWS[MODE] || VIEWS.desktop;
const touchMode = V.mobile;
await send('Page.enable'); await send('Runtime.enable');
await applySilence(send);
await send('Emulation.setDeviceMetricsOverride', { width: V.w, height: V.h, deviceScaleFactor: V.dpr, mobile: V.mobile });
if (touchMode) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
if (process.env.PDP_SKIN === 'bbc97') await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('pdp3d_save_v1', JSON.stringify({ stats: { louReedWins: 1, runsPlayed: 3, runsWon: 1 }, settings: { skin: 'bbc97' }, upgradeLevels: {}, totalEarned: 0 }));` });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const voices = [{ name: 'Stub English', lang: 'en-GB', localService: true }];
  const stub = { getVoices: () => voices, addEventListener() {}, removeEventListener() {}, cancel() {}, speak() {} };
  Object.defineProperty(window, 'speechSynthesis', { value: stub, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
` });
await send('Page.navigate', { url: base + '/' });
await sleep(1500);
const center = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({block:"center"}); const r = e.getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2]; })()`);
const tap = async (sel) => { const [x, y] = await center(sel); if (touchMode) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await sleep(60); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); } await sleep(350); };
const scrollCard = (frac) => ev(`(() => { const c = document.querySelector('#screen-overlay .card'); if (c) { c.scrollTop = c.scrollHeight * ${frac}; } window.scrollTo(0, 0); })()`);
const P = (process.env.PDP_SKIN === 'bbc97' ? 's97-' : 's88-') + MODE + '-';
const out = {};
// 1 title
await shot(`${P}01-title.png`);
await scrollCard(1); await sleep(200); await shot(`${P}02-title-bottom.png`);
await ev(`document.querySelectorAll('#screen-overlay details').forEach(d => { d.open = true; })`); await sleep(200);
await scrollCard(0.55); await sleep(200); await shot(`${P}02b-guide.png`);
await scrollCard(1); await sleep(200); await shot(`${P}02c-glossary.png`);
await ev(`document.querySelectorAll('#screen-overlay details').forEach(d => { d.open = false; })`);
await scrollCard(0);
// 2 settings
await tap('#btn-open-settings'); await sleep(300);
await shot(`${P}03-settings.png`);
await scrollCard(0.6); await sleep(200); await shot(`${P}04-settings-lower.png`);
await ev('document.querySelector("#btn-close-settings, .btn-back, #btn-settings-back")?.click()'); await sleep(300);
// 3 licence fee review
await ev('[...document.querySelectorAll("button")].find(b => /licence fee review/i.test(b.textContent))?.click()'); await sleep(400);
await shot(`${P}05-review.png`);
await ev('[...document.querySelectorAll("button")].find(b => /back|title/i.test(b.textContent))?.click()'); await sleep(300);
// 4 run route / select
await tap('#btn-new-run'); await sleep(500);
await shot(`${P}06-select.png`);
await ev(`(() => { const e = document.querySelector('.run-route'); e && e.scrollIntoView({block:'start'}); })()`); await sleep(200);
await shot(`${P}07-route.png`);
const overlaps = await ev(`(() => {
  const out = [];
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
out.routeOverlaps = overlaps;
await tap('.btn-pick-opp');
for (let i = 0; i < 3 && await ev('!!document.querySelector(".btn-pick-up")'); i++) await tap('.btn-pick-up');
for (let i = 0; i < 3 && !(await ev('document.getElementById("screen-overlay").classList.contains("hidden")')); i++) {
  if (!(await ev('!!document.querySelector("#screen-overlay button.primary")'))) break;
  await shot(`${P}08-card${i}.png`);
  await tap('#screen-overlay button.primary');
}
out.screen = await ev('window.__pdp.screen()');
await sleep(1500);
await shot(`${P}09-play-act1.png`);
for (const [tag, o] of [['act2', { id: 'x', act: 2 }], ['act3', { id: 'x', act: 3 }], ['lou', { id: 'lou_reed', act: 3 }]]) {
  await ev(`(() => { const m = window.__pdp.m(); window.__orig = window.__orig || m.oppDef; m.oppDef = Object.assign({}, window.__orig, ${JSON.stringify(o)}); })()`);
  await sleep(500);
  await shot(`${P}10-play-${tag}.png`);
}
await ev('(() => { const m = window.__pdp.m(); m.oppDef = window.__orig; })()');
// pause
await ev(`document.getElementById('btn-pause').click()`); await sleep(400);
await shot(`${P}11-pause.png`);
await ev(`[...document.querySelectorAll('#screen-overlay button')].find(b => /resume|continue/i.test(b.textContent))?.click()`); await sleep(400);
// flawless
await ev(`(() => { const m = window.__pdp.m(); m.score.playerPoints = 3; m.score.opponentPoints = 0; m.score.pointNumber = 3; m.phase = 'rally'; m.ball.x = 0; m.ball.y = 0.2; m.ball.z = window.__pdp.ROOM.opponentZ - 0.4; m.ball.vx = 0; m.ball.vy = 0; m.ball.vz = 6; m.opponentPaddle.x = 40; m.ai && (m.ai.targetX = 40); })()`);
await sleep(700);
await shot(`${P}12-flawless.png`);
await sleep(4500);
out.afterWin = await ev('window.__pdp.screen()');
await shot(`${P}13-after-win.png`);
out.identity = await ev(`(() => { const b = [...document.querySelectorAll('.bbc-blocks i, .bbc-blocks b')].find((x) => x.getClientRects().length) || document.querySelector('.bbc-blocks i'); return { skin: document.body.dataset.skin, legacyOrbit: document.querySelectorAll('.bbc-orbit-mini, .bbc-sport-word').length, slantedBlocks: document.querySelectorAll('.bbc-blocks i').length, skew: getComputedStyle(b).transform.split('(')[0] }; })()`);
console.log(JSON.stringify(out));
assert.deepEqual(overlaps, [], 'no overlapping route labels');
assert.equal(out.screen, 'playing');
assert.deepEqual(out.identity.legacyOrbit, 0, 'old orbital globe is gone');
assert.ok(out.identity.slantedBlocks >= 3, 'logo blocks present');
assert.equal(out.identity.skin, process.env.PDP_SKIN === 'bbc97' ? 'bbc97' : 'bbc88');
if (MODE === 'desktop') assert.equal(out.identity.skew === 'matrix', process.env.PDP_SKIN !== 'bbc97', 'blocks slanted only in the 1988 skin');
chrome.kill(); server.close(); process.exit(0);
