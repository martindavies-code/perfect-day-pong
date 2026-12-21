/**
 * Pure data model + responsive inline SVG renderer for the 9-match BBC Studio Monitor Wall.
 * Builds strictly on top of getRunRoute(run) without mutating run state or RNG.
 */
import { ACTS, OPPONENTS } from './logic.js';
import { getRunRoute } from './playtest.js';
import { OPPONENT_PORTRAITS } from './portraits.js';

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
  <linearGradient id="rm-g-node" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#1e2d44"/><stop offset="1" stop-color="#0d1522"/>
  </linearGradient>
  <linearGradient id="rm-g-past" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#283d58"/><stop offset="1" stop-color="#142235"/>
  </linearGradient>
  <linearGradient id="rm-g-now" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#3a2b14"/><stop offset="1" stop-color="#1c1509"/>
  </linearGradient>
  <linearGradient id="rm-g-boss" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#6b161b"/><stop offset="1" stop-color="#2b090d"/>
  </linearGradient>
  <pattern id="rm-standby-bars" width="28" height="28" patternUnits="userSpaceOnUse">
    <rect x="0" y="0" width="28" height="28" fill="#0d1421"/>
    <rect x="0" y="0" width="4" height="28" fill="#64748b" fill-opacity="0.22"/>
    <rect x="4" y="0" width="4" height="28" fill="#fbbf24" fill-opacity="0.16"/>
    <rect x="8" y="0" width="4" height="28" fill="#38bdf8" fill-opacity="0.18"/>
    <rect x="12" y="0" width="4" height="28" fill="#22c55e" fill-opacity="0.16"/>
    <rect x="16" y="0" width="4" height="28" fill="#a855f7" fill-opacity="0.14"/>
    <rect x="20" y="0" width="4" height="28" fill="#ef4444" fill-opacity="0.16"/>
    <rect x="24" y="0" width="4" height="28" fill="#0f172a" fill-opacity="0.45"/>
    <line x1="0" y1="20" x2="28" y2="20" stroke="#ffffff" stroke-opacity="0.08" stroke-width="1"/>
  </pattern>
</defs>`;

// 1988 era: 17-degree sheared parallelogram monitor tiles + shear-aligned detached colour bar below.
// 1997 rebrand: crisp 1:1 upright architectural monitor squares, no bottom stripe.
let upright = false;
export function setRouteSkin(skin) { upright = skin === 'bbc97'; }
const SLANT_88 = Math.tan((17 * Math.PI) / 180);
const slantNow = () => (upright ? 0 : SLANT_88);
const headCut = () => (upright ? 0 : 8);

function blockDims(r, grow = 0) {
  const rr = r + grow;
  const h = rr * 1.76;
  const w = upright ? h : rr * 1.72;
  return { w, h };
}

function blockPts(x, y, r, grow = 0) {
  const { w, h } = blockDims(r, grow);
  const s = h * slantNow();
  return [
    [x - w / 2 + s / 2, y - h / 2],
    [x + w / 2 + s / 2, y - h / 2],
    [x + w / 2 - s / 2, y + h / 2],
    [x - w / 2 - s / 2, y + h / 2],
  ].map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
}

function barPts(x, y, r, grow = 0) {
  const { w, h } = blockDims(r, grow);
  const sl = slantNow();
  const gap = 2.4;
  const bh = 3.2;
  const topOffset = (h / 2 + gap) * sl;
  const botOffset = (h / 2 + gap + bh) * sl;
  const y0 = y + h / 2 + gap;
  const y1 = y0 + bh;
  return [
    [x - w / 2 - topOffset, y0],
    [x + w / 2 - topOffset, y0],
    [x + w / 2 - botOffset, y1],
    [x - w / 2 - botOffset, y1],
  ].map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
}

function nodeShape(x, y, r) {
  const main = `<polygon points="${blockPts(x, y, r)}" class="rm-shape"/>`;
  if (upright) return main;
  return main + `<polygon points="${barPts(x, y, r)}" class="rm-bar"/>`;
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

function stageRadius(kind) {
  return kind === 'boss' ? 19.5 : kind === 'miniboss' ? 17.5 : kind === 'headliner' ? 16.5 : 15;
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
  if (lane === 'top') return 98;
  if (lane === 'bot') return 194;
  return 146;
}

function laneCoordV(lane) {
  if (lane === 'top') return 72;
  if (lane === 'bot') return 248;
  return 92;
}

function renderMysteryGlyph(x, y) {
  return `<g class="rm-glyph"><path d="M ${x - 3} ${y - 2.6} C ${x - 3} ${y - 6}, ${x + 3.2} ${y - 6}, ${x + 3.2} ${y - 2.2} C ${x + 3.2} ${y - 0.3}, ${x} ${y + 0.5}, ${x} ${y + 2.4}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/><rect x="${x - 1.1}" y="${y + 4.4}" width="2.2" height="2.2" fill="currentColor" stroke="none"/></g>`;
}

function renderCornerClearedTab(x, y, r) {
  const { w, h } = blockDims(r);
  const s = h * slantNow();
  const tx = x + w / 2 + s * 0.44 - 6;
  const ty = y - h / 2 + 1;
  return `
    <g class="rm-cleared-tab" pointer-events="none">
      <rect x="${(tx - 4.5).toFixed(1)}" y="${(ty - 3.5).toFixed(1)}" width="11" height="11" rx="1" fill="#f8fafc" stroke="#0b121e" stroke-width="1"/>
      <path d="M ${(tx - 2.4).toFixed(1)} ${(ty + 2.1).toFixed(1)} L ${(tx - 0.2).toFixed(1)} ${(ty + 4.5).toFixed(1)} L ${(tx + 3.8).toFixed(1)} ${(ty - 0.6).toFixed(1)}" fill="none" stroke="#09111e" stroke-width="1.9" stroke-linecap="square" stroke-linejoin="miter"/>
    </g>
  `;
}

function renderTopEmblem(kind, x, y, r) {
  const { h } = blockDims(r);
  const s = h * slantNow();
  const ex = x + s * 0.5;
  const ey = y - h / 2 - 4;
  if (kind === 'boss') {
    return `<polygon points="${(ex - 7).toFixed(1)},${(ey + 3.5).toFixed(1)} ${(ex - 6).toFixed(1)},${(ey - 2.5).toFixed(1)} ${(ex - 2.5).toFixed(1)},${(ey + 0.5).toFixed(1)} ${ex.toFixed(1)},${(ey - 4.5).toFixed(1)} ${(ex + 2.5).toFixed(1)},${(ey + 0.5).toFixed(1)} ${(ex + 6).toFixed(1)},${(ey - 2.5).toFixed(1)} ${(ex + 7).toFixed(1)},${(ey + 3.5).toFixed(1)}" fill="#f59e0b" stroke="#fef3c7" stroke-width="0.9" stroke-linejoin="miter" pointer-events="none"/>`;
  }
  if (kind === 'miniboss') {
    return `<g pointer-events="none">
      <rect x="${(ex - 7.5).toFixed(1)}" y="${(ey - 2.5).toFixed(1)}" width="15" height="5.5" rx="1.6" fill="#0b1f38" stroke="#38bdf8" stroke-width="1.1"/>
      <rect x="${(ex - 5.8).toFixed(1)}" y="${(ey - 1.2).toFixed(1)}" width="4.4" height="3" rx="0.7" fill="#1d74b8"/>
      <rect x="${(ex + 1.4).toFixed(1)}" y="${(ey - 1.2).toFixed(1)}" width="4.4" height="3" rx="0.7" fill="#1d74b8"/>
    </g>`;
  }
  return '';
}

function renderDiamondPts(mx, my, d = 6) {
  return `${mx.toFixed(1)},${(my - d).toFixed(1)} ${(mx + d).toFixed(1)},${my.toFixed(1)} ${mx.toFixed(1)},${(my + d).toFixed(1)} ${(mx - d).toFixed(1)},${my.toFixed(1)}`;
}

function renderMonitorTile({ st, br, x, y, r, clipPrefix, interactive, labelX, labelY, anchor }) {
  const { w, h } = blockDims(r);
  const canPick = interactive && br.offered && br.oppId;
  const hitCls = [
    'rm-node-item',
    br.past ? 'past' : '',
    br.offered ? 'offered' : '',
    br.mystery ? 'mystery' : '',
    canPick ? 'clickable' : '',
  ].filter(Boolean).join(' ');
  const oppAttr = br.oppId ? ` data-route-opp="${escAttr(br.oppId)}"` : '';
  const roleAttrs = canPick
    ? ` role="button" tabindex="0" aria-label="Select ${escAttr(br.name)}"`
    : '';
  const titleEl = br.tooltip ? `<title>${escAttr(br.tooltip)}</title>` : `<title>${escAttr(br.name)}</title>`;
  const portraitSrc = !br.mystery && br.oppId ? OPPONENT_PORTRAITS[br.oppId] : null;
  const clipId = `rm-cp-${clipPrefix}-${st.index}-${br.lane}`;
  const innerPts = blockPts(x, y, r, -1.1);
  const shape = nodeShape(x, y, r);

  let screenContent = '';
  if (portraitSrc) {
    screenContent = `
      <clipPath id="${clipId}"><polygon points="${innerPts}"/></clipPath>
      <image href="${portraitSrc}" x="${(x - w * 0.64).toFixed(1)}" y="${(y - h * 0.54).toFixed(1)}" width="${(w * 1.28).toFixed(1)}" height="${(h * 1.08).toFixed(1)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})" class="rm-portrait"/>
      ${br.past ? `<polygon points="${innerPts}" fill="#09111e" fill-opacity="0.22" pointer-events="none"/>` : ''}
      <polygon points="${innerPts}" class="rm-bezel"/>
      ${br.past ? renderCornerClearedTab(x, y, r) : renderTopEmblem(st.kind, x, y, r)}
    `;
  } else if (br.mystery) {
    screenContent = `
      <clipPath id="${clipId}"><polygon points="${innerPts}"/></clipPath>
      <polygon points="${innerPts}" fill="url(#rm-standby-bars)" pointer-events="none"/>
      <polygon points="${innerPts}" class="rm-bezel"/>
      ${renderMysteryGlyph(x, y)}
    `;
  } else {
    screenContent = `<text x="${x.toFixed(1)}" y="${(y + 4.5).toFixed(1)}" text-anchor="middle" class="rm-num">${st.matchNum}</text>`;
  }

  return `
    <g class="${hitCls}"${oppAttr}${roleAttrs}>
      ${titleEl}
      ${br.offered || (st.current && !br.mystery) ? `<polygon points="${blockPts(x, y, r, 3.8)}" class="rm-ring"/>` : ''}
      ${shape}
      ${screenContent}
      ${br.mystery ? '' : `<text x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="${anchor}" class="rm-name">${escAttr(br.short)}</text>`}
    </g>
  `;
}

export function renderRouteMapSvg(run, { vertical = false, interactive = false } = {}) {
  const model = buildRouteMapModel(run);
  const actAccents = upright
    ? ['#6b7280', '#f6f4ef', '#cc1414']
    : [ACTS[0].accent, ACTS[1].accent, ACTS[2].accent];
  const actHeadInk = (i) => (upright && i === 1 ? '#090a0d' : '#ffffff');

  if (!vertical) {
    const vbW = 780;
    const vbH = 260;
    const stageX = [54, 138, 222, 314, 400, 488, 574, 650, 728];

    const bandDefsH = [
      { act: 1, title: 'ACT I · WARM-UP', x0: 14, x1: 266, col: actAccents[0], ink: actHeadInk(0) },
      { act: 2, title: 'ACT II · RUNNING ORDER', x0: 272, x1: 530, col: actAccents[1], ink: actHeadInk(1) },
      { act: 3, title: 'ACT III · FINALE', x0: 536, x1: 766, col: actAccents[2], ink: actHeadInk(2) },
    ];
    const actBacks = bandDefsH.map((b) => `
      <rect x="${b.x0}" y="8" width="${b.x1 - b.x0}" height="242" fill="${upright ? '#0d0f15' : '#0a101b'}" stroke="${b.col}" stroke-opacity="0.38" stroke-width="1"/>
      <line x1="${b.x0 + 4}" y1="98" x2="${b.x1 - 4}" y2="98" stroke="#ffffff" stroke-opacity="0.045" stroke-width="1"/>
      <line x1="${b.x0 + 4}" y1="146" x2="${b.x1 - 4}" y2="146" stroke="#ffffff" stroke-opacity="0.055" stroke-width="1"/>
      <line x1="${b.x0 + 4}" y1="194" x2="${b.x1 - 4}" y2="194" stroke="#ffffff" stroke-opacity="0.045" stroke-width="1"/>
    `).join('');
    const actHeaders = bandDefsH.map((b) => `
      <polygon points="${b.x0},8 ${b.x1},8 ${b.x1 - headCut()},29 ${b.x0},29" fill="${b.col}" fill-opacity="0.98" class="rm-act-head"/>
      ${upright ? '' : `<line x1="${b.x0}" y1="31.5" x2="${b.x1 - headCut()}" y2="31.5" stroke="${b.col}" stroke-opacity="0.55" stroke-width="1.5"/>`}
      <text x="${b.x0 + 10}" y="23" class="rm-act-label act-${b.act}" fill="${b.ink}">${b.title}</text>
    `).join('');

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
      return `<path d="${d}" class="rm-edge-casing"/><path d="${d}" class="${cls}"${oppAttr}/>`;
    }).join('');

    // Author checkpoints in root SVG coordinates (no translate) so getBBox overlap checks stay exact.
    const checkpointsSvg = model.checkpoints.map((cp) => {
      const mx = (stageX[cp.afterStage] + stageX[cp.afterStage + 1]) * 0.5;
      const my = 146;
      const cls = ['rm-pickup', cp.past ? 'past' : '', cp.active ? 'active' : ''].filter(Boolean).join(' ');
      return `
        <g class="${cls}">
          ${cp.active ? `<line x1="${mx.toFixed(1)}" y1="${(my - 10).toFixed(1)}" x2="${mx.toFixed(1)}" y2="50" class="rm-pickup-stem"/>` : ''}
          ${cp.active ? `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="10.5" class="rm-pickup-halo"/>` : ''}
          <polygon points="${renderDiamondPts(mx, my, 5.5)}" class="rm-pickup-gem"/>
          ${cp.active ? `<rect x="${(mx - 27).toFixed(1)}" y="34" width="54" height="16" rx="1" class="rm-pickup-pill"/><text x="${mx.toFixed(1)}" y="46" text-anchor="middle" class="rm-pickup-lbl">PICKUP</text>` : ''}
        </g>
      `;
    }).join('');

    const nodesSvg = model.stages.map((st) => {
      const x = stageX[st.index];
      const r = stageRadius(st.kind);
      const { h } = blockDims(r);
      const stageCls = [
        'route-node',
        `act-${st.act}`,
        st.past ? 'past' : '',
        st.current ? 'current' : '',
        st.kind === 'boss' ? 'boss' : '',
        st.kind === 'miniboss' ? 'miniboss' : '',
      ].filter(Boolean).join(' ');

      const branchesSvg = st.branches.map((br) => {
        const y = laneCoordH(br.lane);
        const labelY = br.lane === 'top'
          ? y - h / 2 - 9
          : y + h / 2 + (upright ? 16 : 21);
        return renderMonitorTile({
          st,
          br,
          x,
          y,
          r,
          clipPrefix: 'h',
          interactive,
          labelX: x,
          labelY,
          anchor: 'middle',
        });
      }).join('');

      return `<g class="${stageCls}" data-stage="${st.index}">${branchesSvg}</g>`;
    }).join('');

    return `
      <svg class="route-svg route-svg-h" viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Nine-match roguelike route map">
        ${RM_DEFS}
        ${actBacks}
        <g class="rm-edges">${edgesSvg}</g>
        ${actHeaders}
        <g class="rm-pickups">${checkpointsSvg}</g>
        <g class="rm-nodes">${nodesSvg}</g>
      </svg>
    `;
  }

  // Vertical layout (<= 600px screens): full single-line Act headers + clean inter-Act pickup bays.
  const vbW = 320;
  const vbH = 796;
  const stageY = [68, 140, 212, 338, 410, 482, 608, 678, 748];

  const bandDefsV = [
    { act: 1, title: 'ACT I · WARM-UP', y0: 8, y1: 252, col: actAccents[0], ink: actHeadInk(0) },
    { act: 2, title: 'ACT II · RUNNING ORDER', y0: 278, y1: 522, col: actAccents[1], ink: actHeadInk(1) },
    { act: 3, title: 'ACT III · FINALE', y0: 548, y1: 788, col: actAccents[2], ink: actHeadInk(2) },
  ];
  const actBacks = bandDefsV.map((b) => `
    <rect x="8" y="${b.y0}" width="304" height="${b.y1 - b.y0}" fill="${upright ? '#0d0f15' : '#0a101b'}" stroke="${b.col}" stroke-opacity="0.38" stroke-width="1"/>
  `).join('');
  const actHeaders = bandDefsV.map((b) => `
    <polygon points="8,${b.y0} 312,${b.y0} ${312 - headCut()},${b.y0 + 26} 8,${b.y0 + 26}" fill="${b.col}" fill-opacity="0.98" class="rm-act-head"/>
    ${upright ? '' : `<line x1="8" y1="${b.y0 + 28.5}" x2="${312 - headCut()}" y2="${b.y0 + 28.5}" stroke="${b.col}" stroke-opacity="0.55" stroke-width="1.5"/>`}
    <text x="16" y="${b.y0 + 18}" class="rm-act-label act-${b.act}" fill="${b.ink}">${b.title}</text>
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
    return `<path d="${d}" class="rm-edge-casing"/><path d="${d}" class="${cls}"${oppAttr}/>`;
  }).join('');

  const checkpointsSvg = model.checkpoints.map((cp) => {
    const isInterAct = cp.afterStage === 2 || cp.afterStage === 5;
    const my = cp.afterStage === 2 ? 265 : cp.afterStage === 5 ? 535 : (stageY[cp.afterStage] + stageY[cp.afterStage + 1]) * 0.5;
    const isMidPair = cp.afterStage >= 6;
    const mx = isInterAct ? 120 : isMidPair ? 92 : 160;
    const pillX = isInterAct ? 140 : isMidPair ? 226 : mx - 35;
    const pillW = isMidPair ? 72 : 70;
    const cls = ['rm-pickup', cp.past ? 'past' : '', cp.active ? 'active' : ''].filter(Boolean).join(' ');
    return `
      <g class="${cls}">
        ${cp.active ? `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="10.5" class="rm-pickup-halo"/>` : ''}
        <polygon points="${renderDiamondPts(mx, my, 5.5)}" class="rm-pickup-gem"/>
        ${cp.active ? `<rect x="${pillX.toFixed(1)}" y="${(my - 9).toFixed(1)}" width="${pillW}" height="18" rx="1" class="rm-pickup-pill"/><text x="${(pillX + pillW / 2).toFixed(1)}" y="${(my + 5).toFixed(1)}" text-anchor="middle" class="rm-pickup-lbl">PICKUP</text>` : ''}
      </g>
    `;
  }).join('');

  const nodesSvg = model.stages.map((st) => {
    const y = stageY[st.index];
    const r = stageRadius(st.kind);
    const { w, h } = blockDims(r);
    const stageCls = [
      'route-node',
      `act-${st.act}`,
      st.past ? 'past' : '',
      st.current ? 'current' : '',
      st.kind === 'boss' ? 'boss' : '',
      st.kind === 'miniboss' ? 'miniboss' : '',
    ].filter(Boolean).join(' ');

    const branchesSvg = st.branches.map((br) => {
      const x = laneCoordV(br.lane);
      let labelX = x;
      let labelY = y + h / 2 + (upright ? 15 : 20);
      let anchor = 'middle';
      if (br.lane === 'mid') {
        labelX = x + w / 2 + 16;
        labelY = y + 5;
        anchor = 'start';
      }
      return renderMonitorTile({
        st,
        br,
        x,
        y,
        r,
        clipPrefix: 'v',
        interactive,
        labelX,
        labelY,
        anchor,
      });
    }).join('');

    return `<g class="${stageCls}" data-stage="${st.index}">${branchesSvg}</g>`;
  }).join('');

  return `
    <svg class="route-svg route-svg-v" viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Nine-match roguelike route map">
      ${RM_DEFS}
      ${actBacks}
      <g class="rm-edges">${edgesSvg}</g>
      ${actHeaders}
      <g class="rm-pickups">${checkpointsSvg}</g>
      <g class="rm-nodes">${nodesSvg}</g>
    </svg>
  `;
}
