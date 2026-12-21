import { pixelIcon } from './pixel-icons.js';

export const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// Honour prefers-reduced-motion for the canvas-side impact feedback: no
// screen shake, and smaller, dimmer timed-strike flashes/bursts. HUD CSS
// transitions already have their own reduced-motion guards in style.css.
export const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const SVG_ICONS = {
  licence: pixelIcon('tv'),
  check: pixelIcon('check'),
  shades: pixelIcon('shades'),
  piano: pixelIcon('piano'),
  bolt: pixelIcon('bolt'),
  crown: pixelIcon('crown'),
  gem: pixelIcon('gem'),
  split: pixelIcon('split'),
  camera: pixelIcon('camera'),
};

export const PICKUP_UI = {
  bat_size: {
    stat: '+18% BAT SIZE',
    svg: pixelIcon('bat_size'),
  },
  bat_speed: {
    stat: '+9% DRIVE & WHIP',
    svg: pixelIcon('bat_speed'),
  },
  tempo_control: {
    stat: '+22% REAP / +0.6s FIRE',
    svg: pixelIcon('tempo'),
  },
  extra_life: {
    stat: '+1 LICENCE FEE',
    svg: pixelIcon('extra_life'),
  },
  curve_master: {
    stat: '+35% BALL SPIN',
    svg: pixelIcon('curve'),
  },
  shadow_sight: {
    stat: 'DEPTH & FLOOR CUES',
    svg: pixelIcon('sight'),
  },
  second_chance: {
    stat: 'REPLAY 1ST LOSS',
    svg: pixelIcon('again'),
  },
  sticky_bat: {
    stat: '0.3s CATCH HOLD',
    svg: pixelIcon('sticky'),
  },
  fee_grant: {
    stat: '+15 FEE POINTS',
    svg: pixelIcon('coin'),
  },
};

// The numbers live in the left Score panel only. The top narration drops the
// spoken "Fifteen, Birt. Love, Dando." sentences and keeps the words (serve,
// deuce, advantage, match point, game) so the score is not printed twice.
export function narrationText(text) {
  const kept = String(text || '').split(/(?<=\.|!|\?)\s+/).filter((p) => p && !/^(Love|Fifteen|Thirty|Forty)\b/i.test(p));
  return kept.join(' ').trim() || 'Play on.';
}

// Score calls name the player (Birt) and the current opponent's call name.
export function scoreCallNames(m) {
  return { player: 'Birt', opponent: (m && m.oppDef && m.oppDef.callName) || 'Opponent' };
}
