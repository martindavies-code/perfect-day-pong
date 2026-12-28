/**
 * Pure game logic for Perfect Day Pong.
 * Runs in both browser (ES module) and Node.js tests with zero dependencies.
 */
import { BALL_PATTERNS, DEFAULT_BALL_PATTERN } from './ball-patterns.js';
import {
  DEFAULT_CAMERA,
  CAMERA_ORDER,
  CAMERA_PRESETS,
  CAMERA_LIST,
  resolveCameraId,
  nextCameraId,
  computeCameraBasis,
  stepCameraPose,
  createCameraProjector,
  projectWorldPoint,
  unprojectScreenToPlaneZ,
  isSurfaceInwardVisible,
} from './camera.js';

export {
  DEFAULT_CAMERA,
  CAMERA_ORDER,
  CAMERA_PRESETS,
  CAMERA_LIST,
  resolveCameraId,
  nextCameraId,
  computeCameraBasis,
  stepCameraPose,
  createCameraProjector,
  projectWorldPoint,
  unprojectScreenToPlaneZ,
  isSurfaceInwardVisible,
};

// ============================================================================
// 1. SEEDED RNG
// ============================================================================

export function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(input) {
  const str = String(input ?? Date.now());
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

export function generateRunSeed() {
  const words = ['ALPHA', 'VELVET', 'CABLE', 'TENOR', 'PRAWN', 'CHARTER', 'HACIENDA', 'TAPE', 'SIGNAL'];
  const w = words[Math.floor(Math.random() * words.length)];
  const n = Math.floor(1000 + Math.random() * 9000);
  return `${w}-${n}`;
}

// ============================================================================
// 2. TENNIS SCORING STATE MACHINE
// ============================================================================

const POINT_LABELS = ['0', '15', '30', '40'];

export function createMatchScore({ quickDeuce = false, firstServer = 'player' } = {}) {
  const normalizedServer = firstServer === 'opponent' ? 'opponent' : 'player';
  return {
    playerPoints: 0,
    opponentPoints: 0,
    quickDeuce: Boolean(quickDeuce),
    firstServer: normalizedServer,
    server: normalizedServer,
    pointNumber: 0,
    deuceCount: 0,
    winner: null,
    lastScorer: null,
  };
}

export function isMatchWon(playerPoints, opponentPoints, quickDeuce = false) {
  if (playerPoints >= 4 || opponentPoints >= 4) {
    const diff = Math.abs(playerPoints - opponentPoints);
    if (diff >= 2) {
      return playerPoints > opponentPoints ? 'player' : 'opponent';
    }
    if (quickDeuce && Math.min(playerPoints, opponentPoints) >= 5 && diff >= 1) {
      return playerPoints > opponentPoints ? 'player' : 'opponent';
    }
  }
  return null;
}

export function getDeuceCount(playerPoints, opponentPoints) {
  if (playerPoints >= 3 && opponentPoints >= 3 && playerPoints === opponentPoints) {
    return playerPoints - 2;
  }
  return Math.max(0, Math.min(playerPoints, opponentPoints) - 2);
}

export function scorePoint(state, scorer) {
  if (scorer !== 'player' && scorer !== 'opponent') {
    throw new Error(`Invalid scorer: ${scorer}`);
  }
  if (state.winner) {
    return state;
  }

  const playerPoints = state.playerPoints + (scorer === 'player' ? 1 : 0);
  const opponentPoints = state.opponentPoints + (scorer === 'opponent' ? 1 : 0);
  const pointNumber = state.pointNumber + 1;
  const winner = isMatchWon(playerPoints, opponentPoints, state.quickDeuce);
  const deuceCount = getDeuceCount(playerPoints, opponentPoints);
  const otherServer = state.firstServer === 'player' ? 'opponent' : 'player';
  const server = pointNumber % 2 === 0 ? state.firstServer : otherServer;

  return {
    ...state,
    playerPoints,
    opponentPoints,
    pointNumber,
    deuceCount,
    winner,
    lastScorer: scorer,
    server: winner ? state.server : server,
  };
}

export function formatTennisScore(state) {
  const { playerPoints, opponentPoints, quickDeuce, winner, deuceCount } = state;

  if (winner) {
    return {
      playerLabel: winner === 'player' ? 'GAME' : '',
      opponentLabel: winner === 'opponent' ? 'GAME' : '',
      statusText: winner === 'player' ? 'GAME PLAYER' : 'GAME OPPONENT',
      announcerText: winner === 'player' ? 'Game.' : 'Game to opponent.',
      isDeuce: false,
      isAdvantage: false,
      isDecidingPoint: false,
      deuceCount,
      winner,
    };
  }

  if (playerPoints >= 3 && opponentPoints >= 3) {
    if (playerPoints === opponentPoints) {
      const isDecidingPoint = quickDeuce && deuceCount >= 3;
      return {
        playerLabel: '40',
        opponentLabel: '40',
        statusText: isDecidingPoint ? 'DECIDING POINT' : 'DEUCE',
        announcerText: isDecidingPoint ? 'Deuce. Deciding point.' : 'Deuce.',
        isDeuce: true,
        isAdvantage: false,
        isDecidingPoint,
        deuceCount,
        winner: null,
      };
    }
    const advPlayer = playerPoints > opponentPoints;
    return {
      playerLabel: advPlayer ? 'AD' : '40',
      opponentLabel: advPlayer ? '40' : 'AD',
      statusText: advPlayer ? 'ADVANTAGE PLAYER' : 'ADVANTAGE OPPONENT',
      announcerText: advPlayer ? 'Advantage, viewer.' : 'Advantage, broadcast.',
      isDeuce: false,
      isAdvantage: true,
      isDecidingPoint: false,
      deuceCount,
      winner: null,
    };
  }

  const pLabel = POINT_LABELS[playerPoints] ?? '40';
  const oLabel = POINT_LABELS[opponentPoints] ?? '40';
  const word = (l) => (l === '0' ? 'Love' : l);
  const announcerText =
    pLabel === oLabel
      ? pLabel === '0'
        ? 'Love all.'
        : `${word(pLabel)} all.`
      : `${word(pLabel)}. ${word(oLabel)}.`;

  return {
    playerLabel: pLabel,
    opponentLabel: oLabel,
    statusText: `${pLabel} - ${oLabel}`,
    announcerText,
    isDeuce: false,
    isAdvantage: false,
    isDecidingPoint: false,
    deuceCount,
    winner: null,
  };
}

// ============================================================================
// 3. 3D ROOM, TEMPOS & PHYSICS (1 unit = 1 metre)
// ============================================================================

export const ROOM = {
  width: 8.0,
  height: 5.0,
  depth: 16.0,
  halfW: 4.0,
  halfH: 2.5,
  playerZ: 0.0,
  opponentZ: 16.0,
  cameraZ: -3.4,
  ballRadius: 0.24,
  defaultGravityY: -1.6,
};

// Threshold above which gravity gets visible wall arrows, boosted bounce effects, and serve arc compensation.
export const STRONG_GRAVITY_THRESHOLD = 4.0;

// David Bowie flips gravity once per match (after point 3): a dramatic inversion (6.5× normal),
// so the ball rockets toward the ceiling and bounces off it instead of sagging to the floor.
export const BOWIE_GRAVITY_Y = 10.5;

export function getOpponentGravity(oppDef) {
  return Number.isFinite(oppDef?.gravityY) ? oppDef.gravityY : ROOM.defaultGravityY;
}

// View fit: fraction of the viewport (per axis) that the room cross-section at
// the player plane (z=0, the largest projection) may occupy. The remaining
// outer margin keeps corner shots and the bat fully visible at any aspect
// ratio. Physics and room geometry are unchanged; only projection (renderer.js)
// and the absolute mouse mapping (input.js) use it. 1.0 = previous full-bleed
// framing, which cropped the near-plane corners.
export const VIEW_FIT = 0.88;

// Pixels per room unit at the player plane for a viewport of width x height.
export function viewScale(width, height) {
  return Math.min((width * VIEW_FIT * 0.5) / ROOM.halfW, (height * VIEW_FIT * 0.5) / ROOM.halfH);
}

export const TEMPOS = [
  { id: 'adagio', label: 'ADAGIO', speedScale: 0.84, bpm: 120 },
  { id: 'andante', label: 'ANDANTE', speedScale: 1.0, bpm: 124 },
  { id: 'allegro', label: 'ALLEGRO', speedScale: 1.18, bpm: 127 },
  { id: 'vivace', label: 'VIVACE', speedScale: 1.38, bpm: 130 },
];

export function getTempoByIndex(idx) {
  const clamped = Math.max(0, Math.min(TEMPOS.length - 1, idx | 0));
  return TEMPOS[clamped];
}

// Difficulty modes. Lou Reed names with plain labels; regular preserves the
// long-standing balance, easy starts one tempo lower, ramps slower and caps lower.
export const DIFFICULTY_MODES = {
  take_a_walk: {
    id: 'take_a_walk',
    label: 'TAKE A WALK',
    plain: 'EASY',
    blurb: 'Slower build, lower peak.',
    startTempoIndex: (act) => (act === 3 ? 1 : 0),
    rampEveryHits: 9,
    maxTempoIndex: 2,
  },
  waiting_for_the_man: {
    id: 'waiting_for_the_man',
    label: 'WAITING FOR THE MAN',
    plain: 'REGULAR',
    blurb: 'Faster climb, higher peak.',
    startTempoIndex: (act) => (act === 3 ? 2 : 1),
    rampEveryHits: 7,
    maxTempoIndex: 3,
  },
};
export const DEFAULT_DIFFICULTY = 'waiting_for_the_man';
export function getDifficultyMode(id) {
  return DIFFICULTY_MODES[id] || DIFFICULTY_MODES[DEFAULT_DIFFICULTY];
}

// Gentle learning curve for the opening two matches of every run (M1 very easy,
// M2 forgiving step-up, M3+ full standard difficulty). Keeps base OPPONENTS and
// DIFFICULTY_MODES untouched so Act I's random pool is welcoming regardless of pick.
export function getMatchWarmupTuning(matchIndex) {
  if (matchIndex === 0) {
    return {
      matchIndex: 0,
      aiSpeedScale: 0.45,
      aiReactionScale: 2.0,
      aiErrorScale: 1.65,
      oppSizeScale: 0.88,
      ballSpeedScale: 0.78,
      opponentReturnScale: 0.85,
      opponentAngleScale: 0.65,
      serveSpreadScale: 0.55,
      spinBiasScale: 0.60,
      startTempoDrop: 1,
      maxTempoCap: 1,
    };
  }
  if (matchIndex === 1) {
    return {
      matchIndex: 1,
      aiSpeedScale: 0.65,
      aiReactionScale: 1.45,
      aiErrorScale: 1.30,
      oppSizeScale: 0.94,
      ballSpeedScale: 0.89,
      opponentReturnScale: 0.92,
      opponentAngleScale: 0.82,
      serveSpreadScale: 0.78,
      spinBiasScale: 0.80,
      startTempoDrop: 1,
      maxTempoCap: 2,
    };
  }
  return {
    matchIndex: Math.max(0, matchIndex | 0),
    aiSpeedScale: 1.0,
    aiReactionScale: 1.0,
    aiErrorScale: 1.0,
    oppSizeScale: 1.0,
    ballSpeedScale: 1.0,
    opponentReturnScale: 1.0,
    opponentAngleScale: 1.0,
    serveSpreadScale: 1.0,
    spinBiasScale: 1.0,
    startTempoDrop: 0,
    maxTempoCap: null,
  };
}

export function createPaddle({
  x = 0,
  y = 0,
  width = 1.55,
  height = 1.1,
} = {}) {
  return {
    x,
    y,
    prevX: x,
    prevY: y,
    vx: 0,
    vy: 0,
    width,
    height,
  };
}

export function clampPaddle(paddle, room = ROOM) {
  const maxX = Math.max(0.2, room.halfW - paddle.width * 0.5);
  const maxY = Math.max(0.2, room.halfH - paddle.height * 0.5);
  paddle.x = Math.max(-maxX, Math.min(maxX, paddle.x));
  paddle.y = Math.max(-maxY, Math.min(maxY, paddle.y));
  return paddle;
}

export function createBall({
  x = 0,
  y = 0.2,
  z = 1.2,
  vx = 0,
  vy = 0,
  vz = 11.5,
  spinX = 0,
  spinY = 0,
  omegaX = 0,
  omegaY = 0,
  omegaZ = 0,
  radius = ROOM.ballRadius,
} = {}) {
  return {
    x,
    y,
    z,
    vx,
    vy,
    vz,
    spinX,
    spinY,
    omegaX,
    omegaY,
    omegaZ,
    radius,
  };
}

export const SPHERE_SHELL_ALPHA = 2 / 3;
export const MAX_PHYSICAL_OMEGA = 45.0;

// 3D rigid thin-spherical-shell contact impulse in camera-facing right-handed coords
// (+x right, +y up, +z toward camera = -room.z). Zero heap allocations.
export function applySphereContactImpulse(ball, inVx, inVy, inVz, outVx, outVy, outVz, nx, ny, nz, vsx, vsy, mu, et) {
  const r = ball.radius || ROOM.ballRadius;
  const rcx = -r * nx;
  const rcy = -r * ny;
  const rcz = -r * nz;

  const vinX = inVx;
  const vinY = inVy;
  const vinZ = -inVz;
  const voutX = outVx;
  const voutY = outVy;
  const voutZ = -outVz;

  const wx = ball.omegaX || 0;
  const wy = ball.omegaY || 0;
  const wz = ball.omegaZ || 0;

  // Surface patch velocity: v_patch = v_in + omega x r_c
  const vcx = vinX + (wy * rcz - wz * rcy);
  const vcy = vinY + (wz * rcx - wx * rcz);
  const vcz = vinZ + (wx * rcy - wy * rcx);

  // Relative velocity wrt surface (Vs has z=0)
  const gx = vcx - vsx;
  const gy = vcy - vsy;
  const gz = vcz;

  const gn = gx * nx + gy * ny + gz * nz;
  const gtx = gx - gn * nx;
  const gty = gy - gn * ny;
  const gtz = gz - gn * nz;

  const jn = Math.abs((voutX - vinX) * nx + (voutY - vinY) * ny + (voutZ - vinZ) * nz);
  const gripScale = (1 + et) / (1 + 1 / SPHERE_SHELL_ALPHA);

  let jtx = -gripScale * gtx;
  let jty = -gripScale * gty;
  let jtz = -gripScale * gtz;
  const jtMag = Math.hypot(jtx, jty, jtz);
  const maxJt = mu * jn;
  if (jtMag > maxJt && jtMag > 1e-9) {
    const s = maxJt / jtMag;
    jtx *= s;
    jty *= s;
    jtz *= s;
  }

  const invAlphaR = 1 / (SPHERE_SHELL_ALPHA * r);
  let nextWx = wx + ((-ny) * jtz - (-nz) * jty) * invAlphaR;
  let nextWy = wy + ((-nz) * jtx - (-nx) * jtz) * invAlphaR;
  let nextWz = wz + ((-nx) * jty - (-ny) * jtx) * invAlphaR;

  const mag = Math.hypot(nextWx, nextWy, nextWz);
  if (mag > MAX_PHYSICAL_OMEGA) {
    const clampScale = MAX_PHYSICAL_OMEGA / mag;
    nextWx *= clampScale;
    nextWy *= clampScale;
    nextWz *= clampScale;
  }

  ball.omegaX = nextWx;
  ball.omegaY = nextWy;
  ball.omegaZ = nextWz;
}

export function checkPaddleHit(paddle, hitX, hitY, ballRadius, hitBoxes = null) {
  const boxes = hitBoxes && hitBoxes.length > 0
    ? hitBoxes
    : [{ x: paddle.x, y: paddle.y, width: paddle.width, height: paddle.height }];

  for (const box of boxes) {
    const hw = box.width * 0.5 + ballRadius * 0.85;
    const hh = box.height * 0.5 + ballRadius * 0.85;
    if (Math.abs(hitX - box.x) <= hw && Math.abs(hitY - box.y) <= hh) {
      return {
        hit: true,
        box,
        normX: (hitX - box.x) / Math.max(0.1, box.width * 0.5),
        normY: (hitY - box.y) / Math.max(0.1, box.height * 0.5),
      };
    }
  }
  return { hit: false, box: null, normX: 0, normY: 0 };
}

// ============================================================================
// 4b. TIMED STRIKES & ON FIRE (Martin, 2026-11-20)
// Optional timing layer on top of normal returns. Position-only returns are
// completely unaffected. A click within +/-TIMED_STRIKE_WINDOW of the ball
// crossing the player plane counts as a timed strike: the return gets a
// bounded speed boost. Clicks before contact boost the ball; clicks just
// after contact still count toward the streak (the ball is already gone).
// A click with no contact inside the window is a mistimed click: it drops
// the streak and the fire, never the return itself. A plain no-click return
// neither builds nor breaks the streak. Three consecutive timed strikes
// light ON FIRE: a bounded burst (ON_FIRE_DURATION seconds, ended early by a
// mistimed click or the point ending) with a stronger but still clamped
// boost and a flaming ball. The streak is only broken by a mistimed click
// (or by a lit fire ending) or by the point ending (it never carries over to
// the next point). Timing is
// relative to the ball, not the music.
// ============================================================================
export const TIMED_STRIKE_WINDOW = 0.22;
export const TIMED_STRIKE_BOOST = 1.18;
export const ON_FIRE_STREAK = 3;
export const ON_FIRE_DURATION = 5.0;
// 1.6 (was 1.25): chosen by seeded AI simulation, see tests/on-fire-ai.test.mjs.
// The AI is unchanged; the ball is just fast enough to beat its reaction time
// and bat speed on wide shots. Still clamped by the mode max speed.
export const ON_FIRE_BOOST = 1.6;

export function createTimedStrikeState() {
  return {
    streak: 0,
    lastClickAt: null,       // elapsed time of an unresolved click
    lastContactAt: null,     // elapsed time of the most recent player contact
    lastContactResolved: true,
    onFireUntil: 0,
    timedHits: 0,
    activations: 0,
  };
}

// Click during a rally. If the ball just crossed the player bat within the
// window and that contact has not been claimed yet, the click resolves it as
// timed immediately (late click). Otherwise it is parked for the next contact.
export function timedStrikeClick(ts, elapsed, opts = {}) {
  const win = opts.windowSec ?? TIMED_STRIKE_WINDOW;
  const fireDur = opts.fireDurationSec ?? ON_FIRE_DURATION;
  if (
    ts.lastContactAt !== null &&
    !ts.lastContactResolved &&
    elapsed - ts.lastContactAt <= win
  ) {
    ts.lastContactResolved = true;
    const res = applyTimedStrike(ts, elapsed, fireDur);
    res.late = true;
    return res;
  }
  ts.lastClickAt = elapsed;
  return { timed: false, mistimed: false, firedUp: false, late: false };
}

function applyTimedStrike(ts, elapsed, fireDurationSec = ON_FIRE_DURATION) {
  ts.streak += 1;
  ts.timedHits += 1;
  let firedUp = false;
  if (ts.streak >= ON_FIRE_STREAK && elapsed >= ts.onFireUntil) {
    ts.onFireUntil = elapsed + fireDurationSec;
    ts.activations += 1;
    firedUp = true;
  }
  return { timed: true, mistimed: false, firedUp, late: false };
}

// Player bat contact. A parked click inside the window makes it timed and is
// consumed; a parked click outside the window is a mistimed click. No click
// at all leaves the streak untouched.
export function timedStrikeContact(ts, elapsed, opts = {}) {
  const win = opts.windowSec ?? TIMED_STRIKE_WINDOW;
  const fireDur = opts.fireDurationSec ?? ON_FIRE_DURATION;
  ts.lastContactAt = elapsed;
  const clicked = ts.lastClickAt !== null && ts.lastClickAt !== undefined;
  if (clicked) {
    const within = Math.abs(elapsed - ts.lastClickAt) <= win;
    ts.lastClickAt = null;
    if (within) {
      ts.lastContactResolved = true;
      return applyTimedStrike(ts, elapsed, fireDur);
    }
    ts.streak = 0;
    ts.onFireUntil = 0;
    ts.lastContactResolved = true;
    return { timed: false, mistimed: true, firedUp: false, late: false };
  }
  ts.lastContactResolved = false;
  return { timed: false, mistimed: false, firedUp: false, late: false };
}

// Per-frame sweep: a parked click whose window has expired with no contact is
// a mistimed click. Also ends ON FIRE when its time runs out (streak resets
// so the burst must be re-earned).
export function timedStrikeFrame(ts, elapsed, opts = {}) {
  const win = opts.windowSec ?? TIMED_STRIKE_WINDOW;
  if (ts.lastClickAt !== null && elapsed - ts.lastClickAt > win) {
    ts.lastClickAt = null;
    ts.streak = 0;
    ts.onFireUntil = 0;
    return { mistimed: true, fireEnded: false };
  }
  if (ts.onFireUntil > 0 && elapsed >= ts.onFireUntil) {
    ts.onFireUntil = 0;
    ts.streak = 0;
    return { mistimed: false, fireEnded: true };
  }
  return { mistimed: false, fireEnded: false };
}

// Point end (Martin, 2 Dec): the streak never rolls over between points.
// ON FIRE needs three timed Reap returns in a row inside ONE point; when the
// point ends the streak and any lit fire are cleared.
export function timedStrikePointEnd(ts) {
  ts.onFireUntil = 0;
  ts.lastClickAt = null;
  ts.lastContactAt = null;
  ts.lastContactResolved = true;
  ts.streak = 0;
}

export function timedStrikeReset(ts) {
  ts.streak = 0;
  ts.lastClickAt = null;
  ts.lastContactAt = null;
  ts.lastContactResolved = true;
  ts.onFireUntil = 0;
}

// Boost the outgoing ball after a late-but-accepted click. Only ever scales
// the live ball while it travels away from the player (vz > 0), only by the
// given factor, and always clamped to the mode's current max speed. Returns
// whether the boost was applied.
export function applyLateBoost(ball, factor, maxZSpeed) {
  if (ball.vz <= 0) return false;
  const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
  if (speed <= 1e-9) return false;
  const target = Math.min(maxZSpeed, speed * factor);
  if (target <= speed) return false;
  const k = target / speed;
  ball.vx *= k;
  ball.vy *= k;
  ball.vz *= k;
  return true;
}

export function isOnFire(ts, elapsed) {
  return ts.onFireUntil > 0 && elapsed < ts.onFireUntil;
}

// Return-speed multiplier for the current frame. Fire boost wins; a parked
// in-window click gives the one-shot timed boost; otherwise normal physics.
// The physics clamp (maxZSpeed) still bounds the result either way.
export function timedStrikeBoost(ts, elapsed, opts = {}) {
  const win = opts.windowSec ?? TIMED_STRIKE_WINDOW;
  if (isOnFire(ts, elapsed)) return ON_FIRE_BOOST;
  if (ts.lastClickAt !== null && Math.abs(elapsed - ts.lastClickAt) <= win) {
    return TIMED_STRIKE_BOOST;
  }
  return 1.0;
}

export function stepBallPhysics(ball, playerPaddle, opponentPaddle, dt, options = {}) {
  const room = options.room || ROOM;
  const gravityY = options.gravityY ?? room.defaultGravityY;
  const spinAccelFactor = options.spinAccelFactor ?? 4.8;
  const spinMultiplier = options.spinMultiplier ?? 1.0;
  const speedMultiplier = options.speedMultiplier ?? 1.0;
  const maxZSpeed = options.maxZSpeed ?? 30.0;
  const minZSpeed = options.minZSpeed ?? 9.0;
  const playerBoxes = options.playerBoxes || null;
  const opponentBoxes = options.opponentBoxes || null;

  const events = [];
  let scoredBy = null;

  const prevX = ball.x;
  const prevY = ball.y;
  const prevZ = ball.z;

  ball.vx += ball.spinX * spinAccelFactor * dt;
  ball.vy += (gravityY + ball.spinY * spinAccelFactor) * dt;

  const spinDecay = Math.exp(-0.35 * dt);
  ball.spinX *= spinDecay;
  ball.spinY *= spinDecay;
  ball.omegaX = (ball.omegaX || 0) * spinDecay;
  ball.omegaY = (ball.omegaY || 0) * spinDecay;
  ball.omegaZ = (ball.omegaZ || 0) * spinDecay;

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;

  const limitX = room.halfW - ball.radius;
  if (ball.x < -limitX) {
    const inVx = ball.vx, inVy = ball.vy, inVz = ball.vz;
    ball.x = -limitX - (ball.x + limitX);
    ball.vx = Math.abs(ball.vx);
    applySphereContactImpulse(ball, inVx, inVy, inVz, ball.vx, ball.vy, ball.vz, 1, 0, 0, 0, 0, 0.28, 0.05);
    events.push({ type: 'wall', surface: 'left', x: -room.halfW, y: ball.y, z: ball.z });
  } else if (ball.x > limitX) {
    const inVx = ball.vx, inVy = ball.vy, inVz = ball.vz;
    ball.x = limitX - (ball.x - limitX);
    ball.vx = -Math.abs(ball.vx);
    applySphereContactImpulse(ball, inVx, inVy, inVz, ball.vx, ball.vy, ball.vz, -1, 0, 0, 0, 0, 0.28, 0.05);
    events.push({ type: 'wall', surface: 'right', x: room.halfW, y: ball.y, z: ball.z });
  }

  const limitY = room.halfH - ball.radius;
  const minFloorRebound = gravityY < 0 ? Math.max(1.2, Math.sqrt(2 * Math.abs(gravityY) * 0.45)) : 1.2;
  const minCeilRebound = gravityY > 0 ? Math.max(1.2, Math.sqrt(2 * Math.abs(gravityY) * 0.45)) : 0;
  if (ball.y < -limitY) {
    const inVx = ball.vx, inVy = ball.vy, inVz = ball.vz;
    ball.y = Math.min(limitY, Math.max(-limitY, -limitY - (ball.y + limitY)));
    ball.vy = Math.max(minFloorRebound, Math.abs(ball.vy) * 0.96);
    applySphereContactImpulse(ball, inVx, inVy, inVz, ball.vx, ball.vy, ball.vz, 0, 1, 0, 0, 0, 0.28, 0.05);
    events.push({ type: 'wall', surface: 'floor', x: ball.x, y: -room.halfH, z: ball.z });
  } else if (ball.y > limitY) {
    const inVx = ball.vx, inVy = ball.vy, inVz = ball.vz;
    ball.y = Math.min(limitY, Math.max(-limitY, limitY - (ball.y - limitY)));
    ball.vy = minCeilRebound > 0 ? Math.min(-minCeilRebound, -Math.abs(ball.vy) * 0.96) : -Math.abs(ball.vy) * 0.96;
    applySphereContactImpulse(ball, inVx, inVy, inVz, ball.vx, ball.vy, ball.vz, 0, -1, 0, 0, 0, 0.28, 0.05);
    events.push({ type: 'wall', surface: 'ceiling', x: ball.x, y: room.halfH, z: ball.z });
  }

  if (ball.vz < 0 && prevZ >= room.playerZ && ball.z <= room.playerZ) {
    const denom = prevZ - ball.z;
    const t = denom > 1e-9 ? (prevZ - room.playerZ) / denom : 0;
    const hitX = prevX + (ball.x - prevX) * t;
    const hitY = prevY + (ball.y - prevY) * t;
    const hitCheck = checkPaddleHit(playerPaddle, hitX, hitY, ball.radius, playerBoxes);

    if (hitCheck.hit) {
      const inVx = ball.vx, inVy = ball.vy, inVz = ball.vz;
      const driveScale = options.playerReturnSpeedScale ?? 1.0;
      const angleScale = options.playerAngleScale ?? 1.0;
      const nextSpeed = Math.min(
        maxZSpeed,
        Math.max(minZSpeed, Math.abs(ball.vz) * 1.035 * speedMultiplier * driveScale)
      );
      ball.z = room.playerZ + (room.playerZ - ball.z) * 0.5 + 0.01;
      ball.x = hitX;
      ball.y = hitY;
      ball.vz = nextSpeed;
      ball.vx = hitCheck.normX * nextSpeed * (0.42 * angleScale) + playerPaddle.vx * 0.34;
      ball.vy = hitCheck.normY * nextSpeed * (0.34 * angleScale) + playerPaddle.vy * 0.28 + 0.95;
      ball.spinX = (playerPaddle.vx * 0.22 - hitCheck.normX * 0.4) * spinMultiplier;
      ball.spinY = (playerPaddle.vy * 0.18 - hitCheck.normY * 0.25) * spinMultiplier;

      const pbx = 0.22 * hitCheck.normX;
      const pby = 0.16 * hitCheck.normY;
      const pbz = -1;
      const pbLen = Math.hypot(pbx, pby, pbz) || 1;
      applySphereContactImpulse(
        ball,
        inVx, inVy, inVz,
        ball.vx, ball.vy, ball.vz,
        pbx / pbLen, pby / pbLen, pbz / pbLen,
        (playerPaddle.vx || 0) * spinMultiplier,
        (playerPaddle.vy || 0) * spinMultiplier,
        0.85 * spinMultiplier,
        0.30
      );

      events.push({
        type: 'paddle',
        side: 'player',
        x: hitX,
        y: hitY,
        z: room.playerZ,
        speed: nextSpeed,
        normX: hitCheck.normX,
        normY: hitCheck.normY,
      });
    } else {
      scoredBy = 'opponent';
      events.push({ type: 'miss', side: 'player', x: hitX, y: hitY, z: room.playerZ });
    }
  }

  if (!scoredBy && ball.vz > 0 && prevZ <= room.opponentZ && ball.z >= room.opponentZ) {
    const denom = ball.z - prevZ;
    const t = denom > 1e-9 ? (room.opponentZ - prevZ) / denom : 0;
    const hitX = prevX + (ball.x - prevX) * t;
    const hitY = prevY + (ball.y - prevY) * t;
    const hitCheck = checkPaddleHit(opponentPaddle, hitX, hitY, ball.radius, opponentBoxes);

    if (hitCheck.hit) {
      const inVx = ball.vx, inVy = ball.vy, inVz = ball.vz;
      const returnScale = options.opponentReturnSpeedScale ?? 1.0;
      const nextSpeed = Math.min(
        maxZSpeed,
        Math.max(minZSpeed, Math.abs(ball.vz) * 1.02 * returnScale)
      );
      ball.z = room.opponentZ - (ball.z - room.opponentZ) * 0.5 - 0.01;
      ball.x = hitX;
      ball.y = hitY;
      ball.vz = -nextSpeed;
      const oppSpin = options.opponentSpinBias ?? 0;
      const oppAngleScale = options.opponentAngleScale ?? 1.0;
      ball.vx = hitCheck.normX * nextSpeed * (0.36 * oppAngleScale) + opponentPaddle.vx * (0.26 * oppAngleScale);
      ball.vy = hitCheck.normY * nextSpeed * (0.28 * oppAngleScale) + opponentPaddle.vy * (0.22 * oppAngleScale) + 0.85;
      ball.spinX = (opponentPaddle.vx * 0.18 + oppSpin) * spinMultiplier;
      ball.spinY = opponentPaddle.vy * 0.14 * spinMultiplier;

      const obx = 0.20 * hitCheck.normX;
      const oby = 0.14 * hitCheck.normY;
      const obz = 1;
      const obLen = Math.hypot(obx, oby, obz) || 1;
      applySphereContactImpulse(
        ball,
        inVx, inVy, inVz,
        ball.vx, ball.vy, ball.vz,
        obx / obLen, oby / obLen, obz / obLen,
        ((opponentPaddle.vx || 0) + oppSpin * 3.5) * spinMultiplier,
        (opponentPaddle.vy || 0) * spinMultiplier,
        0.85 * spinMultiplier,
        0.30
      );

      events.push({
        type: 'paddle',
        side: 'opponent',
        x: hitX,
        y: hitY,
        z: room.opponentZ,
        speed: nextSpeed,
        normX: hitCheck.normX,
        normY: hitCheck.normY,
      });
    } else {
      scoredBy = 'player';
      events.push({ type: 'miss', side: 'opponent', x: hitX, y: hitY, z: room.opponentZ });
    }
  }

  return { events, scoredBy };
}

// ============================================================================
// 4. FINITE BEATABLE OPPONENT AI
// ============================================================================

// Causal opponent model (no random return roll):
//  - It SEES the ball only as it was `reactionDelayMs` ago (delayed observation).
//  - It extrapolates that old state linearly with known gravity and wall folds.
//    It cannot see spin, so spin curvature after the observation is error that
//    grows with flight time; wide/fast/spun balls therefore cost it accuracy.
//  - It starts moving only after the reaction delay, with a per-profile
//    perception bias (predictionError) fixed for the approach.
//  - Its bat has a hard speed cap (maxSpeed) and finite acceleration: it
//    cannot teleport, and distance must be covered inside the flight time.
//  - It never reads player input, click timing or streak state.
// A miss is whatever those limits produce. `missChance` is accepted for
// backwards compatibility with opponent profiles but is deliberately unused.
export const AI_ACCEL_FACTOR = 4.0; // accel = maxSpeed * factor (units/s^2)
export const AI_BIAS_SCALE = 1.0;

export function createAIState({
  reactionDelayMs = 180,
  maxSpeed = 6.2,
  predictionError = 0.65,
} = {}) {
  return {
    reactionDelayMs: Math.max(110, reactionDelayMs),
    maxSpeed,
    predictionError,
    reactionTimer: 0,
    targetX: 0,
    targetY: 0,
    velX: 0,
    velY: 0,
    clock: 0,
    history: [],
    biasX: 0,
    biasY: 0,
    wasApproaching: false,
    retargetTimer: 0,
  };
}

function foldAxis(v, half) {
  const span = half * 4;
  let w = ((v + half) % span + span) % span;
  if (w > half * 2) w = span - w;
  return w - half;
}

export function predictYWithGravity(y0, vy0, g, tau, room = ROOM) {
  const limitY = room.halfH - room.ballRadius;
  if (tau <= 0) return Math.max(-limitY, Math.min(limitY, y0));
  if (Math.abs(g) < 1e-6) return foldAxis(y0 + vy0 * tau, limitY);
  const minFloor = g < 0 ? Math.max(1.2, Math.sqrt(2 * Math.abs(g) * 0.45)) : 1.2;
  const minCeil = g > 0 ? Math.max(1.2, Math.sqrt(2 * Math.abs(g) * 0.45)) : 0;
  const steps = Math.min(180, Math.max(1, Math.ceil(tau * 60)));
  const dt = tau / steps;
  let y = y0;
  let vy = vy0;
  for (let i = 0; i < steps; i++) {
    vy += g * dt;
    y += vy * dt;
    if (y < -limitY) {
      y = Math.min(limitY, Math.max(-limitY, -limitY - (y + limitY)));
      vy = Math.max(minFloor, Math.abs(vy) * 0.96);
    } else if (y > limitY) {
      y = Math.min(limitY, Math.max(-limitY, limitY - (y - limitY)));
      vy = minCeil > 0 ? Math.min(-minCeil, -Math.abs(vy) * 0.96) : -Math.abs(vy) * 0.96;
    }
  }
  return y;
}

export function stepAI(ai, paddle, ball, dt, rng = Math.random, room = ROOM, options = {}) {
  const approaching = ball.vz > 0;
  ai.clock += dt;
  ai.retargetTimer = Math.max(0, ai.retargetTimer - dt);

  ai.history.push({ t: ai.clock, x: ball.x, y: ball.y, z: ball.z, vx: ball.vx, vy: ball.vy, vz: ball.vz });
  const keepFrom = ai.clock - ai.reactionDelayMs / 1000 - 0.3;
  while (ai.history.length > 2 && ai.history[1].t < keepFrom) ai.history.shift();

  if (approaching && !ai.wasApproaching) {
    ai.reactionTimer = ai.reactionDelayMs / 1000;
    ai.biasX = (rng() - 0.5) * 2 * ai.predictionError * AI_BIAS_SCALE;
    ai.biasY = (rng() - 0.5) * 2 * ai.predictionError * AI_BIAS_SCALE * 0.75;
  }
  ai.wasApproaching = approaching;

  if (approaching) {
    if (ai.reactionTimer > 0) {
      ai.reactionTimer -= dt;
    } else if (ai.retargetTimer <= 0) {
      const seenAt = ai.clock - ai.reactionDelayMs / 1000;
      let obs = ai.history[0];
      for (const h of ai.history) {
        if (h.t <= seenAt) obs = h;
        else break;
      }
      if (obs.vz > 0) {
        const tau = Math.min(2.5, Math.max(0, (room.opponentZ - obs.z) / Math.max(1, obs.vz)));
        const g = options.gravityY ?? room.defaultGravityY;
        ai.targetX = foldAxis(obs.x + obs.vx * tau, room.halfW) + ai.biasX;
        ai.targetY = predictYWithGravity(obs.y, obs.vy, g, tau, room) + ai.biasY;
        ai.retargetTimer = 0.08;
      }
    }
  } else {
    ai.targetX = options.idleTargetX ?? 0;
    ai.targetY = options.idleTargetY ?? 0;
  }

  paddle.prevX = paddle.x;
  paddle.prevY = paddle.y;

  const accel = ai.maxSpeed * AI_ACCEL_FACTOR;
  const dx = ai.targetX - paddle.x;
  const dy = ai.targetY - paddle.y;
  const dist = Math.hypot(dx, dy);
  let wantVx = 0;
  let wantVy = 0;
  if (dist > 0.001) {
    const want = Math.min(ai.maxSpeed, Math.sqrt(2 * accel * dist));
    wantVx = (dx / dist) * want;
    wantVy = (dy / dist) * want;
  }
  let dvx = wantVx - ai.velX;
  let dvy = wantVy - ai.velY;
  const dvLen = Math.hypot(dvx, dvy);
  const maxDv = accel * dt;
  if (dvLen > maxDv) {
    dvx = (dvx / dvLen) * maxDv;
    dvy = (dvy / dvLen) * maxDv;
  }
  ai.velX += dvx;
  ai.velY += dvy;
  paddle.x += ai.velX * dt;
  paddle.y += ai.velY * dt;

  clampPaddle(paddle, room);
  paddle.vx = dt > 0 ? (paddle.x - paddle.prevX) / dt : 0;
  paddle.vy = dt > 0 ? (paddle.y - paddle.prevY) / dt : 0;
}

// ============================================================================
// 5. ROGUELIKE RUN: ACTS, OPPONENTS, LOU REED PHASES, PICKUPS
// ============================================================================

export const ACTS = [
  { id: 1, title: 'ACT I: THE WARM-UP SLOT', prefix: 'PDP 1', bg: '#232a31', accent: '#1c95da', opponentColor: '#1c95da' },
  { id: 2, title: 'ACT II: THE RUNNING ORDER', prefix: 'PDP 2', bg: '#232a31', accent: '#01ae42', opponentColor: '#01ae42' },
  { id: 3, title: 'ACT III: THE FINALE', prefix: 'PDP 3', bg: '#232a31', accent: '#e22319', opponentColor: '#e22319' },
];

export const OPPONENTS = {
  // Act I pool (11)
  sheona_white: {
    id: 'sheona_white', callName: 'White', act: 1, name: 'Sheona White', vibe: 'Wide tenor-horn bat, long flat returns.',
    style: 'horn', width: 2.1, height: 1.0, reactionDelayMs: 250, maxSpeed: 4.5, predictionError: 0.78, missChance: 0.14,
  },
  visual_ministry: {
    id: 'visual_ministry', callName: 'Visual Ministry', act: 1, name: 'Visual Ministry Choir', vibe: 'Three small bats singing in unison.',
    style: 'choir', width: 0.7, height: 0.7, reactionDelayMs: 235, maxSpeed: 4.7, predictionError: 0.75, missChance: 0.13,
  },
  brodsky_quartet: {
    id: 'brodsky_quartet', callName: 'Brodsky Quartet', act: 1, name: 'Brodsky Quartet', vibe: 'Four thin strips opening and closing on the beat.',
    style: 'quartet', width: 0.42, height: 1.4, reactionDelayMs: 220, maxSpeed: 4.9, predictionError: 0.72, missChance: 0.12,
  },
  evan_dando: {
    id: 'evan_dando', callName: 'Dando', act: 1, name: 'Evan Dando', vibe: 'Unbothered. Slow and occasionally late to react.',
    style: 'default', width: 1.5, height: 1.05, reactionDelayMs: 310, maxSpeed: 4.3, predictionError: 0.85, missChance: 0.16,
  },
  courtney_pine: {
    id: 'courtney_pine', callName: 'Pine', act: 1, name: 'Courtney Pine', vibe: 'Curving returns laced with jazzy spin.',
    style: 'default', width: 1.45, height: 1.05, reactionDelayMs: 215, maxSpeed: 5.0, predictionError: 0.7, missChance: 0.11, spinBias: 1.6,
  },
  skye_edwards: {
    id: 'skye_edwards', callName: 'Edwards', act: 1, name: 'Skye Edwards', vibe: 'Velvet trip-hop glide; smooth, drifting side-spin returns.',
    style: 'glide', width: 1.5, height: 1.05, reactionDelayMs: 245, maxSpeed: 4.6, predictionError: 0.76, missChance: 0.14, spinBias: 1.1,
  },
  lesley_garrett: {
    id: 'lesley_garrett', callName: 'Garrett', act: 1, name: 'Lesley Garrett', vibe: 'Soaring soprano updraft (5.3× upward); balls lift sharply into ceiling bounces.',
    style: 'soprano', width: 1.35, height: 1.3, reactionDelayMs: 230, maxSpeed: 4.8, predictionError: 0.73, missChance: 0.13, gravityY: 8.5,
  },
  thomas_allen: {
    id: 'thomas_allen', callName: 'Allen', act: 1, name: 'Thomas Allen', vibe: 'Commanding baritone gravity (6.5×); steep diving arcs and hard floor bounces.',
    style: 'baritone', width: 1.75, height: 1.15, reactionDelayMs: 240, maxSpeed: 4.5, predictionError: 0.74, missChance: 0.13, returnSpeedScale: 1.03, gravityY: -10.5,
  },
  robert_cray: {
    id: 'robert_cray', callName: 'Cray', act: 1, name: 'Robert Cray', vibe: 'Clean Stratocaster bends; crisp, stinging corner-seeking spin.',
    style: 'strings', width: 1.4, height: 1.0, reactionDelayMs: 220, maxSpeed: 4.9, predictionError: 0.7, missChance: 0.12, spinBias: -1.35,
  },
  ian_broudie: {
    id: 'ian_broudie', callName: 'Broudie', act: 1, name: 'Ian Broudie', vibe: 'Bright indie-pop snap; brisk pace with crisp jangle returns.',
    style: 'spark', width: 1.45, height: 1.05, reactionDelayMs: 225, maxSpeed: 4.95, predictionError: 0.72, missChance: 0.12, returnSpeedScale: 1.04,
  },
  bbc_symphony: {
    id: 'bbc_symphony', callName: 'BBC Symphony', act: 1, name: 'BBC Symphony Orchestra', vibe: 'Three orchestral sections sweeping across the back wall.',
    style: 'orchestra', width: 0.62, height: 0.78, reactionDelayMs: 255, maxSpeed: 4.4, predictionError: 0.78, missChance: 0.14,
  },

  // Act II pool (14) + Bono mini-boss
  heather_small: {
    id: 'heather_small', callName: 'Small', act: 2, name: 'Heather Small', vibe: 'Fast off the mark, tires as the game deepens.',
    style: 'default', width: 1.5, height: 1.05, reactionDelayMs: 175, maxSpeed: 6.1, predictionError: 0.58, missChance: 0.1,
  },
  tom_jones: {
    id: 'tom_jones', callName: 'Jones', act: 2, name: 'Tom Jones', vibe: 'Big serve and crushing 7× gravity; booming returns hammer the studio floor.',
    style: 'default', width: 1.65, height: 1.15, reactionDelayMs: 185, maxSpeed: 5.7, predictionError: 0.6, missChance: 0.09, returnSpeedScale: 1.06, gravityY: -11.5,
  },
  gabrielle: {
    id: 'gabrielle', callName: 'Gabrielle', act: 2, name: 'Gabrielle', vibe: 'Returns pulse to a visible beat ring.',
    style: 'pulse', width: 1.45, height: 1.05, reactionDelayMs: 185, maxSpeed: 5.8, predictionError: 0.6, missChance: 0.1,
  },
  huey_morgan: {
    id: 'huey_morgan', callName: 'Morgan', act: 2, name: 'Huey Morgan', vibe: 'Off-kilter returns that shift pace mid-flight.',
    style: 'default', width: 1.45, height: 1.0, reactionDelayMs: 180, maxSpeed: 5.8, predictionError: 0.62, missChance: 0.1,
  },
  suzanne_vega: {
    id: 'suzanne_vega', callName: 'Vega', act: 2, name: 'Suzanne Vega', vibe: 'Small, quiet, precise bat near the centre.',
    style: 'default', width: 1.05, height: 0.9, reactionDelayMs: 165, maxSpeed: 6.2, predictionError: 0.48, missChance: 0.09,
  },
  boyzone: {
    id: 'boyzone', callName: 'Boyzone', act: 2, name: 'Boyzone', vibe: 'Five bats in synchronised crossfading formation.',
    style: 'boyzone', width: 0.58, height: 0.58, reactionDelayMs: 195, maxSpeed: 5.4, predictionError: 0.62, missChance: 0.1,
  },
  burning_spear: {
    id: 'burning_spear', callName: 'Burning Spear', act: 2, name: 'Burning Spear', vibe: 'Wide bat and thunderous 8× dub gravity; balls plummet and skip hard off the floor.',
    style: 'default', width: 1.9, height: 1.1, reactionDelayMs: 200, maxSpeed: 5.3, predictionError: 0.64, missChance: 0.1, gravityY: -13.5,
  },
  emmylou_harris: {
    id: 'emmylou_harris', callName: 'Harris', act: 2, name: 'Emmylou Harris', vibe: 'Silver-bell harmony; twin duet bats gliding in close formation.',
    style: 'duet', width: 0.85, height: 0.95, reactionDelayMs: 185, maxSpeed: 5.7, predictionError: 0.6, missChance: 0.1,
  },
  tammy_wynette: {
    id: 'tammy_wynette', callName: 'Wynette', act: 2, name: 'Tammy Wynette', vibe: 'Stand-your-ground country poise; rock-steady centre court coverage.',
    style: 'crown', width: 1.6, height: 1.1, reactionDelayMs: 180, maxSpeed: 5.6, predictionError: 0.56, missChance: 0.09, returnSpeedScale: 1.04,
  },
  shane_macgowan: {
    id: 'shane_macgowan', callName: 'MacGowan', act: 2, name: 'Shane MacGowan', vibe: 'Wild reel rhythm; ragged sideways curve and fierce folk punch.',
    style: 'reel', width: 1.55, height: 1.05, reactionDelayMs: 195, maxSpeed: 5.5, predictionError: 0.64, missChance: 0.11, spinBias: -1.5, returnSpeedScale: 1.05,
  },
  dr_john: {
    id: 'dr_john', callName: 'Dr. John', act: 2, name: 'Dr. John', vibe: 'New Orleans stride piano; rolling syncopated spin off the keys.',
    style: 'stride', width: 1.55, height: 1.05, reactionDelayMs: 185, maxSpeed: 5.75, predictionError: 0.59, missChance: 0.1, spinBias: 1.45,
  },
  brett_anderson: {
    id: 'brett_anderson', callName: 'Anderson', act: 2, name: 'Brett Anderson', vibe: 'Theatrical Britpop flair; razor-fast lunges and sharp angled returns.',
    style: 'glam', width: 1.2, height: 0.95, reactionDelayMs: 168, maxSpeed: 6.25, predictionError: 0.54, missChance: 0.09, returnSpeedScale: 1.05,
  },
  joan_armatrading: {
    id: 'joan_armatrading', callName: 'Armatrading', act: 2, name: 'Joan Armatrading', vibe: 'Unsentimental acoustic precision; tight control and balanced spin.',
    style: 'strings', width: 1.35, height: 1.05, reactionDelayMs: 172, maxSpeed: 6.0, predictionError: 0.52, missChance: 0.09, spinBias: 1.1,
  },
  laurie_anderson: {
    id: 'laurie_anderson', callName: 'Laurie Anderson', act: 2, name: 'Laurie Anderson', vibe: 'Avant-garde tape-bow pulse; crisp geometric bat and mid-flight tempo ticks.',
    style: 'avant', width: 1.3, height: 1.0, reactionDelayMs: 170, maxSpeed: 6.1, predictionError: 0.54, missChance: 0.09,
  },
  bono: {
    id: 'bono', callName: 'Bono', act: 2, name: 'Bono', isBoss: true, vibe: 'Mini-boss: corner shades and a faint decoy shadow.',
    style: 'bono', width: 1.65, height: 1.15, reactionDelayMs: 155, maxSpeed: 6.5, predictionError: 0.52, missChance: 0.08,
  },

  // Act III fixed order (3)
  elton_john: {
    id: 'elton_john', callName: 'Elton John', act: 3, name: 'Elton John', vibe: 'Piano-key bat rising in rolling arpeggios.',
    style: 'piano', width: 0.42, height: 1.15, reactionDelayMs: 145, maxSpeed: 6.8, predictionError: 0.48, missChance: 0.08,
  },
  david_bowie: {
    id: 'david_bowie', callName: 'Bowie', act: 3, name: 'David Bowie', vibe: 'Chameleon bat; flips gravity hard after point 3: the ball rockets into the ceiling.',
    style: 'bowie', width: 1.5, height: 1.1, reactionDelayMs: 138, maxSpeed: 7.0, predictionError: 0.46, missChance: 0.07,
  },
  lou_reed: {
    id: 'lou_reed', callName: 'Reed', act: 3, name: 'Lou Reed', isBoss: true, vibe: 'Ultimate Boss: deadpan NYC, three phases, Borrowed Time.',
    style: 'lou', width: 1.55, height: 1.1, reactionDelayMs: 125, maxSpeed: 7.3, predictionError: 0.44, missChance: 0.06,
  },
};

export const ACT1_POOL = [
  'sheona_white', 'visual_ministry', 'brodsky_quartet', 'evan_dando', 'courtney_pine',
  'skye_edwards', 'lesley_garrett', 'thomas_allen', 'robert_cray', 'ian_broudie', 'bbc_symphony',
];
export const ACT2_POOL = [
  'heather_small', 'tom_jones', 'gabrielle', 'huey_morgan', 'suzanne_vega', 'boyzone', 'burning_spear',
  'emmylou_harris', 'tammy_wynette', 'shane_macgowan', 'dr_john', 'brett_anderson', 'joan_armatrading', 'laurie_anderson',
];

export const PICKUPS = {
  bat_size: { id: 'bat_size', name: 'Widescreen Aperture', short: 'BAT+', desc: '+18% bat size (stackable).', maxStacks: 3 },
  bat_speed: { id: 'bat_speed', name: 'Transmission Drive', short: 'DRV+', desc: '+9% outgoing shot drive & sharper corner whip (+12% pad/key speed). Stacks up to 3.', maxStacks: 3 },
  // Retired Tempo Control saves still read under this key.
  tempo_control: { id: 'tempo_control', name: 'Timecode Sync', short: 'SYN+', desc: '+22% wider Reap timing window & +0.6s ON FIRE duration. Stacks up to 3.', maxStacks: 3 },
  extra_life: { id: 'extra_life', name: 'TV Licence Renewal', short: 'LIC+', desc: '+1 licence fee (max 5).', maxStacks: 5 },
  curve_master: { id: 'curve_master', name: 'Curve Master', short: 'CRV+', desc: '+35% ball spin curve.', maxStacks: 2 },
  shadow_sight: { id: 'shadow_sight', name: 'Shadow Sight', short: 'SHD+', desc: 'Stronger depth ring & floor cues.', maxStacks: 2 },
  second_chance: { id: 'second_chance', name: 'Second Chance', short: '2ND', desc: 'Replay your first lost point each match.', maxStacks: 1 },
  sticky_bat: { id: 'sticky_bat', name: 'Sticky Bat', short: 'STK', desc: 'Hold ball 0.3s on catch to aim.', maxStacks: 1 },
  fee_grant: { id: 'fee_grant', name: 'Charter Honorarium', short: 'FEE', desc: '+15 Fee Points added to run reward.', maxStacks: 99 },
};

export function getLouReedPhase(scoreState) {
  const maxPts = Math.max(scoreState.playerPoints, scoreState.opponentPoints);
  if (maxPts >= 3) {
    return { phase: 3, name: 'Perfect Day', warm: true };
  }
  if (maxPts >= 2) {
    return { phase: 2, name: 'Walk on the Wild Side', warm: false };
  }
  return { phase: 1, name: 'Transformer', warm: false };
}

export function computeOpponentFormation(paddle, style, elapsed, room = ROOM) {
  if (style === 'choir') {
    const gap = 1.45;
    return [
      { x: Math.max(-room.halfW + 0.4, paddle.x - gap), y: paddle.y, width: paddle.width, height: paddle.height },
      { x: paddle.x, y: paddle.y + Math.sin(elapsed * 2.5) * 0.25, width: paddle.width, height: paddle.height },
      { x: Math.min(room.halfW - 0.4, paddle.x + gap), y: paddle.y, width: paddle.width, height: paddle.height },
    ];
  }
  if (style === 'quartet') {
    const spread = 0.55 + (Math.sin(elapsed * 3.2) * 0.5 + 0.5) * 0.45;
    return [
      { x: paddle.x - spread * 1.5, y: paddle.y, width: paddle.width, height: paddle.height },
      { x: paddle.x - spread * 0.5, y: paddle.y, width: paddle.width, height: paddle.height },
      { x: paddle.x + spread * 0.5, y: paddle.y, width: paddle.width, height: paddle.height },
      { x: paddle.x + spread * 1.5, y: paddle.y, width: paddle.width, height: paddle.height },
    ];
  }
  if (style === 'boyzone') {
    const wave = Math.sin(elapsed * 2.4) * 0.55;
    return [
      { x: paddle.x - 1.3, y: paddle.y + wave * 0.5, width: paddle.width, height: paddle.height },
      { x: paddle.x - 0.65, y: paddle.y - wave * 0.5, width: paddle.width, height: paddle.height },
      { x: paddle.x, y: paddle.y + wave * 0.3, width: paddle.width, height: paddle.height },
      { x: paddle.x + 0.65, y: paddle.y - wave * 0.5, width: paddle.width, height: paddle.height },
      { x: paddle.x + 1.3, y: paddle.y + wave * 0.5, width: paddle.width, height: paddle.height },
    ];
  }
  if (style === 'piano') {
    const keys = [];
    for (let k = -2; k <= 2; k++) {
      keys.push({
        x: paddle.x + k * 0.46,
        y: paddle.y + Math.sin(elapsed * 4.5 + k * 0.9) * 0.35,
        width: paddle.width,
        height: paddle.height,
      });
    }
    return keys;
  }
  if (style === 'orchestra') {
    const gap = 1.55;
    return [
      { x: Math.max(-room.halfW + 0.45, paddle.x - gap), y: paddle.y + Math.sin(elapsed * 2.1 - 1.1) * 0.28, width: paddle.width, height: paddle.height },
      { x: paddle.x, y: paddle.y + Math.sin(elapsed * 2.1) * 0.28, width: paddle.width, height: paddle.height },
      { x: Math.min(room.halfW - 0.45, paddle.x + gap), y: paddle.y + Math.sin(elapsed * 2.1 + 1.1) * 0.28, width: paddle.width, height: paddle.height },
    ];
  }
  if (style === 'duet') {
    const gap = 0.72;
    const sway = Math.sin(elapsed * 2.6) * 0.22;
    return [
      { x: Math.max(-room.halfW + 0.5, paddle.x - gap), y: paddle.y + sway, width: paddle.width, height: paddle.height },
      { x: Math.min(room.halfW - 0.5, paddle.x + gap), y: paddle.y - sway, width: paddle.width, height: paddle.height },
    ];
  }
  return null;
}

export function computeOpponentIdleTarget(oppDef, score, elapsed) {
  if (oppDef?.id === 'lou_reed' && getLouReedPhase(score).phase === 2) {
    return { idleTargetX: Math.sin(elapsed * 2.1) * 2.2, idleTargetY: 0 };
  }
  return { idleTargetX: 0, idleTargetY: 0 };
}

export function createRunState({ seed = generateRunSeed(), upgradeLevels = {} } = {}) {
  const startLives = Math.min(5, 3 + (upgradeLevels.startLives || 0));
  const run = {
    seed: String(seed),
    rngCounter: 0,
    matchIndex: 0, // 0..8 (9 matches)
    lives: startLives,
    maxLives: 5,
    status: 'choose_opponent', // 'choose_opponent' | 'playing' | 'choose_pickup' | 'won' | 'lost'
    offeredOpponents: [],
    currentOpponentId: null,
    offeredPickups: [],
    pickups: {}, // pickupId -> count
    extraLifeOffersCount: 0,
    matchesWon: 0,
    pointsScored: 0,
    bossesBeaten: 0,
    beatLouReed: false,
    committedMatchesWon: 0,
    committedPointsScored: 0,
    committedLouReedWin: false,
    borrowedPickupId: null,
    borrowedTimeBonus: 0,
    usedOpponents: [],
    upgradeLevels: { ...upgradeLevels },
  };
  prepareNextMatchSelection(run);
  return run;
}

function nextRunRng(run) {
  run.rngCounter += 1;
  return mulberry32(hashSeed(`${run.seed}#${run.rngCounter}`));
}

export function prepareNextMatchSelection(run) {
  const idx = run.matchIndex;
  if (idx >= 9) {
    run.status = 'won';
    return run;
  }

  // Fixed slots: 5 (Bono), 6 (Elton John), 7 (David Bowie), 8 (Lou Reed)
  if (idx === 5) {
    run.offeredOpponents = ['bono'];
    run.currentOpponentId = 'bono';
    run.status = 'playing';
    return run;
  }
  if (idx === 6) {
    run.offeredOpponents = ['elton_john'];
    run.currentOpponentId = 'elton_john';
    run.status = 'playing';
    return run;
  }
  if (idx === 7) {
    run.offeredOpponents = ['david_bowie'];
    run.currentOpponentId = 'david_bowie';
    run.status = 'playing';
    return run;
  }
  if (idx === 8) {
    run.offeredOpponents = ['lou_reed'];
    run.currentOpponentId = 'lou_reed';
    const ownedIds = Object.keys(run.pickups).filter((k) => run.pickups[k] > 0);
    if (ownedIds.length > 0) {
      const r = nextRunRng(run);
      run.borrowedPickupId = ownedIds[Math.floor(r() * ownedIds.length)];
    } else {
      run.borrowedPickupId = null;
    }
    run.status = 'playing';
    return run;
  }

  // Choice slots: Act I (0, 1, 2) and Act II (3, 4)
  const pool = idx < 3 ? ACT1_POOL : ACT2_POOL;
  const available = pool.filter((id) => !run.usedOpponents.includes(id));
  const r = nextRunRng(run);
  const shuffled = [...available].sort(() => r() - 0.5);
  run.offeredOpponents = shuffled.slice(0, Math.min(2, shuffled.length));
  run.status = 'choose_opponent';
  return run;
}

export function pickOpponent(run, opponentId) {
  if (!run.offeredOpponents.includes(opponentId)) {
    throw new Error(`Opponent ${opponentId} not offered`);
  }
  run.currentOpponentId = opponentId;
  if (!run.usedOpponents.includes(opponentId)) {
    run.usedOpponents.push(opponentId);
  }
  run.status = 'playing';
  return run;
}

export function buildPickupOffer(run) {
  const choiceCount = (run.upgradeLevels.pickupChoices || 0) >= 3 ? 4 : 3;
  const r = nextRunRng(run);

  const eligible = Object.values(PICKUPS)
    .filter((p) => {
      if (p.id === 'fee_grant') return false;
      if (p.id === 'extra_life') return run.lives < run.maxLives;
      return (run.pickups[p.id] || 0) < p.maxStacks;
    })
    .map((p) => p.id);

  const shuffled = [...eligible].sort(() => r() - 0.5);
  const offers = shuffled.slice(0, choiceCount);

  // Guarantee at least two Extra Life offers per run
  const matchesLeft = 8 - run.matchIndex;
  const neededLifeOffers = Math.max(0, 2 - run.extraLifeOffersCount);
  if (neededLifeOffers > 0 && matchesLeft <= neededLifeOffers && !offers.includes('extra_life')) {
    if (offers.length > 0) {
      offers[offers.length - 1] = 'extra_life';
    } else {
      offers.push('extra_life');
    }
  }
  if (offers.includes('extra_life')) {
    run.extraLifeOffersCount += 1;
  }
  if (offers.length === 0) {
    offers.push('fee_grant');
  }
  return offers;
}

export function recordMatchResult(run, { won, playerPointsScored }) {
  run.pointsScored += Math.max(0, playerPointsScored | 0);

  if (!won) {
    run.lives = Math.max(0, run.lives - 1);
    if (run.lives <= 0) {
      run.status = 'lost';
    } else {
      // Replay same opponent
      run.status = 'playing';
    }
    return run;
  }

  // Match won
  run.matchesWon += 1;
  const opp = OPPONENTS[run.currentOpponentId];
  if (opp?.isBoss) {
    run.bossesBeaten += 1;
  }
  if (run.currentOpponentId === 'lou_reed') {
    run.beatLouReed = true;
    if (run.borrowedPickupId) {
      run.borrowedTimeBonus = 25;
    }
    run.matchIndex = 9;
    run.status = 'won';
    return run;
  }

  run.offeredPickups = buildPickupOffer(run);
  run.status = 'choose_pickup';
  return run;
}

export function choosePickup(run, pickupId) {
  if (!run.offeredPickups.includes(pickupId)) {
    throw new Error(`Pickup ${pickupId} not offered`);
  }
  if (pickupId === 'extra_life') {
    run.lives = Math.min(run.maxLives, run.lives + 1);
  } else if (pickupId === 'fee_grant') {
    run.pickupFeeBonus = (run.pickupFeeBonus || 0) + 15;
  } else {
    const cap = PICKUPS[pickupId]?.maxStacks ?? 1;
    run.pickups[pickupId] = Math.min(cap, (run.pickups[pickupId] || 0) + 1);
  }
  run.matchIndex += 1;
  return prepareNextMatchSelection(run);
}

export function getEffectivePickups(run) {
  const effective = { ...run.pickups };
  if (run.currentOpponentId === 'lou_reed' && run.borrowedPickupId && effective[run.borrowedPickupId]) {
    effective[run.borrowedPickupId] = Math.max(0, effective[run.borrowedPickupId] - 1);
  }
  return effective;
}

// ============================================================================
// 6. PERMANENT PROGRESSION: FEE POINTS, UPGRADES, SAVE VALIDATION
// ============================================================================

export const UPGRADES = {
  startBatSize: {
    id: 'startBatSize',
    name: 'Starting Bat Size',
    desc: '+8% initial bat width & height per level.',
    costs: [15, 30, 50, 80],
    maxLevel: 4,
  },
  startBatSpeed: {
    id: 'startBatSpeed',
    name: 'Transmission Drive',
    desc: '+5% outgoing return shot drive & corner whip per level (+10% pad/key speed).',
    costs: [15, 30, 50, 80],
    maxLevel: 4,
  },
  startLives: {
    id: 'startLives',
    name: 'Starting Licence Fees',
    desc: '+1 starting licence fee per level (cap 5).',
    costs: [40, 90],
    maxLevel: 2,
  },
  pickupChoices: {
    id: 'pickupChoices',
    name: 'Commissioning Panel',
    desc: 'Level 3 widens post-win pickup offers from 3 to 4.',
    costs: [25, 45, 75],
    maxLevel: 3,
  },
  // Retired Tempo Control saves still read under this key.
  tempoCharges: {
    id: 'tempoCharges',
    name: 'Timecode Sync',
    desc: '+12% wider Reap timing window & +0.4s ON FIRE duration per level.',
    costs: [20, 40, 70],
    maxLevel: 3,
  },
  serveWindow: {
    id: 'serveWindow',
    name: 'Wider Serve Tolerance',
    desc: '+6% effective reach on first return per level.',
    costs: [15, 35, 65],
    maxLevel: 3,
  },
};

export function computeRunFeePoints(run) {
  return (
    run.matchesWon * 10 +
    run.pointsScored * 1 +
    run.bossesBeaten * 5 +
    (run.beatLouReed ? 50 : 0) +
    (run.borrowedTimeBonus || 0) +
    (run.pickupFeeBonus || 0)
  );
}

export function computeUpgradeSpent(upgradeLevels = {}) {
  let spent = 0;
  for (const [key, def] of Object.entries(UPGRADES)) {
    const lvl = Math.max(0, Math.min(def.maxLevel, (upgradeLevels[key] || 0) | 0));
    for (let i = 0; i < lvl; i++) {
      spent += def.costs[i];
    }
  }
  return spent;
}

export function computeUnspentPoints(saveDoc) {
  return (saveDoc.totalEarned || 0) - computeUpgradeSpent(saveDoc.upgradeLevels);
}

export function purchaseUpgrade(saveDoc, upgradeId) {
  const def = UPGRADES[upgradeId];
  if (!def) return { ok: false, reason: 'Unknown upgrade', save: saveDoc };
  const currentLvl = saveDoc.upgradeLevels[upgradeId] || 0;
  if (currentLvl >= def.maxLevel) return { ok: false, reason: 'Max level reached', save: saveDoc };
  const cost = def.costs[currentLvl];
  const unspent = computeUnspentPoints(saveDoc);
  if (unspent < cost) return { ok: false, reason: 'Insufficient Fee Points', save: saveDoc };

  const nextLevels = { ...saveDoc.upgradeLevels, [upgradeId]: currentLvl + 1 };
  const nextDoc = {
    ...saveDoc,
    revision: (saveDoc.revision || 0) + 1,
    updatedAt: new Date().toISOString(),
    upgradeLevels: nextLevels,
  };
  if (computeUnspentPoints(nextDoc) < 0) {
    return { ok: false, reason: 'Negative balance rejected', save: saveDoc };
  }
  return { ok: true, save: nextDoc };
}

export const SAVE_SCHEMA_VERSION = 1;
export const MAX_IMPORT_BYTES = 256 * 1024;

// Skins: the 1988 to 1997 slanted look is the default; beating Lou Reed once unlocks the 1997 boxed rebrand.
export const DEFAULT_SKIN = 'bbc88';
export const SKINS = {
  bbc88: { id: 'bbc88', name: '1988 slanted blocks', short: '1988', blurb: 'Slanted charcoal blocks, three coloured bars and a Saturday-afternoon vidiprinter.' },
  bbc97: { id: 'bbc97', name: '1997 rebrand', short: '1997', blurb: 'Upright boxes, Gill Sans lettering and no stripes. The look that went on air on 4 October 1997.' },
};
export function isRebrandUnlocked(save) {
  return Boolean(save && save.stats && save.stats.louReedWins > 0);
}
export function resolveSkin(save) {
  const want = save && save.settings && save.settings.skin;
  return want === 'bbc97' && isRebrandUnlocked(save) ? 'bbc97' : DEFAULT_SKIN;
}

export function createDefaultSave(deviceId = 'local-device') {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    revision: 0,
    deviceId,
    updatedAt: new Date().toISOString(),
    totalEarned: 0,
    upgradeLevels: {
      startBatSize: 0,
      startBatSpeed: 0,
      startLives: 0,
      pickupChoices: 0,
      tempoCharges: 0,
      serveWindow: 0,
    },
    stats: {
      runsPlayed: 0,
      runsWon: 0,
      matchesWon: 0,
      pointsScored: 0,
      louReedWins: 0,
    },
    settings: {
      mouseSensitivity: 1.0,
      announcerEnabled: true,
      difficulty: DEFAULT_DIFFICULTY,
      quickDeuce: false,
      spatialMode: 'hrtf',
      masterVolume: 0.8,
      musicVolume: 0.42,
      sfxVolume: 0.88,
      ballPattern: DEFAULT_BALL_PATTERN,
      ballPatternChosen: false,
      skin: DEFAULT_SKIN,
      camera: DEFAULT_CAMERA,
    },
  };
}

const ALLOWED_SAVE_KEYS = new Set([
  'schemaVersion', 'revision', 'deviceId', 'updatedAt',
  'totalEarned', 'upgradeLevels', 'stats', 'settings',
]);

export function validateAndSanitizeSave(rawInput, { strict = false, fallbackDeviceId = 'local-device' } = {}) {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, reason: 'Save must be a JSON object', save: createDefaultSave(fallbackDeviceId) };
  }

  if (strict) {
    for (const k of Object.keys(rawInput)) {
      if (!ALLOWED_SAVE_KEYS.has(k)) {
        return { ok: false, reason: `Unknown key: ${k}`, save: null };
      }
    }
    if (
      rawInput.schemaVersion !== undefined &&
      (typeof rawInput.schemaVersion !== 'number' ||
        !Number.isInteger(rawInput.schemaVersion) ||
        rawInput.schemaVersion < 0 ||
        rawInput.schemaVersion > SAVE_SCHEMA_VERSION)
    ) {
      return { ok: false, reason: `Unsupported schemaVersion: ${rawInput.schemaVersion}`, save: null };
    }
    if (typeof rawInput.totalEarned !== 'number' || !Number.isFinite(rawInput.totalEarned) || rawInput.totalEarned < 0) {
      return { ok: false, reason: 'Invalid totalEarned', save: null };
    }
  }

  const def = createDefaultSave(fallbackDeviceId);
  const clampInt = (v, min, max, d) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return d;
    return Math.max(min, Math.min(max, Math.floor(n)));
  };
  const clampNum = (v, min, max, d) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return d;
    return Math.max(min, Math.min(max, n));
  };

  const upgradeLevels = {};
  const rawUp = (rawInput.upgradeLevels && typeof rawInput.upgradeLevels === 'object') ? rawInput.upgradeLevels : {};
  if (strict) {
    for (const k of Object.keys(rawUp)) {
      if (!UPGRADES[k]) return { ok: false, reason: `Unknown upgrade key: ${k}`, save: null };
    }
  }
  for (const [k, uDef] of Object.entries(UPGRADES)) {
    upgradeLevels[k] = clampInt(rawUp[k], 0, uDef.maxLevel, 0);
  }

  const totalEarned = clampInt(rawInput.totalEarned, 0, 10000000, 0);
  const rawStats = (rawInput.stats && typeof rawInput.stats === 'object') ? rawInput.stats : {};
  const rawSet = (rawInput.settings && typeof rawInput.settings === 'object') ? rawInput.settings : {};

  const sanitized = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    revision: clampInt(rawInput.revision, 0, 100000000, 0),
    deviceId: typeof rawInput.deviceId === 'string' && rawInput.deviceId.length > 0
      ? rawInput.deviceId.slice(0, 64)
      : def.deviceId,
    updatedAt: typeof rawInput.updatedAt === 'string' ? rawInput.updatedAt.slice(0, 40) : def.updatedAt,
    totalEarned,
    upgradeLevels,
    stats: {
      runsPlayed: clampInt(rawStats.runsPlayed, 0, 1000000, 0),
      runsWon: clampInt(rawStats.runsWon, 0, 1000000, 0),
      matchesWon: clampInt(rawStats.matchesWon, 0, 10000000, 0),
      pointsScored: clampInt(rawStats.pointsScored, 0, 100000000, 0),
      louReedWins: clampInt(rawStats.louReedWins, 0, 1000000, 0),
    },
    settings: {
      announcerEnabled: rawSet.announcerEnabled !== false,
      mouseSensitivity: clampNum(rawSet.mouseSensitivity, 0.4, 2.2, def.settings.mouseSensitivity),
      difficulty: DIFFICULTY_MODES[rawSet.difficulty] ? rawSet.difficulty : def.settings.difficulty,
      quickDeuce: Boolean(rawSet.quickDeuce),
      spatialMode: ['hrtf', 'speakers', 'atmos'].includes(rawSet.spatialMode) ? rawSet.spatialMode : 'hrtf',
      masterVolume: clampNum(rawSet.masterVolume, 0, 1, def.settings.masterVolume),
      musicVolume: clampNum(rawSet.musicVolume, 0, 1, def.settings.musicVolume),
      sfxVolume: clampNum(rawSet.sfxVolume, 0, 1, def.settings.sfxVolume),
      // Saves from before the Boing Ball default stored 'tango78' as an implicit
      // default. Unless the player picked a ball (ballPatternChosen), upgrade it.
      ballPattern: typeof rawSet.ballPattern === 'string' && BALL_PATTERNS[rawSet.ballPattern]
        && !(rawSet.ballPattern === 'tango78' && rawSet.ballPatternChosen !== true) ? rawSet.ballPattern : DEFAULT_BALL_PATTERN,
      ballPatternChosen: rawSet.ballPatternChosen === true,
      skin: rawSet.skin === 'bbc97' && Number(rawStats.louReedWins) > 0 ? 'bbc97' : DEFAULT_SKIN,
      camera: resolveCameraId(rawSet.camera),
    },
  };

  if (computeUnspentPoints(sanitized) < 0) {
    return {
      ok: false,
      reason: 'Unspent Fee Points would be negative',
      save: strict ? null : createDefaultSave(fallbackDeviceId),
    };
  }

  return { ok: true, save: sanitized };
}

export function detectCloudConflict({ localSave, remoteSave, lastSyncedRevision, lastSyncedRemoteVersion, remoteVersion }) {
  if (!remoteSave) return { status: 'no_remote' };
  // No shared baseline: neither copy is safe to replace automatically.
  if (lastSyncedRevision == null || !lastSyncedRemoteVersion || !remoteVersion) {
    return { status: 'conflict', reason: 'no_baseline' };
  }
  const localChanged = (localSave?.revision ?? 0) !== (lastSyncedRevision ?? -1);
  const remoteChanged = Boolean(lastSyncedRemoteVersion && remoteVersion && lastSyncedRemoteVersion !== remoteVersion);

  if (!localChanged && !remoteChanged) return { status: 'in_sync' };
  if (localChanged && !remoteChanged) return { status: 'upload_local' };
  if (!localChanged && remoteChanged) return { status: 'pull_remote' };
  return { status: 'conflict', reason: 'diverged' };
}

// ============================================================================
// 7. SPATIAL AUDIO & QUANTISER PURE MATH
// ============================================================================

export function gameToAudioCoords(x, y, z) {
  return { x, y, z: -z };
}

export function computeDistanceGain(distance, refDistance = 2.5, maxDistance = 24.0, rolloff = 1.15) {
  const d = Math.max(refDistance, Math.min(maxDistance, distance));
  return refDistance / (refDistance + rolloff * (d - refDistance));
}

export function computeDopplerRate(ballPos, ballVel, listenerPos = { x: 0, y: 0, z: ROOM.cameraZ }) {
  const dx = ballPos.x - listenerPos.x;
  const dy = ballPos.y - listenerPos.y;
  const dz = ballPos.z - listenerPos.z;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const vToward = -((ballVel.x * dx + ballVel.y * dy + ballVel.z * dz) / dist);
  return Math.max(0.8, Math.min(1.28, 1 + vToward / 95));
}

export function quantizeToNextStep(nowSec, gridStartSec, bpm, subdiv = 4) {
  const stepSec = 60 / bpm / subdiv;
  if (nowSec <= gridStartSec) {
    return { stepTime: gridStartSec + stepSec, stepIndex: 1, stepSec };
  }
  const elapsed = nowSec - gridStartSec;
  const nextIdx = Math.floor(elapsed / stepSec) + 1;
  return {
    stepTime: gridStartSec + nextIdx * stepSec,
    stepIndex: nextIdx,
    stepSec,
  };
}

export function createVoiceTracker({ maxVoices = 24, minSurfaceIntervalMs = 40 } = {}) {
  const active = [];
  const lastSurfaceTime = new Map();

  return {
    canTriggerSurface(surface, nowMs) {
      const prev = lastSurfaceTime.get(surface);
      if (prev !== undefined && nowMs - prev < minSurfaceIntervalMs) {
        return false;
      }
      lastSurfaceTime.set(surface, nowMs);
      return true;
    },
    registerVoice(voice) {
      let stolen = null;
      if (active.length >= maxVoices) {
        let stealIdx = 0;
        for (let i = 1; i < active.length; i++) {
          if (active[i].priority < active[stealIdx].priority ||
            (active[i].priority === active[stealIdx].priority && active[i].startedAt < active[stealIdx].startedAt)) {
            stealIdx = i;
          }
        }
        stolen = active.splice(stealIdx, 1)[0];
      }
      active.push(voice);
      return stolen;
    },
    releaseVoice(id) {
      const idx = active.findIndex((v) => v.id === id);
      if (idx !== -1) active.splice(idx, 1);
    },
    count() {
      return active.length;
    },
  };
}

export const HOUSE_SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19];

export function pickScaleMidi(rootMidi, rallyHits, stepOffset = 0) {
  const idx = (rallyHits + stepOffset) % HOUSE_SCALE.length;
  return rootMidi + HOUSE_SCALE[idx];
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
    }
