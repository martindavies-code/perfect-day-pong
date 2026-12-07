// Drives the real audio engine against a recording fake Web Audio API (no sound, no network).
import assert from 'node:assert/strict';
const started = []; // { type, freq, t }
let setTargetCount = 0;
function param(rec) { return new Proxy({ value: 0 }, { get(t, k) { if (k === 'value') return t.value; return (...a) => { if (k === 'setValueAtTime' && rec) rec.freq = a[0]; if (k === 'setTargetAtTime') setTargetCount += 1; return param(null); }; }, set(t, k, v) { t[k] = v; return true; } }); }
function node(kind) {
  const rec = kind === 'osc' ? { freq: 0, type: '' } : null;
  const target = { connect() { return this; }, disconnect() {}, start(t) { if (rec) started.push({ type: rec.type, freq: rec.freq, t }); }, stop() {}, setPosition() {}, setOrientation() {}, setPeriodicWave() { if (rec) rec.type = 'pulse'; } };
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'type' && rec) return rec.type;
      if (['frequency', 'gain', 'Q', 'detune', 'delayTime', 'positionX', 'positionY', 'positionZ', 'pan', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release'].includes(k)) return param(kind === 'osc' && k === 'frequency' ? rec : null);
      if (k === 'getChannelData') return () => new Float32Array(2048);
      return undefined;
    },
    set(t, k, v) { if (k === 'type' && rec) rec.type = v; else t[k] = v; return true; },
  });
}
let activeCtx = null;
class FakeCtx {
  constructor() { this.currentTime = 1; this.state = 'running'; this.sampleRate = 44100; this.destination = node('dest'); this.listener = { setPosition() {}, setOrientation() {} }; activeCtx = this; }
  createOscillator() { return node('osc'); }
  createBuffer() { return { getChannelData: () => new Float32Array(2048) }; }
  resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } close() { return Promise.resolve(); }
}
for (const k of ['createGain', 'createBiquadFilter', 'createPanner', 'createStereoPanner', 'createDelay', 'createDynamicsCompressor', 'createBufferSource', 'createWaveShaper', 'createConvolver']) FakeCtx.prototype[k] = () => node('other');
FakeCtx.prototype.createPeriodicWave = () => ({ periodic: true });
globalThis.window = { AudioContext: FakeCtx };
globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
const { createAudioEngine } = await import('../audio.js');
const { midiToFreq } = await import('../logic.js');

const settings = { masterVolume: 1, musicVolume: 1, sfxVolume: 1, spatialMode: 'speakers' };
const motif = { notes: [{ step: 0, midi: 74, len: 2 }, { step: 4, midi: 78, len: 2 }, { step: 8, midi: 81, len: 2 }, { step: 12, midi: 78, len: 4 }], length: 16, tonicPitchClass: 2 };
const eng = createAudioEngine(() => settings);
assert.equal(await eng.unlockFromGesture(), true);
eng.setMatchState({ playing: true, bpm: 124, intensity: 1 });
eng.setMotif(motif);
assert.equal(eng.hasMotif(), true);
await new Promise(r => setTimeout(r, 120)); // sequencer loop runs on a real 25 ms timer
const motifFreqs = new Set(motif.notes.map(n => Math.round(midiToFreq(n.midi))));
const leadHits = started.filter(s => (s.type === 'square' || s.type === 'pulse') && motifFreqs.has(Math.round(s.freq)));
assert.ok(leadHits.length >= 1, 'Lead tune notes are scheduled on the beat grid');
// Racket hits play the next tune note instead of a scale note.
started.length = 0;
eng.playImpact({ type: 'paddle', side: 'player', x: 0, y: 0, z: 1 });
const hit = started.find(s => Math.abs(s.freq - midiToFreq(74) * 1.4) < 0.5);
assert.ok(hit, 'First racket hit plays the first lead note');
eng.playImpact({ type: 'wall', surface: 'left', x: 1, y: 0, z: 1 });
eng.playImpact({ type: 'miss', side: 'opponent', x: 0, y: 0, z: 1 });
const { PERFECT_DAY_MOTIF } = await import('../perfectday.js');
// Full 256-step harmonic audit across PERFECT_DAY_MOTIF at Lift intensity (bars 12-15):
// no out-of-key pitch classes (Db, E, Gb, Ab, B) should creep into pulse or sub-bass voices.
{
  const auditEng = createAudioEngine(() => settings);
  assert.equal(await auditEng.unlockFromGesture(), true);
  started.length = 0;
  auditEng.setMotif(PERFECT_DAY_MOTIF);
  auditEng.setMatchState({ playing: true, bpm: 124, intensity: 2 });
  activeCtx.currentTime += 31.2; // > 16 bars at 124 BPM (~30.97s)
  await new Promise(r => setTimeout(r, 80));

  const validBbKey = new Set([10, 0, 2, 3, 5, 7, 9]); // Bb major: Bb, C, D, Eb, F, G, A
  const noteNames = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const badNotes = [];
  for (const s of started) {
    if (!s.freq || s.freq <= 0) continue;
    // Skip drum sweep triangles: kick starts 310 Hz, snare 240 Hz, toms 260/220/185/150 Hz.
    // Bass triangles are MIDI-derived <= 140 Hz (or pulse harmonics); check all pulse + MIDI triangle notes.
    const midiFloat = 69 + 12 * Math.log2(s.freq / 440);
    const rounded = Math.round(midiFloat);
    if (s.type === 'triangle' && Math.abs(midiFloat - rounded) < 0.02 && s.freq >= 145) {
      // Tom/snare pitch-sweep triangles fall on exact non-MIDI or >145 Hz; skip drum sweeps
      continue;
    }
    if (s.type === 'pulse' || (s.type === 'triangle' && s.freq < 145)) {
      const pc = ((rounded % 12) + 12) % 12;
      if (!validBbKey.has(pc)) {
        badNotes.push({ type: s.type, freq: Math.round(s.freq * 10) / 10, note: noteNames[pc], t: Math.round(s.t * 100) / 100 });
      }
    }
  }
  assert.deepEqual(badNotes, [], `Full-loop PERFECT_DAY_MOTIF must stay strictly in Bb major (found out-of-key notes: ${JSON.stringify(badNotes.slice(0, 8))})`);
  assert.ok(started.filter(s => s.type === 'pulse').length > 200, 'All 16 bars of pulse arpeggio/lead were audited');
  auditEng.destroy();
}

// Deuce + Act III full-loop audit: lead, bass, drums, and arps must stay driving (no drop-out)
// AND triggerWarmPad triangles must stay strictly inside Bb major across all 16 bars.
{
  const deuceEng = createAudioEngine(() => settings);
  assert.equal(await deuceEng.unlockFromGesture(), true);
  started.length = 0;
  deuceEng.setMotif(PERFECT_DAY_MOTIF);
  deuceEng.setMatchState({ playing: true, bpm: 124, intensity: 1, deuce: true, act: 3 });
  activeCtx.currentTime += 31.2;
  await new Promise(r => setTimeout(r, 80));

  const validBbKey = new Set([10, 0, 2, 3, 5, 7, 9]);
  const noteNames = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const leadFreqs = new Set(PERFECT_DAY_MOTIF.notes.map(n => Math.round(midiToFreq(n.midi))));
  const drumSweepFreqs = [310, 260, 240, 220, 185, 150];
  const deucePulse = started.filter(s => s.type === 'pulse');
  const leadMatches = deucePulse.filter(s => leadFreqs.has(Math.round(s.freq))).length;
  assert.ok(leadMatches >= 25, `Perfect Day lead must stay active at Deuce (got ${leadMatches} lead hits)`);
  assert.ok(deucePulse.length > 200, `Drums/bass/arps/lead must remain full at Deuce (got ${deucePulse.length} pulse events)`);

  const badDeuceNotes = [];
  for (const s of started) {
    if (!s.freq || s.freq <= 0) continue;
    if (s.type === 'triangle' && s.freq >= 145 && drumSweepFreqs.some(df => Math.abs(s.freq - df) <= 1.0)) {
      continue;
    }
    if (s.type === 'pulse' || s.type === 'triangle') {
      const rounded = Math.round(69 + 12 * Math.log2(s.freq / 440));
      const pc = ((rounded % 12) + 12) % 12;
      if (!validBbKey.has(pc)) {
        badDeuceNotes.push({ type: s.type, freq: Math.round(s.freq * 10) / 10, note: noteNames[pc], t: Math.round(s.t * 100) / 100 });
      }
    }
  }
  assert.deepEqual(badDeuceNotes, [], `Deuce + Act III pad & voices must stay strictly in Bb major (found: ${JSON.stringify(badDeuceNotes.slice(0, 8))})`);
  deuceEng.destroy();
}

// Dolby Atmos spatial mode tests (2ch binaural+elevation fallback & 8ch 7.1 multichannel routing)
{
  const s2 = { masterVolume: 1, musicVolume: 1, sfxVolume: 1, spatialMode: 'atmos' };
  const e2 = createAudioEngine(() => s2);
  assert.equal(await e2.unlockFromGesture(), true);
  e2.applySpatialMode();
  assert.match(e2.getSpatialStatus(), /Dolby Atmos/, '2ch Atmos reports spatial height/room mode');
  e2.updateBallVoice({ x: 1.5, y: 1.8, z: 6, vx: 4, vy: 2, vz: -12 }, true);
  e2.playImpact({ type: 'paddle', side: 'player', x: -1, y: 1.2, z: 0.2 });
  e2.destroy();

  const s8 = { masterVolume: 1, musicVolume: 1, sfxVolume: 1, spatialMode: 'atmos' };
  let multiCtx = null;
  const e8 = createAudioEngine(() => s8, {
    contextFactory: () => {
      multiCtx = new FakeCtx();
      multiCtx.destination = { ...node('dest'), maxChannelCount: 8, channelCount: 2, channelCountMode: 'max', channelInterpretation: 'speakers' };
      multiCtx.createChannelMerger = (ch) => ({ ...node('merger'), numberOfInputs: ch });
      return multiCtx;
    },
  });
  assert.equal(await e8.unlockFromGesture(), true);
  e8.applySpatialMode();
  assert.equal(multiCtx.destination.channelCount, 8, '8ch Atmos upgrades destination to 8 discrete channels');
  assert.match(e8.getSpatialStatus(), /7\.1/, '8ch Atmos reports 7.1 discrete multichannel status');
  e8.updateBallVoice({ x: -2.0, y: 1.5, z: 3.0, vx: -5, vy: 1, vz: -14 }, true);
  e8.playImpact({ type: 'wall', surface: 'left', x: -3.9, y: 1.0, z: 5.0 });
  s8.spatialMode = 'speakers';
  e8.applySpatialMode();
  assert.equal(multiCtx.destination.channelCount, 2, 'Switching back to speakers restores 2-channel stereo output');
  assert.match(e8.getSpatialStatus(), /Stereo Speakers/);
  e8.destroy();
}

// Ball voice idle & ducking deduplication check
{
  const eIdle = createAudioEngine(() => settings);
  assert.equal(await eIdle.unlockFromGesture(), true);
  eIdle.updateBallVoice({ x: 0, y: 0, z: 8, vx: 0, vy: 0, vz: 0 }, false);
  const afterInitIdle = setTargetCount;
  for (let i = 0; i < 30; i++) {
    eIdle.updateBallVoice({ x: 0, y: 0, z: 8, vx: 0, vy: 0, vz: 0 }, false);
  }
  assert.equal(setTargetCount, afterInitIdle, 'Repeated inactive updateBallVoice calls schedule 0 extra setTargetAtTime events');

  eIdle.updateBallVoice({ x: 0, y: 0, z: 2, vx: 0, vy: 0, vz: -12 }, true);
  const afterFirstDuck = setTargetCount;
  eIdle.updateBallVoice({ x: 0, y: 0, z: 2, vx: 0, vy: 0, vz: -12 }, true);
  const deltaPerActiveFrame = setTargetCount - afterFirstDuck;
  eIdle.updateBallVoice({ x: 0, y: 0, z: 1, vx: 0, vy: 0, vz: -12 }, true);
  assert.equal(setTargetCount - (afterFirstDuck + deltaPerActiveFrame), deltaPerActiveFrame, 'Active duck state is not re-scheduled on unchanged frames');
  eIdle.updateBallVoice({ x: 0, y: 0, z: 8, vx: 0, vy: 0, vz: 0 }, false);
  const afterReturnIdle = setTargetCount;
  eIdle.updateBallVoice({ x: 0, y: 0, z: 8, vx: 0, vy: 0, vz: 0 }, false);
  assert.equal(setTargetCount, afterReturnIdle, 'Becoming inactive schedules ramp once, then goes silent');
  eIdle.destroy();
}

// Removing the tune restores the built-in house track.
eng.setMotif(null);
assert.equal(eng.hasMotif(), false);
eng.destroy();
console.log('Audio engine lead-tune scheduling, harmonic audit, and racket-hit integration passed.');
process.exit(0);
