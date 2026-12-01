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
import { createDefaultSave, validateAndSanitizeSave } from '../logic.js';
import { resetProgress } from '../storage.js';

// 1. Pattern catalog & default unlock state
assert.equal(BALL_PATTERN_LIST.length, 6, 'Six ball patterns defined');
assert.equal(DEFAULT_BALL_PATTERN, 'tango78');
for (const p of BALL_PATTERN_LIST) {
  assert.ok(BALL_PATTERNS[p.id] === p);
}

const fresh = createDefaultSave('test-ball-1');
assert.deepEqual(getUnlockedBallPatternIds(fresh), ['tango78', 'telstar70']);
assert.equal(resolveActiveBallPattern(fresh), 'tango78');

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
assert.equal(resolveActiveBallPattern({ ...fresh, settings: { ...fresh.settings, ballPattern: 'charter_gold' } }), 'tango78', 'Locked preference safely falls back to default');
assert.equal(resolveActiveBallPattern({ ...fresh, settings: { ...fresh.settings, ballPattern: 'bogus_pattern' } }), 'tango78', 'Unknown pattern falls back to default');
assert.equal(resolveActiveBallPattern({ ...fresh, settings: { ...fresh.settings, ballPattern: 'telstar70' } }), 'telstar70', 'Unlocked choice resolves directly');

// Resetting progress falls back cleanly if current preference becomes locked
const richSave = structuredClone(afterLou);
richSave.settings.ballPattern = 'charter_gold';
assert.equal(resolveActiveBallPattern(richSave), 'charter_gold');
const oldWin = globalThis.window;
globalThis.window = { localStorage: { getItem: () => null, setItem: () => true } };
try {
  const wiped = resetProgress(richSave);
  assert.equal(resolveActiveBallPattern(wiped), 'tango78');
} finally {
  globalThis.window = oldWin;
}

// Legacy save omitting settings.ballPattern migrates safely even with strict import
const legacy = createDefaultSave('legacy-dev');
delete legacy.settings.ballPattern;
const sanitizedLegacy = validateAndSanitizeSave(legacy, { strict: true });
assert.equal(sanitizedLegacy.ok, true);
assert.equal(sanitizedLegacy.save.settings.ballPattern, 'tango78');

const bogusSave = createDefaultSave('bogus-dev');
bogusSave.settings.ballPattern = 'invalid_id';
const sanitizedBogus = validateAndSanitizeSave(bogusSave, { strict: true });
assert.equal(sanitizedBogus.ok, true);
assert.equal(sanitizedBogus.save.settings.ballPattern, 'tango78');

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

// 5. Quaternion stability, directional spin polarity, and wagon-wheel cap
{
  const q = createBallOrientation();
  for (let i = 0; i < 1000; i++) {
    stepBallOrientation(q, { vx: 5, vy: -3, vz: 20, spinX: 8, spinY: -6 }, 1 / 120);
  }
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  assert.ok(Math.abs(len - 1) < 1e-5, `Quaternion stays normalized after 1000 steps (len=${len})`);
}

{
  // Positive spinX (curves +x right) must sweep front point (0,0,1) toward +x
  const qRight = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qRight, { vx: 0, vy: 0, vz: 0, spinX: 3.0, spinY: 0 }, 0.05);
  const m = quatToMat3(qRight);
  const rotatedX = m[2]; // M * (0,0,1) -> x component is m[2]
  assert.ok(rotatedX > 0.1, `Positive spinX sweeps front face toward +x (got ${rotatedX})`);

  // Positive spinY (lifts +y up) must sweep front point (0,0,1) toward +y
  const qUp = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qUp, { vx: 0, vy: 0, vz: 0, spinX: 0, spinY: 3.0 }, 0.05);
  const mUp = quatToMat3(qUp);
  const rotatedY = mUp[5]; // M * (0,0,1) -> y component is mUp[5]
  assert.ok(rotatedY > 0.1, `Positive spinY sweeps front face toward +y (got ${rotatedY})`);

  // Extreme spin caps visual omega below maxOmega (preventing 60fps aliasing)
  const qFast = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qFast, { vx: 100, vy: 100, vz: 100, spinX: 200, spinY: 200 }, 1 / 60);
  const angleStep = 2 * Math.acos(Math.min(1, Math.abs(qFast[0])));
  const effOmega = angleStep * 60;
  assert.ok(effOmega <= 14.001, `Angular speed capped below maxOmega=14 rad/s (got ${effOmega})`);

  // Reduced motion produces significantly lower angular speed
  const qReduced = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qReduced, { vx: 4, vy: 0, vz: 10, spinX: 4, spinY: 2 }, 1 / 60, { reducedMotion: true });
  const qNormal = new Float64Array([1, 0, 0, 0]);
  stepBallOrientation(qNormal, { vx: 4, vy: 0, vz: 10, spinX: 4, spinY: 2 }, 1 / 60, { reducedMotion: false });
  const angRed = 2 * Math.acos(Math.min(1, Math.abs(qReduced[0])));
  const angNorm = 2 * Math.acos(Math.min(1, Math.abs(qNormal[0])));
  assert.ok(angRed < angNorm * 0.5, `Reduced motion slows visual spin (${angRed} < ${angNorm})`);
}

console.log('Ball pattern unlocks, save validation, spherical mesh & quaternion tests passed.');
