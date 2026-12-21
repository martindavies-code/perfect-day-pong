import assert from 'node:assert/strict';
import {
  ROOM,
  CAMERA_ORDER,
  DEFAULT_CAMERA,
  CAMERA_PRESETS,
  resolveCameraId,
  nextCameraId,
  stepCameraPose,
  createCameraProjector,
  projectWorldPoint,
  unprojectScreenToPlaneZ,
  isSurfaceInwardVisible,
  createBall,
  createPaddle,
  stepBallPhysics,
  createTimedStrikeState,
  timedStrikeClick,
  timedStrikeContact,
  timedStrikeFrame,
  isOnFire,
  ON_FIRE_DURATION,
  TIMED_STRIKE_WINDOW,
  validateAndSanitizeSave,
  createDefaultSave,
  PICKUPS,
  UPGRADES,
} from '../logic.js';
import { courtFrame } from '../playtest.js';

// 1. All 5 camera presets project finite coords and unproject cleanly to z=0.
assert.deepEqual(
  [...CAMERA_ORDER],
  ['classic', 'broadcast', 'low', 'side', 'dynamic'],
  'Expected 5 BBC studio camera presets in canonical order'
);
assert.equal(DEFAULT_CAMERA, 'classic');

const viewports = [
  { width: 1280, height: 720, railLeft: 162, railRight: 162, courtFrameFn: courtFrame },
  { width: 1920, height: 1080, railLeft: 260, railRight: 260, courtFrameFn: courtFrame },
  { width: 390, height: 844, railLeft: 0, railRight: 0, courtFrameFn: courtFrame },
  { width: 844, height: 390, railLeft: 0, railRight: 0, courtFrameFn: courtFrame },
];
for (const vp of viewports) {
  for (const id of CAMERA_ORDER) {
    const pose = stepCameraPose(id, null, { paddleX: 0, paddleY: 0, ballX: 0 });
    const proj = createCameraProjector(pose, vp, ROOM);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const z of [0, ROOM.depth]) {
          const p = projectWorldPoint(proj, sx * ROOM.halfW, sy * ROOM.halfH, z);
          assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.scale), `${id} finite projection`);
        }
      }
    }
    for (let x = -3.5; x <= 3.5; x += 1.75) {
      for (let y = -2.0; y <= 2.0; y += 1.0) {
        const p = projectWorldPoint(proj, x, y, ROOM.playerZ);
        const w = unprojectScreenToPlaneZ(proj, p.x, p.y, ROOM.playerZ);
        assert.ok(Math.abs(w.x - x) < 1e-4, `${id} (${vp.width}x${vp.height}) unproject x mismatch: ${w.x} vs ${x}`);
        assert.ok(Math.abs(w.y - y) < 1e-4, `${id} (${vp.width}x${vp.height}) unproject y mismatch: ${w.y} vs ${y}`);
      }
    }
  }
}

// 2. Cutaway visibility rules and preset cycling.
assert.equal(resolveCameraId('nonexistent'), DEFAULT_CAMERA);
assert.equal(nextCameraId('classic', 1), 'broadcast');
assert.equal(nextCameraId('dynamic', 1), 'classic');
assert.equal(nextCameraId('classic', -1), 'dynamic');

assert.equal(isSurfaceInwardVisible(CAMERA_PRESETS.classic, 'left', ROOM), true, 'Classic shows left wall');
assert.equal(isSurfaceInwardVisible(CAMERA_PRESETS.classic, 'right', ROOM), true, 'Classic shows right wall');
assert.equal(isSurfaceInwardVisible(CAMERA_PRESETS.classic, 'ceiling', ROOM), true, 'Classic shows ceiling');
assert.equal(isSurfaceInwardVisible(CAMERA_PRESETS.classic, 'floor', ROOM), true, 'Classic shows floor');

assert.equal(isSurfaceInwardVisible(CAMERA_PRESETS.broadcast, 'ceiling', ROOM), false, 'Broadcast culls ceiling');
assert.equal(isSurfaceInwardVisible(CAMERA_PRESETS.low, 'floor', ROOM), true, 'Low keeps floor visible');
assert.equal(isSurfaceInwardVisible(CAMERA_PRESETS.side, 'ceiling', ROOM), false, 'Sideline culls ceiling');
assert.equal(isSurfaceInwardVisible(CAMERA_PRESETS.side, 'right', ROOM), false, 'Sideline culls right wall');
for (const id of CAMERA_ORDER) {
  assert.equal(isSurfaceInwardVisible(CAMERA_PRESETS[id], 'floor', ROOM), true, `${id} keeps floor visible`);
}

// 3. Dynamic camera follows paddle/ball smoothly unless reducedMotion is enabled.
const baseDyn = stepCameraPose('dynamic', null, { paddleX: 0, paddleY: 0, ballX: 0, ballY: 0 });
const movedDyn = stepCameraPose('dynamic', baseDyn, {
  paddleX: 2.5,
  paddleY: 1.0,
  ballX: 1.5,
  ballY: 0.5,
  dt: 0.12,
  reducedMotion: false,
});
assert.ok(movedDyn.pos.x > baseDyn.pos.x + 0.15, 'Dynamic camera drifts toward +x paddle/ball');
assert.ok(movedDyn.pos.y > baseDyn.pos.y + 0.05, 'Dynamic camera drifts toward +y paddle/ball');

const rmDyn = stepCameraPose('dynamic', baseDyn, {
  paddleX: 2.5,
  paddleY: 1.0,
  ballX: 1.5,
  ballY: 0.5,
  dt: 0.12,
  reducedMotion: true,
});
assert.equal(rmDyn.pos.x, CAMERA_PRESETS.dynamic.pos.x, 'reducedMotion locks dynamic camera x');
assert.equal(rmDyn.pos.y, CAMERA_PRESETS.dynamic.pos.y, 'reducedMotion locks dynamic camera y');

// 4. Transmission Drive boosts outgoing vz and corner whip |vx| even for mouse players.
assert.equal(PICKUPS.bat_speed.short, 'DRV+');
assert.equal(PICKUPS.tempo_control.short, 'SYN+');
assert.match(UPGRADES.startBatSpeed.name, /Transmission Drive/i);
assert.match(UPGRADES.tempoCharges.name, /Timecode Sync/i);
assert.doesNotMatch(UPGRADES.tempoCharges.desc, /retired/i, 'Player-facing desc must not expose retired parenthetical');

const runReturn = (drive, angle) => {
  const ball = createBall({ x: 0.55, y: 0.0, z: 0.2, vx: 0, vy: 0, vz: -14 });
  const player = createPaddle({ x: 0.0, y: 0.0, width: 1.55, height: 1.1 });
  const opp = createPaddle({ x: 0.0, y: 0.0, z: 16 });
  stepBallPhysics(ball, player, opp, 0.02, {
    playerReturnSpeedScale: drive,
    playerAngleScale: angle,
    maxZSpeed: 40,
  });
  return ball;
};
const bBase = runReturn(1.0, 1.0);
const bDrive = runReturn(1.18, 1.18);
assert.ok(bDrive.vz > bBase.vz, `Transmission Drive increases vz (${bDrive.vz} vs ${bBase.vz})`);
assert.ok(Math.abs(bDrive.vx) > Math.abs(bBase.vx), `Transmission Drive increases corner whip |vx| (${bDrive.vx} vs ${bBase.vx})`);

// Verify single-stack pickup (+9%) & single-level upgrade (+5%) math scales cleanly.
const bStack1 = runReturn(1.09, 1.09);
const bLvl1 = runReturn(1.05, 1.05);
assert.ok(bStack1.vz > bLvl1.vz && bLvl1.vz > bBase.vz, 'Transmission Drive scales monotonically');

// 5. Timecode Sync widens Reap window and extends ON FIRE duration.
const wideWin = TIMED_STRIKE_WINDOW * 1.44;
const longFire = ON_FIRE_DURATION + 2.4;
const tsDefault = createTimedStrikeState();
timedStrikeClick(tsDefault, 1.0);
const defHit = timedStrikeContact(tsDefault, 1.25);
assert.equal(defHit.timed, false, 'Default window rejects 0.25s early click');

const tsWide = createTimedStrikeState();
timedStrikeClick(tsWide, 1.0, { windowSec: wideWin, fireDurationSec: longFire });
const wideHit = timedStrikeContact(tsWide, 1.25, { windowSec: wideWin, fireDurationSec: longFire });
assert.equal(wideHit.timed, true, 'Timecode Sync accepts 0.25s early click');

// Build a 3-hit streak with extended fireDurationSec and verify ON FIRE stays lit past 5.0s.
const tsFire = createTimedStrikeState();
for (let i = 0; i < 3; i++) {
  const t = 2.0 + i * 0.5;
  timedStrikeClick(tsFire, t, { windowSec: wideWin, fireDurationSec: longFire });
  timedStrikeContact(tsFire, t + 0.05, { windowSec: wideWin, fireDurationSec: longFire });
}
assert.equal(isOnFire(tsFire, 3.05 + 5.5), true, 'Extended ON FIRE stays lit at +5.5s');
timedStrikeFrame(tsFire, 3.05 + 7.5, { windowSec: wideWin, fireDurationSec: longFire });
assert.equal(isOnFire(tsFire, 3.05 + 7.5), false, 'Extended ON FIRE expires after 7.4s');

// 6. Save validation preserves valid camera, sanitizes invalid values, and preserves legacy upgrade keys.
const d = createDefaultSave();
d.totalEarned = 500;
d.settings.camera = 'side';
d.upgradeLevels.startBatSpeed = 2;
d.upgradeLevels.tempoCharges = 3;
const clean = validateAndSanitizeSave(d);
assert.equal(clean.ok, true);
assert.equal(clean.save.settings.camera, 'side');
assert.equal(clean.save.upgradeLevels.startBatSpeed, 2);
assert.equal(clean.save.upgradeLevels.tempoCharges, 3);

d.settings.camera = 'orbit_invalid';
const fallback = validateAndSanitizeSave(d);
assert.equal(fallback.ok, true);
assert.equal(fallback.save.settings.camera, 'classic');

console.log('Camera, ray unprojection, Transmission Drive & Timecode Sync tests passed.');
