/**
 * Reproducible isolated Chromium UI & integration test for Perfect Day Pong.
 *
 * - Runs against a local HTTP server in an isolated temporary Chrome profile.
 * - Does not touch any real Google account, real Drive data, or real localStorage.
 * - Uses Page.addScriptToEvaluateOnNewDocument ONLY inside this test harness to
 *   stub Google Identity Services / Drive REST responses for testing the
 *   FIRST SYNC vs CONFLICT comparison UI screens without production debug hooks.
 * - Does NOT verify real-time match victory or physical controller hardware.
 *
 * Usage: node tests/ui-progression.test.mjs
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { applySilence } from './test-silence.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCREENSHOT_DIR = process.env.PDP_SCREENSHOT_DIR || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

function findBrowser() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    process.env.CHROME_PATH,
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No headless Chromium browser found (set CHROME_PATH)');
}

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    const rel = cleanUrl === '/' ? '/index.html' : cleanUrl;
    const filePath = path.resolve(ROOT, '.' + rel);
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      const data = fs.readFileSync(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function getWsUrl(port) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('CDP endpoint timed out');
}

function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const events = [];
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => {
        const id = nextId++;
        pending.set(id, { res, rej });
        ws.send(JSON.stringify({ id, method, params }));
      }),
      events,
      close: () => ws.close(),
    });
    ws.onerror = reject;
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method) {
        events.push(msg);
      }
    };
  });
}

async function evalJs(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(`JS eval failed: ${JSON.stringify(res.exceptionDetails)}`);
  return res.result?.value;
}

async function maybeShot(cdp, name) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SCREENSHOT_DIR, name), Buffer.from(shot.data, 'base64'));
}

const browserPath = findBrowser();
const { server, baseUrl } = await startStaticServer();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp-ui-test-'));
const debugPort = 9239;
const chrome = spawn(browserPath, [
  '--headless=new',
  '--mute-audio',
  '--disable-gpu',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userDataDir}`,
  'about:blank',
], { stdio: 'ignore' });

try {
  const wsUrl = await getWsUrl(debugPort);
  const cdp = await connectCdp(wsUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await applySilence((m, p) => cdp.send(m, p));

  // Inject test-only Google GIS / Drive stub inside this isolated browser context
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__pdpMockRemote = {
        schemaVersion: 1,
        revision: 4,
        deviceId: 'remote-test-device',
        updatedAt: '2026-11-20T12:00:00.000Z',
        totalEarned: 120,
        upgradeLevels: { startBatSize: 1, startBatSpeed: 0, startLives: 0, pickupChoices: 0, tempoCharges: 0, serveWindow: 0 },
        stats: { runsPlayed: 3, runsWon: 1, matchesWon: 12, pointsScored: 64, louReedWins: 1 },
        settings: { mouseSensitivity: 1, quickDeuce: false, spatialMode: 'hrtf', masterVolume: 0.8, musicVolume: 0.42, sfxVolume: 0.88 }
      };
      window.__pdpMockVersion = 'v-remote-4';
      window.google = {
        accounts: {
          oauth2: {
            initTokenClient(opts) {
              return { requestAccessToken: () => opts.callback({ access_token: 'test-token', expires_in: 3600 }) };
            },
            revoke(_tok, cb) { cb?.(); }
          }
        }
      };
      const origFetch = window.fetch.bind(window);
      window.fetch = async (url, opts = {}) => {
        const s = String(url);
        if (s.includes('googleapis.com/drive/v3/files')) {
          if (s.includes('alt=media')) {
            return new Response(JSON.stringify(window.__pdpMockRemote), { status: 200, headers: { 'Content-Type': 'application/json' } });
          }
          return new Response(JSON.stringify({
            files: window.__pdpMockRemote ? [{ id: 'mock-file-id', name: 'perfect-day-pong-3d-save.json', md5Checksum: window.__pdpMockVersion }] : []
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return origFetch(url, opts);
      };
    `,
  });

  const waitFor = async (expr, timeoutMs = 4000, stepMs = 120) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await evalJs(cdp, expr).catch(() => false)) return true;
      await new Promise((r) => setTimeout(r, stepMs));
    }
    return Boolean(await evalJs(cdp, expr).catch(() => false));
  };

  // 1. Desktop & Narrow title check + zero HTTP/JS errors
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `${baseUrl}/` });
  await waitFor('Boolean(document.querySelector("h1"))');
  assert.equal(await evalJs(cdp, 'document.querySelector("h1")?.textContent'), 'Perfect Day Pong 3D');
  const startFoldExpr = `(() => { const r = document.getElementById('btn-new-run').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`;
  assert.equal(await evalJs(cdp, startFoldExpr), true, 'Start New Run stays above the fold at 1280x720');

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 480, height: 700, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(await evalJs(cdp, 'document.documentElement.scrollWidth > document.documentElement.clientWidth'), false, 'No horizontal overflow at 480x700');
  assert.equal(await evalJs(cdp, startFoldExpr), true, 'Start New Run stays above the fold at 480x700');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 200));

  // 2. Unaffordable upgrade feedback + fresh-save locked Ball Patterns check
  await evalJs(cdp, 'document.getElementById("btn-open-settings").click()');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(await evalJs(cdp, 'Boolean(document.getElementById("ball-pattern-preview"))'), true, 'Settings renders live ball pattern preview canvas');
  assert.equal(await evalJs(cdp, 'document.querySelectorAll(".pattern-btn").length'), 7, 'Settings renders all 7 ball patterns');
  assert.equal(await evalJs(cdp, 'document.querySelector(".pattern-btn.active")?.dataset.pattern'), 'boing', 'Boing Ball is active by default');
  assert.equal(await evalJs(cdp, 'document.querySelector(".pattern-btn[data-pattern=\\"charter_gold\\"]")?.disabled'), true, 'Locked pattern disabled on fresh save');
  assert.equal(await evalJs(cdp, 'document.querySelector(".pattern-btn[data-pattern=\\"starman\\"]")?.disabled'), true, '5-win pattern disabled on fresh save');
  await evalJs(cdp, 'document.getElementById("btn-settings-back").click()');
  await new Promise((r) => setTimeout(r, 120));

  await evalJs(cdp, 'document.getElementById("btn-upgrades").click()');
  await new Promise((r) => setTimeout(r, 150));
  await evalJs(cdp, 'document.querySelector(".btn-buy-upgrade").click()');
  await new Promise((r) => setTimeout(r, 150));
  const shopMsg = await evalJs(cdp, 'document.querySelector(".note-line")?.textContent || ""');
  assert.ok(shopMsg.includes('Insufficient Fee Points'), `Expected unaffordable upgrade explanation, got: ${shopMsg}`);
  await evalJs(cdp, 'document.getElementById("btn-up-back").click()');
  await new Promise((r) => setTimeout(r, 150));

  // 3. Initial-connection comparison wording (FIRST SYNC)
  await evalJs(cdp, 'document.getElementById("btn-google-signin").click()');
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 150));
    if (await evalJs(cdp, 'Boolean(document.querySelector(".card h2"))')) break;
  }
  const firstHeading = await evalJs(cdp, 'document.querySelector(".card h2")?.textContent');
  const firstBadge = await evalJs(cdp, 'document.querySelector(".card .fac-cat")?.textContent');
  const firstBody = await evalJs(cdp, 'document.querySelector(".card p")?.textContent');
  assert.equal(firstHeading, 'Choose Your Active Save');
  assert.equal(firstBadge, 'FIRST SYNC');
  assert.ok(firstBody.includes('no previous sync history'), `Unexpected first-sync body: ${firstBody}`);
  await maybeShot(cdp, 'ui-first-sync.png');

  // Choose cloud save -> activates remote save & creates local backup
  await evalJs(cdp, 'document.getElementById("btn-use-cloud").click()');
  await new Promise((r) => setTimeout(r, 250));
  const statsStrip = await evalJs(cdp, 'document.querySelector(".stat-strip")?.textContent || ""');
  assert.ok(statsStrip.includes('RUNS: 3'), `Cloud save should now be active: ${statsStrip}`);

  // 4. Genuine diverged conflict wording (CONFLICT)
  await evalJs(cdp, `
    (() => {
      const s = JSON.parse(localStorage.getItem('pdp3d_save_v1'));
      s.revision += 1;
      localStorage.setItem('pdp3d_save_v1', JSON.stringify(s));
    })()
  `);
  await cdp.send('Page.reload');
  await waitFor('Boolean(document.getElementById("btn-google-signin"))');
  await evalJs(cdp, `window.__pdpMockVersion = 'v-remote-5';`);
  await evalJs(cdp, 'document.getElementById("btn-google-signin").click()');
  await waitFor('Boolean(document.querySelector(".card h2"))');
  const divHeading = await evalJs(cdp, 'document.querySelector(".card h2")?.textContent');
  const divBadge = await evalJs(cdp, 'document.querySelector(".card .fac-cat")?.textContent');
  const divBody = await evalJs(cdp, 'document.querySelector(".card p")?.textContent');
  assert.equal(divHeading, 'Cloud Save Conflict');
  assert.equal(divBadge, 'CONFLICT');
  assert.ok(divBody.includes('Both this device and Google Drive changed'), `Unexpected diverged body: ${divBody}`);
  await maybeShot(cdp, 'ui-diverged-conflict.png');
  await evalJs(cdp, 'document.getElementById("btn-decide-later").click()');
  await new Promise((r) => setTimeout(r, 150));

  assert.equal(await evalJs(cdp, 'document.querySelector(".note-line.persona")'), null, 'Title omits extra John Birt bio/disclaimer clutter');
  assert.equal(await evalJs(cdp, 'document.querySelector(".lead-role")'), null, 'Title sleeve omits redundant DG dates');
  assert.ok((await evalJs(cdp, 'document.querySelector(".lead-you")?.textContent || ""')).includes('You are John Birt'), 'Title leads with You are John Birt');
  const cardTagTxt = await evalJs(cdp, 'document.querySelector(".interstitial-box .card-tag")?.textContent || ""');
  assert.ok(cardTagTxt === 'JOHN BIRT' || cardTagTxt === 'ON JOHN BIRT', `Quote card displays verified quote tag, got: ${cardTagTxt}`);
  const standfirstTxt = await evalJs(cdp, 'document.querySelector(".title-standfirst")?.textContent || ""');
  assert.ok(/1997 BBC/i.test(standfirstTxt) && /Perfect Day/i.test(standfirstTxt) && /performers/i.test(standfirstTxt) && /rebrand/i.test(await evalJs(cdp, 'document.querySelector(".lead-quest")?.textContent || ""')), `Title explains the 1997 BBC Perfect Day rebrand premise: ${standfirstTxt}`);
  assert.ok(await evalJs(cdp, '(() => { const i = document.querySelector(".birt-portrait"); return !!i && i.complete && i.naturalWidth > 0; })()'), 'Birt pixel portrait is present and loaded');
  assert.ok((await evalJs(cdp, 'document.getElementById("srv-player")?.parentElement.textContent')).includes('BIRT'), 'HUD labels the player as Birt');
  // Title clock is live: hands carry rotation transforms matching local time.
  const clockProbe = await evalJs(cdp, `(() => {
    const g = (sel) => {
      const t = document.querySelector('.tx-clock ' + sel)?.getAttribute('transform') || '';
      const m = t.match(/rotate\\(([0-9.]+)/);
      return m ? parseFloat(m[1]) : null;
    };
    const now = new Date();
    return { hour: g('.tx-hour-hand'), minute: g('.tx-minute-hand'), second: g('.tx-second-hand'), nowMinutes: now.getHours() * 60 + now.getMinutes(), nowSeconds: now.getSeconds() };
  })()`);
  assert.ok(clockProbe.hour !== null && clockProbe.minute !== null && clockProbe.second !== null, 'Clock hands have rotation transforms');
  const expectedMinuteAngle = ((clockProbe.nowMinutes % 60) + clockProbe.nowSeconds / 60) * 6 % 360;
  const minuteDrift = Math.min(Math.abs(clockProbe.minute - expectedMinuteAngle), 360 - Math.abs(clockProbe.minute - expectedMinuteAngle));
  assert.ok(minuteDrift < 12, `Minute hand within 2 minutes of local time (drift ${minuteDrift.toFixed(1)}deg)`);
  const secondDrift = Math.min(Math.abs(clockProbe.second - (clockProbe.nowSeconds * 6) % 360), 360 - Math.abs(clockProbe.second - (clockProbe.nowSeconds * 6) % 360));
  assert.ok(secondDrift < 12, `Second hand near local time (drift ${secondDrift.toFixed(1)}deg)`);
  const secondStart = await evalJs(cdp, `document.querySelector('.tx-clock .tx-second-hand')?.getAttribute('transform')`);
  await waitFor(`document.querySelector('.tx-clock .tx-second-hand')?.getAttribute('transform') !== ${JSON.stringify(secondStart)}`, 3500, 120);
  const secondLater = await evalJs(cdp, `document.querySelector('.tx-clock .tx-second-hand')?.getAttribute('transform')`);
  assert.notEqual(secondLater, secondStart, 'Second hand advances over time');
  // Named advantage calls come from the real modules in this page.
  const advCalls = await evalJs(cdp, `(async () => {
    const pt = await import('./playtest.js');
    const lg = await import('./logic.js');
    const score = { ...lg.createMatchScore(), playerPoints: 3, opponentPoints: 4 };
    return { screen: pt.getScoreCall(score, { player: 'Birt', opponent: lg.OPPONENTS.evan_dando.callName }), spoken: pt.getSpokenScoreCall(score, { player: 'Birt', opponent: lg.OPPONENTS.evan_dando.callName }) };
  })()`);
  assert.match(advCalls.screen, /^Advantage, Dando\./, 'On-screen advantage call names the opponent');
  assert.match(advCalls.spoken, /^Advantage, Dando\./, 'Spoken advantage call names the opponent');
  await maybeShot(cdp, 'title-birt.png');
  // 5. Run start -> visual SVG route map (desktop horizontal + narrow vertical) -> pick opponent -> reload -> Continue Run persists
  await evalJs(cdp, 'document.getElementById("btn-new-run").click()');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await evalJs(cdp, 'document.querySelectorAll(".route-node").length'), 9, 'Nine real route stages shown before play');
  assert.equal(await evalJs(cdp, 'Boolean(document.querySelector(".route-svg-h"))'), true, 'Desktop renders horizontal node-and-path route SVG');
  assert.equal(await evalJs(cdp, 'document.querySelectorAll(".rm-node-item.clickable").length'), 2, 'Current split offers 2 clickable branch nodes');
  assert.ok(await evalJs(cdp, 'document.querySelector(".card").getBoundingClientRect().top >= document.getElementById("screen-overlay").getBoundingClientRect().top'), 'Tall route header must remain reachable');
  assert.equal(await evalJs(cdp, 'document.querySelectorAll(".choice-card.pad-focus").length'), 0, 'No opponent looks pre-selected before the player chooses');
  assert.ok(await evalJs(cdp, 'document.querySelector(".interstitial-box .card-tag")?.textContent.length > 0'), 'Card source/satire label is shown');
  await maybeShot(cdp, 'playtest-route-desktop.png');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 480, height: 700, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(await evalJs(cdp, 'Boolean(document.querySelector(".route-svg-v"))'), true, 'Narrow viewport switches to vertical node-and-path route SVG');
  assert.equal(await evalJs(cdp, 'document.querySelectorAll(".route-node").length'), 9, 'Nine route stages preserved on vertical SVG');
  assert.equal(await evalJs(cdp, 'document.documentElement.scrollWidth > document.documentElement.clientWidth'), false);
  await maybeShot(cdp, 'playtest-route-narrow.png');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 120));
  await evalJs(cdp, 'document.getElementById("screen-overlay").scrollTop = document.getElementById("screen-overlay").scrollHeight');
  await evalJs(cdp, 'document.querySelector(".btn-pick-opp").click()');
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(await evalJs(cdp, 'document.getElementById("screen-overlay").classList.contains("hidden")'), true);
  // A scrolled route must not carry its scroll offset into another screen.
  await evalJs(cdp, 'document.getElementById("btn-settings").click()');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(await evalJs(cdp, 'document.getElementById("screen-overlay").scrollTop'), 0, 'Settings starts at top after leaving a scrolled route');
  assert.ok(await evalJs(cdp, 'document.querySelector(".card-header").getBoundingClientRect().top >= document.getElementById("screen-overlay").getBoundingClientRect().top'), 'Settings heading remains reachable');
  assert.equal(await evalJs(cdp, 'Boolean(document.getElementById("ball-pattern-preview"))'), true, 'Settings renders live ball pattern preview canvas');
  assert.equal(await evalJs(cdp, 'document.querySelectorAll(".pattern-btn").length'), 7, 'Settings renders all 7 ball patterns');
  assert.equal(await evalJs(cdp, 'document.querySelector(".pattern-btn.active")?.dataset.pattern'), 'boing', 'Boing Ball is active by default');
  assert.equal(await evalJs(cdp, 'document.querySelector(".pattern-btn[data-pattern=\\"charter_gold\\"]")?.disabled'), false, 'Cloud Lou Reed win unlocks Royal Charter Gold retroactively');
  await evalJs(cdp, 'document.querySelector(".pattern-btn[data-pattern=\\"telstar70\\"]")?.click()');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(await evalJs(cdp, 'document.querySelector(".pattern-btn.active")?.dataset.pattern'), 'telstar70', 'Classic Panels selectable immediately');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 480, height: 700, deviceScaleFactor: 1, mobile: false });
  await evalJs(cdp, 'document.getElementById("screen-overlay").scrollTop = document.getElementById("screen-overlay").scrollHeight');
  await evalJs(cdp, 'document.getElementById("btn-settings-back").click()');
  await evalJs(cdp, 'document.getElementById("btn-settings").click()');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(await evalJs(cdp, 'document.getElementById("screen-overlay").scrollTop'), 0, 'Narrow settings also resets after hidden playing screen');
  await maybeShot(cdp, 'playtest-settings-scroll-reset.png');
  await evalJs(cdp, 'document.getElementById("btn-settings-back").click()');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });


  await cdp.send('Page.reload');
  await waitFor('Boolean(document.getElementById("btn-continue-run"))');
  assert.equal(await evalJs(cdp, 'JSON.parse(localStorage.getItem("pdp3d_save_v1"))?.settings?.ballPattern'), 'telstar70', 'Ball pattern selection persists across reload');
  assert.equal(await evalJs(cdp, 'Boolean(document.getElementById("btn-continue-run"))'), true, 'Continue Run should appear on reload');
  await evalJs(cdp, 'document.getElementById("btn-continue-run").click()');
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(await evalJs(cdp, 'document.getElementById("status-hud")?.textContent'), '', 'Right rail shows no duplicate score at 0-0');
  assert.ok(await evalJs(cdp, 'getComputedStyle(document.getElementById("hud-status-box")).display === "none"'), 'State flag hidden when nothing notable');

  // Stable HUD must not rebuild text/nodes while a point waits to be served.
  const hudMutations = await evalJs(cdp, `new Promise(resolve => {
    let mutations = 0, frames = 0;
    const observer = new MutationObserver(records => mutations += records.length);
    observer.observe(document.getElementById('hud-overlay'), {subtree:true, childList:true, characterData:true, attributes:true});
    function next() { if (++frames < 12) requestAnimationFrame(next); else { observer.disconnect(); resolve(mutations); } }
    requestAnimationFrame(next);
  })`);
  assert.equal(hudMutations, 0, 'No unchanged HUD rewrites across twelve animation frames');
  assert.ok(await evalJs(cdp, 'parseFloat(getComputedStyle(document.getElementById("score-player")).fontSize) >= 30'), 'Score is prominent (>=30px; compact rail uses 30px so long opponent names fit in 2 lines)');
  // Desktop 1280x720 uses broadcast side-rails strictly outside the 3D court near-plane.
  const rail1280 = await evalJs(cdp, `(() => {
    const hud = document.getElementById('hud-overlay');
    const c = document.getElementById('game-canvas').getBoundingClientRect();
    const s = Math.min((c.width * 0.88 * 0.5) / 4.0, (c.height * 0.88 * 0.5) / 2.5);
    const courtLeft = c.left + (c.width - 8.0 * s) * 0.5;
    const courtRight = c.left + (c.width + 8.0 * s) * 0.5;
    const l = document.getElementById('hud-left').getBoundingClientRect();
    const r = document.getElementById('hud-right').getBoundingClientRect();
    return { layout: hud.dataset.hudLayout, leftRight: l.right, courtLeft, rightLeft: r.left, courtRight, portraitW: document.getElementById('hud-opp-portrait').naturalWidth };
  })()`);
  assert.equal(rail1280.layout, 'rail', '1280x720 activates desktop broadcast rail layout');
  assert.ok(rail1280.leftRight <= rail1280.courtLeft + 1, `Left rail stays outside court at 1280x720: ${JSON.stringify(rail1280)}`);
  assert.ok(rail1280.rightLeft >= rail1280.courtRight - 1, `Right rail stays outside court at 1280x720: ${JSON.stringify(rail1280)}`);
  assert.ok(rail1280.portraitW > 0, 'Opponent portrait renders in left broadcast dossier');
  await maybeShot(cdp, 'playtest-score-desktop.png');

  // Wide desktop 1920x960 uses wide broadcast tier with larger player names & chyron.
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 960, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 140));
  const railWide = await evalJs(cdp, `(() => {
    const hud = document.getElementById('hud-overlay');
    const c = document.getElementById('game-canvas').getBoundingClientRect();
    const s = Math.min((c.width * 0.88 * 0.5) / 4.0, (c.height * 0.88 * 0.5) / 2.5);
    const courtLeft = c.left + (c.width - 8.0 * s) * 0.5;
    const courtRight = c.left + (c.width + 8.0 * s) * 0.5;
    const l = document.getElementById('hud-left').getBoundingClientRect();
    const r = document.getElementById('hud-right').getBoundingClientRect();
    return {
      layout: hud.dataset.hudLayout,
      tier: hud.dataset.railTier,
      leftRight: l.right, courtLeft, rightLeft: r.left, courtRight,
      oppNamePx: parseFloat(getComputedStyle(document.getElementById('opp-name-hud')).fontSize),
      announcerPx: parseFloat(getComputedStyle(document.getElementById('announcer-hud')).fontSize),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  })()`);
  assert.equal(railWide.layout, 'rail', '1920x960 uses desktop broadcast rail layout');
  assert.equal(railWide.tier, 'wide', '1920x960 activates wide broadcast tier');
  assert.equal(railWide.overflow, false, 'No horizontal overflow at 1920x960');
  assert.ok(railWide.oppNamePx >= 16, `Player/opponent names scale up on wide desktop (${railWide.oppNamePx}px)`);
  assert.ok(railWide.announcerPx >= 16, `Announcer chyron scales up on wide desktop (${railWide.announcerPx}px)`);
  assert.ok(railWide.leftRight <= railWide.courtLeft + 1 && railWide.rightLeft >= railWide.courtRight - 1, 'Wide rails never overlap court');

  // Tablet 1024x768 and narrow mobile 480x700 remain on compact top-bar HUD.
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(await evalJs(cdp, 'document.getElementById("hud-overlay").dataset.hudLayout'), 'compact', 'Tablet 1024x768 stays on compact HUD');
  assert.equal(await evalJs(cdp, 'document.querySelector(".hud-dossier").offsetParent === null'), true, 'Rail-only modules hide on tablet');

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 480, height: 700, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(await evalJs(cdp, 'document.getElementById("hud-overlay").dataset.hudLayout'), 'compact', 'Mobile 480x700 stays on compact HUD');
  await maybeShot(cdp, 'playtest-score-narrow.png');
  assert.equal(await evalJs(cdp, 'document.documentElement.scrollWidth > document.documentElement.clientWidth'), false);

  // 5b. Keyboard Escape/P pause & resume, Settings->Paused Escape return, Tab+Enter & form Space, badge layout, and unquoted cards
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const pressKey = async (code, key, kc) => {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: kc });
    await new Promise((r) => setTimeout(r, 30));
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: kc });
    await new Promise((r) => setTimeout(r, 120));
  };

  await pressKey('Escape', 'Escape', 27);
  assert.equal(await evalJs(cdp, 'document.getElementById("screen-overlay").classList.contains("hidden")'), false, 'Escape pauses gameplay');
  assert.equal(await evalJs(cdp, 'document.querySelector(".card h2")?.textContent'), 'Transmission Paused');

  // Opening Settings from Paused and hitting Escape returns to Paused, not straight to playing
  await evalJs(cdp, 'document.getElementById("btn-pause-settings").click()');
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(await evalJs(cdp, 'document.querySelector(".card h2")?.textContent'), 'Engineering, Audio & Save Data');
  assert.match(await evalJs(cdp, 'document.querySelector(".card")?.textContent || ""'), /On-device telemetry ready to export/, 'Settings displays on-device telemetry counter');

  // Spacebar toggles Quick Deuce checkbox natively while focused
  const qdBefore = await evalJs(cdp, 'document.getElementById("set-qd").checked');
  await evalJs(cdp, 'document.getElementById("set-qd").focus()');
  await pressKey('Space', ' ', 32);
  assert.equal(await evalJs(cdp, 'document.getElementById("set-qd").checked'), !qdBefore, 'Space toggles Quick Deuce checkbox');

  await pressKey('Escape', 'Escape', 27);
  assert.equal(await evalJs(cdp, 'document.querySelector(".card h2")?.textContent'), 'Transmission Paused', 'Escape from Settings returns to Paused');
  await pressKey('Escape', 'Escape', 27);
  assert.equal(await evalJs(cdp, 'document.getElementById("screen-overlay").classList.contains("hidden")'), true, 'Escape from Paused resumes');

  await pressKey('KeyP', 'p', 80);
  assert.equal(await evalJs(cdp, 'document.querySelector(".card h2")?.textContent'), 'Transmission Paused', 'KeyP pauses gameplay');
  await pressKey('KeyP', 'p', 80);
  assert.equal(await evalJs(cdp, 'document.getElementById("screen-overlay").classList.contains("hidden")'), true, 'KeyP resumes gameplay');

  // Abandon back to title, test Tab/focus + Enter on Settings & Save, plus badge non-overlap & verified quote box
  await pressKey('Escape', 'Escape', 27);
  await evalJs(cdp, 'document.getElementById("btn-quit-title").click()');
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(await evalJs(cdp, '(() => { const b = document.querySelector(".interstitial-box"); const t = b?.textContent || ""; return t.includes("“") && t.includes("”") && Boolean(b?.querySelector(".quote-attr")?.textContent?.trim()) && !/\b(SATIRE|ORIGINAL|PERIOD STYLE)\b/i.test(t); })()'), true, 'Quote box shows verified quote marks, source attribution, and no satire');
  await evalJs(cdp, 'document.querySelector(".mechanics-guide summary").click()');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(await evalJs(cdp, 'document.querySelectorAll(".mechanics-guide .mech-card").length'), 4, 'Quick guide renders 4 concise visual cards');
  assert.equal(await evalJs(cdp, 'document.documentElement.scrollWidth > document.documentElement.clientWidth'), false, 'Open quick guide causes no horizontal overflow');
  await evalJs(cdp, 'document.getElementById("btn-open-settings").focus()');
  await pressKey('Enter', 'Enter', 13);
  assert.equal(await evalJs(cdp, 'document.querySelector(".card h2")?.textContent'), 'Engineering, Audio & Save Data', 'Enter activates Tab-focused button rather than btn[0]');
  await pressKey('Escape', 'Escape', 27);
  await evalJs(cdp, 'document.getElementById("btn-upgrades").click()');
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(await evalJs(cdp, '(() => { const b = document.querySelector(".card .fac-cat").getBoundingClientRect(); const h = document.querySelector(".card h2").getBoundingClientRect(); return b.bottom <= h.top; })()'), true, '.fac-cat badge does not overlap heading below it');

  // 6. OfflineAudioContext verification page
  await cdp.send('Page.navigate', { url: `${baseUrl}/tests/audio-test.html` });
  let passed = '';
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 200));
    passed = await evalJs(cdp, 'document.getElementById("results")?.dataset?.passed || ""');
    if (passed) break;
  }
  assert.equal(passed, 'true', 'OfflineAudioContext test suite must pass');

  // Verify zero console/runtime errors and zero HTTP failures
  const jsErrors = [];
  const httpFails = [];
  for (const ev of cdp.events) {
    if (ev.method === 'Runtime.exceptionThrown') jsErrors.push(ev.params.exceptionDetails?.text);
    if (ev.method === 'Runtime.consoleAPICalled' && ev.params.type === 'error') {
      jsErrors.push(ev.params.args?.map((a) => a.value || a.description).join(' '));
    }
    if (ev.method === 'Network.responseReceived' && ev.params.response.status >= 400) {
      httpFails.push(`${ev.params.response.status} ${ev.params.response.url}`);
    }
  }
  assert.equal(jsErrors.length, 0, `Browser JS/console errors: ${jsErrors.join('; ')}`);
  assert.equal(httpFails.length, 0, `HTTP failures: ${httpFails.join('; ')}`);

  cdp.close();
  console.log('Isolated Chromium UI progression test passed (layout, shop feedback, FIRST SYNC vs CONFLICT UI, Continue Run, OfflineAudioContext, 0 errors).');
} finally {
  chrome.kill();
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}
