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
  <radialGradient id="rm-g-node" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="#3a4f7e"/><stop offset="1" stop-color="#0f1a35"/></radialGradient>
  <radialGradient id="rm-g-past" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="#7cc8ff"/><stop offset="1" stop-color="#0081cc"/></radialGradient>
  <radialGradient id="rm-g-now" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="#56626d"/><stop offset="1" stop-color="#1d2329"/></radialGradient>
  <radialGradient id="rm-g-boss" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="#8f2820"/><stop offset="1" stop-color="#2a0e0c"/></radialGradient>
  <filter id="rm-glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>`;


// Slanted block (17 degree parallelogram) used for every route node, in the style of the slanted block logo.
let upright = false;
export function setRouteSkin(skin) { upright = skin === 'bbc97'; }
const SLANT_88 = Math.tan((17 * Math.PI) / 180);
const slantNow = () => (upright ? 0 : SLANT_88);
const headCut = () => (upright ? 0 : 7);
function blockPts(x, y, r, grow = 0) {
  const h = (r + grow) * 1.62, w = (r + grow) * 1.5, s = h * slantNow();
  return [
    [x - w / 2 + s / 2, y - h / 2], [x + w / 2 + s / 2, y - h / 2],
    [x + w / 2 - s / 2, y + h / 2], [x - w / 2 - s / 2, y + h / 2],
  ].map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
}
function nodeShape(x, y, r, kind) {
  const grow = kind === 'miniboss' ? 2 : 0;
  const barW = (r + grow) * 1.5, barY = y + (r + grow) * 0.81 + 2.2, s = 3.2 * slantNow();
  return `<polygon points="${blockPts(x, y, r, grow)}" class="rm-shape"/>`
    + `<polygon points="${(x - barW / 2 + s + 2).toFixed(1)},${barY.toFixed(1)} ${(x + barW / 2 + 2).toFixed(1)},${barY.toFixed(1)} ${(x + barW / 2 - s + 2).toFixed(1)},${(barY + 3.2).toFixed(1)} ${(x - barW / 2 + 2).toFixed(1)},${(barY + 3.2).toFixed(1)}" class="rm-bar"/>`;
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
  if (lane === 'top') return 74;
  if (lane === 'bot') return 154;
  return 114;
}

function laneCoordV(lane) {
  if (lane === 'top') return 130;
  if (lane === 'bot') return 250;
  return 190;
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

  if (!vertical) {
    const vbW = 780;
    const vbH = 222;
    const stageX = [54, 138, 222, 314, 400, 488, 574, 650, 728];

    const actBands = [
      { act: 1, title: 'ACT I · WARM-UP', x0: 14, x1: 266, col: actAccents[0] },
      { act: 2, title: 'ACT II · RUNNING ORDER', x0: 272, x1: 530, col: actAccents[1] },
      { act: 3, title: 'ACT III · FINALE', x0: 536, x1: 766, col: actAccents[2] },
    ].map((b) => `
      <rect x="${b.x0}" y="8" width="${b.x1 - b.x0}" height="204" fill="${b.col}" fill-opacity="0.07" stroke="${b.col}" stroke-opacity="0.35" stroke-width="1"/>
      <polygon points="${b.x0},8 ${b.x1},8 ${b.x1 - headCut()},28 ${b.x0 - 0},28" fill="${b.col}" fill-opacity="0.9" class="rm-act-head"/>
      <text x="${b.x0 + 10}" y="22" class="rm-act-label" fill="#ffffff">${b.title}</text>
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
      return `<path d="${d}" class="${cls}"${oppAttr}/>`;
    }).join('');

    const checkpointsSvg = model.checkpoints.map((cp) => {
      const mx = (stageX[cp.afterStage] + stageX[cp.afterStage + 1]) * 0.5;
      const my = 114;
      const cls = ['rm-pickup', cp.past ? 'past' : '', cp.active ? 'active' : ''].filter(Boolean).join(' ');
      return `
        <g class="${cls}" transform="translate(${mx},${my})">
          ${cp.active ? `<circle r="11" class="rm-pickup-halo"/>` : ''}
          <polygon points="0,-5.5 5.5,0 0,5.5 -5.5,0" class="rm-pickup-gem"/>
          ${cp.active ? `<rect x="-24" y="-34" width="48" height="15" rx="2" class="rm-pickup-pill"/><text y="-23" text-anchor="middle" class="rm-pickup-lbl">PICKUP</text>` : ''}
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
        const labelY = br.lane === 'top' ? y - r - 6 : y + r + 13;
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
        const iconMarkup = renderNodeIconSvg(
          st.kind,
          br.oppId,
          x,
          y,
          r,
          br.past ? '#232a31' : st.current ? '#ffffff' : actCol
        );

        const shape = nodeShape(x, y, r, st.kind);

        const innerTxt = br.past
          ? renderCheckGlyph(x, y, '#ffffff')
          : iconMarkup
            ? iconMarkup
            : br.mystery
              ? renderMysteryGlyph(x, y)
              : `<text x="${x}" y="${y + 4}" text-anchor="middle" class="rm-num">${st.matchNum}</text>`;

        return `
          <g class="${hitCls}"${oppAttr}${roleAttrs}>
            ${titleEl}
            ${br.offered || (st.current && !br.mystery) ? `<polygon points="${blockPts(x, y, r, 4.5)}" class="rm-ring"/>` : ''}
            ${shape}
            ${innerTxt}
            ${br.mystery ? '' : `<text x="${x}" y="${labelY}" text-anchor="middle" class="rm-name">${escAttr(br.short)}</text>`}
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
  const vbH = 620;
  const stageY = [46, 114, 182, 250, 318, 386, 452, 514, 578];

  const actBands = [
    { act: 1, title: 'ACT I', sub: 'WARM-UP', y0: 10, y1: 208, col: actAccents[0] },
    { act: 2, title: 'ACT II', sub: 'RUNNING ORDER', y0: 214, y1: 414, col: actAccents[1] },
    { act: 3, title: 'ACT III', sub: 'FINALE', y0: 420, y1: 612, col: actAccents[2] },
  ].map((b) => `
    <rect x="8" y="${b.y0}" width="304" height="${b.y1 - b.y0}" fill="${b.col}" fill-opacity="0.07" stroke="${b.col}" stroke-opacity="0.35" stroke-width="1"/>
    <polygon points="8,${b.y0} 312,${b.y0} ${312 - headCut()},${b.y0 + 26} 8,${b.y0 + 26}" fill="${b.col}" fill-opacity="0.9" class="rm-act-head"/>
    <text x="16" y="${b.y0 + 18}" class="rm-act-label" fill="#ffffff">${b.title}</text>
    ${b.sub.split(' ').map((word, i) => `<text x="16" y="${b.y0 + 37 + i * 17}" class="rm-act-sub" fill="${b.col}">${word}</text>`).join('')}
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
    return `<path d="${d}" class="${cls}"${oppAttr}/>`;
  }).join('');

  const checkpointsSvg = model.checkpoints.map((cp) => {
    const mx = 190;
    const my = (stageY[cp.afterStage] + stageY[cp.afterStage + 1]) * 0.5;
    const cls = ['rm-pickup', cp.past ? 'past' : '', cp.active ? 'active' : ''].filter(Boolean).join(' ');
    return `
      <g class="${cls}" transform="translate(${mx},${my})">
        ${cp.active ? `<circle r="11" class="rm-pickup-halo"/>` : ''}
        <polygon points="0,-5.5 5.5,0 0,5.5 -5.5,0" class="rm-pickup-gem"/>
        ${cp.active ? `<rect x="13" y="-9" width="56" height="18" rx="2" class="rm-pickup-pill"/><text x="41" y="4.5" text-anchor="middle" class="rm-pickup-lbl">PICKUP</text>` : ''}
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
        br.past ? '#232a31' : st.current ? '#ffffff' : actCol
      );

      const shape = nodeShape(x, y, r, st.kind);

      const innerTxt = br.past
        ? renderCheckGlyph(x, y, '#ffffff')
        : iconMarkup
          ? iconMarkup
          : br.mystery
            ? renderMysteryGlyph(x, y)
            : `<text x="${x}" y="${y + 4}" text-anchor="middle" class="rm-num">${st.matchNum}</text>`;

      let lblX = x;
      let lblY = y + r + 13;
      let anchor = 'middle';
      if (br.lane === 'mid') {
        lblX = x + r + 10;
        lblY = y + 4;
        anchor = 'start';
      }

      return `
        <g class="${hitCls}"${oppAttr}${roleAttrs}>
          ${titleEl}
          ${br.offered || (st.current && !br.mystery) ? `<polygon points="${blockPts(x, y, r, 4.5)}" class="rm-ring"/>` : ''}
          ${shape}
          ${innerTxt}
          ${br.mystery ? '' : `<text x="${lblX}" y="${lblY}" text-anchor="${anchor}" class="rm-name">${escAttr(br.short)}</text>`}
        </g>
      `;
    }).join('');

    return `<g class="${stageCls}" data-stage="${st.index}">${branchesSvg}</g>`;
  }).join('');

  return `
    <svg class="route-svg route-svg-v" viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Nine-match roguelike route map">
      ${RM_DEFS}
      ${actBands}
      <g class="rm-edges">${edgesSvg}</g>
      <g class="rm-pickups">${checkpointsSvg}</g>
      <g class="rm-nodes">${nodesSvg}</g>
    </svg>
  `;
}
