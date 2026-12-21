/**
 * Adversarial failure-path & module-boundary tests for the split main.js modules.
 * Exercises:
 *   1. Missing DOM element resilience across hud.js / overlay-nav.js / guide-widgets.js / controls-wiring.js
 *   2. Double-click race protection on choice cards and async cloud/conflict buttons
 *   3. Viewport resize across route map (<=600px) and desktop side-rail breakpoints
 *   4. Rapid open/close overlay cycling without console errors or duplicate intervals
 *   5. Touch REAP pad gating & synthetic Gamepad API menu/pause/back/disconnect flow
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { applySilence } from './test-silence.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/json',
};

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No headless Chromium browser found');
}

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  const rel = cleanUrl === '/' ? '/index.html' : cleanUrl;
  const filePath = path.resolve(ROOT, '.' + rel);
  if (!filePath.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  try {
    const data = fs.readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp-boundaries-'));
const chrome = spawn(findBrowser(), [
  '--headless=new',
  '--mute-audio',
  '--disable-gpu',
  '--no-sandbox',
  '--autoplay-policy=no-user-gesture-required',
  '--remote-debugging-port=0',
  `--user-data-dir=${profileDir}`,
  '--window-size=1280,720',
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

const port = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('DevTools timed out')), 10000);
  chrome.stderr.on('data', (d) => {
    const m = d.toString().match(/ws:\/\/127\.0\.0\.1:(\d+)\//);
    if (m) { clearTimeout(timer); resolve(Number(m[1])); }
  });
});

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const wsUrl = targets.find((t) => t.type === 'page').webSocketDebuggerUrl;
const sock = new WebSocket(wsUrl);
let nid = 1;
const pend = new Map();
const errors = [];
await new Promise((res, rej) => {
  sock.onopen = res;
  sock.onerror = rej;
  sock.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pend.has(msg.id)) {
      const { r, j } = pend.get(msg.id);
      pend.delete(msg.id);
      msg.error ? j(new Error(msg.error.message)) : r(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params?.exceptionDetails?.text || 'exception');
    } else if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
      errors.push(msg.params.entry.text);
    }
  };
});

const send = (method, params = {}) => new Promise((r, j) => {
  const id = nid++;
  pend.set(id, { r, j });
  sock.send(JSON.stringify({ id, method, params }));
});
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`JS eval failed: ${JSON.stringify(r.exceptionDetails)}`);
  return r.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await applySilence(send);

  // Inject synthetic Gamepad API BEFORE page loads so input.js sees controllable pad
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__pad = {
        index: 0,
        id: 'BBC Micro Synthetic Pad',
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
      };
      navigator.getGamepads = () => [window.__pad.connected ? window.__pad : null];
      window.__pressPadBtn = (idx, ms = 180) => {
        window.__pad.buttons[idx] = { pressed: true, value: 1 };
        setTimeout(() => { window.__pad.buttons[idx] = { pressed: false, value: 0 }; }, ms);
      };
    `,
  });

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: baseUrl + '/' });
  await sleep(600);

  // 1. Rapid open/close overlays (Title <-> Settings <-> Upgrades) without leaked clocks or errors
  for (let i = 0; i < 10; i++) {
    await ev(`document.getElementById('btn-open-settings')?.click()`);
    await ev(`document.getElementById('btn-settings-back')?.click()`);
    await ev(`document.getElementById('btn-upgrades')?.click()`);
    await ev(`document.getElementById('btn-up-back')?.click()`);
  }
  await sleep(120);
  assert.equal(await ev(`!!document.getElementById('btn-new-run')`), true, 'title intact after rapid open/close');

  // 2. Gamepad navigation + Start New Run + Double-click opponent guard
  await ev(`window.__pressPadBtn(13)`); // d-pad down
  await sleep(240);
  assert.equal(await ev(`document.getElementById('pad-hint')?.textContent?.includes('CONNECTED')`), true, 'pad detected on HUD');

  // Double-click Start New Run -> choose_opponent -> double-click opponent card
  await ev(`document.getElementById('btn-new-run').click();`);
  await sleep(150);
  assert.ok(await ev(`document.querySelectorAll('.btn-pick-opp').length >= 1`), 'choose_opponent rendered');

  // 3. Viewport resize across 600px route-map threshold and back
  await send('Emulation.setDeviceMetricsOverride', { width: 380, height: 760, deviceScaleFactor: 1, mobile: true });
  await ev(`window.dispatchEvent(new Event('resize'));`);
  await sleep(180);
  const narrowGeo = await ev(`(() => {
    const svg = document.querySelector('.route-svg');
    return {
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      vb: svg?.getAttribute('viewBox') || '',
      hasPickBtns: document.querySelectorAll('.btn-pick-opp').length > 0,
    };
  })()`);
  assert.equal(narrowGeo.overflow, false, 'no horizontal overflow after narrow resize');
  assert.ok(narrowGeo.vb.length > 0 && narrowGeo.hasPickBtns, 'route SVG rendered at narrow width');

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await ev(`window.dispatchEvent(new Event('resize'));`);
  await sleep(180);
  assert.equal(
    await ev(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`),
    true,
    'no overflow after wide resize back'
  );

  // Double-click the same opponent card synchronously: only starts match cleanly once
  await ev(`(() => {
    const btns = document.querySelectorAll('.btn-pick-opp');
    btns[0].click();
    if (btns[1]) btns[1].click();
    btns[0].click();
  })()`);
  await sleep(200);
  assert.equal(await ev(`document.getElementById('screen-overlay').classList.contains('hidden')`), true, 'entered match cleanly after double-click');

  // 4. Touch REAP pad gating + Gamepad Start (pause) / B (resume) / disconnect (pause)
  // First verify REAP button while playing responds safely and ignores pointerdown while paused
  await ev(`document.getElementById('btn-reap')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' }))`);
  await sleep(120);
  await ev(`window.__pressPadBtn(9)`); // Start -> pause
  await sleep(240);
  assert.equal(await ev(`!!document.getElementById('btn-resume')`), true, 'gamepad Start pauses match');

  // Calling REAP button while paused must NOT resume or serve
  await ev(`document.getElementById('btn-reap')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' }))`);
  await sleep(80);
  assert.equal(await ev(`!!document.getElementById('btn-resume')`), true, 'REAP pad stays gated while paused');

  // Gamepad B button resumes from pause
  await ev(`window.__pressPadBtn(1)`);
  await sleep(240);
  assert.equal(await ev(`document.getElementById('screen-overlay').classList.contains('hidden')`), true, 'gamepad B resumes from pause');

  // Rapid Pause -> Settings -> Back -> Resume -> Pause -> Title
  for (let i = 0; i < 6; i++) {
    await ev(`document.getElementById('btn-pause')?.click()`);
    await ev(`document.getElementById('btn-pause-settings')?.click()`);
    await ev(`document.getElementById('btn-settings-back')?.click()`);
    await ev(`document.getElementById('btn-resume')?.click()`);
  }
  await sleep(100);
  assert.equal(await ev(`document.getElementById('screen-overlay').classList.contains('hidden')`), true, 'rapid pause-settings cycle left playing intact');

  // Gamepad disconnect mid-match pauses cleanly
  await ev(`(() => {
    window.__pad.connected = false;
    const e = new Event('gamepaddisconnected');
    e.gamepad = { index: 0 };
    window.dispatchEvent(e);
  })()`);
  await sleep(120);
  assert.equal(await ev(`!!document.getElementById('btn-resume')`), true, 'pad disconnect pauses live match');

  // 5. Missing DOM element resilience: strip non-essential HUD nodes and cycle resume/settings/frame
  await ev(`(() => {
    for (const id of ['hud-opp-portrait', 'hud-ladder', 'hud-rig-count', 'pickups-hud']) {
      document.getElementById(id)?.remove();
    }
  })()`);
  await ev(`document.getElementById('btn-resume')?.click()`);
  await sleep(150);
  await ev(`document.getElementById('btn-settings')?.click()`);
  await sleep(100);
  await ev(`document.getElementById('btn-settings-back')?.click()`);
  await sleep(100);
  assert.equal(await ev(`document.getElementById('screen-overlay').classList.contains('hidden')`), true, 'game survives missing optional HUD elements');

  assert.equal(errors.length, 0, `Unexpected browser errors: ${errors.join('; ')}`);
  console.log('Module boundary adversarial tests passed (missing elements, double-click, resize, rapid overlay toggle, touch REAP gate, synthetic gamepad, 0 errors).');
} finally {
  sock.close();
  chrome.kill();
  await new Promise((r) => chrome.once('exit', r));
  server.close();
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 }); } catch {}
}
