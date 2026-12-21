/**
 * Unified cross-platform test runner (`npm run test:all`).
 * Runs all existing Node logic/audio/sim suites plus every headless Chromium UI,
 * touch, voice, failure-path, skin, and module-boundary verification script.
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

const chromePath = findChrome();
const baseEnv = chromePath ? { ...process.env, CHROME_PATH: chromePath } : { ...process.env };

const STEPS = [
  ['test-silence-guard.test.mjs', ['tests/test-silence-guard.test.mjs']],
  ['logic.test.js', ['tests/logic.test.js']],
  ['save-isolation.test.mjs', ['tests/save-isolation.test.mjs']],
  ['renderer-3d.test.mjs', ['tests/renderer-3d.test.mjs']],
  ['winpath.sim.mjs', ['tests/winpath.sim.mjs']],
  ['7-winpath.sim.mjs', ['tests/7-winpath.sim.mjs']],
  ['cloud-safety.test.mjs', ['tests/cloud-safety.test.mjs']],
  ['boss-mechanics.test.mjs', ['tests/boss-mechanics.test.mjs']],
  ['playtest.test.mjs', ['tests/playtest.test.mjs']],
  ['birt-cards.test.mjs', ['tests/birt-cards.test.mjs']],
  ['midi.test.mjs', ['tests/midi.test.mjs']],
  ['audio-motif.test.mjs', ['tests/audio-motif.test.mjs']],
  ['perfectday.test.mjs', ['tests/perfectday.test.mjs']],
  ['diagnostics.test.mjs', ['tests/diagnostics.test.mjs']],
  ['on-fire.test.mjs', ['tests/on-fire.test.mjs']],
  ['on-fire-ai.test.mjs', ['tests/on-fire-ai.test.mjs']],
  ['chiptune.test.mjs', ['tests/chiptune.test.mjs']],
  ['commentary.test.mjs', ['tests/commentary.test.mjs']],
  ['portraits.test.mjs', ['tests/portraits.test.mjs']],
  ['ai-causal.test.mjs', ['tests/ai-causal.test.mjs']],
  ['ball-patterns.test.mjs', ['tests/ball-patterns.test.mjs']],
  ['route-map.test.mjs', ['tests/route-map.test.mjs']],
  ['reap-rename.test.mjs', ['tests/reap-rename.test.mjs']],
  ['camera-and-drive.test.mjs', ['tests/camera-and-drive.test.mjs']],
  ['ui-progression.test.mjs', ['tests/ui-progression.test.mjs']],
  ['audit-polish.test.mjs', ['tests/audit-polish.test.mjs']],
  ['touch.test.mjs', ['tests/touch.test.mjs']],
  ['failure-paths.mjs', ['tests/failure-paths.mjs']],
  ['module-boundaries.test.mjs', ['tests/module-boundaries.test.mjs']],
  ['perf-diagnostics-regressions.test.mjs', ['tests/perf-diagnostics-regressions.test.mjs']],
  ['skins.test.mjs', ['tests/skins.test.mjs']],
  ['round5.mjs desktop', ['tests/round5.mjs', 'desktop']],
  ['round5.mjs touch', ['tests/round5.mjs', 'touch']],
  ['reap-play.mjs desktop', ['tests/reap-play.mjs', 'desktop']],
  ['reap-play.mjs touch', ['tests/reap-play.mjs', 'touch']],
  ['voice-win.mjs', ['tests/voice-win.mjs']],
  ['voice-win.mjs (reduced motion)', ['tests/voice-win.mjs'], { PDP_RM: '1' }],
  ['r6-shots.mjs desktop', ['tests/r6-shots.mjs', 'desktop']],
  ['r6-shots.mjs phone', ['tests/r6-shots.mjs', 'phone']],
  ['r6-shots.mjs landscape', ['tests/r6-shots.mjs', 'landscape']],
  ['r6-shots.mjs desktop (bbc97)', ['tests/r6-shots.mjs', 'desktop'], { PDP_SKIN: 'bbc97' }],
  ['r6-shots.mjs phone (bbc97)', ['tests/r6-shots.mjs', 'phone'], { PDP_SKIN: 'bbc97' }],
];

console.log(`Running all ${STEPS.length} Perfect Day Pong 3D checks...`);
for (const [label, args, extraEnv] of STEPS) {
  console.log(`\n=== [test:all] ${label} ===`);
  const res = spawnSync(process.execPath, args, {
    cwd: ROOT,
    env: extraEnv ? { ...baseEnv, ...extraEnv } : baseEnv,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    console.error(`FAILED at [${label}] with exit code ${res.status}`);
    process.exit(res.status || 1);
  }
}
console.log(`\nALL ${STEPS.length} CHECKS PASSED.`);
