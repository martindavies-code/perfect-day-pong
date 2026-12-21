import { OPPONENT_PORTRAITS } from './portraits.js';
import {
  ACTS,
  OPPONENTS,
  PICKUPS,
  pickOpponent,
  choosePickup,
} from './logic.js';
import { clearRunSnapshot } from './storage.js';
import { diagLog } from './diagnostics.js';
import { esc, PICKUP_UI } from './ui-helpers.js';
import {
  renderCardHtml,
  renderGlossaryHtml,
  renderMechanicsHtml,
  renderRouteHtml,
  wireRouteMapInteractions,
} from './guide-widgets.js';
import {
  persistSettingsChange,
  persistRunSnapshot,
  applySkin,
} from './cloud-save-ui.js';

export function renderChooseOpponentScreen(ctx, overlay) {
  const { runState, charterReviewBanner, lastInterstitial, audio, scoreAnnouncer } = ctx;
  const actDef = ACTS[Math.min(2, Math.floor(runState.matchIndex / 3))];
  const choicesHtml = runState.offeredOpponents.map((id) => {
    const opp = OPPONENTS[id];
    return `
      <button class="choice-card btn-pick-opp" data-opp="${esc(id)}" type="button">
        <img class="opp-portrait" src="${OPPONENT_PORTRAITS[id] || ''}" width="96" height="96" alt="Pixel-art portrait of ${esc(opp.name)}" />
        <div class="choice-title">${esc(opp.name)}</div>
        <div class="choice-sub">${esc(opp.vibe)}</div>
        <div class="choice-cta">SELECT OPPONENT →</div>
      </button>
    `;
  }).join('');

  overlay.innerHTML = `
    <div class="card">
      ${charterReviewBanner ? `<div class="charter-bar">${esc(charterReviewBanner)}</div>` : ''}
      <div class="card-header">
        <div>
          <span class="fac-cat">${esc(actDef.prefix)}0${runState.matchIndex + 1}</span>
          <h2>${esc(actDef.title)}</h2>
        </div>
        <span class="card-meta">MATCH ${runState.matchIndex + 1} / 9</span>
      </div>
      <div class="interstitial-box">${renderCardHtml(lastInterstitial)}</div>
      <p class="pick-lead">Select the next artist on the running order.</p>
      <div class="choice-grid">${choicesHtml}</div>
      ${renderRouteHtml(runState, { open: true, interactive: true })}
      ${renderMechanicsHtml()}${renderGlossaryHtml()}
    </div>
  `;
  for (const btn of overlay.querySelectorAll('.btn-pick-opp')) {
    btn.onclick = () => {
      if (ctx.choiceLocked) return;
      ctx.choiceLocked = true;
      audio.unlockFromGesture();
      scoreAnnouncer.unlock();
      void ctx.requestMobileFullscreen?.();
      diagLog('pick', 'opponent', { match: runState.matchIndex + 1, offered: runState.offeredOpponents, picked: btn.dataset.opp });
      pickOpponent(runState, btn.dataset.opp);
      persistRunSnapshot(ctx);
      ctx.beginCurrentMatch();
    };
  }
  wireRouteMapInteractions(overlay);
}

export function renderChoosePickupScreen(ctx, overlay) {
  const { runState, charterReviewBanner, lastInterstitial, audio } = ctx;
  const choicesHtml = runState.offeredPickups.map((id) => {
    const p = PICKUPS[id];
    const ui = PICKUP_UI[id];
    const cur = id === 'extra_life' ? runState.lives : (runState.pickups[id] || 0);
    return `
      <button class="choice-card btn-pick-up" data-pickup="${esc(id)}" type="button">
        ${ui?.svg ? `<span class="choice-ico" aria-hidden="true">${ui.svg}</span>` : ''}
        <div class="choice-title">${esc(p.name)}</div>
        <div class="choice-sub">${esc(p.desc)}</div>
        <div class="choice-cta">
          ${id === 'extra_life' ? `LICENCE FEES: ${cur}/${runState.maxLives}` : `OWNED: ${cur}/${p.maxStacks}`}
        </div>
      </button>
    `;
  }).join('');

  overlay.innerHTML = `
    <div class="card">
      ${charterReviewBanner ? `<div class="charter-bar">${esc(charterReviewBanner)}</div>` : ''}
      <div class="card-header">
        <div>
          <span class="fac-cat">PICKUP</span>
          <h2>Charter Review: Commission</h2>
        </div>
        <span class="card-meta">MATCH ${runState.matchIndex + 1} WON</span>
      </div>
      <div class="interstitial-box">${renderCardHtml(lastInterstitial)}</div>
      <div class="choice-grid">${choicesHtml}</div>
      ${renderRouteHtml(runState, { open: true, interactive: false })}
    </div>
  `;
  for (const btn of overlay.querySelectorAll('.btn-pick-up')) {
    btn.onclick = () => {
      if (ctx.choiceLocked) return;
      ctx.choiceLocked = true;
      diagLog('pick', 'pickup', { match: runState.matchIndex + 1, offered: runState.offeredPickups, picked: btn.dataset.pickup });
      choosePickup(runState, btn.dataset.pickup);
      persistRunSnapshot(ctx);
      audio.playUiBeep(820, 0.07);
      if (runState.status === 'playing') {
        void ctx.requestMobileFullscreen?.();
        ctx.beginCurrentMatch();
      } else {
        ctx.screen = 'choose_opponent';
        ctx.renderOverlay();
      }
    };
  }
}

export function renderMatchLostLifeScreen(ctx, overlay) {
  const { runState, lastInterstitial, scoreAnnouncer } = ctx;
  const opp = OPPONENTS[runState.currentOpponentId];
  overlay.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <span class="fac-cat alert">-1 LICENCE FEE</span>
          <h2>Licence Lapsed</h2>
        </div>
        <span class="card-meta">${runState.lives} LEFT</span>
      </div>
      <p>Match lost to ${esc(opp.name)}. ${runState.lives} licence fee${runState.lives === 1 ? '' : 's'} remaining. Replaying same fixture.</p>
      <div class="interstitial-box">${renderCardHtml(lastInterstitial)}</div>
      <div class="btn-row">
        <button class="primary" id="btn-retry-opp" type="button">Replay ${esc(opp.name)}</button>
        <button id="btn-lost-menu" type="button">Return to Main Menu</button>
      </div>
      ${renderRouteHtml(runState, { open: false, interactive: false })}
    </div>
  `;
  document.getElementById('btn-retry-opp').onclick = () => {
    void ctx.requestMobileFullscreen?.();
    ctx.beginCurrentMatch();
  };
  document.getElementById('btn-lost-menu').onclick = () => {
    persistRunSnapshot(ctx);
    scoreAnnouncer.cancel();
    ctx.runState = null;
    ctx.matchState = null;
    ctx.screen = 'title';
    ctx.syncAudioTrack();
    ctx.renderOverlay();
  };
}

export function renderRunEndScreen(ctx, overlay) {
  const s = ctx.lastRunSummary;
  const skinBanner = s.unlockedSkin
    ? `<div class="charter-bar rebrand-bar"><strong>REBRAND COMPLETE: THE 1997 LOOK IS UNLOCKED</strong><span>Lou Reed is beaten and the new identity goes on air. Choose it on the title card or in Settings for your next run.</span><button type="button" id="btn-wear-97">Wear the 1997 look now</button></div>`
    : '';
  const unlockBanner = skinBanner + (s.unlockedPatterns && s.unlockedPatterns.length > 0
    ? `<div class="charter-bar">NEW BALL PATTERN UNLOCKED: ${esc(s.unlockedPatterns.join(', '))} - select in Settings</div>`
    : '');
  overlay.innerHTML = `
    <div class="card">
      ${unlockBanner}
      <div class="card-header">
        <div>
          <span class="fac-cat ${s.won ? '' : 'alert'}">${s.won ? 'TRANSMISSION COMPLETE' : 'OFF AIR'}</span>
          <h1>${s.won ? 'The BBC Has a New Look, Mr Birt' : 'Licence Revoked'}</h1>
        </div>
        <span class="card-meta gold">+${s.earned} FEE PTS</span>
      </div>
      <p>${s.won
        ? 'Lou Reed is beaten and the rebrand is done. Every musical taste was catered for, thanks to the unique way the BBC is funded by you.'
        : 'No licence fees left, so the rebrand is on hold. Visit the Licence Fee Review, then try again.'}</p>
      <div class="stat-strip">
        <span>SEED: ${esc(s.seed)}</span>
        <span>MATCHES WON: ${s.matchesWon}/9</span>
        <span>POINTS: ${s.pointsScored}</span>
        <span>BOSSES: ${s.bossesBeaten}</span>
        ${s.borrowedTimeBonus ? `<span>BORROWED TIME BONUS: +${s.borrowedTimeBonus}</span>` : ''}
      </div>
      <div class="btn-row">
        <button class="primary" id="btn-run-again" type="button">New Run</button>
        <button id="btn-run-upgrades" type="button">Licence Fee Review</button>
        <button id="btn-run-title" type="button">Title Card</button>
      </div>
    </div>
  `;
  const wear97 = document.getElementById('btn-wear-97');
  if (wear97) wear97.onclick = () => { ctx.saveDoc.settings.skin = 'bbc97'; persistSettingsChange(ctx); applySkin(ctx); ctx.renderOverlay(); };
  document.getElementById('btn-run-again').onclick = () => {
    void ctx.requestMobileFullscreen?.();
    ctx.startNewRun();
  };
  document.getElementById('btn-run-upgrades').onclick = () => {
    ctx.runState = null;
    ctx.matchState = null;
    ctx.screen = 'upgrades';
    ctx.renderOverlay();
  };
  document.getElementById('btn-run-title').onclick = () => {
    ctx.runState = null;
    ctx.matchState = null;
    ctx.screen = 'title';
    ctx.renderOverlay();
  };
}

export function renderPausedScreen(ctx, overlay) {
  const { runState } = ctx;
  overlay.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <span class="fac-cat">STAND BY</span>
          <h2>Transmission Paused</h2>
        </div>
        ${runState ? `<span class="card-meta">MATCH ${runState.matchIndex + 1} / 9</span>` : ''}
      </div>
      <p>The BBC apologises for the temporary interruption to this rally.</p>
      <div class="btn-row">
        <button class="primary" id="btn-resume" type="button">Resume</button>
        <button id="btn-pause-settings" type="button">Settings &amp; Save</button>
        <button class="danger" id="btn-quit-title" type="button">Abandon Run</button>
      </div>
    </div>
  `;
  document.getElementById('btn-resume').onclick = () => {
    void ctx.requestMobileFullscreen?.();
    ctx.resumeMatch('button');
  };
  document.getElementById('btn-pause-settings').onclick = () => {
    ctx.prevScreenBeforeSettings = 'paused';
    ctx.resetConfirmPending = false;
    ctx.saveNotice = '';
    ctx.screen = 'settings';
    ctx.renderOverlay();
  };
  document.getElementById('btn-quit-title').onclick = () => {
    ctx.flushMatchTelemetry('abandoned');
    diagLog('run', 'abandoned', runState ? { match: runState.matchIndex + 1, lives: runState.lives } : undefined);
    ctx.runState = null;
    ctx.matchState = null;
    clearRunSnapshot();
    ctx.screen = 'title';
    ctx.syncAudioTrack();
    ctx.renderOverlay();
  };
}
