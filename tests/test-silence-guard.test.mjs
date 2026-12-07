/**
 * Automated silence guard: fails if any Chromium-launching test or capture script
 * omits --headless=new, omits --mute-audio, or fails to install test-silence.mjs
 * (which blocks OS speechSynthesis & real-time AudioContext output).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const TESTS_DIR = import.meta.dirname;
const SKIP = new Set(['test-silence.mjs', 'test-silence-guard.test.mjs', 'run-all.mjs']);

const files = fs.readdirSync(TESTS_DIR).filter((f) => (f.endsWith('.mjs') || f.endsWith('.js')) && !SKIP.has(f));
let checked = 0;

for (const file of files) {
  const src = fs.readFileSync(path.join(TESTS_DIR, file), 'utf8');
  const launchesBrowser = /\bspawn\s*\(/.test(src) && /(chrome|browserPath|findBrowser|findChrome|CHROME_PATH)/i.test(src);
  if (!launchesBrowser) continue;
  checked++;

  assert.ok(src.includes('--headless=new'), `${file} must pass --headless=new (never open a visible browser window)`);
  assert.ok(src.includes('--mute-audio'), `${file} must pass --mute-audio`);
  assert.ok(src.includes('test-silence.mjs'), `${file} must import ./test-silence.mjs`);
  assert.ok(/\bapplySilence\s*\(|\bSILENCE_INIT_SCRIPT\b/.test(src), `${file} must invoke applySilence(...) before navigating`);
}

assert.ok(checked >= 13, `Expected >= 13 browser scripts guarded, checked ${checked}`);
console.log(`Silence guard passed: all ${checked} browser test/capture scripts enforce --headless=new, --mute-audio, and OS speechSynthesis + AudioContext muting.`);
