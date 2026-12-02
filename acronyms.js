// Rotating three-letter lockup in the top bar: "PDP SPORT" cycles through
// well-known acronyms (always followed by SPORT). Keep to everyday, family-safe
// ones. PDP is in the rotation so the real name keeps coming back round.
export const SPORT_ACRONYMS = [
  'PDP', 'PDF', 'LOL', 'ATM', 'DIY', 'FAQ', 'GPS', 'USB', 'DVD', 'VHS',
  'NHS', 'SOS', 'TLC', 'FYI', 'MOT', 'VAT', 'PIN', 'TBC', 'RAM',
  'CPU', 'LED', 'UFO', 'VIP', 'EPS',
];

// Returns a stop function. Reduced-motion users get the swap without the flip.
export function startAcronymRotation(el, { intervalMs = 5000, list = SPORT_ACRONYMS, env = globalThis } = {}) {
  if (!el) return () => {};
  const cells = [...el.querySelectorAll('i')];
  if (cells.length !== 3) return () => {};
  let idx = 0;
  const show = (word) => { cells.forEach((c, k) => { c.textContent = word[k]; }); el.dataset.word = word; };
  show(list[0]);
  const reduce = env.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const timer = env.setInterval(() => {
    if (env.document?.hidden) return;
    idx = (idx + 1) % list.length;
    const word = list[idx];
    if (reduce) { show(word); return; }
    el.classList.add('flip');
    env.setTimeout(() => { show(word); el.classList.remove('flip'); }, 180);
  }, intervalMs);
  return () => env.clearInterval(timer);
}
