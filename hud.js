import { OPPONENT_PORTRAITS } from './portraits.js';
import { getScoreCall } from './playtest.js';
import {
  ROOM,
  viewScale,
  TEMPOS,
  ACTS,
  PICKUPS,
  getTempoByIndex,
  formatTennisScore,
  TIMED_STRIKE_WINDOW,
  CAMERA_PRESETS,
  resolveCameraId,
  getEffectivePickups,
  getLouReedPhase,
  computeUnspentPoints,
} from './logic.js';
import { BALL_PATTERNS, resolveActiveBallPattern } from './ball-patterns.js';
import { esc, SVG_ICONS, PICKUP_UI, narrationText, scoreCallNames } from './ui-helpers.js';

export function queryHudElements() {
  return {
    appEl: document.getElementById('app'),
    canvas: document.getElementById('game-canvas'),
    hudOverlay: document.getElementById('hud-overlay'),
    overlay: document.getElementById('screen-overlay'),
    catBadge: document.getElementById('cat-badge'),
    topTitle: document.getElementById('top-title'),
    livesHud: document.getElementById('lives-hud'),
    scorePlayerEl: document.getElementById('score-player'),
    scoreOppEl: document.getElementById('score-opp'),
    scoreRowPlayerEl: document.getElementById('score-row-player'),
    scoreRowOppEl: document.getElementById('score-row-opp'),
    oppNameHud: document.getElementById('opp-name-hud'),
    srvPlayerEl: document.getElementById('srv-player'),
    hudRulesTag: document.getElementById('hud-rules-tag'),
    hudOppRole: document.getElementById('hud-opp-role'),
    hudOppPortrait: document.getElementById('hud-opp-portrait'),
    hudOppVibe: document.getElementById('hud-opp-vibe'),
    hudOppSpecial: document.getElementById('hud-opp-special'),
    hudBallTag: document.getElementById('hud-ball-tag'),
    specBarWidth: document.getElementById('spec-bar-width'),
    specValWidth: document.getElementById('spec-val-width'),
    specBarSpeed: document.getElementById('spec-bar-speed'),
    specValSpeed: document.getElementById('spec-val-speed'),
    specBarSpin: document.getElementById('spec-bar-spin'),
    specValSpin: document.getElementById('spec-val-spin'),
    specBarSight: document.getElementById('spec-bar-sight'),
    specValSight: document.getElementById('spec-val-sight'),
    hudModeTag: document.getElementById('hud-mode-tag'),
    hudRallyVal: document.getElementById('hud-rally-val'),
    hudRallyBest: document.getElementById('hud-rally-best'),
    hudMatchNum: document.getElementById('hud-match-num'),
    hudLadder: document.getElementById('hud-ladder'),
    hudTxStage: document.getElementById('hud-tx-stage'),
    tempoHud: document.getElementById('tempo-hud'),
    tempoPipsEl: document.getElementById('tempo-pips'),
    announcerHud: document.getElementById('announcer-hud'),
    hudStatusBox: document.getElementById('hud-status-box'),
    statusHud: document.getElementById('status-hud'),
    speedGaugeEl: document.getElementById('speed-gauge'),
    spinHudEl: document.getElementById('spin-hud'),
    spinLabelEl: document.getElementById('spin-label'),
    spinArrowsEl: document.getElementById('spin-arrows'),
    spinMeterEl: document.getElementById('spin-meter'),
    hudIgnitionBox: document.getElementById('hud-ignition-box'),
    onFireHud: document.getElementById('onfire-hud'),
    hudRigCount: document.getElementById('hud-rig-count'),
    streakHud: document.getElementById('streak-hud'),
    pickupsHud: document.getElementById('pickups-hud'),
    controlsHint: document.getElementById('controls-hint'),
    seedHud: document.getElementById('seed-hud'),
    padHint: document.getElementById('pad-hint'),
    audioStatusEl: document.getElementById('audio-status'),
    btnCamera: document.getElementById('btn-camera'),
    lblCamera: document.getElementById('lbl-camera'),
    cameraToast: document.getElementById('camera-toast'),
    btnMute: document.getElementById('btn-mute'),
    lblMute: document.getElementById('lbl-mute'),
    lblFullscreen: document.getElementById('lbl-fullscreen'),
    btnSettings: document.getElementById('btn-settings'),
    btnPause: document.getElementById('btn-pause'),
    btnReap: document.getElementById('btn-reap'),
    btnFullscreen: document.getElementById('btn-fullscreen'),
    acronymBlocks: document.getElementById('acronym-blocks'),
  };
}

export function createHudController(ctx, els) {
  let onFireShown = null;
  let speedGaugeLastSegs = -1;
  let tempoPipsShown = -1;
  let spinHudLastKey = '';
  let lastHudLayoutKey = '';
  let streakShown = -1;
  let lastTouchInputClass = null;
  let lastReapHotClass = null;
  let lastLivesKey = '';
  let lastLadderKey = '';
  let lastPickupsKey = '';
  let lastScoreKey = '';
  let lastDossierKey = '';
  let lastSpecKey = '';
  const coarseMql = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;
  let isCoarsePointer = Boolean(coarseMql && coarseMql.matches);
  coarseMql?.addEventListener?.('change', (e) => { isCoarsePointer = Boolean(e.matches); });

  // Stable HUD values must not rebuild DOM on the animation hot path.
  const hudCache = new WeakMap();
  function writeHud(el, prop, value) {
    if (!el) return;
    let fields = hudCache.get(el);
    if (!fields) { fields = {}; hudCache.set(el, fields); }
    if (fields[prop] === value) return;
    fields[prop] = value;
    el[prop] = value;
  }
  function setHudText(el, value) { writeHud(el, 'textContent', value); }
  function setHudHtml(el, value) { writeHud(el, 'innerHTML', value); }
  function setHudStyle(el, prop, value) { if (el) writeHud(el.style, prop, value); }
  function setHudAttr(el, attr, value) {
    if (!el) return;
    let fields = hudCache.get(el);
    if (!fields) { fields = {}; hudCache.set(el, fields); }
    const key = `attr:${attr}`;
    if (fields[key] === value) return;
    fields[key] = value;
    if (value === null || value === undefined) el.removeAttribute(attr);
    else el.setAttribute(attr, String(value));
  }
  function setHudVar(el, prop, value) {
    if (!el) return;
    let fields = hudCache.get(el);
    if (!fields) { fields = {}; hudCache.set(el, fields); }
    const key = `var:${prop}`;
    if (fields[key] === value) return;
    fields[key] = value;
    el.style.setProperty(prop, value);
  }

  // Activate wide desktop broadcast side-rails only when genuine empty wing space
  // exists outside the projected 3D court (never encroaching on tablet/mobile).
  function syncHudLayout() {
    if (!els.hudOverlay || !els.canvas) return;
    const rect = els.canvas.getBoundingClientRect();
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (w < 100 || h < 100) return;
    const s = viewScale(w, h);
    const courtW = ROOM.width * s;
    const wingW = Math.max(0, Math.floor((w - courtW) * 0.5));
    const useRail = w >= 1140 && h >= 540 && wingW >= 152;
    const tier = !useRail ? 'none' : wingW >= 270 ? 'wide' : wingW >= 210 ? 'mid' : 'compact';
    const railW = useRail
      ? Math.min(324, Math.max(150, wingW - (tier === 'wide' ? 20 : tier === 'mid' ? 14 : 6)))
      : 0;
    const key = `${useRail ? 'rail' : 'compact'}:${tier}:${railW}`;
    if (key === lastHudLayoutKey) return;
    lastHudLayoutKey = key;
    els.hudOverlay.dataset.hudLayout = useRail ? 'rail' : 'compact';
    els.hudOverlay.dataset.railTier = tier;
    if (useRail) {
      els.hudOverlay.style.setProperty('--rail-w', `${railW}px`);
    } else {
      els.hudOverlay.style.removeProperty('--rail-w');
    }
  }

  // Broadcast-style speed meter: 7 segments, brightness rises with fill so it
  // reads in peripheral vision without text. Updated only when the segment
  // count changes (no per-frame DOM churn).
  function updateSpeedGauge(m) {
    if (!els.speedGaugeEl) return;
    const maxSpeed = 28 * getTempoByIndex(TEMPOS.length - 1).speedScale;
    const speed = Math.hypot(m.ball.vx, m.ball.vy, m.ball.vz);
    const frac = Math.max(0, Math.min(1, speed / maxSpeed));
    const segs = Math.round(frac * 7);
    if (segs === speedGaugeLastSegs) return;
    speedGaugeLastSegs = segs;
    const bars = els.speedGaugeEl.children;
    for (let i = 0; i < bars.length; i++) {
      bars[i].className = i < segs ? (i >= 5 ? 'on hot' : 'on') : '';
    }
    els.speedGaugeEl.style.setProperty('--gauge-fill', String(frac));
  }

  function updateTempoPips(m) {
    if (!els.tempoPipsEl) return;
    const n = m ? Math.min(4, (m.tempoIndex | 0) + 1) : 1;
    if (n === tempoPipsShown) return;
    tempoPipsShown = n;
    const pips = els.tempoPipsEl.children;
    for (let i = 0; i < pips.length; i++) {
      pips[i].className = i < n ? (i === 3 ? 'lit hot' : 'lit') : '';
    }
  }

  function updateSpinHud(m) {
    if (!els.spinHudEl || !els.spinLabelEl || !els.spinArrowsEl || !els.spinMeterEl) return;
    const b = m && m.ball;
    const ox = b ? (b.omegaX || 0) : 0;
    const oy = b ? (b.omegaY || 0) : 0;
    const oz = b ? (b.omegaZ || 0) : 0;
    const mag = Math.hypot(ox, oy, oz);
    const lvl = mag < 1.5 ? 0 : Math.min(5, Math.ceil(mag / 8.5));
    let label = 'FLAT';
    let spinKind = 'flat';
    const dirs = [];
    if (lvl > 0) {
      const ax = Math.abs(ox);
      const ay = Math.abs(oy);
      const az = Math.abs(oz);
      if (oy > 2.2) dirs.push('r');
      else if (oy < -2.2) dirs.push('l');
      if (ox < -2.2) dirs.push('u');
      else if (ox > 2.2) dirs.push('d');
      if (az > Math.max(ax, ay) * 1.1 && az > 3.0) {
        label = 'CORKSCREW';
        spinKind = 'cork';
      } else if (ay >= ax) {
        label = oy > 0 ? 'HOOK RIGHT' : 'HOOK LEFT';
        spinKind = 'side';
      } else {
        label = ox < 0 ? 'TOPSPIN' : 'BACKSPIN';
        spinKind = ox < 0 ? 'top' : 'back';
      }
    }
    const key = `${label}|${spinKind}|${lvl}|${dirs.join('')}`;
    if (key === spinHudLastKey) return;
    spinHudLastKey = key;
    els.spinHudEl.dataset.spin = spinKind;
    els.spinHudEl.dataset.lvl = String(lvl);
    els.spinLabelEl.textContent = label;
    const arrows = els.spinArrowsEl.children;
    for (let i = 0; i < arrows.length; i++) {
      const dir = arrows[i].dataset.dir;
      arrows[i].className = dirs.includes(dir) ? 'lit' : '';
    }
    const pips = els.spinMeterEl.children;
    for (let i = 0; i < pips.length; i++) {
      pips[i].className = i < lvl ? (i >= 3 ? 'lit hot' : 'lit') : '';
    }
  }

  function updateOnFireHud(m) {
    if (!els.onFireHud) return;
    const show = !!(m && m.onFire);
    if (show === onFireShown) return;
    onFireShown = show;
    els.onFireHud.hidden = !show;
    if (els.hudIgnitionBox) els.hudIgnitionBox.dataset.fire = show ? 'true' : 'false';
  }

  function updateStreakHud(m) {
    if (!els.streakHud) return;
    const n = m && m.timed ? Math.min(3, m.timed.streak) : 0;
    if (n === streakShown) return;
    streakShown = n;
    const pips = els.streakHud.children;
    for (let i = 0; i < pips.length; i++) pips[i].className = i < n ? 'lit' : '';
    if (els.hudIgnitionBox) setHudAttr(els.hudIgnitionBox, 'data-streak', String(n));
  }

  function getOpponentSpecialTag(m) {
    const id = m.oppDef.id;
    if (id === 'lou_reed') {
      const lp = getLouReedPhase(m.score);
      return { text: `PHASE ${lp.phase} · ${lp.name.toUpperCase()}`, hot: lp.phase === 3 };
    }
    if (id === 'david_bowie') {
      return { text: m.bowieGravityShifted ? 'GRAVITY FLIPPED · 6.5× UP' : 'GRAVITY FLIPS AFTER POINT 3', hot: m.bowieGravityShifted };
    }
    if (id === 'bono') return { text: 'SHADES + DECOY ACTIVE', hot: true };
    if (id === 'courtney_pine') return { text: 'JAZZ SPIN BIAS', hot: false };
    if (id === 'skye_edwards') return { text: 'TRIP-HOP SPIN', hot: false };
    if (id === 'lesley_garrett') return { text: 'UPWARD GRAVITY · 5.3×', hot: true };
    if (id === 'thomas_allen') return { text: 'HEAVY GRAVITY · 6.5×', hot: true };
    if (id === 'robert_cray') return { text: 'BLUES BEND SPIN', hot: false };
    if (id === 'ian_broudie') return { text: 'INDIE-POP SNAP', hot: false };
    if (id === 'tom_jones') return { text: 'POWER SERVE · 7× GRAVITY', hot: true };
    if (id === 'burning_spear') return { text: 'DUB GRAVITY · 8.4×', hot: true };
    if (id === 'huey_morgan') return { text: 'MID-FLIGHT PACE SHIFT', hot: false };
    if (id === 'gabrielle') return { text: 'BEAT-RING PULSE', hot: false };
    if (id === 'tammy_wynette') return { text: 'CENTRE STAGE POISE', hot: false };
    if (id === 'shane_macgowan') return { text: 'WILD REEL CURVE', hot: false };
    if (id === 'dr_john') return { text: 'BAYOU STRIDE SPIN', hot: false };
    if (id === 'brett_anderson') return { text: 'BRITPOP LUNGE', hot: false };
    if (id === 'joan_armatrading') return { text: 'ACOUSTIC PRECISION', hot: false };
    if (id === 'laurie_anderson') return { text: 'TAPE-BOW PULSE', hot: false };
    if (m.oppDef.style === 'orchestra') return { text: '3-SECTION ORCHESTRA', hot: false };
    if (m.oppDef.style === 'duet') return { text: '2-BAT HARMONY', hot: false };
    if (m.oppDef.style === 'choir') return { text: '3-BAT CHOIR', hot: false };
    if (m.oppDef.style === 'quartet') return { text: '4-STRIP QUARTET', hot: false };
    if (m.oppDef.style === 'boyzone') return { text: '5-BAT FORMATION', hot: false };
    if (m.oppDef.style === 'piano') return { text: '5-KEY ARPEGGIO', hot: false };
    if (m.oppDef.style === 'horn') return { text: 'WIDE TENOR BAT', hot: false };
    return null;
  }

  function updateHud(preResolvedBallPattern) {
    const { runState, matchState, saveDoc, audio, input } = ctx;
    const muted = audio.isMuted();
    const locked = !audio.isRunning() && !muted;
    setHudAttr(document.body, 'data-audio-locked', locked ? 'true' : 'false');
    setHudAttr(els.btnMute, 'data-muted', muted ? 'true' : 'false');
    setHudAttr(els.btnMute, 'aria-label', muted ? 'Unmute audio' : 'Mute audio');
    if (els.lblMute) setHudText(els.lblMute, muted ? 'Unmute' : 'Mute');
    const camId = resolveCameraId(saveDoc?.settings?.camera);
    const camPreset = CAMERA_PRESETS[camId];
    if (els.lblCamera) setHudText(els.lblCamera, camPreset.short);
    setHudAttr(els.btnCamera, 'aria-label', `Switch camera angle (current: ${camPreset.name})`);
    setHudText(els.audioStatusEl, muted
      ? 'Sound: MUTED'
      : audio.isRunning()
        ? 'Sound: ON'
        : 'Sound: Click / Press Key');

    const isCompactRail = els.hudOverlay?.dataset?.railTier === 'compact';

    if (runState) {
      const actIdx = Math.min(2, Math.floor(runState.matchIndex / 3));
      const actDef = ACTS[actIdx];
      setHudVar(els.appEl, '--act-accent', actDef.accent);
      setHudText(els.catBadge, `${actDef.prefix}0${runState.matchIndex + 1}`);
      setHudStyle(els.catBadge, 'backgroundColor', actDef.accent);
      setHudStyle(els.catBadge, 'color', actDef.id === 2 ? '#12161a' : '#ffffff');
      setHudStyle(els.catBadge, 'borderColor', actDef.accent);
      setHudText(els.topTitle, `${actDef.title} // MATCH ${Math.min(9, runState.matchIndex + 1)} OF 9`);
      setHudText(els.seedHud, `SEED: ${runState.seed}`);

      const livesKey = `run:${runState.lives}/${runState.maxLives}`;
      if (livesKey !== lastLivesKey) {
        lastLivesKey = livesKey;
        let icons = '';
        for (let i = 0; i < runState.maxLives; i++) {
          icons += `<span class="licence-icon ${i < runState.lives ? '' : 'lost'}" title="TV Licence fee">${SVG_ICONS.licence}</span>`;
        }
        setHudAttr(els.livesHud, 'aria-label', `${runState.lives} of ${runState.maxLives} TV Licences remaining`);
        setHudHtml(els.livesHud, `<span class="lives-lbl">LICENCE FEES</span>${icons}`);
      }

      const rawPickups = runState.pickups;
      let pickupSig = '';
      if (rawPickups) {
        for (const k in rawPickups) {
          if (rawPickups[k] > 0) pickupSig += `${k}:${rawPickups[k]},`;
        }
      }
      const pickupsKey = `${runState.matchIndex}|${runState.borrowedPickupId || ''}|${isCompactRail ? 1 : 0}|${matchState ? matchState.secondChanceLeft : -1}|${matchState && matchState.stickyTimer > 0 ? 1 : 0}|${pickupSig}`;
      if (pickupsKey !== lastPickupsKey) {
        lastPickupsKey = pickupsKey;
        const eff = getEffectivePickups(runState);
        const activeEntries = Object.entries(eff).filter(([, count]) => count > 0);
        setHudText(
          els.hudRigCount,
          activeEntries.length > 0
            ? (isCompactRail ? `${activeEntries.length} ON` : `${activeEntries.length} ACTIVE`)
            : (isCompactRail ? 'STD' : 'STANDARD')
        );
        if (activeEntries.length === 0) {
          setHudHtml(els.pickupsHud, '<div class="pickup-empty hud-rail-only">NO MODULES FITTED</div>');
        } else {
          setHudHtml(els.pickupsHud, activeEntries.map(([id, count]) => {
            const def = PICKUPS[id];
            const ui = PICKUP_UI[id] || { stat: 'ACTIVE', svg: '' };
            const short = def?.short || id;
            const name = (def?.name || id).toUpperCase();
            let state = count > 1 ? 'stacked' : 'active';
            let badge = count > 1 ? `×${count}` : 'ON';
            let badgeKind = count > 1 ? 'info' : 'on';
            if (id === 'second_chance' && matchState) {
              state = matchState.secondChanceLeft > 0 ? 'ready' : 'used';
              badge = matchState.secondChanceLeft > 0 ? 'READY' : 'USED';
              badgeKind = 'info';
            } else if (id === 'sticky_bat' && matchState) {
              state = matchState.stickyTimer > 0 ? 'hot' : 'ready';
              badge = matchState.stickyTimer > 0 ? 'HOLD' : 'ARMED';
              badgeKind = 'info';
            }
            return `<div class="pickup-chip" data-pickup="${esc(id)}" data-state="${state}"><span class="pk-ico" aria-hidden="true">${ui.svg}</span><span class="pk-body"><span class="pk-short">${esc(short)}${count > 1 ? 'x' + count : ''}</span><span class="pk-name">${esc(name)}</span><span class="pk-stat">${esc(ui.stat)}</span></span><span class="pk-badge" data-badge="${badgeKind}">${badge}</span></div>`;
          }).join(''));
        }
      }

      const curMatch = Math.min(8, Math.max(0, runState.matchIndex | 0));
      setHudText(els.hudMatchNum, `M${curMatch + 1} / 9`);
      if (els.hudTxStage) {
        const romanAct = ['I', 'II', 'III'][Math.min(2, Math.floor(curMatch / 3))];
        setHudText(els.hudTxStage, `ACT ${romanAct} · M${curMatch + 1}/9`);
      }
      if (els.hudLadder) {
        const ladderKey = `run:${curMatch}:${isCompactRail ? 'c' : 'w'}`;
        if (ladderKey !== lastLadderKey) {
          lastLadderKey = ladderKey;
          const actNames = isCompactRail ? ['A1', 'A2', 'A3'] : ['ACT I', 'ACT II', 'ACT III'];
          let ladderHtml = '';
          for (let g = 0; g < 3; g++) {
            const actCleared = curMatch >= (g + 1) * 3;
            const actLive = curMatch >= g * 3 && curMatch < (g + 1) * 3;
            const rowCls = actLive ? ' act-live' : actCleared ? ' act-cleared' : '';
            ladderHtml += `<div class="ladder-act${rowCls}" data-act="${g + 1}">`;
            ladderHtml += `<span class="lad-act-lbl"><b class="lad-tally" aria-hidden="true"></b>${actNames[g]}</span>`;
            ladderHtml += '<span class="lad-track">';
            for (let k = 0; k < 3; k++) {
              const idx = g * 3 + k;
              const cls = idx < curMatch ? 'done' : idx === curMatch ? 'now' : 'todo';
              const role = idx === 5 ? ' miniboss' : (idx === 6 || idx === 7) ? ' headliner' : idx === 8 ? ' boss' : '';
              const glyph = idx < curMatch
                ? SVG_ICONS.check
                : idx === 5
                  ? SVG_ICONS.shades
                  : idx === 6
                    ? SVG_ICONS.piano
                    : idx === 7
                      ? SVG_ICONS.bolt
                      : idx === 8
                        ? SVG_ICONS.crown
                        : `<span class="lad-num">${idx + 1}</span>`;
              const title = idx === 5
                ? 'Match 6: Bono (Act II Boss)'
                : idx === 6
                  ? 'Match 7: Elton John'
                  : idx === 7
                    ? 'Match 8: David Bowie'
                    : idx === 8
                      ? 'Match 9: Lou Reed (Finale Boss)'
                      : idx < curMatch
                        ? `Match ${idx + 1}: cleared`
                        : idx === curMatch
                          ? `Match ${idx + 1}: ON AIR`
                          : `Match ${idx + 1}: upcoming`;
              ladderHtml += `<i class="${cls}${role}" title="${title}"><span class="lad-glyph">${glyph}</span></i>`;
            }
            ladderHtml += '</span></div>';
          }
          setHudHtml(els.hudLadder, ladderHtml);
        }
      }
    } else {
      setHudVar(els.appEl, '--act-accent', '#1c95da');
      setHudText(els.catBadge, 'PDP 001');
      setHudStyle(els.catBadge, 'backgroundColor', '');
      setHudStyle(els.catBadge, 'color', '');
      setHudStyle(els.catBadge, 'borderColor', '');
      setHudText(els.topTitle, 'BROADCASTING HOUSE · STUDIO 10');
      const unspent = computeUnspentPoints(saveDoc);
      const livesKey = `idle:${unspent}`;
      if (livesKey !== lastLivesKey) {
        lastLivesKey = livesKey;
        setHudAttr(els.livesHud, 'aria-label', `Fee points: ${unspent}`);
        setHudHtml(els.livesHud, `FEE PTS: ${unspent}`);
      }
      setHudText(els.hudRigCount, isCompactRail ? 'STD' : 'STANDARD');
      if (lastPickupsKey !== 'idle') {
        lastPickupsKey = 'idle';
        setHudHtml(els.pickupsHud, '');
      }
      lastLadderKey = '';
      setHudText(els.seedHud, 'SEED: -');
    }

    if (matchState) {
      const m = matchState;
      const scoreKey = `${m.score.playerPoints}|${m.score.opponentPoints}|${m.score.server}|${m.score.deuceCount}|${m.score.quickDeuce ? 1 : 0}|${m.score.winner || ''}|${m.oppDef.id}|${isCompactRail ? 1 : 0}`;
      if (scoreKey !== lastScoreKey) {
        lastScoreKey = scoreKey;
        const fmt = formatTennisScore(m.score);
        const playerServing = m.score.server === 'player';
        setHudText(els.scorePlayerEl, fmt.playerLabel || '-');
        setHudText(els.scoreOppEl, fmt.opponentLabel || '-');
        setHudAttr(els.scoreRowPlayerEl, 'data-serving', playerServing ? 'true' : 'false');
        setHudAttr(els.scoreRowOppEl, 'data-serving', playerServing ? 'false' : 'true');
        setHudHtml(els.oppNameHud, `${esc(m.oppDef.name.toUpperCase())} ${!playerServing ? '<span id="srv-opp" class="srv-mark">*</span>' : ''}`);
        setHudText(els.srvPlayerEl || document.getElementById('srv-player'), playerServing ? '*' : '');
        setHudText(els.hudRulesTag, m.score.quickDeuce ? (isCompactRail ? 'QUICK' : 'QUICK DEUCE') : (isCompactRail ? 'WIN +2' : 'WIN BY 2'));

        const callNames = scoreCallNames(m);
        const scoreCall = getScoreCall(m.score, callNames);
        const isMatchPt = /Match point/.test(scoreCall);
        const isPlayerMp = isMatchPt && scoreCall.includes(`Match point, ${callNames.player}`);
        const statusTone = isMatchPt
          ? (isPlayerMp ? 'gold' : 'alert')
          : (fmt.isDeuce || fmt.isAdvantage || fmt.isDecidingPoint)
            ? 'gold'
            : 'normal';
        const statusText = isMatchPt
          ? (isPlayerMp ? `MATCH POINT: ${callNames.player.toUpperCase()}` : `MATCH POINT: ${callNames.opponent.toUpperCase()}`)
          : statusTone === 'normal' ? '' : fmt.statusText;
        setHudText(els.statusHud, statusText);
        setHudAttr(els.hudStatusBox, 'data-tone', statusTone);
      }

      const tempo = getTempoByIndex(m.tempoIndex);
      setHudText(els.tempoHud, `${tempo.label} // ${tempo.bpm} BPM`);
      updateTempoPips(m);
      setHudText(els.announcerHud, narrationText(m.announcer));

      const louPhase = m.oppDef.id === 'lou_reed' ? getLouReedPhase(m.score).phase : 0;
      const dossierKey = `${m.oppDef.id}|${isCompactRail ? 1 : 0}|${m.bowieGravityShifted ? 1 : 0}|${louPhase}`;
      if (dossierKey !== lastDossierKey) {
        lastDossierKey = dossierKey;
        const romanAct = ['I', 'II', 'III'][(m.oppDef.act || 1) - 1] || 'I';
        const roleLabel = m.oppDef.id === 'lou_reed'
          ? (isCompactRail ? 'FINALE' : 'FINALE BOSS')
          : m.oppDef.isBoss
            ? 'BOSS'
            : `ACT ${romanAct}`;
        setHudText(els.hudOppRole, roleLabel);
        setHudAttr(els.hudOppRole, 'data-boss', m.oppDef.isBoss ? 'true' : 'false');
        const portraitSrc = OPPONENT_PORTRAITS[m.oppDef.id] || '';
        if (els.hudOppPortrait && portraitSrc) {
          setHudAttr(els.hudOppPortrait, 'src', portraitSrc);
          setHudAttr(els.hudOppPortrait, 'alt', `Pixel-art portrait of ${m.oppDef.name}`);
        }
        setHudText(els.hudOppVibe, m.oppDef.vibe || '');
        const spec = getOpponentSpecialTag(m);
        if (els.hudOppSpecial) {
          writeHud(els.hudOppSpecial, 'hidden', !spec);
          if (spec) {
            setHudText(els.hudOppSpecial, spec.text);
            setHudAttr(els.hudOppSpecial, 'data-hot', spec.hot ? 'true' : 'false');
          }
        }
      }

      const patId = preResolvedBallPattern || resolveActiveBallPattern(ctx.getEffectiveSaveDoc());
      const driveMult = m.playerReturnSpeedScale || 1;
      const specKey = `${patId}|${isCompactRail ? 1 : 0}|${m.playerPaddle?.width || 1.55}|${driveMult}|${m.spinMultiplier || 1}|${m.shadowBoost || 1}`;
      if (specKey !== lastSpecKey) {
        lastSpecKey = specKey;
        const shortPatMap = {
          boing: 'BOING',
          tango78: 'TANGO',
          telstar70: 'CLASSIC',
          testcard: 'TEST',
          globe97: 'GLOBE',
          starman: 'BOLT',
          charter_gold: 'GOLD',
        };
        setHudText(els.hudBallTag, isCompactRail ? (shortPatMap[patId] || 'BOING') : (BALL_PATTERNS[patId]?.name || 'BOING BALL').toUpperCase());
        const widthPct = Math.round(((m.playerPaddle?.width || 1.55) / 1.55) * 100);
        const drivePct = Math.round(driveMult * 100);
        const spinPct = Math.round((m.spinMultiplier || 1) * 100);
        const sightPct = Math.round((m.shadowBoost || 1) * 100);
        const fillBar = (barEl, valEl, pct) => {
          const clamped = Math.max(25, Math.min(100, Math.round((pct / 185) * 100)));
          setHudStyle(barEl, 'width', `${clamped}%`);
          setHudAttr(barEl, 'data-boost', pct > 100 ? 'true' : 'false');
          setHudText(valEl, `${pct}%`);
        };
        fillBar(els.specBarWidth, els.specValWidth, widthPct);
        fillBar(els.specBarSpeed, els.specValSpeed, drivePct);
        fillBar(els.specBarSpin, els.specValSpin, spinPct);
        fillBar(els.specBarSight, els.specValSight, sightPct);
      }

      setHudText(els.hudModeTag, isCompactRail ? (m.mode?.plain || 'REGULAR') : `${m.mode?.plain || 'REGULAR'} MODE`);
      setHudText(els.hudRallyVal, String(m.rallyHits | 0).padStart(2, '0'));
      setHudText(els.hudRallyBest, String(m.bestRally | 0).padStart(2, '0'));

      updateSpeedGauge(m);
      updateSpinHud(m);
      updateOnFireHud(m);
      updateStreakHud(m);
      const b = m.ball;
      const winSec = m.reapWindow || TIMED_STRIKE_WINDOW;
      const reapReadyNow = m.phase === 'rally' && b && b.vz < -1e-6 && b.z > ROOM.playerZ
        && (b.z - ROOM.playerZ) / -b.vz <= winSec + 0.1;
      if (els.hudIgnitionBox) setHudAttr(els.hudIgnitionBox, 'data-reap-ready', reapReadyNow ? 'true' : 'false');
      const reapPad = els.btnReap || document.getElementById('btn-reap');
      const wantReapHot = Boolean(reapReadyNow);
      if (reapPad && wantReapHot !== lastReapHotClass) {
        lastReapHotClass = wantReapHot;
        // REAP pad lights gold while a click would count (same window as the ball ring).
        reapPad.classList.toggle('reap-hot', wantReapHot);
      }
    } else {
      lastScoreKey = '';
      lastDossierKey = '';
      lastSpecKey = '';
      const reapPad = els.btnReap || document.getElementById('btn-reap');
      if (reapPad && lastReapHotClass !== false) {
        lastReapHotClass = false;
        reapPad.classList.remove('reap-hot');
      }
    }

    const method = input.getLastInputMethod();
    const wantTouchClass = method === 'touch' || isCoarsePointer;
    if (wantTouchClass !== lastTouchInputClass) {
      lastTouchInputClass = wantTouchClass;
      document.body.classList.toggle('touch-input', wantTouchClass);
    }
    if (method === 'gamepad') {
      setHudText(els.controlsHint, 'PAD: STICK/D-PAD MOVE · A: SERVE · Y/RB: CAM · START: PAUSE');
    } else if (method === 'touch' || (method === 'mouse' && isCoarsePointer)) {
      setHudText(els.controlsHint, 'TOUCH: DRAG BAT · TAP: SERVE / REAP · 2ND FINGER OR REAP PAD');
    } else if (method === 'keyboard') {
      setHudText(els.controlsHint, 'KEYS: WASD/ARROWS MOVE · SPACE: SERVE · C: CAM · ESC: PAUSE · M: MUTE');
    } else {
      setHudText(els.controlsHint, input.isPointerLocked()
        ? 'MOUSE (LOCKED): MOVE BAT · CLICK: SERVE · CLICK AT CONTACT: REAP · C: CAM · ESC: PAUSE'
        : 'MOUSE: MOVE BAT · CLICK: SERVE & LOCK · CLICK AT CONTACT: REAP · C: CAM · ESC: PAUSE');
    }
  }

  return {
    syncHudLayout,
    updateHud,
    setHudText,
  };
}
