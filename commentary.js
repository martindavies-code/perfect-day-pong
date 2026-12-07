// Arcade-style match commentary for the robot announcer (Martin, 2 Dec).
// Pure logic, no DOM or speech: main.js asks for a line at a few moments (ignition, long rally,
// point scored, boss entrance, match end) and says it if one comes back. Lines are short and in the
// game's dry broadcast tone. Anti-repeat: a line never repeats until most of its bank has been used
// (and never within the last RECENT lines overall). Rate limit: at most one line per MIN_GAP seconds
// (URGENT_GAP for ignition and boss entrances), at most one per point, at most MAX_PER_MATCH per match,
// and one category not more than once per CATEGORY_COOLDOWN seconds.
import { isMatchWon } from './logic.js';

export const MIN_GAP = 8;
export const URGENT_GAP = 2.5;
export const CATEGORY_COOLDOWN = 40;
export const MAX_PER_MATCH = 14;
const RECENT = 8;
export const RALLY_MILESTONES = [6, 8, 14, 22, 32];

export const BANK = {
  onFire: [
    "{p} is on fire!", "He's on fire! Look at that ball go!", "Fire! The ball is a comet now.", "Three clean Reaps. {p} is burning.",
    "Hot hands! {p} is on fire.", "That ball is smoking!", "{p} has caught fire. Stand clear.",
    "Even Michael Grade is applauding that one.",
  ],
  rally6: [
    "Good rally. Keep it going.", "Six hits. Getting interesting.", "Nobody is giving an inch.", "Now we are playing.",
    "Alan Yentob is leaning forward in the gallery.",
  ],
  rally8: [
    "Long rally. Nobody blinks.", "Eight hits and counting.", "This is a proper exchange.", "Nice, tidy rally.", "Neither side is giving way.",
    "Will Wyatt just paused the scheduling meeting for this.",
  ],
  rally14: [
    "Fourteen hits! The crowd is leaning in.", "What a rally! Somebody has to crack.", "This one is going the distance.", "Incredible. Still going.",
    "Greg Dyke would have scrapped Producer Choice over a rally like this.",
  ],
  rally22: [
    "Twenty-two hits! This is ridiculous, in a good way.", "Unbelievable rally. The ball needs a rest.", "Is this ever going to end? I hope not.", "Marathon rally. Pure broadcast gold.",
    "Marmaduke Hussey has put down his tea. Pure broadcast gold.",
  ],
  rally32: [
    "Thirty-two hits! Somebody call the record keepers.", "This rally has its own weather system.", "Absolutely monumental rally.", "I have run out of adjectives. Keep going.",
    "Even Michael Jackson over at Channel 4 is watching this one.",
  ],
  deuce: [
    "Deuce again! Nerves of steel.", "Back to deuce. This is a proper battle.", "Another deuce. Nobody wants to lose this.", "Deuce! The tension is unreal.", "They just keep trading points.",
    "Deuce again! Chris Smith is holding up the Charter review for this.",
  ],
  matchPointFor: [
    "Match point to {p}!", "{p} is one point from it.", "Match point. {p} can close this out.", "One more and {p} takes it.",
    "Match point to {p}! Sir Christopher Bland is nodding in the boardroom.",
  ],
  matchPointAgainst: [
    "Match point to {o}. {p} must hold on.", "Danger! {o} has match point.", "Back against the wall. Match point, {o}.", "{p} is one point from going out.",
    "Match point to {o}. Michael Grade is grinning from Horseferry Road.",
  ],
  matchPointAgain: [
    "Match point again! Wow.", "Another match point! Still not over.", "A second chance at it. The pressure is huge.", "Match point, again. Somebody settle down.",
  ],
  comeback: [
    "What a comeback by {p}!", "{p} was down and now look at this!", "From the brink. {p} turns it around.", "Comeback complete. The crowd loves it.",
    "What a comeback by {p}! Greg Dyke will be furious.",
  ],
  streakFor: [
    "{p} is on a run!", "That's three in a row for {p}.", "{p} is rolling now.", "Points keep falling for {p}.", "Can anyone stop {p}?",
    "Three straight for {p}. Sky's Sam Chisholm cannot buy ratings like this.",
  ],
  streakAgainst: [
    "{o} has the upper hand. Three in a row.", "{o} is on a roll.", "{p} needs to stop the rot.", "Points keep going to {o}.",
    "Three in a row for {o}. Rupert Murdoch is already bidding for the highlights.",
  ],
  shutoutWin: [
    "Flawless victory! Not a point for {o}.", "Flawless victory. {o} never got on the board.", "Flawless. {p} wins to love.",
    "Flawless victory! Not a point for {o}. Michael Grade demands a recount.",
  ],
  bossEntrance: [
    "Next up: {o}. This is a big one.", "Here comes {o}. Brace yourselves.", "{o} walks out. The room goes quiet.", "The headline act, {o}, is here.",
    "Here comes {o}. Alan Yentob cleared the whole nine o'clock slot for this.",
  ],
  finalBoss: [
    "The final boss, {o}. Everything comes down to this.", "{o} is up. Last one. Make it count.", "It is {o}. The big finish.",
    "The final boss, {o}. The entire Board of Governors is tuned in.",
  ],
};

export function createCommentary({ rng = Math.random, now = () => Date.now() / 1000 } = {}) {
  const recent = [];
  const used = {}; // category -> Set of indices used this cycle
  const lastCat = {};
  let lastAt = -Infinity;
  let count = 0;
  let spokeThisPoint = false;
  let rallyFired = new Set();
  let streak = { side: null, n: 0 };
  let maxDeficit = 0;
  let matchPointSeen = 0;
  let announcedMatchPoint = new Set();

  function reset() {
    lastAt = -Infinity; count = 0; spokeThisPoint = false; rallyFired = new Set();
    streak = { side: null, n: 0 }; maxDeficit = 0; matchPointSeen = 0; announcedMatchPoint = new Set();
    for (const k of Object.keys(lastCat)) delete lastCat[k];
  }

  function pick(cat, names) {
    const bank = BANK[cat];
    let set = used[cat];
    if (!set || set.size >= bank.length) set = used[cat] = new Set();
    const choices = [];
    for (let i = 0; i < bank.length; i++) if (!set.has(i) && !recent.includes(bank[i])) choices.push(i);
    const pool = choices.length ? choices : bank.map((_, i) => i).filter((i) => !recent.includes(bank[i]));
    const idx = (pool.length ? pool : bank.map((_, i) => i))[Math.floor(rng() * (pool.length || bank.length)) % (pool.length || bank.length)];
    set.add(idx);
    const line = bank[idx];
    recent.push(line);
    if (recent.length > RECENT) recent.shift();
    return line.replaceAll('{p}', names.p || 'Birt').replaceAll('{o}', names.o || 'the opponent');
  }

  function emit(cat, names, { urgent = false, chance = 1, cooldown = true } = {}) {
    const t = now();
    if (count >= MAX_PER_MATCH) return null;
    if (t - lastAt < (urgent ? URGENT_GAP : MIN_GAP)) return null;
    if (!urgent && spokeThisPoint) return null;
    if (cooldown && t - (lastCat[cat] ?? -Infinity) < CATEGORY_COOLDOWN) return null;
    if (chance < 1 && rng() > chance) return null;
    const line = pick(cat, names);
    lastAt = t; lastCat[cat] = t; count += 1; spokeThisPoint = true;
    return { text: line, category: cat };
  }

  return {
    reset,
    count: () => count,
    onFire(names) { return emit('onFire', names, { urgent: true }); },
    onRally(hits, names) {
      const m = RALLY_MILESTONES.filter((x) => hits >= x).pop();
      if (!m || rallyFired.has(m)) return null;
      rallyFired.add(m);
      return emit(`rally${m}`, names, { urgent: false });
    },
    onBossEntrance(names, { final = false } = {}) { return emit(final ? 'finalBoss' : 'bossEntrance', names, { urgent: true }); },
    // Call after scorePoint. `score` is the new score object; scorer is 'player' | 'opponent'.
    onPoint(score, scorer, names) {
      spokeThisPoint = false; // a new point: one line allowed again
      rallyFired = new Set(); // rally milestones re-arm each point (category cooldown still limits repeats)
      const p = score.playerPoints, o = score.opponentPoints;
      // Streak bookkeeping.
      if (streak.side === scorer) streak.n += 1; else streak = { side: scorer, n: 1 };
      maxDeficit = Math.max(maxDeficit, o - p);
      const q = !!score.quickDeuce;
      const mpPlayer = !score.winner && !!isMatchWon(p + 1, o, q) && p + 1 > o;
      const mpOpp = !score.winner && !!isMatchWon(p, o + 1, q) && o + 1 > p;
      let out = null;
      if (score.winner) return null;
      // end-of-match lines come from onMatchEnd
      if (mpPlayer || mpOpp) {
        const key = (mpPlayer ? 'p' : 'o') + score.pointNumber;
        matchPointSeen += 1;
        if (!announcedMatchPoint.has(key)) {
          announcedMatchPoint.add(key);
          // Match points are exempt from the category cooldown: each distinct match
        // point is announced at most once anyway, and a deuce battle should not go
        // quiet just because the last match point was recent.
        if (matchPointSeen >= 2) out = emit('matchPointAgain', names, { urgent: true, cooldown: false });
        if (!out) out = emit(mpPlayer ? 'matchPointFor' : 'matchPointAgainst', names, { urgent: true, cooldown: false });
        }
      }
      if (!out && score.deuceCount >= 2 && p === o && p >= 3) out = emit('deuce', names, { chance: 0.85 });
      if (!out && scorer === 'player' && maxDeficit >= 2 && p >= o) { out = emit('comeback', names); if (out) maxDeficit = 0; }
      if (!out && streak.n >= 3) out = emit(streak.side === 'player' ? 'streakFor' : 'streakAgainst', names, { chance: 0.8 });
      return out;
    },
    onMatchEnd(score, names) {
      if (score.winner === 'player' && score.opponentPoints === 0) return emit('shutoutWin', names, { urgent: true });
      return null;
    },
  };
}
