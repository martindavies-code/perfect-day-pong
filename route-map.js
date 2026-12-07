/**
 * Pure data model + responsive inline SVG renderer for the 9-match roguelike route map.
 * Builds strictly on top of getRunRoute(run) without mutating run state or RNG.
 */
import { ACTS, OPPONENTS } from './logic.js';
import { getRunRoute } from './playtest.js';

const SHORT_NAMES = {
  sheona_white: 'Sheona W.',
  visual_ministry: 'Visual Min.',
  brodsky_quartet: 'Brodsky Q.',
  evan_dando: 'Evan Dando',
  courtney_pine: 'C. Pine',
  skye_edwards: 'Skye E.',
  lesley_garrett: 'L. Garrett',
  thomas_allen: 'T. Allen',
  robert_cray: 'R. Cray',
  ian_broudie: 'I. Broudie',
  bbc_symphony: 'BBC Symph.',
  heather_small: 'Heather S.',
  tom_jones: 'Tom Jones',
  gabrielle: 'Gabrielle',
  huey_morgan: 'Huey Morgan',
  suzanne_vega: 'S. Vega',
  boyzone: 'Boyzone',
  burning_spear: 'Burning Sp.',
  emmylou_harris: 'E. Harris',
  tammy_wynette: 'T. Wynette',
  shane_macgowan: 'MacGowan',
  dr_john: 'Dr. John',
  brett_anderson: 'B. Anderson',
  joan_armatrading: 'Armatrading',
  laurie_anderson: 'L. Anderson',
  bono: 'BONO',
  elton_john: 'ELTON JOHN',
  david_bowie: 'BOWIE',
  lou_reed: 'LOU REED',
};

const RM_DEFS = `<defs>
  <pattern id="rm-grid" width="16" height="16" patternUnits="userSpaceOnUse">
    <path d="M 16 0 L 0 0 0 16" fill="none" stroke="rgba(255,255,255,0.038)" stroke-width="0.75"/>
    <circle cx="0" cy="0" r="0.7" fill="rgba(255,255,255,0.07)"/>
  </pattern>
  <linearGradient id="rm-chamber-bg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#1b232c"/>
    <stop offset="100%" stop-color="#12171e"/>
  </linearGradient>
  <linearGradient id="rm-head-bg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#222c37"/>
    <stop offset="100%" stop-color="#151b22"/>
  </linearGradient>
  <linearGradient id="rm-act-wash-1" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#0081cc" stop-opacity="0.20"/>
    <stop offset="55%" stop-color="#0081cc" stop-opacity="0.03"/>
    <stop offset="100%" stop-color="#0081cc" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="rm-act-wash-2" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#01ae42" stop-opacity="0.20"/>
    <stop offset="55%" stop-color="#01ae42" stop-opacity="0.03"/>
    <stop offset="100%" stop-color="#01ae42" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="rm-act-wash-3" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#e22319" stop-opacity="0.20"/>
    <stop offset="55%" stop-color="#e22319" stop-opacity="0.03"/>
    <stop offset="100%" stop-color="#e22319" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="rm-g-node" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#313e4d"/>
    <stop offset="100%" stop-color="#171f28"/>
  </linearGradient>
  <linearGradient id="rm-g-past" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#ffffff"/>
    <stop offset="100%" stop-color="#d7e1eb"/>
  </linearGradient>
  <linearGradient id="rm-g-now" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#3e5e7c"/>
    <stop offset="100%" stop-color="#1b2b3b"/>
  </linearGradient>
  <linearGradient id="rm-g-miniboss" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#183f2c"/>
    <stop offset="100%" stop-color="#0d1e17"/>
  </linearGradient>
  <linearGradient id="rm-g-boss" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#741a15"/>
    <stop offset="100%" stop-color="#240908"/>
  </linearGradient>
  <linearGradient id="rm-g-gem-active" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#7ce0ff"/>
    <stop offset="100%" stop-color="#006bb3"/>
  </linearGradient>
  <linearGradient id="rm-g-gem-past" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#4ce888"/>
    <stop offset="100%" stop-color="#008f36"/>
  </linearGradient>
  <filter id="rm-glow" x="-40%" y="-40%" width="180%" height="180%">
    <feGaussianBlur stdDeviation="2.4" result="b"/>
    <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <filter id="rm-edge-glow" x="-25%" y="-25%" width="150%" height="150%">
    <feGaussianBlur stdDeviation="1.8" result="b"/>
    <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <filter id="rm-shadow" x="-30%" y="-30%" width="160%" height="175%">
    <feDropShadow dx="0" dy="2" stdDeviation="1.8" flood-color="#000000" flood-opacity="0.48"/>
  </filter>
</defs>`;


// Slanted block (17 degree parallelogram) used for every route node, in the style of the slanted block logo.
let upright = false;
export function setRouteSkin(skin) { upright = skin === 'bbc97'; }
const SLANT_88 = Math.tan((17 * Math.PI) / 180);
const slantNow = () => (upright ? 0 : SLANT_88);
function slantRectPts(x, y, w, h) {
  const s = h * slantNow();
  return [
    [x + s / 2, y], [x + w + s / 2, y],
    [x + w - s / 2, y + h], [x - s / 2, y + h],
  ].map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
}
function slantBandPts(x, y, w, yTop, yBot) {
  const slope = slantNow();
  const dxTop = (y - yTop) * slope;
  const dxBot = (y - yBot) * slope;
  return [
    [x - w / 2 + dxTop, yTop],
    [x + w / 2 + dxTop, yTop],
    [x + w / 2 + dxBot, yBot],
    [x - w / 2 + dxBot, yBot],
  ].map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
}
function nodeGeom(x, y, r, kind) {
  const grow = kind === 'miniboss' ? 2 : 0;
  const effR = r + grow;
  const w = effR * 1.5;
  const halfH = effR * 0.81;
  const gap = 2.6;
  const barH = 3.6;
  const barTop = y + halfH + gap;
  const barBot = barTop + barH;
  return { effR, w, halfH, barTop, barBot };
}
function nodeShape(x, y, r, kind) {
  const { effR, w, halfH, barTop, barBot } = nodeGeom(x, y, r, kind);
  const bevelW = (effR - 2.1) * 1.5;
  const bevelH = (effR - 2.1) * 0.81;
  return `<polygon points="${slantBandPts(x, y, w, y - halfH, y + halfH)}" class="rm-shape" filter="url(#rm-shadow)"/>`
    + `<polygon points="${slantBandPts(x, y, bevelW, y - bevelH, y + bevelH)}" class="rm-bevel"/>`
    + `<polygon points="${slantBandPts(x, y, w, barTop, barBot)}" class="rm-bar"/>`;
}
function nodeRingPts(x, y, r, kind, padX = 7, padTop = 4, padBot = 3) {
  const { w, halfH, barBot } = nodeGeom(x, y, r, kind);
  return slantBandPts(x, y, w + padX, y - halfH - padTop, barBot + padBot);
}
function renderActPips(stages, act, xRight, yMid, col) {
  const actStages = stages.filter((s) => s.act === act);
  return actStages.map((s, idx) => {
    const px = xRight - (actStages.length - idx) * 10;
    const stateCls = s.past ? 'past' : s.current ? 'now' : 'todo';
    const fill = s.past ? col : s.current ? '#ffffff' : 'rgba(255,255,255,0.16)';
    return `<polygon points="${slantRectPts(px, yMid - 5.5, 6.5, 11)}" fill="${fill}" class="rm-act-pip ${stateCls}"/>`;
  }).join('');
}
function nameplateWidth(txt, fontPx) {
  const s = String(txt || '');
  let w = 0;
  for (const ch of s) {
    if (ch >= 'A' && ch <= 'Z') w += fontPx >= 14 ? 9.8 : 8.2;
    else if (ch === '.' || ch === ' ' || ch === 'i' || ch === 'l' || ch === 'I') w += fontPx >= 14 ? 5.2 : 4.4;
    else w += fontPx >= 14 ? 8.2 : 7.0;
  }
  return Math.max(fontPx >= 14 ? 56 : 46, Math.round(w + (fontPx >= 14 ? 18 : 14)));
}

function escAttr(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function shortLabel(oppId, fallback) {
  if (oppId && SHORT_NAMES[oppId]) return SHORT_NAMES[oppId];
  return fallback || '?';
}

export function buildRouteMapModel(run) {
  const route = getRunRoute(run);
  const status = run?.status || 'choose_opponent';

  const stages = route.map((node) => {
    const isBoss = node.index === 8;
    const isMiniBoss = node.index === 5;
    const isHeadliner = node.index === 6 || node.index === 7;
    const kind = isBoss ? 'boss' : isMiniBoss ? 'miniboss' : isHeadliner ? 'headliner' : 'branch';
    const justWonInPickup = status === 'choose_pickup' && node.index === run.matchIndex && Boolean(run.currentOpponentId);
    const past = node.past || justWonInPickup;
    const current = justWonInPickup ? false : node.current;

    let branches;
    if (justWonInPickup) {
      const oppId = run.currentOpponentId;
      const fullName = OPPONENTS[oppId]?.name || shortLabel(oppId, '?');
      branches = [
        {
          lane: 'mid',
          oppId,
          name: fullName,
          short: shortLabel(oppId, fullName),
          offered: false,
          past: true,
          mystery: false,
        },
      ];
    } else if (node.type === 'offered') {
      branches = node.ids.map((id, bi) => ({
        lane: node.ids.length > 1 ? (bi === 0 ? 'top' : 'bot') : 'mid',
        oppId: id,
        name: node.names[bi] || id,
        short: shortLabel(id, node.names[bi]),
        offered: true,
        past: false,
        mystery: false,
      }));
    } else if (node.type === 'pool') {
      const possibleText = `Possible (${node.names.length}): ${node.names.join(', ')}`;
      branches = [
        { lane: 'top', oppId: null, name: '?', short: '?', offered: false, past: false, mystery: true, tooltip: possibleText },
        { lane: 'bot', oppId: null, name: '?', short: '?', offered: false, past: false, mystery: true, tooltip: possibleText },
      ];
    } else {
      const oppId = node.ids[0] || null;
      const fullName = node.names[0] || shortLabel(oppId, '?');
      branches = [
        {
          lane: 'mid',
          oppId,
          name: fullName,
          short: shortLabel(oppId, fullName),
          offered: false,
          past: node.past,
          mystery: false,
        },
      ];
    }

    return {
      index: node.index,
      matchNum: node.index + 1,
      act: node.act,
      past,
      current,
      type: justWonInPickup ? 'played' : node.type,
      ids: node.ids,
      names: node.names,
      kind,
      branches,
    };
  });

  const edges = [];
  const checkpoints = [];

  for (let i = 0; i < 8; i++) {
    const a = stages[i];
    const b = stages[i + 1];
    const completedEdge = a.past && (b.past || b.current);
    const activeFanOut = a.past && b.current && status === 'choose_opponent';
    const pickupHighlight = status === 'choose_pickup' && i === run.matchIndex;

    for (let ai = 0; ai < a.branches.length; ai++) {
      for (let bi = 0; bi < b.branches.length; bi++) {
        const ba = a.branches[ai];
        const bb = b.branches[bi];
        const isParallelOrSpine =
          a.branches.length === 1 || b.branches.length === 1 || ba.lane === bb.lane;
        edges.push({
          fromStage: i,
          toStage: i + 1,
          fromLane: ba.lane,
          toLane: bb.lane,
          targetOppId: bb.offered ? bb.oppId : null,
          lit: completedEdge || pickupHighlight,
          active: activeFanOut && bb.offered,
          crossLink: !isParallelOrSpine,
        });
      }
    }

    checkpoints.push({
      afterStage: i,
      past: i < (run.matchIndex || 0),
      active: pickupHighlight,
    });
  }

  return {
    seed: run.seed,
    matchIndex: run.matchIndex || 0,
    status,
    stages,
    edges,
    checkpoints,
  };
}

function laneCoordH(lane) {
  if (lane === 'top') return 82;
  if (lane === 'bot') return 172;
  return 130;
}

function laneCoordV(lane) {
  if (lane === 'top') return 140;
  if (lane === 'bot') return 260;
  return 200;
}

function renderCheckGlyph(x, y, color = '#ffffff') {
  return `<path d="M ${x - 4.5} ${y + 0.4} L ${x - 1.2} ${y + 3.8} L ${x + 4.8} ${y - 3.6}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" class="rm-glyph"/>`;
}

function renderMysteryGlyph(x, y) {
  return `<g class="rm-glyph"><path d="M ${x - 2.6} ${y - 2.4} C ${x - 2.6} ${y - 5.2}, ${x + 2.8} ${y - 5.2}, ${x + 2.8} ${y - 2.1} C ${x + 2.8} ${y - 0.4}, ${x} ${y + 0.3}, ${x} ${y + 2}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"/><rect x="${x - 1}" y="${y + 3.8}" width="2" height="2" fill="currentColor" stroke="none"/></g>`;
}

function renderNodeIconSvg(kind, oppId, x, y, r, color) {
  if (oppId === 'bono' || kind === 'miniboss') {
    const lr = r * 0.28;
    const dx = r * 0.34;
    return `
      <circle cx="${x - dx}" cy="${y}" r="${lr}" fill="none" stroke="${color}" stroke-width="2"/>
      <circle cx="${x + dx}" cy="${y}" r="${lr}" fill="none" stroke="${color}" stroke-width="2"/>
      <line x1="${x - dx + lr}" y1="${y}" x2="${x + dx - lr}" y2="${y}" stroke="${color}" stroke-width="2"/>
    `;
  }
  if (oppId === 'elton_john') {
    const w = r * 0.24;
    const h = r * 0.72;
    return `
      <rect x="${x - w * 2.1}" y="${y - h * 0.5}" width="${w}" height="${h}" fill="${color}"/>
      <rect x="${x - w * 0.5}" y="${y - h * 0.5}" width="${w}" height="${h}" fill="${color}"/>
      <rect x="${x + w * 1.1}" y="${y - h * 0.5}" width="${w}" height="${h}" fill="${color}"/>
    `;
  }
  if (oppId === 'david_bowie') {
    const s = r * 0.52;
    return `<path d="M ${x + s * 0.25} ${y - s} L ${x - s * 0.45} ${y + s * 0.05} L ${x + s * 0.15} ${y + s * 0.05} L ${x - s * 0.3} ${y + s}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/>`;
  }
  if (oppId === 'lou_reed' || kind === 'boss') {
    const w = r * 0.52;
    const h = r * 0.44;
    return `<path d="M ${x - w} ${y + h * 0.65} L ${x - w} ${y - h * 0.35} L ${x - w * 0.4} ${y + h * 0.1} L ${x} ${y - h * 0.75} L ${x + w * 0.4} ${y + h * 0.1} L ${x + w} ${y - h * 0.35} L ${x + w} ${y + h * 0.65} Z" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/>`;
  }
  return '';
}

export function renderRouteMapSvg(run, { vertical = false, interactive = false } = {}) {
  const model = buildRouteMapModel(run);
  const actAccents = [ACTS[0].accent, ACTS[1].accent, ACTS[2].accent];
  const activeStage = model.stages.find((s) => s.current)
    || model.stages[Math.min(8, (model.matchIndex || 0) + (model.status === 'choose_pickup' ? 1 : 0))]
    || model.stages[0];
  const activeAct = activeStage?.act || 1;

  if (!vertical) {
    const vbW = 780;
    const vbH = 252;
    const stageX = [48, 133, 218, 306, 391, 476, 568, 648, 726];

    const actBands = [
      { act: 1, badge: 'ACT I', title: 'WARM-UP', x0: 8, x1: 258, col: actAccents[0], badgeFill: '#006bb3', badgeInk: '#ffffff' },
      { act: 2, badge: 'ACT II', title: 'RUNNING ORDER', x0: 266, x1: 516, col: actAccents[1], badgeFill: '#01ae42', badgeInk: '#0e151a' },
      { act: 3, badge: 'ACT III', title: 'FINALE', x0: 524, x1: 772, col: actAccents[2], badgeFill: '#c91f16', badgeInk: '#ffffff' },
    ].map((b) => {
      const isNow = b.act === activeAct;
      const w = b.x1 - b.x0;
      const headerCls = `rm-act-chamber${isNow ? ' is-active' : ''}`;
      return `
        <g class="${headerCls}" data-act="${b.act}">
          <rect x="${b.x0}" y="8" width="${w}" height="206" rx="2" fill="url(#rm-chamber-bg)" stroke="${b.col}" stroke-opacity="${isNow ? '0.68' : '0.30'}" stroke-width="${isNow ? '1.3' : '1'}"/>
          <rect x="${b.x0}" y="8" width="${w}" height="206" rx="2" fill="url(#rm-grid)"/>
          <rect x="${b.x0}" y="8" width="${w}" height="206" rx="2" fill="url(#rm-act-wash-${b.act})" fill-opacity="${isNow ? '1' : '0.45'}"/>
          <rect x="${b.x0}" y="8" width="${w}" height="26" fill="url(#rm-head-bg)"/>
          <rect x="${b.x0}" y="8" width="${w}" height="3" fill="${b.col}"/>
          <line x1="${b.x0}" y1="34" x2="${b.x1}" y2="34" stroke="${b.col}" stroke-opacity="0.32" stroke-width="1"/>
          <path d="M ${b.x0} 204 L ${b.x0} 214 L ${b.x0 + 10} 214 M ${b.x1 - 10} 214 L ${b.x1} 214 L ${b.x1} 204" fill="none" stroke="${b.col}" stroke-opacity="0.55" stroke-width="1.2"/>
          <polygon points="${slantRectPts(b.x0 + 8, 13, 60, 18)}" fill="${b.badgeFill}" class="rm-act-badge"/>
          <text x="${b.x0 + 38}" y="26" text-anchor="middle" class="rm-act-badge-txt" fill="${b.badgeInk}">${b.badge}</text>
          <text x="${b.x0 + 75}" y="26" class="rm-act-label" fill="#f0f5fa">${b.title}</text>
          ${renderActPips(model.stages, b.act, b.x1 - 6, 22, b.col)}
        </g>
      `;
    }).join('');

    const edgesSvg = model.edges.map((e) => {
      const x1 = stageX[e.fromStage];
      const y1 = laneCoordH(e.fromLane);
      const x2 = stageX[e.toStage];
      const y2 = laneCoordH(e.toLane);
      const cx1 = x1 + (x2 - x1) * 0.48;
      const cx2 = x2 - (x2 - x1) * 0.48;
      const d = Math.abs(y1 - y2) < 1
        ? `M ${x1} ${y1} L ${x2} ${y2}`
        : `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;
      const cls = [
        'rm-edge',
        e.lit ? 'lit' : '',
        e.active ? 'active' : '',
        e.crossLink ? 'cross' : '',
      ].filter(Boolean).join(' ');
      const oppAttr = e.targetOppId ? ` data-route-edge-opp="${escAttr(e.targetOppId)}"` : '';
      return `<path d="${d}" class="rm-edge-track"/><path d="${d}" class="${cls}"${oppAttr}/>`;
    }).join('');

    const checkpointsSvg = model.checkpoints.map((cp) => {
      const mx = (stageX[cp.afterStage] + stageX[cp.afterStage + 1]) * 0.5;
      const my = 130;
      const cls = ['rm-pickup', cp.past ? 'past' : '', cp.active ? 'active' : ''].filter(Boolean).join(' ');
      const pillX = Math.max(44, Math.min(736, mx));
      const dx = pillX - mx;
      return `
        <g class="${cls}" transform="translate(${mx},${my})">
          ${cp.active ? `
            <line x1="0" y1="11" x2="${dx.toFixed(1)}" y2="92" class="rm-pickup-stem"/>
            <circle cx="${dx.toFixed(1)}" cy="92" r="2.2" fill="#7fd0ff"/>
            <circle r="15" class="rm-pickup-halo rm-pickup-halo-outer"/>
            <circle r="10.5" class="rm-pickup-halo"/>
          ` : ''}
          <polygon points="0,-7.5 7.5,0 0,7.5 -7.5,0" class="rm-pickup-gem"/>
          <polygon points="0,-3.5 3.5,0 0,3.5 -3.5,0" class="rm-pickup-core"/>
          ${cp.active ? `<rect x="${(dx - 38).toFixed(1)}" y="91" width="76" height="24" rx="3" class="rm-pickup-pill"/><text x="${dx.toFixed(1)}" y="107.5" text-anchor="middle" class="rm-pickup-lbl">PICKUP</text>` : ''}
        </g>
      `;
    }).join('');

    const nodesSvg = model.stages.map((st) => {
      const x = stageX[st.index];
      const actCol = actAccents[st.act - 1];
      const stageCls = [
        'route-node',
        st.past ? 'past' : '',
        st.current ? 'current' : '',
        st.kind === 'boss' ? 'boss' : '',
        st.kind === 'miniboss' ? 'miniboss' : '',
      ].filter(Boolean).join(' ');

      const branchesSvg = st.branches.map((br) => {
        const y = laneCoordH(br.lane);
        const r = st.kind === 'boss' ? 20 : st.kind === 'miniboss' ? 16 : st.kind === 'headliner' ? 14 : 13;
        const canPick = interactive && br.offered && br.oppId;
        const labelY = br.lane === 'top' ? 56 : br.lane === 'mid' ? 171.5 : 207;
        const pw = nameplateWidth(br.short, 12);
        const hitCls = [
          'rm-node-item',
          br.past ? 'past' : '',
          br.offered ? 'offered' : '',
          br.mystery ? 'mystery' : '',
          st.kind === 'boss' ? 'boss finale' : '',
          st.kind === 'miniboss' ? 'miniboss' : '',
          st.kind === 'headliner' ? 'headliner' : '',
          canPick ? 'clickable' : '',
        ].filter(Boolean).join(' ');
        const oppAttr = br.oppId ? ` data-route-opp="${escAttr(br.oppId)}"` : '';
        const roleAttrs = canPick
          ? ` role="button" tabindex="0" aria-label="Select ${escAttr(br.name)}"`
          : '';
        const titleEl = br.tooltip ? `<title>${escAttr(br.tooltip)}</title>` : `<title>${escAttr(br.name)}</title>`;
        const iconMarkup = renderNodeIconSvg(
          st.kind,
          br.oppId,
          x,
          y,
          r,
          br.past ? '#1c232b' : st.current ? '#ffffff' : actCol
        );

        const shape = nodeShape(x, y, r, st.kind);

        const innerTxt = br.past
          ? renderCheckGlyph(x, y, '#1c232b')
          : iconMarkup
            ? iconMarkup
            : br.mystery
              ? renderMysteryGlyph(x, y)
              : `<text x="${x}" y="${y + 4}" text-anchor="middle" class="rm-num">${st.matchNum}</text>`;

        return `
          <g class="${hitCls}"${oppAttr}${roleAttrs}>
            ${titleEl}
            ${(st.kind === 'boss' || st.kind === 'miniboss') ? `<polygon points="${nodeRingPts(x, y, r, st.kind, 8, 4.5, 3.5)}" class="rm-boss-aura ${st.kind}"/>` : ''}
            ${br.offered || (st.current && !br.mystery) ? `<polygon points="${nodeRingPts(x, y, r, st.kind, 7, 4, 3)}" class="rm-ring"/>` : ''}
            ${shape}
            ${innerTxt}
            ${br.mystery ? '' : `<rect x="${(x - pw / 2).toFixed(1)}" y="${(labelY - 12).toFixed(1)}" width="${pw}" height="16" rx="2.5" class="rm-name-bg"/><text x="${x}" y="${labelY}" text-anchor="middle" class="rm-name">${escAttr(br.short)}</text>`}
          </g>
        `;
      }).join('');

      return `<g class="${stageCls}" data-stage="${st.index}">${branchesSvg}</g>`;
    }).join('');

    return `
      <svg class="route-svg route-svg-h" viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Nine-match roguelike route map">
        ${RM_DEFS}
        ${actBands}
        <g class="rm-edges">${edgesSvg}</g>
        <g class="rm-pickups">${checkpointsSvg}</g>
        <g class="rm-nodes">${nodesSvg}</g>
      </svg>
    `;
  }

  // Vertical layout (<= 600px screens)
  const vbW = 320;
  const vbH = 724;
  const stageY = [58, 122, 186, 302, 366, 430, 546, 610, 672];

  const actSpecs = [
    { act: 1, badge: 'ACT I', title: 'WARM-UP', y0: 8, y1: 228, col: actAccents[0], badgeFill: '#006bb3', badgeInk: '#ffffff' },
    { act: 2, badge: 'ACT II', title: 'RUNNING ORDER', y0: 252, y1: 472, col: actAccents[1], badgeFill: '#01ae42', badgeInk: '#0e151a' },
    { act: 3, badge: 'ACT III', title: 'FINALE', y0: 496, y1: 716, col: actAccents[2], badgeFill: '#c91f16', badgeInk: '#ffffff' },
  ];
  const actFrames = actSpecs.map((b) => {
    const isNow = b.act === activeAct;
    const h = b.y1 - b.y0;
    return `
      <g class="rm-act-chamber${isNow ? ' is-active' : ''}" data-act="${b.act}">
        <rect x="8" y="${b.y0}" width="304" height="${h}" rx="2" fill="url(#rm-chamber-bg)" stroke="${b.col}" stroke-opacity="${isNow ? '0.68' : '0.30'}" stroke-width="${isNow ? '1.3' : '1'}"/>
        <rect x="8" y="${b.y0}" width="304" height="${h}" rx="2" fill="url(#rm-grid)"/>
        <rect x="8" y="${b.y0}" width="304" height="${h}" rx="2" fill="url(#rm-act-wash-${b.act})" fill-opacity="${isNow ? '1' : '0.45'}"/>
      </g>
    `;
  }).join('');
  const actHeaders = actSpecs.map((b) => `
    <g class="rm-act-head-group" data-act="${b.act}">
      <rect x="8" y="${b.y0}" width="304" height="26" fill="url(#rm-head-bg)"/>
      <rect x="8" y="${b.y0}" width="304" height="3" fill="${b.col}"/>
      <line x1="8" y1="${b.y0 + 26}" x2="312" y2="${b.y0 + 26}" stroke="${b.col}" stroke-opacity="0.32" stroke-width="1"/>
      <polygon points="${slantRectPts(16, b.y0 + 5, 68, 18)}" fill="${b.badgeFill}" class="rm-act-badge"/>
      <text x="50" y="${b.y0 + 19}" text-anchor="middle" class="rm-act-badge-txt" fill="${b.badgeInk}">${b.badge}</text>
      <text x="92" y="${b.y0 + 19}" class="rm-act-label" fill="#f0f5fa">${b.title}</text>
      ${renderActPips(model.stages, b.act, 306, b.y0 + 14, b.col)}
    </g>
  `).join('');

  const edgesSvg = model.edges.map((e) => {
    const x1 = laneCoordV(e.fromLane);
    const y1 = stageY[e.fromStage];
    const x2 = laneCoordV(e.toLane);
    const y2 = stageY[e.toStage];
    const cy1 = y1 + (y2 - y1) * 0.48;
    const cy2 = y2 - (y2 - y1) * 0.48;
    const d = Math.abs(x1 - x2) < 1
      ? `M ${x1} ${y1} L ${x2} ${y2}`
      : `M ${x1} ${y1} C ${x1} ${cy1}, ${x2} ${cy2}, ${x2} ${y2}`;
    const cls = [
      'rm-edge',
      e.lit ? 'lit' : '',
      e.active ? 'active' : '',
      e.crossLink ? 'cross' : '',
    ].filter(Boolean).join(' ');
    const oppAttr = e.targetOppId ? ` data-route-edge-opp="${escAttr(e.targetOppId)}"` : '';
    return `<path d="${d}" class="rm-edge-track"/><path d="${d}" class="${cls}"${oppAttr}/>`;
  }).join('');

  const checkpointsSvg = model.checkpoints.map((cp) => {
    const mx = 200;
    const my = (stageY[cp.afterStage] + stageY[cp.afterStage + 1]) * 0.5;
    const cls = ['rm-pickup', cp.past ? 'past' : '', cp.active ? 'active' : ''].filter(Boolean).join(' ');
    return `
      <g class="${cls}" transform="translate(${mx},${my})">
        ${cp.active ? `
          <line x1="-114" y1="0" x2="-11" y2="0" class="rm-pickup-stem"/>
          <circle cx="-114" cy="0" r="2.2" fill="#7fd0ff"/>
          <circle r="15" class="rm-pickup-halo rm-pickup-halo-outer"/>
          <circle r="10.5" class="rm-pickup-halo"/>
        ` : ''}
        <polygon points="0,-7.5 7.5,0 0,7.5 -7.5,0" class="rm-pickup-gem"/>
        <polygon points="0,-3.5 3.5,0 0,3.5 -3.5,0" class="rm-pickup-core"/>
        ${cp.active ? `<rect x="-187" y="-13" width="76" height="26" rx="3" class="rm-pickup-pill"/><text x="-149" y="5" text-anchor="middle" class="rm-pickup-lbl">PICKUP</text>` : ''}
      </g>
    `;
  }).join('');

  const nodesSvg = model.stages.map((st) => {
    const y = stageY[st.index];
    const actCol = actAccents[st.act - 1];
    const stageCls = [
      'route-node',
      st.past ? 'past' : '',
      st.current ? 'current' : '',
      st.kind === 'boss' ? 'boss' : '',
      st.kind === 'miniboss' ? 'miniboss' : '',
    ].filter(Boolean).join(' ');

    const branchesSvg = st.branches.map((br) => {
      const x = laneCoordV(br.lane);
      const r = st.kind === 'boss' ? 18 : st.kind === 'miniboss' ? 15 : st.kind === 'headliner' ? 14 : 13;
      const canPick = interactive && br.offered && br.oppId;
      const hitCls = [
        'rm-node-item',
        br.past ? 'past' : '',
        br.offered ? 'offered' : '',
        br.mystery ? 'mystery' : '',
        st.kind === 'boss' ? 'boss finale' : '',
        st.kind === 'miniboss' ? 'miniboss' : '',
        st.kind === 'headliner' ? 'headliner' : '',
        canPick ? 'clickable' : '',
      ].filter(Boolean).join(' ');
      const oppAttr = br.oppId ? ` data-route-opp="${escAttr(br.oppId)}"` : '';
      const roleAttrs = canPick
        ? ` role="button" tabindex="0" aria-label="Select ${escAttr(br.name)}"`
        : '';
      const titleEl = br.tooltip ? `<title>${escAttr(br.tooltip)}</title>` : `<title>${escAttr(br.name)}</title>`;
      const iconMarkup = renderNodeIconSvg(
        st.kind,
        br.oppId,
        x,
        y,
        r,
        br.past ? '#1c232b' : st.current ? '#ffffff' : actCol
      );

      const shape = nodeShape(x, y, r, st.kind);

      const innerTxt = br.past
        ? renderCheckGlyph(x, y, '#1c232b')
        : iconMarkup
          ? iconMarkup
          : br.mystery
            ? renderMysteryGlyph(x, y)
            : `<text x="${x}" y="${y + 4.5}" text-anchor="middle" class="rm-num">${st.matchNum}</text>`;

      let lblX = x;
      let lblY = y + 34;
      let anchor = 'middle';
      const pw = nameplateWidth(br.short, 14);
      let bgX = lblX - pw / 2;
      if (br.lane === 'mid') {
        // Anchor left of the spine where 150px+ of wide-open corridor space avoids right-edge clipping
        const g = nodeGeom(x, y, r, st.kind);
        lblX = x - g.effR - 14;
        lblY = y + 5;
        anchor = 'end';
        bgX = lblX - pw + 7;
      }

      return `
        <g class="${hitCls}"${oppAttr}${roleAttrs}>
          ${titleEl}
          ${(st.kind === 'boss' || st.kind === 'miniboss') ? `<polygon points="${nodeRingPts(x, y, r, st.kind, 8, 4.5, 3.5)}" class="rm-boss-aura ${st.kind}"/>` : ''}
          ${br.offered || (st.current && !br.mystery) ? `<polygon points="${nodeRingPts(x, y, r, st.kind, 7, 4, 3)}" class="rm-ring"/>` : ''}
          ${shape}
          ${innerTxt}
          ${br.mystery ? '' : `<rect x="${bgX.toFixed(1)}" y="${(lblY - 13.5).toFixed(1)}" width="${pw}" height="18" rx="2.5" class="rm-name-bg"/><text x="${lblX}" y="${lblY}" text-anchor="${anchor}" class="rm-name">${escAttr(br.short)}</text>`}
        </g>
      `;
    }).join('');

    return `<g class="${stageCls}" data-stage="${st.index}">${branchesSvg}</g>`;
  }).join('');

  return `
    <svg class="route-svg route-svg-v" viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Nine-match roguelike route map">
      ${RM_DEFS}
      ${actFrames}
      <g class="rm-edges">${edgesSvg}</g>
      ${actHeaders}
      <g class="rm-pickups">${checkpointsSvg}</g>
      <g class="rm-nodes">${nodesSvg}</g>
    </svg>
  `;
}
