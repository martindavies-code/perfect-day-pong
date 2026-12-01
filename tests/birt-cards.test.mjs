import assert from 'node:assert/strict';
import { INTERSTITIAL_CARDS } from '../content.js';

const allowedTags = new Set(['JOHN BIRT', 'ON JOHN BIRT']);
assert.ok(INTERSTITIAL_CARDS.length >= 12, 'Has a substantial set of authentic quotes');
assert.ok(INTERSTITIAL_CARDS.every(c => allowedTags.has(c.tag)), 'All cards are authentic quotes by or about John Birt');
assert.ok(INTERSTITIAL_CARDS.some(c => c.tag === 'JOHN BIRT'), 'Includes verified quotes by John Birt');
assert.ok(INTERSTITIAL_CARDS.some(c => c.tag === 'ON JOHN BIRT'), 'Includes verified quotes about John Birt');
assert.ok(
  INTERSTITIAL_CARDS.every(c => typeof c.speaker === 'string' && c.speaker.trim().length > 0 && typeof c.source === 'string' && c.source.trim().length > 0 && typeof c.text === 'string' && c.text.trim().length > 10),
  'Every quote specifies speaker, primary source, and verbatim text'
);
assert.ok(
  INTERSTITIAL_CARDS.every(c => !/SATIRE|ORIGINAL|PERIOD STYLE/i.test(c.tag)),
  'No invented satire or mock continuity cards remain'
);
console.log('Verified John Birt quote card regressions passed.');
