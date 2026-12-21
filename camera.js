/**
 * Pure, zero-dependency 3D broadcast camera module for Perfect Day Pong.
 * Defines 5 BBC Studio 10 camera presets, damped ball/paddle tracking for
 * Cam 5 · Dynamic, exact ray-plane unprojection onto z = ROOM.playerZ, and
 * inward-facing studio wall cutaway visibility helpers.
 *
 * Shared safely by logic.js, input.js, audio.js, renderer-2d.js, and
 * renderer-three.js with zero DOM or Three.js dependencies.
 */

export const DEFAULT_ROOM = Object.freeze({
  width: 8.0,
  height: 5.0,
  depth: 16.0,
  halfW: 4.0,
  halfH: 2.5,
  playerZ: 0.0,
  opponentZ: 16.0,
  cameraZ: -3.4,
});

export const DEFAULT_CAMERA = 'classic';

export const CAMERA_ORDER = Object.freeze([
  'classic',
  'broadcast',
  'low',
  'side',
  'dynamic',
]);

export const CAMERA_PRESETS = Object.freeze({
  classic: Object.freeze({
    id: 'classic',
    short: 'CAM 1',
    name: 'Cam 1 · Classic',
    blurb: 'Straight-on Studio 10 baseline.',
    isAxialDefault: true,
    dynamic: false,
    pos: Object.freeze({ x: 0, y: 0, z: -3.4 }),
    lookAt: Object.freeze({ x: 0, y: 0, z: 7.0 }),
  }),
  broadcast: Object.freeze({
    id: 'broadcast',
    short: 'CAM 2',
    name: 'Cam 2 · Broadcast',
    blurb: 'Elevated gantry view looking down into Studio 10.',
    isAxialDefault: false,
    dynamic: false,
    pos: Object.freeze({ x: 0, y: 4.35, z: -6.4 }),
    lookAt: Object.freeze({ x: 0, y: -0.55, z: 7.6 }),
  }),
  low: Object.freeze({
    id: 'low',
    short: 'CAM 3',
    name: 'Cam 3 · Low Angle',
    blurb: 'Dramatic floor-level sports camera looking up.',
    isAxialDefault: false,
    dynamic: false,
    pos: Object.freeze({ x: 0, y: -2.05, z: -4.4 }),
    lookAt: Object.freeze({ x: 0, y: 0.45, z: 8.4 }),
  }),
  side: Object.freeze({
    id: 'side',
    short: 'CAM 4',
    name: 'Cam 4 · Sideline',
    blurb: 'Oblique three-quarter angle across the court.',
    isAxialDefault: false,
    dynamic: false,
    pos: Object.freeze({ x: 5.5, y: 3.1, z: -5.4 }),
    lookAt: Object.freeze({ x: -0.35, y: -0.25, z: 7.4 }),
  }),
  dynamic: Object.freeze({
    id: 'dynamic',
    short: 'CAM 5',
    name: 'Cam 5 · Dynamic',
    blurb: 'Subtle ball-tracking drift (static under Reduced Motion).',
    isAxialDefault: false,
    dynamic: true,
    pos: Object.freeze({ x: 0, y: 0.85, z: -3.55 }),
    lookAt: Object.freeze({ x: 0, y: -0.1, z: 7.8 }),
  }),
});

export const CAMERA_LIST = Object.freeze(CAMERA_ORDER.map((id) => CAMERA_PRESETS[id]));

export function resolveCameraId(id) {
  return CAMERA_PRESETS[id] ? id : DEFAULT_CAMERA;
}

export function nextCameraId(id, dir = 1) {
  const cur = resolveCameraId(id);
  const idx = CAMERA_ORDER.indexOf(cur);
  const step = dir < 0 ? -1 : 1;
  return CAMERA_ORDER[(idx + step + CAMERA_ORDER.length) % CAMERA_ORDER.length];
}

function normalize(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function computeCameraBasis(pos, lookAt) {
  const forward = normalize({
    x: lookAt.x - pos.x,
    y: lookAt.y - pos.y,
    z: lookAt.z - pos.z,
  });
  const worldUp = { x: 0, y: 1, z: 0 };
  // cross(worldUp, forward) yields +x right when looking along +z.
  const right = normalize(cross(worldUp, forward));
  const up = cross(forward, right);
  return {
    pos: { x: pos.x, y: pos.y, z: pos.z },
    lookAt: { x: lookAt.x, y: lookAt.y, z: lookAt.z },
    forward,
    right,
    up,
  };
}

export function stepCameraPose(
  cameraId,
  prevPose,
  { paddleX = 0, paddleY = 0, ballX = 0, ballY = 0, dt = 1 / 60, reducedMotion = false } = {}
) {
  const id = resolveCameraId(cameraId);
  const preset = CAMERA_PRESETS[id];

  let targetPos;
  let targetLook;
  if (preset.dynamic && !reducedMotion) {
    targetPos = {
      x: paddleX * 0.36 + ballX * 0.16,
      y: 0.85 + paddleY * 0.22 + ballY * 0.08,
      z: -3.55,
    };
    targetLook = {
      x: paddleX * 0.12 + ballX * 0.06,
      y: -0.1 + paddleY * 0.08,
      z: 7.8,
    };
  } else {
    targetPos = { ...preset.pos };
    targetLook = { ...preset.lookAt };
  }

  // Instant broadcast vision-mixer cut when changing cameras or under reduced motion.
  if (!prevPose || prevPose.id !== id || reducedMotion) {
    return {
      id,
      short: preset.short,
      name: preset.name,
      isAxialDefault: Boolean(preset.isAxialDefault),
      dynamic: Boolean(preset.dynamic),
      pos: targetPos,
      lookAt: targetLook,
    };
  }

  const alpha = 1 - Math.exp(-11 * Math.max(0, dt));
  const lerp = (a, b) => a + (b - a) * alpha;
  return {
    id,
    short: preset.short,
    name: preset.name,
    isAxialDefault: Boolean(preset.isAxialDefault),
    dynamic: Boolean(preset.dynamic),
    pos: {
      x: lerp(prevPose.pos.x, targetPos.x),
      y: lerp(prevPose.pos.y, targetPos.y),
      z: lerp(prevPose.pos.z, targetPos.z),
    },
    lookAt: {
      x: lerp(prevPose.lookAt.x, targetLook.x),
      y: lerp(prevPose.lookAt.y, targetLook.y),
      z: lerp(prevPose.lookAt.z, targetLook.z),
    },
  };
}

function defaultCourtFrame(width, height, room) {
  const s = Math.min((width * 0.88 * 0.5) / room.halfW, (height * 0.88 * 0.5) / room.halfH);
  return { scaleX: s, scaleY: s, scaleBall: s };
}

export function createCameraProjector(
  pose,
  { width, height, courtFrameFn = null, railLeft = 0, railRight = 0 } = {},
  room = DEFAULT_ROOM
) {
  const p = pose || CAMERA_PRESETS[DEFAULT_CAMERA];
  const cf = courtFrameFn ? courtFrameFn(width, height, room) : defaultCourtFrame(width, height, room);
  const camDist = 0 - room.cameraZ;

  if (p.isAxialDefault) {
    return {
      id: p.id,
      isAxialDefault: true,
      width,
      height,
      cf,
      camDist,
      cameraZ: room.cameraZ,
      pos: { x: 0, y: 0, z: room.cameraZ },
      lookAt: { x: 0, y: 0, z: 7.0 },
      forward: { x: 0, y: 0, z: 1 },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 },
    };
  }

  const liveBasis = computeCameraBasis(p.pos, p.lookAt);
  const neutralPreset = CAMERA_PRESETS[resolveCameraId(p.id)];
  const nBasis = computeCameraBasis(neutralPreset.pos, neutralPreset.lookAt);

  // Frame the full court volume using the preset's neutral basis so Cam 5
  // dynamic tracking never zooms or breathes erratically.
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  const zVals = [-0.15, room.depth];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const z of zVals) {
        const w = {
          x: sx * room.halfW - nBasis.pos.x,
          y: sy * room.halfH - nBasis.pos.y,
          z: z - nBasis.pos.z,
        };
        const dz = Math.max(0.45, dot(w, nBasis.forward));
        const u = dot(w, nBasis.right) / dz;
        const v = dot(w, nBasis.up) / dz;
        if (u < uMin) uMin = u;
        if (u > uMax) uMax = u;
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      }
    }
  }

  const uMid = 0.5 * (uMin + uMax);
  const vMid = 0.5 * (vMin + vMax);
  const uSpan = Math.max(0.2, uMax - uMin);
  const vSpan = Math.max(0.2, vMax - vMin);

  let safeX0;
  let safeX1;
  let safeY0;
  let safeY1;
  if (railLeft > 0 || railRight > 0) {
    safeX0 = railLeft + 14;
    safeX1 = width - railRight - 14;
    safeY0 = 46;
    safeY1 = height - 38;
  } else if (height > width && width <= 600) {
    // On main, portrait viewports give #game-canvas its own grid row strictly
    // between #hud-top and #hud-bottom, so no HUD overlaps the canvas.
    safeX0 = width * 0.03;
    safeX1 = width * 0.97;
    safeY0 = height * 0.04;
    safeY1 = height * 0.96;
  } else {
    safeX0 = width * 0.06;
    safeX1 = width * 0.94;
    safeY0 = 44;
    safeY1 = height - 18;
  }

  const availW = Math.max(120, (safeX1 - safeX0) * 0.94);
  const availH = Math.max(120, (safeY1 - safeY0) * 0.94);
  const centerX = 0.5 * (safeX0 + safeX1);
  const centerY = 0.5 * (safeY0 + safeY1);
  const focal = Math.min(availW / uSpan, availH / vSpan);

  return {
    id: p.id,
    isAxialDefault: false,
    width,
    height,
    pos: liveBasis.pos,
    lookAt: liveBasis.lookAt,
    forward: liveBasis.forward,
    right: liveBasis.right,
    up: liveBasis.up,
    uMid,
    vMid,
    focal,
    centerX,
    centerY,
  };
}

export function projectWorldPoint(proj, x, y, z, shakeX = 0, shakeY = 0) {
  if (proj.isAxialDefault) {
    const dz = Math.max(0.45, z - proj.cameraZ);
    const sx = proj.width * 0.5 + (x - shakeX) * ((proj.cf.scaleX * proj.camDist) / dz);
    const sy = proj.height * 0.5 - (y - shakeY) * ((proj.cf.scaleY * proj.camDist) / dz);
    const scale = (proj.cf.scaleBall * proj.camDist) / dz;
    return { x: sx, y: sy, scale, dz };
  }

  const wx = x - shakeX - proj.pos.x;
  const wy = y - shakeY - proj.pos.y;
  const wz = z - proj.pos.z;
  const cx = wx * proj.right.x + wy * proj.right.y + wz * proj.right.z;
  const cy = wx * proj.up.x + wy * proj.up.y + wz * proj.up.z;
  const dz = Math.max(0.45, wx * proj.forward.x + wy * proj.forward.y + wz * proj.forward.z);
  const u = cx / dz;
  const v = cy / dz;
  return {
    x: proj.centerX + (u - proj.uMid) * proj.focal,
    y: proj.centerY - (v - proj.vMid) * proj.focal,
    scale: proj.focal / dz,
    dz,
  };
}

export function unprojectScreenToPlaneZ(proj, screenX, screenY, planeZ = 0) {
  if (proj.isAxialDefault) {
    const dz = Math.max(0.45, planeZ - proj.cameraZ);
    return {
      x: ((screenX - proj.width * 0.5) * dz) / (proj.cf.scaleX * proj.camDist),
      y: -((screenY - proj.height * 0.5) * dz) / (proj.cf.scaleY * proj.camDist),
    };
  }

  const u = (screenX - proj.centerX) / proj.focal + proj.uMid;
  const v = -(screenY - proj.centerY) / proj.focal + proj.vMid;
  const dx = proj.forward.x + u * proj.right.x + v * proj.up.x;
  const dy = proj.forward.y + u * proj.right.y + v * proj.up.y;
  const dz = proj.forward.z + u * proj.right.z + v * proj.up.z;
  const safeDz = Math.abs(dz) < 0.12 ? (dz < 0 ? -0.12 : 0.12) : dz;
  const t = Math.max(0.1, (planeZ - proj.pos.z) / safeDz);
  return {
    x: proj.pos.x + t * dx,
    y: proj.pos.y + t * dy,
  };
}

export function isSurfaceInwardVisible(pose, surface, room = DEFAULT_ROOM) {
  const pos = pose?.pos || CAMERA_PRESETS[DEFAULT_CAMERA].pos;
  if (surface === 'floor') return pos.y > -room.halfH + 0.08;
  if (surface === 'ceiling') return pos.y < room.halfH - 0.12;
  if (surface === 'left') return pos.x > -room.halfW + 0.12;
  if (surface === 'right') return pos.x < room.halfW - 0.12;
  return true;
}
