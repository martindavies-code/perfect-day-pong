import { PERFECT_DAY_MOTIF } from './perfectday.js';
import { createScoreAnnouncer } from './announcer.js';
import { createCommentary } from './commentary.js';
import { startAcronymRotation } from './acronyms.js';
import { hydratePixelIcons } from './pixel-icons.js';
hydratePixelIcons();
import { ROOM, resolveCameraId, nextCameraId, stepCameraPose } from './logic.js';
import { loadLocalSave } from './storage.js';
import { createCloudManager } from './cloud.js';
import { pickInterstitialCard } from './content.js';
import { createInputManager } from './input.js';
import { initDiagnostics } from './diagnostics.js';
import { createAudioEngine } from './audio.js';
import { createRenderer } from './renderer.js';
import { queryHudElements, createHudController } from './hud.js';
import { bindRouteMediaQuery } from './guide-widgets.js';
import { getEffectiveSaveDoc, persistSettingsChange } from './cloud-save-ui.js';
import { createOverlayManager } from './overlay-nav.js';
import { createMatchLoop } from './match-loop.js';
import { wireControls } from './controls-wiring.js';
import { REDUCED_MOTION } from './ui-helpers.js';

const els = queryHudElements();
const { canvas, overlay } = els;
startAcronymRotation(els.acronymBlocks);

const initialLoad = loadLocalSave();
let saveDoc = initialLoad.save;
let cameraPose = stepCameraPose(saveDoc.settings.camera, null, { reducedMotion: REDUCED_MOTION });
let cameraToastTimer = 0;

function getRailWidth() {
  const hud = els.hudOverlay;
  if (!hud || hud.dataset.hudLayout !== 'rail') return 0;
  return parseFloat(hud.style.getPropertyValue('--rail-w')) || 0;
}

const renderer = createRenderer(canvas, { cameraPreset: saveDoc.settings.camera });
const input = createInputManager(
  canvas,
  () => saveDoc.settings,
  () => ({ pose: cameraPose, railWidth: getRailWidth() })
);
const audio = createAudioEngine(() => saveDoc.settings);
audio.setMotif(PERFECT_DAY_MOTIF);
audio.setCameraListener(cameraPose);

const cloud = createCloudManager();
const scoreAnnouncer = createScoreAnnouncer(() => saveDoc.settings, () => audio.isMuted());
const commentary = createCommentary({ now: () => performance.now() / 1000 });

// Screens: 'title' | 'upgrades' | 'choose_opponent' | 'playing' | 'paused' | 'choose_pickup' | 'match_lost_life' | 'run_end' | 'settings' | 'conflict'
let screen = 'title';
let prevScreenBeforeSettings = 'title';
let runState = null;
let matchState = null;
let lastRunSummary = null;
let cloudNotice = '';
let pendingConflict = null;
let resetConfirmPending = false;
let saveNotice = '';
let shopNotice = '';
let lastInterstitial = pickInterstitialCard(Math.random);
let charterReviewBanner = '';
let prevActSeen = 1;
let choiceLocked = false;
let newlyUnlockedPatterns = [];

function hideCameraToast() {
  if (cameraToastTimer) { clearTimeout(cameraToastTimer); cameraToastTimer = 0; }
  const toast = els.cameraToast;
  if (toast) {
    toast.classList.remove('show');
    toast.hidden = true;
  }
}

function showCameraToast(pose) {
  const toast = els.cameraToast;
  if (!toast || screen !== 'playing') return;
  toast.textContent = pose.name.toUpperCase();
  toast.hidden = false;
  void toast.offsetWidth;
  toast.classList.add('show');
  if (cameraToastTimer) clearTimeout(cameraToastTimer);
  cameraToastTimer = setTimeout(() => {
    cameraToastTimer = 0;
    toast.classList.remove('show');
    toast.hidden = true;
  }, 1700);
}

function syncCameraPickerDom(id) {
  if (!overlay) return;
  for (const b of overlay.querySelectorAll('.camera-btn')) {
    const isSel = b.dataset.camera === id;
    b.classList.toggle('active', isSel);
    b.setAttribute('aria-pressed', String(isSel));
    const meta = b.querySelector('.camera-meta');
    if (meta) meta.textContent = isSel ? 'ON AIR' : 'STANDBY';
  }
}

function selectCamera(id, { announce = true } = {}) {
  const nextId = resolveCameraId(id);
  saveDoc.settings.camera = nextId;
  const rm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)').matches : REDUCED_MOTION;
  cameraPose = stepCameraPose(nextId, null, { reducedMotion: rm });
  renderer.setCameraPreset?.(nextId);
  audio.setCameraListener?.(cameraPose);
  audio.playCameraCut?.();
  persistSettingsChange(ctx);
  syncCameraPickerDom(nextId);
  if (announce && screen === 'playing') {
    showCameraToast(cameraPose);
  }
  updateHud();
  return nextId;
}

function cycleCamera() {
  return selectCamera(nextCameraId(saveDoc.settings.camera, 1), { announce: true });
}

const ctx = {
  ROOM,
  get screen() { return screen; },
  set screen(v) {
    screen = v;
    if (v !== 'playing') hideCameraToast();
  },
  get prevScreenBeforeSettings() { return prevScreenBeforeSettings; },
  set prevScreenBeforeSettings(v) { prevScreenBeforeSettings = v; },
  get runState() { return runState; },
  set runState(v) { runState = v; },
  get matchState() { return matchState; },
  set matchState(v) { matchState = v; },
  get saveDoc() { return saveDoc; },
  set saveDoc(v) { saveDoc = v; },
  get cameraPose() { return cameraPose; },
  set cameraPose(v) { cameraPose = v; },
  get lastRunSummary() { return lastRunSummary; },
  set lastRunSummary(v) { lastRunSummary = v; },
  get cloudNotice() { return cloudNotice; },
  set cloudNotice(v) { cloudNotice = v; },
  get pendingConflict() { return pendingConflict; },
  set pendingConflict(v) { pendingConflict = v; },
  get resetConfirmPending() { return resetConfirmPending; },
  set resetConfirmPending(v) { resetConfirmPending = v; },
  get saveNotice() { return saveNotice; },
  set saveNotice(v) { saveNotice = v; },
  get shopNotice() { return shopNotice; },
  set shopNotice(v) { shopNotice = v; },
  get lastInterstitial() { return lastInterstitial; },
  set lastInterstitial(v) { lastInterstitial = v; },
  get charterReviewBanner() { return charterReviewBanner; },
  set charterReviewBanner(v) { charterReviewBanner = v; },
  get prevActSeen() { return prevActSeen; },
  set prevActSeen(v) { prevActSeen = v; },
  get choiceLocked() { return choiceLocked; },
  set choiceLocked(v) { choiceLocked = v; },
  get newlyUnlockedPatterns() { return newlyUnlockedPatterns; },
  set newlyUnlockedPatterns(v) { newlyUnlockedPatterns = v; },
  audio,
  input,
  cloud,
  renderer,
  scoreAnnouncer,
  commentary,
  overlay,
  getRailWidth,
  selectCamera,
  cycleCamera,
  hideCameraToast,
  getEffectiveSaveDoc: () => getEffectiveSaveDoc(ctx),
  renderOverlay: () => renderOverlay(),
  updateHud: () => updateHud(),
  startNewRun: () => matchLoop.startNewRun(),
  resumeSavedRun: () => matchLoop.resumeSavedRun(),
  beginCurrentMatch: () => matchLoop.beginCurrentMatch(),
  resumeMatch: (via) => matchLoop.resumeMatch(via),
  closeSettings: () => matchLoop.closeSettings(),
  flushMatchTelemetry: (outcome) => matchLoop.flushMatchTelemetry(outcome),
  syncAudioTrack: () => matchLoop.syncAudioTrack(),
};

const { syncHudLayout, updateHud, setHudText } = createHudController(ctx, els);
const overlayMgr = createOverlayManager(ctx, overlay);
function renderOverlay() {
  return overlayMgr.renderOverlay();
}
bindRouteMediaQuery(ctx, overlay);

const matchLoop = createMatchLoop(ctx, els, { syncHudLayout, updateHud, setHudText });
wireControls(ctx, els, { overlayMgr, matchLoop, syncHudLayout, updateHud });

initDiagnostics();
syncHudLayout();
renderOverlay();
requestAnimationFrame(matchLoop.frame);
