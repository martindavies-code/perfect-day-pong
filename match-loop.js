import { applyMouseSample, getScoreCall, getSpokenScoreCall } from './playtest.js';
import {
  ROOM,
  ACTS,
  OPPONENTS,
  PICKUPS,
  getTempoByIndex,
  getDifficultyMode,
  getMatchWarmupTuning,
  createMatchScore,
  scorePoint,
  formatTennisScore,
  createPaddle,
  clampPaddle,
  createBall,
  applySphereContactImpulse,
  stepBallPhysics,
  createTimedStrikeState,
  timedStrikeClick,
  timedStrikeContact,
  timedStrikeFrame,
  timedStrikePointEnd,
  isOnFire,
  timedStrikeBoost,
  applyLateBoost,
  BOWIE_GRAVITY_Y,
  STRONG_GRAVITY_THRESHOLD,
  getOpponentGravity,
  TIMED_STRIKE_WINDOW,
  TIMED_STRIKE_BOOST,
  ON_FIRE_DURATION,
  ON_FIRE_BOOST,
  stepCameraPose,
  createAIState,
  stepAI,
  mulberry32,
  hashSeed,
  createRunState,
  recordMatchResult,
  getEffectivePickups,
  getLouReedPhase,
  computeOpponentFormation,
  computeOpponentIdleTarget,
  computeRunFeePoints,
  isRebrandUnlocked,
} from './logic.js';
import { loadRunSnapshot, clearRunSnapshot } from './storage.js';
import { pickInterstitialCard } from './content.js';
import { diagLog, diagError, diagMatchSummary } from './diagnostics.js';
import {
  BALL_PATTERNS,
  createBallOrientation,
  stepBallOrientation,
  getUnlockedBallPatternIds,
  resolveActiveBallPattern,
} from './ball-patterns.js';
import { REDUCED_MOTION, scoreCallNames } from './ui-helpers.js';
import {
  PREVIEW_SPIN_BALL,
  persistSave,
  persistRunSnapshot,
  getEffectiveSaveDoc,
  handleCloudSyncResult,
  renderSettingsBallPreview,
} from './cloud-save-ui.js';

export function createMatchLoop(ctx, els, { syncHudLayout, updateHud, setHudText }) {
  const { audio, input, cloud, renderer, scoreAnnouncer, commentary, overlay } = ctx;
  const { scorePlayerEl, scoreOppEl, padHint } = els;

  const FIXED_DT = 1 / 120;
  let accumulator = 0;
  let lastTime = performance.now();
  let flawlessTimer = 0;
  let idleBallQuat = createBallOrientation();
  let frameErrorCount = 0;
  let lastIdleRenderKey = '';

  function commentNames(m) {
    const n = scoreCallNames(m);
    return { p: n.player, o: n.opponent };
  }

  // Say a commentary line (on screen and, if the voice is on and not muted, aloud). queue keeps it after the score call.
  function sayComment(m, res, { queue = true, append = false } = {}) {
    if (!res) return;
    m.announcer = append ? `${m.announcer} ${res.text}` : res.text;
    scoreAnnouncer.say(res.text, { queue });
  }

  function handleOnFireActivation(m) {
    diagLog('match', 'on fire activated', `streak ${m.timed.streak}`);
    const fireLine = commentary.onFire(commentNames(m));
    if (fireLine) {
      scoreAnnouncer.say(fireLine.text, { queue: false });
      m.announcer = `ON FIRE! ${fireLine.text}`;
    } else {
      m.announcer = 'ON FIRE! HE\'S ON FIRE! Blazing returns!';
    }
  }

  function createMatchTelemetry(run, oppDef, mode, pickups, up, startTempoIdx) {
    return {
      t: Date.now(),
      seed: run.seed,
      matchIndex: run.matchIndex + 1,
      act: oppDef.act,
      oppId: oppDef.id,
      mode: mode.id,
      livesBefore: run.lives,
      build: {
        upgrades: { ...up },
        pickups: { ...pickups },
        borrowedPickupId: oppDef.id === 'lou_reed' ? run.borrowedPickupId || null : null,
      },
      serves: { player: 0, opponent: 0 },
      hits: { player: 0, opponent: 0 },
      rallyLens: [],
      playerMisses: [],
      oppMisses: [],
      lastMissShot: null,
      peakBallSpeed: 0,
      peakTempoIdx: startTempoIdx,
      louMaxPhase: 1,
      bowieShifted: false,
      secondChanceUsed: false,
      stickyCatches: 0,
      timed: {
        earlyHits: 0,
        lateHits: 0,
        rallyClicks: 0,
        mistimedEarly: 0,
        mistimedExpired: 0,
        deltasMs: [],
        onFireCount: 0,
        firePointsWon: 0,
        fireTimeouts: 0,
        fireMistimed: 0,
        firePointEnds: 0,
      },
      inputCounts: { mouse: 0, touch: 0, keyboard: 0, gamepad: 0 },
      swipe: { maxSpeed: 0, clampedCount: 0 },
      pointerLock: { attempts: 0, acquired: 0, unlockedMidPlay: 0 },
      perf: { frames: 0, dtSumMs: 0, dtMaxMs: 0, slow25ms: 0, hitch40ms: 0, skipNextPerfSample: true },
      pauses: 0,
      flushed: false,
    };
  }

  function flushMatchTelemetry(outcome) {
    const m = ctx.matchState;
    if (!m || !m.telemetry || m.telemetry.flushed) return;
    const tel = m.telemetry;
    tel.flushed = true;
    const peakTempo = getTempoByIndex(tel.peakTempoIdx);
    const summary = {
      t: tel.t,
      seed: tel.seed,
      matchIndex: tel.matchIndex,
      act: tel.act,
      oppId: tel.oppId,
      mode: tel.mode,
      outcome,
      score: {
        player: m.score.playerPoints,
        opponent: m.score.opponentPoints,
        deuceCount: m.score.deuceCount,
        quickDeuce: m.score.quickDeuce,
      },
      livesBefore: tel.livesBefore,
      livesAfter: ctx.runState ? ctx.runState.lives : tel.livesBefore,
      durationSec: Number(m.elapsed.toFixed(1)),
      build: tel.build,
      serves: tel.serves,
      hits: tel.hits,
      rallyLens: tel.rallyLens,
      playerMisses: tel.playerMisses,
      oppMisses: tel.oppMisses,
      peakBallSpeed: Number(tel.peakBallSpeed.toFixed(2)),
      peakTempo: peakTempo.label,
      louMaxPhase: m.oppDef.id === 'lou_reed' ? tel.louMaxPhase : undefined,
      bowieShifted: m.oppDef.id === 'david_bowie' ? tel.bowieShifted : undefined,
      secondChanceUsed: tel.secondChanceUsed || undefined,
      stickyCatches: tel.stickyCatches || undefined,
      timed: {
        ...tel.timed,
        onFireCount: m.timed.activations,
      },
      inputCounts: tel.inputCounts,
      swipe: {
        maxSpeed: Number(tel.swipe.maxSpeed.toFixed(2)),
        clampedCount: tel.swipe.clampedCount,
      },
      pointerLock: tel.pointerLock,
      perf: {
        frames: tel.perf.frames,
        dtSumMs: Math.round(tel.perf.dtSumMs),
        dtMaxMs: Number(tel.perf.dtMaxMs.toFixed(1)),
        slow25ms: tel.perf.slow25ms,
        hitch40ms: tel.perf.hitch40ms,
        fpsEst: tel.perf.dtSumMs > 0 ? Number(((tel.perf.frames * 1000) / tel.perf.dtSumMs).toFixed(1)) : null,
      },
      pauses: tel.pauses,
    };
    diagMatchSummary(summary);
    diagLog('match', `${outcome} M${tel.matchIndex} vs ${tel.oppId}`, {
      score: `${m.score.playerPoints}-${m.score.opponentPoints}`,
      sec: summary.durationSec,
      hits: tel.hits,
      peakSpd: summary.peakBallSpeed,
      onFire: m.timed.activations,
      fps: summary.perf.fpsEst,
    });
  }

  function resumeSavedRun() {
    const snap = loadRunSnapshot();
    if (!snap) return;
    try {
      resumeSavedRunUnsafe(snap);
    } catch (err) {
      // Corrupt snapshot: drop it and fall back to the title screen instead of getting stuck.
      diagError('resume', (err && err.message) || String(err), err && err.stack);
      clearRunSnapshot();
      ctx.runState = null;
      ctx.matchState = null;
      ctx.screen = 'title';
      ctx.renderOverlay();
    }
  }

  function resumeSavedRunUnsafe(snap) {
    flushMatchTelemetry('abandoned');
    scoreAnnouncer.unlock();
    ctx.runState = snap;
    ctx.prevActSeen = 0; // force the act continuity ident to replay on resume
    ctx.charterReviewBanner = '';
    ctx.lastInterstitial = pickInterstitialCard(mulberry32(hashSeed(`${ctx.runState.seed}-resume`)));
    audio.unlockFromGesture();
    diagLog('run', 'resume', { seed: ctx.runState.seed, match: ctx.runState.matchIndex + 1, lives: ctx.runState.lives, status: ctx.runState.status });
    if (ctx.runState.status === 'playing') {
      // Resume at the start of the current fixture (score resets for this match).
      beginCurrentMatch();
    } else {
      ctx.screen = ctx.runState.status;
      ctx.renderOverlay();
    }
  }

  function startNewRun() {
    flushMatchTelemetry('abandoned');
    ctx.newlyUnlockedPatterns = [];
    const initUnlocked = getUnlockedBallPatternIds(ctx.saveDoc);
    const initRebrand = isRebrandUnlocked(ctx.saveDoc);
    ctx.runState = createRunState({ upgradeLevels: ctx.saveDoc.upgradeLevels });
    ctx.runState.initialUnlockedPatterns = initUnlocked;
    ctx.runState.hadRebrandAtStart = initRebrand;
    ctx.prevActSeen = 1;
    ctx.charterReviewBanner = '';
    ctx.lastInterstitial = pickInterstitialCard(mulberry32(hashSeed(ctx.runState.seed)));
    audio.playContinuityIdent(1);
    persistRunSnapshot(ctx);
    diagLog('run', 'start', { seed: ctx.runState.seed, mode: ctx.saveDoc.settings.difficulty, upgrades: ctx.saveDoc.upgradeLevels });
    if (ctx.runState.status === 'playing') {
      beginCurrentMatch();
    } else {
      ctx.screen = 'choose_opponent';
      ctx.renderOverlay();
    }
  }

  function beginCurrentMatch() {
    if (!ctx.runState) return;
    const runState = ctx.runState;
    const oppDef = OPPONENTS[runState.currentOpponentId];
    const actDef = ACTS[(oppDef.act || 1) - 1] || ACTS[0];
    if (actDef.id !== ctx.prevActSeen) {
      ctx.prevActSeen = actDef.id;
      audio.playContinuityIdent(actDef.id);
    }
    const pickups = getEffectivePickups(runState);
    const up = ctx.saveDoc.upgradeLevels;

    const sizeMult = 1 + (up.startBatSize || 0) * 0.08 + (pickups.bat_size || 0) * 0.18;
    const driveLv = up.startBatSpeed || 0;
    const drivePk = pickups.bat_speed || 0;
    const syncLv = up.tempoCharges || 0;
    const syncPk = pickups.tempo_control || 0;
    const speedMult = 1 + driveLv * 0.10 + drivePk * 0.12;
    const playerReturnSpeedScale = 1 + driveLv * 0.05 + drivePk * 0.09;
    const playerAngleScale = 1 + driveLv * 0.05 + drivePk * 0.09;
    const reapWindow = TIMED_STRIKE_WINDOW * (1 + syncLv * 0.12 + syncPk * 0.22);
    const fireDuration = ON_FIRE_DURATION + syncLv * 0.4 + syncPk * 0.6;
    const mode = getDifficultyMode(ctx.saveDoc.settings.difficulty);
    const warmup = getMatchWarmupTuning(runState.matchIndex);
    const startTempoIdx = Math.max(0, mode.startTempoIndex(oppDef.act) - warmup.startTempoDrop);
    const maxTempoIdx = warmup.maxTempoCap == null
      ? mode.maxTempoIndex
      : Math.min(mode.maxTempoIndex, warmup.maxTempoCap);
    diagLog('match', `start M${runState.matchIndex + 1} vs ${oppDef.id}`, { mode: mode.id, act: oppDef.act, lives: runState.lives });

    const rng = mulberry32(hashSeed(`${runState.seed}-M${runState.matchIndex}`));
    const m = {
      rng,
      oppDef,
      actDef,
      warmup,
      startTempoIndex: startTempoIdx,
      maxTempoIndex: maxTempoIdx,
      theme: {
        bg: actDef.bg,
        accent: actDef.accent,
        opponentColor: actDef.opponentColor,
      },
      pickups,
      playerSpeedMult: speedMult,
      playerReturnSpeedScale,
      playerAngleScale,
      reapWindow,
      fireDuration,
      spinMultiplier: 1 + (pickups.curve_master || 0) * 0.35,
      shadowBoost: 1 + (pickups.shadow_sight || 0) * 0.35,
      secondChanceLeft: pickups.second_chance ? 1 : 0,
      stickyTimer: 0,
      stickyEnabled: Boolean(pickups.sticky_bat),
      score: createMatchScore({ quickDeuce: ctx.saveDoc.settings.quickDeuce, firstServer: 'player' }),
      playerPaddle: createPaddle({ width: 1.55 * sizeMult, height: 1.1 * sizeMult }),
      opponentPaddle: createPaddle({ width: oppDef.width * warmup.oppSizeScale, height: oppDef.height * warmup.oppSizeScale }),
      opponentBoxes: null,
      ai: createAIState({
        reactionDelayMs: oppDef.reactionDelayMs * warmup.aiReactionScale,
        maxSpeed: oppDef.maxSpeed * warmup.aiSpeedScale,
        predictionError: oppDef.predictionError * warmup.aiErrorScale,
      }),
      ball: createBall({ x: 0, y: 0.25, z: 0.9, vx: 0, vy: 0, vz: 0 }),
      ballQuat: createBallOrientation(),
      phase: 'awaiting_serve',
      phaseTimer: 0,
      timed: createTimedStrikeState(),
      onFire: false,
      serveAutoTimer: 1.0,
      serveReturnBoostLeft: (up.serveWindow || 0) > 0,
      mode,
      tempoIndex: startTempoIdx,
      rallyHits: 0,
      bestRally: 0,
      elapsed: 0,
      gravityY: getOpponentGravity(oppDef),
      bowieGravityShifted: false,
      hueyShiftedThisFlight: false,
      hasMouseSample: false,
      lastLouPhase: 1,
      isWarmPhase: false,
      flashes: [],
      particles: [],
      ballTrail: [],
      shake: { x: 0, y: 0, mag: 0 },
      pointFlashTimer: 0,
      pointFlashKind: 'none',
      reapFlashTimer: 0,
      reapFlashLevel: 0,
      reducedMotion: REDUCED_MOTION,
      bonoDecoy: null,
      bonoShades: oppDef.style === 'bono',
      opponentStyle: oppDef.style,
      telemetry: createMatchTelemetry(runState, oppDef, mode, pickups, up, startTempoIdx),
      announcer:
        runState.currentOpponentId === 'lou_reed' && runState.borrowedPickupId
          ? `Lou Reed borrows ${PICKUPS[runState.borrowedPickupId].name}. Serve when ready.`
          : `${oppDef.name} · ${oppDef.vibe}`,
    };
    ctx.matchState = m;

    ctx.screen = 'playing';
    commentary.reset();
    document.body.classList.add('in-match');
    m.announcer = `${getScoreCall(m.score, scoreCallNames(m))} Birt to serve.`;
    scoreAnnouncer.say(getSpokenScoreCall(m.score, scoreCallNames(m)));
    if (oppDef.id === 'bono' || oppDef.id === 'lou_reed') {
      sayComment(m, commentary.onBossEntrance(commentNames(m), { final: oppDef.id === 'lou_reed' }), { queue: true, append: false });
    }
    overlay?.classList.add('hidden');
    audio.resetRally();
    syncAudioTrack();
    syncHudLayout();
    updateHud();
    accumulator = 0;
    lastTime = performance.now();
  }

  function showFlawlessBanner() {
    let el = document.getElementById('flawless-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'flawless-banner';
      el.setAttribute('role', 'status');
      el.innerHTML = '<span class="fb-star" aria-hidden="true">★</span><strong>FLAWLESS VICTORY</strong><span class="fb-sub">NOT A POINT CONCEDED</span>';
      document.body.appendChild(el);
    }
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(flawlessTimer);
    flawlessTimer = setTimeout(() => el.classList.remove('show'), 2700);
  }

  function launchServe() {
    if (!ctx.matchState || ctx.matchState.phase !== 'awaiting_serve') return;
    const m = ctx.matchState;
    // Speech is not cancelled on serve any more: commentary used to be cut off the moment the ball was served.
    const isPlayerServe = m.score.server === 'player';
    if (m.telemetry) m.telemetry.serves[isPlayerServe ? 'player' : 'opponent'] += 1;
    const w = m.warmup || getMatchWarmupTuning(2);
    const deuceBoost = 1 + m.score.deuceCount * 0.06;
    const tempo = getTempoByIndex(m.tempoIndex);
    const actBase = 11.4 + (m.oppDef.act - 1) * 0.9;
    const baseZ = actBase * tempo.speedScale * w.ballSpeedScale * deuceBoost;

    m.rallyHits = 0;
    m.ballTrail = [];
    m.stickyTimer = 0;
    m.hasMouseSample = false;
    m.hueyShiftedThisFlight = false;
    m.laurieShiftedThisFlight = false;
    m.ai.wasApproaching = false;
    if (!m.ballQuat) m.ballQuat = createBallOrientation();

    const serveGravBias = m.gravityY <= -STRONG_GRAVITY_THRESHOLD
      ? 1.2
      : m.gravityY >= STRONG_GRAVITY_THRESHOLD
        ? -1.2
        : 0;

    if (isPlayerServe) {
      m.ball = createBall({
        x: m.playerPaddle.x * 0.5,
        y: Math.max(-1.2, Math.min(1.2, m.playerPaddle.y * 0.5 + 0.2)),
        z: 0.55,
        vx: (m.rng() - 0.5) * 3.6,
        vy: 1.25 + serveGravBias + (m.rng() - 0.5) * 1.2,
        vz: baseZ,
      });
      if (Math.hypot(m.playerPaddle.vx || 0, m.playerPaddle.vy || 0) > 0.2) {
        applySphereContactImpulse(
          m.ball,
          0, 0, 0,
          m.ball.vx, m.ball.vy, m.ball.vz,
          0, 0, -1,
          (m.playerPaddle.vx || 0) * m.spinMultiplier,
          (m.playerPaddle.vy || 0) * m.spinMultiplier,
          0.85 * m.spinMultiplier,
          0.30
        );
      }
    } else {
      const tomBoost = m.oppDef.id === 'tom_jones' ? 1.12 : 1.0;
      m.ball = createBall({
        x: m.opponentPaddle.x * 0.5,
        y: 0.35,
        z: ROOM.opponentZ - 0.55,
        vx: (m.rng() - 0.5) * 4.0 * w.serveSpreadScale,
        vy: 1.25 + serveGravBias + (m.rng() - 0.5) * 1.2,
        vz: -baseZ * tomBoost,
      });
      const oppBias = (m.oppDef.spinBias || 0) * w.spinBiasScale;
      if (Math.hypot(m.opponentPaddle.vx || 0, m.opponentPaddle.vy || 0) > 0.2 || oppBias !== 0) {
        applySphereContactImpulse(
          m.ball,
          0, 0, 0,
          m.ball.vx, m.ball.vy, m.ball.vz,
          0, 0, 1,
          ((m.opponentPaddle.vx || 0) + oppBias * 3.5) * m.spinMultiplier,
          (m.opponentPaddle.vy || 0) * m.spinMultiplier,
          0.85 * m.spinMultiplier,
          0.30
        );
      }
    }
    m.phase = 'rally';
    m.announcer = getScoreCall(m.score, scoreCallNames(m));
    audio.resetRally();
    syncAudioTrack();
  }

  function syncAudioTrack() {
    if (!ctx.matchState) {
      audio.setMatchState({ playing: false });
      return;
    }
    const m = ctx.matchState;
    const fmt = formatTennisScore(m.score);
    const tempo = getTempoByIndex(m.tempoIndex);
    const intensity = Math.max(m.score.playerPoints, m.score.opponentPoints) >= 2 ? 1 : 0;
    const actRoots = [45, 43, 41];
    const lou = m.oppDef.id === 'lou_reed' ? getLouReedPhase(m.score).phase : 1;
    audio.setMatchState({
      playing: ctx.screen === 'playing' && m.phase !== 'done',
      bpm: tempo.bpm,
      intensity,
      deuce: fmt.isDeuce,
      root: actRoots[(m.oppDef.act || 1) - 1] || 45,
      act: m.oppDef.act || 1,
      oppId: m.oppDef.id,
      lou,
    });
  }

  function spawnParticles(x, y, z, color = '#1c95da', count = 10) {
    if (!ctx.matchState) return;
    for (let i = 0; i < count; i++) {
      ctx.matchState.particles.push({
        x, y, z,
        vx: (Math.random() - 0.5) * 5.5,
        vy: (Math.random() - 0.5) * 5.5,
        vz: (Math.random() - 0.5) * 4.0,
        size: 0.08 + Math.random() * 0.08,
        life: 1.0,
        color,
      });
    }
  }

  const FIRE_EMBER_COLORS = ['#fff6c2', '#ffd426', '#ff7b00', '#e22319'];
  function spawnFireEmbers(x, y, z, count = 3, burst = false) {
    if (!ctx.matchState) return;
    for (let i = 0; i < count; i++) {
      const col = FIRE_EMBER_COLORS[Math.floor(Math.random() * FIRE_EMBER_COLORS.length)];
      ctx.matchState.particles.push({
        x: x + (Math.random() - 0.5) * (burst ? 0.35 : 0.24),
        y: y + (Math.random() - 0.5) * (burst ? 0.35 : 0.24),
        z: z + (Math.random() - 0.5) * 0.25,
        vx: (Math.random() - 0.5) * (burst ? 5.8 : 2.6),
        vy: (Math.random() - 0.3) * (burst ? 4.4 : 2.2),
        vz: (Math.random() - 0.5) * (burst ? 3.8 : 2.2),
        size: 0.07 + Math.random() * 0.09,
        life: burst ? 1.05 : 0.85,
        color: col,
        kind: 'ember',
        rise: true,
      });
    }
  }

  function triggerReapFeedback(m, x, y, z, res) {
    m.reapFlashTimer = res.firedUp ? 0.52 : 0.36;
    m.reapFlashLevel = res.firedUp ? 3 : Math.max(1, m.timed.streak);
    m.flashes.push({
      x, y, z,
      radius: (res.firedUp ? 1.7 : 1.25) * (REDUCED_MOTION ? 0.7 : 1),
      alpha: REDUCED_MOTION ? 0.65 : 1.0,
      color: res.firedUp ? '#ff7b00' : '#ffd426',
    });
    spawnFireEmbers(x, y, z, REDUCED_MOTION ? 6 : (res.firedUp ? 28 : 16), true);
    if (!REDUCED_MOTION) {
      m.shake.mag = Math.min(0.12, m.shake.mag + (res.firedUp ? 0.08 : 0.03));
    }
  }

  function finishMatch(won) {
    const runState = ctx.runState;
    const matchState = ctx.matchState;
    if (!runState || !matchState) return;
    const pts = matchState.score.playerPoints;
    const prevMatchIdx = runState.matchIndex;
    audio.triggerStinger(won ? 'win' : 'loss');
    const beforeUnlocked = new Set(getUnlockedBallPatternIds(ctx.saveDoc));
    const hadRebrand = isRebrandUnlocked(ctx.saveDoc);
    recordMatchResult(runState, { won, playerPointsScored: pts });

    // Commit newly earned match stats immediately so mid-run Settings/unlocks reflect live career totals
    const deltaWins = Math.max(0, (runState.matchesWon || 0) - (runState.committedMatchesWon || 0));
    const deltaPts = Math.max(0, (runState.pointsScored || 0) - (runState.committedPointsScored || 0));
    const deltaLou = (runState.beatLouReed && !runState.committedLouReedWin) ? 1 : 0;
    if (deltaWins || deltaPts || deltaLou) {
      ctx.saveDoc.stats.matchesWon += deltaWins;
      ctx.saveDoc.stats.pointsScored += deltaPts;
      ctx.saveDoc.stats.louReedWins += deltaLou;
      runState.committedMatchesWon = runState.matchesWon || 0;
      runState.committedPointsScored = runState.pointsScored || 0;
      runState.committedLouReedWin = Boolean(runState.beatLouReed);
      if (runState.status !== 'won' && runState.status !== 'lost') {
        ctx.saveDoc.revision += 1;
        ctx.saveDoc.updatedAt = new Date().toISOString();
        persistSave(ctx);
        cloud.scheduleDebouncedSync(() => ctx.saveDoc, (res) => handleCloudSyncResult(ctx, res));
      }
    }

    flushMatchTelemetry(won ? 'won' : 'lost');
    persistRunSnapshot(ctx);
    ctx.lastInterstitial = pickInterstitialCard(matchState.rng, runState.matchIndex);

    if (won && (prevMatchIdx === 2 || prevMatchIdx === 5)) {
      ctx.charterReviewBanner = prevMatchIdx === 2
        ? 'CHARTER REVIEW IN PROGRESS: ENTERING ACT II: THE RUNNING ORDER'
        : 'CHARTER REVIEW IN PROGRESS: ENTERING ACT III: THE FINALE';
    } else {
      ctx.charterReviewBanner = '';
    }

    if (runState.status === 'won' || runState.status === 'lost') {
      const startUnlocked = runState.initialUnlockedPatterns ? new Set(runState.initialUnlockedPatterns) : beforeUnlocked;
      const startRebrand = runState.hadRebrandAtStart !== undefined ? runState.hadRebrandAtStart : hadRebrand;
      const earned = computeRunFeePoints(runState);
      ctx.saveDoc.totalEarned += earned;
      ctx.saveDoc.revision += 1;
      ctx.saveDoc.updatedAt = new Date().toISOString();
      ctx.saveDoc.stats.runsPlayed += 1;
      if (runState.status === 'won') ctx.saveDoc.stats.runsWon += 1;
      const afterUnlocked = getUnlockedBallPatternIds(ctx.saveDoc);
      ctx.newlyUnlockedPatterns = afterUnlocked
        .filter((id) => !startUnlocked.has(id))
        .map((id) => BALL_PATTERNS[id].name);
      persistSave(ctx);
      cloud.scheduleDebouncedSync(() => ctx.saveDoc, (res) => handleCloudSyncResult(ctx, res));

      ctx.lastRunSummary = {
        won: runState.status === 'won',
        earned,
        matchesWon: runState.matchesWon,
        pointsScored: runState.pointsScored,
        bossesBeaten: runState.bossesBeaten,
        borrowedTimeBonus: runState.borrowedTimeBonus,
        seed: runState.seed,
        unlockedPatterns: [...ctx.newlyUnlockedPatterns],
        unlockedSkin: !startRebrand && isRebrandUnlocked(ctx.saveDoc),
      };
      diagLog('run', 'end', {
        won: ctx.lastRunSummary.won,
        matchesWon: ctx.lastRunSummary.matchesWon,
        pointsScored: ctx.lastRunSummary.pointsScored,
        earned: ctx.lastRunSummary.earned,
        borrowedTimeBonus: ctx.lastRunSummary.borrowedTimeBonus,
        unlockedPatterns: ctx.lastRunSummary.unlockedPatterns,
      });
      ctx.screen = 'run_end';
      ctx.renderOverlay();
    } else if (!won) {
      ctx.screen = 'match_lost_life';
      ctx.renderOverlay();
    } else if (runState.status === 'choose_pickup') {
      ctx.screen = 'choose_pickup';
      ctx.renderOverlay();
    }
  }

  function pauseMatch(via = 'unknown') {
    if (ctx.screen !== 'playing') return;
    ctx.screen = 'paused';
    accumulator = 0;
    if (ctx.matchState?.telemetry) ctx.matchState.telemetry.pauses += 1;
    input.exitPointerLock();
    syncAudioTrack();
    diagLog('ui', 'pause', { via });
    ctx.renderOverlay();
  }

  function resumeMatch(via = 'unknown') {
    if (ctx.screen !== 'paused') return;
    ctx.screen = 'playing';
    accumulator = 0;
    lastTime = performance.now();
    if (ctx.matchState) {
      ctx.matchState.hasMouseSample = false;
      if (ctx.matchState.telemetry) ctx.matchState.telemetry.skipNextPerfSample = true;
    }
    syncAudioTrack();
    diagLog('ui', 'resume', { via });
    ctx.renderOverlay();
  }

  function closeSettings() {
    ctx.resetConfirmPending = false;
    ctx.screen = ctx.prevScreenBeforeSettings;
    syncAudioTrack();
    ctx.renderOverlay();
  }

  function closeUpgrades() {
    ctx.shopNotice = '';
    ctx.screen = 'title';
    ctx.renderOverlay();
  }

  function releaseStickyBall(m) {
    m.stickyTimer = 0;
    const inVx = m.ball.vx, inVy = m.ball.vy, inVz = m.ball.vz;
    m.ball.vx += m.playerPaddle.vx * 0.4;
    m.ball.vy += m.playerPaddle.vy * 0.3;
    if (Math.hypot(m.playerPaddle.vx || 0, m.playerPaddle.vy || 0) > 0.2) {
      applySphereContactImpulse(
        m.ball,
        inVx, inVy, inVz,
        m.ball.vx, m.ball.vy, m.ball.vz,
        0, 0, -1,
        (m.playerPaddle.vx || 0) * m.spinMultiplier,
        (m.playerPaddle.vy || 0) * m.spinMultiplier,
        0.85 * m.spinMultiplier,
        0.30
      );
    }
  }

  function stepFixed(dt, inp) {
    const m = ctx.matchState;
    if (!m) return;
    const tel = m.telemetry;
    m.elapsed += dt;

    const pad = m.playerPaddle;
    if (inp.mode !== 'absolute') {
      pad.prevX = pad.x;
      pad.prevY = pad.y;
      const moveSpeed = 10.5 * m.playerSpeedMult;
      pad.x += inp.velX * moveSpeed * dt;
      pad.y += inp.velY * moveSpeed * dt;
      clampPaddle(pad, ROOM);
      pad.vx = (pad.x - pad.prevX) / dt;
      pad.vy = (pad.y - pad.prevY) / dt;
      input.setVirtualCursor(pad.x / Math.max(0.1, ROOM.halfW - pad.width * 0.5), pad.y / Math.max(0.1, ROOM.halfH - pad.height * 0.5));
    }

    if (m.oppDef.id === 'heather_small') {
      const fatigue = Math.max(0.75, 1 - m.score.pointNumber * 0.035);
      m.ai.maxSpeed = m.oppDef.maxSpeed * fatigue;
    }
    if (m.oppDef.id === 'david_bowie' && !m.bowieGravityShifted && m.score.pointNumber >= 3) {
      m.bowieGravityShifted = true;
      if (tel) tel.bowieShifted = true;
      m.gravityY = BOWIE_GRAVITY_Y;
      m.announcer = 'Bowie flips gravity! 6.5× upward — the ball rockets into the ceiling!';
    }
    if (m.oppDef.id === 'lou_reed') {
      const lp = getLouReedPhase(m.score);
      m.isWarmPhase = lp.warm;
      if (tel && lp.phase > tel.louMaxPhase) tel.louMaxPhase = lp.phase;
      if (lp.phase === 1) {
        m.ai.maxSpeed = 6.2;
        m.ai.predictionError = 0.56;
      } else if (lp.phase === 2) {
        m.ai.maxSpeed = 6.9;
        m.ai.predictionError = 0.48;
      } else {
        m.ai.maxSpeed = 7.3;
        m.ai.predictionError = 0.43;
        if (Math.random() < dt * 4) {
          spawnParticles((Math.random() - 0.5) * 7, 2.3, 2 + Math.random() * 12, '#ffffff', 1);
        }
      }
      if (lp.phase !== m.lastLouPhase) {
        m.lastLouPhase = lp.phase;
        syncAudioTrack();
      }
    }

    const idleTarget = computeOpponentIdleTarget(m.oppDef, m.score, m.elapsed);
    stepAI(m.ai, m.opponentPaddle, m.ball, dt, m.rng, ROOM, { ...idleTarget, gravityY: m.gravityY });
    m.opponentBoxes = computeOpponentFormation(m.opponentPaddle, m.oppDef.style, m.elapsed, ROOM);

    if (m.oppDef.style === 'bono') {
      m.bonoDecoy = { x: -m.ball.x * 0.8, z: m.ball.z };
    }

    if (m.stickyTimer > 0) {
      m.stickyTimer -= dt;
      m.ball.x = pad.x;
      m.ball.y = pad.y;
      m.ball.z = 0.32;
      if (m.stickyTimer <= 0) {
        releaseStickyBall(m);
      }
      return;
    }

    if (m.phase === 'awaiting_serve') {
      if (m.score.server === 'opponent') {
        m.serveAutoTimer -= dt;
        if (m.serveAutoTimer <= 0) {
          launchServe();
        }
      }
    } else if (m.phase === 'point_pause') {
      m.phaseTimer -= dt;
      if (m.phaseTimer <= 0) {
        if (m.score.winner && scoreAnnouncer.busy() && (m.speechWait = (m.speechWait || 0) + dt) < 5) {
          m.phaseTimer = 0.05; // let the win call and commentary finish (capped at 5s)
        } else if (m.score.winner) {
          m.phase = 'done';
          input.exitPointerLock();
          syncAudioTrack();
          finishMatch(m.score.winner === 'player');
        } else {
          m.phase = 'awaiting_serve';
          m.serveAutoTimer = 0.85;
          m.ball = createBall({ x: 0, y: 0.2, z: m.score.server === 'player' ? 0.8 : ROOM.opponentZ - 0.8, vz: 0 });
          const callNames = scoreCallNames(m);
          m.announcer = `${getScoreCall(m.score, callNames)} ${m.score.server === 'player' ? `${callNames.player} to serve.` : `${callNames.opponent} to serve.`}`;
        }
      }
    } else if (m.phase === 'rally') {
      if (m.oppDef.id === 'huey_morgan' && m.ball.vz < 0 && m.ball.z < 8.5 && !m.hueyShiftedThisFlight) {
        m.hueyShiftedThisFlight = true;
        m.ball.vz *= m.rng() < 0.5 ? 0.84 : 1.16;
      }
      if (m.oppDef.id === 'laurie_anderson' && m.ball.vz < 0 && m.ball.z < 7.5 && !m.laurieShiftedThisFlight) {
        m.laurieShiftedThisFlight = true;
        m.ball.vz *= m.rng() < 0.5 ? 0.90 : 1.12;
      }

      const tempo = getTempoByIndex(m.tempoIndex);
      const playerServeTolerance = m.rallyHits === 0 && m.serveReturnBoostLeft
        ? 1 + (ctx.saveDoc.upgradeLevels.serveWindow || 0) * 0.06
        : 1.0;

      const effPaddle = playerServeTolerance > 1
        ? { ...m.playerPaddle, width: m.playerPaddle.width * playerServeTolerance, height: m.playerPaddle.height * playerServeTolerance }
        : m.playerPaddle;

      const timedOpts = { windowSec: m.reapWindow, fireDurationSec: m.fireDuration };
      const w = m.warmup || getMatchWarmupTuning(2);
      const { events, scoredBy } = stepBallPhysics(m.ball, effPaddle, m.opponentPaddle, dt, {
        gravityY: m.gravityY,
        spinMultiplier: m.spinMultiplier,
        speedMultiplier: timedStrikeBoost(m.timed, m.elapsed, timedOpts),
        playerReturnSpeedScale: m.playerReturnSpeedScale || 1.0,
        playerAngleScale: m.playerAngleScale || 1.0,
        maxZSpeed: 28 * tempo.speedScale * w.ballSpeedScale,
        minZSpeed: 9.5 * tempo.speedScale * w.ballSpeedScale,
        opponentBoxes: m.opponentBoxes,
        opponentSpinBias: (m.oppDef.spinBias || 0) * w.spinBiasScale,
        opponentReturnSpeedScale: (m.oppDef.returnSpeedScale || 1.0) * w.opponentReturnScale,
        opponentAngleScale: w.opponentAngleScale,
      });

      if (tel) {
        const spd = Math.hypot(m.ball.vx, m.ball.vy, m.ball.vz);
        if (spd > tel.peakBallSpeed) tel.peakBallSpeed = spd;
      }

      for (const ev of events) {
        audio.playImpact(ev);
        if (ev.type === 'paddle') {
          m.rallyHits += 1;
          if (m.rallyHits > m.bestRally) m.bestRally = m.rallyHits;
          { const rc = commentary.onRally(m.rallyHits, commentNames(m)); if (rc) sayComment(m, rc, { queue: false }); }
          m.hueyShiftedThisFlight = false;
          m.laurieShiftedThisFlight = false;
          if (tel) tel.hits[ev.side] += 1;
          if (ev.side === 'player') {
            const prevClickAt = m.timed.lastClickAt;
            const wasOnFireBefore = m.onFire;
            const res = timedStrikeContact(m.timed, m.elapsed, timedOpts);
            if (res.timed) {
              if (tel && prevClickAt !== null) {
                tel.timed.earlyHits += 1;
                if (tel.timed.deltasMs.length < 40) {
                  tel.timed.deltasMs.push(Math.round((prevClickAt - m.elapsed) * 1000));
                }
              }
              if (res.firedUp) {
                handleOnFireActivation(m);
              } else {
                m.announcer = 'Reap! Faster return!';
              }
              triggerReapFeedback(m, ev.x, ev.y, ev.z, res);
            } else if (res.mistimed) {
              if (tel) {
                tel.timed.mistimedEarly += 1;
                if (prevClickAt !== null && tel.timed.deltasMs.length < 40) {
                  tel.timed.deltasMs.push(Math.round((prevClickAt - m.elapsed) * 1000));
                }
                if (wasOnFireBefore) tel.timed.fireMistimed += 1;
              }
              m.announcer = 'Mistimed! Streak gone, but the return stands.';
            }
          }
          if (ev.side === 'player' && m.stickyEnabled && m.rallyHits > 1) {
            m.stickyTimer = 0.28;
            m.ball.omegaX = 0;
            m.ball.omegaY = 0;
            m.ball.omegaZ = 0;
            if (tel) tel.stickyCatches += 1;
          }
          m.flashes.push({
            x: ev.x, y: ev.y, z: ev.z,
            radius: 0.9,
            alpha: REDUCED_MOTION ? 0.6 : 0.95,
            color: ev.side === 'player' ? '#f7f7f7' : m.actDef.accent,
          });
          spawnParticles(ev.x, ev.y, ev.z, ev.side === 'player' ? '#f7f7f7' : m.actDef.accent, REDUCED_MOTION ? 4 : 10);

          if (m.rallyHits % m.mode.rampEveryHits === 0 && m.tempoIndex < (m.maxTempoIndex ?? m.mode.maxTempoIndex)) {
            m.tempoIndex += 1;
            if (tel && m.tempoIndex > tel.peakTempoIdx) tel.peakTempoIdx = m.tempoIndex;
            syncAudioTrack();
          }
        } else if (ev.type === 'wall') {
          const heavyFloor = ev.surface === 'floor' && m.gravityY <= -STRONG_GRAVITY_THRESHOLD;
          const heavyCeil = ev.surface === 'ceiling' && m.gravityY > 0;
          if (heavyFloor || heavyCeil) {
            const col = heavyCeil ? '#ffd426' : '#ff6a1a';
            m.flashes.push({
              x: ev.x, y: ev.y, z: ev.z,
              radius: 0.65,
              alpha: REDUCED_MOTION ? 0.45 : 0.72,
              color: col,
            });
            spawnParticles(ev.x, ev.y, ev.z, col, REDUCED_MOTION ? 2 : 7);
          } else if (!REDUCED_MOTION) {
            spawnParticles(ev.x, ev.y, ev.z, '#1c95da', 4);
          }
        } else if (ev.type === 'miss') {
          if (tel) {
            tel.lastMissShot = {
              pt: m.score.pointNumber + 1,
              rallyHits: m.rallyHits,
              vz: Number(m.ball.vz.toFixed(2)),
              x: Number(ev.x.toFixed(2)),
              spinX: Number(m.ball.spinX.toFixed(2)),
              onFire: m.onFire,
            };
          }
          if (!REDUCED_MOTION) m.shake.mag = 0.08;
          spawnParticles(ev.x, ev.y, ev.z, '#e22319', REDUCED_MOTION ? 6 : 16);
        }
      }

      const wasFireBeforeSweep = m.onFire;
      const sweep = timedStrikeFrame(m.timed, m.elapsed, timedOpts);
      if (sweep.mistimed) {
        m.announcer = 'Mistimed! Streak gone, but the return stands.';
        if (tel) {
          tel.timed.mistimedExpired += 1;
          if (wasFireBeforeSweep) tel.timed.fireMistimed += 1;
        }
      }
      if (sweep.fireEnded && tel) {
        tel.timed.fireTimeouts += 1;
      }
      m.onFire = isOnFire(m.timed, m.elapsed);

      if (scoredBy) {
        const wasOnFireAtPointEnd = m.onFire;
        if (tel) {
          if (tel.rallyLens.length < 60) tel.rallyLens.push(m.rallyHits);
          if (wasOnFireAtPointEnd) {
            tel.timed.firePointEnds += 1;
            if (scoredBy === 'player') tel.timed.firePointsWon += 1;
          }
          const shot = tel.lastMissShot;
          tel.lastMissShot = null;
          if (shot) {
            if (scoredBy === 'opponent' && tel.playerMisses.length < 30) {
              if (m.secondChanceLeft > 0) shot.secondChance = true;
              tel.playerMisses.push(shot);
            } else if (scoredBy === 'player' && tel.oppMisses.length < 30) {
              tel.oppMisses.push(shot);
            }
          }
        }
        timedStrikePointEnd(m.timed);
        m.onFire = false;
        if (scoredBy === 'opponent' && m.secondChanceLeft > 0) {
          m.secondChanceLeft -= 1;
          if (tel) tel.secondChanceUsed = true;
          m.announcer = `Second Chance! Point replayed. ${getScoreCall(m.score, scoreCallNames(m))}`;
          scoreAnnouncer.say(`Second chance. ${getSpokenScoreCall(m.score, scoreCallNames(m))}`);
          m.phase = 'awaiting_serve';
          m.serveAutoTimer = 0.85;
          m.ball = createBall({ x: 0, y: 0.2, z: m.score.server === 'player' ? 0.8 : ROOM.opponentZ - 0.8, vz: 0 });
        } else {
          m.score = scorePoint(m.score, scoredBy);
          m.pointFlashKind = scoredBy === 'player' ? 'win' : 'loss';
          m.pointFlashTimer = REDUCED_MOTION ? 0 : 0.42;
          if (!REDUCED_MOTION) {
            const targetScoreEl = scoredBy === 'player' ? scorePlayerEl : scoreOppEl;
            if (targetScoreEl) {
              targetScoreEl.classList.remove('score-pulse');
              void targetScoreEl.offsetWidth;
              targetScoreEl.classList.add('score-pulse');
              targetScoreEl.onanimationend = () => targetScoreEl.classList.remove('score-pulse');
            }
          }
          m.announcer = getScoreCall(m.score, scoreCallNames(m));
          scoreAnnouncer.say(getSpokenScoreCall(m.score, scoreCallNames(m)));
          const flawless = m.score.winner === 'player' && m.score.opponentPoints === 0;
          if (flawless) {
            m.flawless = true;
            m.announcer = `${m.announcer} Flawless victory!`;
            scoreAnnouncer.say('Flawless victory!', { queue: true });
            showFlawlessBanner();
          } else {
            sayComment(m, m.score.winner ? commentary.onMatchEnd(m.score, commentNames(m)) : commentary.onPoint(m.score, scoredBy, commentNames(m)), { queue: true, append: true });
          }
          m.phase = 'point_pause';
          m.phaseTimer = flawless && !REDUCED_MOTION ? 2.8 : flawless ? 2.0 : 1.0;
          m.tempoIndex = Math.min(m.maxTempoIndex ?? m.mode.maxTempoIndex, (m.startTempoIndex ?? m.mode.startTempoIndex(m.oppDef.act)) + Math.floor(m.score.deuceCount / 2));
          if (tel && m.tempoIndex > tel.peakTempoIdx) tel.peakTempoIdx = m.tempoIndex;
          syncAudioTrack();
        }
      }
    }

    if (m.pointFlashTimer > 0) {
      m.pointFlashTimer = Math.max(0, m.pointFlashTimer - dt);
    }

    if (m.reapFlashTimer > 0) {
      m.reapFlashTimer = Math.max(0, m.reapFlashTimer - dt);
    }
    for (let i = m.flashes.length - 1; i >= 0; i--) {
      m.flashes[i].alpha -= dt * 2.4;
      m.flashes[i].radius += dt * 2.2;
      if (m.flashes[i].alpha <= 0) m.flashes.splice(i, 1);
    }
    for (let i = m.particles.length - 1; i >= 0; i--) {
      const p = m.particles[i];
      if (p.rise) p.vy += 2.4 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.life -= dt * 2.2;
      if (p.life <= 0) m.particles.splice(i, 1);
    }
    if (m.phase === 'rally') {
      stepBallOrientation(m.ballQuat, m.ball, dt, { reducedMotion: REDUCED_MOTION });
      m.ballTrail.push({ x: m.ball.x, y: m.ball.y, z: m.ball.z });
      if (m.ballTrail.length > 14) m.ballTrail.shift();
      if (m.onFire && m.particles.length < 240) {
        spawnFireEmbers(m.ball.x, m.ball.y, m.ball.z, REDUCED_MOTION ? 1 : 3, false);
      }
    }
    if (m.shake.mag > 0.001) {
      m.shake.x = (Math.random() - 0.5) * m.shake.mag;
      m.shake.y = (Math.random() - 0.5) * m.shake.mag;
      m.shake.mag *= Math.exp(-14 * dt);
    } else {
      m.shake.x = 0;
      m.shake.y = 0;
      m.shake.mag = 0;
    }
  }

  function frame(now) {
    try {
      frameBody(now);
      frameErrorCount = 0;
    } catch (err) {
      // One bad frame must never freeze the loop for good: log it, pause a live match, keep ticking.
      frameErrorCount += 1;
      if (frameErrorCount <= 5) diagError('frame', (err && err.message) || String(err), err && err.stack);
      if (ctx.screen === 'playing') pauseMatch('frame-error');
    }
    requestAnimationFrame(frame);
  }

  function frameBody(now) {
    const rawFrameMs = Math.max(0, now - lastTime);
    const rawDt = rawFrameMs / 1000;
    lastTime = now;
    const clampedDt = Math.min(rawDt, 0.05);

    const inp = input.update(clampedDt);
    setHudText(padHint, inp.padConnected
      ? `PAD: CONNECTED (${inp.padId.slice(0, 22)})`
      : 'PAD: NOT DETECTED');

    const activePattern = resolveActiveBallPattern(getEffectiveSaveDoc(ctx));

    const rmNow = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)').matches : REDUCED_MOTION;
    const camId = ctx.saveDoc.settings.camera;
    const railW = ctx.getRailWidth ? ctx.getRailWidth() : 0;

    if (ctx.screen === 'playing' && ctx.matchState) {
      lastIdleRenderKey = '';
      const m = ctx.matchState;
      const tel = m.telemetry;
      if (tel) {
        if (tel.skipNextPerfSample) {
          tel.skipNextPerfSample = false;
        } else {
          tel.perf.frames += 1;
          tel.perf.dtSumMs += rawFrameMs;
          if (rawFrameMs > tel.perf.dtMaxMs) tel.perf.dtMaxMs = rawFrameMs;
          if (rawFrameMs > 25) tel.perf.slow25ms += 1;
          if (rawFrameMs > 40) tel.perf.hitch40ms += 1;
          if (inp.method in tel.inputCounts) tel.inputCounts[inp.method] += 1;
        }
      }
      if (inp.mode === 'absolute') {
        const prevPx = m.playerPaddle.x;
        const prevPy = m.playerPaddle.y;
        applyMouseSample(m.playerPaddle, inp, clampedDt);
        if (tel && m.phase === 'rally' && m.hasMouseSample) {
          const swEl = Math.max(clampedDt, 1 / 240);
          const rawSw = Math.hypot((m.playerPaddle.x - prevPx) / swEl, (m.playerPaddle.y - prevPy) / swEl);
          if (rawSw > tel.swipe.maxSpeed) tel.swipe.maxSpeed = rawSw;
          if (rawSw > 24.001) tel.swipe.clampedCount += 1;
        }
        m.hasMouseSample = true;
      }
      accumulator += clampedDt;
      while (accumulator >= FIXED_DT) {
        stepFixed(FIXED_DT, inp);
        accumulator -= FIXED_DT;
      }
      const liveM = ctx.matchState || m;
      ctx.cameraPose = stepCameraPose(camId, ctx.cameraPose, {
        paddleX: liveM.playerPaddle?.x || 0,
        paddleY: liveM.playerPaddle?.y || 0,
        ballX: liveM.ball?.x || 0,
        ballY: liveM.ball?.y || 0,
        dt: clampedDt,
        reducedMotion: rmNow,
      });
      audio.setCameraListener?.(ctx.cameraPose);
      audio.updateBallVoice(liveM.ball, liveM.phase === 'rally');
      if (ctx.matchState) {
        ctx.matchState.ballPattern = activePattern;
        ctx.matchState.cameraPose = ctx.cameraPose;
        ctx.matchState.railWidth = railW;
        ctx.matchState.reducedMotion = rmNow;
        renderer.renderMatch(ctx.matchState);
      }
    } else {
      ctx.cameraPose = stepCameraPose(camId, ctx.cameraPose, {
        paddleX: 0,
        paddleY: 0,
        ballX: 0,
        ballY: 0,
        dt: clampedDt,
        reducedMotion: rmNow,
      });
      audio.setCameraListener?.(ctx.cameraPose);
      audio.updateBallVoice({ x: 0, y: 0, z: 8, vx: 0, vy: 0, vz: 0 }, false);
      if (ctx.matchState) {
        ctx.matchState.ballPattern = activePattern;
        ctx.matchState.cameraPose = ctx.cameraPose;
        ctx.matchState.railWidth = railW;
        ctx.matchState.reducedMotion = rmNow;
        const idleKey = `m:${ctx.screen}:${activePattern}:${ctx.cameraPose.id}:${railW}:${document.body.dataset.skin || ''}|${els.canvas?.width || 0}x${els.canvas?.height || 0}:${ctx.matchState.elapsed}:${ctx.matchState.oppDef?.id}:${ctx.matchState.oppDef?.act}`;
        if (idleKey !== lastIdleRenderKey) {
          lastIdleRenderKey = idleKey;
          renderer.renderMatch(ctx.matchState);
        }
      } else if (rmNow) {
        const idleKey = `i:${ctx.screen}:${activePattern}:${ctx.cameraPose.id}:${railW}:${document.body.dataset.skin || ''}|${els.canvas?.width || 0}x${els.canvas?.height || 0}`;
        if (idleKey !== lastIdleRenderKey) {
          lastIdleRenderKey = idleKey;
          renderer.renderMatch({
            ball: createBall({ x: 0, y: 0.3, z: 12 }),
            ballQuat: idleBallQuat,
            ballPattern: activePattern,
            playerPaddle: createPaddle(),
            opponentPaddle: createPaddle(),
            cameraPose: ctx.cameraPose,
            railWidth: railW,
            reducedMotion: true,
          });
        }
      } else {
        lastIdleRenderKey = '';
        stepBallOrientation(idleBallQuat, PREVIEW_SPIN_BALL, clampedDt * 0.55, { reducedMotion: false });
        renderer.renderMatch({
          ball: createBall({ x: Math.sin(now * 0.001) * 1.5, y: 0.3, z: 8 + Math.cos(now * 0.001) * 4 }),
          ballQuat: idleBallQuat,
          ballPattern: activePattern,
          playerPaddle: createPaddle(),
          opponentPaddle: createPaddle(),
          cameraPose: ctx.cameraPose,
          railWidth: railW,
          reducedMotion: false,
        });
      }
      renderSettingsBallPreview(ctx, clampedDt);
    }

    updateHud(activePattern);
  }

  return {
    flushMatchTelemetry,
    resumeSavedRun,
    startNewRun,
    beginCurrentMatch,
    launchServe,
    syncAudioTrack,
    handleOnFireActivation,
    triggerReapFeedback,
    releaseStickyBall,
    pauseMatch,
    resumeMatch,
    closeSettings,
    closeUpgrades,
    frame,
  };
}
