import { PERFECT_DAY_MOTIF } from './perfectday.js';
import { BIRT_PORTRAIT_SRC } from './birt-portrait.js';
import { OPPONENT_PORTRAITS } from './portraits.js';
import { applyMouseSample, getScoreCall, getSpokenScoreCall } from './playtest.js';
import { createScoreAnnouncer } from './announcer.js';
import { createCommentary } from './commentary.js';
import { startAcronymRotation } from './acronyms.js';
import { pixelIcon, hydratePixelIcons } from './pixel-icons.js';
hydratePixelIcons();
import {
  ROOM,
  viewScale,
  TEMPOS,
  ACTS,
  OPPONENTS,
  PICKUPS,
  UPGRADES,
  getTempoByIndex,
  DIFFICULTY_MODES,
  getDifficultyMode,
  createMatchScore,
  scorePoint,
  formatTennisScore,
  createPaddle,
  clampPaddle,
  createBall,
  applySphereContactImpulse,
  stepBallPhysics,
  createTimedStrikeState,
  timedStrikeClick,
  timedStrikeContact,
  timedStrikeFrame,
  timedStrikePointEnd,
  isOnFire,
  timedStrikeBoost,
  applyLateBoost,
  TIMED_STRIKE_WINDOW,
  BOWIE_GRAVITY_Y,
  TIMED_STRIKE_BOOST,
  ON_FIRE_BOOST,
  createAIState,
  stepAI,
  mulberry32,
  hashSeed,
  createRunState,
  pickOpponent,
  recordMatchResult,
  choosePickup,
  getEffectivePickups,
  getLouReedPhase,
  computeOpponentFormation,
  computeOpponentIdleTarget,
  computeRunFeePoints,
  computeUnspentPoints,
  purchaseUpgrade,
  SKINS,
  isRebrandUnlocked,
  resolveSkin,
} from './logic.js';
import {
  loadLocalSave,
  saveLocalSave,
  exportSaveJson,
  validateImportedText,
  resetProgress,
  createBackupSnapshot,
  saveRunSnapshot,
  loadRunSnapshot,
  clearRunSnapshot,
} from './storage.js';
import { createCloudManager } from './cloud.js';
import { pickInterstitialCard } from './content.js';
import { createInputManager } from './input.js';
import {
  initDiagnostics,
  diagLog,
  diagError,
  diagMatchSummary,
  setDiagEnv,
  diagCounts,
  exportDiagnosticsJson,
} from './diagnostics.js';
import { createAudioEngine } from './audio.js';
import { createRenderer, setRenderSkin } from './renderer.js';
import {
  BALL_PATTERNS,
  BALL_PATTERN_LIST,
  createBallOrientation,
  stepBallOrientation,
  quatToMat3,
  drawPatternedBall,
  getUnlockedBallPatternIds,
  resolveActiveBallPattern,
  getBallPatternProgress,
} from './ball-patterns.js';
import { renderRouteMapSvg, setRouteSkin } from './route-map.js';

const appEl = document.getElementById('app');
const canvas = document.getElementById('game-canvas');
const hudOverlay = document.getElementById('hud-overlay');
const overlay = document.getElementById('screen-overlay');
const catBadge = document.getElementById('cat-badge');
const topTitle = document.getElementById('top-title');
const livesHud = document.getElementById('lives-hud');
const scorePlayerEl = document.getElementById('score-player');
const scoreOppEl = document.getElementById('score-opp');
const scoreRowPlayerEl = document.getElementById('score-row-player');
const scoreRowOppEl = document.getElementById('score-row-opp');
const oppNameHud = document.getElementById('opp-name-hud');
const hudRulesTag = document.getElementById('hud-rules-tag');
const hudOppRole = document.getElementById('hud-opp-role');
const hudOppPortrait = document.getElementById('hud-opp-portrait');
const hudOppVibe = document.getElementById('hud-opp-vibe');
const hudOppSpecial = document.getElementById('hud-opp-special');
const hudBallTag = document.getElementById('hud-ball-tag');
const specBarWidth = document.getElementById('spec-bar-width');
const specValWidth = document.getElementById('spec-val-width');
const specBarSpeed = document.getElementById('spec-bar-speed');
const specValSpeed = document.getElementById('spec-val-speed');
const specBarSpin = document.getElementById('spec-bar-spin');
const specValSpin = document.getElementById('spec-val-spin');
const specBarSight = document.getElementById('spec-bar-sight');
const specValSight = document.getElementById('spec-val-sight');
const hudModeTag = document.getElementById('hud-mode-tag');
const hudRallyVal = document.getElementById('hud-rally-val');
const hudRallyBest = document.getElementById('hud-rally-best');
const hudMatchNum = document.getElementById('hud-match-num');
const hudLadder = document.getElementById('hud-ladder');
const tempoHud = document.getElementById('tempo-hud');
const tempoPipsEl = document.getElementById('tempo-pips');
const announcerHud = document.getElementById('announcer-hud');
const hudStatusBox = document.getElementById('hud-status-box');
const statusHud = document.getElementById('status-hud');
startAcronymRotation(document.getElementById('acronym-blocks'));

// The numbers live in the left Score panel only. The top narration drops the
// spoken "Fifteen, Birt. Love, Dando." sentences and keeps the words (serve,
// deuce, advantage, match point, game) so the score is not printed twice.
function narrationText(text) {
  const kept = String(text || '').split(/(?<=\.|!|\?)\s+/).filter((p) => p && !/^(Love|Fifteen|Thirty|Forty)\b/i.test(p));
  return kept.join(' ').trim() || 'Play on.';
}
const speedGaugeEl = document.getElementById('speed-gauge');
const spinHudEl = document.getElementById('spin-hud');
const spinLabelEl = document.getElementById('spin-label');
const spinArrowsEl = document.getElementById('spin-arrows');
const spinMeterEl = document.getElementById('spin-meter');
const hudIgnitionBox = document.getElementById('hud-ignition-box');
const onFireHud = document.getElementById('onfire-hud');
const hudRigCount = document.getElementById('hud-rig-count');
let onFireShown = null;
let speedGaugeLastSegs = -1;
let tempoPipsShown = -1;
let spinHudLastKey = '';
let lastHudLayoutKey = '';

const SVG_ICONS = {
  licence: pixelIcon('tv'),
  check: pixelIcon('check'),
  shades: pixelIcon('shades'),
  crown: pixelIcon('crown'),
  gem: pixelIcon('gem'),
  split: pixelIcon('split'),
};

const PICKUP_UI = {
  bat_size: {
    stat: '+18% BAT SIZE',
    svg: pixelIcon('bat_size'),
  },
  bat_speed: {
    stat: '+18% BAT SPEED',
    svg: pixelIcon('bat_speed'),
  },
  tempo_control: {
    stat: '+10% BAT SPEED',
    svg: pixelIcon('tempo'),
  },
  extra_life: {
    stat: '+1 LICENCE FEE',
    svg: pixelIcon('extra_life'),
  },
  curve_master: {
    stat: '+35% BALL SPIN',
    svg: pixelIcon('curve'),
  },
  shadow_sight: {
    stat: 'DEPTH & FLOOR CUES',
    svg: pixelIcon('sight'),
  },
  second_chance: {
    stat: 'REPLAY 1ST LOSS',
    svg: pixelIcon('again'),
  },
  sticky_bat: {
    stat: '0.3s CATCH HOLD',
    svg: pixelIcon('sticky'),
  },
  fee_grant: {
    stat: '+15 FEE POINTS',
    svg: pixelIcon('coin'),
  },
};

// Activate wide desktop broadcast side-rails only when genuine empty wing space
// exists outside the projected 3D court (never encroaching on tablet/mobile).
function syncHudLayout() {
  if (!hudOverlay || !canvas) return;
  const rect = canvas.getBoundingClientRect();
  const w = Math.floor(rect.width);
  const h = Math.floor(rect.height);
  if (w < 100 || h < 100) return;
  const s = viewScale(w, h);
  const courtW = ROOM.width * s;
  const wingW = Math.max(0, Math.floor((w - courtW) * 0.5));
  const useRail = w >= 1140 && h >= 540 && wingW >= 152;
  const tier = !useRail ? 'none' : wingW >= 270 ? 'wide' : wingW >= 210 ? 'mid' : 'compact';
  const railW = useRail
    ? Math.min(324, Math.max(150, wingW - (tier === 'wide' ? 20 : tier === 'mid' ? 14 : 6)))
    : 0;
  const key = `${useRail ? 'rail' : 'compact'}:${tier}:${railW}`;
  if (key === lastHudLayoutKey) return;
  lastHudLayoutKey = key;
  hudOverlay.dataset.hudLayout = useRail ? 'rail' : 'compact';
  hudOverlay.dataset.railTier = tier;
  if (useRail) {
    hudOverlay.style.setProperty('--rail-w', `${railW}px`);
  } else {
    hudOverlay.style.removeProperty('--rail-w');
  }
}

// Broadcast-style speed meter: 7 segments, brightness rises with fill so it
// reads in peripheral vision without text. Updated only when the segment
// count changes (no per-frame DOM churn).
function updateSpeedGauge(m) {
  if (!speedGaugeEl) return;
  // Absolute calibration (the game's global top speed), not per-mode, so the
  // meter means the same speed in Easy and Regular. 3D magnitude, not just
  // depth speed, so angled shots read honestly.
  const maxSpeed = 28 * getTempoByIndex(TEMPOS.length - 1).speedScale;
  const speed = Math.hypot(m.ball.vx, m.ball.vy, m.ball.vz);
  const frac = Math.max(0, Math.min(1, speed / maxSpeed));
  const segs = Math.round(frac * 7);
  if (segs === speedGaugeLastSegs) return;
  speedGaugeLastSegs = segs;
  const bars = speedGaugeEl.children;
  for (let i = 0; i < bars.length; i++) {
    bars[i].className = i < segs ? (i >= 5 ? 'on hot' : 'on') : '';
  }
  speedGaugeEl.style.setProperty('--gauge-fill', String(frac));
}
function updateTempoPips(m) {
  if (!tempoPipsEl) return;
  const n = m ? Math.min(4, (m.tempoIndex | 0) + 1) : 1;
  if (n === tempoPipsShown) return;
  tempoPipsShown = n;
  const pips = tempoPipsEl.children;
  for (let i = 0; i < pips.length; i++) {
    pips[i].className = i < n ? (i === 3 ? 'lit hot' : 'lit') : '';
  }
}
function updateSpinHud(m) {
  if (!spinHudEl || !spinLabelEl || !spinArrowsEl || !spinMeterEl) return;
  const b = m && m.ball;
  const ox = b ? (b.omegaX || 0) : 0;
  const oy = b ? (b.omegaY || 0) : 0;
  const oz = b ? (b.omegaZ || 0) : 0;
  const mag = Math.hypot(ox, oy, oz);
  const lvl = mag < 1.5 ? 0 : Math.min(5, Math.ceil(mag / 8.5));
  let label = 'FLAT';
  let spinKind = 'flat';
  const dirs = [];
  if (lvl > 0) {
    const ax = Math.abs(ox);
    const ay = Math.abs(oy);
    const az = Math.abs(oz);
    if (oy > 2.2) dirs.push('r');
    else if (oy < -2.2) dirs.push('l');
    if (ox < -2.2) dirs.push('u');
    else if (ox > 2.2) dirs.push('d');
    if (az > Math.max(ax, ay) * 1.1 && az > 3.0) {
      label = 'CORKSCREW';
      spinKind = 'cork';
    } else if (ay >= ax) {
      label = oy > 0 ? 'HOOK RIGHT' : 'HOOK LEFT';
      spinKind = 'side';
    } else {
      label = ox < 0 ? 'TOPSPIN' : 'BACKSPIN';
      spinKind = ox < 0 ? 'top' : 'back';
    }
  }
  const key = `${label}|${spinKind}|${lvl}|${dirs.join('')}`;
  if (key === spinHudLastKey) return;
  spinHudLastKey = key;
  spinHudEl.dataset.spin = spinKind;
  spinHudEl.dataset.lvl = String(lvl);
  spinLabelEl.textContent = label;
  const arrows = spinArrowsEl.children;
  for (let i = 0; i < arrows.length; i++) {
    const dir = arrows[i].dataset.dir;
    arrows[i].className = dirs.includes(dir) ? 'lit' : '';
  }
  const pips = spinMeterEl.children;
  for (let i = 0; i < pips.length; i++) {
    pips[i].className = i < lvl ? (i >= 3 ? 'lit hot' : 'lit') : '';
  }
}
function updateOnFireHud(m) {
  if (!onFireHud) return;
  const show = !!(m && m.onFire);
  if (show === onFireShown) return;
  onFireShown = show;
  onFireHud.hidden = !show;
  if (hudIgnitionBox) hudIgnitionBox.dataset.fire = show ? 'true' : 'false';
}

const streakHud = document.getElementById('streak-hud');
let streakShown = -1;
function updateStreakHud(m) {
  if (!streakHud) return;
  const n = m && m.timed ? Math.min(3, m.timed.streak) : 0;
  if (n === streakShown) return;
  streakShown = n;
  const pips = streakHud.children;
  for (let i = 0; i < pips.length; i++) pips[i].className = i < n ? 'lit' : '';
  if (hudIgnitionBox) setHudAttr(hudIgnitionBox, 'data-streak', String(n));
}

const pickupsHud = document.getElementById('pickups-hud');
const controlsHint = document.getElementById('controls-hint');
const seedHud = document.getElementById('seed-hud');
const padHint = document.getElementById('pad-hint');
const audioStatusEl = document.getElementById('audio-status');
const btnMute = document.getElementById('btn-mute');
const lblMute = document.getElementById('lbl-mute');
const lblFullscreen = document.getElementById('lbl-fullscreen');
const btnSettings = document.getElementById('btn-settings');
const btnPause = document.getElementById('btn-pause');

const initialLoad = loadLocalSave();
let saveDoc = initialLoad.save;

const renderer = createRenderer(canvas);
const input = createInputManager(canvas, () => saveDoc.settings);
const audio = createAudioEngine(() => saveDoc.settings);
audio.setMotif(PERFECT_DAY_MOTIF);

const cloud = createCloudManager();
const scoreAnnouncer = createScoreAnnouncer(() => saveDoc.settings, () => audio.isMuted());
const commentary = createCommentary({ now: () => performance.now() / 1000 });
function commentNames(m) { const n = scoreCallNames(m); return { p: n.player, o: n.opponent }; }
// Say a commentary line (on screen and, if the voice is on and not muted, aloud). queue keeps it after the score call.
function sayComment(m, res, { queue = true, append = false } = {}) {
  if (!res) return;
  m.announcer = append ? `${m.announcer} ${res.text}` : res.text;
  scoreAnnouncer.say(res.text, { queue });
}

// Screens: 'title' | 'upgrades' | 'choose_opponent' | 'playing' | 'paused' | 'choose_pickup' | 'match_lost_life' | 'run_end' | 'settings' | 'conflict'
let screen = 'title';
let prevScreenBeforeSettings = 'title';
let runState = null;
let matchState = null;
let lastRunSummary = null;
let cloudNotice = '';
let pendingConflict = null;
let resetConfirmPending = false;
let saveNotice = '';
let shopNotice = '';
let lastInterstitial = pickInterstitialCard(Math.random);
const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function renderCardHtml(card) {
  const attr = [card.speaker, card.source].filter(Boolean).join(' · ');
  return `<small class="card-tag">${esc(card.tag)}</small><br>“${esc(card.text)}”${attr ? `<small class="quote-attr">&middot; ${esc(attr)}</small>` : ''}`;
}
let charterReviewBanner = '';
let prevActSeen = 1;
let overlayFocusIdx = 0;
let choiceLocked = false;
let lastOverlayScreen = null;
// On pick screens nothing is highlighted until keyboard/gamepad navigation starts.
let overlayNavActive = false;
let lastPointerUnlockPauseAt = 0;
let idleBallQuat = createBallOrientation();
let settingsPreviewQuat = createBallOrientation();
const settingsPreviewMat3 = new Float32Array(9);
const PREVIEW_SPIN_BALL = { omegaX: -4.2, omegaY: 7.5, omegaZ: 1.1 };
let newlyUnlockedPatterns = [];

const narrowRouteMq = typeof matchMedia === 'function' ? matchMedia('(max-width: 600px)') : null;
if (narrowRouteMq && typeof narrowRouteMq.addEventListener === 'function') {
  narrowRouteMq.addEventListener('change', () => {
    const wrap = overlay.querySelector('.route-map-wrap');
    if (wrap && runState) {
      wrap.innerHTML = renderRouteMapSvg(runState, {
        vertical: Boolean(narrowRouteMq.matches),
        interactive: screen === 'choose_opponent',
      });
      if (screen === 'choose_opponent') wireRouteMapInteractions();
    }
  });
}

function getOverlayButtons() {
  return Array.from(overlay.querySelectorAll('button:not([disabled])'));
}

function isPickScreen() { return screen === 'choose_opponent' || screen === 'choose_pickup'; }

function syncOverlayFocus() {
  const btns = getOverlayButtons();
  const show = !isPickScreen() || overlayNavActive;
  btns.forEach((b, i) => b.classList.toggle('pad-focus', show && i === overlayFocusIdx));
}

function moveOverlayFocus(dir) {
  if (screen === 'playing') return;
  const btns = getOverlayButtons();
  if (btns.length === 0) return;
  if (isPickScreen() && !overlayNavActive) {
    // First direction press only starts the highlight at the first card.
    overlayNavActive = true;
    overlayFocusIdx = 0;
    syncOverlayFocus();
    btns[0]?.focus();
    return;
  }
  const delta = (dir === 'down' || dir === 'right') ? 1 : -1;
  overlayFocusIdx = (overlayFocusIdx + delta + btns.length) % btns.length;
  syncOverlayFocus();
  btns[overlayFocusIdx]?.focus();
}

function activateOverlayFocus() {
  const active = document.activeElement;
  if (active && active !== document.body && active.tagName === 'BUTTON' && !active.disabled && (overlay.contains(active) || active.closest?.('#topbar'))) {
    active.click();
    return;
  }
  if (isPickScreen() && !overlayNavActive) { moveOverlayFocus('down'); return; }
  const btns = getOverlayButtons();
  const target = btns[overlayFocusIdx] || btns[0];
  target?.click();
}

overlay.addEventListener('focusin', (e) => {
  const btn = e.target?.closest?.('button:not([disabled])');
  if (!btn) return;
  const idx = getOverlayButtons().indexOf(btn);
  if (idx !== -1) {
    overlayFocusIdx = idx;
    syncOverlayFocus();
  }
});

let saveFailureLogged = false;
function persistSave() {
  if (!saveLocalSave(saveDoc) && !saveFailureLogged) {
    saveFailureLogged = true;
    diagLog('storage', 'save-failed', { note: 'localStorage full or blocked; progress may not persist' });
  }
}

function persistSettingsChange() {
  saveDoc.revision += 1;
  saveDoc.updatedAt = new Date().toISOString();
  persistSave();
  cloud.scheduleDebouncedSync(() => saveDoc, handleCloudSyncResult);
}

// Persist the in-progress run at match boundaries so a refresh can resume it.
function persistRunSnapshot() {
  if (runState && ['choose_opponent', 'playing', 'choose_pickup'].includes(runState.status)) {
    saveRunSnapshot(runState);
  } else {
    clearRunSnapshot();
  }
}

function createMatchTelemetry(run, oppDef, mode, pickups, up, startTempoIdx) {
  return {
    t: Date.now(),
    seed: run.seed,
    matchIndex: run.matchIndex + 1,
    act: oppDef.act,
    oppId: oppDef.id,
    mode: mode.id,
    livesBefore: run.lives,
    build: {
      upgrades: { ...up },
      pickups: { ...pickups },
      borrowedPickupId: oppDef.id === 'lou_reed' ? run.borrowedPickupId || null : null,
    },
    serves: { player: 0, opponent: 0 },
    hits: { player: 0, opponent: 0 },
    rallyLens: [],
    playerMisses: [],
    oppMisses: [],
    lastMissShot: null,
    peakBallSpeed: 0,
    peakTempoIdx: startTempoIdx,
    louMaxPhase: 1,
    bowieShifted: false,
    secondChanceUsed: false,
    stickyCatches: 0,
    timed: {
      earlyHits: 0,
      lateHits: 0,
      rallyClicks: 0,
      mistimedEarly: 0,
      mistimedExpired: 0,
      deltasMs: [],
      onFireCount: 0,
      firePointsWon: 0,
      fireTimeouts: 0,
      fireMistimed: 0,
      firePointEnds: 0,
    },
    inputCounts: { mouse: 0, touch: 0, keyboard: 0, gamepad: 0 },
    swipe: { maxSpeed: 0, clampedCount: 0 },
    pointerLock: { attempts: 0, acquired: 0, unlockedMidPlay: 0 },
    perf: { frames: 0, dtSumMs: 0, dtMaxMs: 0, slow25ms: 0, hitch40ms: 0 },
    pauses: 0,
    flushed: false,
  };
}

function flushMatchTelemetry(outcome) {
  const m = matchState;
  if (!m || !m.telemetry || m.telemetry.flushed) return;
  const tel = m.telemetry;
  tel.flushed = true;
  const peakTempo = getTempoByIndex(tel.peakTempoIdx);
  const summary = {
    t: tel.t,
    seed: tel.seed,
    matchIndex: tel.matchIndex,
    act: tel.act,
    oppId: tel.oppId,
    mode: tel.mode,
    outcome,
    score: {
      player: m.score.playerPoints,
      opponent: m.score.opponentPoints,
      deuceCount: m.score.deuceCount,
      quickDeuce: m.score.quickDeuce,
    },
    livesBefore: tel.livesBefore,
    livesAfter: runState ? runState.lives : tel.livesBefore,
    durationSec: Number(m.elapsed.toFixed(1)),
    build: tel.build,
    serves: tel.serves,
    hits: tel.hits,
    rallyLens: tel.rallyLens,
    playerMisses: tel.playerMisses,
    oppMisses: tel.oppMisses,
    peakBallSpeed: Number(tel.peakBallSpeed.toFixed(2)),
    peakTempo: peakTempo.label,
    louMaxPhase: m.oppDef.id === 'lou_reed' ? tel.louMaxPhase : undefined,
    bowieShifted: m.oppDef.id === 'david_bowie' ? tel.bowieShifted : undefined,
    secondChanceUsed: tel.secondChanceUsed || undefined,
    stickyCatches: tel.stickyCatches || undefined,
    timed: {
      ...tel.timed,
      onFireCount: m.timed.activations,
    },
    inputCounts: tel.inputCounts,
    swipe: {
      maxSpeed: Number(tel.swipe.maxSpeed.toFixed(2)),
      clampedCount: tel.swipe.clampedCount,
    },
    pointerLock: tel.pointerLock,
    perf: {
      frames: tel.perf.frames,
      dtSumMs: Math.round(tel.perf.dtSumMs),
      dtMaxMs: Number(tel.perf.dtMaxMs.toFixed(1)),
      slow25ms: tel.perf.slow25ms,
      hitch40ms: tel.perf.hitch40ms,
      fpsEst: tel.perf.dtSumMs > 0 ? Number(((tel.perf.frames * 1000) / tel.perf.dtSumMs).toFixed(1)) : null,
    },
    pauses: tel.pauses,
  };
  diagMatchSummary(summary);
  diagLog('match', `${outcome} M${tel.matchIndex} vs ${tel.oppId}`, {
    score: `${m.score.playerPoints}-${m.score.opponentPoints}`,
    sec: summary.durationSec,
    hits: tel.hits,
    peakSpd: summary.peakBallSpeed,
    onFire: m.timed.activations,
    fps: summary.perf.fpsEst,
  });
}

function resumeSavedRun() {
  const snap = loadRunSnapshot();
  if (!snap) return;
  try {
    resumeSavedRunUnsafe(snap);
  } catch (err) {
    // Corrupt snapshot: drop it and fall back to the title screen instead of getting stuck.
    diagError('resume', (err && err.message) || String(err), err && err.stack);
    clearRunSnapshot();
    runState = null;
    matchState = null;
    screen = 'title';
    renderOverlay();
  }
}

function resumeSavedRunUnsafe(snap) {
  flushMatchTelemetry('abandoned');
  scoreAnnouncer.unlock();
  runState = snap;
  prevActSeen = 0; // force the act continuity ident to replay on resume
  charterReviewBanner = '';
  lastInterstitial = pickInterstitialCard(mulberry32(hashSeed(`${runState.seed}-resume`)));
  audio.unlockFromGesture();
  diagLog('run', 'resume', { seed: runState.seed, match: runState.matchIndex + 1, lives: runState.lives, status: runState.status });
  if (runState.status === 'playing') {
    // Resume at the start of the current fixture (score resets for this match).
    beginCurrentMatch();
  } else {
    screen = runState.status;
    renderOverlay();
  }
}

function triggerDownload(filename, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function handleCloudSyncResult(res) {
  if (!res) return;
  if (res.action === 'conflict') {
    pendingConflict = res;
    screen = 'conflict';
    renderOverlay();
  } else if (res.action === 'pulled' && res.remoteSave) {
    saveDoc = res.remoteSave;
    persistSave();
    audio.applyVolumes();
    cloudNotice = 'Synced latest cloud save.';
    renderOverlay();
  } else if (res.action === 'uploaded' || res.action === 'uploaded_initial') {
    cloudNotice = 'Cloud save updated.';
  } else if (res.action === 'auth_expired' || res.action === 'error') {
    cloudNotice = res.message || 'Cloud sync unavailable; playing locally.';
  }
}

// Score calls name the player (Birt) and the current opponent's call name.
function scoreCallNames(m) {
  return { player: 'Birt', opponent: (m && m.oppDef && m.oppDef.callName) || 'Opponent' };
}

function startNewRun() {
  flushMatchTelemetry('abandoned');
  newlyUnlockedPatterns = [];
  const initUnlocked = getUnlockedBallPatternIds(saveDoc);
  const initRebrand = isRebrandUnlocked(saveDoc);
  runState = createRunState({ upgradeLevels: saveDoc.upgradeLevels });
  runState.initialUnlockedPatterns = initUnlocked;
  runState.hadRebrandAtStart = initRebrand;
  prevActSeen = 1;
  charterReviewBanner = '';
  lastInterstitial = pickInterstitialCard(mulberry32(hashSeed(runState.seed)));
  audio.playContinuityIdent(1);
  persistRunSnapshot();
  diagLog('run', 'start', { seed: runState.seed, mode: saveDoc.settings.difficulty, upgrades: saveDoc.upgradeLevels });
  if (runState.status === 'playing') {
    beginCurrentMatch();
  } else {
    screen = 'choose_opponent';
    renderOverlay();
  }
}

function beginCurrentMatch() {
  if (!runState) return;
  const oppDef = OPPONENTS[runState.currentOpponentId];
  const actDef = ACTS[(oppDef.act || 1) - 1] || ACTS[0];
  if (actDef.id !== prevActSeen) {
    prevActSeen = actDef.id;
    audio.playContinuityIdent(actDef.id);
  }
  const pickups = getEffectivePickups(runState);
  const up = saveDoc.upgradeLevels;

  const sizeMult = 1 + (up.startBatSize || 0) * 0.08 + (pickups.bat_size || 0) * 0.18;
  const speedMult = 1 + (up.startBatSpeed || 0) * 0.1 + (pickups.bat_speed || 0) * 0.18 + (up.tempoCharges || 0) * 0.04 + (pickups.tempo_control || 0) * 0.10;
  const mode = getDifficultyMode(saveDoc.settings.difficulty);
  const startTempoIdx = mode.startTempoIndex(oppDef.act);
  diagLog('match', `start M${runState.matchIndex + 1} vs ${oppDef.id}`, { mode: mode.id, act: oppDef.act, lives: runState.lives });

  const rng = mulberry32(hashSeed(`${runState.seed}-M${runState.matchIndex}`));
  matchState = {
    rng,
    oppDef,
    actDef,
    theme: {
      bg: actDef.bg,
      accent: actDef.accent,
      opponentColor: actDef.opponentColor,
    },
    pickups,
    playerSpeedMult: speedMult,
    spinMultiplier: 1 + (pickups.curve_master || 0) * 0.35,
    shadowBoost: 1 + (pickups.shadow_sight || 0) * 0.35,
    secondChanceLeft: pickups.second_chance ? 1 : 0,
    stickyTimer: 0,
    stickyEnabled: Boolean(pickups.sticky_bat),
    score: createMatchScore({ quickDeuce: saveDoc.settings.quickDeuce, firstServer: 'player' }),
    playerPaddle: createPaddle({ width: 1.55 * sizeMult, height: 1.1 * sizeMult }),
    opponentPaddle: createPaddle({ width: oppDef.width, height: oppDef.height }),
    opponentBoxes: null,
    ai: createAIState({
      reactionDelayMs: oppDef.reactionDelayMs,
      maxSpeed: oppDef.maxSpeed,
      predictionError: oppDef.predictionError,
    }),
    ball: createBall({ x: 0, y: 0.25, z: 0.9, vx: 0, vy: 0, vz: 0 }),
    ballQuat: createBallOrientation(),
    phase: 'awaiting_serve',
    phaseTimer: 0,
    timed: createTimedStrikeState(),
    onFire: false,
    serveAutoTimer: 1.0,
    serveReturnBoostLeft: (up.serveWindow || 0) > 0,
    mode,
    tempoIndex: startTempoIdx,
    rallyHits: 0,
    bestRally: 0,
    elapsed: 0,
    gravityY: ROOM.defaultGravityY,
    bowieGravityShifted: false,
    hueyShiftedThisFlight: false,
    isWarmPhase: false,
    flashes: [],
    particles: [],
    ballTrail: [],
    shake: { x: 0, y: 0, mag: 0 },
    pointFlashTimer: 0,
    pointFlashKind: 'none',
    reapFlashTimer: 0,
    reapFlashLevel: 0,
    reducedMotion: REDUCED_MOTION,
    bonoDecoy: null,
    bonoShades: oppDef.style === 'bono',
    opponentStyle: oppDef.style,
    telemetry: createMatchTelemetry(runState, oppDef, mode, pickups, up, startTempoIdx),
    announcer:
      runState.currentOpponentId === 'lou_reed' && runState.borrowedPickupId
        ? `Lou Reed borrows ${PICKUPS[runState.borrowedPickupId].name}. Serve when ready.`
        : `${oppDef.name} · ${oppDef.vibe}`,
  };

  screen = 'playing';
  commentary.reset();
  document.body.classList.add('in-match');
  matchState.announcer = `${getScoreCall(matchState.score, scoreCallNames(matchState))} Birt to serve.`;
  scoreAnnouncer.say(getSpokenScoreCall(matchState.score, scoreCallNames(matchState)));
  if (oppDef.id === 'bono' || oppDef.id === 'lou_reed') {
    sayComment(matchState, commentary.onBossEntrance(commentNames(matchState), { final: oppDef.id === 'lou_reed' }), { queue: true, append: false });
  }
  overlay.classList.add('hidden');
  audio.resetRally();
  syncAudioTrack();
  syncHudLayout();
  updateHud();
}

let flawlessTimer = 0;
function showFlawlessBanner() {
  let el = document.getElementById('flawless-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'flawless-banner';
    el.setAttribute('role', 'status');
    el.innerHTML = '<span class="fb-star" aria-hidden="true">★</span><strong>FLAWLESS VICTORY</strong><span class="fb-sub">NOT A POINT CONCEDED</span>';
    document.body.appendChild(el);
  }
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(flawlessTimer);
  flawlessTimer = setTimeout(() => el.classList.remove('show'), 2700);
}

function launchServe() {
  if (!matchState || matchState.phase !== 'awaiting_serve') return;
  const m = matchState;
  // Speech is not cancelled on serve any more: commentary used to be cut off the moment the ball was served.
  const isPlayerServe = m.score.server === 'player';
  if (m.telemetry) m.telemetry.serves[isPlayerServe ? 'player' : 'opponent'] += 1;
  const deuceBoost = 1 + m.score.deuceCount * 0.06;
  const tempo = getTempoByIndex(m.tempoIndex);
  const actBase = 11.4 + (m.oppDef.act - 1) * 0.9;
  const baseZ = actBase * tempo.speedScale * deuceBoost;

  m.rallyHits = 0;
  m.ballTrail = [];
  m.stickyTimer = 0;
  m.hueyShiftedThisFlight = false;
  m.laurieShiftedThisFlight = false;
  m.ai.wasApproaching = false;
  if (!m.ballQuat) m.ballQuat = createBallOrientation();

  if (isPlayerServe) {
    m.ball = createBall({
      x: m.playerPaddle.x * 0.5,
      y: Math.max(-1.2, Math.min(1.2, m.playerPaddle.y * 0.5 + 0.2)),
      z: 0.55,
      vx: (m.rng() - 0.5) * 3.6,
      vy: 1.25 + (m.rng() - 0.5) * 1.2,
      vz: baseZ,
    });
    if (Math.hypot(m.playerPaddle.vx || 0, m.playerPaddle.vy || 0) > 0.2) {
      applySphereContactImpulse(
        m.ball,
        0, 0, 0,
        m.ball.vx, m.ball.vy, m.ball.vz,
        0, 0, -1,
        (m.playerPaddle.vx || 0) * m.spinMultiplier,
        (m.playerPaddle.vy || 0) * m.spinMultiplier,
        0.85 * m.spinMultiplier,
        0.30
      );
    }
  } else {
    const tomBoost = m.oppDef.id === 'tom_jones' ? 1.12 : 1.0;
    m.ball = createBall({
      x: m.opponentPaddle.x * 0.5,
      y: 0.35,
      z: ROOM.opponentZ - 0.55,
      vx: (m.rng() - 0.5) * 4.0,
      vy: 1.25 + (m.rng() - 0.5) * 1.2,
      vz: -baseZ * tomBoost,
    });
    const oppBias = m.oppDef.spinBias || 0;
    if (Math.hypot(m.opponentPaddle.vx || 0, m.opponentPaddle.vy || 0) > 0.2 || oppBias !== 0) {
      applySphereContactImpulse(
        m.ball,
        0, 0, 0,
        m.ball.vx, m.ball.vy, m.ball.vz,
        0, 0, 1,
        ((m.opponentPaddle.vx || 0) + oppBias * 3.5) * m.spinMultiplier,
        (m.opponentPaddle.vy || 0) * m.spinMultiplier,
        0.85 * m.spinMultiplier,
        0.30
      );
    }
  }
  m.phase = 'rally';
  m.announcer = getScoreCall(m.score, scoreCallNames(m));
  audio.resetRally();
  syncAudioTrack();
}

function syncAudioTrack() {
  if (!matchState) {
    audio.setMatchState({ playing: false });
    return;
  }
  const m = matchState;
  const fmt = formatTennisScore(m.score);
  const tempo = getTempoByIndex(m.tempoIndex);
  const intensity = Math.max(m.score.playerPoints, m.score.opponentPoints) >= 2 ? 1 : 0;
  const actRoots = [45, 43, 41];
  const lou = m.oppDef.id === 'lou_reed' ? getLouReedPhase(m.score).phase : 1;
  audio.setMatchState({
    playing: screen === 'playing' && m.phase !== 'done',
    bpm: tempo.bpm,
    intensity,
    deuce: fmt.isDeuce,
    root: actRoots[(m.oppDef.act || 1) - 1] || 45,
    act: m.oppDef.act || 1,
    oppId: m.oppDef.id,
    lou,
  });
}

function spawnParticles(x, y, z, color = '#1c95da', count = 10) {
  if (!matchState) return;
  for (let i = 0; i < count; i++) {
    matchState.particles.push({
      x, y, z,
      vx: (Math.random() - 0.5) * 5.5,
      vy: (Math.random() - 0.5) * 5.5,
      vz: (Math.random() - 0.5) * 4.0,
      size: 0.08 + Math.random() * 0.08,
      life: 1.0,
      color,
    });
  }
}

const FIRE_EMBER_COLORS = ['#fff6c2', '#ffd426', '#ff7b00', '#e22319'];
function spawnFireEmbers(x, y, z, count = 3, burst = false) {
  if (!matchState) return;
  for (let i = 0; i < count; i++) {
    const col = FIRE_EMBER_COLORS[Math.floor(Math.random() * FIRE_EMBER_COLORS.length)];
    matchState.particles.push({
      x: x + (Math.random() - 0.5) * (burst ? 0.35 : 0.24),
      y: y + (Math.random() - 0.5) * (burst ? 0.35 : 0.24),
      z: z + (Math.random() - 0.5) * 0.25,
      vx: (Math.random() - 0.5) * (burst ? 5.8 : 2.6),
      vy: (Math.random() - 0.3) * (burst ? 4.4 : 2.2),
      vz: (Math.random() - 0.5) * (burst ? 3.8 : 2.2),
      size: 0.07 + Math.random() * 0.09,
      life: burst ? 1.05 : 0.85,
      color: col,
      kind: 'ember',
      rise: true,
    });
  }
}

function triggerReapFeedback(m, x, y, z, res) {
  m.reapFlashTimer = res.firedUp ? 0.52 : 0.36;
  m.reapFlashLevel = res.firedUp ? 3 : Math.max(1, m.timed.streak);
  m.flashes.push({
    x, y, z,
    radius: (res.firedUp ? 1.7 : 1.25) * (REDUCED_MOTION ? 0.7 : 1),
    alpha: REDUCED_MOTION ? 0.65 : 1.0,
    color: res.firedUp ? '#ff7b00' : '#ffd426',
  });
  spawnFireEmbers(x, y, z, REDUCED_MOTION ? 6 : (res.firedUp ? 28 : 16), true);
  if (!REDUCED_MOTION) {
    m.shake.mag = Math.min(0.12, m.shake.mag + (res.firedUp ? 0.08 : 0.03));
  }
}

// Stable HUD values must not rebuild DOM on the animation hot path.
const hudCache = new WeakMap();
function writeHud(el, prop, value) {
  if (!el) return;
  let fields = hudCache.get(el);
  if (!fields) { fields = {}; hudCache.set(el, fields); }
  if (fields[prop] === value) return;
  fields[prop] = value;
  el[prop] = value;
}
function setHudText(el, value) { writeHud(el, 'textContent', value); }
function setHudHtml(el, value) { writeHud(el, 'innerHTML', value); }
function setHudStyle(el, prop, value) { if (el) writeHud(el.style, prop, value); }
function setHudAttr(el, attr, value) {
  if (!el) return;
  let fields = hudCache.get(el);
  if (!fields) { fields = {}; hudCache.set(el, fields); }
  const key = `attr:${attr}`;
  if (fields[key] === value) return;
  fields[key] = value;
  if (value === null || value === undefined) el.removeAttribute(attr);
  else el.setAttribute(attr, String(value));
}
function setHudVar(el, prop, value) {
  if (!el) return;
  let fields = hudCache.get(el);
  if (!fields) { fields = {}; hudCache.set(el, fields); }
  const key = `var:${prop}`;
  if (fields[key] === value) return;
  fields[key] = value;
  el.style.setProperty(prop, value);
}

function getOpponentSpecialTag(m) {
  const id = m.oppDef.id;
  if (id === 'lou_reed') {
    const lp = getLouReedPhase(m.score);
    return { text: `PHASE ${lp.phase} · ${lp.name.toUpperCase()}`, hot: lp.phase === 3 };
  }
  if (id === 'david_bowie') {
    return { text: m.bowieGravityShifted ? 'GRAVITY FLIPPED: BALL RISES' : 'GRAVITY FLIPS AFTER POINT 3', hot: m.bowieGravityShifted };
  }
  if (id === 'bono') return { text: 'SHADES + DECOY ACTIVE', hot: true };
  if (id === 'courtney_pine') return { text: 'JAZZ SPIN BIAS', hot: false };
  if (id === 'skye_edwards') return { text: 'TRIP-HOP SPIN', hot: false };
  if (id === 'lesley_garrett') return { text: 'SOPRANO ARC', hot: false };
  if (id === 'thomas_allen') return { text: 'BARITONE DRIVE', hot: false };
  if (id === 'robert_cray') return { text: 'BLUES BEND SPIN', hot: false };
  if (id === 'ian_broudie') return { text: 'INDIE-POP SNAP', hot: false };
  if (id === 'tom_jones') return { text: 'POWER SERVE +12%', hot: false };
  if (id === 'huey_morgan') return { text: 'MID-FLIGHT PACE SHIFT', hot: false };
  if (id === 'gabrielle') return { text: 'BEAT-RING PULSE', hot: false };
  if (id === 'tammy_wynette') return { text: 'CENTRE STAGE POISE', hot: false };
  if (id === 'shane_macgowan') return { text: 'WILD REEL CURVE', hot: false };
  if (id === 'dr_john') return { text: 'BAYOU STRIDE SPIN', hot: false };
  if (id === 'brett_anderson') return { text: 'BRITPOP LUNGE', hot: false };
  if (id === 'joan_armatrading') return { text: 'ACOUSTIC PRECISION', hot: false };
  if (id === 'laurie_anderson') return { text: 'TAPE-BOW PULSE', hot: false };
  if (m.oppDef.style === 'orchestra') return { text: '3-SECTION ORCHESTRA', hot: false };
  if (m.oppDef.style === 'duet') return { text: '2-BAT HARMONY', hot: false };
  if (m.oppDef.style === 'choir') return { text: '3-BAT CHOIR', hot: false };
  if (m.oppDef.style === 'quartet') return { text: '4-STRIP QUARTET', hot: false };
  if (m.oppDef.style === 'boyzone') return { text: '5-BAT FORMATION', hot: false };
  if (m.oppDef.style === 'piano') return { text: '5-KEY ARPEGGIO', hot: false };
  if (m.oppDef.style === 'horn') return { text: 'WIDE TENOR BAT', hot: false };
  return null;
}

function updateHud() {
  const muted = audio.isMuted();
  const locked = !audio.isRunning() && !muted;
  setHudAttr(document.body, 'data-audio-locked', locked ? 'true' : 'false');
  setHudAttr(btnMute, 'data-muted', muted ? 'true' : 'false');
  setHudAttr(btnMute, 'aria-label', muted ? 'Unmute audio' : 'Mute audio');
  if (lblMute) setHudText(lblMute, muted ? 'Unmute' : 'Mute');
  setHudText(audioStatusEl, muted
    ? 'Sound: MUTED'
    : audio.isRunning()
      ? 'Sound: ON'
      : 'Sound: Click / Press Key');

  const isCompactRail = hudOverlay?.dataset?.railTier === 'compact';

  if (runState) {
    const actIdx = Math.min(2, Math.floor(runState.matchIndex / 3));
    const actDef = ACTS[actIdx];
    setHudVar(appEl, '--act-accent', actDef.accent);
    setHudText(catBadge, `${actDef.prefix}0${runState.matchIndex + 1}`);
    setHudStyle(catBadge, 'backgroundColor', actDef.accent);
    setHudStyle(catBadge, 'color', actDef.id === 2 ? '#12161a' : '#ffffff');
    setHudStyle(catBadge, 'borderColor', actDef.accent);
    setHudText(topTitle, `${actDef.title} // MATCH ${Math.min(9, runState.matchIndex + 1)} OF 9`);
    setHudText(seedHud, `SEED: ${runState.seed}`);

    let icons = '';
    for (let i = 0; i < runState.maxLives; i++) {
      icons += `<span class="licence-icon ${i < runState.lives ? '' : 'lost'}" title="TV Licence fee">${SVG_ICONS.licence}</span>`;
    }
    setHudAttr(livesHud, 'aria-label', `${runState.lives} of ${runState.maxLives} TV Licences remaining`);
    setHudHtml(livesHud, `<span class="lives-lbl">LICENCE FEES</span>${icons}`);

    const eff = getEffectivePickups(runState);
    const activeEntries = Object.entries(eff).filter(([, count]) => count > 0);
    setHudText(
      hudRigCount,
      activeEntries.length > 0
        ? (isCompactRail ? `${activeEntries.length} ON` : `${activeEntries.length} ACTIVE`)
        : (isCompactRail ? 'STD' : 'STANDARD')
    );
    if (activeEntries.length === 0) {
      setHudHtml(pickupsHud, '<div class="pickup-empty hud-rail-only">NO MODULES FITTED</div>');
    } else {
      setHudHtml(pickupsHud, activeEntries.map(([id, count]) => {
        const def = PICKUPS[id];
        const ui = PICKUP_UI[id] || { stat: 'ACTIVE', svg: '' };
        const short = def?.short || id;
        const name = (def?.name || id).toUpperCase();
        let state = count > 1 ? 'stacked' : 'active';
        let badge = count > 1 ? `×${count}` : 'ON';
        let badgeKind = count > 1 ? 'info' : 'on';
        if (id === 'second_chance' && matchState) {
          state = matchState.secondChanceLeft > 0 ? 'ready' : 'used';
          badge = matchState.secondChanceLeft > 0 ? 'READY' : 'USED';
          badgeKind = 'info';
        } else if (id === 'sticky_bat' && matchState) {
          state = matchState.stickyTimer > 0 ? 'hot' : 'ready';
          badge = matchState.stickyTimer > 0 ? 'HOLD' : 'ARMED';
          badgeKind = 'info';
        }
        return `<div class="pickup-chip" data-pickup="${id}" data-state="${state}"><span class="pk-ico" aria-hidden="true">${ui.svg}</span><span class="pk-body"><span class="pk-short">${short}${count > 1 ? 'x' + count : ''}</span><span class="pk-name">${name}</span><span class="pk-stat">${ui.stat}</span></span><span class="pk-badge" data-badge="${badgeKind}">${badge}</span></div>`;
      }).join(''));
    }

    const curMatch = Math.min(8, Math.max(0, runState.matchIndex | 0));
    setHudText(hudMatchNum, `M${curMatch + 1} / 9`);
    if (hudLadder) {
      let ladderHtml = '';
      for (let g = 0; g < 3; g++) {
        ladderHtml += `<span class="ladder-act" data-act="${g + 1}">`;
        for (let k = 0; k < 3; k++) {
          const idx = g * 3 + k;
          const cls = idx < curMatch ? 'done' : idx === curMatch ? 'now' : 'todo';
          const boss = idx === 5 || idx === 8 ? ' boss' : '';
          const inner = idx < curMatch
            ? SVG_ICONS.check
            : idx === curMatch && idx !== 5 && idx !== 8
              ? '<b class="lad-now" aria-hidden="true"></b>'
            : idx === 5
              ? SVG_ICONS.shades
              : idx === 8
                ? SVG_ICONS.crown
                : '';
          ladderHtml += `<i class="${cls}${boss}" title="${idx === 5 ? 'Match 6: Bono, Act II boss' : idx === 8 ? 'Match 9: Lou Reed, final boss' : idx < curMatch ? `Match ${idx + 1}: won` : idx === curMatch ? `Match ${idx + 1}: playing now` : `Match ${idx + 1}: to come`}">${inner}</i>`;
        }
        ladderHtml += '</span>';
      }
      setHudHtml(hudLadder, ladderHtml);
    }
  } else {
    setHudVar(appEl, '--act-accent', '#1c95da');
    setHudText(catBadge, 'PDP 001');
    setHudStyle(catBadge, 'backgroundColor', '');
    setHudStyle(catBadge, 'color', '');
    setHudStyle(catBadge, 'borderColor', '');
    setHudText(topTitle, 'BBC / ROOM TEN');
    setHudAttr(livesHud, 'aria-label', `Fee points: ${computeUnspentPoints(saveDoc)}`);
    setHudHtml(livesHud, `FEE PTS: ${computeUnspentPoints(saveDoc)}`);
    setHudText(hudRigCount, isCompactRail ? 'STD' : 'STANDARD');
    setHudHtml(pickupsHud, '');
    setHudText(seedHud, 'SEED: -');
  }

  if (matchState) {
    const m = matchState;
    const fmt = formatTennisScore(m.score);
    const playerServing = m.score.server === 'player';
    setHudText(scorePlayerEl, fmt.playerLabel || '-');
    setHudText(scoreOppEl, fmt.opponentLabel || '-');
    setHudAttr(scoreRowPlayerEl, 'data-serving', playerServing ? 'true' : 'false');
    setHudAttr(scoreRowOppEl, 'data-serving', playerServing ? 'false' : 'true');
    setHudHtml(oppNameHud, `${m.oppDef.name.toUpperCase()} ${!playerServing ? '<span id="srv-opp" class="srv-mark">*</span>' : ''}`);
    setHudText(document.getElementById('srv-player'), playerServing ? '*' : '');
    setHudText(hudRulesTag, m.score.quickDeuce ? (isCompactRail ? 'QUICK' : 'QUICK DEUCE') : (isCompactRail ? 'WIN +2' : 'WIN BY 2'));

    const callNames = scoreCallNames(m);
    const scoreCall = getScoreCall(m.score, callNames);
    const isMatchPt = /Match point/.test(scoreCall);
    const isPlayerMp = isMatchPt && scoreCall.includes(`Match point, ${callNames.player}`);
    const statusTone = isMatchPt
      ? (isPlayerMp ? 'gold' : 'alert')
      : (fmt.isDeuce || fmt.isAdvantage || fmt.isDecidingPoint)
        ? 'gold'
        : 'normal';
    // Right rail shows a state flag only when something notable is happening;
    // the score itself is shown once, on the left.
    const statusText = isMatchPt
      ? (isPlayerMp ? `MATCH POINT: ${callNames.player.toUpperCase()}` : `MATCH POINT: ${callNames.opponent.toUpperCase()}`)
      : statusTone === 'normal' ? '' : fmt.statusText;
    setHudText(statusHud, statusText);
    setHudAttr(hudStatusBox, 'data-tone', statusTone);

    const tempo = getTempoByIndex(m.tempoIndex);
    setHudText(tempoHud, `${tempo.label} // ${tempo.bpm} BPM`);
    updateTempoPips(m);
    setHudText(announcerHud, narrationText(m.announcer));

    const romanAct = ['I', 'II', 'III'][(m.oppDef.act || 1) - 1] || 'I';
    const roleLabel = m.oppDef.id === 'lou_reed'
      ? (isCompactRail ? 'FINALE' : 'FINALE BOSS')
      : m.oppDef.isBoss
        ? 'BOSS'
        : `ACT ${romanAct}`;
    setHudText(hudOppRole, roleLabel);
    setHudAttr(hudOppRole, 'data-boss', m.oppDef.isBoss ? 'true' : 'false');
    const portraitSrc = OPPONENT_PORTRAITS[m.oppDef.id] || '';
    if (hudOppPortrait && portraitSrc) {
      setHudAttr(hudOppPortrait, 'src', portraitSrc);
      setHudAttr(hudOppPortrait, 'alt', `Pixel-art portrait of ${m.oppDef.name}`);
    }
    setHudText(hudOppVibe, m.oppDef.vibe || '');
    const spec = getOpponentSpecialTag(m);
    if (hudOppSpecial) {
      writeHud(hudOppSpecial, 'hidden', !spec);
      if (spec) {
        setHudText(hudOppSpecial, spec.text);
        setHudAttr(hudOppSpecial, 'data-hot', spec.hot ? 'true' : 'false');
      }
    }

    const patId = resolveActiveBallPattern(getEffectiveSaveDoc());
    const shortPatMap = {
      boing: 'BOING',
      tango78: 'TANGO',
      telstar70: 'CLASSIC',
      testcard: 'TEST',
      globe97: 'GLOBE',
      starman: 'BOLT',
      charter_gold: 'GOLD',
    };
    setHudText(hudBallTag, isCompactRail ? (shortPatMap[patId] || 'BOING') : (BALL_PATTERNS[patId]?.name || 'BOING BALL').toUpperCase());
    const widthPct = Math.round(((m.playerPaddle?.width || 1.55) / 1.55) * 100);
    const speedPct = Math.round((m.playerSpeedMult || 1) * 100);
    const spinPct = Math.round((m.spinMultiplier || 1) * 100);
    const sightPct = Math.round((m.shadowBoost || 1) * 100);
    const fillBar = (barEl, valEl, pct) => {
      const clamped = Math.max(25, Math.min(100, Math.round((pct / 185) * 100)));
      setHudStyle(barEl, 'width', `${clamped}%`);
      setHudAttr(barEl, 'data-boost', pct > 100 ? 'true' : 'false');
      setHudText(valEl, `${pct}%`);
    };
    fillBar(specBarWidth, specValWidth, widthPct);
    fillBar(specBarSpeed, specValSpeed, speedPct);
    fillBar(specBarSpin, specValSpin, spinPct);
    fillBar(specBarSight, specValSight, sightPct);

    setHudText(hudModeTag, isCompactRail ? (m.mode?.plain || 'REGULAR') : `${m.mode?.plain || 'REGULAR'} MODE`);
    setHudText(hudRallyVal, String(m.rallyHits | 0).padStart(2, '0'));
    setHudText(hudRallyBest, String(m.bestRally | 0).padStart(2, '0'));

    updateSpeedGauge(m);
    updateSpinHud(m);
    updateOnFireHud(m);
    updateStreakHud(m);
    const b = m.ball;
    const reapReadyNow = m.phase === 'rally' && b && b.vz < -1e-6 && b.z > ROOM.playerZ
      && (b.z - ROOM.playerZ) / -b.vz <= TIMED_STRIKE_WINDOW + 0.1;
    if (hudIgnitionBox) setHudAttr(hudIgnitionBox, 'data-reap-ready', reapReadyNow ? 'true' : 'false');
    const reapPad = document.getElementById('btn-reap');
    if (reapPad) {
      // REAP pad lights gold while a click would count (same window as the ball ring).
      reapPad.classList.toggle('reap-hot', !!reapReadyNow);
    }
  }

  const method = input.getLastInputMethod();
  const isCoarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  document.body.classList.toggle('touch-input', method === 'touch' || isCoarsePointer);
  if (method === 'gamepad') {
    setHudText(controlsHint, 'PAD: STICK/D-PAD MOVE · A: SERVE · START: PAUSE');
  } else if (method === 'touch' || (method === 'mouse' && isCoarsePointer)) {
    setHudText(controlsHint, 'TOUCH: DRAG BAT · TAP: SERVE / REAP · 2ND FINGER OR REAP PAD');
  } else if (method === 'keyboard') {
    setHudText(controlsHint, 'KEYS: WASD/ARROWS MOVE · SPACE: SERVE · ESC: PAUSE · M: MUTE');
  } else {
    setHudText(controlsHint, input.isPointerLocked()
      ? 'MOUSE (LOCKED): MOVE BAT · CLICK: SERVE · CLICK AT CONTACT: REAP (FASTER RETURN) · ESC: PAUSE'
      : 'MOUSE: MOVE BAT · CLICK: SERVE & LOCK · CLICK AT CONTACT: REAP (FASTER RETURN) · ESC: PAUSE');
  }
}

function getEffectiveSaveDoc() {
  const uncommWins = runState ? Math.max(0, (runState.matchesWon || 0) - (runState.committedMatchesWon || 0)) : 0;
  const uncommPts = runState ? Math.max(0, (runState.pointsScored || 0) - (runState.committedPointsScored || 0)) : 0;
  const uncommLou = (runState && runState.beatLouReed && !runState.committedLouReedWin) ? 1 : 0;
  const livePts = (matchState && matchState.phase !== 'done') ? (matchState.score?.playerPoints || 0) : 0;
  if (!uncommWins && !uncommPts && !uncommLou && !livePts) return saveDoc;
  return {
    ...saveDoc,
    stats: {
      ...saveDoc.stats,
      matchesWon: (saveDoc.stats.matchesWon || 0) + uncommWins,
      pointsScored: (saveDoc.stats.pointsScored || 0) + uncommPts + livePts,
      louReedWins: (saveDoc.stats.louReedWins || 0) + uncommLou,
    },
  };
}

function finishMatch(won) {
  if (!runState || !matchState) return;
  const pts = matchState.score.playerPoints;
  const prevMatchIdx = runState.matchIndex;
  audio.triggerStinger(won ? 'win' : 'loss');
  const beforeUnlocked = new Set(getUnlockedBallPatternIds(saveDoc));
  const hadRebrand = isRebrandUnlocked(saveDoc);
  recordMatchResult(runState, { won, playerPointsScored: pts });

  // Commit newly earned match stats immediately so mid-run Settings/unlocks reflect live career totals
  const deltaWins = Math.max(0, (runState.matchesWon || 0) - (runState.committedMatchesWon || 0));
  const deltaPts = Math.max(0, (runState.pointsScored || 0) - (runState.committedPointsScored || 0));
  const deltaLou = (runState.beatLouReed && !runState.committedLouReedWin) ? 1 : 0;
  if (deltaWins || deltaPts || deltaLou) {
    saveDoc.stats.matchesWon += deltaWins;
    saveDoc.stats.pointsScored += deltaPts;
    saveDoc.stats.louReedWins += deltaLou;
    runState.committedMatchesWon = runState.matchesWon || 0;
    runState.committedPointsScored = runState.pointsScored || 0;
    runState.committedLouReedWin = Boolean(runState.beatLouReed);
    if (runState.status !== 'won' && runState.status !== 'lost') {
      saveDoc.revision += 1;
      saveDoc.updatedAt = new Date().toISOString();
      persistSave();
      cloud.scheduleDebouncedSync(() => saveDoc, handleCloudSyncResult);
    }
  }

  flushMatchTelemetry(won ? 'won' : 'lost');
  persistRunSnapshot();
  lastInterstitial = pickInterstitialCard(matchState.rng, runState.matchIndex);

  if (won && (prevMatchIdx === 2 || prevMatchIdx === 5)) {
    charterReviewBanner = prevMatchIdx === 2
      ? 'CHARTER REVIEW IN PROGRESS: ENTERING ACT II: THE RUNNING ORDER'
      : 'CHARTER REVIEW IN PROGRESS: ENTERING ACT III: THE FINALE';
  } else {
    charterReviewBanner = '';
  }

  if (runState.status === 'won' || runState.status === 'lost') {
    const startUnlocked = runState.initialUnlockedPatterns ? new Set(runState.initialUnlockedPatterns) : beforeUnlocked;
    const startRebrand = runState.hadRebrandAtStart !== undefined ? runState.hadRebrandAtStart : hadRebrand;
    const earned = computeRunFeePoints(runState);
    saveDoc.totalEarned += earned;
    saveDoc.revision += 1;
    saveDoc.updatedAt = new Date().toISOString();
    saveDoc.stats.runsPlayed += 1;
    if (runState.status === 'won') saveDoc.stats.runsWon += 1;
    const afterUnlocked = getUnlockedBallPatternIds(saveDoc);
    newlyUnlockedPatterns = afterUnlocked
      .filter((id) => !startUnlocked.has(id))
      .map((id) => BALL_PATTERNS[id].name);
    persistSave();
    cloud.scheduleDebouncedSync(() => saveDoc, handleCloudSyncResult);

    lastRunSummary = {
      won: runState.status === 'won',
      earned,
      matchesWon: runState.matchesWon,
      pointsScored: runState.pointsScored,
      bossesBeaten: runState.bossesBeaten,
      borrowedTimeBonus: runState.borrowedTimeBonus,
      seed: runState.seed,
      unlockedPatterns: [...newlyUnlockedPatterns],
      unlockedSkin: !startRebrand && isRebrandUnlocked(saveDoc),
    };
    diagLog('run', 'end', {
      won: lastRunSummary.won,
      matchesWon: lastRunSummary.matchesWon,
      pointsScored: lastRunSummary.pointsScored,
      earned: lastRunSummary.earned,
      borrowedTimeBonus: lastRunSummary.borrowedTimeBonus,
      unlockedPatterns: lastRunSummary.unlockedPatterns,
    });
    screen = 'run_end';
    renderOverlay();
  } else if (!won) {
    screen = 'match_lost_life';
    renderOverlay();
  } else if (runState.status === 'choose_pickup') {
    screen = 'choose_pickup';
    renderOverlay();
  }
}

function renderCloudBlockHtml() {
  if (!cloud.isConfigured()) {
    return `
      <div class="cloud-row">
        <span class="cloud-status">Google Cloud Save: <strong>Cloud save not set up yet</strong> (local save active)</span>
        <button id="btn-cloud-disabled" type="button" disabled>Cloud save not set up yet</button>
      </div>
    `;
  }
  if (!cloud.isSignedIn()) {
    return `
      <div class="cloud-row">
        <span class="cloud-status">${cloudNotice ? esc(cloudNotice) : 'Optional Google Drive appDataFolder sync (guest mode is fully playable).'}</span>
        <button id="btn-google-signin" type="button">Sign in with Google to save progress</button>
      </div>
    `;
  }
  return `
    <div class="cloud-row">
      <div>
        <strong>Google connected, cloud save on</strong>
        <div class="choice-sub">Saved in a private, hidden folder in your Google Drive. This game cannot see your other files.</div>
        ${cloudNotice ? `<div class="choice-sub">${esc(cloudNotice)}</div>` : ''}
      </div>
      <div class="cloud-actions">
        <button id="btn-google-sync" type="button">Sync Now</button>
        <button id="btn-google-signout" type="button">Sign out</button>
      </div>
    </div>
  `;
}

function wireCloudButtons() {
  const si = document.getElementById('btn-google-signin');
  if (si) {
    si.onclick = async () => {
      const res = await cloud.signInFromClick();
      if (!res.ok) {
        cloudNotice = res.reason;
        renderOverlay();
        return;
      }
      cloudNotice = 'Google connected, cloud save on.';
      const syncRes = await cloud.syncBeforeUpload(saveDoc);
      handleCloudSyncResult(syncRes);
      renderOverlay();
    };
  }
  const syncBtn = document.getElementById('btn-google-sync');
  if (syncBtn) {
    syncBtn.onclick = async () => {
      const syncRes = await cloud.syncBeforeUpload(saveDoc);
      handleCloudSyncResult(syncRes);
      renderOverlay();
    };
  }
  const so = document.getElementById('btn-google-signout');
  if (so) {
    so.onclick = () => {
      cloud.signOut();
      cloudNotice = 'Signed out. Local save active.';
      renderOverlay();
    };
  }
}

// Plain-English meanings for every label and symbol on the match screen.
const GLOSSARY = [
  ['SCORE', 'Tennis points: 0 (love), 15, 30, 40, then game. The dot and * mark who is serving.'],
  ['WIN +2 / WIN BY 2', 'You must lead by two points to win the match.'],
  ['QUICK DEUCE', 'At deuce (40-40) the next point wins, no advantage play.'],
  ['DEUCE / ADVANTAGE', 'Deuce is 40-40. Advantage means one side is a point ahead and can win the next.'],
  ['ACT I / II / III', 'The three stages of a run, three matches each. Bosses close Acts II and III.'],
  ['PDP 101', 'Catalogue number for the current match: act, then match.'],
  ['ANDANTE // 124 BPM', 'The music tempo (ADAGIO, ANDANTE, ALLEGRO, VIVACE, slowest to fastest). BPM is beats per minute. Later tempos make the ball faster. The pips show the tempo step.'],
  ['BAT: WIDTH, SPEED, SPIN, SIGHT', 'Your bat. Width is its size. Speed is how hard it hits. Spin is how much curve you put on the ball. Sight is how strong the depth and floor guides are.'],
  ['BALL', 'The ball skin in play: the red and white Boing Ball by default. Tango 78 and others are skins you can pick in Settings.'],
  ['RALLY: HITS / BEST', 'Hits in this rally, and your best rally so far.'],
  ['EASY / REGULAR MODE', 'Take a Walk is Easy. Waiting for the Man is Regular.'],
  ['RUN LADDER M1 / 9', 'Nine matches in a run. Tick is won, lit box is now. Glasses mark Bono, the Act II boss. The crown marks Lou Reed, the final boss.'],
  ['BALL SPEED', 'The bar shows the ball speed against the fastest the game allows. The top two segments go red.'],
  ['3D SPIN', 'Which way your last hit curved the ball: left, right, up or down, with a strength meter.'],
  ['REAP', 'Click or tap as the ball meets your bat to return it faster. Three in a row within one point sets you ON FIRE.'],
  ['ON FIRE', 'Three timed Reaps in a row inside one point (the count resets every point). Your returns blaze much faster, so the opponent has less time to reach them, until the 5 seconds run out or you mistime a click.'],
  ['RIG', 'Upgrades you have picked up this run. Each chip shows its short code, name and effect (ENG+ bat speed, LIC+ licence fee, CRV+ curve, SHD+ depth cues, 2ND second chance, STK sticky bat).'],
  ['LICENCE FEES', 'Your lives. Each TV is one. Lose them all and the run ends.'],
  ['SEED', 'The code that fixes your run order. The same seed gives the same route.'],
  ['PAD', 'Whether a game controller is connected.'],
];
function renderGlossaryHtml() {
  return `<details class="mechanics-guide hud-glossary"><summary><span>What the screen labels mean</span><span class="mech-sum-tag">GLOSSARY</span></summary>
    <dl class="glossary-list">${GLOSSARY.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('')}</dl></details>`;
}

function renderMechanicsHtml() {
  return `<details class="mechanics-guide"><summary><span>Aiming, spin &amp; controls</span><span class="mech-sum-tag">QUICK GUIDE</span></summary>
    <div class="mech-grid">
      <div class="mech-card">
        <div class="mech-head">
          <span class="mech-ico" aria-hidden="true">${pixelIcon('bat_size')}</span>
          <strong>AIM AT CONTACT</strong>
        </div>
        <ul class="mech-list">
          <li><kbd class="k-dir">L / R</kbd><span>Bat edge angles shot <b>Left / Right</b></span></li>
          <li><kbd class="k-dir">U / D</kbd><span>Top / bottom <b>Lifts / Dips</b> launch</span></li>
          <li><kbd class="k-dir">CTR</kbd><span>Centre returns straight <i>(gravity pulls the ball down; arrows on the walls show it. Bowie flips it up)</i></span></li>
        </ul>
      </div>

      <div class="mech-card">
        <div class="mech-head">
          <span class="mech-ico" aria-hidden="true">${pixelIcon('curve')}</span>
          <strong>SWIPE FOR CURVE</strong>
        </div>
        <ul class="mech-list">
          <li><kbd class="k-dir">SWIPE</kbd><span><b>Move bat at hit</b> to whip speed &amp; bend</span></li>
          <li><kbd class="k-dir">EDGE</kbd><span>Still edge hit adds mild counter-curve</span></li>
          <li><kbd class="k-dir">+35%</kbd><span><b>Curve Master</b> boosts spin per stack</span></li>
        </ul>
      </div>

      <div class="mech-card">
        <div class="mech-head">
          <span class="mech-ico" aria-hidden="true">${pixelIcon('bolt')}</span>
          <strong>REAP &amp; ON FIRE</strong>
        </div>
        <ul class="mech-list">
          <li><kbd class="k-hot">±0.2s</kbd><span><b>Optional:</b> click, or tap the REAP button, as the ball meets your bat when the ring turns gold. <b>Faster return, about +20%</b> (spin and score unchanged)</span></li>
          <li><kbd class="k-hot">3× HIT</kbd><span>Three Reaps in a row <b>in one point</b> light <b>ON FIRE</b>: 5s of flaming, even faster returns (about +60%). The streak resets every point. The opponent plays as normal, but the ball is so fast it struggles to reach it.</span></li>
          <li><kbd class="k-dir">SAFE</kbd><span>A mistimed click only resets your streak. Your return still counts.</span></li>
        </ul>
      </div>

      <div class="mech-card">
        <div class="mech-head">
          <span class="mech-ico" aria-hidden="true">${pixelIcon('sight')}</span>
          <strong>CONTROLS &amp; SCORING</strong>
          <span class="mech-score-pill">TO 4</span>
        </div>
        <ul class="mech-list">
          <li><kbd class="k-ctrl">MOUSE</kbd><span>Direct track · Click serve/lock · <b>Esc</b> pause</span></li>
          <li><kbd class="k-ctrl">TOUCH</kbd><span>Drag bat · Tap (or 2nd finger) serve/reap</span></li>
          <li><kbd class="k-ctrl">KEYS</kbd><span><b>WASD</b> / Arrows + <b>Space</b> · or <b>Gamepad</b></span></li>
          <li><kbd class="k-dir">WIN 2</kbd><span>First to 4 by 2 pts · <b>SPEED</b> ramps each rally</span></li>
        </ul>
      </div>
    </div>
  </details>`;
}
function renderRouteHtml({ open = true, interactive = false } = {}) {
  const vertical = Boolean(narrowRouteMq?.matches);
  const doneMatches = Math.min(9, (runState.matchIndex || 0) + (runState.status === 'choose_pickup' ? 1 : 0));
  const nextIdx = Math.min(8, Math.max(0, runState.status === 'choose_pickup' ? (runState.matchIndex || 0) + 1 : (runState.matchIndex || 0)));
  const actNum = nextIdx < 3 ? 1 : nextIdx < 6 ? 2 : 3;
  const actRoman = actNum === 1 ? 'ACT I' : actNum === 2 ? 'ACT II' : 'ACT III';
  return `<details class="run-route"${open ? ' open' : ''}>
    <summary>
      <span>Run route</span>
      <span class="route-summary-meta">
        <span class="route-summary-act" data-act="${actNum}">${actRoman}</span>
        <span class="route-summary-pill">${doneMatches}/9 cleared</span>
        <span class="route-summary-seed">${esc(runState.seed)}</span>
      </span>
    </summary>
    <div class="route-map-wrap">${renderRouteMapSvg(runState, { vertical, interactive })}</div>
  </details>`;
}

function wireRouteMapInteractions() {
  const wrap = overlay.querySelector('.route-map-wrap');
  if (!wrap) return;
  const setHoverOpp = (oppId) => {
    for (const el of wrap.querySelectorAll('.rm-node-item[data-route-opp]')) {
      el.classList.toggle('is-highlighted', Boolean(oppId && el.dataset.routeOpp === oppId));
    }
    for (const el of wrap.querySelectorAll('.rm-edge[data-route-edge-opp]')) {
      el.classList.toggle('is-highlighted', Boolean(oppId && el.dataset.routeEdgeOpp === oppId));
    }
    for (const btn of overlay.querySelectorAll('.btn-pick-opp')) {
      btn.classList.toggle('route-linked', Boolean(oppId && btn.dataset.opp === oppId));
    }
  };
  for (const btn of overlay.querySelectorAll('.btn-pick-opp')) {
    const id = btn.dataset.opp;
    btn.addEventListener('mouseenter', () => setHoverOpp(id));
    btn.addEventListener('mouseleave', () => setHoverOpp(null));
    btn.addEventListener('focus', () => setHoverOpp(id));
    btn.addEventListener('blur', () => setHoverOpp(null));
  }
  for (const node of wrap.querySelectorAll('.rm-node-item.clickable[data-route-opp]')) {
    const id = node.dataset.routeOpp;
    node.addEventListener('mouseenter', () => setHoverOpp(id));
    node.addEventListener('mouseleave', () => setHoverOpp(null));
    node.addEventListener('click', () => {
      overlay.querySelector(`.btn-pick-opp[data-opp="${id}"]`)?.click();
    });
    node.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        overlay.querySelector(`.btn-pick-opp[data-opp="${id}"]`)?.click();
      }
    });
  }
}

// Title transmission clock: one interval at a time, ticks only while the
// title card is on screen and the tab is visible; each tick reads the clock
// afresh, so returning from a background tab or sleep shows the right time.
let titleClockTimer = null;
function stopTitleClock() {
  if (titleClockTimer) { clearInterval(titleClockTimer); titleClockTimer = null; }
}
function startTitleClock() {
  stopTitleClock();
  const svg = overlay.querySelector('.tx-clock');
  if (!svg) return;
  const hourHand = svg.querySelector('.tx-hour-hand');
  const minuteHand = svg.querySelector('.tx-minute-hand');
  const secondHand = svg.querySelector('.tx-second-hand');
  const tick = () => {
    const now = new Date();
    const s = now.getSeconds() + now.getMilliseconds() / 1000;
    const m = now.getMinutes() + s / 60;
    const h = (now.getHours() % 12) + m / 60;
    hourHand.setAttribute('transform', `rotate(${(h * 30).toFixed(2)} 50 50)`);
    minuteHand.setAttribute('transform', `rotate(${(m * 6).toFixed(2)} 50 50)`);
    secondHand.setAttribute('transform', `rotate(${(s * 6).toFixed(2)} 50 50)`);
  };
  tick();
  titleClockTimer = setInterval(() => { if (!document.hidden) tick(); }, 1000);
}

// ---- Skins -----------------------------------------------------------------------------------
// The default look is the 1988 to 1997 slanted blocks. Beating Lou Reed completes the rebrand and
// unlocks the upright 1997 look; once unlocked it can be chosen from the title card or Settings.
function applySkin() {
  const skin = resolveSkin(getEffectiveSaveDoc());
  document.body.dataset.skin = skin;
  setRenderSkin(skin);
  setRouteSkin(skin);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', skin === 'bbc97' ? '#111111' : '#232a31');
  return skin;
}

function skinPickerHtml(idPrefix, doc = saveDoc) {
  const unlocked = isRebrandUnlocked(doc);
  const active = resolveSkin(doc);
  const cards = Object.values(SKINS).map((sk) => {
    const locked = sk.id === 'bbc97' && !unlocked;
    const sub = locked
      ? 'Locked. Beat Lou Reed, the final boss, to complete the rebrand.'
      : (sk.id === active ? 'In use' : sk.blurb);
    return `<button type="button" class="skin-card ${sk.id === active ? 'sel' : ''} ${locked ? 'locked' : ''}" data-skin="${sk.id}" id="${idPrefix}-${sk.id}" ${locked ? 'disabled' : ''} aria-pressed="${sk.id === active}"><strong>${esc(sk.short)} look</strong><span>${esc(sub)}</span></button>`;
  }).join('');
  return `<div class="skin-row" role="group" aria-label="BBC look">${cards}</div>`;
}

function bindSkinPicker() {
  overlay.querySelectorAll('.skin-card').forEach((btn) => {
    btn.onclick = () => {
      if (btn.disabled) return;
      saveDoc.settings.skin = btn.dataset.skin;
      persistSettingsChange();
      applySkin();
      diagLog('pick', 'skin', { skin: btn.dataset.skin });
      renderOverlay();
    };
  });
}

const SPELLED = ['NIL', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'];
// A Saturday-afternoon results line in the manner of the vidiprinter, built from the player's own record.
function vidiprinterText() {
  const st = saveDoc.stats;
  const spell = (n) => (n >= 7 && n <= 10 ? ` (${SPELLED[n]})` : '');
  return `FULL TIME: BIRT ${st.runsWon}${spell(st.runsWon)} LICENCE REVOKED ${Math.max(0, st.runsPlayed - st.runsWon)}${spell(Math.max(0, st.runsPlayed - st.runsWon))}   LOU REED BEATEN ${st.louReedWins}`;
}

function renderOverlay() {
  applySkin();
  stopTitleClock();
  const resetOverlayScroll = overlay.classList.contains('hidden') || lastOverlayScreen !== screen;
  if (lastOverlayScreen !== screen) overlayNavActive = false;
  lastOverlayScreen = screen;
  // Do not cut off the end-of-match call and commentary when the next screen appears.
  if (['paused', 'settings', 'conflict'].includes(screen)) scoreAnnouncer.cancel();
  updateHud();
  choiceLocked = false;
  document.body.classList.toggle('in-match', screen === 'playing');
  if (screen === 'playing') {
    overlay.classList.add('hidden');
    return;
  }
  overlay.classList.remove('hidden');
  overlayFocusIdx = 0;

  if (screen === 'title') {
    const unspent = computeUnspentPoints(saveDoc);
    const resumableRun = loadRunSnapshot();
    overlay.innerHTML = `
      <div class="card title-card">
        <div class="title-sleeve">
          <div class="sleeve-main">
            <div class="sleeve-kicker">
              <span class="fac-cat">PDP 001</span>
              <span class="sleeve-meta bbc-kicker-mark">
                <span class="bbc-blocks" aria-hidden="true"><b>B</b><b>B</b><b>C</b></span>
                <span class="room-ten-word">ROOM TEN</span>
              </span>
            </div>
            <h1><span>Perfect</span> <span>Day</span> <span>Pong</span></h1>
            <p class="title-persona-lead">
              <span class="lead-you">You are John Birt</span>
              <span class="lead-quest">Your quest: rebrand the BBC</span>
            </p>
            <p class="title-standfirst">Beat nine performers from the 1997 BBC <em>Perfect Day</em> video at tennis-scored 3D Pong, from Sheona White to Elton John. Beat Lou Reed last and the new look goes on air.</p>
          </div>
          <div class="sleeve-side">
            <div class="ident-frame">
              <img class="birt-portrait" src="${BIRT_PORTRAIT_SRC}" width="112" height="112" alt="Pixel-art portrait of John Birt, BBC Director-General, 1997" />
              <span class="ident-cap">DG · J. BIRT</span>
            </div>
            <div class="ident-frame">
              <svg class="tx-clock" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
                <circle cx="50" cy="50" r="48" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-opacity="0.35" stroke-width="0.8"/>
                <g stroke="currentColor" stroke-width="1.7" stroke-linecap="butt" fill="currentColor">
                  <line x1="50.00" y1="12.50" x2="50.00" y2="5.50"/>
                  <circle cx="71.20" cy="13.28" r="1.5" stroke="none"/>
                  <line x1="82.48" y1="31.25" x2="88.54" y2="27.75"/>
                  <circle cx="92.40" cy="50.00" r="1.5" stroke="none"/>
                  <line x1="82.48" y1="68.75" x2="88.54" y2="72.25"/>
                  <circle cx="71.20" cy="86.72" r="1.5" stroke="none"/>
                  <line x1="50.00" y1="87.50" x2="50.00" y2="94.50"/>
                  <circle cx="28.80" cy="86.72" r="1.5" stroke="none"/>
                  <line x1="17.52" y1="68.75" x2="11.46" y2="72.25"/>
                  <circle cx="7.60" cy="50.00" r="1.5" stroke="none"/>
                  <line x1="17.52" y1="31.25" x2="11.46" y2="27.75"/>
                  <circle cx="28.80" cy="13.28" r="1.5" stroke="none"/>
                </g>
                <line class="tx-hour-hand" x1="50" y1="53" x2="50" y2="22" stroke="currentColor" stroke-width="1.7" stroke-linecap="butt"/>
                <line class="tx-minute-hand" x1="50" y1="53" x2="50" y2="6" stroke="currentColor" stroke-width="1.4" stroke-linecap="butt"/>
                <line class="tx-accent-stroke tx-second-hand" x1="50" y1="57" x2="50" y2="12" stroke-width="0.9" stroke-linecap="butt"/>
                <circle cx="50" cy="50" r="3.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.3"/>
              </svg>
              <span class="ident-cap">LIVE · 1997</span>
            </div>
          </div>
        </div>
        <div class="stat-strip">
          <span>FEE POINTS: ${unspent}</span>
          <span>RUNS: ${saveDoc.stats.runsPlayed}</span>
          <span>WINS: ${saveDoc.stats.runsWon}</span>
          <span>LOU REED BEATEN: ${saveDoc.stats.louReedWins}</span>
        </div>
        <div class="mode-row" role="group" aria-label="Difficulty">
          ${Object.values(DIFFICULTY_MODES).map(d => `<button type="button" class="mode-card ${saveDoc.settings.difficulty === d.id ? 'sel' : ''}" data-mode="${d.id}" aria-pressed="${saveDoc.settings.difficulty === d.id}"><strong><span>${d.label}</span><i class="mode-check" aria-hidden="true">${SVG_ICONS.check}</i></strong><span>${d.plain} · ${d.blurb}</span></button>`).join('')}
        </div>
        <div class="btn-row">
          ${resumableRun
            ? `<button class="primary" id="btn-continue-run" type="button">Continue Run (Match ${resumableRun.matchIndex + 1} / 9 · ${resumableRun.lives} licence fee${resumableRun.lives === 1 ? '' : 's'} left)</button>
               <button id="btn-new-run" type="button">Start New Run</button>`
            : `<button class="primary" id="btn-new-run" type="button">Start New Run <span class="kbd-hint">(Enter / A)</span></button>`}
          <button id="btn-upgrades" type="button">Licence Fee Review (${unspent} pts)</button>
          <button id="btn-open-settings" type="button">Settings &amp; Save</button>
        </div>
        <div class="vidiprinter" aria-hidden="true"><span class="vp-tag">VIDIPRINTER</span><span class="vp-line">${esc(vidiprinterText())}</span></div>
        <div class="skin-title-wrap"><span class="skin-label">THE BBC LOOK FOR THE NEXT RUN</span>${skinPickerHtml('title-skin')}</div>
        <div class="interstitial-box">${renderCardHtml(lastInterstitial)}</div>
        ${renderCloudBlockHtml()}
        <p class="note-line">Pair a Bluetooth controller with your device first, then press any button so the browser sees it.</p>
        <p class="note-line">Headphones (HRTF) or Dolby Atmos / Spatial Surround recommended for 3D spatial ball &amp; impact cues.</p>
        ${renderMechanicsHtml()}${renderGlossaryHtml()}
      </div>
    `;
    wireCloudButtons();
    startTitleClock();
    for (const btn of document.querySelectorAll('.mode-card')) {
      btn.onclick = () => {
        saveDoc.settings.difficulty = btn.dataset.mode;
        persistSave();
        for (const b of document.querySelectorAll('.mode-card')) {
          const sel = b.dataset.mode === btn.dataset.mode;
          b.classList.toggle('sel', sel);
          b.setAttribute('aria-pressed', String(sel));
        }
      };
    }
    document.getElementById('btn-new-run').onclick = () => {
      audio.unlockFromGesture();
      scoreAnnouncer.unlock();
      startNewRun();
    };
    const btnContinue = document.getElementById('btn-continue-run');
    if (btnContinue) {
      btnContinue.onclick = () => resumeSavedRun();
    }
    document.getElementById('btn-upgrades').onclick = () => {
      screen = 'upgrades';
      renderOverlay();
    };
    bindSkinPicker();
    document.getElementById('btn-open-settings').onclick = () => {
      prevScreenBeforeSettings = 'title';
      resetConfirmPending = false;
      saveNotice = '';
      screen = 'settings';
      renderOverlay();
    };
  } else if (screen === 'upgrades') {
    const unspent = computeUnspentPoints(saveDoc);
    const rowsHtml = Object.values(UPGRADES).map((u) => {
      const lvl = saveDoc.upgradeLevels[u.id] || 0;
      const maxed = lvl >= u.maxLevel;
      const cost = maxed ? null : u.costs[lvl];
      const canBuy = !maxed && unspent >= cost;
      return `
        <div class="upgrade-row">
          <div>
            <strong>${u.name}<span class="lvl">LV ${lvl}/${u.maxLevel}</span></strong>
            <div class="choice-sub">${u.desc}</div>
          </div>
          <button class="btn-buy-upgrade ${canBuy ? 'primary' : ''}" data-up="${u.id}" ${maxed ? 'disabled' : ''}>
            ${maxed ? 'MAXED' : `BUY (${cost})`}
          </button>
        </div>
      `;
    }).join('');

    overlay.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="fac-cat">CHARTER</span>
            <h2>Your Licence Fee at Work</h2>
          </div>
          <span class="card-meta gold">UNSPENT: ${unspent} PTS</span>
        </div>
        ${rowsHtml}
        <div class="btn-row">
          <button class="primary" id="btn-up-back" type="button">Back to Title</button>
        </div>
        ${shopNotice ? `<p class="note-line">${esc(shopNotice)}</p>` : ''}
      </div>
    `;
    for (const btn of overlay.querySelectorAll('.btn-buy-upgrade')) {
      btn.onclick = () => {
        const res = purchaseUpgrade(saveDoc, btn.dataset.up);
        if (res.ok) {
          saveDoc = res.save;
          persistSave();
          cloud.scheduleDebouncedSync(() => saveDoc, handleCloudSyncResult);
          diagLog('pick', 'upgrade', { id: btn.dataset.up, level: saveDoc.upgradeLevels[btn.dataset.up] });
          audio.playUiBeep(740, 0.06);
          shopNotice = '';
          renderOverlay();
        } else {
          shopNotice = `${res.reason || 'Cannot purchase that upgrade'}. You have ${computeUnspentPoints(saveDoc)} unspent pts.`;
          audio.playUiBeep(220, 0.09);
          renderOverlay();
        }
      };
    }
    document.getElementById('btn-up-back').onclick = () => {
      shopNotice = '';
      screen = 'title';
      renderOverlay();
    };
  } else if (screen === 'choose_opponent' && runState) {
    const actDef = ACTS[Math.min(2, Math.floor(runState.matchIndex / 3))];
    const choicesHtml = runState.offeredOpponents.map((id) => {
      const opp = OPPONENTS[id];
      return `
        <button class="choice-card btn-pick-opp" data-opp="${id}" type="button">
          <img class="opp-portrait" src="${OPPONENT_PORTRAITS[id] || ''}" width="96" height="96" alt="Pixel-art portrait of ${opp.name}" loading="lazy" />
          <div class="choice-title">${opp.name}</div>
          <div class="choice-sub">${opp.vibe}</div>
          <div class="choice-cta">SELECT OPPONENT →</div>
        </button>
      `;
    }).join('');

    overlay.innerHTML = `
      <div class="card">
        ${charterReviewBanner ? `<div class="charter-bar">${charterReviewBanner}</div>` : ''}
        <div class="card-header">
          <div>
            <span class="fac-cat">${actDef.prefix}0${runState.matchIndex + 1}</span>
            <h2>${actDef.title}</h2>
          </div>
          <span class="card-meta">MATCH ${runState.matchIndex + 1} / 9</span>
        </div>
        <div class="interstitial-box">${renderCardHtml(lastInterstitial)}</div>
        <p class="pick-lead">Select the next artist on the running order.</p>
        <div class="choice-grid">${choicesHtml}</div>
        ${renderRouteHtml({ open: true, interactive: true })}
        ${renderMechanicsHtml()}${renderGlossaryHtml()}
      </div>
    `;
    for (const btn of overlay.querySelectorAll('.btn-pick-opp')) {
      btn.onclick = () => {
        if (choiceLocked) return;
        choiceLocked = true;
        audio.unlockFromGesture();
        scoreAnnouncer.unlock();
        diagLog('pick', 'opponent', { match: runState.matchIndex + 1, offered: runState.offeredOpponents, picked: btn.dataset.opp });
        pickOpponent(runState, btn.dataset.opp);
        persistRunSnapshot();
        beginCurrentMatch();
      };
    }
    wireRouteMapInteractions();
  } else if (screen === 'choose_pickup' && runState) {
    const choicesHtml = runState.offeredPickups.map((id) => {
      const p = PICKUPS[id];
      const ui = PICKUP_UI[id];
      const cur = id === 'extra_life' ? runState.lives : (runState.pickups[id] || 0);
      return `
        <button class="choice-card btn-pick-up" data-pickup="${id}" type="button">
          ${ui?.svg ? `<span class="choice-ico" aria-hidden="true">${ui.svg}</span>` : ''}
          <div class="choice-title">${p.name}</div>
          <div class="choice-sub">${p.desc}</div>
          <div class="choice-cta">
            ${id === 'extra_life' ? `LICENCE FEES: ${cur}/${runState.maxLives}` : `OWNED: ${cur}/${p.maxStacks}`}
          </div>
        </button>
      `;
    }).join('');

    overlay.innerHTML = `
      <div class="card">
        ${charterReviewBanner ? `<div class="charter-bar">${charterReviewBanner}</div>` : ''}
        <div class="card-header">
          <div>
            <span class="fac-cat">PICKUP</span>
            <h2>Charter Review: Commission</h2>
          </div>
          <span class="card-meta">MATCH ${runState.matchIndex + 1} WON</span>
        </div>
        <div class="interstitial-box">${renderCardHtml(lastInterstitial)}</div>
        <div class="choice-grid">${choicesHtml}</div>
        ${renderRouteHtml({ open: true, interactive: false })}
      </div>
    `;
    for (const btn of overlay.querySelectorAll('.btn-pick-up')) {
      btn.onclick = () => {
        if (choiceLocked) return;
        choiceLocked = true;
        diagLog('pick', 'pickup', { match: runState.matchIndex + 1, offered: runState.offeredPickups, picked: btn.dataset.pickup });
        choosePickup(runState, btn.dataset.pickup);
        persistRunSnapshot();
        audio.playUiBeep(820, 0.07);
        if (runState.status === 'playing') {
          beginCurrentMatch();
        } else {
          screen = 'choose_opponent';
          renderOverlay();
        }
      };
    }
  } else if (screen === 'match_lost_life' && runState) {
    const opp = OPPONENTS[runState.currentOpponentId];
    overlay.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="fac-cat alert">-1 LICENCE FEE</span>
            <h2>Licence Lapsed</h2>
          </div>
          <span class="card-meta">${runState.lives} LEFT</span>
        </div>
        <p>Match lost to ${opp.name}. ${runState.lives} licence fee${runState.lives === 1 ? '' : 's'} remaining. Replaying same fixture.</p>
        <div class="interstitial-box">${renderCardHtml(lastInterstitial)}</div>
        <div class="btn-row">
          <button class="primary" id="btn-retry-opp" type="button">Replay ${opp.name}</button>
          <button id="btn-lost-menu" type="button">Return to Main Menu</button>
        </div>
        ${renderRouteHtml({ open: false, interactive: false })}
      </div>
    `;
    document.getElementById('btn-retry-opp').onclick = () => beginCurrentMatch();
    document.getElementById('btn-lost-menu').onclick = () => {
      persistRunSnapshot();
      scoreAnnouncer.cancel();
      runState = null;
      matchState = null;
      screen = 'title';
      syncAudioTrack();
      renderOverlay();
    };
  } else if (screen === 'run_end' && lastRunSummary) {
    const s = lastRunSummary;
    const skinBanner = s.unlockedSkin
      ? `<div class="charter-bar rebrand-bar"><strong>REBRAND COMPLETE: THE 1997 LOOK IS UNLOCKED</strong><span>Lou Reed is beaten and the new identity goes on air. Choose it on the title card or in Settings for your next run.</span><button type="button" id="btn-wear-97">Wear the 1997 look now</button></div>`
      : '';
    const unlockBanner = skinBanner + (s.unlockedPatterns && s.unlockedPatterns.length > 0
      ? `<div class="charter-bar">NEW BALL PATTERN UNLOCKED: ${esc(s.unlockedPatterns.join(', '))} - select in Settings</div>`
      : '');
    overlay.innerHTML = `
      <div class="card">
        ${unlockBanner}
        <div class="card-header">
          <div>
            <span class="fac-cat ${s.won ? '' : 'alert'}">${s.won ? 'TRANSMISSION COMPLETE' : 'OFF AIR'}</span>
            <h1>${s.won ? 'The BBC Has a New Look, Mr Birt' : 'Licence Revoked'}</h1>
          </div>
          <span class="card-meta gold">+${s.earned} FEE PTS</span>
        </div>
        <p>${s.won
          ? 'Lou Reed is beaten and the rebrand is done. Every musical taste was catered for, thanks to the unique way the BBC is funded by you.'
          : 'No licence fees left, so the rebrand is on hold. Visit the Licence Fee Review, then try again.'}</p>
        <div class="stat-strip">
          <span>SEED: ${s.seed}</span>
          <span>MATCHES WON: ${s.matchesWon}/9</span>
          <span>POINTS: ${s.pointsScored}</span>
          <span>BOSSES: ${s.bossesBeaten}</span>
          ${s.borrowedTimeBonus ? `<span>BORROWED TIME BONUS: +${s.borrowedTimeBonus}</span>` : ''}
        </div>
        <div class="btn-row">
          <button class="primary" id="btn-run-again" type="button">New Run</button>
          <button id="btn-run-upgrades" type="button">Licence Fee Review</button>
          <button id="btn-run-title" type="button">Title Card</button>
        </div>
      </div>
    `;
    const wear97 = document.getElementById('btn-wear-97');
    if (wear97) wear97.onclick = () => { saveDoc.settings.skin = 'bbc97'; persistSettingsChange(); applySkin(); renderOverlay(); };
    document.getElementById('btn-run-again').onclick = () => startNewRun();
    document.getElementById('btn-run-upgrades').onclick = () => {
      runState = null;
      matchState = null;
      screen = 'upgrades';
      renderOverlay();
    };
    document.getElementById('btn-run-title').onclick = () => {
      runState = null;
      matchState = null;
      screen = 'title';
      renderOverlay();
    };
  } else if (screen === 'paused') {
    overlay.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="fac-cat">STAND BY</span>
            <h2>Transmission Paused</h2>
          </div>
          ${runState ? `<span class="card-meta">MATCH ${runState.matchIndex + 1} / 9</span>` : ''}
        </div>
        <p>The BBC apologises for the temporary interruption to this rally.</p>
        <div class="btn-row">
          <button class="primary" id="btn-resume" type="button">Resume</button>
          <button id="btn-pause-settings" type="button">Settings &amp; Save</button>
          <button class="danger" id="btn-quit-title" type="button">Abandon Run</button>
        </div>
      </div>
    `;
    document.getElementById('btn-resume').onclick = () => resumeMatch('button');
    document.getElementById('btn-pause-settings').onclick = () => {
      prevScreenBeforeSettings = 'paused';
      resetConfirmPending = false;
      saveNotice = '';
      screen = 'settings';
      renderOverlay();
    };
    document.getElementById('btn-quit-title').onclick = () => {
      flushMatchTelemetry('abandoned');
      diagLog('run', 'abandoned', runState ? { match: runState.matchIndex + 1, lives: runState.lives } : undefined);
      runState = null;
      matchState = null;
      clearRunSnapshot();
      screen = 'title';
      syncAudioTrack();
      renderOverlay();
    };
  } else if (screen === 'conflict' && pendingConflict) {
    const loc = pendingConflict.localSave;
    const rem = pendingConflict.remoteSave;
    const isInitial = pendingConflict.conflictReason === 'no_baseline';
    const sumLvls = (u) => Object.values(u || {}).reduce((a, b) => a + b, 0);
    overlay.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="fac-cat ${isInitial ? '' : 'alert'}">${isInitial ? 'FIRST SYNC' : 'CONFLICT'}</span>
            <h2>${isInitial ? 'Choose Your Active Save' : 'Cloud Save Conflict'}</h2>
          </div>
          <span class="card-meta">GOOGLE DRIVE</span>
        </div>
        <p>${isInitial
          ? 'A save already exists in Google Drive, and this device has no previous sync history with it. Choose which version becomes active (neither is merged; the other is kept as a backup).'
          : 'Both this device and Google Drive changed since your last sync. Choose which version becomes active (neither is merged; the replaced one is kept as a backup).'}</p>
        <div class="conflict-grid">
          <div class="conflict-col">
            <strong>THIS DEVICE</strong><br/>
            Total Earned: ${loc.totalEarned} pts<br/>
            Upgrade Levels: ${sumLvls(loc.upgradeLevels)}<br/>
            Runs Played: ${loc.stats?.runsPlayed ?? 0}<br/>
            Updated: ${loc.updatedAt}
          </div>
          <div class="conflict-col">
            <strong>GOOGLE CLOUD SAVE</strong><br/>
            Total Earned: ${rem.totalEarned} pts<br/>
            Upgrade Levels: ${sumLvls(rem.upgradeLevels)}<br/>
            Runs Played: ${rem.stats?.runsPlayed ?? 0}<br/>
            Updated: ${rem.updatedAt}
          </div>
        </div>
        <div class="btn-row">
          <button class="primary" id="btn-use-cloud" type="button">Use cloud save (this device backed up)</button>
          <button id="btn-use-local" type="button">Use this device's save (cloud backed up)</button>
          <button id="btn-decide-later" type="button">Decide later (play locally)</button>
          <button id="btn-dl-local-bak" type="button">Download device backup</button>
          <button id="btn-dl-cloud-bak" type="button">Download cloud backup</button>
        </div>
      </div>
    `;
    document.getElementById('btn-use-cloud').onclick = async () => {
      saveDoc = await cloud.resolveUseCloud(pendingConflict);
      persistSave();
      audio.applyVolumes();
      pendingConflict = null;
      cloudNotice = 'Cloud save is now active; device save backed up.';
      screen = 'title';
      renderOverlay();
    };
    document.getElementById('btn-use-local').onclick = async () => {
      await cloud.resolveUseLocal(pendingConflict);
      pendingConflict = null;
      cloudNotice = 'Device save is now active; cloud save backed up locally.';
      screen = 'title';
      renderOverlay();
    };
    document.getElementById('btn-decide-later').onclick = () => {
      pendingConflict = null;
      cloudNotice = 'Conflict deferred; playing locally.';
      screen = 'title';
      renderOverlay();
    };
    document.getElementById('btn-dl-local-bak').onclick = () => {
      triggerDownload('pdp-device-backup.json', exportSaveJson(loc));
    };
    document.getElementById('btn-dl-cloud-bak').onclick = () => {
      triggerDownload('pdp-cloud-backup.json', exportSaveJson(rem));
    };
  } else if (screen === 'settings') {
    const st = saveDoc.settings;
    const effSave = getEffectiveSaveDoc();
    const dc = diagCounts();
    const activePatternId = resolveActiveBallPattern(effSave);
    const activePatternDef = BALL_PATTERNS[activePatternId];
    const patternButtonsHtml = BALL_PATTERN_LIST.map((p) => {
      const prog = getBallPatternProgress(p.id, effSave);
      const active = p.id === activePatternId;
      return `
        <button type="button" class="pattern-btn ${active ? 'active' : ''} ${prog.unlocked ? '' : 'locked'}" data-pattern="${p.id}" ${prog.unlocked ? '' : 'disabled'} aria-pressed="${active}">
          <span class="pattern-name">${esc(p.name)}</span>
          <span class="pattern-meta">${prog.unlocked ? (active ? 'SELECTED' : esc(p.requirementText)) : `LOCKED · ${esc(p.requirementText)} (${esc(prog.progressText)})`}</span>
        </button>
      `;
    }).join('');
    overlay.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="fac-cat">PDP CFG</span>
            <h2>Engineering, Audio &amp; Save Data</h2>
          </div>
          <span class="card-meta">ROOM TEN</span>
        </div>
        <div class="stat-strip" id="settings-career-stats">
          <span>RUNS: ${effSave.stats.runsPlayed}</span>
          <span>MATCHES WON: ${effSave.stats.matchesWon}</span>
          <span>POINTS: ${effSave.stats.pointsScored}</span>
          <span>LOU REED BEATEN: ${effSave.stats.louReedWins}</span>
        </div>
        <div class="setting-row">
          <label for="set-sens">Mouse Sensitivity (<span id="val-sens">${st.mouseSensitivity.toFixed(2)}</span>)</label>
          <input id="set-sens" type="range" min="0.4" max="2.2" step="0.05" value="${st.mouseSensitivity}" />
        </div>
        <div class="setting-row">
          <label for="set-spatial">Spatial Audio</label>
          <select id="set-spatial">
            <option value="hrtf" ${st.spatialMode === 'hrtf' ? 'selected' : ''}>Headphones (HRTF)</option>
            <option value="speakers" ${st.spatialMode === 'speakers' ? 'selected' : ''}>Stereo Speakers</option>
            <option value="atmos" ${st.spatialMode === 'atmos' ? 'selected' : ''}>Dolby Atmos / Spatial Surround</option>
          </select>
        </div>
        <p class="note-line" id="spatial-status">${esc(audio.getSpatialStatus())}</p>
        <div class="setting-row">
          <label for="set-announcer">Robotic score voice and commentary</label>
          <input id="set-announcer" type="checkbox" ${st.announcerEnabled !== false ? 'checked' : ''} />
        </div>
        <p class="note-line" id="voice-status">${scoreAnnouncer.status()}</p>
        <div class="setting-row">
          <button type="button" id="btn-test-voice">Hear the announcer</button>
        </div>
        <div class="setting-row">
          <label for="set-qd">Quick Deuce (3rd deuce decides)</label>
          <input id="set-qd" type="checkbox" ${st.quickDeuce ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="set-master">Master Volume</label>
          <input id="set-master" type="range" min="0" max="1" step="0.05" value="${st.masterVolume}" />
        </div>
        <div class="setting-row">
          <label for="set-music">Music Volume</label>
          <input id="set-music" type="range" min="0" max="1" step="0.05" value="${st.musicVolume}" />
        </div>
        <div class="setting-row">
          <label for="set-sfx">SFX Volume</label>
          <input id="set-sfx" type="range" min="0" max="1" step="0.05" value="${st.sfxVolume}" />
        </div>
        <div class="pattern-section">
          <div class="pattern-head">
            <canvas id="ball-pattern-preview" width="64" height="64" aria-hidden="true"></canvas>
            <div>
              <div class="pattern-title">Ball Pattern: <span id="pattern-active-name">${esc(activePatternDef.name)}</span></div>
              <div class="choice-sub" id="pattern-active-blurb">${esc(activePatternDef.blurb)}</div>
            </div>
          </div>
          <div class="pattern-grid" role="group" aria-label="Ball Pattern">${patternButtonsHtml}</div>
        </div>
        <div class="pattern-section skin-section">
          <div class="pattern-title">BBC Look</div>
          <div class="choice-sub">The 1988 slanted look is the default. Beating Lou Reed completes the rebrand and unlocks the 1997 look for future runs.</div>
          ${skinPickerHtml('set-skin', effSave)}
        </div>
        ${renderCloudBlockHtml()}
        <p class="note-line">On-device telemetry ready to export: ${dc.matches} match${dc.matches === 1 ? '' : 'es'}, ${dc.recent} recent event${dc.recent === 1 ? '' : 's'}, ${dc.errors} error${dc.errors === 1 ? '' : 's'} (nothing uploaded).</p>
        <div class="btn-row">
          <button id="btn-export-save" type="button">Export Save (.json)</button>
          <button id="btn-export-diag" type="button">Export Diagnostics (.json)</button>
          <button id="btn-import-save" type="button">Import Save (.json)</button>
          <input id="file-import-save" type="file" accept=".json,application/json" class="hidden" />
          <button class="${resetConfirmPending ? 'danger danger-confirm' : 'danger'}" id="btn-reset-save" type="button">${resetConfirmPending ? 'Click Again to Confirm Reset' : 'Reset Progress'}</button>
          <button class="primary" id="btn-settings-back" type="button">Done</button>
        </div>
        ${saveNotice ? `<p class="note-line">${esc(saveNotice)}</p>` : ''}
      </div>
    `;
    wireCloudButtons();
    for (const pBtn of overlay.querySelectorAll('.pattern-btn:not([disabled])')) {
      pBtn.onclick = () => {
        const pid = pBtn.dataset.pattern;
        st.ballPattern = pid;
        st.ballPatternChosen = true;
        persistSettingsChange();
        audio.playUiBeep(760, 0.05);
        for (const b of overlay.querySelectorAll('.pattern-btn')) {
          const isSel = b.dataset.pattern === pid;
          b.classList.toggle('active', isSel);
          b.setAttribute('aria-pressed', String(isSel));
          const def = BALL_PATTERNS[b.dataset.pattern];
          const metaEl = b.querySelector('.pattern-meta');
          if (metaEl && !b.disabled && def) {
            metaEl.textContent = isSel ? 'SELECTED' : def.requirementText;
          }
        }
        const def = BALL_PATTERNS[pid];
        if (def) {
          document.getElementById('pattern-active-name').textContent = def.name;
          document.getElementById('pattern-active-blurb').textContent = def.blurb;
        }
      };
    }
    bindSkinPicker();
    document.getElementById('set-sens').oninput = (e) => {
      st.mouseSensitivity = parseFloat(e.target.value);
      document.getElementById('val-sens').textContent = st.mouseSensitivity.toFixed(2);
      persistSettingsChange();
    };
    document.getElementById('set-spatial').onchange = (e) => {
      st.spatialMode = e.target.value;
      audio.applySpatialMode();
      const spEl = document.getElementById('spatial-status');
      if (spEl) spEl.textContent = audio.getSpatialStatus();
      persistSettingsChange();
    };
    document.getElementById('set-announcer').onchange = (e) => {
      st.announcerEnabled = e.target.checked;
      scoreAnnouncer.cancel();
      persistSettingsChange();
    };
    document.getElementById('btn-test-voice').onclick = () => {
      audio.unlockFromGesture();
      scoreAnnouncer.unlock();
      const said = scoreAnnouncer.say('Fifteen love. Birt to serve.');
      const info = scoreAnnouncer.voiceInfo();
      setTimeout(() => { const v = document.getElementById('voice-status'); if (v && said) v.textContent += ' ' + scoreAnnouncer.status().replace(/^.*?Voice:/, 'Voice:'); }, 1200);
      diagLog('voice', said ? 'test-spoken' : 'test-silent', { voice: info ? `${info.name} ${info.lang} ${info.local ? 'local' : 'online'}` : 'none' });
      const el = document.getElementById('voice-status');
      if (el) {
        el.textContent = said
          ? `Playing now${info ? ` (${info.name || info.lang}, ${info.local ? 'on-device' : 'online'} voice)` : ''}. If you hear nothing, check the device volume and silent switch.`
          : (st.announcerEnabled === false ? 'The voice is switched off above.' : audio.isMuted() ? 'Sound is muted. Unmute it first.' : scoreAnnouncer.status());
      }
    };
    document.getElementById('set-qd').onchange = (e) => {
      st.quickDeuce = e.target.checked;
      persistSettingsChange();
    };
    document.getElementById('set-master').oninput = (e) => {
      st.masterVolume = parseFloat(e.target.value);
      audio.applyVolumes();
      persistSettingsChange();
    };
    document.getElementById('set-music').oninput = (e) => {
      st.musicVolume = parseFloat(e.target.value);
      audio.applyVolumes();
      persistSettingsChange();
    };
    document.getElementById('set-sfx').oninput = (e) => {
      st.sfxVolume = parseFloat(e.target.value);
      audio.applyVolumes();
      persistSettingsChange();
    };
    document.getElementById('btn-export-save').onclick = () => {
      triggerDownload('perfect-day-pong-save.json', exportSaveJson(saveDoc));
      saveNotice = 'Exported save file.';
      renderOverlay();
    };
    document.getElementById('btn-export-diag').onclick = () => {
      diagLog('ui', 'exportDiagnostics', diagCounts());
      triggerDownload('perfect-day-pong-diagnostics.json', exportDiagnosticsJson('0.2.0'));
      saveNotice = 'Exported diagnostics (on-device log only; nothing was uploaded).';
      renderOverlay();
    };
    const fileInput = document.getElementById('file-import-save');
    document.getElementById('btn-import-save').onclick = () => fileInput.click();
    fileInput.onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 256 * 1024) {
        saveNotice = 'Import rejected: file exceeds 256 KB limit.';
        renderOverlay();
        return;
      }
      const txt = await f.text();
      const res = validateImportedText(txt, saveDoc);
      if (!res.ok || !res.save) {
        saveNotice = `Import rejected: ${res.reason}. Existing save unchanged.`;
        renderOverlay();
        return;
      }
      flushMatchTelemetry('abandoned');
      saveDoc = res.save;
      persistSave();
      audio.applyVolumes();
      runState = null;
      matchState = null;
      clearRunSnapshot();
      saveNotice = 'Save imported (previous save backed up). Any interrupted run was cleared.';
      renderOverlay();
    };
    document.getElementById('btn-reset-save').onclick = () => {
      if (!resetConfirmPending) {
        resetConfirmPending = true;
        saveNotice = 'Click Reset Progress a second time to confirm (a backup will be kept).';
        renderOverlay();
      } else {
        flushMatchTelemetry('abandoned');
        resetConfirmPending = false;
        saveDoc = resetProgress(saveDoc);
        runState = null;
        matchState = null;
        clearRunSnapshot();
        saveNotice = 'Progress reset (previous save backed up locally).';
        renderOverlay();
      }
    };
    document.getElementById('btn-settings-back').onclick = () => closeSettings();
  }
  if (resetOverlayScroll && !isPickScreen()) {
    const primaryIdx = getOverlayButtons().findIndex((b) => b.classList.contains('primary'));
    if (primaryIdx !== -1) overlayFocusIdx = primaryIdx;
  }
  syncOverlayFocus();
  // Reset only on a screen transition, not on same-screen feedback refreshes.
  if (resetOverlayScroll) overlay.scrollTop = 0;
}

const FIXED_DT = 1 / 120;
let accumulator = 0;
let lastTime = performance.now();

function pauseMatch(via = 'unknown') {
  if (screen !== 'playing') return;
  screen = 'paused';
  accumulator = 0;
  if (matchState?.telemetry) matchState.telemetry.pauses += 1;
  input.exitPointerLock();
  syncAudioTrack();
  diagLog('ui', 'pause', { via });
  renderOverlay();
}

function resumeMatch(via = 'unknown') {
  if (screen !== 'paused') return;
  screen = 'playing';
  accumulator = 0;
  lastTime = performance.now();
  syncAudioTrack();
  diagLog('ui', 'resume', { via });
  renderOverlay();
}

function closeSettings() {
  resetConfirmPending = false;
  screen = prevScreenBeforeSettings;
  syncAudioTrack();
  renderOverlay();
}

function closeUpgrades() {
  shopNotice = '';
  screen = 'title';
  renderOverlay();
}

input.on('gesture', () => { audio.unlockFromGesture(); });
input.on('mute', () => {
  audio.toggleMute();
  scoreAnnouncer.cancel();
  updateHud();
});
input.on('pause', () => {
  if (screen === 'playing') {
    pauseMatch('key_or_pad');
  } else if (screen === 'paused') {
    resumeMatch('key_or_pad');
  }
});
input.on('escape', () => {
  if (Date.now() - lastPointerUnlockPauseAt < 180) return;
  if (screen === 'playing') {
    pauseMatch('escape');
  } else if (screen === 'paused') {
    resumeMatch('escape');
  } else if (screen === 'settings') {
    closeSettings();
  } else if (screen === 'upgrades') {
    closeUpgrades();
  }
});
input.on('pointerUnlock', () => {
  if (screen === 'playing') {
    lastPointerUnlockPauseAt = Date.now();
    if (matchState?.telemetry) matchState.telemetry.pointerLock.unlockedMidPlay += 1;
    pauseMatch('pointer_unlock');
  }
});
input.on('pointerLock', (ev) => {
  if (ev?.locked && matchState?.telemetry) {
    matchState.telemetry.pointerLock.acquired += 1;
  }
});
input.on('padDisconnect', () => {
  if (screen === 'playing') {
    pauseMatch('pad_disconnect');
  }
});
function releaseStickyBall(m) {
  m.stickyTimer = 0;
  const inVx = m.ball.vx, inVy = m.ball.vy, inVz = m.ball.vz;
  m.ball.vx += m.playerPaddle.vx * 0.4;
  m.ball.vy += m.playerPaddle.vy * 0.3;
  if (Math.hypot(m.playerPaddle.vx || 0, m.playerPaddle.vy || 0) > 0.2) {
    applySphereContactImpulse(
      m.ball,
      inVx, inVy, inVz,
      m.ball.vx, m.ball.vy, m.ball.vz,
      0, 0, -1,
      (m.playerPaddle.vx || 0) * m.spinMultiplier,
      (m.playerPaddle.vy || 0) * m.spinMultiplier,
      0.85 * m.spinMultiplier,
      0.30
    );
  }
}

input.on('nav', (dir) => {
  if (screen !== 'playing') {
    moveOverlayFocus(dir);
  }
});
input.on('back', () => {
  if (screen === 'settings') {
    closeSettings();
  } else if (screen === 'upgrades') {
    closeUpgrades();
  } else if (screen === 'paused') {
    resumeMatch('pad_b');
  }
});
// Honour prefers-reduced-motion for the canvas-side impact feedback: no
// screen shake, and smaller, dimmer timed-strike flashes/bursts. HUD CSS
// transitions already have their own reduced-motion guards in style.css.
const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

input.on('gesture', () => scoreAnnouncer.unlock());
const onConfirm = () => {
  if (screen !== 'playing') {
    // Only trigger via keyboard/gamepad confirm; mouse clicks already fire button onclick directly
    if (input.getLastInputMethod() !== 'mouse' && input.getLastInputMethod() !== 'touch') {
      activateOverlayFocus();
    }
    return;
  }
  if (matchState) {
    if (matchState.stickyTimer > 0) {
      releaseStickyBall(matchState);
    } else if (matchState.phase === 'awaiting_serve') {
      launchServe();
    } else if (matchState.phase === 'rally') {
      // Optional timed-strike click: judged against ball contact, never the
      // music. A click with no contact inside the window is mistimed and
      // costs the streak, never the return.
      const prevContactAt = matchState.timed.lastContactAt;
      if (matchState.telemetry) matchState.telemetry.timed.rallyClicks += 1;
      const res = timedStrikeClick(matchState.timed, matchState.elapsed);
      if (res.timed) {
        const tel = matchState.telemetry;
        if (tel && res.late && prevContactAt !== null) {
          tel.timed.lateHits += 1;
          if (tel.timed.deltasMs.length < 40) {
            tel.timed.deltasMs.push(Math.round((matchState.elapsed - prevContactAt) * 1000));
          }
        }
        matchState.announcer = res.firedUp ? 'HE\'S ON FIRE!' : 'Reap! Faster return!';
        if (res.firedUp) diagLog('match', 'on fire activated', `streak ${matchState.timed.streak}`);
        triggerReapFeedback(matchState, matchState.ball.x, matchState.ball.y, ROOM.playerZ, res);
        if (res.late) {
          // Accepted late click: the contact already happened, so boost the
          // outgoing ball now (clamped, once per contact - the helper refuses
          // anything not currently flying away from the player).
          const tempo = getTempoByIndex(matchState.tempoIndex);
          applyLateBoost(matchState.ball, isOnFire(matchState.timed, matchState.elapsed) ? ON_FIRE_BOOST : TIMED_STRIKE_BOOST, 28 * tempo.speedScale);
        }
      }
    }
    if (input.getLastInputMethod() === 'mouse') {
      if (!input.isPointerLocked() && matchState.telemetry) {
        matchState.telemetry.pointerLock.attempts += 1;
      }
      input.requestPointerLock();
    }
  }
};
input.on('confirm', onConfirm);

// On-screen REAP button for touch: lets the thumb that is not dragging the bat
// fire a Reap. It only fires the same confirm action a second finger would.
const btnReap = document.getElementById('btn-reap');
if (btnReap) {
  btnReap.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (screen === 'playing') onConfirm();
  });
  btnReap.addEventListener('contextmenu', (e) => e.preventDefault());
}

// Fullscreen: only offered where the browser supports it (Android Chrome,
// desktop). iPhone Safari has no page fullscreen; there, Add to Home Screen
// (see manifest) is the way to lose the browser bars.
const btnFullscreen = document.getElementById('btn-fullscreen');
if (btnFullscreen && document.fullscreenEnabled && document.documentElement.requestFullscreen) {
  btnFullscreen.hidden = false;
  const syncFs = () => {
    const isFull = Boolean(document.fullscreenElement);
    if (lblFullscreen) lblFullscreen.textContent = isFull ? 'Exit full' : 'Fullscreen';
    btnFullscreen.setAttribute('aria-label', isFull ? 'Exit fullscreen' : 'Toggle fullscreen');
  };
  document.addEventListener('fullscreenchange', syncFs);
  btnFullscreen.onclick = async () => {
    audio.unlockFromGesture();
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        try { await window.screen.orientation?.lock?.('landscape'); } catch { /* not supported or not allowed */ }
      }
    } catch { /* browser refused; stay windowed */ }
  };
}

btnMute.onclick = () => {
  audio.unlockFromGesture();
  audio.toggleMute();
  scoreAnnouncer.cancel();
  updateHud();
};
btnSettings.onclick = () => {
  if (screen !== 'settings') {
    prevScreenBeforeSettings = screen;
    resetConfirmPending = false;
    saveNotice = '';
    screen = 'settings';
    input.exitPointerLock();
    syncAudioTrack();
    renderOverlay();
  }
};
btnPause.onclick = () => {
  if (screen === 'playing') {
    pauseMatch('button');
  } else if (screen === 'paused') {
    resumeMatch('button');
  }
};

window.addEventListener('resize', () => {
  renderer.resize();
  syncHudLayout();
  setDiagEnv({
    ua: typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    coarsePointer: typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)').matches : false,
    reducedMotion: REDUCED_MOTION,
    fullscreenEnabled: Boolean(document.fullscreenEnabled),
  });
});
window.addEventListener('pagehide', () => flushMatchTelemetry('abandoned'));
// Tab hidden mid-match: pause so the ball isn't live when the player comes back.
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseMatch('hidden'); });

function stepFixed(dt, inp) {
  const m = matchState;
  if (!m) return;
  const tel = m.telemetry;
  m.elapsed += dt;

  const pad = m.playerPaddle;
  if (inp.mode !== 'absolute') {
    pad.prevX = pad.x;
    pad.prevY = pad.y;
    const moveSpeed = 10.5 * m.playerSpeedMult;
    pad.x += inp.velX * moveSpeed * dt;
    pad.y += inp.velY * moveSpeed * dt;
    clampPaddle(pad, ROOM);
    pad.vx = (pad.x - pad.prevX) / dt;
    pad.vy = (pad.y - pad.prevY) / dt;
    input.setVirtualCursor(pad.x / Math.max(0.1, ROOM.halfW - pad.width * 0.5), pad.y / Math.max(0.1, ROOM.halfH - pad.height * 0.5));
  }

  if (m.oppDef.id === 'heather_small') {
    const fatigue = Math.max(0.75, 1 - m.score.pointNumber * 0.035);
    m.ai.maxSpeed = m.oppDef.maxSpeed * fatigue;
  }
  if (m.oppDef.id === 'david_bowie' && !m.bowieGravityShifted && m.score.pointNumber >= 3) {
    m.bowieGravityShifted = true;
    if (tel) tel.bowieShifted = true;
    m.gravityY = BOWIE_GRAVITY_Y;
    m.announcer = 'Bowie flips gravity. The ball now rises!';
  }
  if (m.oppDef.id === 'lou_reed') {
    const lp = getLouReedPhase(m.score);
    m.isWarmPhase = lp.warm;
    if (tel && lp.phase > tel.louMaxPhase) tel.louMaxPhase = lp.phase;
    if (lp.phase === 1) {
      m.ai.maxSpeed = 6.2;
      m.ai.predictionError = 0.56;
    } else if (lp.phase === 2) {
      m.ai.maxSpeed = 6.9;
      m.ai.predictionError = 0.48;
    } else {
      m.ai.maxSpeed = 7.3;
      m.ai.predictionError = 0.43;
      if (Math.random() < dt * 4) {
        spawnParticles((Math.random() - 0.5) * 7, 2.3, 2 + Math.random() * 12, '#ffffff', 1);
      }
    }
    syncAudioTrack();
  }

  const idleTarget = computeOpponentIdleTarget(m.oppDef, m.score, m.elapsed);
  stepAI(m.ai, m.opponentPaddle, m.ball, dt, m.rng, ROOM, { ...idleTarget, gravityY: m.gravityY });
  m.opponentBoxes = computeOpponentFormation(m.opponentPaddle, m.oppDef.style, m.elapsed, ROOM);

  if (m.oppDef.style === 'bono') {
    m.bonoDecoy = { x: -m.ball.x * 0.8, z: m.ball.z };
  }

  if (m.stickyTimer > 0) {
    m.stickyTimer -= dt;
    m.ball.x = pad.x;
    m.ball.y = pad.y;
    m.ball.z = 0.32;
    if (m.stickyTimer <= 0) {
      releaseStickyBall(m);
    }
    return;
  }

  if (m.phase === 'awaiting_serve') {
    if (m.score.server === 'opponent') {
      m.serveAutoTimer -= dt;
      if (m.serveAutoTimer <= 0) {
        launchServe();
      }
    }
  } else if (m.phase === 'point_pause') {
    m.phaseTimer -= dt;
    if (m.phaseTimer <= 0) {
      if (m.score.winner && scoreAnnouncer.busy() && (m.speechWait = (m.speechWait || 0) + dt) < 5) {
        m.phaseTimer = 0.05; // let the win call and commentary finish (capped at 5s)
      } else if (m.score.winner) {
        m.phase = 'done';
        input.exitPointerLock();
        syncAudioTrack();
        finishMatch(m.score.winner === 'player');
      } else {
        m.phase = 'awaiting_serve';
        m.serveAutoTimer = 0.85;
        m.ball = createBall({ x: 0, y: 0.2, z: m.score.server === 'player' ? 0.8 : ROOM.opponentZ - 0.8, vz: 0 });
        const callNames = scoreCallNames(m);
        m.announcer = `${getScoreCall(m.score, callNames)} ${m.score.server === 'player' ? `${callNames.player} to serve.` : `${callNames.opponent} to serve.`}`;
      }
    }
  } else if (m.phase === 'rally') {
    if (m.oppDef.id === 'huey_morgan' && m.ball.vz < 0 && m.ball.z < 8.5 && !m.hueyShiftedThisFlight) {
      m.hueyShiftedThisFlight = true;
      m.ball.vz *= m.rng() < 0.5 ? 0.84 : 1.16;
    }
    if (m.oppDef.id === 'laurie_anderson' && m.ball.vz < 0 && m.ball.z < 7.5 && !m.laurieShiftedThisFlight) {
      m.laurieShiftedThisFlight = true;
      m.ball.vz *= m.rng() < 0.5 ? 0.90 : 1.12;
    }

    const tempo = getTempoByIndex(m.tempoIndex);
    const playerServeTolerance = m.rallyHits === 0 && m.serveReturnBoostLeft
      ? 1 + (saveDoc.upgradeLevels.serveWindow || 0) * 0.06
      : 1.0;

    const effPaddle = playerServeTolerance > 1
      ? { ...m.playerPaddle, width: m.playerPaddle.width * playerServeTolerance, height: m.playerPaddle.height * playerServeTolerance }
      : m.playerPaddle;

    const { events, scoredBy } = stepBallPhysics(m.ball, effPaddle, m.opponentPaddle, dt, {
      gravityY: m.gravityY,
      spinMultiplier: m.spinMultiplier,
      speedMultiplier: timedStrikeBoost(m.timed, m.elapsed),
      maxZSpeed: 28 * tempo.speedScale,
      minZSpeed: 9.5 * tempo.speedScale,
      opponentBoxes: m.opponentBoxes,
      opponentSpinBias: m.oppDef.spinBias || 0,
      opponentReturnSpeedScale: m.oppDef.returnSpeedScale || 1.0,
    });

    if (tel) {
      const spd = Math.hypot(m.ball.vx, m.ball.vy, m.ball.vz);
      if (spd > tel.peakBallSpeed) tel.peakBallSpeed = spd;
    }

    for (const ev of events) {
      audio.playImpact(ev);
      if (ev.type === 'paddle') {
        m.rallyHits += 1;
        if (m.rallyHits > m.bestRally) m.bestRally = m.rallyHits;
        { const rc = commentary.onRally(m.rallyHits, commentNames(m)); if (rc) sayComment(m, rc, { queue: false }); }
        m.hueyShiftedThisFlight = false;
        m.laurieShiftedThisFlight = false;
        if (tel) tel.hits[ev.side] += 1;
        if (ev.side === 'player') {
          const prevClickAt = m.timed.lastClickAt;
          const wasOnFireBefore = m.onFire;
          const res = timedStrikeContact(m.timed, m.elapsed);
          if (res.timed) {
            if (tel && prevClickAt !== null) {
              tel.timed.earlyHits += 1;
              if (tel.timed.deltasMs.length < 40) {
                tel.timed.deltasMs.push(Math.round((prevClickAt - m.elapsed) * 1000));
              }
            }
            m.announcer = res.firedUp ? 'ON FIRE! HE\'S ON FIRE! Blazing returns!' : 'Reap! Faster return!';
            if (res.firedUp) {
              diagLog('match', 'on fire activated', `streak ${m.timed.streak}`);
              const fireLine = commentary.onFire(commentNames(m));
              if (fireLine) { scoreAnnouncer.say(fireLine.text, { queue: false }); m.announcer = `ON FIRE! ${fireLine.text}`; }
            }
            triggerReapFeedback(m, ev.x, ev.y, ev.z, res);
          } else if (res.mistimed) {
            if (tel) {
              tel.timed.mistimedEarly += 1;
              if (prevClickAt !== null && tel.timed.deltasMs.length < 40) {
                tel.timed.deltasMs.push(Math.round((prevClickAt - m.elapsed) * 1000));
              }
              if (wasOnFireBefore) tel.timed.fireMistimed += 1;
            }
            m.announcer = 'Mistimed! Streak gone, but the return stands.';
          }
        }
        if (ev.side === 'player' && m.stickyEnabled && m.rallyHits > 1) {
          m.stickyTimer = 0.28;
          m.ball.omegaX = 0;
          m.ball.omegaY = 0;
          m.ball.omegaZ = 0;
          if (tel) tel.stickyCatches += 1;
        }
        m.flashes.push({
          x: ev.x, y: ev.y, z: ev.z,
          radius: 0.9,
          alpha: REDUCED_MOTION ? 0.6 : 0.95,
          color: ev.side === 'player' ? '#f7f7f7' : m.actDef.accent,
        });
        spawnParticles(ev.x, ev.y, ev.z, ev.side === 'player' ? '#f7f7f7' : m.actDef.accent, REDUCED_MOTION ? 4 : 10);

        if (m.rallyHits % m.mode.rampEveryHits === 0 && m.tempoIndex < m.mode.maxTempoIndex) {
          m.tempoIndex += 1;
          if (tel && m.tempoIndex > tel.peakTempoIdx) tel.peakTempoIdx = m.tempoIndex;
          syncAudioTrack();
        }
      } else if (ev.type === 'wall') {
        if (!REDUCED_MOTION) spawnParticles(ev.x, ev.y, ev.z, '#1c95da', 4);
      } else if (ev.type === 'miss') {
        if (tel) {
          tel.lastMissShot = {
            pt: m.score.pointNumber + 1,
            rallyHits: m.rallyHits,
            vz: Number(m.ball.vz.toFixed(2)),
            x: Number(ev.x.toFixed(2)),
            spinX: Number(m.ball.spinX.toFixed(2)),
            onFire: m.onFire,
          };
        }
        if (!REDUCED_MOTION) m.shake.mag = 0.08;
        spawnParticles(ev.x, ev.y, ev.z, '#e22319', REDUCED_MOTION ? 6 : 16);
      }
    }

    const wasFireBeforeSweep = m.onFire;
    const sweep = timedStrikeFrame(m.timed, m.elapsed);
    if (sweep.mistimed) {
      m.announcer = 'Mistimed! Streak gone, but the return stands.';
      if (tel) {
        tel.timed.mistimedExpired += 1;
        if (wasFireBeforeSweep) tel.timed.fireMistimed += 1;
      }
    }
    if (sweep.fireEnded && tel) {
      tel.timed.fireTimeouts += 1;
    }
    m.onFire = isOnFire(m.timed, m.elapsed);

    if (scoredBy) {
      const wasOnFireAtPointEnd = m.onFire;
      if (tel) {
        if (tel.rallyLens.length < 60) tel.rallyLens.push(m.rallyHits);
        if (wasOnFireAtPointEnd) {
          tel.timed.firePointEnds += 1;
          if (scoredBy === 'player') tel.timed.firePointsWon += 1;
        }
        const shot = tel.lastMissShot;
        tel.lastMissShot = null;
        if (shot) {
          if (scoredBy === 'opponent' && tel.playerMisses.length < 30) {
            if (m.secondChanceLeft > 0) shot.secondChance = true;
            tel.playerMisses.push(shot);
          } else if (scoredBy === 'player' && tel.oppMisses.length < 30) {
            tel.oppMisses.push(shot);
          }
        }
      }
      timedStrikePointEnd(m.timed);
      m.onFire = false;
      if (scoredBy === 'opponent' && m.secondChanceLeft > 0) {
        m.secondChanceLeft -= 1;
        if (tel) tel.secondChanceUsed = true;
        m.announcer = `Second Chance! Point replayed. ${getScoreCall(m.score, scoreCallNames(m))}`;
        scoreAnnouncer.say(`Second chance. ${getSpokenScoreCall(m.score, scoreCallNames(m))}`);
        m.phase = 'awaiting_serve';
        m.serveAutoTimer = 0.85;
        m.ball = createBall({ x: 0, y: 0.2, z: m.score.server === 'player' ? 0.8 : ROOM.opponentZ - 0.8, vz: 0 });
      } else {
        m.score = scorePoint(m.score, scoredBy);
        m.pointFlashKind = scoredBy === 'player' ? 'win' : 'loss';
        m.pointFlashTimer = REDUCED_MOTION ? 0 : 0.42;
        if (!REDUCED_MOTION) {
          const targetScoreEl = scoredBy === 'player' ? scorePlayerEl : scoreOppEl;
          if (targetScoreEl) {
            targetScoreEl.classList.remove('score-pulse');
            void targetScoreEl.offsetWidth;
            targetScoreEl.classList.add('score-pulse');
            targetScoreEl.onanimationend = () => targetScoreEl.classList.remove('score-pulse');
          }
        }
        m.announcer = getScoreCall(m.score, scoreCallNames(m));
        scoreAnnouncer.say(getSpokenScoreCall(m.score, scoreCallNames(m)));
        const flawless = m.score.winner === 'player' && m.score.opponentPoints === 0;
        if (flawless) {
          m.flawless = true;
          m.announcer = `${m.announcer} Flawless victory!`;
          scoreAnnouncer.say('Flawless victory!', { queue: true });
          showFlawlessBanner();
        } else {
          sayComment(m, m.score.winner ? commentary.onMatchEnd(m.score, commentNames(m)) : commentary.onPoint(m.score, scoredBy, commentNames(m)), { queue: true, append: true });
        }
        m.phase = 'point_pause';
        m.phaseTimer = flawless && !REDUCED_MOTION ? 2.8 : flawless ? 2.0 : 1.0;
        m.tempoIndex = Math.min(m.mode.maxTempoIndex, m.mode.startTempoIndex(m.oppDef.act) + Math.floor(m.score.deuceCount / 2));
        if (tel && m.tempoIndex > tel.peakTempoIdx) tel.peakTempoIdx = m.tempoIndex;
        syncAudioTrack();
      }
    }
  }

  if (m.pointFlashTimer > 0) {
    m.pointFlashTimer = Math.max(0, m.pointFlashTimer - dt);
  }

  if (m.reapFlashTimer > 0) {
    m.reapFlashTimer = Math.max(0, m.reapFlashTimer - dt);
  }
  for (let i = m.flashes.length - 1; i >= 0; i--) {
    m.flashes[i].alpha -= dt * 2.4;
    m.flashes[i].radius += dt * 2.2;
    if (m.flashes[i].alpha <= 0) m.flashes.splice(i, 1);
  }
  for (let i = m.particles.length - 1; i >= 0; i--) {
    const p = m.particles[i];
    if (p.rise) p.vy += 2.4 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.life -= dt * 2.2;
    if (p.life <= 0) m.particles.splice(i, 1);
  }
  if (m.phase === 'rally') {
    stepBallOrientation(m.ballQuat, m.ball, dt, { reducedMotion: REDUCED_MOTION });
    m.ballTrail.push({ x: m.ball.x, y: m.ball.y, z: m.ball.z });
    if (m.ballTrail.length > 14) m.ballTrail.shift();
    if (m.onFire && m.particles.length < 240) {
      spawnFireEmbers(m.ball.x, m.ball.y, m.ball.z, REDUCED_MOTION ? 1 : 3, false);
    }
  }
  if (m.shake.mag > 0.001) {
    m.shake.x = (Math.random() - 0.5) * m.shake.mag;
    m.shake.y = (Math.random() - 0.5) * m.shake.mag;
    m.shake.mag *= Math.exp(-14 * dt);
  } else {
    m.shake.x = 0;
    m.shake.y = 0;
    m.shake.mag = 0;
  }
}

function renderSettingsBallPreview(dt) {
  if (screen !== 'settings') return;
  const pv = document.getElementById('ball-pattern-preview');
  if (!pv) return;
  const pctx = pv.getContext('2d');
  if (!pctx) return;
  stepBallOrientation(settingsPreviewQuat, PREVIEW_SPIN_BALL, dt, { reducedMotion: REDUCED_MOTION });
  quatToMat3(settingsPreviewQuat, settingsPreviewMat3);
  pctx.clearRect(0, 0, pv.width, pv.height);
  const accent = (runState ? ACTS[Math.min(2, Math.floor(runState.matchIndex / 3))]?.accent : null) || '#1c95da';
  drawPatternedBall(pctx, pv.width * 0.5, pv.height * 0.5, pv.width * 0.4, settingsPreviewMat3, resolveActiveBallPattern(getEffectiveSaveDoc()), {
    accent,
    onFire: false,
  });
}

let frameErrorCount = 0;
function frame(now) {
  try {
    frameBody(now);
    frameErrorCount = 0;
  } catch (err) {
    // One bad frame must never freeze the loop for good: log it, pause a live match, keep ticking.
    frameErrorCount += 1;
    if (frameErrorCount <= 5) diagError('frame', (err && err.message) || String(err), err && err.stack);
    if (screen === 'playing') pauseMatch('frame-error');
  }
  requestAnimationFrame(frame);
}

function frameBody(now) {
  const rawFrameMs = Math.max(0, now - lastTime);
  const rawDt = rawFrameMs / 1000;
  lastTime = now;
  const clampedDt = Math.min(rawDt, 0.05);

  const inp = input.update(clampedDt);
  setHudText(padHint, inp.padConnected
    ? `PAD: CONNECTED (${inp.padId.slice(0, 22)})`
    : 'PAD: NOT DETECTED');

  const activePattern = resolveActiveBallPattern(getEffectiveSaveDoc());

  if (screen === 'playing' && matchState) {
    const tel = matchState.telemetry;
    if (tel) {
      tel.perf.frames += 1;
      tel.perf.dtSumMs += rawFrameMs;
      if (rawFrameMs > tel.perf.dtMaxMs) tel.perf.dtMaxMs = rawFrameMs;
      if (rawFrameMs > 25) tel.perf.slow25ms += 1;
      if (rawFrameMs > 40) tel.perf.hitch40ms += 1;
      if (inp.method in tel.inputCounts) tel.inputCounts[inp.method] += 1;
    }
    if (inp.mode === 'absolute') {
      const prevPx = matchState.playerPaddle.x;
      const prevPy = matchState.playerPaddle.y;
      applyMouseSample(matchState.playerPaddle, inp, clampedDt);
      if (tel) {
        const swEl = Math.max(clampedDt, 1 / 240);
        const rawSw = Math.hypot((matchState.playerPaddle.x - prevPx) / swEl, (matchState.playerPaddle.y - prevPy) / swEl);
        if (rawSw > tel.swipe.maxSpeed) tel.swipe.maxSpeed = rawSw;
        if (rawSw > 24.001) tel.swipe.clampedCount += 1;
      }
    }
    accumulator += clampedDt;
    while (accumulator >= FIXED_DT) {
      stepFixed(FIXED_DT, inp);
      accumulator -= FIXED_DT;
    }
    audio.updateBallVoice(matchState.ball, matchState.phase === 'rally');
    matchState.ballPattern = activePattern;
    renderer.renderMatch(matchState);
  } else {
    audio.updateBallVoice({ x: 0, y: 0, z: 8, vx: 0, vy: 0, vz: 0 }, false);
    if (matchState) {
      matchState.ballPattern = activePattern;
      renderer.renderMatch(matchState);
    } else {
      stepBallOrientation(idleBallQuat, PREVIEW_SPIN_BALL, clampedDt * 0.55, { reducedMotion: REDUCED_MOTION });
      renderer.renderMatch({
        ball: createBall({ x: Math.sin(now * 0.001) * 1.5, y: 0.3, z: 8 + Math.cos(now * 0.001) * 4 }),
        ballQuat: idleBallQuat,
        ballPattern: activePattern,
        playerPaddle: createPaddle(),
        opponentPaddle: createPaddle(),
        reducedMotion: REDUCED_MOTION,
      });
    }
    renderSettingsBallPreview(clampedDt);
  }

  updateHud();
}

initDiagnostics();
syncHudLayout();
renderOverlay();
requestAnimationFrame(frame);
