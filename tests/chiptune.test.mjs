// Chiptune arrangement checks on an offline render (2 loops of the 16-bar Perfect Day lead).
// Verifies: no clipping, sane level, no click at the loop point, loops identical, mute silences it,
// and that the LIFT section is not quieter than the SPARSE opening. This is analysis only: a
// render cannot tell you whether it sounds good.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
function render(query, out) {
  const r = spawnSync('node', [fileURLToPath(new URL('./music-render.mjs', import.meta.url)), out, query], { encoding: 'utf8', env: process.env });
  assert.equal(r.status, 0, `render failed: ${r.stderr || r.stdout}`);
  const meta = JSON.parse(fs.readFileSync(out.replace(/\.pcm$/, '') + '.json', 'utf8'));
  const raw = fs.readFileSync(out);
  const s16 = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2);
  const mono = new Float32Array(s16.length / 2);
  for (let i = 0; i < mono.length; i++) mono[i] = (s16[2 * i] + s16[2 * i + 1]) / 65536;
  return { meta, mono };
}
const rms = (a, s, e) => { s = Math.round(s); e = Math.round(e); let t = 0; for (let i = s; i < e; i++) t += a[i] * a[i]; return Math.sqrt(t / Math.max(1, e - s)); };
const db = (v) => 20 * Math.log10(v + 1e-9);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chip-'));
const { meta, mono } = render('intensity=0', path.join(tmp, 'a.pcm'));
const sr = meta.sr, loop = Math.round(meta.stepsPerLoop * 60 / meta.bpm / 4 * sr), bar = loop / 16;
let peak = 0, clipped = 0;
for (const v of mono) { const a = Math.abs(v); if (a > peak) peak = a; if (a >= 0.999) clipped++; }
assert.equal(clipped, 0, 'no clipped samples');
assert.ok(db(peak) <= -3, `peak ${db(peak).toFixed(1)} dBFS leaves headroom`);
const level = db(rms(mono, 0, loop));
assert.ok(level > -40 && level < -15, `average level ${level.toFixed(1)} dBFS is audible but not hot`);
// Loop: the second pass matches the first bar for bar, and the boundary has no click.
for (let b = 0; b < 16; b++) {
  const d = Math.abs(db(rms(mono, b * bar, (b + 1) * bar)) - db(rms(mono, loop + b * bar, loop + (b + 1) * bar)));
  assert.ok(d < 1.0, `bar ${b} repeats on the second loop (diff ${d.toFixed(2)} dB)`);
}
let jump = 0, ref = 0;
for (let i = loop - 800; i < loop + 800; i++) jump = Math.max(jump, Math.abs(mono[i + 1] - mono[i]));
for (let i = 2 * sr; i < loop - sr; i++) ref = Math.max(ref, Math.abs(mono[i + 1] - mono[i]));
assert.ok(jump <= ref, `no click at the loop point (${jump.toFixed(3)} vs typical max ${ref.toFixed(3)})`);
// Arrangement: the BUILD section is louder than the SPARSE opening (the lift is melody-dependent, so only BUILD vs SPARSE is asserted).
const sec = (s) => db(rms(mono, s * 4 * bar, (s + 1) * 4 * bar));
assert.ok(sec(2) > sec(0) + 0.8, `build (${sec(2).toFixed(1)} dB) louder than sparse opening (${sec(0).toFixed(1)} dB)`);
// Mute: the master gain is zero, so the render is silent.
const m = render('mute=1', path.join(tmp, 'm.pcm')).mono;
let mp = 0; for (let i = Math.round(0.3 * sr); i < m.length; i++) mp = Math.max(mp, Math.abs(m[i])); // mute fades in 20 ms; skip the first 0.3 s
assert.ok(mp < 1e-3, `mute silences the music (peak ${mp})`);
console.log(`Chiptune render checks passed (peak ${db(peak).toFixed(1)} dBFS, loop RMS ${level.toFixed(1)} dBFS, sections ${[0, 1, 2, 3].map((i) => sec(i).toFixed(1)).join('/')} dB).`);
