import { ROOM, TIMED_STRIKE_WINDOW, STRONG_GRAVITY_THRESHOLD } from './logic.js';
import { courtFrame } from './playtest.js';
import { DEFAULT_BALL_PATTERN, drawPatternedBall, quatToMat3 } from './ball-patterns.js';
import {
  DEFAULT_CAMERA,
  CAMERA_PRESETS,
  resolveCameraId,
  createCameraProjector,
  projectWorldPoint,
  isSurfaceInwardVisible,
} from './camera.js';

/**
 * 3D Perspective Projection + Room Ten / Factory-inspired Canvas 2D Renderer.
 * Projects true 3D (x, y, z) coordinates onto the viewport with crisp depth cues.
 */
// ---- Back wall themes (data-driven) ------------------------------------------------------
// One calm, single-subject wall behind the opponent: a vertical gradient, one low-contrast emblem and a
// dark skirting band. Act I cobalt rings, Act II gold sunburst, Act III red chevrons, Lou Reed a
// stylised original black-and-white city skyline under a big moon. No photos or third-party artwork.
const WALL_THEMES = {
  act1: { top: '#0b5a8c', bottom: '#0b2433', glow: '#1c95da', ink: '#bfe0f5', motif: 'rings' },
  act2: { top: '#0a6a38', bottom: '#0a2616', glow: '#01ae42', ink: '#c4f0d4', motif: 'sunburst' },
  act3: { top: '#7a1a14', bottom: '#260e0c', glow: '#e22319', ink: '#ffd0cb', motif: 'chevrons' },
  lou: { top: '#2a323a', bottom: '#0e1114', glow: '#f7f7f7', ink: '#f7f7f7', motif: 'skyline' },
};
function wallThemeFor(id) { return WALL_THEMES[id] || WALL_THEMES.act1; }

function paintWallTheme(c, t, w, h) {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, t.top); g.addColorStop(1, t.bottom);
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h * 0.46, R = Math.min(w, h) * 0.34;
  const glow = c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.6);
  glow.addColorStop(0, hexAlpha(t.glow, 0.16)); glow.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = glow; c.fillRect(0, 0, w, h);
  c.lineWidth = Math.max(2, Math.round(h / 90));
  c.strokeStyle = hexAlpha(t.ink, 0.34); c.fillStyle = hexAlpha(t.ink, 0.16);
  if (t.motif === 'rings') {
    for (const k of [1, 0.72, 0.44]) { c.beginPath(); c.arc(cx, cy, R * k, 0, Math.PI * 2); c.stroke(); }
    c.beginPath(); c.arc(cx, cy, R * 0.16, 0, Math.PI * 2); c.fill();
  } else if (t.motif === 'sunburst') {
    const n = 16;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = a0 + Math.PI / n;
      c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, Math.hypot(w, h), a0, a1); c.closePath(); c.fill();
    }
    c.beginPath(); c.arc(cx, cy, R * 0.45, 0, Math.PI * 2); c.stroke();
  } else if (t.motif === 'chevrons') {
    for (let k = 0; k < 4; k++) {
      const y = cy - R * 0.5 + k * R * 0.36, half = R * (1.1 - k * 0.12), d = R * 0.34;
      c.beginPath(); c.moveTo(cx - half, y); c.lineTo(cx, y + d); c.lineTo(cx + half, y); c.stroke();
    }
  } else if (t.motif === 'skyline') {
    c.fillStyle = hexAlpha('#f7f7f7', 0.55);
    c.beginPath(); c.arc(cx, h * 0.4, R * 0.85, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#050506';
    let x = 0, seed = 11;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const base = h * 0.88;
    while (x < w) {
      const bw = w * (0.04 + rnd() * 0.05), bh = h * (0.18 + rnd() * 0.3);
      c.fillRect(x, base - bh, bw + 1, bh + 2);
      if (rnd() > 0.7) c.fillRect(x + bw * 0.45, base - bh - h * 0.08, Math.max(2, bw * 0.08), h * 0.08);
      c.fillStyle = hexAlpha('#f7f7f7', 0.35);
      for (let wy = base - bh + h * 0.03; wy < base - h * 0.03; wy += h * 0.045) {
        if (rnd() > 0.55) c.fillRect(x + bw * 0.25, wy, bw * 0.18, h * 0.014);
      }
      c.fillStyle = '#050506';
      x += bw;
    }
  }
  // skirting band + single crisp accent line
  const dado = Math.round(h * 0.88);
  c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, dado, w, h - dado);
  c.fillStyle = hexAlpha(t.glow, 0.7); c.fillRect(0, dado, w, Math.max(2, Math.round(h / 120)));
}
function hexAlpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

let skinUpright = false;
export function setRenderSkin(skin) { skinUpright = skin === 'bbc97'; }

export function createRenderer(canvas, options = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let width = 1280;
  let height = 720;
  let dpr = 1;
  let cachedCourtFrame = courtFrame(width, height);
  let activeCameraPreset = resolveCameraId(options.cameraPreset || DEFAULT_CAMERA);
  let lastProjector = createCameraProjector(
    CAMERA_PRESETS[activeCameraPreset],
    { width, height, courtFrameFn: courtFrame },
    ROOM
  );

  let vignetteCanvas = null;
  let backdropCanvas = null;
  let backdropKey = '';
  let backWallCanvas = null;
  let backWallKey = '';
  let roomCanvas = null;
  let roomKey = '';
  let lastScaledW = 0;
  let lastScaledH = 0;
  let lastRenderState = null;
  let resizing = false;
  const ballMat3 = new Float32Array(9);
  const trailPts = [];

  function resize() {
    if (resizing) return;
    resizing = true;
    try {
      const rect = canvas.getBoundingClientRect();
      const nextW = Math.max(320, Math.floor(rect.width));
      const nextH = Math.max(240, Math.floor(rect.height));
      const rawDpr = Math.min(window.devicePixelRatio || 1, 2);
      const maxAreaDpr = Math.sqrt(4_000_000 / Math.max(1, nextW * nextH));
      const nextDpr = Math.max(1, Math.min(rawDpr, maxAreaDpr));
      const sw = Math.floor(nextW * nextDpr);
      const sh = Math.floor(nextH * nextDpr);
      if (nextW === width && nextH === height && nextDpr === dpr && sw === lastScaledW && sh === lastScaledH) {
        return;
      }
      dpr = nextDpr;
      width = nextW;
      height = nextH;
      cachedCourtFrame = courtFrame(width, height);
      lastScaledW = sw;
      lastScaledH = sh;
      canvas.width = sw;
      canvas.height = sh;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      vignetteCanvas = null;
      backdropCanvas = null;
      backWallCanvas = null;
      roomCanvas = null;
      roomKey = '';
      if (lastRenderState) renderMatch(lastRenderState);
    } finally {
      resizing = false;
    }
  }

  // Cached 1997 BBC Sport studio cyclorama: deep midnight navy overhead,
  // Grandstand royal cobalt horizon behind the court, crisp scanlines and a
  // subtle act-accent studio wash (zero orange or sunset purple).
  function drawBackdrop(targetCtx, accent, isWarmPhase) {
    const key = `${width}x${height}:${accent}:${isWarmPhase ? 'w' : 'c'}`;
    if (!backdropCanvas || backdropKey !== key) {
      const bc = document.createElement('canvas');
      bc.width = width;
      bc.height = height;
      const bctx = bc.getContext('2d', { alpha: false });
      const g = bctx.createLinearGradient(0, 0, 0, height);
      if (isWarmPhase) {
        g.addColorStop(0, '#1b2127');
        g.addColorStop(0.45, '#2f3943');
        g.addColorStop(0.6, '#3a4550');
        g.addColorStop(0.8, '#252d34');
        g.addColorStop(1, '#14181c');
      } else {
        g.addColorStop(0, '#171c21');
        g.addColorStop(0.4, '#2a323a');
        g.addColorStop(0.58, '#343e48');
        g.addColorStop(0.8, '#232a31');
        g.addColorStop(1, '#12161a');
      }
      bctx.fillStyle = g;
      bctx.fillRect(0, 0, width, height);
      // Faint broadcast TV raster scanlines.
      bctx.save();
      bctx.globalAlpha = 0.045;
      bctx.fillStyle = accent || '#1c95da';
      const gap = Math.max(26, Math.floor(height / 18));
      for (let y = gap; y < height; y += gap) {
        bctx.fillRect(0, y, width, 1.5);
      }
      bctx.restore();
      // Subtle horizon flood around the act accent (or championship gold spotlights in Lou finale).
      const glow = bctx.createRadialGradient(
        width * 0.5, height * 0.56, 0,
        width * 0.5, height * 0.56, Math.max(width, height) * 0.55
      );
      const glowCol = isWarmPhase ? '#f7f7f7' : (accent || '#1c95da');
      glow.addColorStop(0, hexA(glowCol, isWarmPhase ? 0.16 : 0.17));
      glow.addColorStop(0.5, hexA(glowCol, 0.055));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = glow;
      bctx.fillRect(0, 0, width, height);
      backdropCanvas = bc;
      backdropKey = key;
    }
    targetCtx.drawImage(backdropCanvas, 0, 0, width, height);
  }

  function hexA(hex, alpha) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return `rgba(28,149,218,${alpha})`;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }

  // Cached edge vignette: built once per resize, drawn under ball, bats and HUD.
  function drawVignette(targetCtx) {
    if (!vignetteCanvas) {
      const vc = document.createElement('canvas');
      vc.width = width;
      vc.height = height;
      const vctx = vc.getContext('2d');
      const g = vctx.createRadialGradient(
        width * 0.5, height * 0.5, Math.min(width, height) * 0.42,
        width * 0.5, height * 0.5, Math.max(width, height) * 0.72
      );
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.26)');
      vctx.fillStyle = g;
      vctx.fillRect(0, 0, width, height);
      vignetteCanvas = vc;
    }
    targetCtx.drawImage(vignetteCanvas, 0, 0, width, height);
  }

  // Perspective camera projection driven by camera.js projector
  function project(x, y, z, shakeX = 0, shakeY = 0) {
    return projectWorldPoint(lastProjector, x, y, z, shakeX, shakeY);
  }

  // Speedball 2 / Mega Drive look: opaque stepped colour, hard outlines, no soft glow.
  function quad(targetCtx, p, q, r, t, fill, stroke, lw = 1) {
    targetCtx.fillStyle = fill;
    targetCtx.beginPath();
    targetCtx.moveTo(p.x, p.y); targetCtx.lineTo(q.x, q.y); targetCtx.lineTo(r.x, r.y); targetCtx.lineTo(t.x, t.y);
    targetCtx.closePath();
    targetCtx.fill();
    if (stroke) { targetCtx.strokeStyle = stroke; targetCtx.lineWidth = lw; targetCtx.stroke(); }
  }
  function lerpP(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
  // Chunky bevelled slab used for both bats (light top-left, dark bottom-right, black outline).
  function bevelSlab(bx, by, bw, bh, base, light, dark, bevel) {
    ctx.fillStyle = '#12161a';
    ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
    ctx.fillStyle = base;
    ctx.fillRect(bx, by, bw, bh);
    const b = Math.max(2, Math.min(bevel, bw * 0.3, bh * 0.3));
    ctx.fillStyle = light;
    ctx.fillRect(bx, by, bw, b);
    ctx.fillRect(bx, by, b, bh);
    ctx.fillStyle = dark;
    ctx.fillRect(bx, by + bh - b, bw, b);
    ctx.fillRect(bx + bw - b, by, b, bh);
  }

  function drawLine3D(targetCtx, x1, y1, z1, x2, y2, z2, shakeX, shakeY) {
    const p1 = project(x1, y1, z1, shakeX, shakeY);
    const p2 = project(x2, y2, z2, shakeX, shakeY);
    targetCtx.beginPath();
    targetCtx.moveTo(p1.x, p1.y);
    targetCtx.lineTo(p2.x, p2.y);
    targetCtx.stroke();
  }

  const STRIPS_BBC88 = [[0.62, 0.66, '#0081cc'], [0.67, 0.71, '#e22319'], [0.72, 0.76, '#01ae42']];
  const STRIPS_BBC97 = [[0.62, 0.68, '#f7f7f7']];

  function renderStaticRoom(targetCtx, sx, sy, theme, isWarmPhase, wallTheme, pose) {
    const hw = ROOM.halfW;
    const hh = ROOM.halfH;
    const d = ROOM.depth;
    const visFloor = isSurfaceInwardVisible(pose, 'floor', ROOM);
    const visCeil = isSurfaceInwardVisible(pose, 'ceiling', ROOM);
    const visLeft = isSurfaceInwardVisible(pose, 'left', ROOM);
    const visRight = isSurfaceInwardVisible(pose, 'right', ROOM);

    drawBackdrop(targetCtx, theme.accent, isWarmPhase);

    const fl1 = project(-hw, -hh, d, sx, sy);
    const fr1 = project(hw, -hh, d, sx, sy);
    const tr1 = project(hw, hh, d, sx, sy);
    const tl1 = project(-hw, hh, d, sx, sy);

    const NS = 16;
    if (visFloor) {
      // Floor: opaque Speedball-style chevron slabs, alternating cobalt bands in depth.
      for (let i = 0; i < NS; i++) {
        const t0 = i / NS, t1 = (i + 1) / NS;
        const pa = project(-hw, -hh, d * t0, sx, sy), pb = project(hw, -hh, d * t0, sx, sy);
        const pc = project(hw, -hh, d * t1, sx, sy), pd = project(-hw, -hh, d * t1, sx, sy);
        const even = i % 2 === 0;
        quad(targetCtx, pa, pb, pc, pd, isWarmPhase ? (even ? '#39424b' : '#303941') : (even ? '#323c46' : '#2a333c'), null);
        if (even) {
          const m0 = project(-hw * 0.06, -hh, d * t0, sx, sy), m1 = project(hw * 0.06, -hh, d * t0, sx, sy);
          const m2 = project(hw * 0.06, -hh, d * t1, sx, sy), m3 = project(-hw * 0.06, -hh, d * t1, sx, sy);
          quad(targetCtx, m0, m1, m2, m3, 'rgba(247,247,247,0.5)', null);
        }
      }
      // Steel kerb strips along each floor edge (accent coloured)
      for (const sgn of [-1, 1]) {
        const e0 = project(sgn * hw, -hh, 0, sx, sy), e1 = project(sgn * hw, -hh, d, sx, sy);
        const i0 = project(sgn * hw * 0.9, -hh, 0, sx, sy), i1 = project(sgn * hw * 0.9, -hh, d, sx, sy);
        quad(targetCtx, e0, e1, i1, i0, theme.accent || '#1c95da', '#12161a', 2);
      }
    }

    // Back wall plane: cached 6x4 acoustic studio wall aligned with room ribs
    drawBackWall(targetCtx, tl1, tr1, fl1, fr1, theme.accent, isWarmPhase, wallTheme);

    // Side walls + ceiling: opaque riveted steel panels with hazard kick-rail.
    const strips = skinUpright ? STRIPS_BBC97 : STRIPS_BBC88;
    for (let i = 0; i < NS; i++) {
      const t0 = i / NS, t1 = (i + 1) / NS, even = i % 2 === 0;
      for (const sgn of [-1, 1]) {
        if (sgn < 0 && !visLeft) continue;
        if (sgn > 0 && !visRight) continue;
        const w0b = project(sgn * hw, -hh, d * t0, sx, sy), w1b = project(sgn * hw, -hh, d * t1, sx, sy);
        const w1t = project(sgn * hw, hh, d * t1, sx, sy), w0t = project(sgn * hw, hh, d * t0, sx, sy);
        quad(targetCtx, w0b, w1b, w1t, w0t, even ? '#3d4852' : '#353f49', '#161b20', 1);
        // hazard kick-rail (bottom 14%)
        const k0 = lerpP(w0b, w0t, 0.14), k1 = lerpP(w1b, w1t, 0.14);
        quad(targetCtx, w0b, w1b, k1, k0, even ? (theme.accent || '#1c95da') : '#1b2025', null);
        // the three bars of the slanted logo, running along the wall: blue, red, green
        for (let si = 0; si < strips.length; si++) {
          const [a0, a1, col] = strips[si];
          quad(targetCtx, lerpP(w0b, w0t, a0), lerpP(w1b, w1t, a0), lerpP(w1b, w1t, a1), lerpP(w0b, w0t, a1), col, null);
        }
      }
      if (visCeil) {
        const c0a = project(-hw, hh, d * t0, sx, sy), c0b = project(hw, hh, d * t0, sx, sy);
        const c1b = project(hw, hh, d * t1, sx, sy), c1a = project(-hw, hh, d * t1, sx, sy);
        quad(targetCtx, c0a, c0b, c1b, c1a, even ? '#2b343d' : '#242c34', null);
        if (even) {
          // floodlight bar down the ceiling centre
          const f0 = project(-hw * 0.18, hh, d * t0, sx, sy), f1 = project(hw * 0.18, hh, d * t0, sx, sy);
          const f2 = project(hw * 0.18, hh, d * t1, sx, sy), f3 = project(-hw * 0.18, hh, d * t1, sx, sy);
          quad(targetCtx, f0, f1, f2, f3, '#f7f7f7', null);
        }
      }
    }

    // Broadcast court floor: subtle accent edge guide lines
    if (visFloor) {
      const edgeAlpha = isWarmPhase ? 0.22 : 0.30;
      targetCtx.save();
      targetCtx.strokeStyle = theme.accent;
      targetCtx.globalAlpha = edgeAlpha;
      targetCtx.lineWidth = 2.5;
      drawLine3D(targetCtx, -hw * 0.985, -hh, 0, -hw * 0.985, -hh, d, sx, sy);
      drawLine3D(targetCtx, hw * 0.985, -hh, 0, hw * 0.985, -hh, d, sx, sy);
      targetCtx.globalAlpha = edgeAlpha * 0.7;
      targetCtx.lineWidth = 1.4;
      for (let cz = 1; cz < 8; cz++) {
        const z = (d * cz) / 8;
        drawLine3D(targetCtx, -hw * 0.985, -hh, z, -hw * 0.9, -hh, z, sx, sy);
        drawLine3D(targetCtx, hw * 0.985, -hh, z, hw * 0.9, -hh, z, sx, sy);
      }
      targetCtx.restore();
    }

    // Converging Grid Lines with depth fog (draw only visible wall edges so cutaways leave zero floating ribs)
    const slices = 8;
    for (let i = 0; i <= slices; i++) {
      const z = (d * i) / slices;
      const fogAlpha = 0.1 + (1 - i / slices) * 0.3;
      targetCtx.strokeStyle = `rgba(5, 6, 15, ${fogAlpha.toFixed(3)})`;
      targetCtx.lineWidth = i === 0 ? 3 : 1.5;
      if (visFloor) drawLine3D(targetCtx, -hw, -hh, z, hw, -hh, z, sx, sy);
      if (visRight) drawLine3D(targetCtx, hw, -hh, z, hw, hh, z, sx, sy);
      if (visCeil) drawLine3D(targetCtx, hw, hh, z, -hw, hh, z, sx, sy);
      if (visLeft) drawLine3D(targetCtx, -hw, hh, z, -hw, -hh, z, sx, sy);
    }

    // Longitudinal ribs on visible floor and ceiling
    targetCtx.lineWidth = 1;
    const cols = 6;
    for (let c = 0; c <= cols; c++) {
      const x = -hw + (ROOM.width * c) / cols;
      targetCtx.strokeStyle = c === 0 || c === cols ? 'rgba(5,6,15,0.7)' : 'rgba(5,6,15,0.22)';
      if (visFloor) drawLine3D(targetCtx, x, -hh, 0, x, -hh, d, sx, sy); // floor
      if (visCeil) drawLine3D(targetCtx, x, hh, 0, x, hh, d, sx, sy);   // ceiling
    }

    drawVignette(targetCtx);
  }

  function renderMatch(state) {
    lastRenderState = state;
    const {
      ball,
      playerPaddle,
      opponentPaddle,
      opponentBoxes,
      flashes = [],
      particles = [],
      ballTrail = [],
      shake = { x: 0, y: 0 },
      theme = { bg: '#232a31', roomBg: '#2a323a', accent: '#1c95da', line: '#f7f7f7' },
      isWarmPhase = false,
      shadowBoost = 1.0,
      bonoDecoy = null,
      bonoShades = false,
      onFire = false,
      ballQuat = null,
      ballPattern = DEFAULT_BALL_PATTERN,
      phase = 'rally',
      pointFlashTimer = 0,
      pointFlashKind = 'none',
      reapFlashTimer = 0,
      reapFlashLevel = 0,
      reducedMotion = false,
      oppDef = null,
      cameraPose = null,
      railWidth = 0,
      reapWindow = TIMED_STRIKE_WINDOW,
    } = state;

    const pose = cameraPose || CAMERA_PRESETS[activeCameraPreset] || CAMERA_PRESETS[DEFAULT_CAMERA];
    lastProjector = createCameraProjector(
      pose,
      { width, height, courtFrameFn: courtFrame, railLeft: railWidth, railRight: railWidth },
      ROOM
    );
    const visFloor = isSurfaceInwardVisible(pose, 'floor', ROOM);
    const visCeil = isSurfaceInwardVisible(pose, 'ceiling', ROOM);
    const visLeft = isSurfaceInwardVisible(pose, 'left', ROOM);
    const visRight = isSurfaceInwardVisible(pose, 'right', ROOM);

    const sx = shake.x || 0;
    const sy = shake.y || 0;

    const hw = ROOM.halfW;
    const hh = ROOM.halfH;
    const d = ROOM.depth;
    const wallTheme = oppDef?.id === 'lou_reed' ? 'lou' : `act${oppDef?.act || 1}`;

    if (sx === 0 && sy === 0 && !pose.dynamic) {
      const camKey = `${pose.id}:${pose.pos.x.toFixed(2)},${pose.pos.y.toFixed(2)},${pose.pos.z.toFixed(2)}:${railWidth}`;
      const rKey = `${lastScaledW}x${lastScaledH}:${dpr}:${theme.accent}:${isWarmPhase ? 'w' : 'c'}:${wallTheme}:${skinUpright ? 'u' : 's'}:${camKey}`;
      if (!roomCanvas || roomKey !== rKey) {
        const rc = roomCanvas || document.createElement('canvas');
        rc.width = lastScaledW;
        rc.height = lastScaledH;
        const rctx = rc.getContext('2d', { alpha: false });
        rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderStaticRoom(rctx, 0, 0, theme, isWarmPhase, wallTheme, pose);
        roomCanvas = rc;
        roomKey = rKey;
      }
      ctx.drawImage(roomCanvas, 0, 0, width, height);
    } else {
      renderStaticRoom(ctx, sx, sy, theme, isWarmPhase, wallTheme, pose);
    }

    const fl0 = project(-hw, -hh, 0, sx, sy);
    const fr0 = project(hw, -hh, 0, sx, sy);
    const tr0 = project(hw, hh, 0, sx, sy);
    const tl0 = project(-hw, hh, 0, sx, sy);

    // Walls stay clean and static during normal play; any wall animation is
    // reserved for opponent power-ups (e.g. Bowie's gravity flip).

    // 3. DEPTH CUE: Moving Depth Ring along z at ball.z (only visible walls)
    if (ball) {
      const bz = Math.max(0, Math.min(d, ball.z));
      const nearness = 1 - bz / d;
      ctx.save();
      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = (0.35 + nearness * 0.58) * Math.min(1.4, shadowBoost);
      ctx.lineWidth = 1.5 + nearness * 2.5 * shadowBoost;
      if (visFloor) drawLine3D(ctx, -hw, -hh, bz, hw, -hh, bz, sx, sy);
      if (visRight) drawLine3D(ctx, hw, -hh, bz, hw, hh, bz, sx, sy);
      if (visCeil) drawLine3D(ctx, hw, hh, bz, -hw, hh, bz, sx, sy);
      if (visLeft) drawLine3D(ctx, -hw, hh, bz, -hw, -hh, bz, sx, sy);

      // Tick marks pointing at ball X/Y on visible rails
      if (visFloor) {
        const bxProj = project(ball.x, -hh, bz, sx, sy);
        const bxUp = project(ball.x, -hh + 0.22, bz, sx, sy);
        ctx.beginPath();
        ctx.moveTo(bxProj.x, bxProj.y);
        ctx.lineTo(bxUp.x, bxUp.y);
        ctx.stroke();
      }
      if (visLeft) {
        const byProj = project(-hw, ball.y, bz, sx, sy);
        const byIn = project(-hw + 0.22, ball.y, bz, sx, sy);
        ctx.beginPath();
        ctx.moveTo(byProj.x, byProj.y);
        ctx.lineTo(byIn.x, byIn.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3b. Gravity arrows: drawn and animated for upward gravity (gold) or heavy downward gravity (amber),
    // keeping studio walls completely static under standard gravity.
    const gravVal = state.gravityY == null ? ROOM.defaultGravityY : state.gravityY;
    const gravUp = gravVal > 0;
    const gravHeavyDown = gravVal <= -STRONG_GRAVITY_THRESHOLD;
    if (gravUp || gravHeavyDown) {
      const col = gravUp ? '#ffd426' : '#ff6a1a';
      const animSpeed = 0.55 + Math.min(0.95, Math.abs(gravVal) / 14);
      const t = reducedMotion ? 0 : ((state.elapsed || 0) * animSpeed) % 1;
      const span = 1.5;
      for (const sgn of [-1, 1]) {
        if (sgn < 0 && !visLeft) continue;
        if (sgn > 0 && !visRight) continue;
        for (let zi = 0; zi < 4; zi++) {
          const z = 2.2 + zi * 3.4;
          for (let k = 0; k < 3; k++) {
            const f = (k + t) / 3;
            const y = gravUp ? (-span + f * 2 * span) : (span - f * 2 * span);
            const dy = gravUp ? -0.28 : 0.28;
            const wx = sgn * (hw - 0.02);
            const a = project(wx, y + dy, z - 0.45, sx, sy);
            const b = project(wx, y, z, sx, sy);
            const c = project(wx, y + dy, z + 0.45, sx, sy);
            const fade = Math.sin(Math.PI * f);
            ctx.save();
            ctx.globalAlpha = 0.35 + 0.62 * fade;
            ctx.lineJoin = 'miter';
            ctx.lineWidth = Math.max(3.4, b.scale * 0.22);
            ctx.strokeStyle = '#12161a';
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.stroke();
            ctx.lineWidth = Math.max(1.8, b.scale * 0.12);
            ctx.strokeStyle = col;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.stroke();
            ctx.restore();
          }
        }
      }
    }

    // 4. Bat-plane arrival flashes (expanding ring + crisp impact ticks)
    for (const f of flashes) {
      const fz = f.z;
      const p = project(f.x, f.y, fz, sx, sy);
      const rad = f.radius * p.scale;
      const tick = Math.max(4, rad * 0.28);
      ctx.save();
      ctx.strokeStyle = f.color || theme.accent;
      ctx.globalAlpha = Math.max(0, f.alpha);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      ctx.moveTo(p.x - rad - tick * 0.4, p.y);
      ctx.lineTo(p.x - rad + tick * 0.6, p.y);
      ctx.moveTo(p.x + rad - tick * 0.6, p.y);
      ctx.lineTo(p.x + rad + tick * 0.4, p.y);
      ctx.moveTo(p.x, p.y - rad - tick * 0.4);
      ctx.lineTo(p.x, p.y - rad + tick * 0.6);
      ctx.moveTo(p.x, p.y + rad - tick * 0.6);
      ctx.lineTo(p.x, p.y + rad + tick * 0.4);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Opponent Bat (far plane z = depth)
    drawOpponentBat(
      opponentPaddle,
      opponentBoxes,
      state.opponentStyle,
      theme,
      sx,
      sy,
      state.elapsed || 0,
      (state.score?.playerPoints || 0) + (state.score?.opponentPoints || 0)
    );

    // 6. Ball Floor Shadow + Optional Bono faint decoy shadow (never hides real ball)
    if (bonoDecoy) {
      const ds = project(bonoDecoy.x, -hh + 0.02, bonoDecoy.z, sx, sy);
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.beginPath();
      ctx.ellipse(ds.x, ds.y, Math.max(4, 0.35 * ds.scale), Math.max(2, 0.14 * ds.scale), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (ball && (gravUp ? visCeil : visFloor)) {
      const heightAboveSurface = gravUp ? Math.max(0, hh - ball.y) : Math.max(0, ball.y - (-hh));
      const shadowScale = Math.max(0.35, 1 - heightAboveSurface / (ROOM.height * 1.4));
      const shProj = project(ball.x, gravUp ? (hh - 0.01) : (-hh + 0.01), ball.z, sx, sy);
      const rx = Math.max(4, ball.radius * 1.35 * shadowScale * shProj.scale);
      const ry = Math.max(2, rx * 0.38);
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.82)';
      ctx.beginPath();
      ctx.ellipse(shProj.x, shProj.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = gravUp ? '#ffd426' : gravHeavyDown ? '#ff6a1a' : theme.accent;
      ctx.globalAlpha = gravUp || gravHeavyDown ? 0.72 : 0.45;
      ctx.lineWidth = gravUp || gravHeavyDown ? 1.6 : 1.2;
      ctx.stroke();
      ctx.restore();
    }
    if (ball) {

      const bp = project(ball.x, ball.y, ball.z, sx, sy);
      const bRad = Math.max(5.5, ball.radius * bp.scale);
      const omegaMag = Math.hypot(ball.omegaX || 0, ball.omegaY || 0, ball.omegaZ || 0);
      const highSpin = omegaMag > 8.5;
      const ttc = (phase === 'rally' && ball.vz < -1e-6 && ball.z > ROOM.playerZ)
        ? (ball.z - ROOM.playerZ) / -ball.vz
        : Infinity;
      const reapWindowActive = ttc <= reapWindow;

      // Perspective-tapered 3D motion trail & blazing ON FIRE comet tail.
      if (ballTrail.length > 0) {
        const ptLen = ballTrail.length + 1;
        while (trailPts.length < ptLen) trailPts.push({ x: 0, y: 0 });
        for (let i = 0; i < ballTrail.length; i++) {
          const pt = ballTrail[i];
          const pr = project(pt.x, pt.y, pt.z, sx, sy);
          trailPts[i].x = pr.x;
          trailPts[i].y = pr.y;
        }
        trailPts[ptLen - 1].x = bp.x;
        trailPts[ptLen - 1].y = bp.y;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const el = state.elapsed || 0;
        if (onFire) {
          for (let i = 0; i < ptLen - 1; i++) {
            const frac = (i + 1) / (ptLen - 1);
            const jitter = reducedMotion ? 0 : Math.sin(el * 28 + i * 1.9) * (bRad * 0.12 * (1 - frac * 0.4));
            const p0 = trailPts[i];
            const p1 = trailPts[i + 1];
            // 1. Outer crimson-orange flame envelope
            ctx.strokeStyle = frac > 0.5 ? '#ff5500' : '#e22319';
            ctx.globalAlpha = 0.14 + frac * 0.56;
            ctx.lineWidth = Math.max(3, bRad * (0.28 + frac * 1.18) + jitter);
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
            // 2. Molten amber-gold flame core
            ctx.strokeStyle = frac > 0.45 ? '#ffd426' : '#ff9200';
            ctx.globalAlpha = 0.18 + frac * 0.66;
            ctx.lineWidth = Math.max(2, bRad * (0.16 + frac * 0.78));
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
            // 3. White-hot inner plasma core
            ctx.strokeStyle = '#fff9d6';
            ctx.globalAlpha = 0.12 + frac * 0.62;
            ctx.lineWidth = Math.max(1.2, bRad * (0.08 + frac * 0.36));
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
          }
        } else {
          const outerCol = highSpin ? '#2ce0ff' : '#5db4e8';
          const coreCol = highSpin ? '#fff099' : '#e8f7ff';
          for (let i = 0; i < ptLen - 1; i++) {
            const frac = (i + 1) / (ptLen - 1);
            const p0 = trailPts[i];
            const p1 = trailPts[i + 1];
            ctx.strokeStyle = outerCol;
            ctx.globalAlpha = 0.06 + frac * 0.36;
            ctx.lineWidth = Math.max(2, bRad * (0.16 + frac * 0.62));
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();

            ctx.strokeStyle = coreCol;
            ctx.globalAlpha = 0.08 + frac * 0.56;
            ctx.lineWidth = Math.max(1.2, bRad * (0.08 + frac * 0.3));
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
          }
          // Crisp spherical cadence dots near the ball for immediate speed/curve read
          for (let i = Math.max(0, ptLen - 5); i < ptLen - 1; i++) {
            const frac = (i + 1) / (ptLen - 1);
            ctx.fillStyle = coreCol;
            ctx.globalAlpha = 0.25 + frac * 0.35;
            ctx.beginPath();
            ctx.arc(trailPts[i].x, trailPts[i].y, Math.max(1.8, bRad * 0.14 * frac), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // ON FIRE blazing flame corona directly hugging the ball
      if (onFire) {
        const el = state.elapsed || 0;
        const heatR = bRad * 2.15;
        ctx.save();
        const glow = ctx.createRadialGradient(bp.x, bp.y, bRad * 0.5, bp.x, bp.y, heatR);
        glow.addColorStop(0, 'rgba(255, 212, 38, 0.52)');
        glow.addColorStop(0.45, 'rgba(255, 102, 0, 0.42)');
        glow.addColorStop(0.78, 'rgba(226, 35, 25, 0.22)');
        glow.addColorStop(1, 'rgba(226, 35, 25, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, heatR, 0, Math.PI * 2);
        ctx.fill();

        const tongues = 7;
        for (let k = 0; k < tongues; k++) {
          const baseAng = (k / tongues) * Math.PI * 2 + (reducedMotion ? 0 : Math.sin(el * 12 + k) * 0.18);
          const wave = reducedMotion ? 1.0 : 0.85 + 0.32 * Math.sin(el * 24 + k * 2.3);
          const tipLen = bRad * (1.42 + 0.36 * wave);
          const halfSpan = 0.32;
          const x1 = bp.x + Math.cos(baseAng - halfSpan) * (bRad * 0.96);
          const y1 = bp.y + Math.sin(baseAng - halfSpan) * (bRad * 0.96);
          const x2 = bp.x + Math.cos(baseAng + halfSpan) * (bRad * 0.96);
          const y2 = bp.y + Math.sin(baseAng + halfSpan) * (bRad * 0.96);
          const tx = bp.x + Math.cos(baseAng) * tipLen;
          const ty = bp.y + Math.sin(baseAng) * tipLen - bRad * 0.28;
          ctx.fillStyle = k % 2 === 0 ? 'rgba(255, 92, 0, 0.78)' : 'rgba(226, 35, 25, 0.72)';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(tx, ty);
          ctx.lineTo(x2, y2);
          ctx.closePath();
          ctx.fill();

          const itx = bp.x + Math.cos(baseAng) * (tipLen * 0.78);
          const ity = bp.y + Math.sin(baseAng) * (tipLen * 0.78) - bRad * 0.18;
          ctx.fillStyle = 'rgba(255, 218, 56, 0.85)';
          ctx.beginPath();
          ctx.moveTo(bp.x + Math.cos(baseAng - 0.18) * (bRad * 0.95), bp.y + Math.sin(baseAng - 0.18) * (bRad * 0.95));
          ctx.lineTo(itx, ity);
          ctx.lineTo(bp.x + Math.cos(baseAng + 0.18) * (bRad * 0.95), bp.y + Math.sin(baseAng + 0.18) * (bRad * 0.95));
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 7. Ball in 3D perspective: lit sphere (offset hotspot + rim)
      ctx.save();
      ctx.fillStyle = '#12161a';
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, bRad + (onFire ? 3.8 : 3), 0, Math.PI * 2);
      ctx.fill();
      if (onFire) {
        ctx.fillStyle = '#ff6a00';
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, bRad + 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffd426';
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, bRad + 1.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = highSpin ? '#ffffff' : '#f7f7f7';
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, bRad + 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (ballQuat) quatToMat3(ballQuat, ballMat3);
      drawPatternedBall(ctx, bp.x, bp.y, bRad, ballQuat ? ballMat3 : null, ballPattern, {
        accent: theme.accent,
        onFire,
      });

      // Serve-ready cue: crisp BBC calibration reticle around poised ball
      if (phase === 'awaiting_serve') {
        const pulse = reducedMotion ? 0 : Math.sin((state.elapsed || 0) * 4.5);
        const rr = bRad * (1.58 + pulse * 0.1);
        ctx.strokeStyle = state.score?.server === 'player' ? '#ffffff' : theme.accent;
        ctx.globalAlpha = 0.72 + pulse * 0.14;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, rr, -0.45, 0.45);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, rr, Math.PI - 0.45, Math.PI + 0.45);
        ctx.stroke();
      }
      // Reap cue: reticle closes onto the ball and snaps vivid gold + REAP! while a click counts.
      if (phase === 'rally' && ttc < reapWindow + 0.3) {
        const inWin = reapWindowActive;
        const k = Math.max(0, Math.min(1, (ttc - reapWindow) / 0.3));
        const rr = bRad * (1.42 + k * 2.4);
        if (inWin) {
          ctx.strokeStyle = 'rgba(255, 200, 20, 0.42)';
          ctx.globalAlpha = 1;
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.arc(bp.x, bp.y, rr, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#ffd426';
          ctx.lineWidth = 3.8;
          ctx.beginPath();
          ctx.arc(bp.x, bp.y, rr, 0, Math.PI * 2);
          const tick = Math.max(6, bRad * 0.38);
          ctx.moveTo(bp.x - rr - tick * 0.5, bp.y); ctx.lineTo(bp.x - rr + tick * 0.4, bp.y);
          ctx.moveTo(bp.x + rr - tick * 0.4, bp.y); ctx.lineTo(bp.x + rr + tick * 0.5, bp.y);
          ctx.moveTo(bp.x, bp.y - rr - tick * 0.5); ctx.lineTo(bp.x, bp.y - rr + tick * 0.4);
          ctx.moveTo(bp.x, bp.y + rr - tick * 0.4); ctx.lineTo(bp.x, bp.y + rr + tick * 0.5);
          ctx.stroke();
        } else {
          ctx.strokeStyle = '#bde8ff';
          ctx.globalAlpha = 0.38 + (1 - k) * 0.42;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(bp.x, bp.y, rr, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    const activeReapCue = (phase === 'rally' && ball && ball.vz < -1e-6 && ball.z > ROOM.playerZ
      && (ball.z - ROOM.playerZ) / -ball.vz <= reapWindow);

    // 8. Particles (diamond/glowing embers for fire, crisp pixels for impacts)
    if (particles.length > 0) {
      ctx.save();
      for (const pt of particles) {
        const pp = project(pt.x, pt.y, pt.z, sx, sy);
        const sz = Math.max(2, pt.size * pp.scale);
        if (pt.kind === 'ember') {
          ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 1.15));
          ctx.fillStyle = pt.color || '#ff7b00';
          ctx.beginPath();
          ctx.moveTo(pp.x, pp.y - sz * 0.8);
          ctx.lineTo(pp.x + sz * 0.65, pp.y);
          ctx.lineTo(pp.x, pp.y + sz * 0.8);
          ctx.lineTo(pp.x - sz * 0.65, pp.y);
          ctx.closePath();
          ctx.fill();
          if (pt.life > 0.45) {
            ctx.fillStyle = '#fff8d6';
            ctx.fillRect(pp.x - sz * 0.22, pp.y - sz * 0.22, Math.max(1.5, sz * 0.44), Math.max(1.5, sz * 0.44));
          }
        } else {
          ctx.fillStyle = pt.color || theme.accent;
          ctx.globalAlpha = Math.max(0, pt.life);
          ctx.fillRect(pp.x - sz * 0.5, pp.y - sz * 0.5, sz, sz);
        }
      }
      ctx.restore();
    }

    // 8b. Peripheral broadcast court-rim feedback: point-win/loss, Reap flash, ON FIRE, & Reap-ready window
    if (pointFlashTimer > 0 || reapFlashTimer > 0 || onFire || activeReapCue) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tl0.x, tl0.y);
      ctx.lineTo(tr0.x, tr0.y);
      ctx.lineTo(fr0.x, fr0.y);
      ctx.lineTo(fl0.x, fl0.y);
      ctx.closePath();
      if (pointFlashTimer > 0) {
        const frac = Math.min(1, pointFlashTimer / 0.42);
        ctx.strokeStyle = pointFlashKind === 'win' ? '#01ae42' : '#e22319';
        ctx.globalAlpha = frac * 0.85;
        ctx.lineWidth = 3.5 + frac * 2.5;
        ctx.stroke();
      } else if (reapFlashTimer > 0) {
        const frac = Math.min(1, reapFlashTimer / 0.42);
        const ign = reapFlashLevel >= 3;
        ctx.strokeStyle = ign ? '#ff7b00' : '#ffd426';
        ctx.globalAlpha = frac * 0.55;
        ctx.lineWidth = (ign ? 11 : 8) * frac;
        ctx.stroke();
        ctx.strokeStyle = ign ? '#ffd426' : '#fff7c2';
        ctx.globalAlpha = frac * 0.95;
        ctx.lineWidth = 3 + frac * 2.5;
        ctx.stroke();
      } else if (onFire) {
        const pulse = reducedMotion ? 0.72 : 0.62 + Math.sin((state.elapsed || 0) * 11) * 0.18;
        ctx.strokeStyle = '#ff6a00';
        ctx.globalAlpha = pulse * 0.48;
        ctx.lineWidth = 8;
        ctx.stroke();
        ctx.strokeStyle = '#ffd426';
        ctx.globalAlpha = pulse;
        ctx.lineWidth = 3.5;
        ctx.stroke();
      } else if (activeReapCue) {
        ctx.strokeStyle = '#ffd426';
        ctx.globalAlpha = 0.56;
        ctx.lineWidth = 3.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 9. Player see-through wireframe bat (near plane z = 0)
    if (playerPaddle) {
      const p1 = project(playerPaddle.x - playerPaddle.width * 0.5, playerPaddle.y - playerPaddle.height * 0.5, 0, sx, sy);
      const p2 = project(playerPaddle.x + playerPaddle.width * 0.5, playerPaddle.y + playerPaddle.height * 0.5, 0, sx, sy);
      const bx = p1.x;
      const by = p2.y;
      const bw = p2.x - p1.x;
      const bh = p1.y - p2.y;
      const batHot = activeReapCue || reapFlashTimer > 0;
      const batColor = batHot ? '#ffd426' : (onFire ? '#ff9500' : (theme.accent || '#1c95da'));

      ctx.save();
      // Glass bat with a solid chrome frame (see-through so the ball stays readable)
      ctx.fillStyle = batHot ? 'rgba(255, 212, 38, 0.22)' : (onFire ? 'rgba(255, 130, 0, 0.18)' : hexA(theme.accent || '#1c95da', 0.16));
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = 'rgba(247,247,247,0.10)';
      for (let yy = by + 4; yy < by + bh - 2; yy += 6) ctx.fillRect(bx, yy, bw, 2);
      const fr = Math.max(5, Math.min(9, Math.min(bw, bh) * 0.12));
      if (batHot) {
        ctx.strokeStyle = 'rgba(255, 212, 38, 0.78)';
        ctx.lineWidth = 4;
        ctx.strokeRect(bx - 4, by - 4, bw + 8, bh + 8);
      }
      // black outline, then four bevelled chrome rails
      ctx.fillStyle = '#12161a';
      ctx.fillRect(bx - 2, by - 2, bw + 4, fr + 4);
      ctx.fillRect(bx - 2, by + bh - fr - 2, bw + 4, fr + 4);
      ctx.fillRect(bx - 2, by - 2, fr + 4, bh + 4);
      ctx.fillRect(bx + bw - fr - 2, by - 2, fr + 4, bh + 4);
      ctx.fillStyle = batHot ? '#ffe473' : '#d3d9df';
      ctx.fillRect(bx, by, bw, fr);
      ctx.fillRect(bx, by, fr, bh);
      ctx.fillStyle = batHot ? '#d99a0b' : '#8b96a1';
      ctx.fillRect(bx, by + bh - fr, bw, fr);
      ctx.fillRect(bx + bw - fr, by, fr, bh);
      // bright top highlight + accent inlay
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx, by, bw, 2);
      ctx.fillRect(bx, by, 2, bh);
      ctx.fillStyle = batColor;
      ctx.fillRect(bx + fr + 2, by + fr + 2, bw - fr * 2 - 4, 2);
      ctx.fillRect(bx + fr + 2, by + bh - fr - 4, bw - fr * 2 - 4, 2);
      // solid corner rivet blocks
      ctx.fillStyle = batHot ? '#ffd426' : '#ffffff';
      const rv = fr + 2;
      for (const [rx, ry] of [[bx - 1, by - 1], [bx + bw - rv + 1, by - 1], [bx - 1, by + bh - rv + 1], [bx + bw - rv + 1, by + bh - rv + 1]]) {
        ctx.fillRect(rx, ry, rv, rv);
        ctx.strokeStyle = '#12161a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rx, ry, rv, rv);
      }
      // pixel centre sight
      ctx.fillStyle = batColor;
      const cx = bx + bw * 0.5;
      const cy = by + bh * 0.5;
      ctx.fillRect(cx - 9, cy - 1, 6, 3);
      ctx.fillRect(cx + 3, cy - 1, 6, 3);
      ctx.fillRect(cx - 1, cy - 9, 3, 6);
      ctx.fillRect(cx - 1, cy + 3, 3, 6);
      ctx.restore();
    }

    // 9b. Crisp REAP! prompt above the near bat plane so bat rails never clip it
    if (activeReapCue && ball) {
      const bpReap = project(ball.x, ball.y, ball.z, sx, sy);
      const bRadReap = Math.max(5.5, ball.radius * bpReap.scale);
      const rrReap = bRadReap * 1.42;
      ctx.save();
      ctx.font = `800 ${Math.max(15, Math.round(bRadReap * 1.05))}px 'Helvetica Neue', Arial, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#1a0c04';
      ctx.strokeText('REAP!', bpReap.x, bpReap.y - rrReap - 5);
      ctx.fillStyle = '#ffd426';
      ctx.fillText('REAP!', bpReap.x, bpReap.y - rrReap - 5);
      ctx.restore();
    }

    // 10. Optional Bono corner sunglasses overlay (strictly in corners, never obscures playfield)
    if (bonoShades) {
      ctx.save();
      ctx.fillStyle = 'rgba(35, 42, 49, 0.82)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      const wCorner = width * 0.14;
      const hCorner = height * 0.11;
      ctx.beginPath();
      ctx.roundRect(14, height - hCorner - 14, wCorner, hCorner, 18);
      ctx.roundRect(width - wCorner - 14, height - hCorner - 14, wCorner, hCorner, 18);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Architectural 6x4 acoustic-baffle studio wall cached per resize + act theme.
  // Aligns cleanly with the tunnel's 6 longitudinal ribs and 4 horizontal ribs,
  // etched with a faint 1997 BBC Sport orbital-globe calibration emblem.
  function drawBackWall(targetCtx, tl, tr, fl, fr, accent, isWarmPhase, wallTheme = 'act1') {
    const bw = tr.x - tl.x;
    const bh = fl.y - tl.y;
    if (bw <= 2 || bh <= 2) return;
    const pxW = Math.max(64, Math.round(bw * dpr));
    const pxH = Math.max(48, Math.round(bh * dpr));
    const key = `${pxW}x${pxH}:${accent}:${isWarmPhase ? 'w' : 'c'}:${wallTheme}`;

    if (!backWallCanvas || backWallKey !== key) {
      const wc = document.createElement('canvas');
      wc.width = pxW;
      wc.height = pxH;
      const wctx = wc.getContext('2d');

      paintWallTheme(wctx, wallThemeFor(wallTheme), pxW, pxH);

      backWallCanvas = wc;
      backWallKey = key;
    }

    targetCtx.drawImage(backWallCanvas, tl.x, tl.y, bw, bh);
    targetCtx.strokeStyle = 'rgba(244,247,252,0.58)';
    targetCtx.lineWidth = 2;
    targetCtx.beginPath();
    targetCtx.moveTo(fl.x, fl.y);
    targetCtx.lineTo(fr.x, fr.y);
    targetCtx.lineTo(tr.x, tr.y);
    targetCtx.lineTo(tl.x, tl.y);
    targetCtx.closePath();
    targetCtx.stroke();
  }

  function drawOpponentBat(paddle, boxes, style = 'default', theme, sx, sy, elapsed = 0, scorePoints = 0) {
    if (!paddle) return;
    const list = boxes && boxes.length > 0
      ? boxes
      : [{ x: paddle.x, y: paddle.y, width: paddle.width, height: paddle.height }];

    ctx.save();
    for (let i = 0; i < list.length; i++) {
      const box = list[i];
      const p1 = project(box.x - box.width * 0.5, box.y - box.height * 0.5, ROOM.opponentZ, sx, sy);
      const p2 = project(box.x + box.width * 0.5, box.y + box.height * 0.5, ROOM.opponentZ, sx, sy);
      const bx = p1.x;
      const by = p2.y;
      const bw = Math.max(6, p2.x - p1.x);
      const bh = Math.max(6, p1.y - p2.y);

      const bowieColors = ['#1c95da', '#ffffff', '#e22319', '#f7f7f7'];
      const strokeCol = style === 'lou'
        ? '#f7f7f7'
        : style === 'bowie'
          ? bowieColors[Math.floor(scorePoints / 2) % bowieColors.length]
          : (theme.opponentColor || theme.accent);

      let fillTop;
      let fillBottom;
      if (style === 'lou') {
        [fillTop, fillBottom] = i % 2 === 0 ? ['rgba(255,255,255,0.94)', 'rgba(212,218,230,0.88)'] : ['rgba(18,24,38,0.96)', 'rgba(8,12,22,0.94)'];
      } else if (style === 'piano') {
        [fillTop, fillBottom] = i % 2 === 0 ? ['rgba(255,255,255,0.95)', 'rgba(214,220,232,0.92)'] : ['rgba(18,24,38,0.96)', 'rgba(8,12,22,0.95)'];
      } else if (style === 'horn') {
        [fillTop, fillBottom] = ['rgba(255,255,255, 0.34)', 'rgba(202, 162, 34, 0.20)'];
      } else {
        const oppFillCol = strokeCol || '#1c95da';
        [fillTop, fillBottom] = [hexA(oppFillCol, 0.30), hexA(oppFillCol, 0.16)];
      }

      // Solid Mega Drive slab: opaque banded metal, black outline, bevel + rivets
      const solidBase = style === 'lou' ? (i % 2 === 0 ? '#e8edf7' : '#171d2e')
        : style === 'piano' ? (i % 2 === 0 ? '#e8edf7' : '#171d2e')
        : style === 'horn' ? '#d9a521'
        : (strokeCol || '#1c95da');
      bevelSlab(bx, by, bw, bh, solidBase, 'rgba(255,255,255,0.7)', 'rgba(0,0,0,0.5)', Math.max(3, Math.min(bw, bh) * 0.14));
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      for (let yy = by + 6; yy < by + bh - 4; yy += 8) ctx.fillRect(bx + 3, yy, bw - 6, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(bx + 4, by + 4, Math.max(2, bw - 8), 2);
      ctx.fillStyle = '#ffffff';
      if (bw > 26 && bh > 26) {
        for (const [rx, ry] of [[bx + 5, by + 5], [bx + bw - 9, by + 5], [bx + 5, by + bh - 9], [bx + bw - 9, by + bh - 9]]) ctx.fillRect(rx, ry, 4, 4);
      }
      ctx.strokeStyle = '#12161a';
      ctx.lineWidth = 2.5;

      // Abstract opponent motifs (never likenesses)
      if (style === 'horn') {
        // Flared brass bell lines inside wide bat
        ctx.beginPath();
        ctx.moveTo(bx + bw * 0.15, by + bh * 0.5);
        ctx.lineTo(bx + bw * 0.85, by + bh * 0.15);
        ctx.moveTo(bx + bw * 0.15, by + bh * 0.5);
        ctx.lineTo(bx + bw * 0.85, by + bh * 0.85);
        ctx.stroke();
      } else if (style === 'pulse') {
        const pulseR = (0.4 + 0.35 * (Math.sin(elapsed * 4.5) * 0.5 + 0.5)) * Math.max(bw, bh);
        ctx.beginPath();
        ctx.arc(bx + bw * 0.5, by + bh * 0.5, pulseR, 0, Math.PI * 2);
        ctx.stroke();
      } else if (style === 'bono') {
        // Twin lens motif inside bat
        const r = Math.min(bw * 0.2, bh * 0.35);
        ctx.beginPath();
        ctx.arc(bx + bw * 0.3, by + bh * 0.5, r, 0, Math.PI * 2);
        ctx.arc(bx + bw * 0.7, by + bh * 0.5, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (style === 'bowie') {
        // Sharp diagonal geometric bolt
        ctx.beginPath();
        ctx.moveTo(bx + bw * 0.65, by);
        ctx.lineTo(bx + bw * 0.3, by + bh * 0.5);
        ctx.lineTo(bx + bw * 0.7, by + bh * 0.5);
        ctx.lineTo(bx + bw * 0.35, by + bh);
        ctx.stroke();
      } else if (style === 'quartet') {
        ctx.beginPath();
        ctx.moveTo(bx, by + bh * 0.5);
        ctx.lineTo(bx + bw, by + bh * 0.5);
        ctx.stroke();
      } else if (style === 'glide') {
        ctx.beginPath();
        for (let sx = 0; sx <= 16; sx++) {
          const px = bx + bw * (0.12 + 0.76 * (sx / 16));
          const py = by + bh * (0.5 + 0.22 * Math.sin((sx / 16) * Math.PI * 2 + elapsed * 3.5));
          if (sx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      } else if (style === 'soprano') {
        ctx.beginPath();
        ctx.arc(bx + bw * 0.5, by + bh * 0.55, Math.min(bw, bh) * 0.22, Math.PI * 1.1, Math.PI * 1.9);
        ctx.moveTo(bx + bw * 0.5 + Math.min(bw, bh) * 0.36, by + bh * 0.55);
        ctx.arc(bx + bw * 0.5, by + bh * 0.55, Math.min(bw, bh) * 0.36, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
      } else if (style === 'baritone') {
        ctx.beginPath();
        for (const f of [0.34, 0.5, 0.66]) {
          ctx.moveTo(bx + bw * 0.16, by + bh * f);
          ctx.lineTo(bx + bw * 0.84, by + bh * f);
        }
        ctx.stroke();
      } else if (style === 'strings') {
        ctx.beginPath();
        for (const f of [0.24, 0.41, 0.59, 0.76]) {
          ctx.moveTo(bx + bw * 0.12, by + bh * f);
          ctx.lineTo(bx + bw * 0.88, by + bh * f);
        }
        ctx.stroke();
      } else if (style === 'spark') {
        const cx = bx + bw * 0.5, cy = by + bh * 0.5, rx = bw * 0.28, ry = bh * 0.32;
        ctx.beginPath();
        ctx.moveTo(cx, cy - ry); ctx.lineTo(cx + rx, cy); ctx.lineTo(cx, cy + ry); ctx.lineTo(cx - rx, cy); ctx.closePath();
        ctx.moveTo(cx - rx * 0.65, cy - ry * 0.65); ctx.lineTo(cx + rx * 0.65, cy + ry * 0.65);
        ctx.moveTo(cx + rx * 0.65, cy - ry * 0.65); ctx.lineTo(cx - rx * 0.65, cy + ry * 0.65);
        ctx.stroke();
      } else if (style === 'orchestra') {
        ctx.beginPath();
        for (const f of [0.32, 0.5, 0.68]) {
          ctx.moveTo(bx + bw * 0.15, by + bh * f);
          ctx.lineTo(bx + bw * 0.85, by + bh * f);
        }
        ctx.moveTo(bx + bw * 0.2, by + bh * 0.82);
        ctx.lineTo(bx + bw * 0.8, by + bh * 0.18);
        ctx.stroke();
      } else if (style === 'duet') {
        ctx.beginPath();
        ctx.moveTo(bx + bw * 0.36, by + bh * 0.16); ctx.lineTo(bx + bw * 0.36, by + bh * 0.84);
        ctx.moveTo(bx + bw * 0.64, by + bh * 0.16); ctx.lineTo(bx + bw * 0.64, by + bh * 0.84);
        ctx.stroke();
      } else if (style === 'crown') {
        const cx = bx + bw * 0.5, cy = by + bh * 0.5, rx = bw * 0.26, ry = bh * 0.28;
        ctx.beginPath();
        ctx.moveTo(cx, cy - ry); ctx.lineTo(cx + rx, cy); ctx.lineTo(cx, cy + ry); ctx.lineTo(cx - rx, cy); ctx.closePath();
        ctx.stroke();
      } else if (style === 'reel') {
        ctx.beginPath();
        ctx.moveTo(bx + bw * 0.18, by + bh * 0.22); ctx.lineTo(bx + bw * 0.82, by + bh * 0.78);
        ctx.moveTo(bx + bw * 0.18, by + bh * 0.78); ctx.lineTo(bx + bw * 0.82, by + bh * 0.22);
        ctx.stroke();
      } else if (style === 'stride') {
        ctx.beginPath();
        for (const f of [0.25, 0.5, 0.75]) {
          ctx.moveTo(bx + bw * f, by + bh * 0.14);
          ctx.lineTo(bx + bw * f, by + bh * 0.86);
        }
        ctx.stroke();
      } else if (style === 'glam') {
        ctx.beginPath();
        ctx.moveTo(bx + bw * 0.22, by + bh * 0.82); ctx.lineTo(bx + bw * 0.58, by + bh * 0.18);
        ctx.moveTo(bx + bw * 0.42, by + bh * 0.82); ctx.lineTo(bx + bw * 0.78, by + bh * 0.18);
        ctx.stroke();
      } else if (style === 'avant') {
        ctx.beginPath();
        ctx.moveTo(bx + bw * 0.12, by + bh * 0.5);
        ctx.lineTo(bx + bw * 0.32, by + bh * 0.24);
        ctx.lineTo(bx + bw * 0.5, by + bh * 0.76);
        ctx.lineTo(bx + bw * 0.68, by + bh * 0.24);
        ctx.lineTo(bx + bw * 0.88, by + bh * 0.5);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  resizeObserver?.observe(canvas);
  resize();
  return {
    resize,
    renderMatch,
    getSize: () => ({ width, height }),
    getCameraPreset: () => activeCameraPreset,
    setCameraPreset: (id) => {
      activeCameraPreset = resolveCameraId(id);
      roomCanvas = null;
      roomKey = '';
      if (lastRenderState) renderMatch(lastRenderState);
      return activeCameraPreset;
    },
  };
}
