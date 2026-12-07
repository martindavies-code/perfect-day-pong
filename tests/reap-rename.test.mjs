// The timed-contact mechanic is called "Reap" everywhere the player can read it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const uiFiles = ['../main.js', '../ui-helpers.js', '../hud.js', '../guide-widgets.js', '../cloud-save-ui.js', '../screens-menu.js', '../screens-run.js', '../overlay-nav.js', '../match-loop.js', '../controls-wiring.js'];
const uiBundle = uiFiles
  .map((rel) => new URL(rel, import.meta.url))
  .filter((u) => fs.existsSync(u))
  .map((u) => fs.readFileSync(u, 'utf8'))
  .join('\n');
assert.doesNotMatch(html, /strike/i, 'index.html has no player-visible "strike" text');
for (const bad of ["'Timed strike!'", 'TIMED STRIKE', 'SERVE / STRIKE', 'STRIKE</strong>', 'serve/strike']) {
  assert.ok(!uiBundle.includes(bad), `UI bundle still contains ${bad}`);
}
for (const good of ["'Reap! Faster return!'", 'REAP &amp; ON FIRE', 'CLICK AT CONTACT: REAP', 'SERVE / REAP', 'serve/reap']) {
  assert.ok(uiBundle.includes(good), `UI bundle missing ${good}`);
}
assert.match(html, /<span>REAP<\/span>/);
assert.match(html, /aria-label="Reap streak"/);
console.log('Reap rename ok');
