import { BIRT_PORTRAIT_SRC } from './birt-portrait.js';
import {
  UPGRADES,
  DIFFICULTY_MODES,
  CAMERA_LIST,
  CAMERA_PRESETS,
  resolveCameraId,
  computeUnspentPoints,
  purchaseUpgrade,
} from './logic.js';
import {
  exportSaveJson,
  validateImportedText,
  resetProgress,
  loadRunSnapshot,
  clearRunSnapshot,
} from './storage.js';
import {
  diagLog,
  diagCounts,
  exportDiagnosticsJson,
} from './diagnostics.js';
import {
  BALL_PATTERNS,
  BALL_PATTERN_LIST,
  resolveActiveBallPattern,
  getBallPatternProgress,
} from './ball-patterns.js';
import { esc, SVG_ICONS } from './ui-helpers.js';
import {
  renderCardHtml,
  renderGlossaryHtml,
  renderMechanicsHtml,
  startTitleClock,
  vidiprinterText,
} from './guide-widgets.js';
import {
  persistSave,
  persistSettingsChange,
  getEffectiveSaveDoc,
  triggerDownload,
  handleCloudSyncResult,
  renderCloudBlockHtml,
  wireCloudButtons,
  skinPickerHtml,
  bindSkinPicker,
} from './cloud-save-ui.js';

export function renderTitleScreen(ctx, overlay) {
  const { saveDoc, audio, scoreAnnouncer, lastInterstitial } = ctx;
  const unspent = computeUnspentPoints(saveDoc);
  const resumableRun = loadRunSnapshot();
  overlay.innerHTML = `
    <div class="card title-card">
      <div class="title-sleeve">
        <div class="sleeve-main">
          <div class="sleeve-kicker">
            <span class="fac-cat">PDP 001</span>
            <span class="sleeve-meta bbc-kicker-mark">
              <span class="bbc-blocks" aria-hidden="true"><b>B</b><b>B</b><b>C</b></span>
              <span class="room-ten-word">STUDIO 10</span>
            </span>
          </div>
          <h1><span>Perfect</span> <span>Day</span> <span>Pong</span> <span>3D</span></h1>
          <p class="title-persona-lead">
            <span class="lead-you">You are John Birt</span>
            <span class="lead-quest">Your quest: rebrand the BBC</span>
          </p>
          <p class="title-standfirst">Beat nine performers from the 1997 BBC <em>Perfect Day</em> video at tennis-scored 3D Pong, from Sheona White to Elton John. Beat Lou Reed last and the new look goes on air.</p>
        </div>
        <div class="sleeve-side">
          <div class="ident-frame">
            <img class="birt-portrait" src="${BIRT_PORTRAIT_SRC}" width="112" height="112" alt="Pixel-art portrait of John Birt, BBC Director-General, 1997" />
            <span class="ident-cap">DG · J. BIRT</span>
          </div>
          <div class="ident-frame">
            <svg class="tx-clock" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
              <circle cx="50" cy="50" r="48" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-opacity="0.35" stroke-width="0.8"/>
              <g stroke="currentColor" stroke-width="1.7" stroke-linecap="butt" fill="currentColor">
                <line x1="50.00" y1="12.50" x2="50.00" y2="5.50"/>
                <circle cx="71.20" cy="13.28" r="1.5" stroke="none"/>
                <line x1="82.48" y1="31.25" x2="88.54" y2="27.75"/>
                <circle cx="92.40" cy="50.00" r="1.5" stroke="none"/>
                <line x1="82.48" y1="68.75" x2="88.54" y2="72.25"/>
                <circle cx="71.20" cy="86.72" r="1.5" stroke="none"/>
                <line x1="50.00" y1="87.50" x2="50.00" y2="94.50"/>
                <circle cx="28.80" cy="86.72" r="1.5" stroke="none"/>
                <line x1="17.52" y1="68.75" x2="11.46" y2="72.25"/>
                <circle cx="7.60" cy="50.00" r="1.5" stroke="none"/>
                <line x1="17.52" y1="31.25" x2="11.46" y2="27.75"/>
                <circle cx="28.80" cy="13.28" r="1.5" stroke="none"/>
              </g>
              <line class="tx-hour-hand" x1="50" y1="53" x2="50" y2="22" stroke="currentColor" stroke-width="1.7" stroke-linecap="butt"/>
              <line class="tx-minute-hand" x1="50" y1="53" x2="50" y2="6" stroke="currentColor" stroke-width="1.4" stroke-linecap="butt"/>
              <line class="tx-accent-stroke tx-second-hand" x1="50" y1="57" x2="50" y2="12" stroke-width="0.9" stroke-linecap="butt"/>
              <circle cx="50" cy="50" r="3.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.3"/>
            </svg>
            <span class="ident-cap">LIVE · 1997</span>
          </div>
        </div>
      </div>
      <div class="stat-strip">
        <span>FEE POINTS: ${unspent}</span>
        <span>RUNS: ${saveDoc.stats.runsPlayed}</span>
        <span>WINS: ${saveDoc.stats.runsWon}</span>
        <span>LOU REED BEATEN: ${saveDoc.stats.louReedWins}</span>
      </div>
      <div class="mode-row" role="group" aria-label="Difficulty">
        ${Object.values(DIFFICULTY_MODES).map((d) => `<button type="button" class="mode-card ${saveDoc.settings.difficulty === d.id ? 'sel' : ''}" data-mode="${esc(d.id)}" aria-pressed="${saveDoc.settings.difficulty === d.id}"><strong><span>${esc(d.label)}</span><i class="mode-check" aria-hidden="true">${SVG_ICONS.check}</i></strong><span>${esc(d.plain)} · ${esc(d.blurb)}</span></button>`).join('')}
      </div>
      <div class="btn-row">
        ${resumableRun
          ? `<button class="primary" id="btn-continue-run" type="button">Continue Run (Match ${resumableRun.matchIndex + 1} / 9 · ${resumableRun.lives} licence fee${resumableRun.lives === 1 ? '' : 's'} left)</button>
             <button id="btn-new-run" type="button">Start New Run</button>`
          : `<button class="primary" id="btn-new-run" type="button">Start New Run <span class="kbd-hint">(Enter / A)</span></button>`}
        <button id="btn-upgrades" type="button">Licence Fee Review (${unspent} pts)</button>
        <button id="btn-open-settings" type="button">Settings &amp; Save</button>
      </div>
      <div class="vidiprinter" aria-hidden="true"><span class="vp-tag">VIDIPRINTER</span><span class="vp-line">${esc(vidiprinterText(saveDoc))}</span></div>
      <div class="skin-title-wrap"><span class="skin-label">THE BBC LOOK FOR THE NEXT RUN</span>${skinPickerHtml('title-skin', saveDoc)}</div>
      <div class="interstitial-box">${renderCardHtml(lastInterstitial)}</div>
      ${renderCloudBlockHtml(ctx)}
      <p class="note-line">Pair a Bluetooth controller with your device first, then press any button so the browser sees it.</p>
      <p class="note-line">Headphones (HRTF) or Dolby Atmos / Spatial Surround recommended for 3D spatial ball &amp; impact cues.</p>
      ${renderMechanicsHtml()}${renderGlossaryHtml()}
    </div>
  `;
  wireCloudButtons(ctx);
  startTitleClock(overlay);
  for (const btn of document.querySelectorAll('.mode-card')) {
    btn.onclick = () => {
      ctx.saveDoc.settings.difficulty = btn.dataset.mode;
      persistSave(ctx);
      for (const b of document.querySelectorAll('.mode-card')) {
        const sel = b.dataset.mode === btn.dataset.mode;
        b.classList.toggle('sel', sel);
        b.setAttribute('aria-pressed', String(sel));
      }
    };
  }
  document.getElementById('btn-new-run').onclick = () => {
    audio.unlockFromGesture();
    scoreAnnouncer.unlock();
    void ctx.requestMobileFullscreen?.();
    ctx.startNewRun();
  };
  const btnContinue = document.getElementById('btn-continue-run');
  if (btnContinue) {
    btnContinue.onclick = () => {
      void ctx.requestMobileFullscreen?.();
      ctx.resumeSavedRun();
    };
  }
  document.getElementById('btn-upgrades').onclick = () => {
    ctx.screen = 'upgrades';
    ctx.renderOverlay();
  };
  bindSkinPicker(ctx, overlay);
  document.getElementById('btn-open-settings').onclick = () => {
    ctx.prevScreenBeforeSettings = 'title';
    ctx.resetConfirmPending = false;
    ctx.saveNotice = '';
    ctx.screen = 'settings';
    ctx.renderOverlay();
  };
}

export function renderUpgradesScreen(ctx, overlay) {
  const { saveDoc, audio, shopNotice } = ctx;
  const unspent = computeUnspentPoints(saveDoc);
  const rowsHtml = Object.values(UPGRADES).map((u) => {
    const lvl = saveDoc.upgradeLevels[u.id] || 0;
    const maxed = lvl >= u.maxLevel;
    const cost = maxed ? null : u.costs[lvl];
    const canBuy = !maxed && unspent >= cost;
    return `
      <div class="upgrade-row">
        <div>
          <strong>${esc(u.name)}<span class="lvl">LV ${lvl}/${u.maxLevel}</span></strong>
          <div class="choice-sub">${esc(u.desc)}</div>
        </div>
        <button class="btn-buy-upgrade ${canBuy ? 'primary' : ''}" data-up="${esc(u.id)}" ${maxed ? 'disabled' : ''}>
          ${maxed ? 'MAXED' : `BUY (${cost})`}
        </button>
      </div>
    `;
  }).join('');

  overlay.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <span class="fac-cat">CHARTER</span>
          <h2>Your Licence Fee at Work</h2>
        </div>
        <span class="card-meta gold">UNSPENT: ${unspent} PTS</span>
      </div>
      ${rowsHtml}
      <div class="btn-row">
        <button class="primary" id="btn-up-back" type="button">Back to Title</button>
      </div>
      ${shopNotice ? `<p class="note-line">${esc(shopNotice)}</p>` : ''}
    </div>
  `;
  for (const btn of overlay.querySelectorAll('.btn-buy-upgrade')) {
    btn.onclick = () => {
      const res = purchaseUpgrade(ctx.saveDoc, btn.dataset.up);
      if (res.ok) {
        ctx.saveDoc = res.save;
        persistSave(ctx);
        ctx.cloud.scheduleDebouncedSync(() => ctx.saveDoc, (r) => handleCloudSyncResult(ctx, r));
        diagLog('pick', 'upgrade', { id: btn.dataset.up, level: ctx.saveDoc.upgradeLevels[btn.dataset.up] });
        audio.playUiBeep(740, 0.06);
        ctx.shopNotice = '';
        ctx.renderOverlay();
      } else {
        ctx.shopNotice = `${res.reason || 'Cannot purchase that upgrade'}. You have ${computeUnspentPoints(ctx.saveDoc)} unspent pts.`;
        audio.playUiBeep(220, 0.09);
        ctx.renderOverlay();
      }
    };
  }
  document.getElementById('btn-up-back').onclick = () => {
    ctx.shopNotice = '';
    ctx.screen = 'title';
    ctx.renderOverlay();
  };
}

export function renderSettingsScreen(ctx, overlay) {
  const { saveDoc, audio, scoreAnnouncer, resetConfirmPending, saveNotice } = ctx;
  const st = saveDoc.settings;
  const effSave = getEffectiveSaveDoc(ctx);
  const dc = diagCounts();
  const activePatternId = resolveActiveBallPattern(effSave);
  const activePatternDef = BALL_PATTERNS[activePatternId];
  const patternButtonsHtml = BALL_PATTERN_LIST.map((p) => {
    const prog = getBallPatternProgress(p.id, effSave);
    const active = p.id === activePatternId;
    return `
      <button type="button" class="pattern-btn ${active ? 'active' : ''} ${prog.unlocked ? '' : 'locked'}" data-pattern="${esc(p.id)}" ${prog.unlocked ? '' : 'disabled'} aria-pressed="${active}">
        <span class="pattern-name">${esc(p.name)}</span>
        <span class="pattern-meta">${prog.unlocked ? (active ? 'SELECTED' : esc(p.requirementText)) : `LOCKED · ${esc(p.requirementText)} (${esc(prog.progressText)})`}</span>
      </button>
    `;
  }).join('');
  const activeCameraId = resolveCameraId(st.camera);
  const cameraButtonsHtml = CAMERA_LIST.map((cam) => {
    const active = cam.id === activeCameraId;
    return `
      <button type="button" class="camera-btn ${active ? 'active' : ''}" data-camera="${esc(cam.id)}" aria-pressed="${active}">
        <span class="camera-code">${esc(cam.short)}</span>
        <span class="camera-name">${esc(cam.name.replace(/^Cam \d+ · /, ''))}</span>
        <span class="camera-meta">${active ? 'ON AIR' : 'STANDBY'}</span>
      </button>
    `;
  }).join('');
  overlay.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <span class="fac-cat">PDP CFG</span>
          <h2>Engineering, Audio &amp; Save Data</h2>
        </div>
        <span class="card-meta">STUDIO 10</span>
      </div>
      <div class="stat-strip" id="settings-career-stats">
        <span>RUNS: ${effSave.stats.runsPlayed}</span>
        <span>MATCHES WON: ${effSave.stats.matchesWon}</span>
        <span>POINTS: ${effSave.stats.pointsScored}</span>
        <span>LOU REED BEATEN: ${effSave.stats.louReedWins}</span>
      </div>
      <div class="setting-row">
        <label for="set-sens">Mouse Sensitivity (<span id="val-sens">${st.mouseSensitivity.toFixed(2)}</span>)</label>
        <input id="set-sens" type="range" min="0.4" max="2.2" step="0.05" value="${st.mouseSensitivity}" />
      </div>
      <div class="setting-row">
        <label for="set-spatial">Spatial Audio</label>
        <select id="set-spatial">
          <option value="hrtf" ${st.spatialMode === 'hrtf' ? 'selected' : ''}>Headphones (HRTF)</option>
          <option value="speakers" ${st.spatialMode === 'speakers' ? 'selected' : ''}>Stereo Speakers</option>
          <option value="atmos" ${st.spatialMode === 'atmos' ? 'selected' : ''}>Dolby Atmos / Spatial Surround</option>
        </select>
      </div>
      <p class="note-line" id="spatial-status">${esc(audio.getSpatialStatus())}</p>
      <div class="setting-row">
        <label for="set-announcer">British score voice and commentary</label>
        <input id="set-announcer" type="checkbox" ${st.announcerEnabled !== false ? 'checked' : ''} />
      </div>
      <p class="note-line" id="voice-status">${esc(scoreAnnouncer.status())}</p>
      <div class="setting-row">
        <button type="button" id="btn-test-voice">Hear the announcer</button>
      </div>
      <div class="setting-row">
        <label for="set-qd">Quick Deuce (3rd deuce decides)</label>
        <input id="set-qd" type="checkbox" ${st.quickDeuce ? 'checked' : ''} />
      </div>
      <div class="setting-row">
        <label for="set-master">Master Volume</label>
        <input id="set-master" type="range" min="0" max="1" step="0.05" value="${st.masterVolume}" />
      </div>
      <div class="setting-row">
        <label for="set-music">Music Volume</label>
        <input id="set-music" type="range" min="0" max="1" step="0.05" value="${st.musicVolume}" />
      </div>
      <div class="setting-row">
        <label for="set-sfx">SFX Volume</label>
        <input id="set-sfx" type="range" min="0" max="1" step="0.05" value="${st.sfxVolume}" />
      </div>
      <div class="pattern-section camera-section">
        <div class="pattern-title">Studio Camera Angle <span class="choice-sub" id="camera-active-blurb">(${esc(CAMERA_PRESETS[activeCameraId].blurb)} Press C in play to cycle.)</span></div>
        <div class="camera-grid" role="group" aria-label="Broadcast Camera Angle">${cameraButtonsHtml}</div>
      </div>
      <div class="pattern-section">
        <div class="pattern-head">
          <canvas id="ball-pattern-preview" width="64" height="64" aria-hidden="true"></canvas>
          <div>
            <div class="pattern-title">Ball Pattern: <span id="pattern-active-name">${esc(activePatternDef.name)}</span></div>
            <div class="choice-sub" id="pattern-active-blurb">${esc(activePatternDef.blurb)}</div>
          </div>
        </div>
        <div class="pattern-grid" role="group" aria-label="Ball Pattern">${patternButtonsHtml}</div>
      </div>
      <div class="pattern-section skin-section">
        <div class="pattern-title">BBC Look</div>
        <div class="choice-sub">The 1988 slanted look is the default. Beating Lou Reed completes the rebrand and unlocks the 1997 look for future runs.</div>
        ${skinPickerHtml('set-skin', effSave)}
      </div>
      ${renderCloudBlockHtml(ctx)}
      <p class="note-line">On-device telemetry ready to export: ${dc.matches} match${dc.matches === 1 ? '' : 'es'}, ${dc.recent} recent event${dc.recent === 1 ? '' : 's'}, ${dc.errors} error${dc.errors === 1 ? '' : 's'} (nothing uploaded).</p>
      <div class="btn-row">
        <button id="btn-export-save" type="button">Export Save (.json)</button>
        <button id="btn-export-diag" type="button">Export Diagnostics (.json)</button>
        <button id="btn-import-save" type="button">Import Save (.json)</button>
        <input id="file-import-save" type="file" accept=".json,application/json" class="hidden" />
        <button class="${resetConfirmPending ? 'danger danger-confirm' : 'danger'}" id="btn-reset-save" type="button">${resetConfirmPending ? 'Click Again to Confirm Reset' : 'Reset Progress'}</button>
        <button class="primary" id="btn-settings-back" type="button">Done</button>
      </div>
      ${saveNotice ? `<p class="note-line">${esc(saveNotice)}</p>` : ''}
    </div>
  `;
  wireCloudButtons(ctx);
  for (const cBtn of overlay.querySelectorAll('.camera-btn')) {
    cBtn.onclick = () => {
      const cid = ctx.selectCamera ? ctx.selectCamera(cBtn.dataset.camera, { announce: false }) : resolveCameraId(cBtn.dataset.camera);
      const blurbEl = document.getElementById('camera-active-blurb');
      if (blurbEl && CAMERA_PRESETS[cid]) {
        blurbEl.textContent = `(${CAMERA_PRESETS[cid].blurb} Press C in play to cycle.)`;
      }
    };
  }
  for (const pBtn of overlay.querySelectorAll('.pattern-btn:not([disabled])')) {
    pBtn.onclick = () => {
      const pid = pBtn.dataset.pattern;
      st.ballPattern = pid;
      st.ballPatternChosen = true;
      persistSettingsChange(ctx);
      audio.playUiBeep(760, 0.05);
      for (const b of overlay.querySelectorAll('.pattern-btn')) {
        const isSel = b.dataset.pattern === pid;
        b.classList.toggle('active', isSel);
        b.setAttribute('aria-pressed', String(isSel));
        const def = BALL_PATTERNS[b.dataset.pattern];
        const metaEl = b.querySelector('.pattern-meta');
        if (metaEl && !b.disabled && def) {
          metaEl.textContent = isSel ? 'SELECTED' : def.requirementText;
        }
      }
      const def = BALL_PATTERNS[pid];
      if (def) {
        const nameEl = document.getElementById('pattern-active-name');
        const blurbEl = document.getElementById('pattern-active-blurb');
        if (nameEl) nameEl.textContent = def.name;
        if (blurbEl) blurbEl.textContent = def.blurb;
      }
    };
  }
  bindSkinPicker(ctx, overlay);
  document.getElementById('set-sens').oninput = (e) => {
    st.mouseSensitivity = parseFloat(e.target.value);
    document.getElementById('val-sens').textContent = st.mouseSensitivity.toFixed(2);
    persistSettingsChange(ctx);
  };
  document.getElementById('set-spatial').onchange = (e) => {
    st.spatialMode = e.target.value;
    audio.applySpatialMode();
    const spEl = document.getElementById('spatial-status');
    if (spEl) spEl.textContent = audio.getSpatialStatus();
    persistSettingsChange(ctx);
  };
  document.getElementById('set-announcer').onchange = (e) => {
    st.announcerEnabled = e.target.checked;
    scoreAnnouncer.cancel();
    persistSettingsChange(ctx);
  };
  document.getElementById('btn-test-voice').onclick = () => {
    audio.unlockFromGesture();
    scoreAnnouncer.unlock();
    const said = scoreAnnouncer.say('Fifteen love. Birt to serve.');
    const info = scoreAnnouncer.voiceInfo();
    setTimeout(() => { const v = document.getElementById('voice-status'); if (v && said) v.textContent += ' ' + scoreAnnouncer.status().replace(/^.*?Voice:/, 'Voice:'); }, 1200);
    diagLog('voice', said ? 'test-spoken' : 'test-silent', { voice: info ? `${info.name} ${info.lang} ${info.local ? 'local' : 'online'}` : 'none' });
    const el = document.getElementById('voice-status');
    if (el) {
      el.textContent = said
        ? `Playing now${info ? ` (${info.name || info.lang}, ${info.local ? 'on-device' : 'online'} voice)` : ''}. If you hear nothing, check the device volume and silent switch.`
        : (st.announcerEnabled === false ? 'The voice is switched off above.' : audio.isMuted() ? 'Sound is muted. Unmute it first.' : scoreAnnouncer.status());
    }
  };
  document.getElementById('set-qd').onchange = (e) => {
    st.quickDeuce = e.target.checked;
    persistSettingsChange(ctx);
  };
  document.getElementById('set-master').oninput = (e) => {
    st.masterVolume = parseFloat(e.target.value);
    audio.applyVolumes();
    persistSettingsChange(ctx);
  };
  document.getElementById('set-music').oninput = (e) => {
    st.musicVolume = parseFloat(e.target.value);
    audio.applyVolumes();
    persistSettingsChange(ctx);
  };
  document.getElementById('set-sfx').oninput = (e) => {
    st.sfxVolume = parseFloat(e.target.value);
    audio.applyVolumes();
    persistSettingsChange(ctx);
  };
  document.getElementById('btn-export-save').onclick = () => {
    triggerDownload('perfect-day-pong-3d-save.json', exportSaveJson(ctx.saveDoc));
    ctx.saveNotice = 'Exported save file.';
    ctx.renderOverlay();
  };
  document.getElementById('btn-export-diag').onclick = () => {
    diagLog('ui', 'exportDiagnostics', diagCounts());
    triggerDownload('perfect-day-pong-3d-diagnostics.json', exportDiagnosticsJson('0.3.0'));
    ctx.saveNotice = 'Exported diagnostics (on-device log only; nothing was uploaded).';
    ctx.renderOverlay();
  };
  const fileInput = document.getElementById('file-import-save');
  const btnImport = document.getElementById('btn-import-save');
  if (btnImport && fileInput) {
    btnImport.onclick = () => fileInput.click();
    fileInput.onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 256 * 1024) {
        ctx.saveNotice = 'Import rejected: file exceeds 256 KB limit.';
        ctx.renderOverlay();
        return;
      }
      const txt = await f.text();
      const res = validateImportedText(txt, ctx.saveDoc);
      if (!res.ok || !res.save) {
        ctx.saveNotice = `Import rejected: ${res.reason}. Existing save unchanged.`;
        ctx.renderOverlay();
        return;
      }
      ctx.flushMatchTelemetry('abandoned');
      ctx.saveDoc = res.save;
      persistSave(ctx);
      audio.applyVolumes();
      ctx.runState = null;
      ctx.matchState = null;
      clearRunSnapshot();
      ctx.saveNotice = 'Save imported (previous save backed up). Any interrupted run was cleared.';
      ctx.renderOverlay();
    };
  }
  document.getElementById('btn-reset-save').onclick = () => {
    if (!ctx.resetConfirmPending) {
      ctx.resetConfirmPending = true;
      ctx.saveNotice = 'Click Reset Progress a second time to confirm (a backup will be kept).';
      ctx.renderOverlay();
    } else {
      ctx.flushMatchTelemetry('abandoned');
      ctx.resetConfirmPending = false;
      ctx.saveDoc = resetProgress(ctx.saveDoc);
      ctx.runState = null;
      ctx.matchState = null;
      clearRunSnapshot();
      ctx.saveNotice = 'Progress reset (previous save backed up locally).';
      ctx.renderOverlay();
    }
  };
  document.getElementById('btn-settings-back').onclick = () => ctx.closeSettings();
}
