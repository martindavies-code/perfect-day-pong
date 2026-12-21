import { createRenderer as createRenderer2D, setRenderSkin as setRenderSkin2D } from './renderer-2d.js';
import { createRendererThree, setRenderSkinThree } from './renderer-three.js';
import { DEFAULT_CAMERA, resolveCameraId } from './camera.js';
import { diagLog } from './diagnostics.js';

/**
 * Adaptive Thresholds for the 3D -> 2D Safety Valve:
 *   - Stage 1 (Bloom OFF): if average FPS stays below 42 FPS (>23.8 ms/frame)
 *     for 3 consecutive 1-second active-play windows, disable UnrealBloomPass.
 *   - Stage 2 (2D Fallback): if bloom is already OFF and average FPS still stays
 *     below 30 FPS (>33.3 ms/frame) for 4 consecutive 1-second active-play windows,
 *     dispose WebGL and transparently switch to Canvas 2D on a sibling overlay canvas.
 */
export const PERF_GUARD_THRESHOLDS = Object.freeze({
  bloomOffFps: 42,
  bloomOffSeconds: 3,
  fallback2dFps: 30,
  fallback2dSeconds: 4,
  warmupMs: 2000,
  maxValidDtMs: 250,
});

export function setRenderSkin(skin) {
  setRenderSkin2D(skin);
  setRenderSkinThree(skin);
}

function parseQueryFlags() {
  if (typeof window === 'undefined' || !window.location?.search) {
    return { mode: 'auto', bloom: true, perfGuard: true };
  }
  const params = new URLSearchParams(window.location.search);
  const rawMode = (params.get('renderer') || 'auto').toLowerCase();
  const mode = rawMode === '2d' ? '2d' : rawMode === '3d' ? '3d' : 'auto';
  const bloom = params.get('bloom') !== '0';
  const perfGuard = params.get('perfGuard') !== '0';
  return { mode, bloom, perfGuard };
}

export function createRenderer(canvas, options = {}) {
  const flags = parseQueryFlags();
  const requestedMode = options.mode || flags.mode;
  const requestedBloom = options.bloom !== undefined ? Boolean(options.bloom) : flags.bloom;
  const allowAdaptiveGuard = options.perfGuard !== undefined ? Boolean(options.perfGuard) : flags.perfGuard;

  let backend = '2d';
  let impl = null;
  let fallbackCanvas = null;
  let lastState = null;
  let initError = null;
  let downgradeReason = null;
  let cameraPreset = resolveCameraId(options.cameraPreset || DEFAULT_CAMERA);

  // Adaptive frame-time tracking state
  let perfStartMs = typeof performance !== 'undefined' ? performance.now() : 0;
  let lastRenderNowMs = 0;
  let bucketFrames = 0;
  let bucketDtMs = 0;
  let consecutiveSlowBloom = 0;
  let consecutiveSlow2d = 0;

  function resetPerfBuckets(nowMs = typeof performance !== 'undefined' ? performance.now() : 0) {
    perfStartMs = nowMs;
    lastRenderNowMs = 0;
    bucketFrames = 0;
    bucketDtMs = 0;
    consecutiveSlowBloom = 0;
    consecutiveSlow2d = 0;
  }

  function switchTo2DFallback(reason) {
    if (backend === '2d') return;
    downgradeReason = reason;
    const prevImpl = impl;
    if (prevImpl) {
      try { prevImpl.dispose?.(); } catch {}
    }

    // Never call getContext('2d') on a canvas that already owned a WebGL context;
    // mount a non-interactive 2D sibling canvas while keeping `canvas` in DOM for input.js.
    let targetCanvas = canvas;
    if (canvas.parentElement) {
      fallbackCanvas = document.createElement('canvas');
      fallbackCanvas.className = 'fallback-2d-canvas';
      fallbackCanvas.setAttribute('aria-hidden', 'true');
      fallbackCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
      canvas.parentElement.insertBefore(fallbackCanvas, canvas.nextSibling);
      canvas.style.opacity = '0';
      targetCanvas = fallbackCanvas;
    }

    impl = createRenderer2D(targetCanvas, { cameraPreset });
    backend = '2d';
    impl.setCameraPreset?.(cameraPreset);
    impl.resize();
    if (lastState) impl.renderMatch(lastState);
    diagLog('renderer', reason);
  }

  if (requestedMode !== '2d') {
    try {
      impl = createRendererThree(canvas, {
        bloom: requestedBloom,
        cameraConfig: options.cameraConfig,
        cameraPreset,
        onContextLost: () => {
          diagLog('renderer', 'WebGL context lost');
        },
      });
      backend = 'three';
    } catch (err) {
      initError = err?.message || String(err);
      diagLog('renderer', 'WebGL unavailable, falling back to 2D', { reason: initError });
      impl = createRenderer2D(canvas, { cameraPreset });
      backend = '2d';
    }
  } else {
    impl = createRenderer2D(canvas, { cameraPreset });
    backend = '2d';
  }

  function evaluateFrameTime(dtMs, stateForPhase = lastState, bypassWarmup = false) {
    if (backend !== 'three' || !allowAdaptiveGuard) return;
    if (dtMs <= 0 || dtMs > PERF_GUARD_THRESHOLDS.maxValidDtMs) return;
    if (!stateForPhase || stateForPhase.phase === 'paused') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (!bypassWarmup && now - perfStartMs < PERF_GUARD_THRESHOLDS.warmupMs) return;

    bucketFrames += 1;
    bucketDtMs += dtMs;
    if (bucketDtMs < 1000) return;

    const avgFps = (bucketFrames * 1000) / bucketDtMs;
    bucketFrames = 0;
    bucketDtMs = 0;

    if (impl.isBloomEnabled()) {
      if (avgFps < PERF_GUARD_THRESHOLDS.bloomOffFps) {
        consecutiveSlowBloom += 1;
        if (consecutiveSlowBloom >= PERF_GUARD_THRESHOLDS.bloomOffSeconds) {
          impl.setBloomEnabled(false);
          diagLog('renderer', `Adaptive perf guard: bloom disabled (sustained ${avgFps.toFixed(1)} FPS < ${PERF_GUARD_THRESHOLDS.bloomOffFps})`);
          resetPerfBuckets(now);
        }
      } else {
        consecutiveSlowBloom = 0;
      }
      return;
    }

    // Stage 2: bloom is already off -> fall back to Canvas 2D unless ?renderer=3d locks 3D
    if (requestedMode === '3d') return;
    if (avgFps < PERF_GUARD_THRESHOLDS.fallback2dFps) {
      consecutiveSlow2d += 1;
      if (consecutiveSlow2d >= PERF_GUARD_THRESHOLDS.fallback2dSeconds) {
        switchTo2DFallback(`Adaptive perf guard: switched to 2D fallback (sustained ${avgFps.toFixed(1)} FPS < ${PERF_GUARD_THRESHOLDS.fallback2dFps})`);
      }
    } else {
      consecutiveSlow2d = 0;
    }
  }

  function resize() {
    resetPerfBuckets();
    impl?.resize();
  }

  function renderMatch(state) {
    lastState = state;
    if (typeof performance !== 'undefined') {
      const now = performance.now();
      if (lastRenderNowMs > 0) {
        evaluateFrameTime(now - lastRenderNowMs, state, false);
      }
      lastRenderNowMs = now;
    }
    impl?.renderMatch(state);
  }

  function dispose() {
    impl?.dispose?.();
    if (fallbackCanvas) {
      fallbackCanvas.remove();
      fallbackCanvas = null;
      canvas.style.opacity = '';
    }
  }

  const wrapper = {
    resize,
    renderMatch,
    getSize: () => impl.getSize(),
    dispose,
    getBackend: () => backend,
    isBloomEnabled: () => (backend === 'three' ? impl.isBloomEnabled() : false),
    setBloomEnabled: (v) => {
      if (backend === 'three') {
        resetPerfBuckets();
        impl.setBloomEnabled(v);
      }
    },
    getCameraConfig: () => (backend === 'three' ? impl.getCameraConfig() : null),
    setCameraConfig: (cfg) => (backend === 'three' ? impl.setCameraConfig(cfg) : null),
    getCameraPreset: () => cameraPreset,
    setCameraPreset: (id) => {
      cameraPreset = resolveCameraId(id);
      impl?.setCameraPreset?.(cameraPreset);
      return cameraPreset;
    },
    getStats: () => ({
      ...(backend === 'three' ? impl.getStats() : { backend: '2d', bloomEnabled: false, cameraPreset }),
      initError,
      downgradeReason,
      thresholds: PERF_GUARD_THRESHOLDS,
    }),
    _perfFeedFrame: (dtMs) => evaluateFrameTime(dtMs, lastState || { phase: 'rally' }, true),
  };

  if (typeof window !== 'undefined') {
    window.__pdpRenderer = wrapper;
  }

  return wrapper;
}
