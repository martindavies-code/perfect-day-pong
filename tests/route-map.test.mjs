import assert from 'node:assert/strict';
import { createRunState, pickOpponent, recordMatchResult, choosePickup } from '../logic.js';
import { buildRouteMapModel, renderRouteMapSvg } from '../route-map.js';

const run = createRunState({ seed: 'MAP-TEST-99' });

// Verify non-mutating & full 9-stage progression across all run states
for (let i = 0; i < 9; i++) {
  const before = JSON.stringify(run);
  const model = buildRouteMapModel(run);
  assert.equal(JSON.stringify(run), before, 'buildRouteMapModel never mutates run or consumes RNG');
  assert.equal(model.stages.length, 9, 'Map always has 9 stages');
  assert.equal(model.checkpoints.length, 8, 'Map has 8 inter-match pickup checkpoints');

  // Stage 6 (index 5) is Bono Mini-Boss convergence; Stage 9 (index 8) is crowned Lou Reed
  assert.equal(model.stages[5].kind, 'miniboss');
  assert.equal(model.stages[5].ids[0], 'bono');
  assert.equal(model.stages[8].kind, 'boss');
  assert.equal(model.stages[8].ids[0], 'lou_reed');

  // Edges converging Stage 4 -> Stage 5 (Bono) target only 1 lane ('mid')
  const bonoIncoming = model.edges.filter((e) => e.fromStage === 4 && e.toStage === 5);
  assert.ok(bonoIncoming.length >= 1 && bonoIncoming.every((e) => e.toLane === 'mid'), 'Stage 5 converges to Bono');

  // SVG renders cleanly in both orientations with exact 9 .route-node elements
  for (const vertical of [false, true]) {
    const svg = renderRouteMapSvg(run, { vertical, interactive: run.status === 'choose_opponent' });
    const nodeCount = (svg.match(/class="route-node/g) || []).length;
    assert.equal(nodeCount, 9, `SVG renders 9 .route-node groups (vertical=${vertical}, step=${i})`);
  }

  if (run.status === 'choose_opponent') {
    assert.equal(model.stages[i].branches.length, 2, 'Current choice stage shows 2 branches');
    assert.ok(model.stages[i].branches.every((b) => b.offered && b.oppId), 'Offered branches carry real opponent IDs');
    pickOpponent(run, run.offeredOpponents[0]);
  }
  recordMatchResult(run, { won: true, playerPointsScored: 4 });
  if (run.status === 'choose_pickup') {
    const pickupModel = buildRouteMapModel(run);
    assert.equal(pickupModel.stages[i].past, true, `Just-won match ${i + 1} renders as completed on pickup map`);
    assert.equal(pickupModel.stages[i].branches[0].oppId, run.currentOpponentId);
    assert.equal(pickupModel.checkpoints[i].active, true, `Pickup checkpoint after match ${i + 1} lights up during choose_pickup`);
    choosePickup(run, run.offeredPickups[0]);
  }
}

console.log('Route map model & responsive SVG tests passed.');
