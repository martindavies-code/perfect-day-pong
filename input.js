import { ROOM } from './logic.js';
import { courtFrame } from './playtest.js';
import { createCameraProjector, unprojectScreenToPlaneZ } from './camera.js';

/**
 * Unified input handler: Mouse (pointer lock + fallback), Gamepad API, Keyboard.
 * Last-used input wins; exposes edge-triggered menu/action events and bat axes.
 */

export function createInputManager(canvas, getSettings, getCameraContext = null) {
  const keys = new Set();
  let lastInputMethod = 'mouse';
  let pointerLocked = false;
  let expectingPointerUnlock = false;
  let pointerNormX = 0; // [-1, 1] in fallback mode
  let pointerNormY = 0;
  let virtualMouseX = 0; // [-1, 1] accumulated in pointer-lock mode
  let virtualMouseY = 0;
  let mouseDeltaMoved = false;

  // Gamepad state
  let activePadIndex = null;
  let prevButtons = [];
  let padDisconnectedMidMatch = false;
  let stickNavLatchX = 0;
  let stickNavLatchY = 0;
  let previousPadX = 0;
  let previousPadY = 0;

  // Action edge queue
  const pendingActions = new Set();
  const listeners = {
    mute: [],
    pause: [],
    escape: [],
    confirm: [],
    back: [],
    nav: [],
    camera: [],
    padDisconnect: [],
    pointerLock: [],
    pointerUnlock: [],
    gesture: [],
  };

  function emit(type, payload) {
    for (const fn of listeners[type] || []) {
      fn(payload);
    }
  }

  function applyDeadzone(val, dz = 0.15) {
    const abs = Math.abs(val);
    if (abs <= dz) return 0;
    const norm = (abs - dz) / (1 - dz);
    // Smooth curve for precision near centre
    const curved = Math.pow(norm, 1.35);
    return Math.sign(val) * Math.min(1, curved);
  }

  function isFormControl(el) {
    const tag = el?.tagName;
    return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'OPTION' || tag === 'SUMMARY';
  }

  function onKeyDown(e) {
    emit('gesture');
    const code = e.code;
    const firstPress = !keys.has(code);
    keys.add(code);

    if (isFormControl(e.target) && code !== 'Escape') {
      return;
    }

    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(code)
    ) {
      e.preventDefault();
    }

    if (
      code.startsWith('Arrow') ||
      code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD'
    ) {
      lastInputMethod = 'keyboard';
    }

    if (!firstPress) return;

    if (code === 'KeyM') {
      emit('mute');
    } else if (code === 'KeyC') {
      emit('camera');
    } else if (code === 'Escape') {
      lastInputMethod = 'keyboard';
      emit('escape');
    } else if (code === 'KeyP') {
      lastInputMethod = 'keyboard';
      emit('pause');
    } else if (code === 'Enter' || code === 'Space') {
      lastInputMethod = 'keyboard';
      emit('confirm');
      pendingActions.add('confirm');
    } else if (code === 'ArrowUp' || code === 'KeyW') {
      emit('nav', 'up');
    } else if (code === 'ArrowDown' || code === 'KeyS') {
      emit('nav', 'down');
    } else if (code === 'ArrowLeft' || code === 'KeyA') {
      emit('nav', 'left');
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      emit('nav', 'right');
    }
  }

  function onKeyUp(e) {
    keys.delete(e.code);
  }

  // Layout is stable between resizes/scrolls. Do not force layout on every
  // high-frequency mouse event, especially immediately before a paddle hit.
  let canvasRect = canvas.getBoundingClientRect();
  let rectShiftTimer = 0;
  function refreshCanvasRect() { canvasRect = canvas.getBoundingClientRect(); }
  function refreshCanvasRectDelayed() {
    refreshCanvasRect();
    if (rectShiftTimer) clearTimeout(rectShiftTimer);
    rectShiftTimer = setTimeout(() => {
      rectShiftTimer = 0;
      refreshCanvasRect();
    }, 150);
  }
  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refreshCanvasRect) : null;
  resizeObserver?.observe(canvas);
  window.addEventListener('resize', refreshCanvasRect);
  window.addEventListener('scroll', refreshCanvasRect, true);
  window.addEventListener('orientationchange', refreshCanvasRectDelayed);
  document.addEventListener('fullscreenchange', refreshCanvasRectDelayed);
  window.screen?.orientation?.addEventListener?.('change', refreshCanvasRectDelayed);

  function pointerClientToNorm(clientX, clientY, sensitivityScale) {
    const rect = canvasRect;
    if (!(rect.width > 0 && rect.height > 0)) return null;
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const camCtx = getCameraContext?.();
    const pose = camCtx?.pose;
    if (pose && !pose.isAxialDefault) {
      const rw = camCtx.railWidth || 0;
      const proj = createCameraProjector(
        pose,
        { width: rect.width, height: rect.height, courtFrameFn: courtFrame, railLeft: rw, railRight: rw },
        ROOM
      );
      const world = unprojectScreenToPlaneZ(proj, sx, sy, ROOM.playerZ);
      return {
        nx: Math.max(-1, Math.min(1, (world.x / ROOM.halfW) * sensitivityScale)),
        ny: Math.max(-1, Math.min(1, (world.y / ROOM.halfH) * sensitivityScale)),
      };
    }
    const nx = (sx / rect.width) * 2 - 1;
    const ny = -((sy / rect.height) * 2 - 1);
    const cf = courtFrame(rect.width, rect.height);
    const fx = (cf.scaleX * ROOM.halfW) / (rect.width * 0.5);
    const fy = (cf.scaleY * ROOM.halfH) / (rect.height * 0.5);
    return {
      nx: Math.max(-1, Math.min(1, (nx / fx) * sensitivityScale)),
      ny: Math.max(-1, Math.min(1, (ny / fy) * sensitivityScale)),
    };
  }

  function onMouseMove(e) {
    if (recentTouch() || e.sourceCapabilities?.firesTouchEvents) return;
    lastInputMethod = 'mouse';
    mouseDeltaMoved = true;
    const sens = (getSettings?.().mouseSensitivity ?? 1.0);
    if (pointerLocked) {
      const scale = 0.0028 * sens;
      virtualMouseX = Math.max(-1, Math.min(1, virtualMouseX + e.movementX * scale));
      virtualMouseY = Math.max(-1, Math.min(1, virtualMouseY - e.movementY * scale));
    } else {
      const mapped = pointerClientToNorm(e.clientX, e.clientY, 0.95 + sens * 0.2);
      if (mapped) {
        pointerNormX = mapped.nx;
        pointerNormY = mapped.ny;
      }
    }
  }

  function onMouseDown(e) {
    if (recentTouch() || e.sourceCapabilities?.firesTouchEvents) return;
    emit('gesture');
    if (e.button === 0) {
      lastInputMethod = 'mouse';
      emit('confirm');
      pendingActions.add('confirm');
    }
  }

  // Touch: one finger drags the bat (absolute, like the mouse). A quick tap
  // serves / fires a timed strike; a second finger tapping while the first
  // drags also fires a timed strike. Compatibility mouse events that browsers
  // synthesise after touches are ignored so nothing fires twice.
  let lastTouchTime = -1e9;
  let touchPrimaryId = null;
  let touchDownTime = 0;
  let touchDownPoll = 0;
  let pollCount = 0;
  let touchDownX = 0;
  let touchDownY = 0;
  let touchMoved = false;
  const TOUCH_TAP_MS = 280;
  const TOUCH_TAP_SLOP = 14;
  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const eventMs = (e) => (typeof e?.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : nowMs());
  function recentTouch() { return nowMs() - lastTouchTime < 900; }
  function isTouchEvent(e) { return e.pointerType === 'touch'; }

  function touchToNorm(e) {
    const mapped = pointerClientToNorm(e.clientX, e.clientY, 1.0);
    if (mapped) {
      pointerNormX = mapped.nx;
      pointerNormY = mapped.ny;
    }
  }

  function onPointerDown(e) {
    if (!isTouchEvent(e)) return;
    lastTouchTime = nowMs();
    lastInputMethod = 'touch';
    emit('gesture');
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (touchPrimaryId === null) {
      touchPrimaryId = e.pointerId;
      touchDownTime = eventMs(e);
      touchDownPoll = pollCount;
      touchDownX = e.clientX;
      touchDownY = e.clientY;
      touchMoved = false;
      refreshCanvasRect();
      touchToNorm(e);
    } else {
      // Extra finger: immediate action tap (serve / timed strike).
      emit('confirm');
      pendingActions.add('confirm');
    }
  }

  function onPointerMove(e) {
    if (!isTouchEvent(e)) return;
    lastTouchTime = nowMs();
    if (e.pointerId !== touchPrimaryId) return;
    e.preventDefault();
    lastInputMethod = 'touch';
    if (Math.hypot(e.clientX - touchDownX, e.clientY - touchDownY) > TOUCH_TAP_SLOP) touchMoved = true;
    touchToNorm(e);
  }

  function onPointerUp(e) {
    if (!isTouchEvent(e)) return;
    lastTouchTime = nowMs();
    if (e.pointerId !== touchPrimaryId) return;
    touchPrimaryId = null;
    const quickTap = eventMs(e) - touchDownTime < TOUCH_TAP_MS || (pollCount - touchDownPoll) <= 1;
    if (e.type === 'pointerup' && !touchMoved && quickTap) {
      emit('confirm');
      pendingActions.add('confirm');
    }
  }

  function onPointerLockChange() {
    const wasLocked = pointerLocked;
    pointerLocked = document.pointerLockElement === canvas;
    if (pointerLocked) {
      expectingPointerUnlock = false;
      // Seed virtual cursor from current fallback norm
      virtualMouseX = pointerNormX;
      virtualMouseY = pointerNormY;
      emit('pointerLock', { locked: true });
    } else if (wasLocked) {
      const expected = expectingPointerUnlock;
      expectingPointerUnlock = false;
      emit('pointerLock', { locked: false, expected });
      if (!expected) {
        emit('pointerUnlock');
      }
    }
  }

  function onPointerLockError() {
    pointerLocked = false;
    expectingPointerUnlock = false;
    emit('pointerLock', { locked: false, error: true });
  }

  function onGamepadConnected() {
    // First-pressed pad wins (do not claim activePadIndex until a button/axis is pressed)
  }

  function onGamepadDisconnected(e) {
    if (e.gamepad.index === activePadIndex) {
      activePadIndex = null;
      prevButtons = [];
      stickNavLatchX = 0;
      stickNavLatchY = 0;
      previousPadX = 0;
      previousPadY = 0;
      padDisconnectedMidMatch = true;
      emit('padDisconnect');
    }
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', onPointerLockError);
  window.addEventListener('gamepadconnected', onGamepadConnected);
  window.addEventListener('gamepaddisconnected', onGamepadDisconnected);

  function requestPointerLock() {
    try {
      if (canvas.requestPointerLock && document.pointerLockElement !== canvas) {
        const res = canvas.requestPointerLock();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            pointerLocked = false;
            emit('pointerLock', { locked: false, error: true });
          });
        }
      }
    } catch {
      pointerLocked = false;
      emit('pointerLock', { locked: false, error: true });
    }
  }

  function exitPointerLock() {
    try {
      if (document.pointerLockElement === canvas && document.exitPointerLock) {
        expectingPointerUnlock = true;
        document.exitPointerLock();
      }
    } catch {
      expectingPointerUnlock = false;
    }
  }

  function pollGamepad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (!pads) return null;

    // If no active pad yet, or another pad has a fresh press when active is idle, pick first pressed
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p || !p.connected) continue;
      const anyBtn = p.buttons && p.buttons.some((b) => b && b.pressed);
      const anyAxis = p.axes && p.axes.some((a) => Math.abs(a) > 0.35);
      if (anyBtn || anyAxis) {
        if (activePadIndex === null) {
          activePadIndex = p.index;
          prevButtons = [];
        }
        break;
      }
    }

    const pad = activePadIndex !== null ? pads[activePadIndex] : null;
    if (!pad || !pad.connected) return null;

    const btns = pad.buttons || [];
    const pressedNow = btns.map((b) => Boolean(b && b.pressed));
    const justPressed = (idx) => Boolean(pressedNow[idx] && !prevButtons[idx]);

    const anyJustPressed = pressedNow.some((v, idx) => v && !prevButtons[idx]);
    if (anyJustPressed) {
      emit('gesture');
      lastInputMethod = 'gamepad';
    }

    // Standard mapping + fallback indices (0=A, 1=B, 9=Start, 4/5/6/7=bumpers/triggers)
    if (justPressed(0)) {
      emit('confirm');
      pendingActions.add('confirm');
    }
    if (justPressed(1)) {
      emit('back');
    }
    if (justPressed(9)) {
      emit('pause');
    }
    if (justPressed(3) || justPressed(5)) {
      emit('camera');
    }

    // D-pad up/down/left/right (12, 13, 14, 15) + Left stick (axes 0, 1)
    let ax = applyDeadzone(pad.axes?.[0] ?? 0);
    let ay = -applyDeadzone(pad.axes?.[1] ?? 0);

    if (pressedNow[14]) ax = -1;
    if (pressedNow[15]) ax = 1;
    if (pressedNow[12]) ay = 1;
    if (pressedNow[13]) ay = -1;

    // A held stick is not a fresh input event. Otherwise a connected pad can
    // steal control from every mouse sample and make the bat appear to stutter.
    const freshAxis = Math.abs(ax - previousPadX) > 0.08 || Math.abs(ay - previousPadY) > 0.08;
    if (freshAxis || (ax === 0 && ay === 0)) {
      previousPadX = ax;
      previousPadY = ay;
    }
    if (freshAxis && (ax !== 0 || ay !== 0) && !mouseDeltaMoved) {
      lastInputMethod = 'gamepad';
    }

    // Menu navigation edge triggers on d-pad and left stick
    const navUp = justPressed(12);
    const navDown = justPressed(13);
    const navLeft = justPressed(14);
    const navRight = justPressed(15);

    const sxRaw = pad.axes?.[0] ?? 0;
    const syRaw = pad.axes?.[1] ?? 0;
    const sxDir = sxRaw > 0.55 ? 1 : sxRaw < -0.55 ? -1 : 0;
    const syDir = syRaw > 0.55 ? 1 : syRaw < -0.55 ? -1 : 0;

    if (navUp || (syDir === -1 && stickNavLatchY !== -1)) emit('nav', 'up');
    if (navDown || (syDir === 1 && stickNavLatchY !== 1)) emit('nav', 'down');
    if (navLeft || (sxDir === -1 && stickNavLatchX !== -1)) emit('nav', 'left');
    if (navRight || (sxDir === 1 && stickNavLatchX !== 1)) emit('nav', 'right');
    stickNavLatchX = sxDir;
    stickNavLatchY = syDir;

    prevButtons = pressedNow;
    return { ax, ay, navUp, navDown, navLeft, navRight, id: pad.id };
  }

  function update(dt) {
    pollCount += 1;
    const padState = pollGamepad();

    let kx = 0;
    let ky = 0;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) kx -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) kx += 1;
    if (keys.has('ArrowUp') || keys.has('KeyW')) ky += 1;
    if (keys.has('ArrowDown') || keys.has('KeyS')) ky -= 1;

    const result = {
      method: lastInputMethod,
      pointerLocked,
      mode: 'velocity', // 'absolute' | 'velocity'
      targetNormX: 0,
      targetNormY: 0,
      velX: 0,
      velY: 0,
      padConnected: Boolean(padState),
      padId: padState?.id || null,
      padNav: padState
        ? { up: padState.navUp, down: padState.navDown, left: padState.navLeft, right: padState.navRight }
        : null,
      confirmPressed: pendingActions.has('confirm'),
    };
    pendingActions.clear();

    if (lastInputMethod === 'touch') {
      result.mode = 'absolute';
      result.targetNormX = pointerNormX;
      result.targetNormY = pointerNormY;
    } else if (lastInputMethod === 'mouse') {
      result.mode = 'absolute';
      result.targetNormX = pointerLocked ? virtualMouseX : pointerNormX;
      result.targetNormY = pointerLocked ? virtualMouseY : pointerNormY;
    } else if (lastInputMethod === 'gamepad' && padState) {
      result.mode = 'velocity';
      result.velX = padState.ax;
      result.velY = padState.ay;
    } else {
      result.mode = 'velocity';
      result.velX = kx;
      result.velY = ky;
    }

    // Sync virtual mouse when returning from non-mouse
    if (mouseDeltaMoved) {
      mouseDeltaMoved = false;
    }
    void dt;
    return result;
  }

  function on(type, fn) {
    if (!listeners[type]) listeners[type] = [];
    listeners[type].push(fn);
    return () => {
      listeners[type] = listeners[type].filter((f) => f !== fn);
    };
  }

  function setVirtualCursor(nx, ny) {
    virtualMouseX = Math.max(-1, Math.min(1, nx));
    virtualMouseY = Math.max(-1, Math.min(1, ny));
    pointerNormX = virtualMouseX;
    pointerNormY = virtualMouseY;
  }

  function destroy() {
    resizeObserver?.disconnect();
    if (rectShiftTimer) { clearTimeout(rectShiftTimer); rectShiftTimer = 0; }
    window.removeEventListener('resize', refreshCanvasRect);
    window.removeEventListener('scroll', refreshCanvasRect, true);
    window.removeEventListener('orientationchange', refreshCanvasRectDelayed);
    document.removeEventListener('fullscreenchange', refreshCanvasRectDelayed);
    window.screen?.orientation?.removeEventListener?.('change', refreshCanvasRectDelayed);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    canvas.removeEventListener('mousemove', onMouseMove);
    canvas.removeEventListener('mousedown', onMouseDown);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    document.removeEventListener('pointerlockchange', onPointerLockChange);
    document.removeEventListener('pointerlockerror', onPointerLockError);
    window.removeEventListener('gamepadconnected', onGamepadConnected);
    window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
  }

  return {
    update,
    on,
    requestPointerLock,
    exitPointerLock,
    setVirtualCursor,
    getLastInputMethod: () => lastInputMethod,
    isPointerLocked: () => pointerLocked,
    wasPadDisconnected: () => {
      const v = padDisconnectedMidMatch;
      padDisconnectedMidMatch = false;
      return v;
    },
    destroy,
  };
}
