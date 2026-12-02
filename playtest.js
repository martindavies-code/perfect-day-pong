import { ACT1_POOL, ACT2_POOL, OPPONENTS, ROOM, viewScale, formatTennisScore, isMatchWon } from './logic.js';

// Mouse samples are positions, not a velocity command. Apply once per rendered
// frame, before fixed physics steps, so there is no easing or 120 Hz quantisation.
export function applyMouseSample(pad, input, dt, room = ROOM) {
  const maxX = room.halfW - pad.width * 0.5;
  const maxY = room.halfH - pad.height * 0.5;
  const x = Math.max(-1, Math.min(1, input.targetNormX)) * maxX;
  const y = Math.max(-1, Math.min(1, input.targetNormY)) * maxY;
  pad.prevX = pad.x;
  pad.prevY = pad.y;
  // Use display-frame time, not one physics substep. Keep the measured swipe
  // velocity through every substep in this frame so spin is not lost at impact.
  const elapsed = Math.max(dt, 1 / 240);
  const vx = (x - pad.x) / elapsed;
  const vy = (y - pad.y) / elapsed;
  // Cursor warps and low-frame-time samples must not launch an unbounded shot.
  // Only the physics swipe velocity is bounded; position still follows directly.
  const speed = Math.hypot(vx, vy);
  const scale = speed > 24 ? 24 / speed : 1;
  pad.vx = vx * scale;
  pad.vy = vy * scale;
  pad.x = x;
  pad.y = y;
}

const TENNIS_WORDS = { '0': 'Love', '15': 'Fifteen', '30': 'Thirty', '40': 'Forty' };

// Score calls name both players in BBC Sport tennis umpire phrasing, e.g.
// "Love, Birt. Fifteen, Dando.", "Advantage, Dando.", "Game, Birt.".
export function getScoreCall(score, names = {}) {
  const player = names.player || 'Birt';
  const opponent = names.opponent || 'Opponent';
  const fmt = formatTennisScore(score);
  if (score.winner) return score.winner === 'player' ? `Game, ${player}.` : `Game, ${opponent}.`;
  if (fmt.isDecidingPoint) return 'Deuce. Deciding point.';
  const pWord = TENNIS_WORDS[fmt.playerLabel] || fmt.playerLabel;
  const oWord = TENNIS_WORDS[fmt.opponentLabel] || fmt.opponentLabel;
  let call = fmt.isDeuce || fmt.isAdvantage
    ? fmt.announcerText.replace('viewer', player).replace('broadcast', opponent)
    : fmt.playerLabel === fmt.opponentLabel
      ? `${pWord} all.`
      : `${pWord}, ${player}. ${oWord}, ${opponent}.`;
  if (isMatchWon(score.playerPoints + 1, score.opponentPoints, score.quickDeuce)) call += ` Match point, ${player}.`;
  if (isMatchWon(score.playerPoints, score.opponentPoints + 1, score.quickDeuce)) call += ` Match point, ${opponent}.`;
  return call;
}

// Keep the urgent part first so an immediate serve cannot hide match point.
// Preserves player-first order matching the HUD scoreboard.
export function getSpokenScoreCall(score, names = {}) {
  const player = names.player || 'Birt';
  const opponent = names.opponent || 'Opponent';
  const fmt = formatTennisScore(score);
  if (score.winner || fmt.isDeuce || fmt.isAdvantage) return getScoreCall(score, names);
  const pWord = TENNIS_WORDS[fmt.playerLabel] || fmt.playerLabel;
  const oWord = TENNIS_WORDS[fmt.opponentLabel] || fmt.opponentLabel;
  const baseCall = fmt.playerLabel === fmt.opponentLabel
    ? `${pWord} all.`
    : `${pWord}, ${player}. ${oWord}, ${opponent}.`;
  const urgent = isMatchWon(score.playerPoints + 1, score.opponentPoints, score.quickDeuce)
    ? `Match point, ${player}. `
    : isMatchWon(score.playerPoints, score.opponentPoints + 1, score.quickDeuce)
      ? `Match point, ${opponent}. `
      : '';
  return `${urgent}${baseCall}`;
}

export function getRunRoute(run) {
  const fixed = { 5: 'bono', 6: 'elton_john', 7: 'david_bowie', 8: 'lou_reed' };
  return Array.from({ length: 9 }, (_, index) => {
    const past = index < run.matchIndex;
    const current = index === run.matchIndex;
    let ids, type;
    if (fixed[index]) { ids = [fixed[index]]; type = 'fixed'; }
    else if (past) { ids = [run.usedOpponents[index]].filter(Boolean); type = 'played'; }
    else if (current) { ids = [...run.offeredOpponents]; type = 'offered'; }
    else { ids = (index < 3 ? ACT1_POOL : ACT2_POOL).filter(id => !run.usedOpponents.includes(id)); type = 'pool'; }
    return { index, act: Math.floor(index / 3) + 1, past, current, type, ids, names: ids.map(id => OPPONENTS[id].name) };
  });
}

// Display-only near-plane framing: landscape & desktop preserve viewScale(w, h)
// identically; portrait screens (height > width) use 96% width and expand
// vertical projection into the available tall stage so the court fills the
// screen and the ball stays circular and readable (physics/AI untouched).
export function courtFrame(width, height, room = ROOM) {
  // Phone landscape (short and wide): the court is height-limited, so use more of the
  // canvas height than the desktop fit does. HUD panels float over the side wings anyway.
  if (width > height && height <= 520) {
    const s = Math.min((width * 0.92 * 0.5) / room.halfW, (height * 0.98 * 0.5) / room.halfH);
    return { scaleX: s, scaleY: s, scaleBall: s };
  }
  if (!(height > width && width <= 600)) {
    const s = viewScale(width, height);
    return { scaleX: s, scaleY: s, scaleBall: s };
  }
  const scaleX = (width * 0.96 * 0.5) / room.halfW;
  const scaleY = Math.min(scaleX * 2.05, (height * 0.92 * 0.5) / room.halfH);
  const scaleBall = Math.sqrt(scaleX * scaleY);
  return { scaleX, scaleY, scaleBall };
}
