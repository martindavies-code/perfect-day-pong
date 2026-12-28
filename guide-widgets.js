import { pixelIcon } from './pixel-icons.js';
import { renderRouteMapSvg } from './route-map.js';
import { esc } from './ui-helpers.js';

export function renderCardHtml(card) {
  const attr = [card.speaker, card.source].filter(Boolean).join(' · ');
  return `<small class="card-tag">${esc(card.tag)}</small><br>“${esc(card.text)}”${attr ? `<small class="quote-attr">&middot; ${esc(attr)}</small>` : ''}`;
}

// Plain-English meanings for every label and symbol on the match screen.
export const GLOSSARY = [
  ['SCORE', 'Tennis points: 0 (love), 15, 30, 40, then game. The dot and * mark who is serving.'],
  ['WIN +2 / WIN BY 2', 'You must lead by two points to win the match.'],
  ['QUICK DEUCE', 'At deuce (40-40) the next point wins, no advantage play.'],
  ['DEUCE / ADVANTAGE', 'Deuce is 40-40. Advantage means one side is a point ahead and can win the next.'],
  ['ACT I / II / III', 'The three stages of a run, three matches each. Bosses close Acts II and III.'],
  ['PDP 101', 'Catalogue number for the current match: act, then match.'],
  ['ANDANTE // 124 BPM', 'The music tempo (ADAGIO, ANDANTE, ALLEGRO, VIVACE, slowest to fastest). BPM is beats per minute. Later tempos make the ball faster. The pips show the tempo step.'],
  ['BAT: WIDTH, DRIVE, SPIN, SIGHT', 'Your bat. Width is its size. Drive is outgoing return shot speed & corner whip. Spin is how much curve you put on the ball. Sight is how strong the depth and floor guides are.'],
  ['BALL', 'The ball skin in play: the red and white Boing Ball by default. Tango 78 and others are skins you can pick in Settings.'],
  ['RALLY: HITS / BEST', 'Hits in this rally, and your best rally so far.'],
  ['EASY / REGULAR MODE', 'Take a Walk is Easy. Waiting for the Man is Regular.'],
  ['TX ORDER M1 / 9', 'Nine-match transmission running order. Tick is cleared, crimson-gold tile is ON AIR. Shades mark Bono, piano marks Elton John, bolt marks Bowie, crown marks Lou Reed.'],
  ['BALL SPEED', 'The bar shows the ball speed against the fastest the game allows. The top two segments go red.'],
  ['3D SPIN', 'Which way your last hit curved the ball: left, right, up or down, with a strength meter.'],
  ['REAP', 'Click or tap as the ball meets your bat to return it faster. Three in a row within one point sets you ON FIRE.'],
  ['ON FIRE', 'Three timed Reaps in a row inside one point (the count resets every point). Your returns blaze much faster, so the opponent has less time to reach them, until the timer runs out or you mistime a click.'],
  ['RIG', 'Upgrades you have picked up this run. Each chip shows its short code, name and effect (DRV+ drive & whip, SYN+ wider Reap & longer fire, LIC+ licence fee, CRV+ curve, SHD+ depth cues, 2ND second chance, STK sticky bat).'],
  ['LICENCE FEES', 'Your lives. Each TV is one. Lose them all and the run ends.'],
  ['SEED', 'The code that fixes your run order. The same seed gives the same route.'],
  ['PAD', 'Whether a game controller is connected.'],
];

export function renderGlossaryHtml() {
  return `<details class="mechanics-guide hud-glossary"><summary><span>What the screen labels mean</span><span class="mech-sum-tag">GLOSSARY</span></summary>
    <dl class="glossary-list">${GLOSSARY.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('')}</dl></details>`;
}

export function renderMechanicsHtml() {
  return `<details class="mechanics-guide"><summary><span>Aiming, spin &amp; controls</span><span class="mech-sum-tag">QUICK GUIDE</span></summary>
    <div class="mech-grid">
      <div class="mech-card">
        <div class="mech-head">
          <span class="mech-ico" aria-hidden="true">${pixelIcon('bat_size')}</span>
          <strong>AIM AT CONTACT</strong>
        </div>
        <ul class="mech-list">
          <li><kbd class="k-dir">L / R</kbd><span>Bat edge angles shot <b>Left / Right</b></span></li>
          <li><kbd class="k-dir">U / D</kbd><span>Top / bottom <b>Lifts / Dips</b> launch</span></li>
          <li><kbd class="k-dir">CTR</kbd><span>Centre returns straight <i>(heavy-gravity artists bend shots steeply into floor or ceiling bounces; wall arrows show the pull, and Bowie flips it up mid-match)</i></span></li>
        </ul>
      </div>

      <div class="mech-card">
        <div class="mech-head">
          <span class="mech-ico" aria-hidden="true">${pixelIcon('curve')}</span>
          <strong>SWIPE FOR CURVE</strong>
        </div>
        <ul class="mech-list">
          <li><kbd class="k-dir">SWIPE</kbd><span><b>Move bat at hit</b> to whip speed &amp; bend</span></li>
          <li><kbd class="k-dir">EDGE</kbd><span>Still edge hit adds mild counter-curve</span></li>
          <li><kbd class="k-dir">+35%</kbd><span><b>Curve Master</b> boosts spin per stack</span></li>
        </ul>
      </div>

      <div class="mech-card">
        <div class="mech-head">
          <span class="mech-ico" aria-hidden="true">${pixelIcon('bolt')}</span>
          <strong>REAP &amp; ON FIRE</strong>
        </div>
        <ul class="mech-list">
          <li><kbd class="k-hot">±0.2s</kbd><span><b>Optional:</b> click, or tap the REAP button, as the ball meets your bat when the ring turns gold. <b>Faster return, about +20%</b> (spin and score unchanged)</span></li>
          <li><kbd class="k-hot">3× HIT</kbd><span>Three Reaps in a row <b>in one point</b> light <b>ON FIRE</b>: 5s of flaming, even faster returns (about +60%). The streak resets every point. The opponent plays as normal, but the ball is so fast it struggles to reach it.</span></li>
          <li><kbd class="k-dir">SAFE</kbd><span>A mistimed click only resets your streak. Your return still counts.</span></li>
        </ul>
      </div>

      <div class="mech-card">
        <div class="mech-head">
          <span class="mech-ico" aria-hidden="true">${pixelIcon('sight')}</span>
          <strong>CONTROLS &amp; SCORING</strong>
          <span class="mech-score-pill">TO 4</span>
        </div>
        <ul class="mech-list">
          <li><kbd class="k-ctrl">MOUSE</kbd><span>Direct track · Click serve/lock · <b>C</b> camera · <b>Esc</b> pause</span></li>
          <li><kbd class="k-ctrl">TOUCH</kbd><span>Drag bat · Tap (or 2nd finger) serve/reap</span></li>
          <li><kbd class="k-ctrl">KEYS</kbd><span><b>WASD</b> / Arrows + <b>Space</b> · or <b>Gamepad</b></span></li>
          <li><kbd class="k-dir">WIN 2</kbd><span>First to 4 by 2 pts · <b>SPEED</b> ramps each rally</span></li>
        </ul>
      </div>
    </div>
  </details>`;
}

const narrowRouteMq = typeof matchMedia === 'function' ? matchMedia('(max-width: 600px)') : null;

export function bindRouteMediaQuery(ctx, overlay) {
  if (narrowRouteMq && typeof narrowRouteMq.addEventListener === 'function') {
    narrowRouteMq.addEventListener('change', () => {
      const wrap = overlay?.querySelector('.route-map-wrap');
      if (wrap && ctx.runState) {
        wrap.innerHTML = renderRouteMapSvg(ctx.runState, {
          vertical: Boolean(narrowRouteMq.matches),
          interactive: ctx.screen === 'choose_opponent',
        });
        if (ctx.screen === 'choose_opponent') wireRouteMapInteractions(overlay);
      }
    });
  }
}

export function renderRouteHtml(runState, { open = true, interactive = false } = {}) {
  const vertical = Boolean(narrowRouteMq?.matches);
  const doneMatches = Math.min(9, (runState.matchIndex || 0) + (runState.status === 'choose_pickup' ? 1 : 0));
  const nextIdx = Math.min(8, Math.max(0, runState.status === 'choose_pickup' ? (runState.matchIndex || 0) + 1 : (runState.matchIndex || 0)));
  const actNum = nextIdx < 3 ? 1 : nextIdx < 6 ? 2 : 3;
  const actRoman = actNum === 1 ? 'ACT I' : actNum === 2 ? 'ACT II' : 'ACT III';
  return `<details class="run-route"${open ? ' open' : ''}>
    <summary>
      <span class="rr-badge">TX ORDER</span>
      <span>Transmission Running Order</span>
      <span class="route-summary-meta">
        <span class="route-summary-act" data-act="${actNum}">${actRoman}</span>
        <span class="route-summary-pill">M${Math.min(9, nextIdx + 1)}/9 · ${doneMatches} cleared</span>
        <span class="route-summary-seed">${esc(runState.seed)}</span>
      </span>
    </summary>
    <div class="route-map-wrap">${renderRouteMapSvg(runState, { vertical, interactive })}</div>
  </details>`;
}

export function wireRouteMapInteractions(overlay) {
  const wrap = overlay?.querySelector('.route-map-wrap');
  if (!wrap) return;
  const setHoverOpp = (oppId) => {
    for (const el of wrap.querySelectorAll('.rm-node-item[data-route-opp]')) {
      el.classList.toggle('is-highlighted', Boolean(oppId && el.dataset.routeOpp === oppId));
    }
    for (const el of wrap.querySelectorAll('.rm-edge[data-route-edge-opp]')) {
      el.classList.toggle('is-highlighted', Boolean(oppId && el.dataset.routeEdgeOpp === oppId));
    }
    for (const btn of overlay.querySelectorAll('.btn-pick-opp')) {
      btn.classList.toggle('route-linked', Boolean(oppId && btn.dataset.opp === oppId));
    }
  };
  for (const btn of overlay.querySelectorAll('.btn-pick-opp')) {
    const id = btn.dataset.opp;
    btn.addEventListener('mouseenter', () => setHoverOpp(id));
    btn.addEventListener('mouseleave', () => setHoverOpp(null));
    btn.addEventListener('focus', () => setHoverOpp(id));
    btn.addEventListener('blur', () => setHoverOpp(null));
  }
  for (const node of wrap.querySelectorAll('.rm-node-item.clickable[data-route-opp]')) {
    const id = node.dataset.routeOpp;
    node.addEventListener('mouseenter', () => setHoverOpp(id));
    node.addEventListener('mouseleave', () => setHoverOpp(null));
    node.addEventListener('click', () => {
      overlay.querySelector(`.btn-pick-opp[data-opp="${id}"]`)?.click();
    });
    node.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        overlay.querySelector(`.btn-pick-opp[data-opp="${id}"]`)?.click();
      }
    });
  }
}

// Title transmission clock: one interval at a time, ticks only while the
// title card is on screen and the tab is visible; each tick reads the clock
// afresh, so returning from a background tab or sleep shows the right time.
let titleClockTimer = null;
export function stopTitleClock() {
  if (titleClockTimer) { clearInterval(titleClockTimer); titleClockTimer = null; }
}
export function startTitleClock(overlay) {
  stopTitleClock();
  const svg = overlay?.querySelector('.tx-clock');
  if (!svg) return;
  const hourHand = svg.querySelector('.tx-hour-hand');
  const minuteHand = svg.querySelector('.tx-minute-hand');
  const secondHand = svg.querySelector('.tx-second-hand');
  if (!hourHand || !minuteHand || !secondHand) return;
  const tick = () => {
    const now = new Date();
    const s = now.getSeconds() + now.getMilliseconds() / 1000;
    const m = now.getMinutes() + s / 60;
    const h = (now.getHours() % 12) + m / 60;
    hourHand.setAttribute('transform', `rotate(${(h * 30).toFixed(2)} 50 50)`);
    minuteHand.setAttribute('transform', `rotate(${(m * 6).toFixed(2)} 50 50)`);
    secondHand.setAttribute('transform', `rotate(${(s * 6).toFixed(2)} 50 50)`);
  };
  tick();
  titleClockTimer = setInterval(() => { if (!document.hidden) tick(); }, 1000);
}

const SPELLED = ['NIL', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'];
// A Saturday-afternoon results line in the manner of the vidiprinter, built from the player's own record.
export function vidiprinterText(saveDoc) {
  const st = saveDoc.stats;
  const spell = (n) => (n >= 7 && n <= 10 ? ` (${SPELLED[n]})` : '');
  return `FULL TIME: BIRT ${st.runsWon}${spell(st.runsWon)} LICENCE REVOKED ${Math.max(0, st.runsPlayed - st.runsWon)}${spell(Math.max(0, st.runsPlayed - st.runsWon))}   LOU REED BEATEN ${st.louReedWins}`;
}
