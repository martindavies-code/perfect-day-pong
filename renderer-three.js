import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ROOM, TIMED_STRIKE_WINDOW, STRONG_GRAVITY_THRESHOLD } from './logic.js';
import { courtFrame } from './playtest.js';
import { DEFAULT_BALL_PATTERN } from './ball-patterns.js';
import {
  DEFAULT_CAMERA,
  CAMERA_PRESETS,
  resolveCameraId,
  createCameraProjector,
  isSurfaceInwardVisible,
} from './camera.js';

/**
 * Three.js WebGL 3D Renderer for Perfect Day Pong 3D.
 * Preserves exact near-plane / far-plane screen projection via courtFrame(w, h),
 * exposes a configurable camera object for future camera-angle options,
 * and layers real 3D studio lighting, soft shadows, PBR materials, 3D ball spin
 * trails, architectural act backdrops, and restrained UnrealBloomPass post-processing.
 */

let skinUpright = false;
export function setRenderSkinThree(skin) {
  skinUpright = skin === 'bbc97';
}

const WALL_THEMES = {
  act1: { top: '#0b5a8c', bottom: '#0b2433', glow: '#1c95da', ink: '#bfe0f5', motif: 'rings' },
  act2: { top: '#0a6a38', bottom: '#0a2616', glow: '#01ae42', ink: '#c4f0d4', motif: 'sunburst' },
  act3: { top: '#7a1a14', bottom: '#260e0c', glow: '#e22319', ink: '#ffd0cb', motif: 'chevrons' },
  lou: { top: '#2a323a', bottom: '#0e1114', glow: '#f7f7f7', ink: '#f7f7f7', motif: 'skyline' },
};
function wallThemeFor(id) { return WALL_THEMES[id] || WALL_THEMES.act1; }

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return [28, 149, 218];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hexAlpha(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

// ============================================================================
// EQUIRECTANGULAR SPHERE TEXTURES FOR ALL 7 BALL PATTERNS
// ============================================================================
const ICO_PHI = (1 + Math.sqrt(5)) * 0.5;
const ICO_VERTS = [
  [-1, ICO_PHI, 0], [1, ICO_PHI, 0], [-1, -ICO_PHI, 0], [1, -ICO_PHI, 0],
  [0, -1, ICO_PHI], [0, 1, ICO_PHI], [0, -1, -ICO_PHI], [0, 1, -ICO_PHI],
  [ICO_PHI, 0, -1], [ICO_PHI, 0, 1], [-ICO_PHI, 0, -1], [-ICO_PHI, 0, 1],
].map(([x, y, z]) => {
  const inv = 1 / Math.hypot(x, y, z);
  return [x * inv, y * inv, z * inv];
});
const ICO_FACE_CENTERS = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
].map(([ia, ib, ic]) => {
  const a = ICO_VERTS[ia], b = ICO_VERTS[ib], c = ICO_VERTS[ic];
  const sx = a[0] + b[0] + c[0], sy = a[1] + b[1] + c[1], sz = a[2] + b[2] + c[2];
  const inv = 1 / Math.hypot(sx, sy, sz);
  return [sx * inv, sy * inv, sz * inv];
});

const TESTCARD_COLS = [
  [138, 138, 134], [183, 164, 0], [0, 163, 163],
  [0, 146, 63], [163, 0, 123], [192, 28, 28], [28, 63, 160],
];

function createBallEquirectTexture(patternId, onFire) {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const baseRgb = onFire ? [255, 240, 200] : [244, 247, 252];
  const deg = Math.PI / 180;

  for (let py = 0; py < h; py++) {
    const v = 1 - (py + 0.5) / h;
    const lat = (v - 0.5) * Math.PI;
    const theta = (1 - v) * Math.PI;
    const sinT = Math.sin(theta);
    const ny = Math.cos(theta);
    const latDeg = lat / deg;

    for (let px = 0; px < w; px++) {
      const u = (px + 0.5) / w;
      const phi = u * Math.PI * 2;
      // Match Three.js SphereGeometry standard UV -> normal mapping
      const nx = -sinT * Math.cos(phi);
      const nz = sinT * Math.sin(phi);
      const lon = Math.atan2(nx, nz); // [-PI, PI]
      const lon01 = (lon + Math.PI) / (Math.PI * 2);

      let r = baseRgb[0], g = baseRgb[1], b = baseRgb[2];

      if (patternId === 'boing') {
        const i = Math.floor(lon01 * 8) & 7;
        const j = Math.floor(((latDeg + 90) / 180) * 8) & 7;
        if ((i + j) % 2 === 0) {
          r = onFire ? 235 : 225;
          g = onFire ? 45 : 29;
          b = onFire ? 28 : 72;
        }
      } else if (patternId === 'telstar70') {
        let maxDot = -1;
        for (let k = 0; k < ICO_VERTS.length; k++) {
          const V = ICO_VERTS[k];
          const d = nx * V[0] + ny * V[1] + nz * V[2];
          if (d > maxDot) maxDot = d;
        }
        if (maxDot > Math.cos(0.375)) {
          [r, g, b] = onFire ? [92, 15, 38] : [15, 29, 56];
        } else if (maxDot > Math.cos(0.392)) {
          [r, g, b] = [190, 200, 215];
        }
      } else if (patternId === 'tango78' || patternId === 'charter_gold') {
        const charter = patternId === 'charter_gold';
        let maxVert = -1;
        for (let k = 0; k < ICO_VERTS.length; k++) {
          const V = ICO_VERTS[k];
          const d = nx * V[0] + ny * V[1] + nz * V[2];
          if (d > maxVert) maxVert = d;
        }
        let maxFace = -1;
        for (let k = 0; k < ICO_FACE_CENTERS.length; k++) {
          const F = ICO_FACE_CENTERS[k];
          const d = nx * F[0] + ny * F[1] + nz * F[2];
          if (d > maxFace) maxFace = d;
        }
        if (charter) {
          if (maxVert > Math.cos(0.515)) {
            [r, g, b] = [12, 19, 36]; // Obsidian base
          } else {
            [r, g, b] = [212, 175, 55]; // Gold triads
          }
          if (maxFace > 0.96) [r, g, b] = [255, 226, 122];
        } else {
          // Classic Tango '78 concave circles around each icosahedron vertex
          if (maxVert < Math.cos(0.515)) {
            [r, g, b] = onFire ? [168, 22, 46] : [14, 34, 72];
          }
          if (maxFace > 0.965) {
            [r, g, b] = [255, 255, 255];
          }
        }
      } else if (patternId === 'testcard') {
        const absLat = Math.abs(latDeg);
        if (absLat <= 24) {
          const colIdx = Math.min(6, Math.max(0, Math.floor(lon01 * 7)));
          [r, g, b] = TESTCARD_COLS[colIdx];
        } else if (absLat <= 32 || (absLat >= 68 && absLat <= 73)) {
          [r, g, b] = [11, 22, 48];
        } else if (absLat > 73 && (Math.abs(nx) < 0.045 || Math.abs(nz) < 0.045)) {
          [r, g, b] = [225, 29, 72];
        }
      } else if (patternId === 'globe97') {
        const absLat = Math.abs(latDeg);
        const modLon = ((lon * (180 / Math.PI) + 180) % 45 + 45) % 45;
        const modLat = ((latDeg + 90) % 30 + 30) % 30;
        if (absLat <= 7) {
          const bandIdx = Math.floor(lon01 * 8);
          if (bandIdx % 2 === 0 && absLat <= 4.5 && ((lon01 * 8) % 1) > 0.3 && ((lon01 * 8) % 1) < 0.7) {
            [r, g, b] = [225, 29, 72];
          } else {
            [r, g, b] = onFire ? [247, 208, 56] : [224, 184, 51];
          }
        } else if (modLon < 2.2 || modLon > 42.8 || modLat < 2.2 || modLat > 27.8) {
          [r, g, b] = onFire ? [153, 21, 56] : [18, 43, 102];
        }
      } else if (patternId === 'starman') {
        // Aladdin bolt zig-zag seam around two opposite hemispheres
        const sLon = ((lon01 * 2) % 1);
        const zBand = ny * 1.4 - (Math.abs(sLon - 0.5) < 0.25 ? (sLon - 0.25) * 2.2 : (0.75 - sLon) * 2.2);
        if (Math.abs(ny) < 0.85 && Math.abs(Math.sin(lon * 2 + ny * 3.1)) < 0.14) {
          [r, g, b] = [15, 34, 71];
        } else if (zBand > -0.18 && zBand < 0.16 && Math.abs(Math.cos(lon)) > 0.35) {
          [r, g, b] = Math.sin(lon) >= 0 ? [225, 29, 72] : [28, 149, 218];
        }
      }

      const idx = (py * w + px) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// BACK WALL TEXTURE PAINTER (1024x640) + OPPONENT FACE PAINTER (256x192)
// ============================================================================
function paintBackWallCanvas(wallThemeId) {
  const w = 1024, h = 640;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const t = wallThemeFor(wallThemeId);

  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, t.top);
  g.addColorStop(1, t.bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5, cy = h * 0.46, R = Math.min(w, h) * 0.34;
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.6);
  glow.addColorStop(0, hexAlpha(t.glow, 0.22));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.lineWidth = Math.max(3, Math.round(h / 90));
  ctx.strokeStyle = hexAlpha(t.ink, 0.36);
  ctx.fillStyle = hexAlpha(t.ink, 0.18);
  if (t.motif === 'rings') {
    for (const k of [1, 0.72, 0.44]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.16, 0, Math.PI * 2);
    ctx.fill();
  } else if (t.motif === 'sunburst') {
    const n = 16;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = a0 + Math.PI / n;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, Math.hypot(w, h), a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.45, 0, Math.PI * 2);
    ctx.stroke();
  } else if (t.motif === 'chevrons') {
    for (let k = 0; k < 4; k++) {
      const y = cy - R * 0.5 + k * R * 0.36, half = R * (1.1 - k * 0.12), d = R * 0.34;
      ctx.beginPath();
      ctx.moveTo(cx - half, y);
      ctx.lineTo(cx, y + d);
      ctx.lineTo(cx + half, y);
      ctx.stroke();
    }
  } else if (t.motif === 'skyline') {
    ctx.fillStyle = hexAlpha('#f7f7f7', 0.62);
    ctx.beginPath();
    ctx.arc(cx, h * 0.4, R * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#050506';
    let x = 0, seed = 11;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const base = h * 0.88;
    while (x < w) {
      const bw = w * (0.04 + rnd() * 0.05), bh = h * (0.18 + rnd() * 0.3);
      ctx.fillRect(x, base - bh, bw + 1, bh + 2);
      if (rnd() > 0.7) ctx.fillRect(x + bw * 0.45, base - bh - h * 0.08, Math.max(2, bw * 0.08), h * 0.08);
      ctx.fillStyle = hexAlpha('#f7f7f7', 0.38);
      for (let wy = base - bh + h * 0.03; wy < base - h * 0.03; wy += h * 0.045) {
        if (rnd() > 0.55) ctx.fillRect(x + bw * 0.25, wy, bw * 0.18, h * 0.014);
      }
      ctx.fillStyle = '#050506';
      x += bw;
    }
  }

  // Acoustic baffle grid seams
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 2;
  for (let gx = 1; gx < 6; gx++) {
    ctx.beginPath();
    ctx.moveTo((w * gx) / 6, 0);
    ctx.lineTo((w * gx) / 6, h);
    ctx.stroke();
  }
  for (let gy = 1; gy < 4; gy++) {
    ctx.beginPath();
    ctx.moveTo(0, (h * gy) / 4);
    ctx.lineTo(w, (h * gy) / 4);
    ctx.stroke();
  }

  // Skirting dado + glowing trim
  const dado = Math.round(h * 0.88);
  ctx.fillStyle = 'rgba(0,0,0,0.58)';
  ctx.fillRect(0, dado, w, h - dado);
  ctx.fillStyle = hexAlpha(t.glow, 0.85);
  ctx.fillRect(0, dado, w, Math.max(4, Math.round(h / 100)));

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function paintOpponentFaceTexture(style, solidBase) {
  const bw = 256, bh = 192;
  const c = document.createElement('canvas');
  c.width = bw;
  c.height = bh;
  const ctx = c.getContext('2d');

  // Outer frame + metallic bevel fill matching Mega Drive / BBC studio slab
  ctx.fillStyle = '#12161a';
  ctx.fillRect(0, 0, bw, bh);
  ctx.fillStyle = solidBase;
  ctx.fillRect(6, 6, bw - 12, bh - 12);

  const b = 14;
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.fillRect(6, 6, bw - 12, b);
  ctx.fillRect(6, 6, b, bh - 12);
  ctx.fillStyle = 'rgba(0,0,0,0.46)';
  ctx.fillRect(6, bh - 6 - b, bw - 12, b);
  ctx.fillRect(bw - 6 - b, 6, b, bh - 12);

  // Brushed horizontal slats
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let yy = 22; yy < bh - 16; yy += 14) ctx.fillRect(18, yy, bw - 36, 4);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(16, 14, bw - 32, 4);

  // Corner rivet highlights
  ctx.fillStyle = '#ffffff';
  for (const [rx, ry] of [[16, 16], [bw - 26, 16], [16, bh - 26], [bw - 26, bh - 26]]) {
    ctx.fillRect(rx, ry, 10, 10);
  }

  ctx.strokeStyle = '#12161a';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (style === 'horn') {
    ctx.beginPath();
    ctx.moveTo(bw * 0.15, bh * 0.5); ctx.lineTo(bw * 0.85, bh * 0.15);
    ctx.moveTo(bw * 0.15, bh * 0.5); ctx.lineTo(bw * 0.85, bh * 0.85);
    ctx.stroke();
  } else if (style === 'pulse') {
    ctx.beginPath();
    ctx.arc(bw * 0.5, bh * 0.5, Math.min(bw, bh) * 0.34, 0, Math.PI * 2);
    ctx.stroke();
  } else if (style === 'bono') {
    const r = Math.min(bw * 0.18, bh * 0.32);
    ctx.beginPath();
    ctx.arc(bw * 0.32, bh * 0.5, r, 0, Math.PI * 2);
    ctx.moveTo(bw * 0.68 + r, bh * 0.5);
    ctx.arc(bw * 0.68, bh * 0.5, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (style === 'bowie') {
    ctx.beginPath();
    ctx.moveTo(bw * 0.65, bh * 0.1);
    ctx.lineTo(bw * 0.3, bh * 0.5);
    ctx.lineTo(bw * 0.7, bh * 0.5);
    ctx.lineTo(bw * 0.35, bh * 0.9);
    ctx.stroke();
  } else if (style === 'quartet') {
    ctx.beginPath();
    ctx.moveTo(14, bh * 0.5);
    ctx.lineTo(bw - 14, bh * 0.5);
    ctx.stroke();
  } else if (style === 'glide') {
    ctx.beginPath();
    for (let sx = 0; sx <= 16; sx++) {
      const px = bw * (0.14 + 0.72 * (sx / 16));
      const py = bh * (0.5 + 0.22 * Math.sin((sx / 16) * Math.PI * 2));
      if (sx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } else if (style === 'soprano') {
    ctx.beginPath();
    ctx.arc(bw * 0.5, bh * 0.55, Math.min(bw, bh) * 0.22, Math.PI * 1.1, Math.PI * 1.9);
    ctx.moveTo(bw * 0.5 + Math.min(bw, bh) * 0.36 * Math.cos(Math.PI * 1.1), bh * 0.55 + Math.min(bw, bh) * 0.36 * Math.sin(Math.PI * 1.1));
    ctx.arc(bw * 0.5, bh * 0.55, Math.min(bw, bh) * 0.36, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  } else if (style === 'baritone') {
    ctx.beginPath();
    for (const f of [0.34, 0.5, 0.66]) {
      ctx.moveTo(bw * 0.16, bh * f); ctx.lineTo(bw * 0.84, bh * f);
    }
    ctx.stroke();
  } else if (style === 'strings') {
    ctx.beginPath();
    for (const f of [0.24, 0.41, 0.59, 0.76]) {
      ctx.moveTo(bw * 0.14, bh * f); ctx.lineTo(bw * 0.86, bh * f);
    }
    ctx.stroke();
  } else if (style === 'spark') {
    const cx = bw * 0.5, cy = bh * 0.5, rx = bw * 0.26, ry = bh * 0.3;
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry); ctx.lineTo(cx + rx, cy); ctx.lineTo(cx, cy + ry); ctx.lineTo(cx - rx, cy); ctx.closePath();
    ctx.moveTo(cx - rx * 0.65, cy - ry * 0.65); ctx.lineTo(cx + rx * 0.65, cy + ry * 0.65);
    ctx.moveTo(cx + rx * 0.65, cy - ry * 0.65); ctx.lineTo(cx - rx * 0.65, cy + ry * 0.65);
    ctx.stroke();
  } else if (style === 'orchestra') {
    ctx.beginPath();
    for (const f of [0.32, 0.5, 0.68]) {
      ctx.moveTo(bw * 0.16, bh * f); ctx.lineTo(bw * 0.84, bh * f);
    }
    ctx.moveTo(bw * 0.2, bh * 0.82); ctx.lineTo(bw * 0.8, bh * 0.18);
    ctx.stroke();
  } else if (style === 'duet') {
    ctx.beginPath();
    ctx.moveTo(bw * 0.36, bh * 0.16); ctx.lineTo(bw * 0.36, bh * 0.84);
    ctx.moveTo(bw * 0.64, bh * 0.16); ctx.lineTo(bw * 0.64, bh * 0.84);
    ctx.stroke();
  } else if (style === 'crown') {
    const cx = bw * 0.5, cy = bh * 0.5, rx = bw * 0.26, ry = bh * 0.28;
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry); ctx.lineTo(cx + rx, cy); ctx.lineTo(cx, cy + ry); ctx.lineTo(cx - rx, cy); ctx.closePath();
    ctx.stroke();
  } else if (style === 'reel') {
    ctx.beginPath();
    ctx.moveTo(bw * 0.18, bh * 0.22); ctx.lineTo(bw * 0.82, bh * 0.78);
    ctx.moveTo(bw * 0.18, bh * 0.78); ctx.lineTo(bw * 0.82, bh * 0.22);
    ctx.stroke();
  } else if (style === 'stride') {
    ctx.beginPath();
    for (const f of [0.25, 0.5, 0.75]) {
      ctx.moveTo(bw * f, bh * 0.14); ctx.lineTo(bw * f, bh * 0.86);
    }
    ctx.stroke();
  } else if (style === 'glam') {
    ctx.beginPath();
    ctx.moveTo(bw * 0.22, bh * 0.82); ctx.lineTo(bw * 0.58, bh * 0.18);
    ctx.moveTo(bw * 0.42, bh * 0.82); ctx.lineTo(bw * 0.78, bh * 0.18);
    ctx.stroke();
  } else if (style === 'avant') {
    ctx.beginPath();
    ctx.moveTo(bw * 0.14, bh * 0.5);
    ctx.lineTo(bw * 0.32, bh * 0.24);
    ctx.lineTo(bw * 0.5, bh * 0.76);
    ctx.lineTo(bw * 0.68, bh * 0.24);
    ctx.lineTo(bw * 0.86, bh * 0.5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createReapLabelSprite() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.font = '800 58px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#1a0c04';
  ctx.strokeText('REAP!', 128, 50);
  ctx.fillStyle = '#ffd426';
  ctx.fillText('REAP!', 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.18, 0.44, 1);
  sprite.visible = false;
  return { sprite, tex, mat };
}

function createGlassScanTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  for (let y = 0; y < 128; y += 6) ctx.fillRect(0, y, 64, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createFloorGridTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 512);
  // Subtle alternating depth panels & brushed studio grain
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, i * 32, 256, 32);
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(0, i * 32, 256, 2);
  }
  for (let x = 0; x <= 6; x++) {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(Math.round((x / 6) * 254), 0, 2, 512);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// MAIN THREE.JS RENDERER FACTORY
// ============================================================================
export function createRendererThree(canvas, options = {}) {
  const disposableTex = [];
  const disposableGeo = [];
  const disposableMat = [];
  const trackTex = (t) => { disposableTex.push(t); return t; };
  const trackGeo = (g) => { disposableGeo.push(g); return g; };
  const trackMat = (m) => { disposableMat.push(m); return m; };

  let width = 1280;
  let height = 720;
  let dpr = 1;
  let cachedCourtFrame = courtFrame(width, height);
  let lastScaledW = 0;
  let lastScaledH = 0;
  let lastRenderState = null;
  let resizing = false;
  let disposed = false;
  let renderCount = 0;

  // Bloom toggle rules: ON by default, OFF via ?bloom=0 or prefers-reduced-motion: reduce
  const urlRequestedBloom = options.bloom !== false;
  const rmMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let reducedMotionMedia = Boolean(rmMedia?.matches);
  let manualBloomEnabled = urlRequestedBloom;
  function isReducedMotionNow() {
    return Boolean(rmMedia ? rmMedia.matches : reducedMotionMedia);
  }
  function effectiveBloomEnabled() {
    return Boolean(manualBloomEnabled && !isReducedMotionNow());
  }

  // Configurable camera state (preserves setCameraConfig/getCameraConfig API contract)
  const cameraConfig = {
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    fovScale: 1,
    ...(options.cameraConfig || {}),
  };
  let activeCameraPreset = resolveCameraId(options.cameraPreset || DEFAULT_CAMERA);
  const basisMat4 = new THREE.Matrix4();
  const extraQuat = new THREE.Quaternion();
  const extraEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpVecX = new THREE.Vector3();
  const tmpVecY = new THREE.Vector3();
  const tmpVecZ = new THREE.Vector3();

  // WebGLRenderer creation (throws cleanly if WebGL unavailable so router falls back to 2D)
  const webglRenderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  webglRenderer.outputColorSpace = THREE.SRGBColorSpace;
  webglRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  webglRenderer.toneMappingExposure = 1.06;
  webglRenderer.shadowMap.enabled = true;
  webglRenderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#27303a');
  scene.fog = new THREE.FogExp2('#202831', 0.0085);

  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.25, 64);
  camera.rotation.order = 'YXZ';

  // ---- Post-processing composer (built lazily when bloom enabled) ----
  let composer = null;
  let renderPass = null;
  let bloomPass = null;
  let outputPass = null;
  let composerFailed = false;

  function ensureComposer() {
    if (composer || composerFailed) return;
    try {
      const rtType = webglRenderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
      const rt = new THREE.WebGLRenderTarget(
        Math.max(1, Math.floor(width * dpr)),
        Math.max(1, Math.floor(height * dpr)),
        { type: rtType, samples: 0 }
      );
      composer = new EffectComposer(webglRenderer, rt);
      composer.setPixelRatio(dpr);
      composer.setSize(width, height);
      renderPass = new RenderPass(scene, camera);
      // Restrained threshold so shadows/court/paddles stay sharp while ON FIRE, REAP, and ceiling floodlights glow
      bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.28, 0.34, 0.86);
      outputPass = new OutputPass();
      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);
    } catch {
      composerFailed = true;
      composer = null;
    }
  }

  // ---- Studio Lighting Rig ----
  const hemiLight = new THREE.HemisphereLight('#eef5fc', '#1f2832', 1.45);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#ffffff', 1.75);
  keyLight.position.set(2.0, 6.2, 5.0);
  keyLight.target.position.set(0, -0.5, -8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0006;
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 28;
  keyLight.shadow.camera.left = -6;
  keyLight.shadow.camera.right = 6;
  keyLight.shadow.camera.top = 6;
  keyLight.shadow.camera.bottom = -6;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const frontStudioLight = new THREE.PointLight('#cfe6f8', 3.8, 22, 1.15);
  frontStudioLight.position.set(0, 1.35, 2.2);
  scene.add(frontStudioLight);

  const midStudioLight = new THREE.PointLight('#d8e6f3', 2.4, 20, 1.2);
  midStudioLight.position.set(0, 1.4, -7.2);
  scene.add(midStudioLight);

  const backStudioLight = new THREE.PointLight('#1c95da', 4.5, 22, 1.4);
  backStudioLight.position.set(0, 1.6, -13.8);
  scene.add(backStudioLight);

  const ballLight = new THREE.PointLight('#6fd4ff', 2.0, 10, 1.6);
  ballLight.position.set(0, 0, -8);
  scene.add(ballLight);

  // ---- Room Corridor Geometry ----
  const hw = ROOM.halfW;
  const hh = ROOM.halfH;
  const d = ROOM.depth;
  const gridTex = trackTex(createFloorGridTexture());

  const floorOwned = [];
  const ceilOwned = [];
  const leftWallOwned = [];
  const rightWallOwned = [];
  const leftStrips88 = [];
  const rightStrips88 = [];
  const leftStrips97 = [];
  const rightStrips97 = [];
  const leftGravity = [];
  const rightGravity = [];

  const floorMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#414f5d',
    map: gridTex,
    roughness: 0.36,
    metalness: 0.16,
  }));
  const floorMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(ROOM.width, d)), floorMat);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.set(0, -hh, -d * 0.5);
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);
  floorOwned.push(floorMesh);

  const ceilingMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#343f4a',
    map: gridTex,
    roughness: 0.62,
    metalness: 0.1,
  }));
  const ceilingMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(ROOM.width, d)), ceilingMat);
  ceilingMesh.rotation.x = Math.PI * 0.5;
  ceilingMesh.position.set(0, hh, -d * 0.5);
  scene.add(ceilingMesh);
  ceilOwned.push(ceilingMesh);

  const wallMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#4a5765',
    map: gridTex,
    roughness: 0.48,
    metalness: 0.14,
  }));
  const leftWallMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(d, ROOM.height)), wallMat);
  leftWallMesh.rotation.y = Math.PI * 0.5;
  leftWallMesh.position.set(-hw, 0, -d * 0.5);
  leftWallMesh.receiveShadow = true;
  scene.add(leftWallMesh);
  leftWallOwned.push(leftWallMesh);

  const rightWallMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(d, ROOM.height)), wallMat);
  rightWallMesh.rotation.y = -Math.PI * 0.5;
  rightWallMesh.position.set(hw, 0, -d * 0.5);
  rightWallMesh.receiveShadow = true;
  scene.add(rightWallMesh);
  rightWallOwned.push(rightWallMesh);

  // Raised floor kerbs + accent trim lines
  const accentMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#1c95da',
    emissive: '#1c95da',
    emissiveIntensity: 0.45,
    roughness: 0.3,
    metalness: 0.45,
  }));
  const kerbGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.12, d));
  for (const sgn of [-1, 1]) {
    const kerb = new THREE.Mesh(kerbGeo, accentMat);
    kerb.position.set(sgn * (hw - 0.16), -hh + 0.05, -d * 0.5);
    kerb.receiveShadow = true;
    scene.add(kerb);
    floorOwned.push(kerb);
  }

  // Floor center dashes + ceiling studio light bars
  const floodMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#f7f7f7',
    emissive: '#ffffff',
    emissiveIntensity: 1.05,
    roughness: 0.2,
  }));
  const dashMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#eef4fa',
    emissive: '#dce8f5',
    emissiveIntensity: 0.22,
    roughness: 0.45,
  }));
  const dashGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.015, 0.72));
  const floodGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.06, 0.72));
  for (let i = 0; i < 8; i++) {
    const zCenter = -(i * 2 + 0.85);
    const dash = new THREE.Mesh(dashGeo, dashMat);
    dash.position.set(0, -hh + 0.008, zCenter);
    dash.receiveShadow = true;
    scene.add(dash);
    floorOwned.push(dash);

    const lightBar = new THREE.Mesh(floodGeo, floodMat);
    lightBar.position.set(0, hh - 0.03, zCenter);
    scene.add(lightBar);
    ceilOwned.push(lightBar);
  }

  // Transverse 3D structural gantry ribs every 2m
  const ribMat = trackMat(new THREE.MeshStandardMaterial({ color: '#13181e', roughness: 0.5, metalness: 0.65 }));
  const vRibGeo = trackGeo(new THREE.BoxGeometry(0.11, ROOM.height, 0.12));
  const hRibGeo = trackGeo(new THREE.BoxGeometry(ROOM.width, 0.11, 0.12));
  for (let i = 0; i <= 8; i++) {
    const z = -(d * i) / 8;
    const lr = new THREE.Mesh(vRibGeo, ribMat); lr.position.set(-hw + 0.04, 0, z); scene.add(lr); leftWallOwned.push(lr);
    const rr = new THREE.Mesh(vRibGeo, ribMat); rr.position.set(hw - 0.04, 0, z); scene.add(rr); rightWallOwned.push(rr);
    const tr = new THREE.Mesh(hRibGeo, ribMat); tr.position.set(0, hh - 0.04, z); scene.add(tr); ceilOwned.push(tr);
  }

  // BBC 88 / BBC 97 wall strips
  const wallStripGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.2, d));
  const stripMats88 = [
    trackMat(new THREE.MeshStandardMaterial({ color: '#0081cc', emissive: '#0081cc', emissiveIntensity: 0.28, roughness: 0.35 })),
    trackMat(new THREE.MeshStandardMaterial({ color: '#e22319', emissive: '#e22319', emissiveIntensity: 0.28, roughness: 0.35 })),
    trackMat(new THREE.MeshStandardMaterial({ color: '#01ae42', emissive: '#01ae42', emissiveIntensity: 0.28, roughness: 0.35 })),
  ];
  const wallStrips88 = [];
  const wallStrips97 = [];
  for (const sgn of [-1, 1]) {
    const ys = [0.64, 0.89, 1.14];
    for (let si = 0; si < 3; si++) {
      const m = new THREE.Mesh(wallStripGeo, stripMats88[si]);
      m.position.set(sgn * (hw - 0.025), ys[si], -d * 0.5);
      scene.add(m);
      wallStrips88.push(m);
      if (sgn < 0) leftStrips88.push(m); else rightStrips88.push(m);
    }
    const whiteStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.3, d)), dashMat);
    whiteStrip.position.set(sgn * (hw - 0.025), 0.78, -d * 0.5);
    scene.add(whiteStrip);
    wallStrips97.push(whiteStrip);
    if (sgn < 0) leftStrips97.push(whiteStrip); else rightStrips97.push(whiteStrip);
  }

  // ---- Back Wall Plane + 3D Architectural Act Relief ----
  const backWallTexCache = new Map();
  function getBackWallTex(wallThemeId) {
    if (!backWallTexCache.has(wallThemeId)) {
      backWallTexCache.set(wallThemeId, trackTex(paintBackWallCanvas(wallThemeId)));
    }
    return backWallTexCache.get(wallThemeId);
  }
  const backWallMat = trackMat(new THREE.MeshStandardMaterial({
    map: getBackWallTex('act1'),
    roughness: 0.65,
    metalness: 0.1,
    emissive: '#ffffff',
    emissiveMap: getBackWallTex('act1'),
    emissiveIntensity: 0.28,
  }));
  const backWallMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(ROOM.width, ROOM.height)), backWallMat);
  backWallMesh.position.set(0, 0, -d - 0.08);
  scene.add(backWallMesh);

  // 3D relief props in front of back wall (per act theme)
  const actReliefGroups = {
    act1: new THREE.Group(),
    act2: new THREE.Group(),
    act3: new THREE.Group(),
    lou: new THREE.Group(),
  };
  const act1RingGroup = new THREE.Group();
  let louMoonMesh = null;
  {
    // Act 1: 3D Studio A orbital metallic rings
    const ringMat = trackMat(new THREE.MeshStandardMaterial({
      color: '#bfe0f5',
      emissive: '#1c95da',
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.6,
    }));
    act1RingGroup.position.set(0, 0.15, -d - 0.01);
    for (const r of [1.55, 1.12, 0.68]) {
      const m = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(r, 0.045, 12, 48)), ringMat);
      act1RingGroup.add(m);
    }
    actReliefGroups.act1.add(act1RingGroup);
    // Act 2: Sunburst studio baffles in relief
    const finMat = trackMat(new THREE.MeshStandardMaterial({
      color: '#19a959',
      emissive: '#01ae42',
      emissiveIntensity: 0.35,
      roughness: 0.4,
      metalness: 0.45,
    }));
    const finGeo = trackGeo(new THREE.BoxGeometry(0.12, 3.6, 0.14));
    for (let k = -3; k <= 3; k++) {
      const fin = new THREE.Mesh(finGeo, finMat);
      fin.position.set(k * 0.95, 0, -d - 0.01);
      fin.rotation.z = k * 0.14;
      actReliefGroups.act2.add(fin);
    }
    // Act 3: Bold 3D crimson chevron beams
    const chevMat = trackMat(new THREE.MeshStandardMaterial({
      color: '#ff6e66',
      emissive: '#e22319',
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.5,
    }));
    const armGeo = trackGeo(new THREE.BoxGeometry(2.2, 0.14, 0.12));
    for (let k = 0; k < 3; k++) {
      const y = -0.7 + k * 0.85;
      const l = new THREE.Mesh(armGeo, chevMat); l.position.set(-0.92, y, -d - 0.01); l.rotation.z = -0.34;
      const r = new THREE.Mesh(armGeo, chevMat); r.position.set(0.92, y, -d - 0.01); r.rotation.z = 0.34;
      actReliefGroups.act3.add(l, r);
    }
    // Lou Reed: 3D glowing moon disc + foreground dark skyline blocks
    const moonMat = trackMat(new THREE.MeshBasicMaterial({ color: '#f7f7f7' }));
    louMoonMesh = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(1.15, 36)), moonMat);
    louMoonMesh.position.set(0, 0.48, -d - 0.02);
    actReliefGroups.lou.add(louMoonMesh);
    const bldgMat = trackMat(new THREE.MeshStandardMaterial({ color: '#090b0e', roughness: 0.85, metalness: 0.2 }));
    const heights = [1.4, 2.2, 1.1, 2.7, 1.8, 0.9, 2.5, 1.5, 2.0, 1.2];
    for (let i = 0; i < heights.length; i++) {
      const bh = heights[i];
      const bm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, bh, 0.24)), bldgMat);
      bm.position.set(-hw + 0.55 + i * 0.76, -hh + 0.3 + bh * 0.5, -d + 0.02);
      actReliefGroups.lou.add(bm);
    }
  }
  for (const g of Object.values(actReliefGroups)) {
    g.visible = false;
    scene.add(g);
  }

  // ---- Dynamic Depth Tracking Frame (at ball.z) ----
  const depthFrameGroup = new THREE.Group();
  const depthFrameMat = trackMat(new THREE.MeshBasicMaterial({ color: '#1c95da', transparent: true, opacity: 0.7 }));
  const dfTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ROOM.width, 0.04, 0.04)), depthFrameMat); dfTop.position.y = hh - 0.02;
  const dfBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ROOM.width, 0.04, 0.04)), depthFrameMat); dfBot.position.y = -hh + 0.02;
  const dfL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, ROOM.height, 0.04)), depthFrameMat); dfL.position.x = -hw + 0.02;
  const dfR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, ROOM.height, 0.04)), depthFrameMat); dfR.position.x = hw - 0.02;
  const tickX = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.26, 0.06)), depthFrameMat); tickX.position.y = -hh + 0.1;
  const tickY = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.06, 0.06)), depthFrameMat); tickY.position.x = -hw + 0.1;
  depthFrameGroup.add(dfTop, dfBot, dfL, dfR, tickX, tickY);
  scene.add(depthFrameGroup);
  ceilOwned.push(dfTop);
  floorOwned.push(dfBot, tickX);
  leftWallOwned.push(dfL, tickY);
  rightWallOwned.push(dfR);

  // Outer Studio Cyclorama Apron surrounding corridor opening (z = -0.02)
  const apronMat = trackMat(new THREE.MeshBasicMaterial({ color: '#27313b' }));
  const apronL = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(14, 24)), apronMat); apronL.position.set(-hw - 7, 0, -0.03);
  const apronR = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(14, 24)), apronMat); apronR.position.set(hw + 7, 0, -0.03);
  const apronT = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(ROOM.width + 28, 12)), apronMat); apronT.position.set(0, hh + 6, -0.03);
  const apronB = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(ROOM.width + 28, 12)), apronMat); apronB.position.set(0, -hh - 6, -0.03);
  const apronMeshes = [apronL, apronR, apronT, apronB];
  scene.add(...apronMeshes);

  // ---- Court-Rim Feedback Frame (z = +0.075 in front of mouth rib: point flash / reap / onFire glow) ----
  const rimFrameGroup = new THREE.Group();
  const rimFrameMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffd426', transparent: true, opacity: 0 }));
  const rimT = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ROOM.width, 0.08, 0.03)), rimFrameMat); rimT.position.y = hh - 0.04;
  const rimB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ROOM.width, 0.08, 0.03)), rimFrameMat); rimB.position.y = -hh + 0.04;
  const rimL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, ROOM.height, 0.03)), rimFrameMat); rimL.position.x = -hw + 0.04;
  const rimR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, ROOM.height, 0.03)), rimFrameMat); rimR.position.x = hw - 0.04;
  rimFrameGroup.add(rimT, rimB, rimL, rimR);
  rimFrameGroup.position.z = 0.075;
  rimFrameGroup.visible = false;
  scene.add(rimFrameGroup);
  ceilOwned.push(rimT);
  floorOwned.push(rimB);
  leftWallOwned.push(rimL);
  rightWallOwned.push(rimR);

  // ---- Bowie Upward Gravity Chevrons ----
  const gravityGroup = new THREE.Group();
  const gravityChevMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffd426', transparent: true, opacity: 0.9 }));
  const chevPartGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.08, 0.45));
  const gravityChevrons = [];
  for (const sgn of [-1, 1]) {
    for (let zi = 0; zi < 4; zi++) {
      const z = -(2.2 + zi * 3.4);
      for (let k = 0; k < 3; k++) {
        const g = new THREE.Group();
        const a = new THREE.Mesh(chevPartGeo, gravityChevMat); a.position.set(0, -0.1, 0.16); a.rotation.x = 0.55;
        const b = new THREE.Mesh(chevPartGeo, gravityChevMat); b.position.set(0, -0.1, -0.16); b.rotation.x = -0.55;
        g.add(a, b);
        g.position.set(sgn * (hw - 0.06), 0, z);
        gravityGroup.add(g);
        gravityChevrons.push({ group: g, k });
        if (sgn < 0) leftGravity.push(g); else rightGravity.push(g);
      }
    }
  }
  gravityGroup.visible = false;
  scene.add(gravityGroup);

  // ---- Ball, Shadow, Glow Corona, Trails, Reticles ----
  const ballScaleGroup = new THREE.Group();
  scene.add(ballScaleGroup);

  const ballTexCache = new Map();
  function getBallTex(patternId, onFire) {
    const key = `${patternId}:${onFire ? 'f' : 'n'}`;
    if (!ballTexCache.has(key)) {
      ballTexCache.set(key, trackTex(createBallEquirectTexture(patternId, onFire)));
    }
    return ballTexCache.get(key);
  }
  const ballGeo = trackGeo(new THREE.SphereGeometry(ROOM.ballRadius, 32, 24));
  const ballMat = trackMat(new THREE.MeshStandardMaterial({
    map: getBallTex(DEFAULT_BALL_PATTERN, false),
    roughness: 0.24,
    metalness: 0.14,
    emissive: '#000000',
    emissiveIntensity: 0,
  }));
  const ballMesh = new THREE.Mesh(ballGeo, ballMat);
  ballMesh.castShadow = true;
  ballScaleGroup.add(ballMesh);

  // Crisp silhouette rim + ON FIRE corona halo behind ball (billboard-friendly ring)
  const fireCoronaMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#ff7b00',
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const fireCoronaMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(ROOM.ballRadius * 1.48, 20, 16)), fireCoronaMat);
  fireCoronaMesh.visible = false;
  ballScaleGroup.add(fireCoronaMesh);

  // Serve & REAP 3D rings + sprite
  const reapRingMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffd426', transparent: true, opacity: 0.9, depthWrite: false }));
  const reapRingMesh = new THREE.Mesh(trackGeo(new THREE.RingGeometry(ROOM.ballRadius * 1.32, ROOM.ballRadius * 1.56, 40)), reapRingMat);
  reapRingMesh.visible = false;
  ballScaleGroup.add(reapRingMesh);

  const reapOuterGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ff9500', transparent: true, opacity: 0.45, depthWrite: false }));
  const reapOuterGlow = new THREE.Mesh(trackGeo(new THREE.RingGeometry(ROOM.ballRadius * 1.24, ROOM.ballRadius * 1.72, 40)), reapOuterGlowMat);
  reapOuterGlow.visible = false;
  ballScaleGroup.add(reapOuterGlow);

  const reapSpriteBundle = createReapLabelSprite();
  trackTex(reapSpriteBundle.tex);
  trackMat(reapSpriteBundle.mat);
  scene.add(reapSpriteBundle.sprite);

  // Explicit Floor Contact Shadow & Ring
  const floorShadowGroup = new THREE.Group();
  const shadowDiscMat = trackMat(new THREE.MeshBasicMaterial({ color: '#030508', transparent: true, opacity: 0.78, depthWrite: false }));
  const shadowDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(ROOM.ballRadius * 1.35, 24)), shadowDiscMat);
  shadowDisc.rotation.x = -Math.PI * 0.5;
  const shadowRingMat = trackMat(new THREE.MeshBasicMaterial({ color: '#1c95da', transparent: true, opacity: 0.5, depthWrite: false }));
  const shadowRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(ROOM.ballRadius * 1.25, ROOM.ballRadius * 1.44, 24)), shadowRingMat);
  shadowRing.rotation.x = -Math.PI * 0.5;
  floorShadowGroup.add(shadowDisc, shadowRing);
  scene.add(floorShadowGroup);

  // Bono Decoy Shadow
  const decoyShadowMat = trackMat(new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.28, depthWrite: false }));
  const decoyShadow = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.35, 20)), decoyShadowMat);
  decoyShadow.rotation.x = -Math.PI * 0.5;
  decoyShadow.visible = false;
  scene.add(decoyShadow);

  // Preallocated Zero-Alloc 3D Ribbon Trail
  const MAX_TRAIL = 48;
  const trailPos = new Float32Array(MAX_TRAIL * 2 * 3);
  const trailCol = new Float32Array(MAX_TRAIL * 2 * 3);
  const trailGeo = trackGeo(new THREE.BufferGeometry());
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
  const trailIndices = [];
  for (let i = 0; i < MAX_TRAIL - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, e = a + 3;
    trailIndices.push(a, b, c, b, e, c);
  }
  trailGeo.setIndex(trailIndices);
  const trailMat = trackMat(new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.frustumCulled = false;
  trailMesh.visible = false;
  scene.add(trailMesh);

  // Preallocated Particle Pool (sparks + embers)
  const MAX_PARTS = 96;
  const partGeo = trackGeo(new THREE.OctahedronGeometry(1, 0));
  const partMat = trackMat(new THREE.MeshBasicMaterial({ vertexColors: false }));
  const particlePool = [];
  const particleGroup = new THREE.Group();
  for (let i = 0; i < MAX_PARTS; i++) {
    const pm = new THREE.Mesh(partGeo, trackMat(new THREE.MeshBasicMaterial({ color: '#ff7b00', transparent: true, opacity: 1 })));
    pm.visible = false;
    particleGroup.add(pm);
    particlePool.push(pm);
  }
  scene.add(particleGroup);

  // Pooled 3D Arrival Flash Rings
  const MAX_FLASHES = 8;
  const flashRingGeo = trackGeo(new THREE.RingGeometry(0.86, 1.0, 32));
  const flashPool = [];
  for (let i = 0; i < MAX_FLASHES; i++) {
    const mat = trackMat(new THREE.MeshBasicMaterial({ color: '#1c95da', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    const mesh = new THREE.Mesh(flashRingGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    flashPool.push(mesh);
  }

  // ---- Player Glass-and-Chrome 3D Paddle (z = 0) ----
  const playerGroup = new THREE.Group();
  const glassScanTex = trackTex(createGlassScanTexture());
  const glassMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#1c95da',
    transparent: true,
    opacity: 0.16,
    roughness: 0.12,
    metalness: 0.25,
    alphaMap: glassScanTex,
    depthWrite: false,
  }));
  const glassPane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1, 1)), glassMat);
  playerGroup.add(glassPane);

  const railMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#d4dce4',
    roughness: 0.26,
    metalness: 0.72,
    emissive: '#000000',
    emissiveIntensity: 0,
  }));
  const inlayMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#1c95da',
    emissive: '#1c95da',
    emissiveIntensity: 0.85,
    roughness: 0.25,
  }));
  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const pRailTop = new THREE.Mesh(unitBoxGeo, railMat);
  const pRailBot = new THREE.Mesh(unitBoxGeo, railMat);
  const pRailLeft = new THREE.Mesh(unitBoxGeo, railMat);
  const pRailRight = new THREE.Mesh(unitBoxGeo, railMat);
  const pInlayTop = new THREE.Mesh(unitBoxGeo, inlayMat);
  const pInlayBot = new THREE.Mesh(unitBoxGeo, inlayMat);
  const pCrossH = new THREE.Mesh(unitBoxGeo, inlayMat);
  const pCrossV = new THREE.Mesh(unitBoxGeo, inlayMat);
  const pRivets = [0, 1, 2, 3].map(() => new THREE.Mesh(unitBoxGeo, railMat));
  playerGroup.add(pRailTop, pRailBot, pRailLeft, pRailRight, pInlayTop, pInlayBot, pCrossH, pCrossV, ...pRivets);
  scene.add(playerGroup);

  function layoutPlayerPaddle(w, h) {
    glassPane.scale.set(w, h, 1);
    const fr = Math.max(0.055, Math.min(0.09, Math.min(w, h) * 0.11));
    const depthZ = 0.085;
    pRailTop.scale.set(w, fr, depthZ); pRailTop.position.set(0, (h - fr) * 0.5, 0);
    pRailBot.scale.set(w, fr, depthZ); pRailBot.position.set(0, -(h - fr) * 0.5, 0);
    pRailLeft.scale.set(fr, Math.max(0.01, h - fr * 2), depthZ); pRailLeft.position.set(-(w - fr) * 0.5, 0, 0);
    pRailRight.scale.set(fr, Math.max(0.01, h - fr * 2), depthZ); pRailRight.position.set((w - fr) * 0.5, 0, 0);

    const inlayLen = Math.max(0.05, w - fr * 2.2);
    pInlayTop.scale.set(inlayLen, 0.022, 0.095); pInlayTop.position.set(0, h * 0.5 - fr - 0.02, 0);
    pInlayBot.scale.set(inlayLen, 0.022, 0.095); pInlayBot.position.set(0, -h * 0.5 + fr + 0.02, 0);

    pCrossH.scale.set(0.18, 0.022, 0.03); pCrossH.position.set(0, 0, 0.01);
    pCrossV.scale.set(0.022, 0.18, 0.03); pCrossV.position.set(0, 0, 0.01);

    const rSz = fr * 1.2;
    const coords = [
      [-(w - rSz) * 0.5, (h - rSz) * 0.5],
      [(w - rSz) * 0.5, (h - rSz) * 0.5],
      [-(w - rSz) * 0.5, -(h - rSz) * 0.5],
      [(w - rSz) * 0.5, -(h - rSz) * 0.5],
    ];
    for (let i = 0; i < 4; i++) {
      pRivets[i].scale.set(rSz, rSz, 0.105);
      pRivets[i].position.set(coords[i][0], coords[i][1], 0);
    }
  }

  // ---- Pooled Opponent 3D Beveled Bats (z = -ROOM.opponentZ) ----
  const oppFaceTexCache = new Map();
  function getOppFaceTex(style, solidBase) {
    const key = `${style}:${solidBase}`;
    if (!oppFaceTexCache.has(key)) {
      oppFaceTexCache.set(key, trackTex(paintOpponentFaceTexture(style, solidBase)));
    }
    return oppFaceTexCache.get(key);
  }

  const MAX_OPP_SEGS = 6;
  const oppSegs = [];
  for (let i = 0; i < MAX_OPP_SEGS; i++) {
    const bodyMat = trackMat(new THREE.MeshStandardMaterial({ color: '#1c95da', roughness: 0.35, metalness: 0.45 }));
    const faceMat = trackMat(new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.32,
      metalness: 0.35,
      emissive: '#ffffff',
      emissiveIntensity: 0.14,
    }));
    const mats = [bodyMat, bodyMat, bodyMat, bodyMat, faceMat, bodyMat]; // +Z face (+Z points toward player!)
    const mesh = new THREE.Mesh(unitBoxGeo, mats);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    scene.add(mesh);
    oppSegs.push({ mesh, bodyMat, faceMat, curKey: '' });
  }

  // ---- Bono Corner Sunglasses Overlay (strictly in bottom corners) ----
  const bonoShadesGroup = new THREE.Group();
  const shadesMat = trackMat(new THREE.MeshBasicMaterial({ color: '#161b20', transparent: true, opacity: 0.85, depthTest: false }));
  const shadeL = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.62, 0.3)), shadesMat);
  const shadeR = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.62, 0.3)), shadesMat);
  shadeL.position.set(-1.35, -0.78, -2.2);
  shadeR.position.set(1.35, -0.78, -2.2);
  bonoShadesGroup.add(shadeL, shadeR);
  bonoShadesGroup.visible = false;
  camera.add(bonoShadesGroup);
  scene.add(camera);

  // ---- Projection Sync via courtFrame + camera.js projector ----
  function updateCameraProjection(proj, shakeX = 0, shakeY = 0) {
    const cf = cachedCourtFrame;
    const camDist = 0 - ROOM.cameraZ; // +3.4
    const near = 0.25;
    const far = 64.0;
    const fs = Math.max(0.25, Math.min(2.5, Number(cameraConfig.fovScale) || 1));
    const m = camera.projectionMatrix.elements;

    if (!proj || proj.isAxialDefault) {
      const kx = (2 * cf.scaleX * camDist / Math.max(1, width)) * fs;
      const ky = (2 * cf.scaleY * camDist / Math.max(1, height)) * fs;

      camera.position.set(
        shakeX + (cameraConfig.offsetX || 0),
        shakeY + (cameraConfig.offsetY || 0),
        camDist + (cameraConfig.offsetZ || 0)
      );
      camera.rotation.set(
        cameraConfig.pitch || 0,
        cameraConfig.yaw || 0,
        cameraConfig.roll || 0
      );
      camera.updateMatrixWorld();

      m[0] = kx; m[1] = 0; m[2] = 0; m[3] = 0;
      m[4] = 0; m[5] = ky; m[6] = 0; m[7] = 0;
      m[8] = 0; m[9] = 0; m[10] = -(far + near) / (far - near); m[11] = -1;
      m[12] = 0; m[13] = 0; m[14] = -(2 * far * near) / (far - near); m[15] = 0;
      bonoShadesGroup.position.set(0, 0, 0);
    } else {
      camera.position.set(
        proj.pos.x + shakeX + (cameraConfig.offsetX || 0),
        proj.pos.y + shakeY + (cameraConfig.offsetY || 0),
        -proj.pos.z + (cameraConfig.offsetZ || 0)
      );
      basisMat4.makeBasis(
        tmpVecX.set(proj.right.x, proj.right.y, -proj.right.z),
        tmpVecY.set(proj.up.x, proj.up.y, -proj.up.z),
        tmpVecZ.set(-proj.forward.x, -proj.forward.y, proj.forward.z)
      );
      camera.quaternion.setFromRotationMatrix(basisMat4);
      if (cameraConfig.pitch || cameraConfig.yaw || cameraConfig.roll) {
        extraEuler.set(cameraConfig.pitch || 0, cameraConfig.yaw || 0, cameraConfig.roll || 0, 'YXZ');
        extraQuat.setFromEuler(extraEuler);
        camera.quaternion.multiply(extraQuat);
      }
      camera.updateMatrixWorld();

      const wSafe = Math.max(1, width);
      const hSafe = Math.max(1, height);
      m[0] = (2 * proj.focal / wSafe) * fs; m[1] = 0; m[2] = 0; m[3] = 0;
      m[4] = 0; m[5] = (2 * proj.focal / hSafe) * fs; m[6] = 0; m[7] = 0;
      m[8] = 1 - (2 * (proj.centerX - proj.uMid * proj.focal)) / wSafe;
      m[9] = (2 * (proj.centerY + proj.vMid * proj.focal)) / hSafe - 1;
      m[10] = -(far + near) / (far - near); m[11] = -1;
      m[12] = 0; m[13] = 0; m[14] = -(2 * far * near) / (far - near); m[15] = 0;
      // Keep Bono corner shades pinned to viewport bottom corners despite off-axis frustum.
      bonoShadesGroup.position.set(
        (m[8] / Math.max(1e-4, m[0])) * 2.2,
        (m[9] / Math.max(1e-4, m[5])) * 2.2,
        0
      );
    }
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  function resize() {
    if (disposed || resizing) return;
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
      webglRenderer.setPixelRatio(dpr);
      webglRenderer.setSize(width, height, false);
      if (composer) {
        composer.setPixelRatio(dpr);
        composer.setSize(width, height);
        bloomPass?.setSize(width, height);
      }
      if (lastRenderState) renderMatch(lastRenderState);
    } finally {
      resizing = false;
    }
  }

  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  resizeObserver?.observe(canvas);

  const onReducedMotionChange = (e) => {
    reducedMotionMedia = Boolean(e.matches);
    if (lastRenderState && !disposed) renderMatch(lastRenderState);
  };
  rmMedia?.addEventListener?.('change', onReducedMotionChange);

  let contextLost = false;
  const onContextLost = (e) => {
    e.preventDefault();
    contextLost = true;
    options.onContextLost?.();
  };
  const onContextRestored = () => {
    contextLost = false;
    if (lastRenderState && !disposed) renderMatch(lastRenderState);
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  resize();

  let activeWallTheme = '';
  const tmpColor = new THREE.Color();

  function renderMatch(state) {
    if (disposed || !state || contextLost) return;
    lastRenderState = state;
    renderCount += 1;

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

    const sx = shake.x || 0;
    const sy = shake.y || 0;
    const elapsed = state.elapsed || 0;
    const scorePoints = (state.score?.playerPoints || 0) + (state.score?.opponentPoints || 0);
    const accentHex = theme.accent || '#1c95da';

    const pose = cameraPose || CAMERA_PRESETS[activeCameraPreset] || CAMERA_PRESETS[DEFAULT_CAMERA];
    const proj = createCameraProjector(
      pose,
      { width, height, courtFrameFn: courtFrame, railLeft: railWidth, railRight: railWidth },
      ROOM
    );
    updateCameraProjection(proj, sx, sy);

    // Dynamic cutaway wall visibility (zero floating ribs/strips/wireframes)
    const visFloor = isSurfaceInwardVisible(pose, 'floor', ROOM);
    const visCeil = isSurfaceInwardVisible(pose, 'ceiling', ROOM);
    const visLeft = isSurfaceInwardVisible(pose, 'left', ROOM);
    const visRight = isSurfaceInwardVisible(pose, 'right', ROOM);
    for (let i = 0; i < floorOwned.length; i++) floorOwned[i].visible = visFloor;
    for (let i = 0; i < ceilOwned.length; i++) ceilOwned[i].visible = visCeil;
    for (let i = 0; i < leftWallOwned.length; i++) leftWallOwned[i].visible = visLeft;
    for (let i = 0; i < rightWallOwned.length; i++) rightWallOwned[i].visible = visRight;
    for (let i = 0; i < apronMeshes.length; i++) apronMeshes[i].visible = proj.isAxialDefault;

    // Skin strips visibility (gated by owning wall cutaway)
    for (let i = 0; i < leftStrips88.length; i++) leftStrips88[i].visible = !skinUpright && visLeft;
    for (let i = 0; i < rightStrips88.length; i++) rightStrips88[i].visible = !skinUpright && visRight;
    for (let i = 0; i < leftStrips97.length; i++) leftStrips97[i].visible = skinUpright && visLeft;
    for (let i = 0; i < rightStrips97.length; i++) rightStrips97[i].visible = skinUpright && visRight;

    // Room theme colors & Back Wall Act relief
    const wallTheme = oppDef?.id === 'lou_reed' ? 'lou' : `act${oppDef?.act || 1}`;
    if (wallTheme !== activeWallTheme) {
      activeWallTheme = wallTheme;
      const bTex = getBackWallTex(wallTheme);
      backWallMat.map = bTex;
      backWallMat.emissiveMap = bTex;
      backWallMat.needsUpdate = true;
      for (const [k, grp] of Object.entries(actReliefGroups)) {
        grp.visible = k === wallTheme;
      }
    }
    accentMat.color.set(accentHex);
    accentMat.emissive.set(accentHex);
    backStudioLight.color.set(isWarmPhase ? '#f7f7f7' : accentHex);
    floorMat.color.set(isWarmPhase ? '#495561' : '#3f4d5b');
    wallMat.color.set(isWarmPhase ? '#525f6c' : '#4a5766');
    ceilingMat.color.set(isWarmPhase ? '#3a4550' : '#333e49');
    apronMat.color.set(isWarmPhase ? '#2b343e' : '#252f39');

    const cf = cachedCourtFrame;
    const sxBall = proj.isAxialDefault ? (cf.scaleBall / cf.scaleX) : 1;
    const syBall = proj.isAxialDefault ? (cf.scaleBall / cf.scaleY) : 1;
    act1RingGroup.scale.set(sxBall, syBall, 1);
    if (louMoonMesh) louMoonMesh.scale.set(sxBall, syBall, 1);
    reapSpriteBundle.sprite.scale.set(1.18 * sxBall, 0.44 * syBall, 1);

    // Studio gravity wall chevrons (gold upward for inverted gravity, amber downward for heavy gravity)
    const gVal = state.gravityY == null ? ROOM.defaultGravityY : state.gravityY;
    const gravUp = gVal > 0;
    const gravHeavyDown = gVal <= -STRONG_GRAVITY_THRESHOLD;
    const showGravArrows = gravUp || gravHeavyDown;
    gravityGroup.visible = showGravArrows;
    if (showGravArrows) {
      gravityChevMat.color.set(gravUp ? '#ffd426' : '#ff6a1a');
      gravityChevMat.opacity = gravUp ? 0.9 : 0.85;
      for (let i = 0; i < leftGravity.length; i++) leftGravity[i].visible = visLeft;
      for (let i = 0; i < rightGravity.length; i++) rightGravity[i].visible = visRight;
      const animSpeed = 0.55 + Math.min(0.95, Math.abs(gVal) / 14);
      const tAnim = (reducedMotion || isReducedMotionNow()) ? 0 : (elapsed * animSpeed) % 1;
      for (let i = 0; i < gravityChevrons.length; i++) {
        const item = gravityChevrons[i];
        const f = (item.k + tAnim) / 3;
        item.group.rotation.x = gravUp ? 0 : Math.PI;
        item.group.position.y = gravUp ? (-1.5 + f * 3.0) : (1.5 - f * 3.0);
      }
    }

    // Arrival Flashes (3D impact rings — circular under portrait aspect via sxBall/syBall)
    for (let i = 0; i < MAX_FLASHES; i++) {
      const mesh = flashPool[i];
      if (i < flashes.length) {
        const f = flashes[i];
        mesh.visible = true;
        mesh.position.set(f.x, f.y, -f.z);
        const r = Math.max(0.1, f.radius);
        mesh.scale.set(r * sxBall, r * syBall, 1);
        mesh.material.color.set(f.color || accentHex);
        mesh.material.opacity = Math.max(0, Math.min(1, f.alpha));
      } else {
        mesh.visible = false;
      }
    }

    // Opponent Bats
    const boxes = opponentBoxes && opponentBoxes.length > 0
      ? opponentBoxes
      : opponentPaddle
        ? [{ x: opponentPaddle.x, y: opponentPaddle.y, width: opponentPaddle.width, height: opponentPaddle.height }]
        : [];
    const oppStyle = state.opponentStyle || 'default';
    const bowieColors = ['#1c95da', '#ffffff', '#e22319', '#f7f7f7'];
    const strokeCol = oppStyle === 'lou'
      ? '#f7f7f7'
      : oppStyle === 'bowie'
        ? bowieColors[Math.floor(scorePoints / 2) % bowieColors.length]
        : (theme.opponentColor || accentHex);

    for (let i = 0; i < MAX_OPP_SEGS; i++) {
      const seg = oppSegs[i];
      if (i < boxes.length) {
        const box = boxes[i];
        const solidBase = (oppStyle === 'lou' || oppStyle === 'piano')
          ? (i % 2 === 0 ? '#e8edf7' : '#171d2e')
          : oppStyle === 'horn'
            ? '#d9a521'
            : (strokeCol || '#1c95da');
        const key = `${oppStyle}:${solidBase}`;
        if (seg.curKey !== key) {
          seg.curKey = key;
          const tex = getOppFaceTex(oppStyle, solidBase);
          seg.faceMat.map = tex;
          seg.faceMat.emissiveMap = tex;
          seg.faceMat.needsUpdate = true;
          seg.bodyMat.color.set(solidBase);
        }
        seg.mesh.scale.set(box.width, box.height, 0.22);
        seg.mesh.position.set(box.x, box.y, -ROOM.opponentZ);
        seg.mesh.visible = true;
      } else {
        seg.mesh.visible = false;
      }
    }

    // Bono Decoy Shadow
    if (bonoDecoy) {
      decoyShadow.visible = true;
      decoyShadow.position.set(bonoDecoy.x, -hh + 0.015, -bonoDecoy.z);
    } else {
      decoyShadow.visible = false;
    }

    // Ball, Depth Ring, Spin, Floor Shadow, Trail & Reticles
    const ttc = (ball && phase === 'rally' && ball.vz < -1e-6 && ball.z > ROOM.playerZ)
      ? (ball.z - ROOM.playerZ) / -ball.vz
      : Infinity;
    const activeReapCue = Boolean(ball && phase === 'rally' && ttc <= reapWindow);

    if (ball) {
      const bz = Math.max(0, Math.min(d, ball.z));
      const nearness = 1 - bz / d;
      depthFrameGroup.visible = true;
      depthFrameGroup.position.z = -bz;
      depthFrameMat.color.set(accentHex);
      depthFrameMat.opacity = Math.min(0.95, (0.35 + nearness * 0.55) * Math.min(1.3, shadowBoost));
      tickX.position.x = ball.x;
      tickY.position.y = ball.y;

      // Circular screen silhouette counter-scale for portrait viewports (courtFrame scaleY > scaleX)
      ballScaleGroup.scale.set(sxBall, syBall, sxBall);
      ballScaleGroup.position.set(ball.x, ball.y, -ball.z);
      ballScaleGroup.visible = true;

      if (ballQuat) {
        ballMesh.quaternion.set(ballQuat[1], ballQuat[2], ballQuat[3], ballQuat[0]);
      }
      const nextBallTex = getBallTex(ballPattern || DEFAULT_BALL_PATTERN, onFire);
      if (ballMat.map !== nextBallTex) {
        ballMat.map = nextBallTex;
        ballMat.needsUpdate = true;
      }
      if (onFire) {
        ballMat.emissive.set('#ff6a00');
        ballMat.emissiveIntensity = 0.72;
        fireCoronaMesh.visible = true;
        const flicker = (reducedMotion || isReducedMotionNow()) ? 1 : 0.94 + Math.sin(elapsed * 22) * 0.08;
        fireCoronaMesh.scale.setScalar(flicker);
        ballLight.color.set('#ff801a');
        ballLight.intensity = 6.2;
        ballLight.distance = 13.5;
      } else {
        ballMat.emissive.set('#000000');
        ballMat.emissiveIntensity = 0;
        fireCoronaMesh.visible = false;
        ballLight.color.set(accentHex);
        ballLight.intensity = 2.0;
        ballLight.distance = 9.5;
      }
      ballLight.position.set(ball.x, ball.y, -ball.z);

      // Floor or ceiling contact shadow & ring (tracks pull surface under upward gravity)
      const heightAboveSurface = gravUp ? Math.max(0, hh - ball.y) : Math.max(0, ball.y - (-hh));
      const shadowScale = Math.max(0.38, 1 - heightAboveSurface / (ROOM.height * 1.4));
      floorShadowGroup.visible = gravUp ? visCeil : visFloor;
      floorShadowGroup.rotation.x = gravUp ? Math.PI : 0;
      floorShadowGroup.position.set(ball.x, gravUp ? (hh - 0.012) : (-hh + 0.012), -ball.z);
      floorShadowGroup.scale.set(shadowScale, 1, shadowScale * 0.65);
      shadowRingMat.color.set(onFire ? '#ff9200' : gravUp ? '#ffd426' : gravHeavyDown ? '#ff6a1a' : accentHex);

      // Serve / REAP reticle rings & sprite
      if (phase === 'awaiting_serve') {
        const pulse = (reducedMotion || isReducedMotionNow()) ? 0 : Math.sin(elapsed * 4.5);
        const rs = 1.15 + pulse * 0.08;
        reapRingMesh.visible = true;
        reapRingMesh.scale.setScalar(rs);
        reapRingMat.color.set(state.score?.server === 'player' ? '#ffffff' : accentHex);
        reapRingMat.opacity = 0.76;
        reapOuterGlow.visible = false;
        reapSpriteBundle.sprite.visible = false;
      } else if (phase === 'rally' && ttc < reapWindow + 0.3) {
        const k = Math.max(0, Math.min(1, (ttc - reapWindow) / 0.3));
        const rs = 1.0 + k * 1.65;
        reapRingMesh.visible = true;
        reapRingMesh.scale.setScalar(rs);
        if (activeReapCue) {
          reapRingMat.color.set('#ffd426');
          reapRingMat.opacity = 1.0;
          reapOuterGlow.visible = true;
          reapOuterGlow.scale.setScalar(rs);
          reapSpriteBundle.sprite.visible = true;
          reapSpriteBundle.sprite.position.set(ball.x, ball.y + ROOM.ballRadius * 2.25 * syBall, -ball.z + 0.05);
        } else {
          reapRingMat.color.set('#bde8ff');
          reapRingMat.opacity = 0.4 + (1 - k) * 0.42;
          reapOuterGlow.visible = false;
          reapSpriteBundle.sprite.visible = false;
        }
      } else {
        reapRingMesh.visible = false;
        reapOuterGlow.visible = false;
        reapSpriteBundle.sprite.visible = false;
      }

      // 3D Tapered Motion Ribbon Trail
      if (ballTrail.length > 0) {
        const n = Math.min(MAX_TRAIL, ballTrail.length + 1);
        const omegaMag = Math.hypot(ball.omegaX || 0, ball.omegaY || 0, ball.omegaZ || 0);
        const baseColor = onFire ? '#ff5500' : (omegaMag > 8.5 ? '#2ce0ff' : '#7ac8f8');
        const tipColor = onFire ? '#fff3a8' : '#e8f7ff';
        const cBase = new THREE.Color(baseColor);
        const cTip = new THREE.Color(tipColor);

        for (let i = 0; i < n; i++) {
          const pt = i < n - 1 ? ballTrail[Math.max(0, ballTrail.length - (n - 1) + i)] : ball;
          const frac = i / Math.max(1, n - 1);
          const halfRibbon = ROOM.ballRadius * (onFire ? 1.12 : 0.56) * (0.14 + frac * 0.86);
          const vi = i * 6;
          // Camera-facing horizontal/diagonal ribbon thickness
          trailPos[vi + 0] = pt.x - halfRibbon;
          trailPos[vi + 1] = pt.y + halfRibbon * 0.42;
          trailPos[vi + 2] = -pt.z;
          trailPos[vi + 3] = pt.x + halfRibbon;
          trailPos[vi + 4] = pt.y - halfRibbon * 0.42;
          trailPos[vi + 5] = -pt.z;

          tmpColor.copy(cBase).lerp(cTip, frac).multiplyScalar(0.28 + frac * (onFire ? 1.65 : 0.95));
          trailCol[vi + 0] = tmpColor.r; trailCol[vi + 1] = tmpColor.g; trailCol[vi + 2] = tmpColor.b;
          trailCol[vi + 3] = tmpColor.r; trailCol[vi + 4] = tmpColor.g; trailCol[vi + 5] = tmpColor.b;
        }
        trailGeo.setDrawRange(0, (n - 1) * 6);
        trailGeo.attributes.position.needsUpdate = true;
        trailGeo.attributes.color.needsUpdate = true;
        trailMesh.visible = n >= 2;
      } else {
        trailMesh.visible = false;
      }
    } else {
      depthFrameGroup.visible = false;
      ballScaleGroup.visible = false;
      floorShadowGroup.visible = false;
      reapSpriteBundle.sprite.visible = false;
      trailMesh.visible = false;
    }

    // Particles (diamond embers / impact shards)
    for (let i = 0; i < MAX_PARTS; i++) {
      const pm = particlePool[i];
      if (i < particles.length) {
        const pt = particles[i];
        pm.visible = true;
        pm.position.set(pt.x, pt.y, -pt.z);
        const s = Math.max(0.03, (pt.size || 0.08) * 1.15);
        pm.scale.set(s, s * 1.3, s);
        pm.material.color.set(pt.kind === 'ember' ? (pt.color || '#ff7b00') : (pt.color || accentHex));
        pm.material.opacity = Math.max(0, Math.min(1, pt.life));
      } else {
        pm.visible = false;
      }
    }

    // Peripheral Court-Rim Feedback
    if (pointFlashTimer > 0) {
      const frac = Math.min(1, pointFlashTimer / 0.42);
      rimFrameGroup.visible = true;
      rimFrameMat.color.set(pointFlashKind === 'win' ? '#01ae42' : '#e22319');
      rimFrameMat.opacity = frac * 0.9;
    } else if (reapFlashTimer > 0) {
      const frac = Math.min(1, reapFlashTimer / 0.42);
      rimFrameGroup.visible = true;
      rimFrameMat.color.set(reapFlashLevel >= 3 ? '#ff8800' : '#ffd426');
      rimFrameMat.opacity = frac * 0.95;
    } else if (onFire) {
      const pulse = (reducedMotion || isReducedMotionNow()) ? 0.72 : 0.6 + Math.sin(elapsed * 11) * 0.2;
      rimFrameGroup.visible = true;
      rimFrameMat.color.set('#ffd426');
      rimFrameMat.opacity = pulse;
    } else if (activeReapCue) {
      rimFrameGroup.visible = true;
      rimFrameMat.color.set('#ffd426');
      rimFrameMat.opacity = 0.6;
    } else {
      rimFrameGroup.visible = false;
    }

    // Player Glass-and-Chrome Bat
    if (playerPaddle) {
      playerGroup.visible = true;
      playerGroup.position.set(playerPaddle.x, playerPaddle.y, 0);
      layoutPlayerPaddle(playerPaddle.width, playerPaddle.height);
      const batHot = activeReapCue || reapFlashTimer > 0;
      const batColor = batHot ? '#ffd426' : (onFire ? '#ff9500' : accentHex);
      glassMat.color.set(batColor);
      glassMat.opacity = batHot ? 0.22 : (onFire ? 0.18 : 0.14);
      railMat.color.set(batHot ? '#ffe473' : '#d6dde4');
      railMat.emissive.set(batHot ? '#ffaa00' : '#000000');
      railMat.emissiveIntensity = batHot ? 0.35 : 0;
      inlayMat.color.set(batColor);
      inlayMat.emissive.set(batColor);
      inlayMat.emissiveIntensity = batHot || onFire ? 1.25 : 0.65;
    } else {
      playerGroup.visible = false;
    }

    bonoShadesGroup.visible = Boolean(bonoShades);

    // Final WebGL Render (with bloom composer when enabled, else direct forward pass)
    if (effectiveBloomEnabled()) {
      ensureComposer();
      if (composer) {
        composer.render();
        return;
      }
    }
    webglRenderer.render(scene, camera);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    resizeObserver?.disconnect();
    rmMedia?.removeEventListener?.('change', onReducedMotionChange);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    try { composer?.dispose?.(); } catch {}
    for (const t of disposableTex) { try { t.dispose(); } catch {} }
    for (const m of disposableMat) { try { m.dispose(); } catch {} }
    for (const g of disposableGeo) { try { g.dispose(); } catch {} }
    try { webglRenderer.dispose(); } catch {}
  }

  function setBloomEnabled(enabled) {
    manualBloomEnabled = Boolean(enabled);
    if (lastRenderState && !disposed) renderMatch(lastRenderState);
  }

  function setCameraConfig(partial = {}) {
    if (!partial || typeof partial !== 'object') return getCameraConfig();
    for (const k of ['offsetX', 'offsetY', 'offsetZ', 'yaw', 'pitch', 'roll', 'fovScale']) {
      if (typeof partial[k] === 'number' && Number.isFinite(partial[k])) {
        cameraConfig[k] = partial[k];
      }
    }
    if (lastRenderState && !disposed) renderMatch(lastRenderState);
    return getCameraConfig();
  }

  function getCameraConfig() {
    return { ...cameraConfig };
  }

  function setCameraPreset(id) {
    activeCameraPreset = resolveCameraId(id);
    if (lastRenderState && !disposed) renderMatch(lastRenderState);
    return activeCameraPreset;
  }

  function getCameraPreset() {
    return activeCameraPreset;
  }

  function getStats() {
    let gpuRenderer = 'WebGL';
    try {
      const gl = webglRenderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      gpuRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch {}
    return {
      backend: 'three',
      bloomEnabled: effectiveBloomEnabled(),
      bloomRequested: manualBloomEnabled,
      reducedMotion: isReducedMotionNow(),
      cameraPreset: activeCameraPreset,
      dpr,
      backingWidth: lastScaledW,
      backingHeight: lastScaledH,
      renderCount,
      gpuRenderer: String(gpuRenderer || 'WebGL'),
      triangles: webglRenderer.info?.render?.triangles || 0,
    };
  }

  return {
    resize,
    renderMatch,
    getSize: () => ({ width, height }),
    dispose,
    getBackend: () => 'three',
    isBloomEnabled: effectiveBloomEnabled,
    setBloomEnabled,
    getCameraConfig,
    setCameraConfig,
    getCameraPreset,
    setCameraPreset,
    getStats,
  };
}
