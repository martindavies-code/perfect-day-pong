import {
  ACTS,
  SKINS,
  isRebrandUnlocked,
  resolveSkin,
} from './logic.js';
import {
  saveLocalSave,
  exportSaveJson,
  saveRunSnapshot,
  clearRunSnapshot,
} from './storage.js';
import { diagLog } from './diagnostics.js';
import { setRenderSkin } from './renderer.js';
import { setRouteSkin } from './route-map.js';
import {
  createBallOrientation,
  stepBallOrientation,
  quatToMat3,
  drawPatternedBall,
  resolveActiveBallPattern,
} from './ball-patterns.js';
import { esc, REDUCED_MOTION } from './ui-helpers.js';

export const PREVIEW_SPIN_BALL = { omegaX: -4.2, omegaY: 7.5, omegaZ: 1.1 };
const settingsPreviewQuat = createBallOrientation();
const settingsPreviewMat3 = new Float32Array(9);

let saveFailureLogged = false;
export function persistSave(ctx) {
  if (!saveLocalSave(ctx.saveDoc) && !saveFailureLogged) {
    saveFailureLogged = true;
    diagLog('storage', 'save-failed', { note: 'localStorage full or blocked; progress may not persist' });
  }
}

export function persistSettingsChange(ctx) {
  ctx.saveDoc.revision += 1;
  ctx.saveDoc.updatedAt = new Date().toISOString();
  persistSave(ctx);
  ctx.cloud.scheduleDebouncedSync(() => ctx.saveDoc, (res) => handleCloudSyncResult(ctx, res));
}

// Persist the in-progress run at match boundaries so a refresh can resume it.
export function persistRunSnapshot(ctx) {
  const r = ctx.runState;
  if (r && ['choose_opponent', 'playing', 'choose_pickup'].includes(r.status)) {
    saveRunSnapshot(r);
  } else {
    clearRunSnapshot();
  }
}

export function getEffectiveSaveDoc(ctx) {
  const { runState, matchState, saveDoc } = ctx;
  const uncommWins = runState ? Math.max(0, (runState.matchesWon || 0) - (runState.committedMatchesWon || 0)) : 0;
  const uncommPts = runState ? Math.max(0, (runState.pointsScored || 0) - (runState.committedPointsScored || 0)) : 0;
  const uncommLou = (runState && runState.beatLouReed && !runState.committedLouReedWin) ? 1 : 0;
  const livePts = (matchState && matchState.phase !== 'done') ? (matchState.score?.playerPoints || 0) : 0;
  if (!uncommWins && !uncommPts && !uncommLou && !livePts) return saveDoc;
  return {
    ...saveDoc,
    stats: {
      ...saveDoc.stats,
      matchesWon: (saveDoc.stats.matchesWon || 0) + uncommWins,
      pointsScored: (saveDoc.stats.pointsScored || 0) + uncommPts + livePts,
      louReedWins: (saveDoc.stats.louReedWins || 0) + uncommLou,
    },
  };
}

export function triggerDownload(filename, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function handleCloudSyncResult(ctx, res) {
  if (!res) return;
  if (res.action === 'conflict') {
    ctx.pendingConflict = res;
    ctx.screen = 'conflict';
    ctx.renderOverlay();
  } else if (res.action === 'pulled' && res.remoteSave) {
    ctx.saveDoc = res.remoteSave;
    persistSave(ctx);
    ctx.audio.applyVolumes();
    ctx.cloudNotice = 'Synced latest cloud save.';
    ctx.renderOverlay();
  } else if (res.action === 'uploaded' || res.action === 'uploaded_initial') {
    ctx.cloudNotice = 'Cloud save updated.';
  } else if (res.action === 'auth_expired' || res.action === 'error') {
    ctx.cloudNotice = res.message || 'Cloud sync unavailable; playing locally.';
  }
}

export function renderCloudBlockHtml(ctx) {
  const { cloud, cloudNotice } = ctx;
  if (!cloud.isConfigured()) {
    return `
      <div class="cloud-row">
        <span class="cloud-status">Google Cloud Save: <strong>Cloud save not set up yet</strong> (local save active)</span>
        <button id="btn-cloud-disabled" type="button" disabled>Cloud save not set up yet</button>
      </div>
    `;
  }
  if (!cloud.isSignedIn()) {
    return `
      <div class="cloud-row">
        <span class="cloud-status">${cloudNotice ? esc(cloudNotice) : 'Optional Google Drive appDataFolder sync (guest mode is fully playable).'}</span>
        <button id="btn-google-signin" type="button">Sign in with Google to save progress</button>
      </div>
    `;
  }
  return `
    <div class="cloud-row">
      <div>
        <strong>Google connected, cloud save on</strong>
        <div class="choice-sub">Saved in a private, hidden folder in your Google Drive. This game cannot see your other files.</div>
        ${cloudNotice ? `<div class="choice-sub">${esc(cloudNotice)}</div>` : ''}
      </div>
      <div class="cloud-actions">
        <button id="btn-google-sync" type="button">Sync Now</button>
        <button id="btn-google-signout" type="button">Sign out</button>
      </div>
    </div>
  `;
}

export function wireCloudButtons(ctx) {
  const { cloud } = ctx;
  let cloudBusy = false;
  const si = document.getElementById('btn-google-signin');
  if (si) {
    si.onclick = async () => {
      if (cloudBusy) return;
      cloudBusy = true;
      try {
        const res = await cloud.signInFromClick();
        if (!res.ok) {
          ctx.cloudNotice = res.reason;
          ctx.renderOverlay();
          return;
        }
        ctx.cloudNotice = 'Google connected, cloud save on.';
        const syncRes = await cloud.syncBeforeUpload(ctx.saveDoc);
        handleCloudSyncResult(ctx, syncRes);
        ctx.renderOverlay();
      } finally {
        cloudBusy = false;
      }
    };
  }
  const syncBtn = document.getElementById('btn-google-sync');
  if (syncBtn) {
    syncBtn.onclick = async () => {
      if (cloudBusy) return;
      cloudBusy = true;
      try {
        const syncRes = await cloud.syncBeforeUpload(ctx.saveDoc);
        handleCloudSyncResult(ctx, syncRes);
        ctx.renderOverlay();
      } finally {
        cloudBusy = false;
      }
    };
  }
  const so = document.getElementById('btn-google-signout');
  if (so) {
    so.onclick = () => {
      if (cloudBusy) return;
      cloud.signOut();
      ctx.cloudNotice = 'Signed out. Local save active.';
      ctx.renderOverlay();
    };
  }
}

// ---- Skins -----------------------------------------------------------------------------------
// The default look is the 1988 to 1997 slanted blocks. Beating Lou Reed completes the rebrand and
// unlocks the upright 1997 look; once unlocked it can be chosen from the title card or Settings.
export function applySkin(ctx) {
  const skin = resolveSkin(getEffectiveSaveDoc(ctx));
  document.body.dataset.skin = skin;
  setRenderSkin(skin);
  setRouteSkin(skin);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', skin === 'bbc97' ? '#111111' : '#232a31');
  return skin;
}

export function skinPickerHtml(idPrefix, doc) {
  const unlocked = isRebrandUnlocked(doc);
  const active = resolveSkin(doc);
  const cards = Object.values(SKINS).map((sk) => {
    const locked = sk.id === 'bbc97' && !unlocked;
    const sub = locked
      ? 'Locked. Beat Lou Reed, the final boss, to complete the rebrand.'
      : (sk.id === active ? 'In use' : sk.blurb);
    return `<button type="button" class="skin-card ${sk.id === active ? 'sel' : ''} ${locked ? 'locked' : ''}" data-skin="${esc(sk.id)}" id="${esc(idPrefix)}-${esc(sk.id)}" ${locked ? 'disabled' : ''} aria-pressed="${sk.id === active}"><strong>${esc(sk.short)} look</strong><span>${esc(sub)}</span></button>`;
  }).join('');
  return `<div class="skin-row" role="group" aria-label="BBC look">${cards}</div>`;
}

export function bindSkinPicker(ctx, overlay) {
  overlay?.querySelectorAll('.skin-card').forEach((btn) => {
    btn.onclick = () => {
      if (btn.disabled) return;
      ctx.saveDoc.settings.skin = btn.dataset.skin;
      persistSettingsChange(ctx);
      applySkin(ctx);
      diagLog('pick', 'skin', { skin: btn.dataset.skin });
      ctx.renderOverlay();
    };
  });
}

export function renderSettingsBallPreview(ctx, dt) {
  if (ctx.screen !== 'settings') return;
  const pv = document.getElementById('ball-pattern-preview');
  if (!pv) return;
  const pctx = pv.getContext('2d');
  if (!pctx) return;
  stepBallOrientation(settingsPreviewQuat, PREVIEW_SPIN_BALL, dt, { reducedMotion: REDUCED_MOTION });
  quatToMat3(settingsPreviewQuat, settingsPreviewMat3);
  pctx.clearRect(0, 0, pv.width, pv.height);
  const accent = (ctx.runState ? ACTS[Math.min(2, Math.floor(ctx.runState.matchIndex / 3))]?.accent : null) || '#1c95da';
  drawPatternedBall(pctx, pv.width * 0.5, pv.height * 0.5, pv.width * 0.4, settingsPreviewMat3, resolveActiveBallPattern(getEffectiveSaveDoc(ctx)), {
    accent,
    onFire: false,
  });
}

export function renderConflictOverlay(ctx, overlay) {
  const { pendingConflict, cloud, audio } = ctx;
  const loc = pendingConflict.localSave;
  const rem = pendingConflict.remoteSave;
  const isInitial = pendingConflict.conflictReason === 'no_baseline';
  const sumLvls = (u) => Object.values(u || {}).reduce((a, b) => a + b, 0);
  overlay.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <span class="fac-cat ${isInitial ? '' : 'alert'}">${isInitial ? 'FIRST SYNC' : 'CONFLICT'}</span>
          <h2>${isInitial ? 'Choose Your Active Save' : 'Cloud Save Conflict'}</h2>
        </div>
        <span class="card-meta">GOOGLE DRIVE</span>
      </div>
      <p>${isInitial
        ? 'A save already exists in Google Drive, and this device has no previous sync history with it. Choose which version becomes active (neither is merged; the other is kept as a backup).'
        : 'Both this device and Google Drive changed since your last sync. Choose which version becomes active (neither is merged; the replaced one is kept as a backup).'}</p>
      <div class="conflict-grid">
        <div class="conflict-col">
          <strong>THIS DEVICE</strong><br/>
          Total Earned: ${loc.totalEarned} pts<br/>
          Upgrade Levels: ${sumLvls(loc.upgradeLevels)}<br/>
          Runs Played: ${loc.stats?.runsPlayed ?? 0}<br/>
          Updated: ${esc(loc.updatedAt)}
        </div>
        <div class="conflict-col">
          <strong>GOOGLE CLOUD SAVE</strong><br/>
          Total Earned: ${rem.totalEarned} pts<br/>
          Upgrade Levels: ${sumLvls(rem.upgradeLevels)}<br/>
          Runs Played: ${rem.stats?.runsPlayed ?? 0}<br/>
          Updated: ${esc(rem.updatedAt)}
        </div>
      </div>
      <div class="btn-row">
        <button class="primary" id="btn-use-cloud" type="button">Use cloud save (this device backed up)</button>
        <button id="btn-use-local" type="button">Use this device's save (cloud backed up)</button>
        <button id="btn-decide-later" type="button">Decide later (play locally)</button>
        <button id="btn-dl-local-bak" type="button">Download device backup</button>
        <button id="btn-dl-cloud-bak" type="button">Download cloud backup</button>
      </div>
    </div>
  `;
  let conflictBusy = false;
  document.getElementById('btn-use-cloud').onclick = async () => {
    if (conflictBusy || !ctx.pendingConflict) return;
    conflictBusy = true;
    try {
      ctx.saveDoc = await cloud.resolveUseCloud(pendingConflict);
      persistSave(ctx);
      audio.applyVolumes();
      ctx.pendingConflict = null;
      ctx.cloudNotice = 'Cloud save is now active; device save backed up.';
      ctx.screen = 'title';
      ctx.renderOverlay();
    } finally {
      conflictBusy = false;
    }
  };
  document.getElementById('btn-use-local').onclick = async () => {
    if (conflictBusy || !ctx.pendingConflict) return;
    conflictBusy = true;
    try {
      await cloud.resolveUseLocal(pendingConflict);
      ctx.pendingConflict = null;
      ctx.cloudNotice = 'Device save is now active; cloud save backed up locally.';
      ctx.screen = 'title';
      ctx.renderOverlay();
    } finally {
      conflictBusy = false;
    }
  };
  document.getElementById('btn-decide-later').onclick = () => {
    ctx.pendingConflict = null;
    ctx.cloudNotice = 'Conflict deferred; playing locally.';
    ctx.screen = 'title';
    ctx.renderOverlay();
  };
  document.getElementById('btn-dl-local-bak').onclick = () => {
    triggerDownload('pdp-device-backup.json', exportSaveJson(loc));
  };
  document.getElementById('btn-dl-cloud-bak').onclick = () => {
    triggerDownload('pdp-cloud-backup.json', exportSaveJson(rem));
  };
}
