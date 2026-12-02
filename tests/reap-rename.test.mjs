// The timed-contact mechanic is called "Reap" everywhere the player can read it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
assert.doesNotMatch(html, /strike/i, 'index.html has no player-visible "strike" text');
for (const bad of ["'Timed strike!'", 'TIMED STRIKE', 'SERVE / STRIKE', 'STRIKE</strong>', 'serve/strike']) {
  assert.ok(!main.includes(bad), `main.js still contains ${bad}`);
}
for (const good of ["'Reap! Faster return!'", 'REAP &amp; ON FIRE', 'CLICK AT CONTACT: REAP', 'SERVE / REAP', 'serve/reap']) {
  assert.ok(main.includes(good), `main.js missing ${good}`);
}
assert.match(html, /<span>REAP<\/span>/);
assert.match(html, /aria-label="Reap streak"/);
console.log('Reap rename ok');
