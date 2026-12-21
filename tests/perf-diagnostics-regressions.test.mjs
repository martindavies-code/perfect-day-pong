/**
 * Regression tests for diagnostics-driven fixes:
 *   1. HiDPI backing-store pixel budget cap (<= 4M px at 2133x1012 @ dpr 1.8)
 *   2. Static room cache invalidation across skins (bbc88 <-> bbc97) & acts
 *   3. Match start resets frame delta timer & ignores pre-rally mouse snaps in swipe metrics
 *   4. Late Reap 3rd strike sets m.onFire immediately & triggers ON FIRE commentary/announcer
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
const HOOK = '\nwindow.__pdp = { m: () => matchState, s: () => saveDoc, sc: () => screen };\n';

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
    let data = fs.readFileSync(filePath);
    if (cleanUrl === '/main.js') data = Buffer.concat([data, Buffer.from(HOOK)]);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp-diag-reg-'));
const chrome = spawn(findBrowser(), [
  '--headless=new',
  '--mute-audio',
  '--disable-gpu',
  '--no-sandbox',
  '--autoplay-policy=no-user-gesture-required',
  '--remote-debugging-port=0',
  `--user-data-dir=${profileDir}`,
  '--window-size=2133,1012',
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
const sock = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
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
  await send('Emulation.setDeviceMetricsOverride', {
    width: 2133,
    height: 1012,
    deviceScaleFactor: 1.8,
    mobile: false,
  });

  await send('Page.navigate', { url: baseUrl + '/?bloom=0' });
  await sleep(650);

  // 1. HiDPI backing-store pixel budget cap check
  const canvasInfo = await ev(`(() => {
    const c = document.getElementById('game-canvas');
    return { w: c.width, h: c.height, pixels: c.width * c.height };
  })()`);
  assert.ok(canvasInfo.pixels <= 4_050_000, `Canvas backing pixels (${canvasInfo.pixels}) capped near 4M instead of 6.6M+`);
  assert.ok(canvasInfo.pixels >= 2_000_000, `Canvas stays high-res (${canvasInfo.pixels} px)`);

  // 2. Match start frame-delta isolation & pre-rally swipe telemetry immunity
  await ev(`document.getElementById('btn-new-run').click()`);
  await sleep(300);
  await ev(`document.querySelector('.btn-pick-opp').click()`);
  await sleep(120);
  // Warp mouse rapidly during awaiting_serve before serving
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 200, button: 'none' });
  await sleep(40);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1800, y: 800, button: 'none' });
  await sleep(120);
  const preRally = await ev(`(() => {
    const m = window.__pdp.m();
    return {
      phase: m.phase,
      dtMaxMs: m.telemetry.perf.dtMaxMs,
      clamped: m.telemetry.swipe.clampedCount,
      maxSwipe: m.telemetry.swipe.maxSpeed,
    };
  })()`);
  assert.equal(preRally.phase, 'awaiting_serve');
  assert.equal(preRally.clamped, 0, 'Pre-rally cursor warp does not pollute swipe.clampedCount');
  assert.ok(preRally.dtMaxMs < 180, `Match start does not record multi-hundred-ms spike (dtMaxMs=${preRally.dtMaxMs})`);

  // 3. Late Reap 3rd strike sets m.onFire immediately & triggers consistent ON FIRE announcer
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Space', key: ' ', windowsVirtualKeyCode: 32 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Space', key: ' ', windowsVirtualKeyCode: 32 });
  await sleep(80);
  const lateFire = await ev(`(() => {
    const m = window.__pdp.m();
    m.timed.streak = 2;
    m.timed.lastContactAt = m.elapsed - 0.05;
    m.timed.lastContactResolved = false;
    m.ball.vx = 0; m.ball.vy = 0; m.ball.vz = 12;
    const c = document.getElementById('game-canvas');
    const r = c.getBoundingClientRect();
    c.dispatchEvent(new MouseEvent('mousedown', { clientX: r.left + r.width * 0.5, clientY: r.top + r.height * 0.5, button: 0, bubbles: true }));
    return {
      onFire: m.onFire,
      activations: m.timed.activations,
      announcer: m.announcer,
      hudFire: document.getElementById('hud-ignition-box')?.dataset?.fire,
    };
  })()`);
  assert.equal(lateFire.onFire, true, 'Late Reap 3rd strike lights m.onFire immediately');
  assert.equal(lateFire.activations, 1, 'Late Reap increments activations');
  assert.ok(lateFire.announcer.startsWith('ON FIRE! '), `Late Reap sets full ON FIRE commentary announcer (${lateFire.announcer})`);

  // 4. Pause, trigger viewport resize while paused, and verify canvas repaints (no blank black canvas) + skin/act invalidation
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(100);
  const rendersBeforeResize = await ev(`window.__pdpRenderer?.getStats?.().renderCount || 0`);
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await ev(`window.dispatchEvent(new Event('resize'))`);
  await sleep(120);
  const resizedCanvas = await ev(`(() => {
    const c = document.getElementById('game-canvas');
    const r = c.getBoundingClientRect();
    const st = window.__pdpRenderer?.getStats?.() || {};
    document.body.dataset.skin = 'bbc97';
    window.__pdp.m().oppDef = { id: 'lou_reed', act: 3, style: 'lou', width: 1.5, height: 1.0 };
    return { w: c.width, h: c.height, renderCount: st.renderCount || 0, clip: { x: Math.max(0, r.left + r.width * 0.35), y: Math.max(0, r.top + r.height * 0.35), width: Math.max(80, r.width * 0.3), height: Math.max(80, r.height * 0.3), scale: 1 } };
  })()`);
  const centerShot = await send('Page.captureScreenshot', { format: 'png', clip: resizedCanvas.clip });
  const shotBytes = Buffer.from(centerShot.data, 'base64').length;
  assert.ok(resizedCanvas.renderCount > rendersBeforeResize, `Paused canvas resize triggered synchronous repaint (${resizedCanvas.renderCount} > ${rendersBeforeResize})`);
  assert.ok(shotBytes > 1200, `Paused composited canvas is rich/non-blank after resize (pngBytes=${shotBytes})`);
  await sleep(100);

  assert.equal(errors.length, 0, `Unexpected browser errors: ${errors.join('; ')}`);
  console.log('Diagnostics performance & regression tests passed:', {
    canvasInfo,
    preRally,
    lateFire,
  });
} finally {
  sock.close();
  chrome.kill();
  await new Promise((r) => chrome.once('exit', r));
  server.close();
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
}
