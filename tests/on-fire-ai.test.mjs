// ON FIRE makes the ball faster; the AI itself is NOT changed (Martin, 2 Dec).
// Seeded replay of the same shots with the real stepAI / stepBallPhysics: base
// shot speed vs the same shot at ON_FIRE_BOOST. Print numbers with PDP_AI_REPORT=1.
import assert from 'node:assert/strict';
import { ROOM, OPPONENTS, createAIState, createBall, createPaddle, stepAI, stepBallPhysics, ON_FIRE_BOOST } from '../logic.js';

const DT = 1 / 120;
const mb = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function trial(def, { lx, ly = 0.3, vz, seed }) {
  const rng = mb(seed);
  const ai = createAIState({ reactionDelayMs: def.reactionDelayMs, maxSpeed: def.maxSpeed, predictionError: def.predictionError });
  const before = { rd: ai.reactionDelayMs, ms: ai.maxSpeed, pe: ai.predictionError };
  const pad = createPaddle({ x: 0, y: 0, width: def.width, height: def.height });
  const tau = ROOM.opponentZ / vz;
  const ball = createBall({ x: 0, y: 0, z: 0.3, vz, vx: lx / tau, vy: (ly + 0.5 * 1.6 * tau * tau) / tau, spinX: 0, spinY: 0 });
  const dummy = createPaddle({ x: 0, y: 0, width: 9, height: 9 });
  for (let i = 0; i < 2000; i++) {
    stepAI(ai, pad, ball, DT, rng, ROOM);
    const r = stepBallPhysics(ball, dummy, pad, DT, { maxZSpeed: 60 });
    if (r.scoredBy === 'player') return { ret: false, before, ai };
    if (ball.vz < 0) return { ret: true, before, ai };
  }
  return { ret: false, before, ai };
}
function rate(def, o, n = 200) {
  let r = 0;
  for (let k = 0; k < n; k++) {
    const t = trial(def, { ...o, seed: 500 + k * 11 });
    assert.ok(t.ai.reactionDelayMs === t.before.rd && t.ai.maxSpeed === t.before.ms && t.ai.predictionError === t.before.pe, 'AI skill parameters are untouched');
    if (t.ret) r++;
  }
  return r / n;
}
assert.equal(ON_FIRE_BOOST, 1.6);
const shots = { central: { lx: 0.3, vz: 16 }, wide: { lx: 2.8, ly: 1.2, vz: 16 } };
const rows = [];
let wideDrops = 0;
for (const id of ['evan_dando', 'sheona_white', 'bono', 'david_bowie', 'lou_reed'].filter((x) => OPPONENTS[x])) {
  const def = OPPONENTS[id];
  const row = { id };
  for (const [name, s] of Object.entries(shots)) {
    const normal = rate(def, s);
    const fire = rate(def, { ...s, vz: Math.min(28, s.vz * ON_FIRE_BOOST) });
    row[name] = `${normal.toFixed(2)} -> ${fire.toFixed(2)}`;
    assert.ok(fire <= normal + 1e-9, `${id}/${name}: fire never makes the AI better`);
    if (name === 'central') assert.ok(fire >= 0.95, `${id}: a central shot stays returnable (fair)`);
    if (name === 'wide' && fire < normal - 0.4) wideDrops++;
  }
  rows.push(row);
}
assert.ok(wideDrops >= 2, `ON FIRE wide shots genuinely beat at least the two slower opponents (${wideDrops})`);
if (process.env.PDP_AI_REPORT === '1') console.table(rows);
console.log('ON FIRE AI speed tests passed (AI unchanged, ball 1.6x faster).');
