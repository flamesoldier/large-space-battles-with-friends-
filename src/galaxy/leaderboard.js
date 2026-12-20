// Leaderboards (owner, 29 Nov 2026: "an leaderboards button… all the information that the end screen has but so we
// can keep track of everything… total ships of each player and total credit value, kills, deaths etc pretty much any
// stat that would be interesting"). Pure HTML from endReport() (world/stats.js), like the end card, so it always shows
// the same numbers. Opened from the top bar; refreshed while open.

import { AWARD_GROUPS, honoursOf, ratioOf, ratioText, short } from './awards.js';

export { ratioOf };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const pct = (x) => `${Math.round(x * 100)}%`;

export const winRateOf = (r) => (r.battles > 0 ? r.wins / r.battles : 0);

// Every column: key, header, group, tooltip, value to sort by, cell HTML.
export const LB_COLS = [
  { k: 'honours', h: 'Honours', g: 'Empire', tip: 'Honours they hold now (the cards below the table)', v: (r) => r.honours?.length || 0, c: (r) => (r.honours?.length ? `<span title="${esc(r.honours.join(', '))}">${r.honours.length}</span>` : '–') },
  { k: 'worlds', h: 'Worlds', g: 'Empire', tip: 'Worlds held now (most held at once)', v: (r) => r.worlds, c: (r) => `${fmt(r.worlds)}${r.peak > r.worlds ? ` <em>(${fmt(r.peak)})</em>` : ''}` },
  { k: 'income', h: 'Income', g: 'Empire', tip: 'Credits per hour from income and royalties', v: (r) => r.income, c: (r) => `${fmt(r.income)}<em>/h</em>` },
  { k: 'credits', h: 'Credits', g: 'Empire', tip: 'Credits in the bank now', v: (r) => r.credits, c: (r) => short(r.credits) },
  // 20 Dec 2026 (owner): ranked by what the shipyards cost, how many is the extra (was the other way round).
  { k: 'yards', h: 'Shipyards', g: 'Empire', tip: 'What their shipyards cost (how many they have now)', v: (r) => r.yardValue || 0, c: (r) => (r.yards ? `${short(r.yardValue || 0)} cr <em>(${fmt(r.yards)})</em>` : '–') },
  { k: 'citizens', h: 'Citizens', g: 'Empire', tip: 'Citizens of their own species alive anywhere in the galaxy', v: (r) => r.citizens || 0, c: (r) => short(r.citizens) },
  { k: 'species', h: 'Species', g: 'Empire', tip: 'Different species living on their worlds', v: (r) => r.species || 0, c: (r) => fmt(r.species) },
  { k: 'ships', h: 'Ships', g: 'Forces', tip: 'Ships they have now, at their worlds and in flight', v: (r) => r.ships, c: (r) => fmt(r.ships) },
  { k: 'defences', h: 'Defences', g: 'Forces', tip: 'Defences standing at their worlds now', v: (r) => r.defences, c: (r) => fmt(r.defences) },
  { k: 'fleetValue', h: 'Force value', g: 'Forces', tip: 'Credits of every ship and defence they have now (full block price)', v: (r) => r.fleetValue, c: (r) => `${short(r.fleetValue)} cr` },
  { k: 'admiral', h: 'Top admiral', g: 'Forces', tip: 'Their admiral who has destroyed the most', v: (r) => r.admiral?.total || 0, c: (r) => (r.admiral ? `Lv ${r.admiral.level} <em>${esc(r.admiral.name)}</em>` : '–') },
  { k: 'kills', h: 'Kills', g: 'Combat', tip: 'Enemy ships and defences they destroyed (a ship several players hit is shared by damage; counted since 29 Nov 2026)', v: (r) => r.kills, c: (r) => fmt(r.kills) },
  { k: 'killedValue', h: 'Destroyed', g: 'Combat', tip: 'Credits of enemy ships and defences they destroyed', v: (r) => r.killedValue, c: (r) => `${short(r.killedValue)} cr` },
  { k: 'lost', h: 'Deaths', g: 'Combat', tip: 'Their own ships and defences destroyed', v: (r) => r.lost, c: (r) => fmt(r.lost) },
  { k: 'lostValue', h: 'Lost', g: 'Combat', tip: 'Credits of their own ships and defences destroyed', v: (r) => r.lostValue, c: (r) => `${short(r.lostValue)} cr` },
  { k: 'ratio', h: 'K/D', g: 'Combat', tip: 'Credits destroyed for every credit lost', v: ratioOf, c: ratioText },
  { k: 'battles', h: 'Battles', g: 'Combat', tip: 'Battles won / fought', v: (r) => r.battles, c: (r) => `${fmt(r.wins)}<em>/${fmt(r.battles)}</em>` },
  { k: 'winRate', h: 'Win %', g: 'Combat', tip: 'Share of their battles they were on the winning side of', v: winRateOf, c: (r) => (r.battles ? pct(winRateOf(r)) : '–') },
  { k: 'taken', h: 'Worlds taken', g: 'Combat', tip: 'Worlds they captured (militia worlds included)', v: (r) => r.taken, c: (r) => fmt(r.taken) },
  { k: 'held', h: 'Held', g: 'Combat', tip: 'Attacks on a world they defended that were beaten off', v: (r) => r.held || 0, c: (r) => fmt(r.held) },
  { k: 'best', h: 'Hardest blow', g: 'Combat', tip: 'Most credits they destroyed in one battle', v: (r) => r.best?.value || 0, c: (r) => (r.best ? `${short(r.best.value)} cr <em>${esc(r.best.planet)}</em>` : '–') },
  { k: 'upset', h: 'Longest odds', g: 'Combat', tip: 'Their most outvalued win: how many times their side\'s value the enemy had (two-sided battles)', v: (r) => r.upset?.odds || 0, c: (r) => (r.upset ? `${r.upset.odds.toFixed(1)}× <em>${esc(r.upset.planet)}</em>` : '–') },
  { k: 'pirates', h: 'Pirates destroyed', g: 'Combat', tip: 'Credits of pirate ships they destroyed', v: (r) => r.pirates || 0, c: (r) => (r.pirates ? `${short(r.pirates)} cr` : '–') },
  { k: 'biggest', h: 'Biggest battle', g: 'Combat', tip: 'Ships in the biggest battle they fought', v: (r) => r.biggest?.ships || 0, c: (r) => (r.biggest ? `${fmt(r.biggest.ships)} <em>${esc(r.biggest.planet)}</em>` : '–') },
  { k: 'earned', h: 'Earned', g: 'Economy', tip: 'Credits earned all game: income plus bounty', v: (r) => r.earned, c: (r) => `${short(r.earned)} cr` },
  { k: 'bounty', h: 'Bounty', g: 'Economy', tip: 'Bounty earned all game', v: (r) => r.bounty, c: (r) => `${short(r.bounty)} cr` },
  { k: 'built', h: 'Built', g: 'Economy', tip: 'Ships their shipyards built', v: (r) => r.built, c: (r) => `${fmt(r.built)}` },
  { k: 'builtDefences', h: 'Defences built', g: 'Economy', tip: 'Defences built all game', v: (r) => r.builtDefences, c: (r) => fmt(r.builtDefences) },
  { k: 'trade', h: 'Trade', g: 'Economy', tip: 'Credits their merchants brought home', v: (r) => r.trade || 0, c: (r) => (r.trade ? `${short(r.trade)} cr` : '–') },
  { k: 'tolls', h: 'Tolls', g: 'Economy', tip: "Credits paid to them by other players' merchants", v: (r) => r.tolls || 0, c: (r) => (r.tolls ? `${short(r.tolls)} cr` : '–') },
  { k: 'summons', h: 'Summoned', g: 'Strange powers', tip: 'Dimension horrors summoned in their battles', v: (r) => r.summons || 0, c: (r) => (r.summons ? fmt(r.summons) : '–') },
  { k: 'pods', h: 'Horror pods', g: 'Strange powers', tip: 'Horror pods aboard the ships they took to battle', v: (r) => r.pods || 0, c: (r) => (r.pods ? fmt(r.pods) : '–') },
  { k: 'rifts', h: 'Rift engines', g: 'Strange powers', tip: 'Doomsday Rift Engines aboard the ships they took to battle', v: (r) => r.rifts || 0, c: (r) => (r.rifts ? fmt(r.rifts) : '–') },
  { k: 'armed', h: 'Took up arms', g: 'Strange powers', tip: 'Their own citizens who took up arms (Liberation Front)', v: (r) => r.armed || 0, c: (r) => (r.armed ? short(r.armed) : '–') },
  { k: 'purged', h: 'Purged', g: 'Strange powers', tip: 'Citizens of other species they purged from their worlds (Purist Regime)', v: (r) => r.purged || 0, c: (r) => (r.purged ? short(r.purged) : '–') },
];

/** Rows sorted by a column ('rank' = the standings order). Ties keep the standings order. */
export function sortRows(rows, key, dir = -1) {
  const col = LB_COLS.find((c) => c.k === key);
  // dir -1: best first (biggest value, or rank 1 first for the standings); dir 1: the other way round.
  if (!col) return [...rows].sort((a, b) => (dir === -1 ? a.rank - b.rank : b.rank - a.rank));
  const cmp = (x, y) => (x === y ? 0 : x < y ? -1 : 1);
  return [...rows].sort((a, b) => (dir === -1 ? cmp(col.v(b), col.v(a)) : cmp(col.v(a), col.v(b))) || a.rank - b.rank);
}

/**
 * The leaderboard's HTML. R: endReport(world); me: viewing player id (or null); sort: { key, dir } (dir -1 = biggest
 * first). Clickable headers carry data-lb-sort.
 */
export function leaderboardHTML(R, me, sort = { key: 'rank', dir: -1 }) {
  const hon = honoursOf(R.standings);
  const rows = R.standings.map((r) => ({ ...r, honours: hon.filter((h) => h.r.id === r.id).map((h) => h.a.title) }));
  if (!rows.length) return '<p class="hint">No players yet.</p>';
  const sw = (c) => `<span class="ec-sw" style="background:${esc(c)}"></span>`;
  const who = (r) => `<span class="lb-who">${sw(r.color)}<b>${esc(r.name)}</b>${r.id === me ? ' <span class="lb-tag you">you</span>' : ''}${r.bot ? ' <span class="lb-tag">bot</span>' : ''}${r.winner ? ' <span class="lb-tag gold">victor</span>' : r.eliminated ? ' <span class="lb-tag dim">out</span>' : ''}</span>`;

  const card = ({ a, r }) => `<button class="lb-lead" data-lb-sort="${a.k}" style="--c:${esc(r.color)}" title="${esc(a.title)}: ${esc(a.what)}. Click to sort the table by it"><small>${a.title}</small><b>${esc(r.name)}</b><span>${esc(a.c(r))}</span><i>${a.what}</i></button>`;
  const leaders = AWARD_GROUPS.map((g) => { const l = hon.filter((h) => h.a.g === g); return l.length ? `<h4 class="lb-g">${g}</h4><div class="lb-leads">${l.map(card).join('')}</div>` : ''; }).join('');

  const B = R.biggest, L = R.longest;
  const tile = (v, k, s = '') => `<div class="lb-tile"><b>${v}</b><small>${k}</small>${s ? `<i>${s}</i>` : ''}</div>`;
  const galaxy = `<div class="lb-tiles">
    ${tile(fmt(R.battles), 'Battles fought')}
    ${tile(fmt(R.destroyed), 'Ships destroyed', 'militia included')}
    ${tile(fmt(rows.reduce((t, r) => t + r.ships, 0)), 'Ships in play', `${short(rows.reduce((t, r) => t + r.fleetValue, 0))} cr with defences`)}
    ${R.citizens ? tile(short(R.citizens), 'Citizens', 'every species') : ''}
    ${R.horrors ? tile(fmt(R.horrors), 'Horrors fought', 'in every battle') : ''}
    ${B ? tile(fmt(B.ships), 'Biggest battle', `ships at ${esc(B.planet)}`) : ''}
    ${L && L.seconds ? tile(mmss(L.seconds), 'Longest battle', `at ${esc(L.planet)}`) : ''}
  </div>`;

  const sorted = sortRows(rows, sort.key, sort.dir);
  const arrow = (k) => (sort.key === k ? (sort.dir === -1 ? ' ▼' : ' ▲') : '');
  const groups = [];
  for (const c of LB_COLS) { const g = groups[groups.length - 1]; if (g && g.g === c.g) g.n++; else groups.push({ g: c.g, n: 1 }); }
  const head1 = `<tr class="lb-groups"><th colspan="2"></th>${groups.map((g) => `<th colspan="${g.n}">${g.g}</th>`).join('')}</tr>`;
  const th = (k, h, tip, cls = '') => `<th class="${cls}${sort.key === k ? ' on' : ''}"><button data-lb-sort="${k}" title="${esc(tip)}">${h}${arrow(k)}</button></th>`;
  const head2 = `<tr>${th('rank', '#', 'Standings: most worlds, then credits earned', 'lb-rank')}<th class="lb-name">Player</th>${LB_COLS.map((c) => th(c.k, c.h, c.tip)).join('')}</tr>`;
  const body = sorted.map((r, i) => `<tr class="${r.id === me ? 'me' : ''}">
    <td class="lb-rank">${sort.key === 'rank' ? r.rank : i + 1}</td><td class="lb-name">${who(r)}</td>
    ${LB_COLS.map((c) => `<td class="${sort.key === c.k ? 'on' : ''}">${c.c(r)}</td>`).join('')}</tr>`).join('');

  return `${galaxy}
    <div class="lb-scroll"><table class="lb-table"><thead>${head1}${head2}</thead><tbody>${body}</tbody></table></div>
    <h3 class="lb-h">Honours</h3>${leaders}`; // below the table since 15 Dec 2026: 26 cards pushed it off the screen
}
