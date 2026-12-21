/**
 * Tests the Three.js 3D renderer integration, bloom rules, reduced-motion,
 * 2D fallback (via ?renderer=2d, WebGL creation failure, and adaptive low-FPS guard),
 * configurable camera object, strict module boundaries, and standalone bench.html.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { applySilence } from './test-silence.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

// 1. Static module boundary checks: Three.js must NEVER be imported by simulation/audio/hud modules.
for (const file of ['logic.js', 'ball-patterns.js', 'audio.js', 'hud.js']) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  assert.ok(!/from\s+['"]three/.test(src) && !src.includes('renderer-three'), `${file} must not import three or renderer-three`);
}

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

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/json',
};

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
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp3d-r3d-'));

const chrome = spawn(findBrowser(), [
  '--headless=new',
  '--mute-audio',
  '--disable-gpu',
  '--no-sandbox',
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  // 2. Default 3D renderer with prefers-reduced-motion: no-preference -> bloom ON
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await send('Page.navigate', { url: `${baseUrl}/` });
  await sleep(900);
  const defStats = await ev(`window.__pdpRenderer.getStats()`);
  assert.equal(defStats.backend, 'three', 'Default backend is Three.js 3D');
  assert.equal(defStats.bloomEnabled, true, 'Bloom is ON by default when motion is allowed');
  assert.ok(defStats.renderCount >= 1, '3D renderer rendered frames');

  // Verify prefers-reduced-motion: reduce dynamically disables bloom
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await sleep(150);
  assert.equal(await ev(`window.__pdpRenderer.isBloomEnabled()`), false, 'Reduced motion switches bloom OFF');

  // Restore no-preference and verify camera configuration API works
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await sleep(100);
  const camCfg = await ev(`window.__pdpRenderer.setCameraConfig({ offsetY: 0.45, pitch: -0.06 })`);
  assert.equal(camCfg.offsetY, 0.45);
  assert.equal(camCfg.pitch, -0.06);

  // 3. Adaptive downgrade check: Stage 1 (3s < 42 FPS) -> bloom OFF; Stage 2 (4s < 30 FPS) -> 2D fallback
  const stageCheck = await ev(`(() => {
    const r = window.__pdpRenderer;
    const beforeBloom = r.isBloomEnabled();
    // Feed 3 buckets of ~30ms/frame (33.3 FPS < 42 FPS), ~35 frames per bucket
    for (let s = 0; s < 3; s++) {
      for (let f = 0; f < 36; f++) r._perfFeedFrame(30);
    }
    const midBackend = r.getBackend();
    const midBloom = r.isBloomEnabled();
    // Feed 4 buckets of ~40ms/frame (25 FPS < 30 FPS), ~28 frames per bucket
    for (let s = 0; s < 4; s++) {
      for (let f = 0; f < 28; f++) r._perfFeedFrame(40);
    }
    return {
      beforeBloom,
      midBackend,
      midBloom,
      finalBackend: r.getBackend(),
      hasGameCanvas: Boolean(document.getElementById('game-canvas')),
      hasFallbackCanvas: Boolean(document.querySelector('.fallback-2d-canvas')),
      downgradeReason: r.getStats().downgradeReason,
    };
  })()`);
  assert.equal(stageCheck.beforeBloom, true);
  assert.equal(stageCheck.midBackend, 'three', 'Stage 1 stays in 3D when turning bloom off');
  assert.equal(stageCheck.midBloom, false, 'Stage 1 disables bloom after 3s of <42 FPS');
  assert.equal(stageCheck.finalBackend, '2d', 'Stage 2 falls back to 2D after 4s of <30 FPS');
  assert.equal(stageCheck.hasGameCanvas, true, '#game-canvas stays in DOM for input listeners');
  assert.equal(stageCheck.hasFallbackCanvas, true, '2D fallback canvas mounted on Stage 2');
  assert.ok(String(stageCheck.downgradeReason).includes('2D fallback'));

  // 4. ?bloom=0 forces Three.js with bloom OFF
  await send('Page.navigate', { url: `${baseUrl}/?bloom=0` });
  await sleep(800);
  const noBloomStats = await ev(`window.__pdpRenderer.getStats()`);
  assert.equal(noBloomStats.backend, 'three');
  assert.equal(noBloomStats.bloomEnabled, false, '?bloom=0 starts with bloom OFF');

  // 5. ?renderer=2d forces Canvas 2D
  await send('Page.navigate', { url: `${baseUrl}/?renderer=2d` });
  for (let i = 0; i < 30; i++) {
    await sleep(200);
    if (await ev(`Boolean(window.__pdpRenderer)`)) break;
  }
  assert.equal(await ev(`window.__pdpRenderer.getBackend()`), '2d', '?renderer=2d forces Canvas 2D');

  // 6. WebGL init failure automatically falls back to Canvas 2D cleanly
  const failScript = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      const origGetCtx = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
        return origGetCtx.call(this, type, ...args);
      };
    `,
  });
  await send('Page.navigate', { url: `${baseUrl}/` });
  await sleep(700);
  const fbStats = await ev(`window.__pdpRenderer.getStats()`);
  assert.equal(fbStats.backend, '2d', 'WebGL context failure automatically falls back to 2D');
  assert.ok(fbStats.initError, 'WebGL failure recorded cleanly in stats.initError');
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: failScript.identifier });

  // 7. Standalone bench.html loads cleanly and switches through all 3 modes
  await send('Page.navigate', { url: `${baseUrl}/bench.html` });
  await sleep(800);
  for (const mode of ['2d', '3d-nobloom', '3d-bloom']) {
    await ev(`window.__pdpBench.setMode(${JSON.stringify(mode)})`);
    await sleep(300);
  }
  const report = await ev(`window.__pdpBench.getReport()`);
  assert.ok(report.results['2d'].frames > 0, 'bench.html 2D measured frames');
  assert.ok(report.results['3d-nobloom'].frames > 0, 'bench.html 3D no-bloom measured frames');
  assert.ok(report.results['3d-bloom'].frames > 0, 'bench.html 3D bloom measured frames');

  // 8. dispose() cleans up without throwing
  await send('Page.navigate', { url: `${baseUrl}/?bloom=0` });
  for (let i = 0; i < 30; i++) {
    await sleep(100);
    if (await ev(`Boolean(window.__pdpRenderer)`).catch(() => false)) break;
  }
  await ev(`window.__pdpRenderer.dispose()`);

  assert.equal(errors.length, 0, `Unexpected browser errors: ${errors.join('; ')}`);
  console.log('Three.js 3D renderer tests passed (default 3D, bloom rules, reduced-motion, ?renderer=2d, WebGL failure fallback, 2-stage adaptive downgrade, camera config, dispose, bench.html, 0 errors).');
} finally {
  sock.close();
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await exited;
  server.close();
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 }); } catch {}
}
