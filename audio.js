import {
  ROOM,
  gameToAudioCoords,
  computeDistanceGain,
  computeDopplerRate,
  quantizeToNextStep,
  createVoiceTracker,
  pickScaleMidi,
  midiToFreq,
} from './logic.js';
import { computeCameraBasis } from './camera.js';

/**
 * Procedural 3D Spatial Web Audio + Layered Detroit House Sequencer.
 * Zero external samples. Starts strictly after user gesture.
 */
export function createAudioEngine(getSettings, { contextFactory = null } = {}) {
  let ctx = null;
  let masterGain = null;
  let limiter = null;
  let musicBus = null;
  let musicDuckGain = null;
  let sfxBus = null;
  let delayNode = null;
  let delayFeedback = null;

  // Continuous ball voice
  let ballOsc = null;
  let ballFilter = null;
  let ballGain = null;
  let ballPanner = null;
  let ballVoiceActive = false;
  let musicDuckedForBall = false;

  // Sequencer state
  let seqTimer = null;
  let gridStartSec = 0;
  let currentStep = 0;
  let nextStepTime = 0;
  let bpm = 124;
  let rootMidi = 45; // A2
  let rallyHits = 0;
  let matchIntensity = 0;
  let currentAct = 1;
  let opponentId = '';
  let louPhase = 1;
  let isPlayingMatch = false;
  let isDeuceBreakdown = false;
  let muted = false;
  let lastQuantizedStep = -1;
  let quantizedOnStepCount = 0;
  let fillBarsRemaining = 0;
  let pendingStinger = null; // 'win' | 'loss' | null
  // Optional player-loaded lead line (see midi.js). Null means the built-in house track only.
  let motif = null;
  let motifByStep = null;
  let motifCursor = 0;
  let lfsrShortBuf = null;
  let lfsrLongBuf = null;
  let activeOutputChannels = 2;
  let atmosRoomInput = null;
  let atmosWetGain = null;

  function getSpatialMode() {
    const m = getSettings?.()?.spatialMode;
    return m === 'speakers' || m === 'atmos' ? m : 'hrtf';
  }

  function setNodeSpeakerChannels(node) {
    if (!node) return;
    try {
      node.channelCountMode = 'max';
      node.channelInterpretation = 'speakers';
    } catch {
      // ignore read-only channel metadata in mock/locked contexts
    }
  }

  const tracker = createVoiceTracker({ maxVoices: 24, minSurfaceIntervalMs: 40 });
  let nextVoiceId = 1;

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = contextFactory ? null : (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx && !contextFactory) return null;

    try {
      ctx = contextFactory ? contextFactory() : new AudioCtx();
      masterGain = ctx.createGain();
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.08;

      musicBus = ctx.createGain();
      musicDuckGain = ctx.createGain();
      sfxBus = ctx.createGain();
      setNodeSpeakerChannels(masterGain);
      setNodeSpeakerChannels(limiter);
      setNodeSpeakerChannels(musicBus);
      setNodeSpeakerChannels(musicDuckGain);
      setNodeSpeakerChannels(sfxBus);

      // Subtle Detroit house tape-style echo bus
      delayNode = ctx.createDelay(1.0);
      delayNode.delayTime.value = (60 / 124) * 0.75; // dotted 8th feel
      delayFeedback = ctx.createGain();
      delayFeedback.gain.value = 0.24;
      const delayFilter = ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 2200;
      delayNode.connect(delayFilter);
      delayFilter.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayFilter.connect(musicBus);

      // Dolby Atmos / Spatial Surround early-reflection room bus (silent unless 'atmos')
      try {
        atmosRoomInput = ctx.createGain();
        atmosWetGain = ctx.createGain();
        atmosWetGain.gain.value = 0.0001;
        const dL = ctx.createDelay(0.1);
        const dR = ctx.createDelay(0.1);
        dL.delayTime.value = 0.011;
        dR.delayTime.value = 0.017;
        const roomLp = ctx.createBiquadFilter();
        roomLp.type = 'lowpass';
        roomLp.frequency.value = 3400;
        atmosRoomInput.connect(dL);
        atmosRoomInput.connect(dR);
        dL.connect(roomLp);
        dR.connect(roomLp);
        roomLp.connect(atmosWetGain);
        atmosWetGain.connect(sfxBus);
      } catch {
        atmosRoomInput = null;
        atmosWetGain = null;
      }

      musicBus.connect(musicDuckGain);
      musicDuckGain.connect(masterGain);
      sfxBus.connect(masterGain);
      masterGain.connect(limiter);
      limiter.connect(ctx.destination);

      setListenerPosition(0, 0, ROOM.cameraZ);
      applySpatialMode();
      initBallVoice();
      initChipNoiseBuffers();
      applyVolumes();
      gridStartSec = ctx.currentTime + 0.05;
      nextStepTime = gridStartSec;
      startSequencerLoop();
      return ctx;
    } catch {
      ctx = null;
      return null;
    }
  }

  let listenerBasis = computeCameraBasis({ x: 0, y: 0, z: ROOM.cameraZ }, { x: 0, y: 0, z: 7.0 });

  function applyListenerBasis() {
    if (!ctx) return;
    const L = ctx.listener;
    const ac = gameToAudioCoords(listenerBasis.pos.x, listenerBasis.pos.y, listenerBasis.pos.z);
    const fx = listenerBasis.forward.x;
    const fy = listenerBasis.forward.y;
    const fz = -listenerBasis.forward.z;
    const ux = listenerBasis.up.x;
    const uy = listenerBasis.up.y;
    const uz = -listenerBasis.up.z;
    if (L.positionX) {
      L.positionX.value = ac.x;
      L.positionY.value = ac.y;
      L.positionZ.value = ac.z;
      L.forwardX.value = fx;
      L.forwardY.value = fy;
      L.forwardZ.value = fz;
      L.upX.value = ux;
      L.upY.value = uy;
      L.upZ.value = uz;
    } else if (L.setPosition) {
      L.setPosition(ac.x, ac.y, ac.z);
      L.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  function setListenerPosition(x, y, z) {
    listenerBasis = computeCameraBasis({ x, y, z }, { x: 0, y: 0, z: 7.0 });
    applyListenerBasis();
  }

  function setCameraListener(pose) {
    if (!pose || !pose.pos || !pose.lookAt) return;
    listenerBasis = computeCameraBasis(pose.pos, pose.lookAt);
    applyListenerBasis();
  }

  function applySpatialMode() {
    const mode = getSpatialMode();
    if (!ctx) return;
    const dest = ctx.destination;
    const maxCh = typeof dest?.maxChannelCount === 'number' ? dest.maxChannelCount : 2;
    let nextChannels = 2;
    if (mode === 'atmos' && maxCh >= 6 && typeof ctx.createChannelMerger === 'function') {
      nextChannels = maxCh >= 8 ? 8 : 6;
      try {
        dest.channelCountMode = 'explicit';
        dest.channelInterpretation = 'speakers';
        dest.channelCount = nextChannels;
      } catch {
        nextChannels = 2;
      }
    } else {
      try {
        if (dest) dest.channelCount = Math.min(2, maxCh || 2);
      } catch {
        // ignore read-only destination channelCount in offline/mock contexts
      }
    }
    activeOutputChannels = nextChannels;
    if (atmosWetGain) {
      atmosWetGain.gain.setTargetAtTime(mode === 'atmos' ? 0.24 : 0.0001, ctx.currentTime, 0.03);
    }
    rebuildBallPannerIfNeeded();
  }

  function getSpatialStatus() {
    const mode = getSpatialMode();
    if (mode === 'atmos') {
      if (ctx && activeOutputChannels >= 8) {
        return 'Dolby Atmos / Spatial Surround active (7.1 discrete multichannel output + height cues).';
      }
      if (ctx && activeOutputChannels >= 6) {
        return 'Dolby Atmos / Spatial Surround active (5.1 discrete multichannel output + height cues).';
      }
      return 'Dolby Atmos mode active (3D height & room spatialization; automatically uses 5.1/7.1 when exposed by your browser/OS).';
    }
    if (mode === 'speakers') {
      return 'Stereo Speakers active — classic left/right equal-power stereo.';
    }
    return 'Headphones (HRTF) active — binaural 3D positioning for stereo headphones.';
  }

  function createSpatialNode(mode = getSpatialMode()) {
    if (!ctx) return null;
    const modeKey = `${mode}:${activeOutputChannels}`;

    if (mode === 'atmos' && activeOutputChannels >= 6 && typeof ctx.createChannelMerger === 'function') {
      try {
        const input = ctx.createGain();
        const elevFilter = ctx.createBiquadFilter();
        elevFilter.type = 'highshelf';
        elevFilter.frequency.value = 7200;
        elevFilter.gain.value = 0;

        const lfeLp = ctx.createBiquadFilter();
        lfeLp.type = 'lowpass';
        lfeLp.frequency.value = 110;

        const chNames = activeOutputChannels >= 8
          ? ['fl', 'fr', 'c', 'lfe', 'sl', 'sr', 'bl', 'br']
          : ['fl', 'fr', 'c', 'lfe', 'sl', 'sr'];
        const gains = {};
        const nodes = [input, elevFilter, lfeLp];
        const merger = ctx.createChannelMerger(activeOutputChannels);
        nodes.push(merger);

        input.connect(elevFilter);
        chNames.forEach((name, idx) => {
          const g = ctx.createGain();
          g.gain.value = 0;
          gains[name] = g;
          nodes.push(g);
          if (name === 'lfe') {
            elevFilter.connect(lfeLp);
            lfeLp.connect(g);
          } else {
            elevFilter.connect(g);
          }
          g.connect(merger, 0, idx);
        });

        let roomSend = null;
        if (atmosRoomInput) {
          roomSend = ctx.createGain();
          roomSend.gain.value = 0.18;
          elevFilter.connect(roomSend);
          roomSend.connect(atmosRoomInput);
          nodes.push(roomSend);
        }

        return {
          kind: 'atmos-multi',
          modeKey,
          node: input,
          outNode: merger,
          elevFilter,
          gains,
          nodes,
        };
      } catch {
        // fall through to HRTF / binaural
      }
    }

    if (mode === 'atmos' && typeof ctx.createPanner === 'function') {
      try {
        const elevFilter = ctx.createBiquadFilter();
        elevFilter.type = 'highshelf';
        elevFilter.frequency.value = 7200;
        elevFilter.gain.value = 0;
        const p = ctx.createPanner();
        p.panningModel = 'HRTF';
        p.distanceModel = 'inverse';
        p.refDistance = 3.0;
        p.maxDistance = 30;
        p.rolloffFactor = 0.95;
        elevFilter.connect(p);
        const nodes = [elevFilter, p];
        if (atmosRoomInput) {
          const roomSend = ctx.createGain();
          roomSend.gain.value = 0.22;
          elevFilter.connect(roomSend);
          roomSend.connect(atmosRoomInput);
          nodes.push(roomSend);
        }
        return { kind: 'atmos-binaural', modeKey, node: elevFilter, outNode: p, elevFilter, panner: p, nodes };
      } catch {
        // fall through
      }
    }

    if (mode !== 'speakers' && typeof ctx.createPanner === 'function') {
      try {
        const p = ctx.createPanner();
        p.panningModel = 'HRTF';
        p.distanceModel = 'inverse';
        p.refDistance = 2.6;
        p.maxDistance = 28;
        p.rolloffFactor = 1.15;
        return { kind: 'hrtf', modeKey, node: p, outNode: p, nodes: [p] };
      } catch {
        // fall through
      }
    }

    const sp = ctx.createStereoPanner();
    const dg = ctx.createGain();
    sp.connect(dg);
    return { kind: 'stereo', modeKey, node: sp, outNode: dg, gainNode: dg, nodes: [sp, dg] };
  }

  function setSpatialParam(audioParam, val, t, immediate) {
    if (immediate) audioParam.setValueAtTime(val, t);
    else audioParam.setTargetAtTime(val, t, 0.015);
  }

  function positionSpatialNode(spatial, x, y, z, immediate = false) {
    if (!ctx || !spatial) return;
    const ac = gameToAudioCoords(x, y, z);
    const { pos, right, up, forward } = listenerBasis;
    const dx = x - pos.x;
    const dy = y - pos.y;
    const dz = z - pos.z;
    const dist = Math.hypot(dx, dy, dz);
    const camRight = dx * right.x + dy * right.y + dz * right.z;
    const camUp = dx * up.x + dy * up.y + dz * up.z;
    const camFwd = dx * forward.x + dy * forward.y + dz * forward.z;
    const t = ctx.currentTime;
    if (spatial.kind === 'atmos-multi') {
      const nx = Math.max(-1, Math.min(1, camRight / ROOM.halfW));
      const ny = Math.max(-1, Math.min(1, camUp / ROOM.halfH));
      const nz = Math.max(0, Math.min(1, (camFwd - 2.0) / ROOM.depth));
      const distG = computeDistanceGain(dist);
      const left = Math.max(0, (1 - nx) * 0.5);
      const rightGain = Math.max(0, (1 + nx) * 0.5);
      const centerAmt = Math.max(0, 1 - Math.abs(nx) * 1.45);
      const frontAmt = Math.min(1, nz * 1.15);
      const sideAmt = Math.max(0.15, 1 - Math.abs(nz - 0.35) * 1.6);
      const backAmt = Math.max(0, 1 - nz * 1.55);

      const g = spatial.gains;
      setSpatialParam(g.fl.gain, distG * left * frontAmt, t, immediate);
      setSpatialParam(g.fr.gain, distG * rightGain * frontAmt, t, immediate);
      setSpatialParam(g.c.gain, distG * centerAmt * frontAmt * 0.7, t, immediate);
      setSpatialParam(g.lfe.gain, distG * 0.35, t, immediate);
      setSpatialParam(g.sl.gain, distG * left * sideAmt * 0.85, t, immediate);
      setSpatialParam(g.sr.gain, distG * rightGain * sideAmt * 0.85, t, immediate);
      if (g.bl && g.br) {
        setSpatialParam(g.bl.gain, distG * left * backAmt * 0.85, t, immediate);
        setSpatialParam(g.br.gain, distG * rightGain * backAmt * 0.85, t, immediate);
      }
      setSpatialParam(spatial.elevFilter.gain, ny * 3.5 + 1.0, t, immediate);
    } else if (spatial.kind === 'atmos-binaural') {
      const ny = Math.max(-1, Math.min(1, camUp / ROOM.halfH));
      setSpatialParam(spatial.elevFilter.gain, ny * 3.5 + 1.0, t, immediate);
      const p = spatial.panner;
      if (p.positionX) {
        setSpatialParam(p.positionX, ac.x, t, immediate);
        setSpatialParam(p.positionY, ac.y, t, immediate);
        setSpatialParam(p.positionZ, ac.z, t, immediate);
      } else if (p.setPosition) {
        p.setPosition(ac.x, ac.y, ac.z);
      }
    } else if (spatial.kind === 'hrtf') {
      const p = spatial.node;
      if (p.positionX) {
        setSpatialParam(p.positionX, ac.x, t, immediate);
        setSpatialParam(p.positionY, ac.y, t, immediate);
        setSpatialParam(p.positionZ, ac.z, t, immediate);
      } else if (p.setPosition) {
        p.setPosition(ac.x, ac.y, ac.z);
      }
    } else {
      const pan = Math.max(-1, Math.min(1, camRight / ROOM.halfW));
      const g = computeDistanceGain(dist);
      setSpatialParam(spatial.node.pan, pan, t, immediate);
      setSpatialParam(spatial.gainNode.gain, g, t, immediate);
    }
  }

  function disconnectSpatial(spatial) {
    if (!spatial) return;
    for (const n of spatial.nodes || [spatial.node, spatial.gainNode]) {
      try { if (n) n.disconnect(); } catch { /* ignore */ }
    }
  }

  function initBallVoice() {
    if (!ctx) return;
    ballOsc = ctx.createOscillator();
    ballOsc.type = 'triangle';
    ballOsc.frequency.value = 180;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 175;

    ballFilter = ctx.createBiquadFilter();
    ballFilter.type = 'lowpass';
    ballFilter.frequency.value = 900;
    ballFilter.Q.value = 1.6;

    ballGain = ctx.createGain();
    ballGain.gain.value = 0.0001;

    ballPanner = createSpatialNode(getSpatialMode());
    ballOsc.connect(hp);
    hp.connect(ballFilter);
    ballFilter.connect(ballGain);

    ballGain.connect(ballPanner.node);
    (ballPanner.outNode || ballPanner.node).connect(sfxBus);
    ballOsc.start();
    ballVoiceActive = false;
    musicDuckedForBall = false;
  }

  function rebuildBallPannerIfNeeded() {
    if (!ctx || !ballGain) return;
    const wantKey = `${getSpatialMode()}:${activeOutputChannels}`;
    if (ballPanner?.modeKey !== wantKey) {
      try {
        ballGain.disconnect();
      } catch {
        // ignore
      }
      disconnectSpatial(ballPanner);
      ballPanner = createSpatialNode(getSpatialMode());
      ballGain.connect(ballPanner.node);
      (ballPanner.outNode || ballPanner.node).connect(sfxBus);
    }
  }

  function updateBallVoice(ball, active) {
    if (!ctx || !ballGain || !ballOsc || !ballFilter) return;
    rebuildBallPannerIfNeeded();
    const t = ctx.currentTime;
    if (!active) {
      if (ballVoiceActive) {
        ballVoiceActive = false;
        ballGain.gain.setTargetAtTime(0.0001, t, 0.04);
      }
      if (musicDuckedForBall) {
        musicDuckedForBall = false;
        musicDuckGain.gain.setTargetAtTime(1.0, t, 0.14);
      }
      return;
    }
    ballVoiceActive = true;
    positionSpatialNode(ballPanner, ball.x, ball.y, ball.z, false);
    const lp = listenerBasis.pos;
    const dist = Math.hypot(ball.x - lp.x, ball.y - lp.y, ball.z - lp.z);
    const doppler = computeDopplerRate(
      { x: ball.x, y: ball.y, z: ball.z },
      { x: ball.vx, y: ball.vy, z: ball.vz },
      lp
    );
    const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
    const baseFreq = 165 + Math.min(180, speed * 5.2);
    ballOsc.frequency.setTargetAtTime(baseFreq * doppler, t, 0.02);

    const nearFactor = Math.max(0, Math.min(1, 1 - ball.z / ROOM.depth));
    ballFilter.frequency.setTargetAtTime(520 + nearFactor * 2600, t, 0.025);
    ballGain.gain.setTargetAtTime(0.032 + nearFactor * 0.055, t, 0.025);

    const wantDuck = ball.vz < 0 && dist < 7.0;
    if (wantDuck !== musicDuckedForBall) {
      musicDuckedForBall = wantDuck;
      musicDuckGain.gain.setTargetAtTime(wantDuck ? 0.66 : 1.0, t, wantDuck ? 0.02 : 0.14);
    }
  }

  function applyVolumes() {
    if (!ctx || !masterGain) return;
    const s = getSettings?.() || {};
    const master = muted ? 0 : (s.masterVolume ?? 0.8);
    const music = s.musicVolume ?? 0.42;
    const sfx = s.sfxVolume ?? 0.88;
    const t = ctx.currentTime;
    masterGain.gain.setTargetAtTime(master, t, 0.02);
    musicBus.gain.setTargetAtTime(music, t, 0.02);
    sfxBus.gain.setTargetAtTime(sfx, t, 0.02);
  }

  function duckMusicBriefly(depth = 0.65) {
    if (!ctx || !musicDuckGain) return;
    const t = ctx.currentTime;
    musicDuckGain.gain.cancelScheduledValues(t);
    musicDuckGain.gain.setTargetAtTime(depth, t, 0.005);
    musicDuckGain.gain.setTargetAtTime(1.0, t + 0.06, 0.12);
  }

  function triggerOneShot(spatialPos, priority, durationSec, builderFn) {
    if (!ctx || ctx.state !== 'running') return;
    const id = nextVoiceId++;
    const nodesToClean = [];
    const voice = {
      id,
      priority,
      startedAt: ctx.currentTime,
      cleanup: () => {
        for (const n of nodesToClean) {
          try { n.disconnect(); } catch { /* ignore */ }
        }
      },
    };
    const stolen = tracker.registerVoice(voice);
    if (stolen) stolen.cleanup();

    const spatial = spatialPos ? createSpatialNode(getSpatialMode()) : null;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';

    if (spatial) {
      positionSpatialNode(spatial, spatialPos.x, spatialPos.y, spatialPos.z, true);
      const dist = Math.hypot(spatialPos.x, spatialPos.y, spatialPos.z - ROOM.cameraZ);
      filter.frequency.value = Math.max(900, 7200 - dist * 260);
      filter.connect(spatial.node);
      (spatial.outNode || spatial.node).connect(sfxBus);
      for (const n of spatial.nodes || [spatial.node]) nodesToClean.push(n);
    } else {
      filter.frequency.value = 8000;
      filter.connect(sfxBus);
    }
    nodesToClean.push(filter);

    builderFn(filter, nodesToClean);

    setTimeout(() => {
      tracker.releaseVoice(id);
      voice.cleanup();
    }, Math.ceil((durationSec + 0.08) * 1000));
  }

  function playImpact(event) {
    if (!ctx || ctx.state !== 'running') return;
    const nowMs = performance.now();
    const surfaceKey = event.type === 'paddle' ? `paddle-${event.side}` : `wall-${event.surface}`;
    if (!tracker.canTriggerSurface(surfaceKey, nowMs)) return;

    const now = ctx.currentTime;
    const pos = { x: event.x, y: event.y, z: event.z };

    if (event.type === 'paddle') {
      const isPlayer = event.side === 'player';
      // With a loaded motif each racket hit steps the melody forward, so rallies play the tune.
      const midi = motif ? nextMotifMidi(isPlayer ? 0 : -12) : pickScaleMidi(rootMidi + (isPlayer ? 24 : 12), rallyHits, isPlayer ? 2 : 0);
      const freq = midiToFreq(midi);
      triggerOneShot(pos, isPlayer ? 3 : 2, 0.18, (out, bag) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = isPlayer ? 'triangle' : 'square';
        osc.frequency.setValueAtTime(freq * 1.4, now);
        osc.frequency.exponentialRampToValueAtTime(freq, now + 0.035);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(isPlayer ? 0.34 : 0.26, now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.17);
        bag.push(osc, g);
      });
      duckMusicBriefly(0.68);
      rallyHits += 1;
      if (delayFeedback) {
        delayFeedback.gain.setTargetAtTime(Math.min(0.42, 0.2 + rallyHits * 0.02), now, 0.05);
      }
      scheduleQuantizedAnswer(pos, isPlayer ? 'bleep' : 'stab', motif ? midi + 12 : null);
    } else if (event.type === 'wall') {
      const offset = event.surface === 'floor' ? 0 : event.surface === 'ceiling' ? 4 : 2;
      const freq = midiToFreq(pickScaleMidi(rootMidi + 24, rallyHits, offset));
      triggerOneShot(pos, 1, 0.12, (out, bag) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.09);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.18, now + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.11);
        bag.push(osc, g);
      });
      scheduleQuantizedAnswer(pos, 'hat');
    } else if (event.type === 'miss') {
      rallyHits = 0;
      fillBarsRemaining = 1;
      if (delayFeedback) {
        delayFeedback.gain.setTargetAtTime(0.2, now, 0.05);
      }
      const isPlayerScore = event.side === 'opponent';
      triggerOneShot(pos, 4, 0.35, (out, bag) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(isPlayerScore ? 260 : 140, now);
        osc.frequency.exponentialRampToValueAtTime(isPlayerScore ? 440 : 68, now + 0.28);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.28, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.33);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.34);
        bag.push(osc, g);
      });
      duckMusicBriefly(0.55);
    }
  }

  function scheduleQuantizedAnswer(pos, kind, forcedMidi = null) {
    if (!ctx || ctx.state !== 'running') return;
    const q = quantizeToNextStep(ctx.currentTime, gridStartSec, bpm, 4);
    if (q.stepIndex !== lastQuantizedStep) {
      lastQuantizedStep = q.stepIndex;
      quantizedOnStepCount = 0;
    }
    if (quantizedOnStepCount >= 2) return;
    quantizedOnStepCount += 1;

    const when = q.stepTime;
    const midi = forcedMidi ?? pickScaleMidi(rootMidi + (kind === 'stab' ? 12 : 24), rallyHits, kind === 'bleep' ? 3 : 1);
    const freq = midiToFreq(midi);

    triggerOneShot(pos, 1, Math.max(0.25, when - ctx.currentTime + 0.2), (out, bag) => {
      if (kind === 'hat') {
        const bufSize = Math.floor(ctx.sampleRate * 0.045);
        const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 6500;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.08, when);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
        src.connect(hp);
        hp.connect(g);
        g.connect(out);
        src.start(when);
        bag.push(src, hp, g);
        return;
      }

      const osc = ctx.createOscillator();
      const f = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = kind === 'bleep' ? 'square' : 'sawtooth';
      osc.frequency.setValueAtTime(freq, when);
      f.type = 'lowpass';
      f.Q.value = 4.5;
      f.frequency.setValueAtTime(kind === 'bleep' ? 2800 : 1200, when);
      f.frequency.exponentialRampToValueAtTime(420, when + 0.14);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(0.11, when + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.15);
      osc.connect(f);
      f.connect(g);
      g.connect(out);
      osc.start(when);
      osc.stop(when + 0.16);
      bag.push(osc, f, g);
    });
  }

  // --- Sequencer (Layered Bleepy Detroit House) ---
  function triggerKick(t, gain = 0.45) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.09);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(g);
    g.connect(musicBus);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  function triggerClap(t) {
    const len = Math.floor(ctx.sampleRate * 0.09);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1650;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    src.connect(bp);
    bp.connect(g);
    g.connect(musicBus);
    src.start(t);
  }

  function triggerHat(t, open = false) {
    const dur = open ? 0.14 : 0.045;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = open ? 6200 : 7800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(open ? 0.11 : 0.055, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(hp);
    hp.connect(g);
    g.connect(musicBus);
    src.start(t);
  }

  function triggerBassOrArp(t, midi, isArp) {
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = isArp ? 'square' : 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(midi), t);
    filt.type = 'lowpass';
    filt.Q.value = isArp ? 5.2 : 2.5;
    const openBoost = Math.min(2200, rallyHits * 180);
    filt.frequency.setValueAtTime((isArp ? 1400 : 380) + openBoost, t);
    filt.frequency.exponentialRampToValueAtTime(isArp ? 320 : 120, t + 0.16);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(isArp ? 0.085 : 0.16, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (isArp ? 0.15 : 0.21));
    osc.connect(filt);
    filt.connect(g);
    g.connect(musicBus);
    if (isArp && delayNode) {
      g.connect(delayNode);
    }
    osc.start(t);
    osc.stop(t + 0.22);
  }

  function triggerChordStab(t, root, detuneCents = 6, bright = false) {
    // Minor-7th Detroit house chord stab (root, +3, +7, +10)
    const intervals = [0, 3, 7, 10];
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 3.2;
    filt.frequency.setValueAtTime(bright ? 3200 : 1900, t);
    filt.frequency.exponentialRampToValueAtTime(340, t + 0.26);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.27);
    filt.connect(g);
    g.connect(musicBus);
    if (delayNode) g.connect(delayNode);

    for (const semi of intervals) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(root + 12 + semi), t);
      osc.detune.value = (semi % 2 === 0 ? 1 : -1) * detuneCents;
      osc.connect(filt);
      osc.start(t);
      osc.stop(t + 0.28);
    }
  }

  function triggerWarmPad(t, root, dur = 1.85, third = 4) {
    const intervals = [0, third, 7, 12]; // diatonic triad + octave pad respecting chord quality
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.036, t + Math.min(0.25, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    filt.connect(g);
    g.connect(musicBus);
    for (const semi of intervals) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(root + 12 + semi), t);
      osc.connect(filt);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  const BASS_PATTERN = [0, -1, 0, -1, 3, -1, 0, -1, 5, -1, 3, -1, 7, -1, 5, 3];
  const MOTIF_BASS_PATTERN = [0, -1, 0, -1, 7, -1, 0, -1, 0, -1, 0, -1, 7, -1, 0, -1];
  const ARP_PATTERN = [12, -1, 15, 19, -1, 17, 15, -1, 12, -1, 19, -1, 22, 19, 15, -1];

  function nextMotifMidi(octaveShift = 0) {
    const n = motif.notes[motifCursor % motif.notes.length];
    motifCursor += 1;
    return n.midi + octaveShift;
  }

  function setMotif(next) {
    motif = next && next.notes?.length ? next : null;
    motifByStep = motif ? new Map(motif.notes.map(n => [n.step, n])) : null;
    motifCursor = 0;
  }

  function triggerLead(t, midi, lenSteps, octaveLayer = false) {
    const stepSec = 60 / bpm / 4;
    const dur = Math.min(0.5, Math.max(0.08, lenSteps * stepSec * 0.8));
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = octaveLayer ? 'triangle' : 'square';
    osc.frequency.setValueAtTime(midiToFreq(midi + (octaveLayer ? 12 : 0)), t);
    filt.type = 'lowpass';
    filt.Q.value = 3;
    filt.frequency.setValueAtTime(1800 + Math.min(3000, rallyHits * 260), t);
    filt.frequency.exponentialRampToValueAtTime(900, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(octaveLayer ? 0.03 : 0.065, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(filt);
    filt.connect(g);
    g.connect(musicBus);
    if (delayNode) g.connect(delayNode);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  // --- Chiptune arrangement (used whenever a lead line is loaded) ---
  // Multi-channel 8-bit/SID arrangement: punchy 2-stage kick + noise click, layered snare + toms,
  // LFSR hats/crashes, sub-triangle + filtered-pulse bass, 16th/32nd-note chord arpeggios,
  // chorus-widened pulse lead with vibrato + slapback echo, and call-and-response counter-melodies.
  const pulseWaves = new Map();
  function pulseWave(duty) {
    if (pulseWaves.has(duty)) return pulseWaves.get(duty);
    const N = 32;
    const real = new Float32Array(N);
    const imag = new Float32Array(N);
    for (let n = 1; n < N; n++) {
      real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
      imag[n] = (2 / (n * Math.PI)) * (1 - Math.cos(n * Math.PI * duty));
    }
    const w = ctx.createPeriodicWave(real, imag);
    pulseWaves.set(duty, w);
    return w;
  }

  function makeLfsrBuffer(holdSamples) {
    const len = Math.max(2048, Math.floor(ctx.sampleRate * 1.0));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let lfsr = 0x7fff;
    let val = 1;
    for (let i = 0; i < ch.length; i++) {
      if (i % holdSamples === 0) {
        const bit = ((lfsr >> 0) ^ (lfsr >> 1)) & 1;
        lfsr = (lfsr >> 1) | (bit << 14);
        val = (lfsr & 1) ? 0.95 : -0.95;
      }
      ch[i] = val;
    }
    return buf;
  }

  function initChipNoiseBuffers() {
    if (!ctx) return;
    lfsrShortBuf = makeLfsrBuffer(2);
    lfsrLongBuf = makeLfsrBuffer(4);
  }

  function connectPanned(node, pan = 0) {
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const sp = ctx.createStereoPanner();
      sp.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(sp);
      sp.connect(musicBus);
      return;
    }
    node.connect(musicBus);
  }

  function chipSection(step) {
    const bar = Math.floor((step % (motif ? motif.length : 256)) / 16);
    return Math.min(3, Math.floor(bar / 4));
  }

  function chordAt(step) {
    const bar = Math.floor((step % motif.length) / 16);
    const c = motif.chords && motif.chords[bar % motif.chords.length];
    if (c) return { root: c[0], third: c[1] === 'min' ? 3 : 4 };
    return { root: motif.tonicPitchClass, third: 4 };
  }

  function chipKick(t, gain = 0.44) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(310, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.016);
    osc.frequency.exponentialRampToValueAtTime(44, t + 0.095);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.002);
    g.gain.exponentialRampToValueAtTime(gain * 0.42, t + 0.055);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.155);
    osc.connect(g);
    g.connect(musicBus);
    osc.start(t);
    osc.stop(t + 0.165);

    if (lfsrShortBuf) {
      const src = ctx.createBufferSource();
      src.buffer = lfsrShortBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2600;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(gain * 0.28, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
      src.connect(hp);
      hp.connect(cg);
      cg.connect(musicBus);
      src.start(t);
      src.stop(t + 0.015);
    }
  }

  function chipSnare(t, gain = 0.24) {
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.05);
    og.gain.setValueAtTime(gain * 0.72, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
    osc.connect(og);
    og.connect(musicBus);
    osc.start(t);
    osc.stop(t + 0.07);

    if (lfsrLongBuf) {
      const src = ctx.createBufferSource();
      src.buffer = lfsrLongBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2200;
      bp.Q.value = 0.7;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(gain * 0.85, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.115);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(musicBus);
      src.start(t);
      src.stop(t + 0.125);
    }
  }

  function chipTom(t, startHz, endHz, gain = 0.22) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(endHz, t + 0.11);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(g);
    g.connect(musicBus);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  function chipNoise(t, { dur = 0.04, freq = 7600, q = 0.8, gain = 0.1, type = 'highpass', long = false } = {}) {
    const buf = (long ? lfsrLongBuf : lfsrShortBuf) || makeLfsrBuffer(long ? 4 : 2);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(musicBus);
    src.start(t);
    src.stop(t + dur + 0.01);
  }

  function chipBass(t, midi, dur = 0.13, gain = 0.24, pulseAccent = true) {
    // Sub triangle core
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(midiToFreq(midi), t);
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.linearRampToValueAtTime(gain, t + 0.003);
    sg.gain.setValueAtTime(gain * 0.85, t + dur * 0.55);
    sg.gain.linearRampToValueAtTime(0.0001, t + dur);
    sub.connect(sg);
    sg.connect(musicBus);
    sub.start(t);
    sub.stop(t + dur + 0.015);

    // Gritty 25% pulse overtone layer through snappy lowpass
    if (pulseAccent) {
      const p = ctx.createOscillator();
      const pf = ctx.createBiquadFilter();
      const pg = ctx.createGain();
      p.setPeriodicWave(pulseWave(0.25));
      p.frequency.setValueAtTime(midiToFreq(midi + 12), t);
      pf.type = 'lowpass';
      pf.Q.value = 2.6;
      pf.frequency.setValueAtTime(2200, t);
      pf.frequency.exponentialRampToValueAtTime(340, t + Math.min(dur, 0.09));
      pg.gain.setValueAtTime(0.0001, t);
      pg.gain.linearRampToValueAtTime(gain * 0.42, t + 0.003);
      pg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      p.connect(pf);
      pf.connect(pg);
      pg.connect(musicBus);
      p.start(t);
      p.stop(t + dur + 0.015);
    }
  }

  function chipArpNote(t, midi, dur = 0.08, gain = 0.11, pan = -0.26) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.setPeriodicWave(pulseWave(0.125));
    osc.frequency.setValueAtTime(midiToFreq(midi), t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    connectPanned(g, pan);
    if (delayNode) g.connect(delayNode);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  function chipFastArp(t, chord, stepSec, { fast32 = false, gain = 0.11, pan = -0.26, stepIdx = 0 } = {}) {
    const tones = [0, chord.third, 7, 12, 7, chord.third];
    const base = 60 + chord.root;
    if (!fast32) {
      const m = base + tones[stepIdx % tones.length];
      chipArpNote(t, m, stepSec * 0.85, gain, pan);
      return;
    }
    const half = stepSec * 0.5;
    const i1 = (stepIdx * 2) % tones.length;
    const i2 = (stepIdx * 2 + 1) % tones.length;
    chipArpNote(t, base + tones[i1], half * 0.88, gain, pan);
    chipArpNote(t + half, base + tones[i2], half * 0.88, gain * 0.88, pan);
  }

  function chipCounterNote(t, midi, dur = 0.11, gain = 0.11, pan = 0.26) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.setPeriodicWave(pulseWave(0.25));
    osc.frequency.setValueAtTime(midiToFreq(midi), t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    connectPanned(g, pan);
    if (delayNode) g.connect(delayNode);
    osc.start(t);
    osc.stop(t + dur + 0.015);
  }

  function chipLead(t, midi, lenSteps, {
    duty = 0.5,
    gain = 0.18,
    vib = true,
    chorus = false,
    echo = false,
    maxDur = 4.0,
    pan = -0.1,
  } = {}) {
    const stepSec = 60 / bpm / 4;
    const dur = Math.min(maxDur, Math.max(0.08, lenSteps * stepSec * 0.9));
    const freq = midiToFreq(midi);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.setPeriodicWave(pulseWave(duty));
    osc.frequency.setValueAtTime(freq, t);
    if (vib && dur > 0.18) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.8;
      depth.gain.setValueAtTime(0, t);
      depth.gain.setValueAtTime(0, t + 0.11);
      depth.gain.linearRampToValueAtTime(freq * 0.0115, t + Math.min(dur, 0.25));
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.02);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(gain * 0.68, t + 0.055);
    g.gain.setValueAtTime(gain * 0.68, t + Math.max(0.06, dur - 0.03));
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    connectPanned(g, chorus ? pan : 0);
    if (delayNode) g.connect(delayNode);
    osc.start(t);
    osc.stop(t + dur + 0.02);

    if (chorus) {
      const cOsc = ctx.createOscillator();
      const cg = ctx.createGain();
      cOsc.setPeriodicWave(pulseWave(0.25));
      cOsc.frequency.setValueAtTime(freq, t);
      cOsc.detune.value = 7;
      cg.gain.setValueAtTime(0.0001, t);
      cg.gain.linearRampToValueAtTime(gain * 0.55, t + 0.004);
      cg.gain.exponentialRampToValueAtTime(gain * 0.36, t + 0.06);
      cg.gain.setValueAtTime(gain * 0.36, t + Math.max(0.065, dur - 0.03));
      cg.gain.linearRampToValueAtTime(0.0001, t + dur);
      cOsc.connect(cg);
      connectPanned(cg, -pan);
      cOsc.start(t);
      cOsc.stop(t + dur + 0.02);
    }

    if (echo && lenSteps >= 6) {
      const echoOffset = stepSec * 3;
      const echoDur = Math.min(maxDur - echoOffset, Math.max(0.05, stepSec * 1.4));
      if (echoDur >= 0.05) {
        const eOsc = ctx.createOscillator();
        const eg = ctx.createGain();
        eOsc.setPeriodicWave(pulseWave(0.125));
        eOsc.frequency.setValueAtTime(freq, t + echoOffset);
        eg.gain.setValueAtTime(0.0001, t + echoOffset);
        eg.gain.linearRampToValueAtTime(gain * 0.16, t + echoOffset + 0.003);
        eg.gain.exponentialRampToValueAtTime(0.0001, t + echoOffset + echoDur);
        eOsc.connect(eg);
        connectPanned(eg, -pan * 1.8);
        eOsc.start(t + echoOffset);
        eOsc.stop(t + echoOffset + echoDur + 0.015);
      }
    }
  }

  // Sparkling call-and-response riffs during long held vocal phrases (bars 5-6 & bars 14-15),
  // strictly aligned with each bar's chord tones (bar 5 Eb, bar 6 Bb, bars 14-15 Eb).
  const COUNTER_RIFF_MID = new Map([
    [84, 79], [86, 82], [88, 87], [90, 82], [92, 79], [94, 82],
    [96, 86], [98, 82], [100, 77], [102, 82], [104, 86], [106, 82], [108, 86], [110, 89],
  ]);
  const COUNTER_RIFF_END = new Map([
    [228, 75], [230, 79], [232, 82], [234, 87], [236, 82], [238, 79],
    [240, 82], [242, 87], [244, 91], [246, 87], [248, 82], [250, 87], [252, 87],
  ]);

  function scheduleChipStep(step, time) {
    const loopLen = motif.length || 256;
    const stepInLoop = step % loopLen;
    const s16 = stepInLoop % 16;
    const bar = Math.floor(stepInLoop / 16);
    const section = chipSection(step);
    const hot = rallyHits >= 4 ? 1 : 0;
    const baseLayer = Math.max(section, matchIntensity >= 2 ? 1 : 0);
    const layer = Math.min(3, (isDeuceBreakdown ? Math.max(2, baseLayer + 1) : baseLayer) + (hot && section < 3 ? 1 : 0));
    const chord = chordAt(step);
    const rootBase = 36 + chord.root;
    const stepSec = 60 / bpm / 4;
    const maxDurToLoopEnd = Math.max(0.04, (loopLen - stepInLoop) * stepSec - 0.02);

    // 1. Drums: punchy 8-bit kick, snare, hats, tom fills & crash
    const kickOn = layer === 0
      ? (s16 % 4 === 0)
      : (s16 === 0 || s16 === 4 || s16 === 8 || s16 === 10 || s16 === 12);
    if (kickOn) chipKick(time, layer === 0 ? 0.34 : (layer >= 2 ? 0.46 : 0.41));

    if ((layer === 0 && bar >= 1 && (s16 === 4 || s16 === 12)) || (layer >= 1 && (s16 === 4 || s16 === 12))) {
      chipSnare(time, layer === 0 ? 0.16 : (layer >= 2 ? 0.25 : 0.21));
    }
    // Classic 8-bit tom fills on bar 7 & bar 15
    if ((bar === 7 || bar === 15) && s16 >= 12) {
      const tomPitches = [[260, 140], [220, 115], [185, 92], [150, 72]][s16 - 12];
      chipTom(time, tomPitches[0], tomPitches[1], 0.24);
    }
    // Rising snare roll on bar 11 before the LIFT anthem
    if (bar === 11 && s16 >= 6) {
      const dens = s16 >= 10 ? 1 : 2;
      if (s16 % dens === 0) {
        chipSnare(time, 0.14 + (s16 - 6) * 0.014);
      }
    }
    // Shimmering crash on bar 12 downbeat
    if (bar === 12 && s16 === 0) {
      chipNoise(time, { dur: Math.min(0.65, maxDurToLoopEnd), freq: 4800, type: 'highpass', gain: 0.14, long: true });
    }

    // Crisp hats
    if (layer === 0) {
      if (s16 % 2 === 0 || s16 === 14) {
        chipNoise(time, { dur: s16 % 4 === 2 ? 0.075 : 0.032, freq: 7800, gain: s16 % 4 === 2 ? 0.075 : 0.04 });
      }
    } else {
      chipNoise(time, {
        dur: s16 % 4 === 2 ? 0.09 : 0.03,
        freq: s16 % 2 === 0 ? 7800 : 9200,
        gain: s16 % 4 === 2 ? 0.095 : (s16 % 2 === 0 ? 0.055 : 0.038),
      });
    }

    // 2. Pumping bass: 8th octave bounce in Intro, full 16th-note driving pattern from Groove on
    if (layer === 0) {
      if (s16 % 2 === 0) {
        const up = s16 % 4 === 2;
        chipBass(time, rootBase + (up ? 12 : 0), stepSec * 1.5, 0.19, !up);
      }
    } else {
      const bassSteps = [0, 0, 12, 0, 0, 12, 7, 12, 0, 0, 12, 0, 7, 12, 7, 12];
      const semi = bassSteps[s16];
      const isRoot = semi === 0;
      const bassGain = layer >= 2 ? 0.26 : 0.22;
      chipBass(time, rootBase + semi, stepSec * 0.85, bassGain, isRoot || semi === 7);
    }

    // 3. Chord arpeggiator: 16ths in Groove, blazing 32nds in Build & Lift
    if (layer >= 1) {
      chipFastArp(time, chord, stepSec, {
        fast32: layer >= 2,
        gain: layer >= 3 ? 0.12 : (layer >= 2 ? 0.105 : 0.085),
        pan: -0.26,
        stepIdx: stepInLoop,
      });
    }

    // 4. Counter-melody call-and-response riffs & Lift chord pulse during held chorus notes
    if (layer >= 1) {
      const midNote = COUNTER_RIFF_MID.get(stepInLoop);
      if (midNote) chipCounterNote(time, midNote, stepSec * 1.4, 0.09, 0.28);
      if (layer >= 2) {
        const endNote = COUNTER_RIFF_END.get(stepInLoop);
        if (endNote) chipCounterNote(time, endNote, Math.min(maxDurToLoopEnd, stepSec * 1.5), 0.095, 0.28);
      }
      if (layer >= 3 && s16 % 4 === 0) {
        // Punchy octave/fifth chord pulse under the LIFT anthem so the climax hits hardest
        chipCounterNote(time, 48 + chord.root + 7, Math.min(maxDurToLoopEnd, stepSec * 2.2), 0.14, 0.18);
      }
    }

    // 5. Perfect Day Lead: punchy pulse with vibrato, slapback echo, stereo chorus & anthem harmony
    const note = motifByStep && motifByStep.get(stepInLoop);
    if (note) {
      const leadGains = [0.22, 0.24, 0.27, 0.29];
      chipLead(time, note.midi, note.len, {
        duty: layer >= 3 ? 0.25 : 0.5,
        gain: leadGains[layer],
        chorus: layer >= 1,
        echo: true,
        maxDur: maxDurToLoopEnd,
        pan: -0.1,
      });
      // Harmony / octave soaring layer in Build & Lift
      if (layer >= 2) {
        chipLead(time, note.midi + 12, note.len, {
          duty: 0.125,
          gain: layer >= 3 ? 0.115 : 0.095,
          vib: false,
          maxDur: maxDurToLoopEnd,
          pan: 0.14,
        });
      }
      if (layer >= 3) {
        chipLead(time, note.midi - 12, note.len, {
          duty: 0.25,
          gain: 0.09,
          vib: false,
          maxDur: maxDurToLoopEnd,
          pan: 0.22,
        });
      }
    }

    if (s16 === 0 && (currentAct === 3 || isDeuceBreakdown)) {
      triggerWarmPad(time, rootBase, Math.min(1.85, maxDurToLoopEnd), chord.third);
    }
    if (s16 === 15 && fillBarsRemaining > 0) fillBarsRemaining -= 1;
  }

  function scheduleStep(step, t) {
    const s16 = step % 16;
    if (s16 === 0 && pendingStinger) {
      const notes = pendingStinger === 'win' ? [12, 15, 19, 24] : [12, 10, 7, 3];
      notes.forEach((n, idx) => {
        triggerBassOrArp(t + idx * 0.11, rootMidi + n, true);
      });
      pendingStinger = null;
    }

    if (!isPlayingMatch) return;
    if (motif) { scheduleChipStep(step, t); return; }
    const stepSec = 60 / bpm / 4;
    const swing = s16 % 2 === 1 ? stepSec * 0.08 : 0;
    const time = t + swing;

    const isLouDark = opponentId === 'lou_reed' && louPhase < 3;
    const isLouWarm = opponentId === 'lou_reed' && louPhase === 3;
    let effectiveRoot = isLouWarm ? rootMidi + 5 : rootMidi;
    // With a loaded lead line, take the bass tonic from it and keep to root/fifth so the harmony cannot clash.
    if (motif) effectiveRoot = 36 + motif.tonicPitchClass;

    if (s16 % 4 === 0) {
      triggerKick(time);
    }
    if (s16 % 4 === 2) {
      triggerHat(time, true);
    } else if (s16 % 2 === 1 && (matchIntensity >= 1 || rallyHits >= 2 || currentAct >= 2 || isDeuceBreakdown)) {
      triggerHat(time, false);
    }

    // Clap on 2 and 4 (and fill on point scored)
    if (!isLouDark && (s16 === 4 || s16 === 12 || (fillBarsRemaining > 0 && s16 >= 12))) {
      if (currentAct >= 2 || matchIntensity >= 1 || rallyHits >= 3 || fillBarsRemaining > 0 || isDeuceBreakdown) {
        triggerClap(time);
      }
    }

    const bassPattern = motif ? MOTIF_BASS_PATTERN : BASS_PATTERN;
    if (bassPattern[s16] >= 0) {
      triggerBassOrArp(time, effectiveRoot + bassPattern[s16], false);
    }

    if (!motif && (matchIntensity >= 1 || rallyHits >= 1 || isDeuceBreakdown) && ARP_PATTERN[s16] >= 0) {
      triggerBassOrArp(time, effectiveRoot + ARP_PATTERN[s16], true);
    }

    // Minor-7th chord stabs (Act II/III, or high rally)
    if (!motif && !isLouDark && (currentAct >= 2 || rallyHits >= 4 || isDeuceBreakdown) && (s16 === 3 || s16 === 10)) {
      const detune = opponentId === 'david_bowie' ? 14 : 6;
      const bright = opponentId === 'elton_john' || isLouWarm;
      triggerChordStab(time, effectiveRoot, detune, bright);
    }

    // Loaded lead line loops on the beat grid; longer rallies open the filter and add an octave layer.
    if (motifByStep) {
      const note = motifByStep.get(step % motif.length);
      if (note) {
        triggerLead(time, note.midi, note.len);
        if (rallyHits >= 4 || isDeuceBreakdown) triggerLead(time, note.midi, note.len, true);
      }
    }

    // Warm pad on Act III or Lou Phase 3 / Deuce breakdown
    if (s16 === 0 && (currentAct === 3 || isLouWarm || isDeuceBreakdown)) {
      triggerWarmPad(time, effectiveRoot, 1.85, isLouWarm ? 4 : 3);
    }

    if (s16 === 15 && fillBarsRemaining > 0) {
      fillBarsRemaining -= 1;
    }
  }

  function startSequencerLoop() {
    if (seqTimer) return;
    seqTimer = setInterval(() => {
      if (!ctx || ctx.state !== 'running') return;
      const stepSec = 60 / bpm / 4;
      if (delayNode && Math.abs(delayNode.delayTime.value - stepSec * 3) > 0.001) {
        if (typeof delayNode.delayTime.setTargetAtTime === 'function') {
          delayNode.delayTime.setTargetAtTime(stepSec * 3, ctx.currentTime, 0.04);
        } else {
          delayNode.delayTime.value = stepSec * 3;
        }
      }
      const horizon = ctx.currentTime + 0.12;
      while (nextStepTime < horizon) {
        scheduleStep(currentStep, nextStepTime);
        nextStepTime += stepSec;
        currentStep += 1;
      }
    }, 25);
  }

  function playUiBeep(freq = 660, dur = 0.06) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(sfxBus);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  function playCameraCut() {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, t);
    osc.frequency.exponentialRampToValueAtTime(280, t + 0.035);
    g.gain.setValueAtTime(0.055, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    osc.connect(g);
    g.connect(sfxBus);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  function playContinuityIdent(act = 1) {
    if (!ctx || ctx.state !== 'running') return;
    const base = act === 1 ? 57 : act === 2 ? 60 : 62;
    const phrase = [0, 4, 7, 12];
    const t = ctx.currentTime + 0.02;
    phrase.forEach((semi, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(base + semi), t + idx * 0.09);
      g.gain.setValueAtTime(0.0001, t + idx * 0.09);
      g.gain.linearRampToValueAtTime(0.08, t + idx * 0.09 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + idx * 0.09 + 0.18);
      osc.connect(g);
      g.connect(musicBus);
      osc.start(t + idx * 0.09);
      osc.stop(t + idx * 0.09 + 0.2);
    });
  }

  async function unlockFromGesture() {
    const c = ensureContext();
    if (!c) return false;
    if (c.state === 'suspended') {
      try {
        await c.resume();
      } catch {
        return false;
      }
    }
    applyVolumes();
    return c.state === 'running';
  }

  function handleVisibilityChange() {
    if (!ctx) return;
    if (document.hidden) {
      if (ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    } else {
      ctx.resume().catch(() => {});
    }
  }

  document.addEventListener('visibilitychange', handleVisibilityChange);

  return {
    unlockFromGesture,
    isRunning: () => Boolean(ctx && ctx.state === 'running'),
    toggleMute: () => {
      muted = !muted;
      applyVolumes();
      return muted;
    },
    isMuted: () => muted,
    applyVolumes,
    applySpatialMode,
    getSpatialStatus,
    setCameraListener,
    playCameraCut,
    setMatchState: ({
      playing,
      bpm: nextBpm,
      intensity = 0,
      deuce = false,
      root = 45,
      act = 1,
      oppId = '',
      lou = 1,
    }) => {
      isPlayingMatch = playing;
      if (nextBpm) bpm = nextBpm;
      matchIntensity = intensity;
      isDeuceBreakdown = deuce;
      rootMidi = root;
      currentAct = act;
      opponentId = oppId;
      louPhase = lou;
    },
    // Test hook: schedule n sequencer steps from the current grid position (no timer), for offline rendering.
    debugScheduleSteps: (n) => {
      ensureContext();
      const stepSec = 60 / bpm / 4;
      for (let i = 0; i < n; i++) { scheduleStep(currentStep, nextStepTime); nextStepTime += stepSec; currentStep += 1; }
    },
    debugContext: () => ctx,
    setMotif,
    hasMotif: () => Boolean(motif),
    triggerStinger: (kind) => {
      pendingStinger = kind;
    },
    playContinuityIdent,
    resetRally: () => {
      rallyHits = 0;
    },
    updateBallVoice,
    playImpact,
    playUiBeep,
    destroy: () => {
      if (seqTimer) clearInterval(seqTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (ctx) ctx.close().catch(() => {});
    },
  };
}
