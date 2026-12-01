import assert from 'node:assert/strict';
import {
  diagLog,
  diagError,
  diagMatchSummary,
  setDiagEnv,
  diagCounts,
  buildDiagnosticsSummary,
  exportDiagnosticsJson,
  _diagBufferSize,
  _diagClearMatchesForTest,
} from '../diagnostics.js';

// Ring buffer records and caps
{
  const before = _diagBufferSize();
  diagLog('test', 'hello', { n: 1 });
  assert.equal(_diagBufferSize(), before + 1);
  for (let i = 0; i < 500; i++) diagLog('flood', `entry ${i}`);
  assert.ok(_diagBufferSize() <= 200, 'Ring buffer caps at 200 entries');
}

// Long strings are truncated
{
  const long = 'x'.repeat(1000);
  const json = exportDiagnosticsJson('test-build');
  diagLog('test', long);
  const exported = JSON.parse(exportDiagnosticsJson('test-build'));
  const last = exported.recent[exported.recent.length - 1];
  assert.ok(last.msg.length <= 300, 'Messages are truncated');
  assert.equal(exported.build, 'test-build');
  assert.ok(typeof json === 'string');
}

// Errors do not throw without localStorage/window (node environment)
{
  diagError('error', 'boom', 'stack here');
  const exported = JSON.parse(exportDiagnosticsJson('test-build'));
  assert.equal(exported.persistedErrors.length, 0, 'No localStorage in node: nothing persisted, no crash');
}

// Reentrancy-safe: logging inside a broken JSON payload cannot throw
{
  const evil = { a: null };
  evil.self = evil;
  assert.doesNotThrow(() => diagLog('test', 'circular', evil));
}

// Match telemetry summary, cap at 30, and localStorage persistence across reloads
{
  _diagClearMatchesForTest();
  setDiagEnv({ viewport: { w: 1280, h: 720, dpr: 1 }, coarsePointer: false });
  const store = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
  try {
    for (let i = 0; i < 40; i++) {
      diagMatchSummary({
        t: 1000 + i,
        oppId: i % 2 === 0 ? 'evan_dando' : 'bono',
        mode: 'waiting_for_the_man',
        outcome: i % 3 === 0 ? 'lost' : 'won',
        durationSec: 20 + i,
        rallyLens: [3, 5],
        playerMisses: i % 3 === 0 ? [{ vz: -14, x: 2.1, spinX: 0 }] : [],
        oppMisses: [{ vz: 18, x: -2.5, spinX: 1.2 }],
        timed: { earlyHits: 2, lateHits: 1, mistimedEarly: 0, mistimedExpired: 1, deltasMs: [-60, -20, 40], onFireCount: 1, firePointsWon: 1 },
        inputCounts: { mouse: 100, touch: 0, keyboard: 0, gamepad: 0 },
        swipe: { maxSpeed: 28.5, clampedCount: 2 },
        pointerLock: { attempts: 1, acquired: 1, unlockedMidPlay: 0 },
        perf: { frames: 600, dtSumMs: 10000, dtMaxMs: 22, slow25ms: 0, hitch40ms: 0 },
      });
    }
    const exported = JSON.parse(exportDiagnosticsJson('test-build'));
    assert.equal(exported.matches.length, 30, 'Persisted match telemetry caps at 30 matches');
    assert.equal(exported.env.viewport.w, 1280);
    assert.equal(exported.summary.totalMatches, 30);
    assert.ok(exported.summary.byOpponent.evan_dando.played === 15);
    assert.ok(exported.summary.byOpponent.bono.played === 15);
    assert.equal(exported.summary.timedStrikes.medianDeltaMs, -20);
    assert.equal(exported.summary.perf.weightedAvgFps, 60);
    assert.equal(exported.summary.inputSharePct.mouse, 100);
    assert.equal(diagCounts().matches, 30);
    assert.equal(buildDiagnosticsSummary([]).totalMatches, 0);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
    _diagClearMatchesForTest();
  }
}

console.log('Diagnostics buffer, truncation, persistence guard, telemetry summary and reentrancy tests passed.');
