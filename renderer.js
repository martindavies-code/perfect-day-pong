import { ROOM, TIMED_STRIKE_WINDOW } from './logic.js';
import { courtFrame } from './playtest.js';
import { DEFAULT_BALL_PATTERN, drawPatternedBall, quatToMat3 } from './ball-patterns.js';

/**
 * 3D Perspective Projection + Room Ten / Factory-inspired Canvas 2D Renderer.
 * Projects true 3D (x, y, z) coordinates onto the viewport with crisp depth cues.
 */
export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let width = 1280;
  let height = 720;
  let dpr = 1;

  let vignetteCanvas = null;
  let backdropCanvas = null;
  let backdropKey = '';
  let backWallCanvas = null;
  let backWallKey = '';
  let lastScaledW = 0;
  let lastScaledH = 0;
  const ballMat3 = new Float32Array(9);

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(320, Math.floor(rect.width));
    const nextH = Math.max(240, Math.floor(rect.height));
    const sw = Math.floor(nextW * nextDpr);
    const sh = Math.floor(nextH * nextDpr);
    if (nextW === width && nextH === height && nextDpr === dpr && sw === lastScaledW && sh === lastScaledH) {
      return;
    }
    dpr = nextDpr;
    width = nextW;
    height = nextH;
    lastScaledW = sw;
    lastScaledH = sh;
    canvas.width = sw;
    canvas.height = sh;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    vignetteCanvas = null;
    backdropCanvas = null;
    backWallCanvas = null;
  }

  // Cached 1997 BBC Sport studio cyclorama: deep midnight navy overhead,
  // Grandstand royal cobalt horizon behind the court, crisp scanlines and a
  // subtle act-accent studio wash (zero orange or sunset purple).
  function drawBackdrop(accent, isWarmPhase) {
    const key = `${width}x${height}:${accent}:${isWarmPhase ? 'w' : 'c'}`;
    if (!backdropCanvas || backdropKey !== key) {
      const bc = document.createElement('canvas');
      bc.width = width;
      bc.height = height;
      const bctx = bc.getContext('2d');
      const g = bctx.createLinearGradient(0, 0, 0, height);
      if (isWarmPhase) {
        g.addColorStop(0, '#071124');
        g.addColorStop(0.38, '#10274a');
        g.addColorStop(0.57, '#1d446e');
        g.addColorStop(0.76, '#0d1e3b');
        g.addColorStop(1, '#040a17');
      } else {
        g.addColorStop(0, '#030917');
        g.addColorStop(0.36, '#081838');
        g.addColorStop(0.56, '#12316b');
        g.addColorStop(0.64, '#153878');
        g.addColorStop(0.80, '#091734');
        g.addColorStop(1, '#030814');
      }
      bctx.fillStyle = g;
      bctx.fillRect(0, 0, width, height);
      // Faint broadcast TV raster scanlines.
      bctx.save();
      bctx.globalAlpha = 0.045;
      bctx.fillStyle = accent || '#2ea8ff';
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
      const glowCol = isWarmPhase ? '#f7d038' : (accent || '#2ea8ff');
      glow.addColorStop(0, hexA(glowCol, isWarmPhase ? 0.16 : 0.17));
      glow.addColorStop(0.5, hexA(glowCol, 0.055));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = glow;
      bctx.fillRect(0, 0, width, height);
      backdropCanvas = bc;
      backdropKey = key;
    }
    ctx.drawImage(backdropCanvas, 0, 0, width, height);
  }

  function hexA(hex, alpha) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return `rgba(46,168,255,${alpha})`;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }

  // Cached edge vignette: built once per resize, drawn under ball, bats and HUD.
  function drawVignette() {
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
    ctx.drawImage(vignetteCanvas, 0, 0, width, height);
  }

  // Perspective camera behind player bat looking down +z
  function project(x, y, z, shakeX = 0, shakeY = 0) {
    const dz = Math.max(0.45, z - ROOM.cameraZ);
    // Bounded fit: the near plane (z=0, largest projection) always fits the
    // viewport with an outer margin, so corner shots stay fully visible.
    const cf = courtFrame(width, height);
    const camDist = 0 - ROOM.cameraZ;
    const sx = width * 0.5 + (x - shakeX) * ((cf.scaleX * camDist) / dz);
    const sy = height * 0.5 - (y - shakeY) * ((cf.scaleY * camDist) / dz);
    const scale = (cf.scaleBall * camDist) / dz;
    return { x: sx, y: sy, scale, dz };
  }

  // Speedball 2 / Mega Drive look: opaque stepped colour, hard outlines, no soft glow.
  function quad(p, q, r, t, fill, stroke, lw = 1) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineTo(r.x, r.y); ctx.lineTo(t.x, t.y);
    ctx.closePath();
    ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }
  function lerpP(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
  // Chunky bevelled slab used for both bats (light top-left, dark bottom-right, black outline).
  function bevelSlab(bx, by, bw, bh, base, light, dark, bevel) {
    ctx.fillStyle = '#05060f';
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

  function drawLine3D(x1, y1, z1, x2, y2, z2, shakeX, shakeY) {
    const p1 = project(x1, y1, z1, shakeX, shakeY);
    const p2 = project(x2, y2, z2, shakeX, shakeY);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  function renderMatch(state) {
    const {
      ball,
      playerPaddle,
      opponentPaddle,
      opponentBoxes,
      flashes = [],
      particles = [],
      ballTrail = [],
      shake = { x: 0, y: 0 },
      theme = { bg: '#061024', roomBg: '#0a1836', accent: '#2ea8ff', line: '#e8eef8' },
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
      reducedMotion = false,
    } = state;

    const sx = shake.x || 0;
    const sy = shake.y || 0;

    // Backdrop: 1997 BBC Sport midnight-cobalt cyclorama
    drawBackdrop(theme.accent, isWarmPhase);

    const hw = ROOM.halfW;
    const hh = ROOM.halfH;
    const d = ROOM.depth;

    // 1. Room back wall fill & subtle floor tint for depth contrast
    const fl0 = project(-hw, -hh, 0, sx, sy);
    const fr0 = project(hw, -hh, 0, sx, sy);
    const tr0 = project(hw, hh, 0, sx, sy);
    const tl0 = project(-hw, hh, 0, sx, sy);

    const fl1 = project(-hw, -hh, d, sx, sy);
    const fr1 = project(hw, -hh, d, sx, sy);
    const tr1 = project(hw, hh, d, sx, sy);
    const tl1 = project(-hw, hh, d, sx, sy);

    // Floor: opaque Speedball-style chevron slabs, alternating cobalt bands in depth.
    const NS = 16;
    for (let i = 0; i < NS; i++) {
      const t0 = i / NS, t1 = (i + 1) / NS;
      const A = lerpP(fl0, fl1, t0), B = lerpP(fr0, fr1, t0);
      const C = lerpP(fr0, fr1, t1), D = lerpP(fl0, fl1, t1);
      // perspective-correct slice positions along z
      const za = project(0, -hh, d * t0, sx, sy), zb = project(0, -hh, d * t1, sx, sy);
      const pa = project(-hw, -hh, d * t0, sx, sy), pb = project(hw, -hh, d * t0, sx, sy);
      const pc = project(hw, -hh, d * t1, sx, sy), pd = project(-hw, -hh, d * t1, sx, sy);
      void A; void B; void C; void D; void za; void zb;
      const even = i % 2 === 0;
      quad(pa, pb, pc, pd, isWarmPhase ? (even ? '#1d4a6a' : '#173b58') : (even ? '#1a3f8c' : '#132f6e'), null);
      // centre lane stripe
      const m0 = project(-hw * 0.06, -hh, d * t0, sx, sy), m1 = project(hw * 0.06, -hh, d * t0, sx, sy);
      const m2 = project(hw * 0.06, -hh, d * t1, sx, sy), m3 = project(-hw * 0.06, -hh, d * t1, sx, sy);
      if (even) quad(m0, m1, m2, m3, 'rgba(247,208,56,0.55)', null);
    }
    // Steel kerb strips along each floor edge (accent coloured)
    for (const sgn of [-1, 1]) {
      const e0 = project(sgn * hw, -hh, 0, sx, sy), e1 = project(sgn * hw, -hh, d, sx, sy);
      const i0 = project(sgn * hw * 0.9, -hh, 0, sx, sy), i1 = project(sgn * hw * 0.9, -hh, d, sx, sy);
      quad(e0, e1, i1, i0, theme.accent || '#2ea8ff', '#05060f', 2);
    }

    // Back wall plane: cached 6x4 acoustic studio wall aligned with room ribs
    drawBackWall(tl1, tr1, fl1, fr1, theme.accent, isWarmPhase);

    // Side walls and ceiling: cool BBC Sport cobalt tonal planes
    const wallFill = (p, q, r, s, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.lineTo(r.x, r.y);
      ctx.lineTo(s.x, s.y);
      ctx.closePath();
      ctx.fill();
    };
    // Side walls + ceiling: opaque riveted steel panels with hazard kick-rail.
    for (let i = 0; i < NS; i++) {
      const t0 = i / NS, t1 = (i + 1) / NS, even = i % 2 === 0;
      for (const sgn of [-1, 1]) {
        const w0b = project(sgn * hw, -hh, d * t0, sx, sy), w1b = project(sgn * hw, -hh, d * t1, sx, sy);
        const w1t = project(sgn * hw, hh, d * t1, sx, sy), w0t = project(sgn * hw, hh, d * t0, sx, sy);
        quad(w0b, w1b, w1t, w0t, even ? '#2c4a86' : '#233b70', '#0a1228', 1);
        // hazard kick-rail (bottom 14%)
        const k0 = lerpP(w0b, w0t, 0.14), k1 = lerpP(w1b, w1t, 0.14);
        quad(w0b, w1b, k1, k0, even ? '#f7d038' : '#10131f', null);
        // accent light strip at 70% height
        const l0 = lerpP(w0b, w0t, 0.66), l1 = lerpP(w1b, w1t, 0.66);
        const l0b = lerpP(w0b, w0t, 0.72), l1b = lerpP(w1b, w1t, 0.72);
        quad(l0, l1, l1b, l0b, even ? (theme.accent || '#2ea8ff') : '#e8eef8', null);
      }
      const c0a = project(-hw, hh, d * t0, sx, sy), c0b = project(hw, hh, d * t0, sx, sy);
      const c1b = project(hw, hh, d * t1, sx, sy), c1a = project(-hw, hh, d * t1, sx, sy);
      quad(c0a, c0b, c1b, c1a, even ? '#14224a' : '#0d1836', null);
      // floodlight bar down the ceiling centre
      const f0 = project(-hw * 0.18, hh, d * t0, sx, sy), f1 = project(hw * 0.18, hh, d * t0, sx, sy);
      const f2 = project(hw * 0.18, hh, d * t1, sx, sy), f3 = project(-hw * 0.18, hh, d * t1, sx, sy);
      if (even) quad(f0, f1, f2, f3, '#e8eef8', null);
    }

    // 1c. Broadcast court floor: subtle accent edge guide lines + soft specular sheen.
    {
      const edgeAlpha = isWarmPhase ? 0.22 : 0.30;
      ctx.save();
      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = edgeAlpha;
      ctx.lineWidth = 2.5;
      drawLine3D(-hw * 0.985, -hh, 0, -hw * 0.985, -hh, d, sx, sy);
      drawLine3D(hw * 0.985, -hh, 0, hw * 0.985, -hh, d, sx, sy);
      ctx.globalAlpha = edgeAlpha * 0.7;
      ctx.lineWidth = 1.4;
      for (let cz = 1; cz < 8; cz++) {
        const z = (d * cz) / 8;
        drawLine3D(-hw * 0.985, -hh, z, -hw * 0.9, -hh, z, sx, sy);
        drawLine3D(hw * 0.985, -hh, z, hw * 0.9, -hh, z, sx, sy);
      }
      ctx.restore();
    }

    // 2. Converging Grid Lines with depth fog
    const slices = 8;
    for (let i = 0; i <= slices; i++) {
      const z = (d * i) / slices;
      const fogAlpha = 0.1 + (1 - i / slices) * 0.3;
      ctx.strokeStyle = `rgba(5, 6, 15, ${fogAlpha.toFixed(3)})`;
      ctx.lineWidth = i === 0 ? 3 : 1.5;
      const a = project(-hw, -hh, z, sx, sy);
      const b = project(hw, -hh, z, sx, sy);
      const c = project(hw, hh, z, sx, sy);
      const e = project(-hw, hh, z, sx, sy);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(e.x, e.y);
      ctx.closePath();
      ctx.stroke();
    }

    // Longitudinal ribs on floor, ceiling and walls
    ctx.lineWidth = 1;
    const cols = 6;
    for (let c = 0; c <= cols; c++) {
      const x = -hw + (ROOM.width * c) / cols;
      ctx.strokeStyle = c === 0 || c === cols ? 'rgba(5,6,15,0.7)' : 'rgba(5,6,15,0.22)';
      drawLine3D(x, -hh, 0, x, -hh, d, sx, sy); // floor
      drawLine3D(x, hh, 0, x, hh, d, sx, sy);   // ceiling
    }
    const rows = 4;
    for (let r = 1; r < rows; r++) {
      const y = -hh + (ROOM.height * r) / rows;
      ctx.strokeStyle = 'rgba(5,6,15,0.0)';
      drawLine3D(-hw, y, 0, -hw, y, d, sx, sy);
      drawLine3D(hw, y, 0, hw, y, d, sx, sy);
    }

    drawVignette();

    // 2c. Slow transmit-scanline sweep: one soft band drifting down the room,
    // kept near-invisible so it never fights the ball. Disabled under reducedMotion.
    if (!reducedMotion) {
      const sweepY = (((state.elapsed || 0) % 8) / 8) * (height + 160) - 80;
      const sweepGrad = ctx.createLinearGradient(0, sweepY - 40, 0, sweepY + 40);
      sweepGrad.addColorStop(0, 'rgba(244,242,235,0)');
      sweepGrad.addColorStop(0.5, 'rgba(244,242,235,0.045)');
      sweepGrad.addColorStop(1, 'rgba(244,242,235,0)');
      ctx.fillStyle = sweepGrad;
      ctx.fillRect(0, sweepY - 40, width, 80);
    }

    // 3. DEPTH CUE: Moving Depth Ring along z at ball.z
    if (ball) {
      const bz = Math.max(0, Math.min(d, ball.z));
      const nearness = 1 - bz / d;
      const rA = project(-hw, -hh, bz, sx, sy);
      const rB = project(hw, -hh, bz, sx, sy);
      const rC = project(hw, hh, bz, sx, sy);
      const rD = project(-hw, hh, bz, sx, sy);
      ctx.save();
      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = (0.35 + nearness * 0.58) * Math.min(1.4, shadowBoost);
      ctx.lineWidth = 1.5 + nearness * 2.5 * shadowBoost;
      ctx.beginPath();
      ctx.moveTo(rA.x, rA.y);
      ctx.lineTo(rB.x, rB.y);
      ctx.lineTo(rC.x, rC.y);
      ctx.lineTo(rD.x, rD.y);
      ctx.closePath();
      ctx.stroke();

      // Tick marks pointing at ball X/Y on the depth ring
      const bxProj = project(ball.x, -hh, bz, sx, sy);
      const byProj = project(-hw, ball.y, bz, sx, sy);
      ctx.beginPath();
      ctx.moveTo(bxProj.x, rA.y - 6);
      ctx.lineTo(bxProj.x, rA.y + 6);
      ctx.moveTo(rA.x - 6, byProj.y);
      ctx.lineTo(rA.x + 6, byProj.y);
      ctx.stroke();
      ctx.restore();
    }

    // 3b. Gravity arrows: chevrons drifting along both side walls in the direction gravity
    // pulls the ball (down normally, up once Bowie flips it, gold). Makes gravity readable.
    {
      const g = state.gravityY == null ? ROOM.defaultGravityY : state.gravityY;
      const up = g > 0;
      const flipped = up;
      const col = flipped ? '#f7d038' : 'rgba(190,215,255,0.85)';
      const t = reducedMotion ? 0 : ((state.elapsed || 0) * 0.55) % 1;
      const span = 1.5;
      for (const sgn of [-1, 1]) {
        for (let zi = 0; zi < 4; zi++) {
          const z = 2.2 + zi * 3.4;
          for (let k = 0; k < 3; k++) {
            let f = (k + (up ? t : 1 - t)) / 3; // 0..1 position in travel
            const y = -span + f * 2 * span;
            const dy = up ? -0.28 : 0.28; // chevron arms trail behind the tip
            const wx = sgn * (hw - 0.02);
            const a = project(wx, y + dy, z - 0.45, sx, sy);
            const b = project(wx, y, z, sx, sy);
            const c = project(wx, y + dy, z + 0.45, sx, sy);
            const fade = Math.sin(Math.PI * f);
            ctx.save();
            ctx.globalAlpha = 0.25 + 0.65 * fade;
            ctx.lineJoin = 'miter';
            ctx.lineWidth = Math.max(3, b.scale * 0.2);
            ctx.strokeStyle = '#05060f';
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.stroke();
            ctx.lineWidth = Math.max(1.5, b.scale * 0.1);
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

    if (ball) {
      const heightAboveFloor = Math.max(0, ball.y - (-hh));
      const shadowScale = Math.max(0.35, 1 - heightAboveFloor / (ROOM.height * 1.4));
      const shProj = project(ball.x, -hh + 0.01, ball.z, sx, sy);
      const rx = Math.max(4, ball.radius * 1.35 * shadowScale * shProj.scale);
      const ry = Math.max(2, rx * 0.38);
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.82)';
      ctx.beginPath();
      ctx.ellipse(shProj.x, shProj.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();

      const bp = project(ball.x, ball.y, ball.z, sx, sy);
      const bRad = Math.max(5.5, ball.radius * bp.scale);
      const omegaMag = Math.hypot(ball.omegaX || 0, ball.omegaY || 0, ball.omegaZ || 0);
      const highSpin = omegaMag > 8.5;

      // Chunky stepped trail: hard square "sprite" afterimages (no soft ribbon).
      if (ballTrail.length > 0 && !reducedMotion) {
        for (let i = 0; i < ballTrail.length; i++) {
          const pt = ballTrail[i];
          const tp = project(pt.x, pt.y, pt.z, sx, sy);
          const tFrac = (i + 1) / (ballTrail.length + 1);
          const trailCol = onFire
            ? (tFrac > 0.66 ? '#fff3a8' : tFrac > 0.33 ? '#f7d038' : '#e11d48')
            : highSpin
              ? (tFrac > 0.55 ? '#ffe373' : '#2ea8ff')
              : (tFrac > 0.5 ? '#bfe6ff' : '#4aa8ff');
          const sz = Math.max(3, Math.round(ball.radius * tp.scale * (0.3 + 0.5 * tFrac) * (onFire ? 1.4 : 1) / 2) * 2);
          ctx.fillStyle = '#05060f';
          ctx.fillRect(Math.round(tp.x - sz / 2) - 1, Math.round(tp.y - sz / 2) - 1, sz + 2, sz + 2);
          ctx.fillStyle = trailCol;
          ctx.fillRect(Math.round(tp.x - sz / 2), Math.round(tp.y - sz / 2), sz, sz);
        }
      }

      // 7. Ball in 3D perspective: lit sphere (offset hotspot + rim) with a
      // soft glow and a mirrored floor reflection.
      const refl = project(ball.x, -hh - (ball.y + hh), ball.z, sx, sy);
      const reflAlpha = 0;
      if (reflAlpha > 0.01) {
        ctx.save();
        ctx.fillStyle = `rgba(244,247,252,${reflAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(refl.x, refl.y, bRad, Math.max(2, bRad * 0.38), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      // Hard outline ring (16-bit sprite edge) instead of a soft halo
      ctx.fillStyle = '#05060f';
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, bRad + 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = onFire ? '#e11d48' : (highSpin ? '#f7d038' : '#e8eef8');
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, bRad + 1.5, 0, Math.PI * 2);
      ctx.fill();
      if (ballQuat) quatToMat3(ballQuat, ballMat3);
      drawPatternedBall(ctx, bp.x, bp.y, bRad, ballQuat ? ballMat3 : null, ballPattern, {
        accent: theme.accent,
        onFire,
      });

      // Serve-ready cue: crisp BBC calibration reticle around poised ball
      if (phase === 'awaiting_serve') {
        const pulse = reducedMotion ? 0 : Math.sin((state.elapsed || 0) * 4.5);
        const rr = bRad * (1.58 + pulse * 0.1);
        ctx.strokeStyle = state.score?.server === 'player' ? '#f7d038' : theme.accent;
        ctx.globalAlpha = 0.72 + pulse * 0.14;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, rr, -0.45, 0.45);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, rr, Math.PI - 0.45, Math.PI + 0.45);
        ctx.stroke();
      }
      // Reap cue: a ring closes in on the ball as it nears your bat and turns
      // solid gold with REAP while a click would count (the timing window).
      if (phase === 'rally' && ball.vz < -1e-6 && ball.z > ROOM.playerZ) {
        const ttc = (ball.z - ROOM.playerZ) / -ball.vz;
        const lead = TIMED_STRIKE_WINDOW + 0.3;
        if (ttc < lead) {
          const inWin = ttc <= TIMED_STRIKE_WINDOW;
          const k = Math.max(0, Math.min(1, (ttc - TIMED_STRIKE_WINDOW) / 0.3));
          const rr = bRad * (1.45 + k * 2.4);
          ctx.strokeStyle = inWin ? '#f7d038' : '#ffffff';
          ctx.globalAlpha = inWin ? 0.95 : 0.35 + (1 - k) * 0.4;
          ctx.lineWidth = inWin ? 3.4 : 1.8;
          ctx.beginPath();
          ctx.arc(bp.x, bp.y, rr, 0, Math.PI * 2);
          ctx.stroke();
          if (inWin) {
            ctx.globalAlpha = 1;
            ctx.font = `900 ${Math.max(13, Math.round(bRad * 0.9))}px 'Arial Black', Impact, 'Helvetica Neue', sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.lineWidth = 4;
            ctx.strokeStyle = '#5c0f26';
            ctx.strokeText('REAP!', bp.x, bp.y - rr - 3);
            ctx.fillStyle = '#f7d038';
            ctx.fillText('REAP!', bp.x, bp.y - rr - 3);
          }
        }
      }
      ctx.restore();
    }

    // 8. Particles
    for (const pt of particles) {
      const pp = project(pt.x, pt.y, pt.z, sx, sy);
      ctx.save();
      ctx.fillStyle = pt.color || theme.accent;
      ctx.globalAlpha = Math.max(0, pt.life);
      const sz = Math.max(2, pt.size * pp.scale);
      ctx.fillRect(pp.x - sz * 0.5, pp.y - sz * 0.5, sz, sz);
      ctx.restore();
    }

    // 8b. Peripheral broadcast court-rim feedback: point-win, point-loss & ON FIRE
    if (pointFlashTimer > 0 || onFire) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tl0.x, tl0.y);
      ctx.lineTo(tr0.x, tr0.y);
      ctx.lineTo(fr0.x, fr0.y);
      ctx.lineTo(fl0.x, fl0.y);
      ctx.closePath();
      if (pointFlashTimer > 0) {
        const frac = Math.min(1, pointFlashTimer / 0.42);
        ctx.strokeStyle = pointFlashKind === 'win' ? '#12a150' : '#e11d48';
        ctx.globalAlpha = frac * 0.85;
        ctx.lineWidth = 3.5 + frac * 2.5;
        ctx.stroke();
      } else if (onFire) {
        const flicker = reducedMotion ? 0.55 : 0.48 + Math.sin((state.elapsed || 0) * 10) * 0.12;
        ctx.strokeStyle = '#f7d038';
        ctx.globalAlpha = flicker;
        ctx.lineWidth = 3;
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

      ctx.save();
      // Glass bat with a solid chrome frame (see-through so the ball stays readable)
      ctx.fillStyle = hexA(theme.accent || '#2ea8ff', 0.16);
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = 'rgba(244,247,252,0.10)';
      for (let yy = by + 4; yy < by + bh - 2; yy += 6) ctx.fillRect(bx, yy, bw, 2);
      const fr = Math.max(5, Math.min(9, Math.min(bw, bh) * 0.12));
      // black outline, then four bevelled chrome rails
      ctx.fillStyle = '#05060f';
      ctx.fillRect(bx - 2, by - 2, bw + 4, fr + 4);
      ctx.fillRect(bx - 2, by + bh - fr - 2, bw + 4, fr + 4);
      ctx.fillRect(bx - 2, by - 2, fr + 4, bh + 4);
      ctx.fillRect(bx + bw - fr - 2, by - 2, fr + 4, bh + 4);
      ctx.fillStyle = '#c9d4ea';
      ctx.fillRect(bx, by, bw, fr);
      ctx.fillRect(bx, by, fr, bh);
      ctx.fillStyle = '#6f82aa';
      ctx.fillRect(bx, by + bh - fr, bw, fr);
      ctx.fillRect(bx + bw - fr, by, fr, bh);
      // bright top highlight + accent inlay
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx, by, bw, 2);
      ctx.fillRect(bx, by, 2, bh);
      ctx.fillStyle = theme.accent || '#2ea8ff';
      ctx.fillRect(bx + fr + 2, by + fr + 2, bw - fr * 2 - 4, 2);
      ctx.fillRect(bx + fr + 2, by + bh - fr - 4, bw - fr * 2 - 4, 2);
      // solid corner rivet blocks in gold
      ctx.fillStyle = '#f7d038';
      const rv = fr + 2;
      for (const [rx, ry] of [[bx - 1, by - 1], [bx + bw - rv + 1, by - 1], [bx - 1, by + bh - rv + 1], [bx + bw - rv + 1, by + bh - rv + 1]]) {
        ctx.fillRect(rx, ry, rv, rv);
        ctx.strokeStyle = '#05060f';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rx, ry, rv, rv);
      }
      // pixel centre sight
      ctx.fillStyle = theme.accent || '#2ea8ff';
      const cx = bx + bw * 0.5;
      const cy = by + bh * 0.5;
      ctx.fillRect(cx - 9, cy - 1, 6, 3);
      ctx.fillRect(cx + 3, cy - 1, 6, 3);
      ctx.fillRect(cx - 1, cy - 9, 3, 6);
      ctx.fillRect(cx - 1, cy + 3, 3, 6);
      ctx.restore();
    }

    // 10. Optional Bono corner sunglasses overlay (strictly in corners, never obscures playfield)
    if (bonoShades) {
      ctx.save();
      ctx.fillStyle = 'rgba(6, 14, 32, 0.78)';
      ctx.strokeStyle = '#f7d038';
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
  function drawBackWall(tl, tr, fl, fr, accent, isWarmPhase) {
    const bw = tr.x - tl.x;
    const bh = fl.y - tl.y;
    if (bw <= 2 || bh <= 2) return;
    const pxW = Math.max(64, Math.round(bw * dpr));
    const pxH = Math.max(48, Math.round(bh * dpr));
    const key = `${pxW}x${pxH}:${accent}:${isWarmPhase ? 'w' : 'c'}`;

    if (!backWallCanvas || backWallKey !== key) {
      const wc = document.createElement('canvas');
      wc.width = pxW;
      wc.height = pxH;
      const wctx = wc.getContext('2d');

      // 1. Studio key-light royal navy / spotlight slate-teal base
      const wallGrad = wctx.createLinearGradient(0, 0, 0, pxH);
      if (isWarmPhase) {
        wallGrad.addColorStop(0, '#142b47');
        wallGrad.addColorStop(0.45, '#0e2036');
        wallGrad.addColorStop(1, '#081424');
      } else {
        wallGrad.addColorStop(0, '#0f224a');
        wallGrad.addColorStop(0.42, '#0a1836');
        wallGrad.addColorStop(1, '#060e21');
      }
      wctx.fillStyle = wallGrad;
      wctx.fillRect(0, 0, pxW, pxH);

      // Soft central studio flood spill from overhead cornice
      const overheadGlow = wctx.createRadialGradient(
        pxW * 0.5, pxH * 0.08, 0,
        pxW * 0.5, pxH * 0.16, pxW * 0.55
      );
      overheadGlow.addColorStop(0, hexA(isWarmPhase ? '#f7d038' : (accent || '#2ea8ff'), 0.16));
      overheadGlow.addColorStop(1, 'rgba(0,0,0,0)');
      wctx.fillStyle = overheadGlow;
      wctx.fillRect(0, 0, pxW, pxH * 0.5);

      // 2. 6x4 Coffered Acoustic-Baffle Panelling aligned with room grid ribs
      const cols = 6;
      const rows = 4;
      const panelW = pxW / cols;
      const panelH = pxH / rows;
      const pad = Math.max(2, Math.round(Math.min(panelW, panelH) * 0.07));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = Math.round(c * panelW) + pad;
          const y = Math.round(r * panelH) + pad;
          const w = Math.max(6, Math.round((c + 1) * panelW) - pad - x);
          const h = Math.max(6, Math.round((r + 1) * panelH) - pad - y);

          // Recessed acoustic pad interior
          wctx.fillStyle = r === rows - 1
            ? (isWarmPhase ? 'rgba(6,16,28,0.48)' : 'rgba(5,10,24,0.48)')
            : (isWarmPhase ? 'rgba(10,24,42,0.34)' : 'rgba(8,16,36,0.36)');
          wctx.fillRect(x, y, w, h);

          // Subtle vertical acoustic diffuser flutes inside main bays
          if (r < rows - 1 && w >= 12 && h >= 12) {
            const slats = 4;
            const innerX = x + 2;
            const innerW = w - 4;
            for (let s = 0; s < slats; s++) {
              const sx2 = Math.round(innerX + ((s + 0.5) / slats) * innerW);
              wctx.fillStyle = 'rgba(0,0,0,0.22)';
              wctx.fillRect(sx2, y + 3, 1, h - 6);
              wctx.fillStyle = 'rgba(244,247,252,0.045)';
              wctx.fillRect(sx2 + 1, y + 3, 1, h - 6);
            }
          }

          // Crisp panel bevel: top/left highlight, bottom/right recess shadow
          wctx.strokeStyle = 'rgba(244,247,252,0.08)';
          wctx.lineWidth = Math.max(1, dpr * 0.75);
          wctx.beginPath();
          wctx.moveTo(x, y + h);
          wctx.lineTo(x, y);
          wctx.lineTo(x + w, y);
          wctx.stroke();

          wctx.strokeStyle = 'rgba(0,0,0,0.38)';
          wctx.beginPath();
          wctx.moveTo(x + w, y);
          wctx.lineTo(x + w, y + h);
          wctx.lineTo(x, y + h);
          wctx.stroke();
        }
      }

      // 3. Lower architectural dado / skirting rail along bottom 11%
      const dadoY = Math.round(pxH * 0.89);
      wctx.fillStyle = 'rgba(4,9,20,0.52)';
      wctx.fillRect(0, dadoY, pxW, pxH - dadoY);
      wctx.fillStyle = 'rgba(244,247,252,0.12)';
      wctx.fillRect(0, dadoY, pxW, Math.max(1, Math.round(dpr)));

      // 3b. Grandstand: tiered pixel crowd along the top, hoardings with chevrons below
      {
        const crowdCols = ['#e11d48', '#f7d038', '#f4f7fc', '#2ea8ff', '#12a150', '#ff8a2a', '#8c4bd6'];
        const cell = Math.max(3, Math.round(pxH / 70));
        let seed = 7;
        const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
        const tierH = Math.round(pxH * 0.30);
        wctx.fillStyle = '#05060f';
        wctx.fillRect(0, 0, pxW, tierH);
        for (let y = 0; y < tierH; y += cell) {
          const tier = Math.floor(y / (tierH / 4));
          for (let x = 0; x < pxW; x += cell) {
            const c = crowdCols[Math.floor(rnd() * crowdCols.length)];
            wctx.fillStyle = c;
            wctx.globalAlpha = 0.5 + tier * 0.1;
            wctx.fillRect(x + 1, y + 1, cell - 1, cell - 1);
          }
        }
        wctx.globalAlpha = 1;
        // hoarding band
        const hy = tierH, hh2 = Math.round(pxH * 0.07);
        wctx.fillStyle = '#f7d038';
        wctx.fillRect(0, hy, pxW, hh2);
        wctx.fillStyle = '#05060f';
        for (let x = -hh2; x < pxW; x += hh2 * 2) {
          wctx.beginPath();
          wctx.moveTo(x, hy + hh2); wctx.lineTo(x + hh2, hy); wctx.lineTo(x + hh2 * 1.5, hy); wctx.lineTo(x + hh2 * 0.5, hy + hh2);
          wctx.closePath(); wctx.fill();
        }
      }

      // 4. Subtle etched 1997 BBC Sport Orbital Atom Globe emblem at centre
      const cx2 = pxW * 0.5;
      const cy2 = pxH * 0.48;
      const ringR = Math.min(pxW, pxH) * 0.22;
      wctx.strokeStyle = 'rgba(244,247,252,0.095)';
      wctx.lineWidth = Math.max(1, dpr);
      wctx.beginPath();
      wctx.arc(cx2, cy2, ringR, 0, Math.PI * 2);
      wctx.stroke();
      // Orbital atom rings around the globe
      for (const ang of [-0.46, 0.46, Math.PI * 0.5]) {
        wctx.beginPath();
        wctx.ellipse(cx2, cy2, ringR * 1.48, ringR * 0.46, ang, 0, Math.PI * 2);
        wctx.stroke();
      }
      const tick = ringR * 0.22;
      wctx.beginPath();
      wctx.moveTo(cx2 - ringR * 1.48 - tick, cy2);
      wctx.lineTo(cx2 - ringR * 1.48 + tick, cy2);
      wctx.moveTo(cx2 + ringR * 1.48 - tick, cy2);
      wctx.lineTo(cx2 + ringR * 1.48 + tick, cy2);
      wctx.stroke();

      // 5. Recessed inner studio cornice frame + act-accent top/bottom backlit trim
      const inset = Math.max(3, Math.round(pxW * 0.009));
      wctx.strokeStyle = 'rgba(244,247,252,0.12)';
      wctx.lineWidth = Math.max(1, dpr);
      wctx.strokeRect(inset, inset, pxW - inset * 2, pxH - inset * 2);

      const trimH = Math.max(2, Math.round(dpr * 2));
      wctx.fillStyle = hexA(isWarmPhase ? '#f7d038' : (accent || '#2ea8ff'), 0.34);
      wctx.fillRect(inset, inset, pxW - inset * 2, trimH);
      wctx.fillRect(inset, pxH - inset - trimH, pxW - inset * 2, trimH);

      // Subtle corner bracket rivets
      const rPad = inset + Math.max(3, Math.round(dpr * 4));
      const rRad = Math.max(1.2, dpr * 1.4);
      wctx.fillStyle = 'rgba(244,247,252,0.22)';
      for (const [rx, ry] of [
        [rPad, rPad],
        [pxW - rPad, rPad],
        [rPad, pxH - rPad],
        [pxW - rPad, pxH - rPad],
      ]) {
        wctx.beginPath();
        wctx.arc(rx, ry, rRad, 0, Math.PI * 2);
        wctx.fill();
      }

      backWallCanvas = wc;
      backWallKey = key;
    }

    ctx.drawImage(backWallCanvas, tl.x, tl.y, bw, bh);
    ctx.strokeStyle = 'rgba(244,247,252,0.58)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(fl.x, fl.y);
    ctx.lineTo(fr.x, fr.y);
    ctx.lineTo(tr.x, tr.y);
    ctx.lineTo(tl.x, tl.y);
    ctx.closePath();
    ctx.stroke();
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

      const bowieColors = ['#2ea8ff', '#f7d038', '#e11d48', '#f4f7fc'];
      const strokeCol = style === 'lou'
        ? '#f4f7fc'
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
        [fillTop, fillBottom] = ['rgba(247, 208, 56, 0.34)', 'rgba(202, 162, 34, 0.20)'];
      } else {
        const oppFillCol = strokeCol || '#2ea8ff';
        [fillTop, fillBottom] = [hexA(oppFillCol, 0.30), hexA(oppFillCol, 0.16)];
      }

      // Solid Mega Drive slab: opaque banded metal, black outline, bevel + rivets
      const solidBase = style === 'lou' ? (i % 2 === 0 ? '#e8edf7' : '#171d2e')
        : style === 'piano' ? (i % 2 === 0 ? '#e8edf7' : '#171d2e')
        : style === 'horn' ? '#d9a521'
        : (strokeCol || '#2ea8ff');
      bevelSlab(bx, by, bw, bh, solidBase, 'rgba(255,255,255,0.7)', 'rgba(0,0,0,0.5)', Math.max(3, Math.min(bw, bh) * 0.14));
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      for (let yy = by + 6; yy < by + bh - 4; yy += 8) ctx.fillRect(bx + 3, yy, bw - 6, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(bx + 4, by + 4, Math.max(2, bw - 8), 2);
      ctx.fillStyle = '#f7d038';
      if (bw > 26 && bh > 26) {
        for (const [rx, ry] of [[bx + 5, by + 5], [bx + bw - 9, by + 5], [bx + 5, by + bh - 9], [bx + bw - 9, by + bh - 9]]) ctx.fillRect(rx, ry, 4, 4);
      }
      ctx.strokeStyle = '#05060f';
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
  };
  }
