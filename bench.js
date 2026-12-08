import { ROOM, OPPONENTS, ACTS, computeOpponentFormation } from './logic.js';
import { createBallOrientation, stepBallOrientation } from './ball-patterns.js';
import { createRenderer as createRenderer2D, setRenderSkin as setRenderSkin2D } from './renderer-2d.js';
import { createRendererThree, setRenderSkinThree } from './renderer-three.js';

const canvas2d = document.getElementById('canvas-2d');
const canvas3d = document.getElementById('canvas-3d');

const SCENES = [
  { label: 'Act I (Cray)', oppId: 'robert_cray', act: 1, skin: 'bbc88' },
  { label: 'Bowie Gravity', oppId: 'david_bowie', act: 3, skin: 'bbc88' },
  { label: 'Lou Finale', oppId: 'lou_reed', act: 3, skin: 'bbc97' },
];

let sceneIdx = 0;
let fireEnabled = true;
let activeMode = '3d-bloom'; // '2d' | '3d-nobloom' | '3d-bloom'
let renderer2d = null;
let renderer3d = null;
let autoBenchRunning = false;
let autoBenchQueue = [];
let autoBenchEndAt = 0;

const modeStats = {
  '2d': { initMs: 0, samples: [] },
  '3d-nobloom': { initMs: 0, samples: [] },
  '3d-bloom': { initMs: 0, samples: [] },
};
const rollingSamples = [];
let windowFrames = 0;
let windowStart = performance.now();
let lastTick = performance.now();
let simTime = 0;
const ballQuat = createBallOrientation();

function activeRenderer() {
  return activeMode === '2d' ? renderer2d : renderer3d;
}

function init2D() {
  if (renderer2d) return 0;
  const t0 = performance.now();
  renderer2d = createRenderer2D(canvas2d);
  const ms = performance.now() - t0;
  modeStats['2d'].initMs = ms;
  return ms;
}

function init3D(bloom) {
  if (!renderer3d) {
    const t0 = performance.now();
    renderer3d = createRendererThree(canvas3d, { bloom });
    const ms = performance.now() - t0;
    modeStats['3d-nobloom'].initMs = ms;
    modeStats['3d-bloom'].initMs = ms;
    return ms;
  }
  renderer3d.setBloomEnabled(bloom);
  return modeStats[bloom ? '3d-bloom' : '3d-nobloom'].initMs;
}

function setMode(mode) {
  activeMode = mode;
  rollingSamples.length = 0;
  windowFrames = 0;
  windowStart = performance.now();

  for (const btn of document.querySelectorAll('[data-mode]')) {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  }

  let initMs = 0;
  if (mode === '2d') {
    canvas3d.classList.add('hidden');
    canvas2d.classList.remove('hidden');
    initMs = init2D();
    renderer2d.resize();
    document.getElementById('m-mode').textContent = '2D Canvas';
  } else {
    canvas2d.classList.add('hidden');
    canvas3d.classList.remove('hidden');
    const bloom = mode === '3d-bloom';
    initMs = init3D(bloom);
    renderer3d.resize();
    document.getElementById('m-mode').textContent = bloom ? '3D (Bloom)' : '3D (No Bloom)';
  }
  document.getElementById('m-init').textContent = `${initMs.toFixed(1)} ms`;
  updateGpuAndBacking();
}

function updateGpuAndBacking() {
  const r = activeRenderer();
  if (!r) return;
  const c = activeMode === '2d' ? canvas2d : canvas3d;
  const dpr = r.getStats ? r.getStats().dpr : Math.min(window.devicePixelRatio || 1, 2);
  document.getElementById('m-px').textContent = `${c.width}×${c.height} @ ${dpr.toFixed(2)}x`;
  if (renderer3d) {
    document.getElementById('m-gpu').textContent = renderer3d.getStats().gpuRenderer;
  }
}

function percentile95(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
}

function updateSummaryTable() {
  const map = {
    '2d': 'r-2d',
    '3d-nobloom': 'r-3dn',
    '3d-bloom': 'r-3db',
  };
  for (const [key, prefix] of Object.entries(map)) {
    const st = modeStats[key];
    if (!st.samples.length) continue;
    const avg = st.samples.reduce((a, b) => a + b, 0) / st.samples.length;
    const p95 = percentile95(st.samples);
    const fps = avg > 0 ? 1000 / avg : 0;
    document.getElementById(`${prefix}-init`).textContent = st.initMs.toFixed(1);
    document.getElementById(`${prefix}-fps`).textContent = fps.toFixed(1);
    document.getElementById(`${prefix}-avg`).textContent = avg.toFixed(2);
    document.getElementById(`${prefix}-p95`).textContent = p95.toFixed(2);
    document.getElementById(`${prefix}-n`).textContent = String(st.samples.length);
  }
  const sNo = modeStats['3d-nobloom'].samples;
  const sBl = modeStats['3d-bloom'].samples;
  if (sNo.length && sBl.length) {
    const aNo = sNo.reduce((a, b) => a + b, 0) / sNo.length;
    const aBl = sBl.reduce((a, b) => a + b, 0) / sBl.length;
    const deltaMs = aBl - aNo;
    const pct = aNo > 0 ? (deltaMs / aNo) * 100 : 0;
    document.getElementById('m-bloom-cost').textContent =
      `${deltaMs >= 0 ? '+' : ''}${deltaMs.toFixed(2)} ms/frame (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)`;
  }
}

function buildBenchState(dt) {
  simTime += dt;
  const sc = SCENES[sceneIdx];
  const oppDef = OPPONENTS[sc.oppId];
  const actDef = ACTS[Math.max(0, (sc.act || 1) - 1)] || ACTS[0];
  setRenderSkin2D(sc.skin);
  setRenderSkinThree(sc.skin);

  const bx = Math.sin(simTime * 2.1) * 2.45;
  const by = Math.cos(simTime * 2.9) * 1.15;
  const bz = 1.4 + (0.5 + 0.5 * Math.sin(simTime * 1.65)) * 12.6;
  const vz = Math.cos(simTime * 1.65) > 0 ? 12.5 : -12.5;
  const ball = {
    x: bx,
    y: by,
    z: bz,
    vx: Math.cos(simTime * 2.1) * 5.1,
    vy: -Math.sin(simTime * 2.9) * 3.3,
    vz,
    radius: ROOM.ballRadius,
    omegaX: 11.5,
    omegaY: 16.0,
    omegaZ: 5.5,
  };
  stepBallOrientation(ballQuat, ball, dt, { reducedMotion: false });

  const ballTrail = [];
  for (let i = 10; i >= 1; i--) {
    const ptT = simTime - i * 0.016;
    ballTrail.push({
      x: Math.sin(ptT * 2.1) * 2.45,
      y: Math.cos(ptT * 2.9) * 1.15,
      z: 1.4 + (0.5 + 0.5 * Math.sin(ptT * 1.65)) * 12.6,
    });
  }

  const particles = [];
  if (fireEnabled) {
    for (let i = 0; i < 16; i++) {
      const a = simTime * 4 + i * 0.9;
      particles.push({
        x: ball.x + Math.cos(a) * 0.28,
        y: ball.y + Math.sin(a * 1.3) * 0.26,
        z: ball.z + (i % 5) * 0.14,
        size: 0.09,
        life: 0.35 + ((i * 0.17 + simTime) % 0.65),
        kind: 'ember',
        color: i % 2 === 0 ? '#ffd426' : '#ff6a00',
      });
    }
  }

  const oppPaddle = {
    x: Math.sin(simTime * 1.3) * 1.8,
    y: Math.cos(simTime * 1.7) * 0.7,
    width: oppDef.width,
    height: oppDef.height,
  };
  const boxes = computeOpponentFormation(oppPaddle, oppDef.style, simTime, ROOM);

  return {
    ball,
    ballQuat,
    ballPattern: sc.skin === 'bbc97' ? 'charter_gold' : 'tango78',
    ballTrail,
    particles,
    flashes: bz < 2.2 ? [{ x: bx, y: by, z: 0.1, radius: 0.45 + (2.2 - bz) * 0.3, alpha: 0.7, color: '#ffd426' }] : [],
    playerPaddle: { x: bx * 0.78, y: by * 0.78, width: 1.55, height: 1.05 },
    opponentPaddle: oppPaddle,
    opponentBoxes: boxes,
    opponentStyle: oppDef.style,
    oppDef,
    theme: actDef,
    isWarmPhase: sc.oppId === 'lou_reed',
    gravityY: sc.oppId === 'david_bowie' ? 1.4 : ROOM.defaultGravityY,
    shadowBoost: 1.0,
    onFire: fireEnabled,
    phase: 'rally',
    elapsed: simTime,
    reapFlashTimer: fireEnabled ? (Math.sin(simTime * 2) > 0.85 ? 0.2 : 0) : 0,
    reapFlashLevel: 3,
    reducedMotion: false,
    score: { playerPoints: 2, opponentPoints: 1 },
  };
}

function tick(now) {
  const dtMs = Math.min(100, Math.max(0.1, now - lastTick));
  lastTick = now;

  const state = buildBenchState(dtMs / 1000);
  const tStart = performance.now();
  activeRenderer()?.renderMatch(state);
  const cpuRenderMs = performance.now() - tStart;

  // Track both full frame cadence (rAF interval) & mode samples
  rollingSamples.push(dtMs);
  if (rollingSamples.length > 90) rollingSamples.shift();
  modeStats[activeMode].samples.push(dtMs);
  if (modeStats[activeMode].samples.length > 400) modeStats[activeMode].samples.shift();

  windowFrames += 1;
  if (now - windowStart >= 500) {
    const avg = rollingSamples.reduce((a, b) => a + b, 0) / Math.max(1, rollingSamples.length);
    const p95 = percentile95(rollingSamples);
    const maxF = Math.max(...rollingSamples);
    const fps = avg > 0 ? 1000 / avg : 0;
    document.getElementById('m-fps').textContent = fps.toFixed(1);
    document.getElementById('m-avg').textContent = `${avg.toFixed(2)} ms`;
    document.getElementById('m-p95').textContent = `${p95.toFixed(2)} ms`;
    document.getElementById('m-max').textContent = `${maxF.toFixed(1)} ms`;
    windowFrames = 0;
    windowStart = now;
    updateSummaryTable();
    void cpuRenderMs;
  }

  if (autoBenchRunning && now >= autoBenchEndAt) {
    if (autoBenchQueue.length > 0) {
      const next = autoBenchQueue.shift();
      setMode(next);
      modeStats[next].samples.length = 0;
      autoBenchEndAt = now + 4000;
    } else {
      autoBenchRunning = false;
      document.getElementById('btn-auto-bench').disabled = false;
      document.getElementById('btn-auto-bench').textContent = 'Auto-Bench All 3';
      updateSummaryTable();
    }
  }

  requestAnimationFrame(tick);
}

for (const btn of document.querySelectorAll('[data-mode]')) {
  btn.onclick = () => {
    autoBenchRunning = false;
    setMode(btn.dataset.mode);
  };
}

document.getElementById('btn-toggle-fire').onclick = (e) => {
  fireEnabled = !fireEnabled;
  e.target.textContent = `ON FIRE: ${fireEnabled ? 'ON' : 'OFF'}`;
  e.target.classList.toggle('fire-on', fireEnabled);
};
document.getElementById('btn-toggle-fire').classList.add('fire-on');

document.getElementById('btn-cycle-scene').onclick = (e) => {
  sceneIdx = (sceneIdx + 1) % SCENES.length;
  e.target.textContent = `Scene: ${SCENES[sceneIdx].label}`;
};

document.getElementById('btn-auto-bench').onclick = (e) => {
  autoBenchRunning = true;
  e.target.disabled = true;
  e.target.textContent = 'Running...';
  modeStats['2d'].samples.length = 0;
  modeStats['3d-nobloom'].samples.length = 0;
  modeStats['3d-bloom'].samples.length = 0;
  autoBenchQueue = ['3d-nobloom', '3d-bloom'];
  setMode('2d');
  autoBenchEndAt = performance.now() + 4000;
};

document.getElementById('btn-copy-report').onclick = async () => {
  const report = JSON.stringify(getReport(), null, 2);
  try { await navigator.clipboard.writeText(report); } catch {}
};

function getReport() {
  const summarize = (k) => {
    const s = modeStats[k].samples;
    const avg = s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
    return {
      initMs: Number(modeStats[k].initMs.toFixed(2)),
      frames: s.length,
      fps: avg > 0 ? Number((1000 / avg).toFixed(1)) : 0,
      avgMs: Number(avg.toFixed(2)),
      p95Ms: Number(percentile95(s).toFixed(2)),
    };
  };
  return {
    activeMode,
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    gpu: renderer3d ? renderer3d.getStats().gpuRenderer : 'uninitialized',
    results: {
      '2d': summarize('2d'),
      '3d-nobloom': summarize('3d-nobloom'),
      '3d-bloom': summarize('3d-bloom'),
    },
  };
}

window.__pdpBench = { setMode, getReport };

// Honor optional ?mode= query param, default 3d-bloom
const params = new URLSearchParams(window.location.search);
const startMode = params.get('mode');
setMode(startMode === '2d' || startMode === '3d-nobloom' || startMode === '3d-bloom' ? startMode : '3d-bloom');
requestAnimationFrame(tick);
