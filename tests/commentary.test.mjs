// Commentary coverage: trigger categories, anti-repeat, rate limits, per-match
// cap, reset, and the announcer mute path commentary lines travel through.
// Deterministic: injected clock and rng, no wall-clock. Run with: node tests/commentary.test.mjs
import { BANK, MIN_GAP, URGENT_GAP, CATEGORY_COOLDOWN, MAX_PER_MATCH, RALLY_MILESTONES, createCommentary } from '../commentary.js';
import { createMatchScore, scorePoint } from '../logic.js';
import { createScoreAnnouncer } from '../announcer.js';

let failures = 0;
function ok(cond, name) {
  if (cond) { console.log(`ok - ${name}`); }
  else { failures += 1; console.error(`FAIL - ${name}`); }
}

function rig() {
  let t = 1000;
  return {
    c: createCommentary({ rng: () => 0, now: () => t }),
    advance(s) { t += s; },
    names: { p: 'Birt', o: 'Bono' },
  };
}

function playPoints(scorers) {
  let s = createMatchScore();
  for (const who of scorers) s = scorePoint(s, who);
  return s;
}

// --- Ignition (urgent) -------------------------------------------------------
{
  const { c, names } = rig();
  const r = c.onFire(names);
  ok(r && r.category === 'onFire' && r.text.length > 0, 'on fire returns a line');
  ok(!r.text.includes('{p}') && !r.text.includes('{o}'), 'name placeholders are substituted');
}

// --- Rate limits --------------------------------------------------------------
{
  const { c, advance, names } = rig();
  ok(c.onFire(names), 'first urgent line fires');
  ok(c.onRally(8, names) === null, 'non-urgent line inside MIN_GAP is suppressed');
  advance(MIN_GAP + 0.1);
  ok(c.onRally(8, names) === null, 'an urgent line already spoke this point, so the rally line waits');
  c.onPoint(createMatchScore(), 'player', names); // a new point opens the slot again
  ok(c.onRally(8, names), 'non-urgent line fires in a fresh point after MIN_GAP');
  ok(c.onRally(14, names) === null, 'second non-urgent line in the same point is suppressed');
}
{
  // Urgent lines use the shorter gap and ignore the per-point flag.
  const { c, advance, names } = rig();
  ok(c.onFire(names), 'urgent line fires');
  advance(URGENT_GAP - 0.5);
  ok(c.onBossEntrance(names) === null, 'a second urgent line inside URGENT_GAP is suppressed');
  advance(1.0);
  ok(c.onBossEntrance(names), 'urgent line fires once URGENT_GAP has passed');
}

// --- Category cooldown ---------------------------------------------------------
{
  const { c, advance, names } = rig();
  ok(c.onFire(names), 'first ignition fires');
  advance(MIN_GAP + 0.1);
  ok(c.onFire(names) === null, 'same category inside CATEGORY_COOLDOWN is suppressed');
  advance(CATEGORY_COOLDOWN);
  ok(c.onFire(names), 'same category fires again after the cooldown');
}

// --- Rally milestones -----------------------------------------------------------
{
  const { c, advance, names } = rig();
  ok(c.onRally(RALLY_MILESTONES[0] - 1, names) === null, 'below the first milestone stays quiet');
  ok(c.onRally(RALLY_MILESTONES[0], names), 'first milestone fires');
  advance(MIN_GAP + 0.1);
  ok(c.onRally(RALLY_MILESTONES[0] + 2, names) === null, 'a milestone fires once per point');
  // New point: milestones arm again (the category cooldown still spaces them out).
  c.onPoint(createMatchScore(), 'player', names);
  advance(CATEGORY_COOLDOWN + 1);
  ok(c.onRally(RALLY_MILESTONES[0], names), 'milestone fires again on the next point once the category cooldown has passed');
}

// --- Match point and repeated match points ---------------------------------------
// The first match point of a match uses the for/against banks; every later one,
// either side, uses the "again" bank (falling back to for/against while "again"
// is on its category cooldown).
{
  const { c, advance, names } = rig();
  const mpFor = c.onPoint(playPoints(['player', 'player', 'player', 'opponent', 'opponent']), 'opponent', names);
  ok(mpFor && mpFor.category === 'matchPointFor', 'advantage to the player is match point for');
  advance(URGENT_GAP + 0.1);
  const again = c.onPoint(playPoints(['opponent', 'opponent', 'opponent', 'player', 'player']), 'player', names);
  ok(again && again.category === 'matchPointAgain', 'the next match point, either side, uses the again bank');
  advance(URGENT_GAP + 0.1);
  const third = c.onPoint(playPoints(['player', 'player', 'opponent', 'opponent', 'opponent', 'player', 'player']), 'player', names);
  ok(third && third.category === 'matchPointAgain', 'match points are exempt from the category cooldown: the again bank keeps up with a deuce battle');
}

// --- Deuce battles ------------------------------------------------------------------
{
  const { c, advance, names } = rig();
  const firstDeuce = c.onPoint(playPoints(['player', 'opponent', 'player', 'opponent', 'player', 'opponent']), 'opponent', names);
  ok(firstDeuce === null, 'the first deuce is left to the score call');
  advance(MIN_GAP + 0.1);
  const secondDeuce = c.onPoint(playPoints(['player', 'opponent', 'player', 'opponent', 'player', 'opponent', 'player', 'opponent']), 'opponent', names);
  ok(secondDeuce && secondDeuce.category === 'deuce', 'repeated deuces get a battle line');
}

// --- Comeback ---------------------------------------------------------------------------
{
  const { c, advance, names } = rig();
  c.onPoint(playPoints(['opponent']), 'opponent', names);
  c.onPoint(playPoints(['opponent', 'opponent']), 'opponent', names);
  c.onPoint(playPoints(['opponent', 'opponent', 'player']), 'player', names);
  const level = c.onPoint(playPoints(['opponent', 'opponent', 'player', 'player']), 'player', names);
  ok(level && level.category === 'comeback', 'recovering from two down back to level is a comeback');
  advance(URGENT_GAP + 0.1);
  const ahead = c.onPoint(playPoints(['opponent', 'opponent', 'player', 'player', 'player']), 'player', names);
  ok(ahead && ahead.category === 'matchPointFor', 'the next point is match point, and the comeback is not repeated');
}

// --- Streaks ------------------------------------------------------------------------
{
  const { c, advance, names } = rig();
  const state = playPoints(['player', 'player', 'player']); // 40-love: match point, announced first
  c.onPoint(playPoints(['player']), 'player', names);
  c.onPoint(playPoints(['player', 'player']), 'player', names);
  const mp = c.onPoint(state, 'player', names);
  ok(mp && mp.category === 'matchPointFor', 'match point takes priority over the streak');
  advance(MIN_GAP + 0.1);
  // Same point re-asked (the match-point line was already announced): the streak shows through.
  const streak = c.onPoint(state, 'player', names);
  ok(streak && streak.category === 'streakFor', 'three straight points for the player is a streak once match point is handled');
  advance(MIN_GAP + 0.1);
  c.onPoint(playPoints(['opponent']), 'opponent', names);
  c.onPoint(playPoints(['opponent', 'opponent']), 'opponent', names);
  const against = c.onPoint(playPoints(['opponent', 'opponent', 'opponent']), 'opponent', names);
  // 0-40 is match point against; dedupe the same way to surface the streak.
  ok(against && (against.category === 'matchPointAgainst' || against.category === 'matchPointAgain'), 'opponent 0-40 is a match point first');
  advance(MIN_GAP + 0.1);
  const streakAgainst = c.onPoint(playPoints(['opponent', 'opponent', 'opponent']), 'opponent', names);
  ok(streakAgainst && streakAgainst.category === 'streakAgainst', 'three straight points against is an opponent streak');
}

// --- Shutout ----------------------------------------------------------------------------
{
  const { c, names } = rig();
  const shutout = playPoints(['player', 'player', 'player', 'player']);
  const r = c.onMatchEnd(shutout, names);
  ok(r && r.category === 'shutoutWin', 'winning without conceding is a shutout');
  const normal = playPoints(['player', 'opponent', 'player', 'opponent', 'player', 'player']);
  ok(c.onMatchEnd(normal, names) === null, 'an ordinary win stays quiet');
}

// --- Boss entrances ----------------------------------------------------------------------
{
  const { c, names } = rig();
  const boss = c.onBossEntrance(names);
  ok(boss && boss.category === 'bossEntrance' && boss.text.includes('Bono'), 'boss entrance names the opponent');
  const final = c.onBossEntrance({ p: 'Birt', o: 'Lou Reed' }, { final: true });
  ok(final === null, 'a second entrance right after the first respects the urgent gap');
}

// --- Anti-repeat --------------------------------------------------------------------------
{
  const { c, advance, names } = rig();
  const seen = [];
  for (let i = 0; i < BANK.onFire.length; i += 1) {
    const r = c.onFire(names);
    ok(r, `bank line ${i + 1} fires`);
    if (r) seen.push(r.text);
    advance(CATEGORY_COOLDOWN + 1);
  }
  ok(new Set(seen).size === BANK.onFire.length, 'every bank line is used before any repeats');
}

// --- Per-match cap ----------------------------------------------------------------------------
{
  const { c, advance, names } = rig();
  let said = 0;
  for (let i = 0; i < MAX_PER_MATCH + 4; i += 1) {
    if (c.onFire(names)) said += 1;
    advance(CATEGORY_COOLDOWN + 1);
  }
  ok(said === MAX_PER_MATCH && c.count() === MAX_PER_MATCH, `commentary stops at ${MAX_PER_MATCH} lines per match`);
}

// --- Reset ------------------------------------------------------------------------------------
{
  const { c, names } = rig();
  c.onFire(names);
  ok(c.count() === 1, 'counter tracks lines');
  c.reset();
  ok(c.count() === 0, 'reset clears the counter');
  ok(c.onFire(names), 'reset lets the category fire again immediately');
}

// --- Mute path: commentary lines travel through the score announcer -------------------------------
function fakeSpeechEnv() {
  const spoken = [];
  const synth = {
    getVoices: () => [{ lang: 'en-GB', localService: true }],
    addEventListener() {}, removeEventListener() {},
    cancel() {},
    speak(line) { if (line.text.trim()) spoken.push(line.text); },
  };
  return { spoken, env: { speechSynthesis: synth, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } }, document: { addEventListener() {}, removeEventListener() {}, hidden: false } } };
}
{
  const { spoken, env } = fakeSpeechEnv();
  const settings = { announcerEnabled: true, masterVolume: 1, sfxVolume: 1 };
  const a = createScoreAnnouncer(() => settings, () => false, env);
  a.unlock();
  ok(a.say('One love.') === true && spoken.length === 1, 'announcer speaks when voice is on and unmuted');
  const muted = createScoreAnnouncer(() => settings, () => true, env);
  muted.unlock();
  ok(muted.say('Two love.') === false && spoken.length === 1, 'muted announcer stays silent');
  settings.announcerEnabled = false;
  ok(a.say('Three love.') === false && spoken.length === 1, 'voice setting off stays silent');
  settings.announcerEnabled = true;
  ok(a.say('Four love.', { queue: true }) === true && spoken.length === 2, 'queued commentary line still speaks when allowed');
}

// --- Announcer FIFO ordering across busy cancel/settle window -----------------------
{
  const { spoken, env } = fakeSpeechEnv();
  const settings = { announcerEnabled: true, masterVolume: 1, sfxVolume: 1 };
  const a = createScoreAnnouncer(() => settings, () => false, env);
  a.unlock();
  env.speechSynthesis.speaking = true;
  ok(a.say('Forty, fifteen.') === true, 'un-queued score call schedules after busy cancel');
  ok(a.say('Match point to Birt!', { queue: true }) === true, 'queued commentary waits behind active cancel settle timer');
  await new Promise((r) => setTimeout(r, 95));
  env.speechSynthesis.speaking = false;
  ok(
    spoken.length === 2 && spoken[0] === 'Forty, fifteen.' && spoken[1] === 'Match point to Birt!',
    `score then queued commentary speak in exact FIFO order (got ${JSON.stringify(spoken)})`
  );
  ok(
    BANK.bossEntrance.every((line) => line.includes('{o}')),
    'every bossEntrance line substitutes {o}'
  );
  ok(
    Object.values(BANK).every((arr) => arr.length >= 4 && arr.every((l) => typeof l === 'string' && l.trim().length > 0)),
    'all commentary banks are non-empty and valid'
  );
}

if (failures > 0) { console.error(`${failures} commentary test(s) failed`); process.exit(1); }
console.log('commentary tests passed');
