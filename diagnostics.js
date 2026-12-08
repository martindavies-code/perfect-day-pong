// On-device diagnostic logging for Perfect Day Pong 3D.
//
// Privacy and performance rules:
// - Ring buffer of at most MAX_ENTRIES entries in memory; errors also persist
//   a capped tail to localStorage so they survive a reload.
// - Records category, message, small structured data, timestamps. Never
//   personal data, save contents, OAuth tokens, or URLs (which can carry
//   auth state). Strings are truncated.
// - Nothing is uploaded anywhere. Export is a manual user action in Settings.
// - No per-frame logging; breadcrumbs fire on state transitions only.

export const DIAG_STORAGE_KEYS = Object.freeze({
  errors: 'pdp3d-diagnostics-errors',
  matches: 'pdp3d-diagnostics-matches',
});

const MAX_ENTRIES = 200;
const MAX_MESSAGE = 300;
const PERSIST_KEY = DIAG_STORAGE_KEYS.errors;
const MAX_PERSISTED = 50;
const PERSIST_MATCHES_KEY = DIAG_STORAGE_KEYS.matches;
const MAX_MATCHES = 30;

const buffer = [];
const sessionMatches = [];
let diagEnv = null;
let seq = 0;
let insideDiag = false;

function clip(value) {
  if (value == null) return value;
  if (typeof value === 'string') return value.slice(0, MAX_MESSAGE);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  try {
    return JSON.parse(JSON.stringify(value, (k, v) => (typeof v === 'string' ? v.slice(0, MAX_MESSAGE) : v)));
  } catch {
    return String(value).slice(0, MAX_MESSAGE);
  }
}

export function diagLog(category, message, data) {
  if (insideDiag) return null;
  insideDiag = true;
  try {
    const entry = { i: ++seq, t: Date.now(), cat: String(category).slice(0, 24), msg: clip(String(message)) };
    if (data !== undefined) entry.data = clip(data);
    buffer.push(entry);
    if (buffer.length > MAX_ENTRIES) buffer.shift();
    return entry;
  } catch {
    return null;
  } finally {
    insideDiag = false;
  }
}

export function diagError(kind, message, stack) {
  const entry = diagLog('error', message, { kind, stack: stack ? String(stack).slice(0, 800) : undefined });
  persistError(entry);
  return entry;
}

function persistAppend(key, entry, cap) {
  if (!entry || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(key);
    const list = raw ? JSON.parse(raw) : [];
    const arr = Array.isArray(list) ? list : [];
    arr.push(entry);
    while (arr.length > cap) arr.shift();
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {
    // Storage full or unavailable: keep the in-memory copy only.
  }
}

function readPersistedList(key) {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistError(entry) {
  persistAppend(PERSIST_KEY, entry, MAX_PERSISTED);
}

function readPersisted() {
  return readPersistedList(PERSIST_KEY);
}

export function setDiagEnv(env) {
  if (env && typeof env === 'object') {
    diagEnv = clip(env);
  }
}

export function diagMatchSummary(summary) {
  if (!summary || typeof summary !== 'object') return null;
  if (insideDiag) return null;
  insideDiag = true;
  try {
    const clipped = clip(summary);
    sessionMatches.push(clipped);
    while (sessionMatches.length > MAX_MATCHES) sessionMatches.shift();
    persistAppend(PERSIST_MATCHES_KEY, clipped, MAX_MATCHES);
    return clipped;
  } catch {
    return null;
  } finally {
    insideDiag = false;
  }
}

function getMatchesForExport() {
  const persisted = readPersistedList(PERSIST_MATCHES_KEY);
  return persisted.length > 0 ? persisted : sessionMatches.slice();
}

export function buildDiagnosticsSummary(matches) {
  const list = Array.isArray(matches) ? matches : [];
  const byOpponent = {};
  const byMode = {};
  const deltas = [];
  const inputTotals = { mouse: 0, touch: 0, keyboard: 0, gamepad: 0 };
  const timedTotals = { rallyClicks: 0, earlyHits: 0, lateHits: 0, mistimedEarly: 0, mistimedExpired: 0, onFireCount: 0, firePointsWon: 0 };
  const swipeTotals = { maxSpeed: 0, clampedCount: 0 };
  const lockTotals = { attempts: 0, acquired: 0, unlockedMidPlay: 0 };
  let totalFrames = 0;
  let totalDtMs = 0;
  let maxDtMs = 0;
  let slow25ms = 0;
  let hitch40ms = 0;
  let won = 0;
  let lost = 0;
  let abandoned = 0;

  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    if (m.outcome === 'won') won += 1;
    else if (m.outcome === 'lost') lost += 1;
    else abandoned += 1;

    const oppId = m.oppId || 'unknown';
    if (!byOpponent[oppId]) {
      byOpponent[oppId] = {
        played: 0, won: 0, lost: 0, abandoned: 0,
        totalRallies: 0, sumRallyHits: 0, maxRallyHits: 0,
        playerMisses: 0, oppMisses: 0, sumDurationSec: 0,
      };
    }
    const o = byOpponent[oppId];
    o.played += 1;
    if (m.outcome === 'won') o.won += 1;
    else if (m.outcome === 'lost') o.lost += 1;
    else o.abandoned += 1;
    o.sumDurationSec += Number(m.durationSec) || 0;
    const rl = Array.isArray(m.rallyLens) ? m.rallyLens : [];
    o.totalRallies += rl.length;
    for (const r of rl) {
      o.sumRallyHits += r;
      if (r > o.maxRallyHits) o.maxRallyHits = r;
    }
    o.playerMisses += Array.isArray(m.playerMisses) ? m.playerMisses.length : (Number(m.playerMissCount) || 0);
    o.oppMisses += Array.isArray(m.oppMisses) ? m.oppMisses.length : (Number(m.oppMissCount) || 0);

    const modeId = m.mode || 'unknown';
    if (!byMode[modeId]) byMode[modeId] = { played: 0, won: 0, lost: 0 };
    byMode[modeId].played += 1;
    if (m.outcome === 'won') byMode[modeId].won += 1;
    else if (m.outcome === 'lost') byMode[modeId].lost += 1;

    if (m.timed && typeof m.timed === 'object') {
      timedTotals.rallyClicks += Number(m.timed.rallyClicks) || 0;
      timedTotals.earlyHits += Number(m.timed.earlyHits) || 0;
      timedTotals.lateHits += Number(m.timed.lateHits) || 0;
      timedTotals.mistimedEarly += Number(m.timed.mistimedEarly) || 0;
      timedTotals.mistimedExpired += Number(m.timed.mistimedExpired) || 0;
      timedTotals.onFireCount += Number(m.timed.onFireCount) || 0;
      timedTotals.firePointsWon += Number(m.timed.firePointsWon) || 0;
      if (Array.isArray(m.timed.deltasMs)) {
        for (const d of m.timed.deltasMs) {
          if (typeof d === 'number' && Number.isFinite(d)) deltas.push(d);
        }
      }
    }

    if (m.inputCounts && typeof m.inputCounts === 'object') {
      for (const k of Object.keys(inputTotals)) inputTotals[k] += Number(m.inputCounts[k]) || 0;
    }
    if (m.swipe && typeof m.swipe === 'object') {
      swipeTotals.maxSpeed = Math.max(swipeTotals.maxSpeed, Number(m.swipe.maxSpeed) || 0);
      swipeTotals.clampedCount += Number(m.swipe.clampedCount) || 0;
    }
    if (m.pointerLock && typeof m.pointerLock === 'object') {
      lockTotals.attempts += Number(m.pointerLock.attempts) || 0;
      lockTotals.acquired += Number(m.pointerLock.acquired) || 0;
      lockTotals.unlockedMidPlay += Number(m.pointerLock.unlockedMidPlay) || 0;
    }
    if (m.perf && typeof m.perf === 'object') {
      totalFrames += Number(m.perf.frames) || 0;
      totalDtMs += Number(m.perf.dtSumMs) || 0;
      maxDtMs = Math.max(maxDtMs, Number(m.perf.dtMaxMs) || 0);
      slow25ms += Number(m.perf.slow25ms) || 0;
      hitch40ms += Number(m.perf.hitch40ms) || 0;
    }
  }

  for (const o of Object.values(byOpponent)) {
    o.avgRallyHits = o.totalRallies ? Number((o.sumRallyHits / o.totalRallies).toFixed(2)) : 0;
    o.avgDurationSec = o.played ? Number((o.sumDurationSec / o.played).toFixed(1)) : 0;
    delete o.sumRallyHits;
    delete o.sumDurationSec;
    delete o.totalRallies;
  }

  deltas.sort((a, b) => a - b);
  const avgDeltaMs = deltas.length ? Math.round(deltas.reduce((a, b) => a + b, 0) / deltas.length) : null;
  const medianDeltaMs = deltas.length ? deltas[Math.floor(deltas.length / 2)] : null;

  const inputSum = inputTotals.mouse + inputTotals.touch + inputTotals.keyboard + inputTotals.gamepad;
  const inputSharePct = {};
  for (const k of Object.keys(inputTotals)) {
    inputSharePct[k] = inputSum > 0 ? Number(((inputTotals[k] / inputSum) * 100).toFixed(1)) : 0;
  }

  return {
    totalMatches: list.length,
    won,
    lost,
    abandoned,
    byMode,
    byOpponent,
    timedStrikes: {
      ...timedTotals,
      sampleCount: deltas.length,
      avgDeltaMs,
      medianDeltaMs,
    },
    inputSharePct,
    swipe: {
      maxSpeed: Number(swipeTotals.maxSpeed.toFixed(2)),
      clampedCount: swipeTotals.clampedCount,
    },
    pointerLock: lockTotals,
    perf: {
      totalFrames,
      weightedAvgFps: totalDtMs > 0 ? Number(((totalFrames * 1000) / totalDtMs).toFixed(1)) : null,
      maxDtMs: Number(maxDtMs.toFixed(1)),
      slow25ms,
      hitch40ms,
    },
  };
}

export function diagCounts() {
  return {
    matches: getMatchesForExport().length,
    recent: buffer.length,
    errors: readPersisted().length,
  };
}

export function initDiagnostics() {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', (e) => {
    diagError('error', e.message || 'unknown', e.error && e.error.stack);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason;
    diagError('unhandledrejection', (reason && reason.message) || String(reason), reason && reason.stack);
  });
  const env = {
    ua: typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    coarsePointer: typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)').matches : false,
    reducedMotion: typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)').matches : false,
    fullscreenEnabled: typeof document !== 'undefined' ? Boolean(document.fullscreenEnabled) : false,
  };
  setDiagEnv(env);
  diagLog('boot', 'diagnostics ready', env);
}

export function exportDiagnosticsJson(buildId) {
  const matches = getMatchesForExport();
  return JSON.stringify({
    app: 'perfect-day-pong-3d',
    build: buildId || 'unknown',
    exportedAt: new Date().toISOString(),
    env: diagEnv,
    summary: buildDiagnosticsSummary(matches),
    matches,
    recent: buffer.slice(),
    persistedErrors: readPersisted(),
  }, null, 2);
}

// Test hooks (not used by the game itself).
export function _diagBufferSize() {
  return buffer.length;
}
export function _diagClearMatchesForTest() {
  sessionMatches.length = 0;
}
