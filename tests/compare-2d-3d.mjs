/**
 * Captures deterministic side-by-side Canvas 2D (?renderer=2d) vs Three.js 3D + Bloom
 * screenshots at 1280x720, 2133x1012 @ 1.8x, and 390x844 (plus bbc97 finale),
 * and runs headless software-WebGL bench.html comparison metrics.
 * Usage: node tests/compare-2d-3d.mjs [OUT_DIR]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { applySilence } from './test-silence.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.resolve(process.argv[2] || path.join(ROOT, '.compare-tmp'));
fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/json',
};

const HOOK = `\nwindow.__pdpCmp = {
  getMatch: () => matchState,
  getRenderer: () => renderer,
  pauseLoop: () => { screen = 'playing'; renderOverlay(); }
};\n`;

const server = http.createServer((req, res) => {
  const u = (req.url || '/').split('?')[0];
  const fp = path.resolve(ROOT, '.' + (u === '/' ? '/index.html' : u));
  if (!fp.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  try {
    let data = fs.readFileSync(fp);
    if (u === '/main.js') data = Buffer.concat([data, Buffer.from(HOOK)]);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp3d-cmp-'));
const findChrome = () => [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p)) || '/usr/bin/google-chrome';

const chrome = spawn(findChrome(), [
  '--headless=new',
  '--mute-audio',
  '--no-sandbox',
  '--disable-gpu',
  '--remote-debugging-port=0',
  `--user-data-dir=${dir}`,
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

const port = await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('DevTools timed out')), 10000);
  chrome.stderr.on('data', (d) => {
    const m = d.toString().match(/ws:\/\/127\.0\.0\.1:(\d+)\//);
    if (m) { clearTimeout(t); resolve(Number(m[1])); }
  });
});

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const sock = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => { sock.onopen = r; });
let nid = 1;
const pend = new Map();
sock.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    const p = pend.get(m.id);
    pend.delete(m.id);
    m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
  }
};
const send = (method, params = {}) => new Promise((res, rej) => { const i = nid++; pend.set(i, { res, rej }); sock.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await applySilence(send);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });

  async function captureRally(modeQuery, vp, skin = 'bbc88') {
    await send('Emulation.setDeviceMetricsOverride', {
      width: vp.w,
      height: vp.h,
      deviceScaleFactor: vp.dpr,
      mobile: vp.mobile,
    });
    await send('Emulation.setTouchEmulationEnabled', vp.mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });

    const seedScript = await send('Page.addScriptToEvaluateOnNewDocument', {
      source: skin === 'bbc97'
        ? `localStorage.setItem('pdp3d_save_v1', JSON.stringify({ stats: { louReedWins: 1, runsPlayed: 3, runsWon: 1 }, settings: { skin: 'bbc97', ballPattern: 'charter_gold' }, upgradeLevels: {}, totalEarned: 0 }));`
        : `localStorage.clear();`,
    });

    await send('Page.navigate', { url: `${base}/${modeQuery}` });
    for (let w = 0; w < 40; w++) {
      if (await ev(`Boolean(document.getElementById('btn-new-run'))`)) break;
      await sleep(100);
    }
    await sleep(150);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: seedScript.identifier });

    // Start run and pick first opponent (or configure Lou Reed / Bowie state)
    await ev(`document.getElementById('btn-new-run').click()`);
    for (let w = 0; w < 30; w++) {
      if (await ev(`Boolean(document.querySelector('.btn-pick-opp'))`)) break;
      await sleep(80);
    }
    await ev(`document.querySelector('.btn-pick-opp').click()`);
    for (let w = 0; w < 30; w++) {
      if (await ev(`Boolean(window.__pdpCmp?.getMatch?.())`)) break;
      await sleep(80);
    }
    await sleep(120);

    // Pause simulation clock and render an identical deterministic ON FIRE + REAP mid-rally frame
    await ev(`(() => {
      window.requestAnimationFrame = () => 0;
      const m = window.__pdpCmp.getMatch();
      const lg = window.__pdpCmp;
      m.phase = 'rally';
      m.elapsed = 12.4;
      m.onFire = true;
      m.reapFlashTimer = 0.25;
      m.reapFlashLevel = 3;
      m.score.playerPoints = 2;
      m.score.opponentPoints = 1;
      m.announcer = skin === 'bbc97' ? 'THIRTY, FIFTEEN.' : 'ON FIRE! BLISTERING SPIN.';
      m.ball.x = -0.82; m.ball.y = 0.28; m.ball.z = 2.9;
      m.ball.vx = -2.2; m.ball.vy = 0.9; m.ball.vz = -18.0;
      m.ball.omegaX = 12.0; m.ball.omegaY = 16.0; m.ball.omegaZ = 4.5;
      m.ballQuat = new Float64Array([0.82, 0.34, -0.41, 0.22]);
      m.ballTrail = [];
      for (let i = 14; i >= 1; i--) {
        const frac = i / 14;
        m.ballTrail.push({
          x: -0.82 + Math.sin(frac * 1.4) * 1.95,
          y: 0.28 - frac * 0.65 + Math.sin(frac * Math.PI) * 0.55,
          z: 2.9 + frac * 9.5,
        });
      }
      m.particles = [];
      for (let i = 0; i < 12; i++) {
        m.particles.push({
          x: m.ball.x + Math.cos(i * 1.1) * 0.32,
          y: m.ball.y + Math.sin(i * 1.7) * 0.26,
          z: m.ball.z + i * 0.18,
          size: 0.09,
          life: 0.4 + (i % 5) * 0.12,
          kind: 'ember',
          color: i % 2 === 0 ? '#ffd426' : '#ff6a00',
        });
      }
      m.flashes = [{ x: -0.6, y: 0.18, z: 4.5, radius: 0.58, alpha: 0.7, color: '#ffd426' }];
      m.playerPaddle.x = -0.55; m.playerPaddle.y = 0.16;
      m.opponentPaddle.x = 0.85; m.opponentPaddle.y = 0.22;
      if (${JSON.stringify(skin)} === 'bbc97') {
        m.oppDef = { id: 'lou_reed', name: 'Lou Reed', callName: 'Lou Reed', act: 3, style: 'lou', width: 1.5, height: 1.0 };
        m.opponentStyle = 'lou';
        m.isWarmPhase = true;
        m.ballPattern = 'charter_gold';
        m.opponentBoxes = [
          { x: -1.1, y: 0.2, width: 1.15, height: 0.9 },
          { x: 0.2, y: -0.1, width: 1.15, height: 0.9 },
          { x: 1.4, y: 0.3, width: 1.15, height: 0.9 },
        ];
      }
      window.__pdpRenderer.renderMatch(m);
    })()`.replace('skin === \'bbc97\'', `${JSON.stringify(skin)} === 'bbc97'`));
    await sleep(160);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    return shot.data;
  }

  async function stitchSideBySide(leftB64, rightB64, leftLabel, rightLabel, outPath) {
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    const dataUri = await ev(`(async () => {
      const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
      const [imgL, imgR] = await Promise.all([
        load('data:image/png;base64,' + ${JSON.stringify(leftB64)}),
        load('data:image/png;base64,' + ${JSON.stringify(rightB64)}),
      ]);
      // Scale pairs down cleanly if huge (e.g. 2133x1012@1.8x -> max 1400px per side)
      const scale = Math.min(1, 1400 / imgL.width);
      const pw = Math.round(imgL.width * scale);
      const ph = Math.round(imgL.height * scale);
      const hdr = 44;
      const gap = 16;
      const c = document.createElement('canvas');
      c.width = pw * 2 + gap;
      c.height = ph + hdr;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#0e1318';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#bfe0f5';
      ctx.font = 'bold 20px Arial, sans-serif';
      ctx.fillText(${JSON.stringify(leftLabel)}, 14, 29);
      ctx.fillStyle = '#ffd426';
      ctx.fillText(${JSON.stringify(rightLabel)}, pw + gap + 14, 29);
      ctx.drawImage(imgL, 0, hdr, pw, ph);
      ctx.drawImage(imgR, pw + gap, hdr, pw, ph);
      return c.toDataURL('image/png').split(',')[1];
    })()`);
    fs.writeFileSync(outPath, Buffer.from(dataUri, 'base64'));
  }

  const cases = [
    { name: 'compare-1280x720-bbc88.png', vp: { w: 1280, h: 720, dpr: 1, mobile: false }, skin: 'bbc88' },
    { name: 'compare-2133x1012-1.8x.png', vp: { w: 2133, h: 1012, dpr: 1.8, mobile: false }, skin: 'bbc88' },
    { name: 'compare-390x844-phone.png', vp: { w: 390, h: 844, dpr: 2, mobile: true }, skin: 'bbc88' },
    { name: 'compare-1280x720-bbc97-lou.png', vp: { w: 1280, h: 720, dpr: 1, mobile: false }, skin: 'bbc97' },
  ];

  for (const tc of cases) {
    const b2d = await captureRally('?renderer=2d', tc.vp, tc.skin);
    const b3d = await captureRally('?renderer=3d', tc.vp, tc.skin);
    const labelSuffix = `${tc.vp.w}x${tc.vp.h} @ ${tc.vp.dpr}x (${tc.skin})`;
    await stitchSideBySide(
      b2d,
      b3d,
      `CANVAS 2D (?renderer=2d) — ${labelSuffix}`,
      `THREE.JS 3D + BLOOM (default) — ${labelSuffix}`,
      path.join(OUT_DIR, tc.name)
    );
    console.log('Saved comparison:', path.join(OUT_DIR, tc.name));
  }

  // Run headless bench.html timing comparison (SwiftShader CPU WebGL note!)
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}/bench.html` });
  await sleep(600);
  await ev(`document.getElementById('btn-auto-bench').click()`);
  await sleep(13200);
  const benchReport = await ev(`window.__pdpBench.getReport()`);
  console.log('HEADLESS BENCH REPORT:', JSON.stringify(benchReport, null, 2));
} finally {
  sock.close();
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await exited;
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
