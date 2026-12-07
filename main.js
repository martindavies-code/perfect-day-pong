import { PERFECT_DAY_MOTIF } from './perfectday.js';
import { createScoreAnnouncer } from './announcer.js';
import { createCommentary } from './commentary.js';
import { startAcronymRotation } from './acronyms.js';
import { hydratePixelIcons } from './pixel-icons.js';
hydratePixelIcons();
import { ROOM } from './logic.js';
import { loadLocalSave } from './storage.js';
import { createCloudManager } from './cloud.js';
import { pickInterstitialCard } from './content.js';
import { createInputManager } from './input.js';
import { initDiagnostics } from './diagnostics.js';
import { createAudioEngine } from './audio.js';
import { createRenderer } from './renderer.js';
import { queryHudElements, createHudController } from './hud.js';
import { bindRouteMediaQuery } from './guide-widgets.js';
import { getEffectiveSaveDoc } from './cloud-save-ui.js';
import { createOverlayManager } from './overlay-nav.js';
import { createMatchLoop } from './match-loop.js';
import { wireControls } from './controls-wiring.js';

const els = queryHudElements();
const { canvas, overlay } = els;
startAcronymRotation(els.acronymBlocks);

const initialLoad = loadLocalSave();
let saveDoc = initialLoad.save;

const renderer = createRenderer(canvas);
const input = createInputManager(canvas, () => saveDoc.settings);
const audio = createAudioEngine(() => saveDoc.settings);
audio.setMotif(PERFECT_DAY_MOTIF);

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

const ctx = {
  ROOM,
  get screen() { return screen; },
  set screen(v) { screen = v; },
  get prevScreenBeforeSettings() { return prevScreenBeforeSettings; },
  set prevScreenBeforeSettings(v) { prevScreenBeforeSettings = v; },
  get runState() { return runState; },
  set runState(v) { runState = v; },
  get matchState() { return matchState; },
  set matchState(v) { matchState = v; },
  get saveDoc() { return saveDoc; },
  set saveDoc(v) { saveDoc = v; },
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
