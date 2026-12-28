import {
  ROOM,
  getTempoByIndex,
  timedStrikeClick,
  isOnFire,
  applyLateBoost,
  TIMED_STRIKE_BOOST,
  ON_FIRE_BOOST,
} from './logic.js';
import { diagLog, setDiagEnv } from './diagnostics.js';
import { REDUCED_MOTION } from './ui-helpers.js';

export function wireControls(ctx, els, { overlayMgr, matchLoop, syncHudLayout, updateHud }) {
  const { input, audio, renderer, scoreAnnouncer } = ctx;
  const { btnCamera, btnMute, lblFullscreen, btnSettings, btnPause, btnReap, btnFullscreen } = els;
  let lastPointerUnlockPauseAt = 0;
  let userExitedFullscreen = false;
  let viewportShiftTimer = 0;

  const isMobileTouchDevice = () => {
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const touchActive = input.getLastInputMethod() === 'touch';
    const minSide = Math.min(window.screen?.width || window.innerWidth, window.screen?.height || window.innerHeight);
    return (coarse || touchActive) && minSide <= 900;
  };

  async function requestMobileFullscreen({ force = false } = {}) {
    if (!document.fullscreenEnabled || !document.documentElement?.requestFullscreen) return;
    if (!force && (!isMobileTouchDevice() || userExitedFullscreen)) return;
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      }
      try { await window.screen.orientation?.lock?.('landscape'); } catch { /* not supported or not allowed */ }
    } catch { /* browser refused; stay windowed */ }
  }
  ctx.requestMobileFullscreen = requestMobileFullscreen;

  function syncViewportLayout() {
    renderer.resize();
    syncHudLayout();
    setDiagEnv({
      ua: typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
      viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 },
      coarsePointer: typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)').matches : false,
      reducedMotion: REDUCED_MOTION,
      fullscreenEnabled: Boolean(document.fullscreenEnabled),
    });
  }

  function handleViewportShift() {
    syncViewportLayout();
    if (viewportShiftTimer) clearTimeout(viewportShiftTimer);
    viewportShiftTimer = setTimeout(() => {
      viewportShiftTimer = 0;
      syncViewportLayout();
    }, 150);
  }

  input.on('gesture', () => { audio.unlockFromGesture(); });
  input.on('camera', () => {
    if (ctx.screen === 'playing' || ctx.screen === 'paused') {
      audio.unlockFromGesture();
      ctx.cycleCamera?.();
    }
  });
  input.on('mute', () => {
    audio.toggleMute();
    scoreAnnouncer.cancel();
    updateHud();
  });
  input.on('pause', () => {
    if (ctx.screen === 'playing') {
      matchLoop.pauseMatch('key_or_pad');
    } else if (ctx.screen === 'paused') {
      matchLoop.resumeMatch('key_or_pad');
    }
  });
  input.on('escape', () => {
    if (Date.now() - lastPointerUnlockPauseAt < 180) return;
    if (ctx.screen === 'playing') {
      matchLoop.pauseMatch('escape');
    } else if (ctx.screen === 'paused') {
      matchLoop.resumeMatch('escape');
    } else if (ctx.screen === 'settings') {
      matchLoop.closeSettings();
    } else if (ctx.screen === 'upgrades') {
      matchLoop.closeUpgrades();
    }
  });
  input.on('pointerUnlock', () => {
    if (ctx.screen === 'playing') {
      lastPointerUnlockPauseAt = Date.now();
      if (ctx.matchState?.telemetry) ctx.matchState.telemetry.pointerLock.unlockedMidPlay += 1;
      matchLoop.pauseMatch('pointer_unlock');
    }
  });
  input.on('pointerLock', (ev) => {
    if (ev?.locked && ctx.matchState?.telemetry) {
      ctx.matchState.telemetry.pointerLock.acquired += 1;
    }
  });
  input.on('padDisconnect', () => {
    if (ctx.screen === 'playing') {
      matchLoop.pauseMatch('pad_disconnect');
    }
  });
  input.on('nav', (dir) => {
    if (ctx.screen !== 'playing') {
      overlayMgr.moveOverlayFocus(dir);
    }
  });
  input.on('back', () => {
    if (ctx.screen === 'settings') {
      matchLoop.closeSettings();
    } else if (ctx.screen === 'upgrades') {
      matchLoop.closeUpgrades();
    } else if (ctx.screen === 'paused') {
      matchLoop.resumeMatch('pad_b');
    }
  });
  input.on('gesture', () => scoreAnnouncer.unlock());

  const onConfirm = () => {
    if (ctx.screen !== 'playing') {
      // Only trigger via keyboard/gamepad confirm; mouse clicks already fire button onclick directly
      if (input.getLastInputMethod() !== 'mouse' && input.getLastInputMethod() !== 'touch') {
        overlayMgr.activateOverlayFocus();
      }
      return;
    }
    if (input.getLastInputMethod() === 'touch' && !document.fullscreenElement) {
      void requestMobileFullscreen();
    }
    const m = ctx.matchState;
    if (m) {
      if (m.stickyTimer > 0) {
        matchLoop.releaseStickyBall(m);
      } else if (m.phase === 'awaiting_serve') {
        matchLoop.launchServe();
      } else if (m.phase === 'rally') {
        // Optional timed-strike click: judged against ball contact, never the
        // music. A click with no contact inside the window is mistimed and
        // costs the streak, never the return.
        const prevContactAt = m.timed.lastContactAt;
        if (m.telemetry) m.telemetry.timed.rallyClicks += 1;
        const timedOpts = { windowSec: m.reapWindow, fireDurationSec: m.fireDuration };
        const res = timedStrikeClick(m.timed, m.elapsed, timedOpts);
        if (res.timed) {
          const tel = m.telemetry;
          if (tel && res.late && prevContactAt !== null) {
            tel.timed.lateHits += 1;
            if (tel.timed.deltasMs.length < 40) {
              tel.timed.deltasMs.push(Math.round((m.elapsed - prevContactAt) * 1000));
            }
          }
          m.onFire = isOnFire(m.timed, m.elapsed);
          if (res.firedUp) {
            matchLoop.handleOnFireActivation(m);
          } else {
            m.announcer = 'Reap! Faster return!';
          }
          matchLoop.triggerReapFeedback(m, m.ball.x, m.ball.y, ROOM.playerZ, res);
          if (res.late) {
            // Accepted late click: the contact already happened, so boost the
            // outgoing ball now (clamped, once per contact - the helper refuses
            // anything not currently flying away from the player).
            const tempo = getTempoByIndex(m.tempoIndex);
            applyLateBoost(m.ball, isOnFire(m.timed, m.elapsed) ? ON_FIRE_BOOST : TIMED_STRIKE_BOOST, 28 * tempo.speedScale * (m.warmup?.ballSpeedScale || 1));
          }
        }
      }
      if (input.getLastInputMethod() === 'mouse') {
        if (!input.isPointerLocked() && m.telemetry) {
          m.telemetry.pointerLock.attempts += 1;
        }
        input.requestPointerLock();
      }
    }
  };
  input.on('confirm', onConfirm);

  // On-screen REAP button for touch: lets the thumb that is not dragging the bat
  // fire a Reap. It only fires the same confirm action a second finger would.
  if (btnReap) {
    btnReap.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (ctx.screen === 'playing') onConfirm();
    });
    btnReap.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // Fullscreen: only offered where the browser supports it (Android Chrome,
  // desktop). iPhone Safari has no page fullscreen; there, Add to Home Screen
  // (see manifest) is the way to lose the browser bars.
  if (btnFullscreen && document.fullscreenEnabled && document.documentElement.requestFullscreen) {
    btnFullscreen.hidden = false;
    const syncFs = () => {
      const isFull = Boolean(document.fullscreenElement);
      if (lblFullscreen) lblFullscreen.textContent = isFull ? 'Exit full' : 'Fullscreen';
      btnFullscreen.setAttribute('aria-label', isFull ? 'Exit fullscreen' : 'Toggle fullscreen');
    };
    document.addEventListener('fullscreenchange', syncFs);
    btnFullscreen.onclick = async () => {
      audio.unlockFromGesture();
      try {
        if (document.fullscreenElement) {
          userExitedFullscreen = true;
          try { window.screen.orientation?.unlock?.(); } catch { /* not supported */ }
          await document.exitFullscreen();
        } else {
          userExitedFullscreen = false;
          await requestMobileFullscreen({ force: true });
        }
      } catch { /* browser refused; stay windowed */ }
    };
  }

  if (btnCamera) {
    btnCamera.onclick = () => {
      audio.unlockFromGesture();
      ctx.cycleCamera?.();
    };
  }
  if (btnMute) {
    btnMute.onclick = () => {
      audio.unlockFromGesture();
      audio.toggleMute();
      scoreAnnouncer.cancel();
      updateHud();
    };
  }
  if (btnSettings) {
    btnSettings.onclick = () => {
      if (ctx.screen !== 'settings') {
        ctx.prevScreenBeforeSettings = ctx.screen;
        ctx.resetConfirmPending = false;
        ctx.saveNotice = '';
        ctx.screen = 'settings';
        input.exitPointerLock();
        matchLoop.syncAudioTrack();
        ctx.renderOverlay();
      }
    };
  }
  if (btnPause) {
    btnPause.onclick = () => {
      if (ctx.screen === 'playing') {
        matchLoop.pauseMatch('button');
      } else if (ctx.screen === 'paused') {
        matchLoop.resumeMatch('button');
      }
    };
  }

  window.addEventListener('resize', syncViewportLayout);
  window.addEventListener('orientationchange', handleViewportShift);
  document.addEventListener('fullscreenchange', handleViewportShift);
  window.screen?.orientation?.addEventListener?.('change', handleViewportShift);
  window.addEventListener('pagehide', () => matchLoop.flushMatchTelemetry('abandoned'));
  // Tab hidden mid-match: pause so the ball isn't live when the player comes back.
  document.addEventListener('visibilitychange', () => { if (document.hidden) matchLoop.pauseMatch('hidden'); });
}
