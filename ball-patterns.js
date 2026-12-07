/**
 * Pure 3D spherical ball patterns, quaternion spin math, and stat-based unlocks.
 * Runs cleanly in both Browser and Node.js tests with zero DOM dependencies
 * except `drawPatternedBall(ctx, ...)` when called by a Canvas 2D renderer.
 */

export const DEFAULT_BALL_PATTERN = 'boing';

export const BALL_PATTERN_LIST = [
  {
    id: 'boing',
    name: 'Boing Ball',
    blurb: 'Red and white checkered sphere, the 1984 Amiga demo ball. The default.',
    requirementText: 'Default ball',
    isUnlocked: () => true,
    progressText: () => 'Unlocked',
  },
  {
    id: 'tango78',
    name: "Tango '78",
    blurb: '1978 curved-triad football panels, a ball skin built to read every curve.',
    requirementText: 'Unlocked from start',
    isUnlocked: () => true,
    progressText: () => 'Unlocked',
  },
  {
    id: 'telstar70',
    name: 'Classic Panels',
    blurb: '1970 twelve-pentagon monochrome panels.',
    requirementText: 'Unlocked from start',
    isUnlocked: () => true,
    progressText: () => 'Unlocked',
  },
  {
    id: 'testcard',
    name: 'BBC Test Card',
    blurb: 'Equatorial 7-bar broadcast test strip with polar crosshairs.',
    requirementText: 'Finish 1 run or win 1 match',
    isUnlocked: (stats) => (stats?.matchesWon || 0) >= 1 || (stats?.runsPlayed || 0) >= 1,
    progressText: (stats) => `${Math.min(1, Math.max(stats?.matchesWon || 0, stats?.runsPlayed || 0))}/1`,
  },
  {
    id: 'globe97',
    name: 'Continuity Globe',
    blurb: 'BBC Sport latitude & longitude graticule in championship gold and cobalt.',
    requirementText: 'Score 15 career points',
    isUnlocked: (stats) => (stats?.pointsScored || 0) >= 15,
    progressText: (stats) => `${Math.min(15, stats?.pointsScored || 0)}/15 pts`,
  },
  {
    id: 'starman',
    name: 'Aladdin Bolt',
    blurb: 'Twin geometric lightning bolts in signal crimson and BBC cerulean.',
    requirementText: 'Win 5 career matches',
    isUnlocked: (stats) => (stats?.matchesWon || 0) >= 5,
    progressText: (stats) => `${Math.min(5, stats?.matchesWon || 0)}/5 wins`,
  },
  {
    id: 'charter_gold',
    name: 'Royal Charter Gold',
    blurb: 'Championship Tango triads in obsidian and brushed gold.',
    requirementText: 'Defeat Lou Reed',
    isUnlocked: (stats) => (stats?.louReedWins || 0) >= 1 || (stats?.runsWon || 0) >= 1,
    progressText: (stats) => `${Math.min(1, Math.max(stats?.louReedWins || 0, stats?.runsWon || 0))}/1`,
  },
];

export const BALL_PATTERNS = Object.fromEntries(BALL_PATTERN_LIST.map((p) => [p.id, p]));

export function isBallPatternUnlocked(id, saveDoc) {
  const def = BALL_PATTERNS[id];
  if (!def) return false;
  return Boolean(def.isUnlocked(saveDoc?.stats || {}));
}

export function getUnlockedBallPatternIds(saveDoc) {
  return BALL_PATTERN_LIST.filter((p) => isBallPatternUnlocked(p.id, saveDoc)).map((p) => p.id);
}

export function resolveActiveBallPattern(saveDoc) {
  const pref = saveDoc?.settings?.ballPattern;
  if (typeof pref === 'string' && isBallPatternUnlocked(pref, saveDoc)) {
    return pref;
  }
  return DEFAULT_BALL_PATTERN;
}

export function getBallPatternProgress(id, saveDoc) {
  const def = BALL_PATTERNS[id];
  if (!def) return { unlocked: false, requirementText: '', progressText: '' };
  const stats = saveDoc?.stats || {};
  return {
    unlocked: Boolean(def.isUnlocked(stats)),
    requirementText: def.requirementText,
    progressText: def.progressText(stats),
  };
}

// ============================================================================
// 3D QUATERNION ORIENTATION & WAGON-WHEEL-SAFE SPIN MATH
// Coordinate frame: +x right, +y up, +z toward camera (visible disc z > 0)
// ============================================================================

export function createBallOrientation() {
  const w = 0.96;
  const x = 0.16;
  const y = 0.22;
  const z = 0.04;
  const inv = 1 / Math.hypot(w, x, y, z);
  return new Float64Array([w * inv, x * inv, y * inv, z * inv]);
}

export function stepBallOrientation(q, ball, dt, { reducedMotion = false } = {}) {
  if (!q || !ball || dt <= 0) return q;
  // Integrate pure rigid-body angular velocity (omegaX, omegaY, omegaZ) in
  // camera-facing right-handed coords (+x right, +y up, +z toward viewer).
  // Zero angular velocity keeps the sphere dead-still (knuckleball / flat serve).
  const wx = ball.omegaX || 0;
  const wy = ball.omegaY || 0;
  const wz = ball.omegaZ || 0;

  const rawMag = Math.hypot(wx, wy, wz);
  if (rawMag <= 1e-6) return q;

  // Tango '78 / Classic Panels have 5-fold symmetry (72 deg period -> 36 deg/frame
  // Nyquist limit at 60 Hz). Cap visual step rate smoothly below aliasing while
  // preserving the exact 3D spin axis.
  const maxVisualOmega = reducedMotion ? 5.0 : 20.0;
  const motionScale = reducedMotion ? 0.35 : 0.75;
  const visOmega = maxVisualOmega * Math.tanh((rawMag * motionScale) / maxVisualOmega);

  const ux = wx / rawMag;
  const uy = wy / rawMag;
  const uz = wz / rawMag;

  const halfAngle = 0.5 * visOmega * dt;
  const s = Math.sin(halfAngle);
  const dw = Math.cos(halfAngle);
  const dx = ux * s;
  const dy = uy * s;
  const dz = uz * s;

  const qw = q[0];
  const qx = q[1];
  const qy = q[2];
  const qz = q[3];

  // World-space incremental rotation: q_next = dq * q
  let nw = dw * qw - dx * qx - dy * qy - dz * qz;
  let nx = dw * qx + dx * qw + dy * qz - dz * qy;
  let ny = dw * qy - dx * qz + dy * qw + dz * qx;
  let nz = dw * qz + dx * qy - dy * qx + dz * qw;

  const norm = Math.hypot(nw, nx, ny, nz) || 1;
  const inv = 1 / norm;
  q[0] = nw * inv;
  q[1] = nx * inv;
  q[2] = ny * inv;
  q[3] = nz * inv;
  return q;
}

export function quatToMat3(q, out9 = new Float32Array(9)) {
  const w = q[0];
  const x = q[1];
  const y = q[2];
  const z = q[3];
  const xx = x * x;
  const yy = y * y;
  const zz = z * z;
  const xy = x * y;
  const xz = x * z;
  const yz = y * z;
  const wx = w * x;
  const wy = w * y;
  const wz = w * z;

  out9[0] = 1 - 2 * (yy + zz);
  out9[1] = 2 * (xy - wz);
  out9[2] = 2 * (xz + wy);
  out9[3] = 2 * (xy + wz);
  out9[4] = 1 - 2 * (xx + zz);
  out9[5] = 2 * (yz - wx);
  out9[6] = 2 * (xz - wy);
  out9[7] = 2 * (yz + wx);
  out9[8] = 1 - 2 * (xx + yy);
  return out9;
}

// ============================================================================
// PRECOMPUTED 3D SPHERICAL MESHES (BUILT ONCE AT MODULE LOAD)
// ============================================================================

function norm3(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sub3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function flattenPoints(pts) {
  const arr = new Float32Array(pts.length * 3);
  for (let i = 0; i < pts.length; i++) {
    arr[i * 3] = pts[i][0];
    arr[i * 3 + 1] = pts[i][1];
    arr[i * 3 + 2] = pts[i][2];
  }
  return arr;
}

function buildIcosahedron() {
  const phi = (1 + Math.sqrt(5)) * 0.5;
  const rawVerts = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ];
  const verts = rawVerts.map(([x, y, z]) => norm3(x, y, z));
  const rawFaces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  // Ensure every triangle is strictly outward-CCW
  const faces = rawFaces.map(([ia, ib, ic]) => {
    const a = verts[ia];
    const b = verts[ib];
    const c = verts[ic];
    const h = norm3(a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]);
    const cr = cross3(sub3(b, a), sub3(c, a));
    return dot3(cr, h) >= 0 ? [ia, ib, ic] : [ia, ic, ib];
  });
  return { verts, faces };
}

function buildTangoMeshes(ico) {
  const alpha = 0.515; // ~29.5 deg concave arc radius around each icosahedron vertex
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);
  const steps = 5;
  const outer = [];
  const inner = [];

  for (const [ia, ib, ic] of ico.faces) {
    const corners = [ico.verts[ia], ico.verts[ib], ico.verts[ic]];
    const center = norm3(
      corners[0][0] + corners[1][0] + corners[2][0],
      corners[0][1] + corners[1][1] + corners[2][1],
      corners[0][2] + corners[1][2] + corners[2][2]
    );
    const polyPts = [];
    // Trace concave arcs around corners in reverse triangle edge order A -> C -> B
    // so edge endpoints link cleanly along edges AC, CB, BA
    const arcOrder = [
      [corners[0], corners[1], corners[2]], // corner A: AB -> AC
      [corners[2], corners[0], corners[1]], // corner C: CA -> CB
      [corners[1], corners[2], corners[0]], // corner B: BC -> BA
    ];
    for (const [P, Q, R] of arcOrder) {
      const qDotP = dot3(Q, P);
      const rDotP = dot3(R, P);
      const tQ = norm3(Q[0] - qDotP * P[0], Q[1] - qDotP * P[1], Q[2] - qDotP * P[2]);
      const tR = norm3(R[0] - rDotP * P[0], R[1] - rDotP * P[1], R[2] - rDotP * P[2]);
      for (let s = 0; s < steps; s++) {
        const f = 0.05 + (0.9 * s) / (steps - 1);
        const dir = norm3(
          tQ[0] * (1 - f) + tR[0] * f,
          tQ[1] * (1 - f) + tR[1] * f,
          tQ[2] * (1 - f) + tR[2] * f
        );
        polyPts.push([
          P[0] * cosA + dir[0] * sinA,
          P[1] * cosA + dir[1] * sinA,
          P[2] * cosA + dir[2] * sinA,
        ]);
      }
    }
    const innerPts = polyPts.map((pt) => norm3(
      center[0] * 0.44 + pt[0] * 0.56,
      center[1] * 0.44 + pt[1] * 0.56,
      center[2] * 0.44 + pt[2] * 0.56
    ));
    outer.push({ center, verts: flattenPoints(polyPts), count: polyPts.length });
    inner.push({ center, verts: flattenPoints(innerPts), count: innerPts.length });
  }
  return { outer, inner };
}

function buildTelstarMeshes(ico) {
  const radius = 0.375; // ~21.5 deg spherical pentagons
  const cosR = Math.cos(radius);
  const sinR = Math.sin(radius);
  const pentagons = [];

  for (let vi = 0; vi < ico.verts.length; vi++) {
    const P = ico.verts[vi];
    const neighbors = [];
    for (let j = 0; j < ico.verts.length; j++) {
      if (j === vi) continue;
      if (dot3(P, ico.verts[j]) > 0.3) neighbors.push(ico.verts[j]);
    }
    // Orthonormal tangent basis (u, v) around P
    const ref = Math.abs(P[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = norm3(...cross3(ref, P));
    const v = norm3(...cross3(P, u));
    neighbors.sort((a, b) => {
      const angA = Math.atan2(dot3(a, v), dot3(a, u));
      const angB = Math.atan2(dot3(b, v), dot3(b, u));
      return angA - angB;
    });
    const pts = [];
    for (let i = 0; i < neighbors.length; i++) {
      const n1 = neighbors[i];
      const n2 = neighbors[(i + 1) % neighbors.length];
      const d1 = dot3(n1, P);
      const t1 = norm3(n1[0] - d1 * P[0], n1[1] - d1 * P[1], n1[2] - d1 * P[2]);
      const d2 = dot3(n2, P);
      const t2 = norm3(n2[0] - d2 * P[0], n2[1] - d2 * P[1], n2[2] - d2 * P[2]);
      const tMid = norm3(t1[0] + t2[0], t1[1] + t2[1], t1[2] + t2[2]);
      pts.push([P[0] * cosR + t1[0] * sinR, P[1] * cosR + t1[1] * sinR, P[2] * cosR + t1[2] * sinR]);
      pts.push([P[0] * cosR + tMid[0] * sinR, P[1] * cosR + tMid[1] * sinR, P[2] * cosR + tMid[2] * sinR]);
    }
    pentagons.push({ center: P, verts: flattenPoints(pts), count: pts.length });
  }
  return pentagons;
}

function sphPoint(lon, lat) {
  const cl = Math.cos(lat);
  return [cl * Math.sin(lon), Math.sin(lat), cl * Math.cos(lon)];
}

function buildSphericalQuad(lon0, lon1, lat0, lat1, subLon = 3, subLat = 2) {
  const pts = [];
  for (let i = 0; i < subLon; i++) pts.push(sphPoint(lon0 + ((lon1 - lon0) * i) / subLon, lat0));
  for (let j = 0; j < subLat; j++) pts.push(sphPoint(lon1, lat0 + ((lat1 - lat0) * j) / subLat));
  for (let i = 0; i < subLon; i++) pts.push(sphPoint(lon1 - ((lon1 - lon0) * i) / subLon, lat1));
  for (let j = 0; j < subLat; j++) pts.push(sphPoint(lon0, lat1 - ((lat1 - lat0) * j) / subLat));
  const center = sphPoint((lon0 + lon1) * 0.5, (lat0 + lat1) * 0.5);
  return { center, verts: flattenPoints(pts), count: pts.length };
}

function buildPolarRing(signY, radiusRad, segments = 18) {
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([Math.sin(radiusRad) * Math.cos(a), signY * Math.cos(radiusRad), Math.sin(radiusRad) * Math.sin(a)]);
  }
  return { verts: flattenPoints(pts), count: pts.length, closed: true };
}

function buildTestCardMeshes() {
  const cols = ['#8a8a86', '#b7a400', '#00a3a3', '#00923f', '#a3007b', '#c01c1c', '#1c3fa0'];
  const deg = Math.PI / 180;
  const latMin = -24 * deg;
  const latMax = 24 * deg;
  const rimMin = 24 * deg;
  const rimMax = 32 * deg;
  const barPolys = [];
  const trimPolys = [];
  for (let i = 0; i < cols.length; i++) {
    const lon0 = -Math.PI + (i * Math.PI * 2) / cols.length;
    const lon1 = -Math.PI + ((i + 1) * Math.PI * 2) / cols.length;
    barPolys.push({ color: cols[i], ...buildSphericalQuad(lon0, lon1, latMin, latMax, 3, 2) });
    trimPolys.push(buildSphericalQuad(lon0, lon1, rimMin, rimMax, 3, 1));
    trimPolys.push(buildSphericalQuad(lon0, lon1, -rimMax, -rimMin, 3, 1));
  }
  const polarRings = [
    buildPolarRing(1, 20 * deg, 16),
    buildPolarRing(-1, 20 * deg, 16),
  ];
  const polarCross = [
    flattenPoints([sphPoint(0, 90 * deg - 18 * deg), sphPoint(Math.PI, 90 * deg - 18 * deg)]),
    flattenPoints([sphPoint(Math.PI * 0.5, 90 * deg - 18 * deg), sphPoint(-Math.PI * 0.5, 90 * deg - 18 * deg)]),
    flattenPoints([sphPoint(0, -90 * deg + 18 * deg), sphPoint(Math.PI, -90 * deg + 18 * deg)]),
    flattenPoints([sphPoint(Math.PI * 0.5, -90 * deg + 18 * deg), sphPoint(-Math.PI * 0.5, -90 * deg + 18 * deg)]),
  ];
  return { barPolys, trimPolys, polarRings, polarCross };
}

// Boing Ball: 8 longitude bands x 8 latitude bands, alternating red/white.
// Only the red checks are drawn; the white shows through from the base fill.
function buildBoingMeshes() {
  const deg = Math.PI / 180;
  const checks = [];
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      if ((i + j) % 2 !== 0) continue;
      const lon0 = -Math.PI + (i * Math.PI * 2) / 8;
      const lon1 = -Math.PI + ((i + 1) * Math.PI * 2) / 8;
      const lat0 = (-90 + j * 22.5) * deg;
      const lat1 = (-90 + (j + 1) * 22.5) * deg;
      checks.push(buildSphericalQuad(lon0, lon1, lat0, lat1, 4, 3));
    }
  }
  return { checks };
}

function buildGlobeMeshes() {
  const deg = Math.PI / 180;
  const eqBand = [];
  for (let i = 0; i < 8; i++) {
    const lon0 = (i * Math.PI * 2) / 8;
    const lon1 = ((i + 1) * Math.PI * 2) / 8;
    eqBand.push(buildSphericalQuad(lon0, lon1, -7 * deg, 7 * deg, 3, 1));
  }
  const meridians = [];
  for (let m = 0; m < 6; m++) {
    const lon = (m * Math.PI) / 3;
    const pts = [];
    for (let j = 0; j <= 20; j++) {
      const lat = -Math.PI * 0.5 + (Math.PI * j) / 20;
      pts.push(sphPoint(lon, lat));
    }
    meridians.push({ verts: flattenPoints(pts), count: pts.length, closed: false });
  }
  const latitudes = [-36 * deg, 36 * deg].map((lat) => {
    const pts = [];
    for (let i = 0; i < 24; i++) {
      pts.push(sphPoint((i / 24) * Math.PI * 2, lat));
    }
    return { verts: flattenPoints(pts), count: pts.length, closed: true };
  });
  const pips = [];
  for (let k = 0; k < 4; k++) {
    const l = k * Math.PI * 0.5;
    pips.push(buildSphericalQuad(l - 7 * deg, l + 7 * deg, -11 * deg, 11 * deg, 2, 2));
  }
  return { eqBand, meridians, latitudes, pips };
}

function mapSphPolygon(lonDegCenter, latDegCenter, pointsDeg) {
  const deg = Math.PI / 180;
  const pts = pointsDeg.map(([dlon, dlat]) => sphPoint((lonDegCenter + dlon) * deg, (latDegCenter + dlat) * deg));
  const center = sphPoint(lonDegCenter * deg, latDegCenter * deg);
  return { center, verts: flattenPoints(pts), count: pts.length };
}

function buildStarmanMeshes() {
  const boltShape = [
    [6, 46], [-18, 4], [-2, 4], [-14, -46], [20, -2], [2, -2],
  ];
  const bolts = [
    { color: '#e11d48', ...mapSphPolygon(0, 4, boltShape) },
    { color: '#2ea8ff', ...mapSphPolygon(180, -4, boltShape) },
  ];
  const deg = Math.PI / 180;
  const seam = [];
  for (let i = 0; i < 8; i++) {
    const lon = (i * Math.PI * 2) / 8 + Math.PI / 8;
    seam.push(buildSphericalQuad(lon - 5 * deg, lon + 5 * deg, -5 * deg, 5 * deg, 1, 1));
  }
  return { bolts, seam };
}

const ICO = buildIcosahedron();
const TANGO_MESH = buildTangoMeshes(ICO);
const TELSTAR_MESH = buildTelstarMeshes(ICO);
const TESTCARD_MESH = buildTestCardMeshes();
const GLOBE_MESH = buildGlobeMeshes();
const BOING_MESH = buildBoingMeshes();
const STARMAN_MESH = buildStarmanMeshes();

export function getPatternMeshStats(id) {
  if (id === 'boing') {
    return { polygonCount: BOING_MESH.checks.length, innerCount: 0, sampleVerts: BOING_MESH.checks[0].verts };
  }
  if (id === 'tango78' || id === 'charter_gold') {
    return { polygonCount: TANGO_MESH.outer.length, innerCount: TANGO_MESH.inner.length, sampleVerts: TANGO_MESH.outer[0].verts };
  }
  if (id === 'telstar70') {
    return { polygonCount: TELSTAR_MESH.length, innerCount: 0, sampleVerts: TELSTAR_MESH[0].verts };
  }
  if (id === 'testcard') {
    return { polygonCount: TESTCARD_MESH.barPolys.length, innerCount: TESTCARD_MESH.trimPolys.length, sampleVerts: TESTCARD_MESH.barPolys[0].verts };
  }
  if (id === 'globe97') {
    return { polygonCount: GLOBE_MESH.eqBand.length, innerCount: GLOBE_MESH.pips.length, sampleVerts: GLOBE_MESH.eqBand[0].verts };
  }
  if (id === 'starman') {
    return { polygonCount: STARMAN_MESH.bolts.length, innerCount: STARMAN_MESH.seam.length, sampleVerts: STARMAN_MESH.bolts[0].verts };
  }
  return { polygonCount: 0, innerCount: 0, sampleVerts: new Float32Array(0) };
}

// ============================================================================
// HORIZON-SAFE ZERO-ALLOCATION SPHERICAL RENDERER
// ============================================================================

const MAX_VERTS = 64;
const SCRATCH_PX = new Float32Array(MAX_VERTS);
const SCRATCH_PY = new Float32Array(MAX_VERTS);
const SCRATCH_PZ = new Float32Array(MAX_VERTS);
const CLIP_X = new Float32Array(MAX_VERTS * 2);
const CLIP_Y = new Float32Array(MAX_VERTS * 2);
const DEFAULT_MAT3 = quatToMat3(createBallOrientation());

function appendLimbArc(x0, y0, x1, y1, outX, outY, outCount) {
  const a0 = Math.atan2(y0, x0);
  const a1 = Math.atan2(y1, x1);
  let diff = a1 - a0;
  if (diff > Math.PI) diff -= Math.PI * 2;
  else if (diff < -Math.PI) diff += Math.PI * 2;
  const segs = Math.abs(diff) > 0.42 ? 3 : Math.abs(diff) > 0.2 ? 2 : 0;
  let n = outCount;
  for (let k = 1; k <= segs; k++) {
    const a = a0 + (diff * k) / (segs + 1);
    if (n < MAX_VERTS * 2) {
      outX[n] = Math.cos(a);
      outY[n] = Math.sin(a);
      n += 1;
    }
  }
  return n;
}

function projectClippedPolygon(ctx, cx, cy, bRad, poly, mat3) {
  const { verts, count, center } = poly;
  if (center) {
    const cz = mat3[6] * center[0] + mat3[7] * center[1] + mat3[8] * center[2];
    if (cz < -0.58) return false;
  }

  let anyPos = false;
  let allPos = true;
  for (let i = 0; i < count; i++) {
    const vx = verts[i * 3];
    const vy = verts[i * 3 + 1];
    const vz = verts[i * 3 + 2];
    const px = mat3[0] * vx + mat3[1] * vy + mat3[2] * vz;
    const py = mat3[3] * vx + mat3[4] * vy + mat3[5] * vz;
    const pz = mat3[6] * vx + mat3[7] * vy + mat3[8] * vz;
    SCRATCH_PX[i] = px;
    SCRATCH_PY[i] = py;
    SCRATCH_PZ[i] = pz;
    if (pz >= 0) anyPos = true;
    else allPos = false;
  }
  if (!anyPos) return false;

  let outCount = 0;
  if (allPos) {
    for (let i = 0; i < count; i++) {
      CLIP_X[i] = SCRATCH_PX[i];
      CLIP_Y[i] = SCRATCH_PY[i];
    }
    outCount = count;
  } else {
    let hasExit = false;
    let exitX = 0;
    let exitY = 0;
    let hasFirstEntry = false;
    let firstEntryX = 0;
    let firstEntryY = 0;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const ax = SCRATCH_PX[i], ay = SCRATCH_PY[i], az = SCRATCH_PZ[i];
      const bx = SCRATCH_PX[j], by = SCRATCH_PY[j], bz = SCRATCH_PZ[j];
      const aIn = az >= 0;
      const bIn = bz >= 0;
      if (aIn && bIn) {
        if (outCount < MAX_VERTS * 2) { CLIP_X[outCount] = bx; CLIP_Y[outCount] = by; outCount += 1; }
      } else if (aIn && !bIn) {
        const t = az / (az - bz || 1e-9);
        const mx = ax + (bx - ax) * t;
        const my = ay + (by - ay) * t;
        const len = Math.hypot(mx, my) || 1;
        exitX = mx / len;
        exitY = my / len;
        hasExit = true;
        if (outCount < MAX_VERTS * 2) { CLIP_X[outCount] = exitX; CLIP_Y[outCount] = exitY; outCount += 1; }
      } else if (!aIn && bIn) {
        const t = -az / (bz - az || 1e-9);
        const mx = ax + (bx - ax) * t;
        const my = ay + (by - ay) * t;
        const len = Math.hypot(mx, my) || 1;
        const ex = mx / len;
        const ey = my / len;
        if (hasExit) {
          outCount = appendLimbArc(exitX, exitY, ex, ey, CLIP_X, CLIP_Y, outCount);
          hasExit = false;
        } else if (!hasFirstEntry) {
          hasFirstEntry = true;
          firstEntryX = ex;
          firstEntryY = ey;
        }
        if (outCount < MAX_VERTS * 2) { CLIP_X[outCount] = ex; CLIP_Y[outCount] = ey; outCount += 1; }
        if (outCount < MAX_VERTS * 2) { CLIP_X[outCount] = bx; CLIP_Y[outCount] = by; outCount += 1; }
      }
    }
    if (hasExit && hasFirstEntry) {
      outCount = appendLimbArc(exitX, exitY, firstEntryX, firstEntryY, CLIP_X, CLIP_Y, outCount);
    }
    if (outCount < 3) return false;
  }

  ctx.beginPath();
  ctx.moveTo(cx + CLIP_X[0] * bRad, cy - CLIP_Y[0] * bRad);
  for (let i = 1; i < outCount; i++) {
    ctx.lineTo(cx + CLIP_X[i] * bRad, cy - CLIP_Y[i] * bRad);
  }
  ctx.closePath();
  return true;
}

function drawFrontPolyline(ctx, cx, cy, bRad, line, mat3) {
  const { verts, count, closed } = line;
  let drawing = false;
  let prevX = 0, prevY = 0, prevZ = 0;
  const total = closed ? count + 1 : count;
  ctx.beginPath();
  for (let k = 0; k < total; k++) {
    const i = k % count;
    const vx = verts[i * 3];
    const vy = verts[i * 3 + 1];
    const vz = verts[i * 3 + 2];
    const px = mat3[0] * vx + mat3[1] * vy + mat3[2] * vz;
    const py = mat3[3] * vx + mat3[4] * vy + mat3[5] * vz;
    const pz = mat3[6] * vx + mat3[7] * vy + mat3[8] * vz;

    if (k > 0) {
      if (prevZ >= 0 && pz >= 0) {
        if (!drawing) {
          ctx.moveTo(cx + prevX * bRad, cy - prevY * bRad);
          drawing = true;
        }
        ctx.lineTo(cx + px * bRad, cy - py * bRad);
      } else if (prevZ >= 0 && pz < 0) {
        const t = prevZ / (prevZ - pz || 1e-9);
        const mx = prevX + (px - prevX) * t;
        const my = prevY + (py - prevY) * t;
        const len = Math.hypot(mx, my) || 1;
        if (!drawing) {
          ctx.moveTo(cx + prevX * bRad, cy - prevY * bRad);
        }
        ctx.lineTo(cx + (mx / len) * bRad, cy - (my / len) * bRad);
        drawing = false;
      } else if (prevZ < 0 && pz >= 0) {
        const t = -prevZ / (pz - prevZ || 1e-9);
        const mx = prevX + (px - prevX) * t;
        const my = prevY + (py - prevY) * t;
        const len = Math.hypot(mx, my) || 1;
        ctx.moveTo(cx + (mx / len) * bRad, cy - (my / len) * bRad);
        ctx.lineTo(cx + px * bRad, cy - py * bRad);
        drawing = true;
      } else {
        drawing = false;
      }
    }
    prevX = px; prevY = py; prevZ = pz;
  }
  ctx.stroke();
}

const BALL_SHADE_SIZE = 128;
let ballShadeNormal = null;
let ballShadeFire = null;

function getBallShadeSprite(onFire) {
  if (typeof document === 'undefined') return null;
  if (onFire && ballShadeFire) return ballShadeFire;
  if (!onFire && ballShadeNormal) return ballShadeNormal;

  const sc = document.createElement('canvas');
  sc.width = BALL_SHADE_SIZE;
  sc.height = BALL_SHADE_SIZE;
  const sctx = sc.getContext('2d');
  if (!sctx) return null;

  const half = BALL_SHADE_SIZE * 0.5;
  const spec = sctx.createRadialGradient(
    half - half * 0.36, half - half * 0.36, half * 0.05,
    half - half * 0.16, half - half * 0.16, half * 0.92
  );
  spec.addColorStop(0, 'rgba(255,255,255,0.44)');
  spec.addColorStop(0.45, 'rgba(255,255,255,0.12)');
  spec.addColorStop(1, 'rgba(255,255,255,0)');
  sctx.fillStyle = spec;
  sctx.fillRect(0, 0, BALL_SHADE_SIZE, BALL_SHADE_SIZE);

  const limb = sctx.createRadialGradient(
    half - half * 0.25, half - half * 0.25, half * 0.42,
    half, half, half
  );
  limb.addColorStop(0, 'rgba(0,0,0,0)');
  limb.addColorStop(0.74, onFire ? 'rgba(225,29,72,0.18)' : 'rgba(6,16,36,0.14)');
  limb.addColorStop(1, onFire ? 'rgba(225,29,72,0.44)' : 'rgba(6,16,36,0.36)');
  sctx.fillStyle = limb;
  sctx.fillRect(0, 0, BALL_SHADE_SIZE, BALL_SHADE_SIZE);

  if (onFire) ballShadeFire = sc;
  else ballShadeNormal = sc;
  return sc;
}

export function drawPatternedBall(ctx, cx, cy, bRad, mat3 = DEFAULT_MAT3, patternId = DEFAULT_BALL_PATTERN, { accent = '#2ea8ff', onFire = false } = {}) {
  const m = mat3 || DEFAULT_MAT3;
  const id = BALL_PATTERNS[patternId] ? patternId : DEFAULT_BALL_PATTERN;
  const detailOk = bRad >= 10;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, bRad, 0, Math.PI * 2);
  ctx.clip();

  // 1. Base bright sphere fill (highest contrast core)
  if (onFire) {
    ctx.fillStyle = '#fff5d6';
  } else if (id === 'boing') {
    ctx.fillStyle = '#ffffff';
  } else if (id === 'charter_gold') {
    ctx.fillStyle = '#fffdf7';
  } else {
    ctx.fillStyle = '#f4f7fc';
  }
  ctx.fillRect(cx - bRad - 1, cy - bRad - 1, bRad * 2 + 2, bRad * 2 + 2);

  // 2. Pattern layer
  if (id === 'boing') {
    ctx.fillStyle = onFire ? '#ff6a1a' : '#e01b2f';
    for (let i = 0; i < BOING_MESH.checks.length; i++) {
      if (projectClippedPolygon(ctx, cx, cy, bRad, BOING_MESH.checks[i], m)) {
        ctx.fill();
      }
    }
  } else if (id === 'tango78' || id === 'charter_gold') {
    const outerCol = onFire ? '#5c0f26' : id === 'charter_gold' ? '#0b1838' : '#0f1f40';
    const innerCol = onFire ? '#f7d038' : id === 'charter_gold' ? '#f7d038' : '#294880';
    ctx.fillStyle = outerCol;
    for (let i = 0; i < TANGO_MESH.outer.length; i++) {
      if (projectClippedPolygon(ctx, cx, cy, bRad, TANGO_MESH.outer[i], m)) {
        ctx.fill();
      }
    }
    if (detailOk) {
      ctx.fillStyle = innerCol;
      for (let i = 0; i < TANGO_MESH.inner.length; i++) {
        if (projectClippedPolygon(ctx, cx, cy, bRad, TANGO_MESH.inner[i], m)) {
          ctx.fill();
        }
      }
    }
  } else if (id === 'telstar70') {
    ctx.fillStyle = onFire ? '#5c0f26' : '#0f1d38';
    for (let i = 0; i < TELSTAR_MESH.length; i++) {
      if (projectClippedPolygon(ctx, cx, cy, bRad, TELSTAR_MESH[i], m)) {
        ctx.fill();
        if (detailOk) {
          ctx.strokeStyle = 'rgba(244,247,252,0.28)';
          ctx.lineWidth = Math.max(0.8, bRad * 0.04);
          ctx.stroke();
        }
      }
    }
  } else if (id === 'testcard') {
    ctx.fillStyle = '#0b1630';
    for (let i = 0; i < TESTCARD_MESH.trimPolys.length; i++) {
      if (projectClippedPolygon(ctx, cx, cy, bRad, TESTCARD_MESH.trimPolys[i], m)) {
        ctx.fill();
      }
    }
    for (let i = 0; i < TESTCARD_MESH.barPolys.length; i++) {
      const p = TESTCARD_MESH.barPolys[i];
      if (projectClippedPolygon(ctx, cx, cy, bRad, p, m)) {
        ctx.fillStyle = p.color;
        ctx.fill();
      }
    }
    if (detailOk) {
      ctx.strokeStyle = '#0b1630';
      ctx.lineWidth = Math.max(1.1, bRad * 0.065);
      for (let i = 0; i < TESTCARD_MESH.polarRings.length; i++) {
        drawFrontPolyline(ctx, cx, cy, bRad, TESTCARD_MESH.polarRings[i], m);
      }
      ctx.strokeStyle = '#e11d48';
      for (let i = 0; i < TESTCARD_MESH.polarCross.length; i++) {
        drawFrontPolyline(ctx, cx, cy, bRad, { verts: TESTCARD_MESH.polarCross[i], count: 2, closed: false }, m);
      }
    }
  } else if (id === 'globe97') {
    ctx.strokeStyle = onFire ? '#991538' : '#122b66';
    ctx.lineWidth = Math.max(1.0, bRad * 0.075);
    for (let i = 0; i < GLOBE_MESH.meridians.length; i++) {
      drawFrontPolyline(ctx, cx, cy, bRad, GLOBE_MESH.meridians[i], m);
    }
    for (let i = 0; i < GLOBE_MESH.latitudes.length; i++) {
      drawFrontPolyline(ctx, cx, cy, bRad, GLOBE_MESH.latitudes[i], m);
    }
    ctx.fillStyle = onFire ? '#f7d038' : '#e0b833';
    for (let i = 0; i < GLOBE_MESH.eqBand.length; i++) {
      if (projectClippedPolygon(ctx, cx, cy, bRad, GLOBE_MESH.eqBand[i], m)) {
        ctx.fill();
      }
    }
    ctx.fillStyle = '#e11d48';
    for (let i = 0; i < GLOBE_MESH.pips.length; i++) {
      if (projectClippedPolygon(ctx, cx, cy, bRad, GLOBE_MESH.pips[i], m)) {
        ctx.fill();
      }
    }
  } else if (id === 'starman') {
    ctx.fillStyle = '#0f2247';
    for (let i = 0; i < STARMAN_MESH.seam.length; i++) {
      if (projectClippedPolygon(ctx, cx, cy, bRad, STARMAN_MESH.seam[i], m)) {
        ctx.fill();
      }
    }
    for (let i = 0; i < STARMAN_MESH.bolts.length; i++) {
      const bolt = STARMAN_MESH.bolts[i];
      if (projectClippedPolygon(ctx, cx, cy, bRad, bolt, m)) {
        ctx.fillStyle = bolt.color;
        ctx.fill();
        if (detailOk) {
          ctx.strokeStyle = '#09152e';
          ctx.lineWidth = Math.max(1, bRad * 0.05);
          ctx.stroke();
        }
      }
    }
  }

  // 3. 3D spherical lighting overlay (specular up-left + subtle crescent shade)
  const shadeSprite = getBallShadeSprite(onFire);
  if (shadeSprite) {
    ctx.drawImage(shadeSprite, cx - bRad, cy - bRad, bRad * 2, bRad * 2);
  } else {
    const spec = ctx.createRadialGradient(
      cx - bRad * 0.36, cy - bRad * 0.36, bRad * 0.05,
      cx - bRad * 0.16, cy - bRad * 0.16, bRad * 0.92
    );
    spec.addColorStop(0, 'rgba(255,255,255,0.44)');
    spec.addColorStop(0.45, 'rgba(255,255,255,0.12)');
    spec.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = spec;
    ctx.fillRect(cx - bRad - 1, cy - bRad - 1, bRad * 2 + 2, bRad * 2 + 2);

    const limb = ctx.createRadialGradient(
      cx - bRad * 0.25, cy - bRad * 0.25, bRad * 0.42,
      cx, cy, bRad
    );
    limb.addColorStop(0, 'rgba(0,0,0,0)');
    limb.addColorStop(0.74, onFire ? 'rgba(225,29,72,0.18)' : 'rgba(6,16,36,0.14)');
    limb.addColorStop(1, onFire ? 'rgba(225,29,72,0.44)' : 'rgba(6,16,36,0.36)');
    ctx.fillStyle = limb;
    ctx.fillRect(cx - bRad - 1, cy - bRad - 1, bRad * 2 + 2, bRad * 2 + 2);
  }

  ctx.restore();

  // 4. Dual broadcast separation keyline + high-contrast rim so the ball reads
  // effortlessly against both dark studio baffles and bright court lines.
  ctx.save();
  ctx.strokeStyle = 'rgba(3, 8, 22, 0.9)';
  ctx.lineWidth = Math.max(2.6, bRad * 0.22);
  ctx.beginPath();
  ctx.arc(cx, cy, bRad + 0.6, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = onFire ? '#fff3a8' : '#ffffff';
  ctx.lineWidth = Math.max(1.6, bRad * 0.13);
  ctx.beginPath();
  ctx.arc(cx, cy, bRad, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
