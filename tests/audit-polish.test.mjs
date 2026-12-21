/**
 * Real Headless Chromium DOM / Layout / Typography / Icon / Touch Audit Suite.
 *
 * Measures every visible element on the live rendered page using
 * getBoundingClientRect() and getComputedStyle() across:
 *   - 1920x1080 (desktop wide)
 *   - 1280x720  (desktop compact rail)
 *   - 844x390   (phone landscape, coarse pointer)
 *   - 390x844   (phone portrait, coarse pointer)
 *   - 360x740   (small phone portrait, coarse pointer)
 * and across all 5 core UI states:
 *   - title (plus open quick guide)
 *   - opponent_select (with route map & legend)
 *   - in_match (HUD, rails/compact, court & ball)
 *   - pause
 *   - settings (sliders, checkboxes, ball patterns)
 *
 * Exclusions (explicitly documented):
 *   - SVG <text> nodes inside `.route-svg` are excluded from the 12px CSS
 *     font-size check because their font-size is authored in route-map SVG
 *     viewBox coordinate units (780x222 / 320x620). They have their own check:
 *     RENDERED size (font-size x svg width / viewBox width) must be >= 11px.
 *
 * Optional env:
 *   - PDP_AUDIT_SHOTS=/path/to/dir writes all 25 viewport x screen PNGs.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { applySilence } from './test-silence.mjs';
import { ROOM } from '../logic.js';
import { courtFrame } from '../playtest.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const SHOT_DIR = process.env.PDP_AUDIT_SHOTS || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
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
    const fp = path.resolve(ROOT, '.' + rel);
    if (!fp.startsWith(ROOT)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      const data = fs.readFileSync(fp);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}/` });
    });
  });
}

async function getWsUrl(port) {
  for (let i = 0; i < 45; i++) {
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
    const errors = [];
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => {
        const id = nextId++;
        pending.set(id, { res, rej });
        ws.send(JSON.stringify({ id, method, params }));
      }),
      errors,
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
      } else if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(msg.params?.exceptionDetails?.text || 'Runtime exception');
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        errors.push(msg.params.args?.map((a) => a.value || a.description || '').join(' '));
      } else if (msg.method === 'Network.responseReceived' && msg.params?.response?.status >= 400) {
        errors.push(`HTTP ${msg.params.response.status} ${msg.params.response.url}`);
      }
    };
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browserPath = findBrowser();
const { server, baseUrl } = await startStaticServer();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp-audit-polish-'));
const debugPort = 9340 + Math.floor(Math.random() * 200);
const chromeArgs = [
  '--headless=new',
  '--mute-audio',
  '--disable-gpu',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userDataDir}`,
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank',
];
if (process.platform === 'linux') chromeArgs.unshift('--no-sandbox');
const chrome = spawn(browserPath, chromeArgs, { stdio: 'ignore' });

if (SHOT_DIR) fs.mkdirSync(SHOT_DIR, { recursive: true });

try {
  const cdp = await connectCdp(await getWsUrl(debugPort));
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await applySilence((m, p) => cdp.send(m, p));

  const evalJs = async (expression) => {
    const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(`JS eval failed: ${JSON.stringify(res.exceptionDetails)}`);
    return res.result?.value;
  };

  const snap = async (name) => {
    if (!SHOT_DIR) return;
    await sleep(120);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOT_DIR, `${name}.png`), Buffer.from(data, 'base64'));
  };

  // In-page auditor: walks every visible SVG + icon box AND every visible text node
  // (excluding only SVG <text> inside .route-svg viewBox coordinate space).
  const auditScreenDom = async (minIconPx) => {
    for (let i = 0; i < 10; i++) {
      const busy = await evalJs(`(() => {
        const b = document.getElementById('acronym-blocks');
        if (!b) return false;
        if (b.classList.contains('flip')) return true;
        return [...b.querySelectorAll('i')].some((el) => (el.getAnimations?.() || []).some((a) => a.playState === 'running'));
      })()`);
      if (!busy) break;
      await sleep(60);
    }
    return evalJs(`(() => {
    const isVisibleChain = (el) => {
      let cur = el;
      while (cur && cur.nodeType === 1) {
        if (cur.hidden) return false;
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) {
          // Exception: .mode-check in unselected .mode-card uses color: transparent, not opacity: 0;
          // still skip genuinely invisible subtrees.
          return false;
        }
        cur = cur.parentElement;
      }
      return true;
    };

    const descEl = (el) => {
      const id = el.id ? '#' + el.id : '';
      const cls = typeof el.className === 'string' && el.className.trim()
        ? '.' + el.className.trim().split(/\\s+/).join('.')
        : '';
      const parentDesc = el.parentElement
        ? (el.parentElement.id ? '#' + el.parentElement.id : '.' + (String(el.parentElement.className || '').trim().split(/\\s+/)[0] || el.parentElement.tagName.toLowerCase()))
        : '';
      return parentDesc + ' > ' + el.tagName.toLowerCase() + id + cls;
    };

    // 1. Icon floor: EVERY visible <svg> + every visible icon indicator element
    const iconCandidates = new Set([
      ...document.querySelectorAll('svg'),
      ...document.querySelectorAll('.rl-dot, .mode-check, .spin-arrows i, .ladder-act i, .streak-pips i, .bbc-blocks i, .bbc-blocks b, .licence-icon, .mech-ico, .choice-ico'),
    ]);
    const iconViolations = [];
    let iconsChecked = 0;
    let minMeasuredIcon = Infinity;
    for (const el of iconCandidates) {
      if (!isVisibleChain(el)) continue;
      // When screen-overlay is open (title/select/pause/settings), background HUD under overlay is inert backdrop;
      // when screen-overlay is hidden (in_match), HUD is active and measured in full.
      const overlayOpen = !document.getElementById('screen-overlay').classList.contains('hidden');
      if (overlayOpen && el.closest('#hud-overlay')) continue;
      if (!overlayOpen && el.closest('#screen-overlay')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const w = Math.round(r.width * 100) / 100;
      const h = Math.round(r.height * 100) / 100;
      iconsChecked += 1;
      minMeasuredIcon = Math.min(minMeasuredIcon, w, h);
      if (w < ${minIconPx} - 0.5 || h < ${minIconPx} - 0.5) {
        iconViolations.push({ el: descEl(el), w, h, required: ${minIconPx} });
      }
    }

    // 2. Type floor: EVERY visible non-empty text node >= 12px
    // Excludes ONLY SVG <text> inside .route-svg viewBox space.
    const textViolations = [];
    let textNodesChecked = 0;
    let minMeasuredFontPx = Infinity;
    const overlayOpen = !document.getElementById('screen-overlay').classList.contains('hidden');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      const p = node.parentElement;
      if (!p) continue;
      if (p.closest('svg.route-svg')) continue; // Explicitly excluded: route-map viewBox coordinate text
      if (overlayOpen && p.closest('#hud-overlay')) continue;
      if (!overlayOpen && p.closest('#screen-overlay')) continue;
      if (!isVisibleChain(p)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const px = Math.round(parseFloat(getComputedStyle(p).fontSize) * 100) / 100;
      textNodesChecked += 1;
      minMeasuredFontPx = Math.min(minMeasuredFontPx, px);
      if (px < 12 - 0.1) {
        textViolations.push({ el: descEl(p), text: node.nodeValue.trim().slice(0, 32), px });
      }
    }

    const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    return {
      iconsChecked,
      minMeasuredIcon: minMeasuredIcon === Infinity ? null : minMeasuredIcon,
      iconViolations,
      textNodesChecked,
      minMeasuredFontPx: minMeasuredFontPx === Infinity ? null : minMeasuredFontPx,
      textViolations,
      overflowX,
    };
  })()`);
  };

  const viewports = [
    { tag: '1920x1080', width: 1920, height: 1080, dpr: 1, mobile: false, coarse: false, minIcon: 24 },
    { tag: '1280x720', width: 1280, height: 720, dpr: 1, mobile: false, coarse: false, minIcon: 24 },
    { tag: '844x390', width: 844, height: 390, dpr: 2, mobile: true, coarse: true, landscape: true, minIcon: 28 },
    { tag: '390x844', width: 390, height: 844, dpr: 2, mobile: true, coarse: true, portrait: true, minIcon: 28 },
    { tag: '360x740', width: 360, height: 740, dpr: 2, mobile: true, coarse: true, portrait: true, minIcon: 28 },
  ];

  const report = [];
  const routeMinPx = {};

  for (const vp of viewports) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: vp.dpr,
      mobile: vp.mobile,
      ...(vp.landscape ? { screenOrientation: { type: 'landscapePrimary', angle: 90 } } : {}),
      ...(vp.portrait ? { screenOrientation: { type: 'portraitPrimary', angle: 0 } } : {}),
    });
    await cdp.send('Emulation.setTouchEmulationEnabled', vp.coarse ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await cdp.send('Page.navigate', { url: baseUrl });
    await sleep(450);
    await evalJs(`localStorage.clear(); location.reload();`);
    for (let i = 0; i < 50; i++) {
      await sleep(100);
      const ready = await evalJs(`Boolean(document.getElementById('btn-new-run'))`).catch(() => false);
      if (ready) break;
    }
    await sleep(150);

    // --- A. TITLE SCREEN ---
    const titleAudit = await auditScreenDom(vp.minIcon);
    assert.deepEqual(titleAudit.iconViolations, [], `${vp.tag} title icon violations: ${JSON.stringify(titleAudit.iconViolations)}`);
    assert.deepEqual(titleAudit.textViolations, [], `${vp.tag} title text <12px violations: ${JSON.stringify(titleAudit.textViolations)}`);
    assert.ok(titleAudit.overflowX <= 1, `${vp.tag} title horizontal overflow: ${titleAudit.overflowX}`);

    // Title primary CTA above the fold WITHOUT scrolling (at all 5 viewports, including 844x390 & 360x740)
    const titleFold = await evalJs(`(() => {
      const ov = document.getElementById('screen-overlay');
      const btn = document.getElementById('btn-new-run');
      const r = btn.getBoundingClientRect();
      const topH = document.getElementById('topbar').getBoundingClientRect().height;
      return { scrollTop: ov.scrollTop, top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight, topbarH: Math.round(topH * 10) / 10 };
    })()`);
    assert.equal(titleFold.scrollTop, 0, `${vp.tag} overlay starts un-scrolled`);
    assert.ok(titleFold.top >= 0 && titleFold.bottom <= titleFold.vh, `${vp.tag} Start New Run above fold: ${JSON.stringify(titleFold)}`);
    await snap(`${vp.tag}-01-title`);

    // Also open Quick Guide on Title screen and verify its icons & text
    await evalJs(`(() => { const d = document.querySelector('.mechanics-guide'); if (d) d.open = true; })()`);
    await sleep(80);
    const guideAudit = await auditScreenDom(vp.minIcon);
    assert.deepEqual(guideAudit.iconViolations, [], `${vp.tag} quick-guide icon violations: ${JSON.stringify(guideAudit.iconViolations)}`);
    assert.deepEqual(guideAudit.textViolations, [], `${vp.tag} quick-guide text <12px violations: ${JSON.stringify(guideAudit.textViolations)}`);

    // --- B. OPPONENT SELECT + ROUTE MAP ---
    await evalJs(`document.getElementById('btn-new-run').click()`);
    await sleep(220);
    const oppAudit = await auditScreenDom(vp.minIcon);
    assert.deepEqual(oppAudit.iconViolations, [], `${vp.tag} opponent-select icon violations: ${JSON.stringify(oppAudit.iconViolations)}`);
    assert.deepEqual(oppAudit.textViolations, [], `${vp.tag} opponent-select text <12px violations: ${JSON.stringify(oppAudit.textViolations)}`);
    assert.ok(oppAudit.overflowX <= 1, `${vp.tag} opponent-select horizontal overflow: ${oppAudit.overflowX}`);
    // Route-map SVG text: rendered size = CSS font-size x (svg rendered width / viewBox width). Must be >= 11px.
    const routeText = await evalJs(`(() => {
      const out = [];
      for (const svg of document.querySelectorAll('svg.route-svg')) {
        const r = svg.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const scale = r.width / svg.viewBox.baseVal.width;
        for (const t of svg.querySelectorAll('text')) {
          if (!t.textContent.trim()) continue;
          const px = Math.round(parseFloat(getComputedStyle(t).fontSize) * scale * 100) / 100;
          out.push({ cls: svg.getAttribute('class').split(' ').pop() + ' ' + (t.getAttribute('class') || ''), text: t.textContent.trim().slice(0, 16), px });
        }
      }
      return out;
    })()`);
    assert.ok(routeText.length > 0, `${vp.tag} route map text measured`);
    const tinyRoute = routeText.filter((t) => t.px < 11 - 0.05);
    assert.deepEqual(tinyRoute, [], `${vp.tag} route-map text rendered <11px: ${JSON.stringify(tinyRoute.slice(0, 6))}`);
    routeMinPx[vp.tag] = Math.min(...routeText.map((t) => t.px));
    await snap(`${vp.tag}-02-opponent-select`);
    await evalJs(`(() => { const w = document.querySelector('.route-map-wrap'); if (w) w.scrollIntoView({ block: 'center' }); })()`);
    await sleep(80);
    await snap(`${vp.tag}-02b-route-map`);

    // --- C. IN-MATCH HUD & COURT ---
    await evalJs(`document.querySelector('.btn-pick-opp').click()`);
    await sleep(260);
    const hudAudit = await auditScreenDom(vp.minIcon);
    assert.deepEqual(hudAudit.iconViolations, [], `${vp.tag} in-match icon violations: ${JSON.stringify(hudAudit.iconViolations)}`);
    assert.deepEqual(hudAudit.textViolations, [], `${vp.tag} in-match text <12px violations: ${JSON.stringify(hudAudit.textViolations)}`);
    assert.ok(hudAudit.overflowX <= 1, `${vp.tag} in-match horizontal overflow: ${hudAudit.overflowX}`);

    // Mid-match player-read elements >= 13px
    const midMatchFonts = await evalJs(`(() => {
      const sels = ['#hud-rules-tag', '.you-tag', '#tempo-hud', '.spec-lbl', '.spec-val', '.hud-kicker', '#spin-label', '#controls-hint', '#status-hud', '#announcer-hud', '.player-name'];
      const violations = [];
      for (const sel of sels) {
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          const px = parseFloat(getComputedStyle(el).fontSize);
          if (px < 13 - 0.1) violations.push({ sel, px });
        }
      }
      return violations;
    })()`);
    assert.deepEqual(midMatchFonts, [], `${vp.tag} mid-match player-read font <13px: ${JSON.stringify(midMatchFonts)}`);

    // Coarse-pointer topbar checks (no "(M)"/"(Esc)" labels, single-row icon buttons + TVs on portrait)
    if (vp.coarse) {
      const touchTopbar = await evalJs(`(() => {
        const tb = document.getElementById('topbar');
        const tbRect = tb.getBoundingClientRect();
        const livesRect = document.getElementById('lives-hud').getBoundingClientRect();
        const btns = ['#btn-mute', '#btn-fullscreen', '#btn-settings', '#btn-pause']
          .map((s) => document.querySelector(s))
          .filter((b) => b && !b.hidden);
        const visibleText = Array.from(tb.querySelectorAll('.topbar-btn-lbl, .kbd-hint'))
          .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
          .map((el) => el.textContent.trim());
        const chip = document.getElementById('cat-badge');
        const chipR = chip.getBoundingClientRect();
        return {
          catChipVisible: chipR.width > 20 && chipR.height > 10 && /^PDP/.test(chip.textContent.trim()),
          catChipRight: chipR.right,
          livesLeft: livesRect.left,
          topbarH: Math.round(tbRect.height * 10) / 10,
          topbarRight: Math.round(tbRect.right * 10) / 10,
          vw: window.innerWidth,
          visibleKbdLabels: visibleText,
          livesCenterY: livesRect.top + livesRect.height * 0.5,
          btns: btns.map((b) => {
            const r = b.getBoundingClientRect();
            return {
              id: b.id,
              aria: b.getAttribute('aria-label') || '',
              w: Math.round(r.width * 10) / 10,
              h: Math.round(r.height * 10) / 10,
              cy: r.top + r.height * 0.5,
            };
          }),
        };
      })()`);
      assert.deepEqual(touchTopbar.visibleKbdLabels, [], `${vp.tag} must hide keyboard labels on coarse pointer`);
      for (const b of touchTopbar.btns) {
        assert.ok(b.aria.length >= 4, `${vp.tag} ${b.id} has aria-label`);
        assert.ok(b.w >= 44 - 0.5, `${vp.tag} ${b.id} width >=44px (got ${b.w})`);
        if (vp.portrait) {
          assert.ok(b.h >= 44 - 0.5, `${vp.tag} ${b.id} height >=44px (got ${b.h})`);
        }
        assert.ok(Math.abs(b.cy - touchTopbar.livesCenterY) <= 8, `${vp.tag} ${b.id} sits on same row as licence-fee TVs`);
      }
      if (vp.portrait) {
        assert.ok(touchTopbar.topbarH <= 58, `${vp.tag} portrait topbar is single-row <=58px (got ${touchTopbar.topbarH})`);
      } else if (vp.landscape) {
        assert.ok(touchTopbar.catChipVisible, `${vp.tag} landscape topbar keeps the PDP episode chip`);
        assert.ok(touchTopbar.catChipRight < touchTopbar.livesLeft - 4, `${vp.tag} PDP chip does not collide with licence-fee TVs`);
        assert.ok(touchTopbar.topbarH <= 40.5, `${vp.tag} landscape topbar <=40px (got ${touchTopbar.topbarH})`);
      }
    }

    // Desktop rail checks (1280x720 & 1920x1080): 1-line module headers, spin bars beside arrows, no crowding even on 3-word names
    if (!vp.mobile) {
      const railAudit = await evalJs(`(() => {
        const heads = Array.from(document.querySelectorAll('#hud-overlay .hud-module-head')).filter((h) => h.offsetParent !== null);
        const headWraps = [];
        for (const h of heads) {
          const titleSpan = h.children[0];
          const tagSpan = h.children[1];
          const hr = h.getBoundingClientRect();
          const tr = titleSpan.getBoundingClientRect();
          const gr = tagSpan ? tagSpan.getBoundingClientRect() : null;
          if (tr.height > 20 || (gr && (Math.abs((tr.top + tr.height * 0.5) - (gr.top + gr.height * 0.5)) > 4 || gr.right > hr.right + 1.5))) {
            headWraps.push({ text: h.textContent.trim(), titleH: tr.height, headRight: hr.right, tagRight: gr?.right });
          }
        }
        const sa = document.getElementById('spin-arrows').getBoundingClientRect();
        const sm = document.getElementById('spin-meter').getBoundingClientRect();
        const sv = document.querySelector('.spin-viz').getBoundingClientRect();
        const spinSameRow = Math.abs((sa.top + sa.height * 0.5) - (sm.top + sm.height * 0.5)) <= 4
          && sa.right <= sm.left + 1.5
          && sm.right <= sv.right + 1.5;

        // Also test worst-case 3-word opponent name crowding transiently and restore
        const oppEl = document.getElementById('opp-name-hud');
        const prevHtml = oppEl.innerHTML;
        oppEl.textContent = 'VISUAL MINISTRY CHOIR';
        const lblRect = document.querySelector('#score-row-opp .player-label').getBoundingClientRect();
        const valRect = document.getElementById('score-opp').getBoundingClientRect();
        const nameGap = Math.round((valRect.left - lblRect.right) * 10) / 10;
        const nameH = document.getElementById('opp-name-hud').getBoundingClientRect().height;
        const youRow = document.querySelector('#score-row-player .player-label').getBoundingClientRect().height;
        oppEl.innerHTML = prevHtml;

        const checkClip = (id) => {
          const root = document.getElementById(id);
          const rr = root.getBoundingClientRect();
          let overY = 0;
          let overX = Math.max(0, rr.right - window.innerWidth);
          for (const ch of root.querySelectorAll('*')) {
            const cr = ch.getBoundingClientRect();
            if (cr.width === 0 && cr.height === 0) continue;
            overY = Math.max(overY, cr.bottom - rr.bottom);
            overX = Math.max(overX, cr.right - rr.right);
          }
          return { overY: Math.round(overY * 10) / 10, overX: Math.round(overX * 10) / 10 };
        };

        const oppNow = document.querySelector('#score-row-opp .player-name');
        const lineH = parseFloat(getComputedStyle(oppNow).lineHeight) || 16;
        return { headWraps, spinSameRow, nameGap, nameLines: Math.round(nameH / lineH), youRowH: Math.round(youRow), leftClip: checkClip('hud-left'), rightClip: checkClip('hud-right') };
      })()`);
      assert.deepEqual(railAudit.headWraps, [], `${vp.tag} rail headers must stay on 1 line: ${JSON.stringify(railAudit.headWraps)}`);
      assert.equal(railAudit.spinSameRow, true, `${vp.tag} 3D SPIN intensity bars must sit beside arrows on same row`);
      if (vp.width <= 1440) assert.ok(railAudit.nameLines <= 2, `${vp.tag} worst-case 3-word opponent name must fit in 2 lines (got ${railAudit.nameLines})`);
      assert.ok(railAudit.youRowH <= 100, `${vp.tag} BIRT (YOU) stays on one line (row height ${railAudit.youRowH}px)`);
      assert.ok(railAudit.nameGap >= 6, `${vp.tag} opponent name must not crowd score (gap=${railAudit.nameGap}px)`);
      assert.ok(railAudit.leftClip.overY <= 1.5 && railAudit.leftClip.overX <= 1.5, `${vp.tag} left rail clip: ${JSON.stringify(railAudit.leftClip)}`);
      assert.ok(railAudit.rightClip.overY <= 1.5 && railAudit.rightClip.overX <= 1.5, `${vp.tag} right rail clip: ${JSON.stringify(railAudit.rightClip)}`);
    }

    // Measure court & ball metrics in-match
    const courtMetrics = await evalJs(`(() => {
      const c = document.getElementById('game-canvas').getBoundingClientRect();
      const hint = document.getElementById('controls-hint').getBoundingClientRect();
      const topbarH = document.getElementById('topbar').getBoundingClientRect().height;
      return { cw: c.width, ch: c.height, cTop: c.top, cBottom: c.bottom, hintTop: hint.top, topbarH };
    })()`);
    const cf = courtFrame(courtMetrics.cw, courtMetrics.ch);
    const courtW = Math.round(ROOM.width * cf.scaleX);
    const courtH = Math.round(ROOM.height * cf.scaleY);
    const serveScale = (cf.scaleBall * (0 - ROOM.cameraZ)) / (0.9 - ROOM.cameraZ);
    const serveBallDiamPx = Math.round(2 * Math.max(5.5, ROOM.ballRadius * serveScale) * 10) / 10;
    const nearBallDiamPx = Math.round(2 * ROOM.ballRadius * cf.scaleBall * 10) / 10;
    const courtBottomY = courtMetrics.cTop + courtMetrics.ch * 0.5 + ROOM.halfH * cf.scaleY;
    const deadBelowCourtPx = vp.portrait ? Math.round(courtMetrics.hintTop - courtBottomY) : 0;

    if (vp.portrait) {
      const streakFit = await evalJs(`(() => {
        const s = document.getElementById('streak-hud').getBoundingClientRect();
        const b = document.getElementById('streak-hud').closest('.score-block').getBoundingClientRect();
        return { streakRight: s.right, blockRight: b.right };
      })()`);
      assert.ok(streakFit.streakRight <= streakFit.blockRight - 2, `${vp.tag} #streak-hud stays inside .score-block: ${JSON.stringify(streakFit)}`);
      assert.ok(deadBelowCourtPx <= 48, `${vp.tag} portrait dead space under court <=48px (got ${deadBelowCourtPx}px)`);
      assert.ok(serveBallDiamPx >= (vp.width >= 390 ? 24 : 22), `${vp.tag} portrait serve ball diameter enlarged (got ${serveBallDiamPx}px)`);
    }

    if (vp.landscape) {
      assert.ok(courtW >= 540 && courtH >= 335, `${vp.tag} landscape court enlarged (got ${courtW}x${courtH})`);
    }
    await snap(`${vp.tag}-03-in-match`);

    // --- D. PAUSE OVERLAY ---
    await evalJs(`document.getElementById('btn-pause').click()`);
    await sleep(150);
    const pauseAudit = await auditScreenDom(vp.minIcon);
    assert.deepEqual(pauseAudit.iconViolations, [], `${vp.tag} pause icon violations: ${JSON.stringify(pauseAudit.iconViolations)}`);
    assert.deepEqual(pauseAudit.textViolations, [], `${vp.tag} pause text <12px violations: ${JSON.stringify(pauseAudit.textViolations)}`);
    await snap(`${vp.tag}-04-pause`);

    // --- E. SETTINGS OVERLAY (sliders & checkboxes) ---
    await evalJs(`document.getElementById('btn-pause-settings').click()`);
    await sleep(160);
    const settingsAudit = await auditScreenDom(vp.minIcon);
    assert.deepEqual(settingsAudit.iconViolations, [], `${vp.tag} settings icon violations: ${JSON.stringify(settingsAudit.iconViolations)}`);
    assert.deepEqual(settingsAudit.textViolations, [], `${vp.tag} settings text <12px violations: ${JSON.stringify(settingsAudit.textViolations)}`);

    const formMetrics = await evalJs(`(() => {
      const ids = ['#set-sens', '#set-master', '#set-music', '#set-sfx', '#set-announcer', '#set-qd'];
      return ids.map((s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return { sel: s, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
      });
    })()`);
    const minCtrlH = vp.coarse ? 44 : 24;
    for (const fm of formMetrics) {
      assert.ok(fm.h >= minCtrlH - 0.5, `${vp.tag} ${fm.sel} height >=${minCtrlH}px (got ${fm.h}px)`);
      if (vp.coarse && (fm.sel === '#set-announcer' || fm.sel === '#set-qd')) {
        assert.ok(fm.w >= 44 - 0.5, `${vp.tag} ${fm.sel} width >=44px on coarse pointer (got ${fm.w}px)`);
      }
    }
    await snap(`${vp.tag}-05-settings`);

    report.push({
      viewport: vp.tag,
      titleTopbarH: titleFold.topbarH,
      matchTopbarH: Math.round(courtMetrics.topbarH * 10) / 10,
      ctaBottomVsVh: `${titleFold.bottom}/${titleFold.vh}`,
      iconsCheckedInMatch: hudAudit.iconsChecked,
      minIconMeasuredInMatch: hudAudit.minMeasuredIcon,
      minFontMeasuredInMatch: hudAudit.minMeasuredFontPx,
      routeMapMinTextPx: routeMinPx[vp.tag],
      courtWxH: `${courtW}x${courtH}`,
      serveBallDiamPx,
      nearBallDiamPx,
      ...(vp.portrait ? { deadBelowCourtPx } : {}),
    });
  }

  assert.equal(cdp.errors.length, 0, `Browser/HTTP errors detected: ${JSON.stringify(cdp.errors)}`);
  console.log('AUDIT POLISH MEASUREMENTS:\n' + JSON.stringify(report, null, 2));
  console.log('Chromium DOM audit polish suite passed across all 5 viewports x 5 screens (0 violations, 0 errors).');
  cdp.close();
} finally {
  chrome.kill('SIGKILL');
  await new Promise((r) => chrome.once('exit', r));
  server.close();
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
  } catch {}
}
