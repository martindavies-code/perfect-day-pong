// Lead line for the Perfect Day arrangement: the vocal-melody track of a karaoke MIDI file
// supplied by the project owner. This is the full chorus ("Oh it's such a perfect day ...
// you just keep me hanging on"), 16 bars on a 16th-note grid, reduced by the same rules as
// midi.js (origin at the first chorus note, one octave up, per-step highest note wins).
// tonicPitchClass 3 (Eb) is the chorus's cadence centre in the supplied MIDI; the bass stays
// root/fifth on it. Semitone-clash audit vs the bass pattern: Eb 2 brief clashes (the song's
// own chromatic A passing notes), old Db choice had 10.
// Rights note: the composition is Lou Reed's (EMI / Oakfield Avenue / Screen Gems-EMI per MusicBrainz).
// Rights: no publisher licence has been found or verified for this repo. The MIDI was supplied by the project owner for this game.
export const PERFECT_DAY_MOTIF = {"notes": [{"step": 0,"midi": 77,"len": 3},{"step": 4,"midi": 77,"len": 12},{"step": 16,"midi": 82,"len": 8},{"step": 24,"midi": 81,"len": 3},{"step": 28,"midi": 81,"len": 4},{"step": 32,"midi": 79,"len": 2},{"step": 36,"midi": 79,"len": 15},{"step": 52,"midi": 77,"len": 3},{"step": 56,"midi": 77,"len": 3},{"step": 60,"midi": 77,"len": 3},{"step": 64,"midi": 77,"len": 4},{"step": 68,"midi": 79,"len": 4},{"step": 72,"midi": 81,"len": 4},{"step": 76,"midi": 79,"len": 24},{"step": 112,"midi": 82,"len": 3},{"step": 116,"midi": 81,"len": 3},{"step": 120,"midi": 82,"len": 4},{"step": 124,"midi": 84,"len": 2},{"step": 126,"midi": 81,"len": 4},{"step": 128,"midi": 77,"len": 9},{"step": 140,"midi": 79,"len": 4},{"step": 144,"midi": 81,"len": 12},{"step": 148,"midi": 82,"len": 1},{"step": 156,"midi": 82,"len": 4},{"step": 160,"midi": 81,"len": 7},{"step": 168,"midi": 81,"len": 4},{"step": 172,"midi": 79,"len": 15},{"step": 188,"midi": 79,"len": 4},{"step": 192,"midi": 81,"len": 4},{"step": 196,"midi": 82,"len": 7},{"step": 204,"midi": 82,"len": 3},{"step": 208,"midi": 84,"len": 4},{"step": 212,"midi": 82,"len": 4},{"step": 216,"midi": 81,"len": 4},{"step": 220,"midi": 79,"len": 32}],"length": 256,"tonicPitchClass": 3};

// Per-bar chords under the chorus (root pitch class, 'maj' | 'min'), read from the same MIDI's
// bass and chord tracks: 16 bars, aligned with the lead line above. Pitch classes: 10 = Bb, 3 = Eb.
// Used only by the chiptune arpeggio and bass. A loaded user MIDI has no chords and falls back to root/fifth.
PERFECT_DAY_MOTIF.chords = [[10,'maj'],[3,'maj'],[3,'maj'],[2,'min'],[2,'min'],[3,'maj'],[10,'maj'],[10,'maj'],[5,'maj'],[7,'min'],[5,'maj'],[3,'maj'],[7,'min'],[5,'maj'],[3,'maj'],[3,'maj']];
