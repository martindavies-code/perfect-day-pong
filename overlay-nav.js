import { stopTitleClock } from './guide-widgets.js';
import { applySkin, renderConflictOverlay } from './cloud-save-ui.js';
import {
  renderTitleScreen,
  renderUpgradesScreen,
  renderSettingsScreen,
} from './screens-menu.js';
import {
  renderChooseOpponentScreen,
  renderChoosePickupScreen,
  renderMatchLostLifeScreen,
  renderRunEndScreen,
  renderPausedScreen,
} from './screens-run.js';

export function createOverlayManager(ctx, overlay) {
  let overlayFocusIdx = 0;
  let lastOverlayScreen = null;
  // On pick screens nothing is highlighted until keyboard/gamepad navigation starts.
  let overlayNavActive = false;

  function getOverlayButtons() {
    return overlay ? Array.from(overlay.querySelectorAll('button:not([disabled])')) : [];
  }

  function isPickScreen() {
    return ctx.screen === 'choose_opponent' || ctx.screen === 'choose_pickup';
  }

  function syncOverlayFocus() {
    const btns = getOverlayButtons();
    const show = !isPickScreen() || overlayNavActive;
    btns.forEach((b, i) => b.classList.toggle('pad-focus', show && i === overlayFocusIdx));
  }

  function moveOverlayFocus(dir) {
    if (ctx.screen === 'playing') return;
    const btns = getOverlayButtons();
    if (btns.length === 0) return;
    if (isPickScreen() && !overlayNavActive) {
      // First direction press only starts the highlight at the first card.
      overlayNavActive = true;
      overlayFocusIdx = 0;
      syncOverlayFocus();
      btns[0]?.focus();
      return;
    }
    const delta = (dir === 'down' || dir === 'right') ? 1 : -1;
    overlayFocusIdx = (overlayFocusIdx + delta + btns.length) % btns.length;
    syncOverlayFocus();
    btns[overlayFocusIdx]?.focus();
  }

  function activateOverlayFocus() {
    const active = document.activeElement;
    if (active && active !== document.body && active.tagName === 'BUTTON' && !active.disabled && (overlay.contains(active) || active.closest?.('#topbar'))) {
      active.click();
      return;
    }
    if (isPickScreen() && !overlayNavActive) { moveOverlayFocus('down'); return; }
    const btns = getOverlayButtons();
    const target = btns[overlayFocusIdx] || btns[0];
    target?.click();
  }

  overlay?.addEventListener('focusin', (e) => {
    const btn = e.target?.closest?.('button:not([disabled])');
    if (!btn) return;
    const idx = getOverlayButtons().indexOf(btn);
    if (idx !== -1) {
      overlayFocusIdx = idx;
      syncOverlayFocus();
    }
  });

  function renderOverlay() {
    applySkin(ctx);
    stopTitleClock();
    if (!overlay) return;
    const resetOverlayScroll = overlay.classList.contains('hidden') || lastOverlayScreen !== ctx.screen;
    if (lastOverlayScreen !== ctx.screen) overlayNavActive = false;
    lastOverlayScreen = ctx.screen;
    // Do not cut off the end-of-match call and commentary when the next screen appears.
    if (['paused', 'settings', 'conflict'].includes(ctx.screen)) ctx.scoreAnnouncer.cancel();
    ctx.updateHud();
    ctx.choiceLocked = false;
    document.body.classList.toggle('in-match', ctx.screen === 'playing');
    if (ctx.screen === 'playing') {
      overlay.classList.add('hidden');
      return;
    }
    overlay.classList.remove('hidden');
    overlayFocusIdx = 0;

    if (ctx.screen === 'title') {
      renderTitleScreen(ctx, overlay);
    } else if (ctx.screen === 'upgrades') {
      renderUpgradesScreen(ctx, overlay);
    } else if (ctx.screen === 'choose_opponent' && ctx.runState) {
      renderChooseOpponentScreen(ctx, overlay);
    } else if (ctx.screen === 'choose_pickup' && ctx.runState) {
      renderChoosePickupScreen(ctx, overlay);
    } else if (ctx.screen === 'match_lost_life' && ctx.runState) {
      renderMatchLostLifeScreen(ctx, overlay);
    } else if (ctx.screen === 'run_end' && ctx.lastRunSummary) {
      renderRunEndScreen(ctx, overlay);
    } else if (ctx.screen === 'paused') {
      renderPausedScreen(ctx, overlay);
    } else if (ctx.screen === 'conflict' && ctx.pendingConflict) {
      renderConflictOverlay(ctx, overlay);
    } else if (ctx.screen === 'settings') {
      renderSettingsScreen(ctx, overlay);
    }
    if (resetOverlayScroll && !isPickScreen()) {
      const primaryIdx = getOverlayButtons().findIndex((b) => b.classList.contains('primary'));
      if (primaryIdx !== -1) overlayFocusIdx = primaryIdx;
    }
    syncOverlayFocus();
    // Reset only on a screen transition, not on same-screen feedback refreshes.
    if (resetOverlayScroll) overlay.scrollTop = 0;
  }

  return {
    renderOverlay,
    moveOverlayFocus,
    activateOverlayFocus,
  };
}
