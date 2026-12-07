import assert from 'node:assert/strict';
import {
  BALL_PATTERNS,
  BALL_PATTERN_LIST,
  DEFAULT_BALL_PATTERN,
  isBallPatternUnlocked,
  getUnlockedBallPatternIds,
  resolveActiveBallPattern,
  getBallPatternProgress,
  createBallOrientation,
  stepBallOrientation,
  quatToMat3,
  getPatternMeshStats,
} from '../ball-patterns.js';
import {
  ROOM,
  createBall,
  createPaddle,
  stepBallPhysics,
  createRunState,
  createDefaultSave,
  validateAndSanitizeSave,
} from '../logic.js';
import { resetProgress } from '../storage.js';

// 1. Pattern catalog & default unlock state
assert.equal(BALL_PATTERN_LIST.length, 7, 'Seven ball patterns defined');
assert.equal(DEFAULT_BALL_PATTERN, 'boing');
for (const p of BALL_PATTERN_LIST) {
  assert.ok(BALL_PATTERNS[p.id] === p);
}

const fresh = createDefaultSave('test-ball-1');
assert.deepEqual(getUnlockedBallPatternIds(fresh), ['boing', 'tango78', 'telstar70']);
assert.equal(resolveActiveBallPattern(fresh), 'boing');

// 2. Stat-based unlock thresholds
const afterRun = structuredClone(fresh);
afterRun.stats.runsPlayed = 1;
assert.equal(isBallPatternUnlocked('testcard', afterRun), true, 'testcard unlocks after 1 run');
assert.equal(isBallPatternUnlocked('globe97', afterRun), false);

const afterMatch = structuredClone(fresh);
afterMatch.stats.matchesWon = 1;
assert.equal(isBallPatternUnlocked('testcard', afterMatch), true, 'testcard unlocks after 1 match win');

const afterPoints = structuredClone(fresh);
afterPoints.stats.pointsScored = 15;
assert.equal(isBallPatternUnlocked('globe97', afterPoints), true, 'globe97 unlocks at 15 career points');
assert.match(getBallPatternProgress('globe97', fresh).progressText, /0\/15/);

const after5Wins = structuredClone(fresh);
after5Wins.stats.matchesWon = 5;
assert.equal(isBallPatternUnlocked('starman', after5Wins), true, 'starman unlocks at 5 wins');

const afterLou = structuredClone(fresh);
afterLou.stats.louReedWins = 1;
assert.equal(isBallPatternUnlocked('charter_gold', afterLou), true, 'charter_gold unlocks on defeating Lou Reed');
const afterRunWon = structuredClone(fresh);
afterRunWon.stats.runsWon = 1;
assert.equal(isBallPatternUnlocked('charter_gold', afterRunWon), true, 'charter_gold unlocks on run win');

// 3. Fallback & save validation behavior
assert.equal(resolveActiveBallPattern({ ...fresh, settings: { ...fresh.settings, ballPattern: 'charter_gold' } }), 'boing', 'Locked preference safely falls back to default');
assert.equal(resolveActiveBallPattern({ ...fresh, settings: { ...fresh.settings, ballPattern: 'bogus_pattern' } }), 'boing', 'Unknown pattern falls back to default');
assert.equal(resolveActiveBallPattern({ ...fresh, settings: { ...fresh.settings, ballPattern: 'telstar70' } }), 'telstar70', 'Unlocked choice resolves directly');

// Resetting progress falls back cleanly if current preference becomes locked
const richSave = structuredClone(afterLou);
richSave.settings.ballPattern = 'charter_gold';
assert.equal(resolveActiveBallPattern(richSave), 'charter_gold');
const oldWin = globalThis.window;
globalThis.window = { localStorage: { getItem: () => null, setItem: () => true } };
try {
  const wiped = resetProgress(richSave);
  assert.equal(resolveActiveBallPattern(wiped), 'boing');
} finally {
  globalThis.window = oldWin;
}

// Legacy save omitting settings.ballPattern migrates safely even with strict import
const legacy = createDefaultSave('legacy-dev');
delete legacy.settings.ballPattern;
const sanitizedLegacy = validateAndSanitizeSave(legacy, { strict: true });
assert.equal(sanitizedLegacy.ok, true);
assert.equal(sanitizedLegacy.save.settings.ballPattern, 'boing');

const bogusSave = createDefaultSave('bogus-dev');
bogusSave.settings.ballPattern = 'invalid_id';
const sanitizedBogus = validateAndSanitizeSave(bogusSave, { strict: true });
assert.equal(sanitizedBogus.ok, true);
assert.equal(sanitizedBogus.save.settings.ballPattern, 'boing');

// 4. Spherical mesh integrity (Tango 20 triads, Telstar 12 pentagons, unit vertices)
const tangoStats = getPatternMeshStats('tango78');
assert.equal(tangoStats.polygonCount, 20, 'Tango 78 builds 20 triangular-triad face panels');
assert.equal(tangoStats.innerCount, 20);
for (let i = 0; i < tangoStats.sampleVerts.length; i += 3) {
  const len = Math.hypot(tangoStats.sampleVerts[i], tangoStats.sampleVerts[i + 1], tangoStats.sampleVerts[i + 2]);
  assert.ok(Math.abs(len - 1) < 1e-5, `Tango vertex normalized: ${len}`);
}
const telstarStats = getPatternMeshStats('telstar70');
assert.equal(telstarStats.polygonCount, 12, 'Telstar 70 builds 12 pentagons');

// 5. Quaternion stability, dead-ball invariance, and pure omega spin polarity
{
  const qDead = createBallOrientation();
  const qStart = Float64Array.from(qDead);
  const deadBall = createBall({ x: 0, y: 0, z: 4, vx: 8, vy: -4, vz: 24, spinX: 0, spinY: 0, omegaX: 0, omegaY: 0, omegaZ: 0 });
  for (let i = 0; i < 120; i++) {
    stepBallOrientation(qDead, deadBall, 1 / 60);
  }
  for (let k = 0; k < 4; k++) {
    assert.equal(qDead[k], qStart[k], 'Zero angular velocity keeps sphere orientation dead-still');
  }

  const q = createBallOrientation();
  for (let i = 0; i < 1000; i++) {
    stepBallOrientation(q, { omegaX: -12, omegaY: 18, omegaZ: 6 }, 1 / 120);
  }
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  assert.ok(Math.abs(len - 1) < 1e-5, `Quaternion stays normalized after 1000 steps (len=${len})`);

  // Positive omegaY sweeps front point (0,0,+1) toward +x (right)
  const qRight = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qRight, { omegaX: 0, omegaY: 8.0, omegaZ: 0 }, 0.05);
  const m = quatToMat3(qRight);
  assert.ok(m[2] > 0.1, `Positive omegaY sweeps front face toward +x (got ${m[2]})`);

  // Negative omegaX sweeps front point (0,0,+1) toward +y (up)
  const qUp = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qUp, { omegaX: -8.0, omegaY: 0, omegaZ: 0 }, 0.05);
  const mUp = quatToMat3(qUp);
  assert.ok(mUp[5] > 0.1, `Negative omegaX sweeps front face toward +y (got ${mUp[5]})`);

  // 60 Hz Nyquist anti-aliasing: even at max physical 45 rad/s, 1/60s step stays <= 20.1 deg (< 36 deg 5-fold reversal limit)
  const qFast = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qFast, { omegaX: 45, omegaY: 45, omegaZ: 45 }, 1 / 60);
  const angleDeg = (2 * Math.acos(Math.min(1, Math.abs(qFast[0]))) * 180) / Math.PI;
  assert.ok(angleDeg <= 20.1, `Single 60Hz frame rotation <= 20.1 deg (got ${angleDeg.toFixed(2)} deg)`);

  // Reduced motion rotates at < 50% normal rate
  const qReduced = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qReduced, { omegaX: -5, omegaY: 10, omegaZ: 2 }, 1 / 60, { reducedMotion: true });
  const qNormal = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qNormal, { omegaX: -5, omegaY: 10, omegaZ: 2 }, 1 / 60, { reducedMotion: false });
  const angRed = 2 * Math.acos(Math.min(1, Math.abs(qReduced[0])));
  const angNorm = 2 * Math.acos(Math.min(1, Math.abs(qNormal[0])));
  assert.ok(angRed < angNorm * 0.5, `Reduced motion slows visual spin (${angRed} < ${angNorm})`);
}

// 6. Real rigid-sphere contact physics in stepBallPhysics
{
  const dummyOpp = createPaddle();
  const dummyPlayer = createPaddle();

  // Player centered flat hit on unspun perpendicular ball -> zero spin
  const flatBall = createBall({ x: 0, y: 0, z: 0.05, vx: 0, vy: 0, vz: -12 });
  stepBallPhysics(flatBall, dummyPlayer, dummyOpp, 0.01, { gravityY: 0 });
  assert.ok(Math.abs(flatBall.omegaX) < 1e-6 && Math.abs(flatBall.omegaY) < 1e-6 && Math.abs(flatBall.omegaZ) < 1e-6, 'Centered flat hit adds zero spin');

  // Player swipe right (vx = +8) -> omegaY > 0 (near face sweeps right)
  const pSwipeR = createPaddle(); pSwipeR.vx = 8;
  const ballR = createBall({ x: 0, y: 0, z: 0.05, vx: 0, vy: 0, vz: -12 });
  stepBallPhysics(ballR, pSwipeR, dummyOpp, 0.01, { gravityY: 0 });
  assert.ok(ballR.omegaY > 5, `Player right swipe imparts omegaY > 0 (got ${ballR.omegaY})`);
  const qVisR = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qVisR, ballR, 0.05);
  assert.ok(quatToMat3(qVisR)[2] > 0.1, 'Right swipe visibly sweeps front face right');

  // Player topspin brush up (vy = +8) -> omegaX < 0 (front face sweeps up)
  const pTop = createPaddle(); pTop.vy = 8;
  const ballTop = createBall({ x: 0, y: 0, z: 0.05, vx: 0, vy: 0, vz: -12 });
  stepBallPhysics(ballTop, pTop, dummyOpp, 0.01, { gravityY: 0 });
  assert.ok(ballTop.omegaX < -5, `Player upward brush imparts omegaX < 0 (got ${ballTop.omegaX})`);

  // Player downward slice (vy = -8) -> omegaX > 0 (front face sweeps down)
  const pSlice = createPaddle(); pSlice.vy = -8;
  const ballSlice = createBall({ x: 0, y: 0, z: 0.05, vx: 0, vy: 0, vz: -12 });
  stepBallPhysics(ballSlice, pSlice, dummyOpp, 0.01, { gravityY: 0 });
  assert.ok(ballSlice.omegaX > 5, `Player downward slice imparts omegaX > 0 (got ${ballSlice.omegaX})`);

  // Stationary right-edge bevel hit -> counter-spin omegaY < 0
  const ballEdge = createBall({ x: 0.5, y: 0, z: 0.05, vx: 0, vy: 0, vz: -12 });
  stepBallPhysics(ballEdge, dummyPlayer, dummyOpp, 0.01, { gravityY: 0 });
  assert.ok(ballEdge.omegaY < -0.5, `Stationary right-edge hit imparts counter-spin omegaY < 0 (got ${ballEdge.omegaY})`);

  // Opposite hemisphere: Opponent swipe +x at z=16 (and Courtney Pine spinBias) produces omegaY < 0
  const oppSwipeR = createPaddle(); oppSwipeR.vx = 8;
  const ballOppR = createBall({ x: 0, y: 0, z: ROOM.opponentZ - 0.05, vx: 0, vy: 0, vz: 12 });
  stepBallPhysics(ballOppR, dummyPlayer, oppSwipeR, 0.01, { gravityY: 0 });
  assert.ok(ballOppR.omegaY < -5, `Opponent +x swipe contacts far side -> omegaY < 0 (got ${ballOppR.omegaY})`);

  const ballPine = createBall({ x: 0, y: 0, z: ROOM.opponentZ - 0.05, vx: 0, vy: 0, vz: 12 });
  stepBallPhysics(ballPine, dummyPlayer, dummyOpp, 0.01, { gravityY: 0, opponentSpinBias: 1.6 });
  assert.ok(ballPine.omegaY < -2, `Opponent spinBias imparts opposite-hemisphere omegaY < 0 (got ${ballPine.omegaY})`);

  // Opponent upward brush at z=16 -> omegaX > 0 (approaching topspin rolls downward on viewer side)
  const oppTop = createPaddle(); oppTop.vy = 8;
  const ballOppTop = createBall({ x: 0, y: 0, z: ROOM.opponentZ - 0.05, vx: 0, vy: 0, vz: 12 });
  stepBallPhysics(ballOppTop, dummyPlayer, oppTop, 0.01, { gravityY: 0 });
  assert.ok(ballOppTop.omegaX > 5, `Opponent upward brush contacts far side -> omegaX > 0 (got ${ballOppTop.omegaX})`);

  // Incoming spin bite: stationary paddle significantly damps arriving omegaY = +18
  const ballBite = createBall({ x: 0, y: 0, z: 0.05, vx: 0, vy: 0, vz: -12, omegaY: 18 });
  stepBallPhysics(ballBite, dummyPlayer, dummyOpp, 0.01, { gravityY: 0 });
  assert.ok(ballBite.omegaY < 10, `Incoming spin bites into stationary rubber (omegaY dropped to ${ballBite.omegaY})`);

  // Curve Master increases imparted spin
  const pCrv = createPaddle(); pCrv.vx = 6;
  const bBase = createBall({ x: 0, y: 0, z: 0.05, vx: 0, vy: 0, vz: -12 });
  const bCrv = createBall({ x: 0, y: 0, z: 0.05, vx: 0, vy: 0, vz: -12 });
  stepBallPhysics(bBase, pCrv, dummyOpp, 0.01, { gravityY: 0, spinMultiplier: 1.0 });
  stepBallPhysics(bCrv, pCrv, dummyOpp, 0.01, { gravityY: 0, spinMultiplier: 1.7 });
  assert.ok(bCrv.omegaY > bBase.omegaY * 1.2, `Curve Master boosts imparted spin (${bCrv.omegaY} > ${bBase.omegaY})`);

  // Floor bounce torque: away-going (vz > 0) -> omegaX < 0; approaching (vz < 0) -> omegaX > 0; diagonal -> corkscrew omegaZ
  const floorAway = createBall({ x: 0, y: -(ROOM.halfH - ROOM.ballRadius - 0.02), z: 6, vx: 5, vy: -4, vz: 16 });
  stepBallPhysics(floorAway, dummyPlayer, dummyOpp, 0.02, { gravityY: 0 });
  assert.ok(floorAway.omegaX < -0.5, `Floor bounce going away adds topspin omegaX < 0 (got ${floorAway.omegaX})`);
  assert.ok(Math.abs(floorAway.omegaZ) > 0.5, `Diagonal floor bounce adds 3rd-axis corkscrew omegaZ (got ${floorAway.omegaZ})`);

  const floorNear = createBall({ x: 0, y: -(ROOM.halfH - ROOM.ballRadius - 0.02), z: 6, vx: 0, vy: -4, vz: -16 });
  stepBallPhysics(floorNear, dummyPlayer, dummyOpp, 0.02, { gravityY: 0 });
  assert.ok(floorNear.omegaX > 0.5, `Floor bounce approaching adds omegaX > 0 (got ${floorNear.omegaX})`);

  // Left-wall vs right-wall bounces while going away (vz > 0) produce opposite omegaY signs
  const wallLeft = createBall({ x: -(ROOM.halfW - ROOM.ballRadius - 0.02), y: 0, z: 6, vx: -5, vy: 0, vz: 16 });
  stepBallPhysics(wallLeft, dummyPlayer, dummyOpp, 0.02, { gravityY: 0 });
  const wallRight = createBall({ x: (ROOM.halfW - ROOM.ballRadius - 0.02), y: 0, z: 6, vx: 5, vy: 0, vz: 16 });
  stepBallPhysics(wallRight, dummyPlayer, dummyOpp, 0.02, { gravityY: 0 });
  assert.ok(wallLeft.omegaY > 0.5 && wallRight.omegaY < -0.5, `Left/right walls impart opposite omegaY (${wallLeft.omegaY}, ${wallRight.omegaY})`);

  // Free-flight viscous air decay matches exp(-0.35 * dt)
  const decayBall = createBall({ x: 0, y: 0, z: 6, vx: 0, vy: 0, vz: 10, omegaX: -6, omegaY: 12, omegaZ: 4 });
  const magBefore = Math.hypot(decayBall.omegaX, decayBall.omegaY, decayBall.omegaZ);
  const dt = 0.05;
  stepBallPhysics(decayBall, dummyPlayer, dummyOpp, dt, { gravityY: 0 });
  const magAfter = Math.hypot(decayBall.omegaX, decayBall.omegaY, decayBall.omegaZ);
  assert.ok(Math.abs(magAfter - magBefore * Math.exp(-0.35 * dt)) < 1e-6, 'Free-flight spin decays smoothly at exp(-0.35 * dt)');
}

console.log('Ball pattern unlocks, save validation, spherical mesh & rigid-sphere spin physics tests passed.');

// Boing Ball (default): 32 red checks of an 8x8 checkerboard, alternating with white.
{
  const b = getPatternMeshStats('boing');
  assert.equal(b.polygonCount, 32, 'Boing Ball has 32 red checks (8x8 board, half red)');
  assert.ok(b.sampleVerts.length > 0, 'Boing Ball mesh has vertices');
  console.log('Boing Ball default ok');
}

// Spatial mode sanitization (supports hrtf, speakers, atmos; defaults invalid to hrtf) and run committed stats fields.
{
  for (const mode of ['hrtf', 'speakers', 'atmos']) {
    const doc = createDefaultSave('sp-' + mode);
    doc.settings.spatialMode = mode;
    const res = validateAndSanitizeSave(doc, { strict: true });
    assert.equal(res.ok, true);
    assert.equal(res.save.settings.spatialMode, mode, `spatialMode "${mode}" is preserved`);
  }
  const bad = createDefaultSave('sp-bad');
  bad.settings.spatialMode = 'quadraphonic';
  assert.equal(validateAndSanitizeSave(bad, { strict: true }).save.settings.spatialMode, 'hrtf');

  const r = createRunState({ seed: 'COMMIT-FIELDS' });
  assert.equal(r.committedMatchesWon, 0);
  assert.equal(r.committedPointsScored, 0);
  assert.equal(r.committedLouReedWin, false);
}
