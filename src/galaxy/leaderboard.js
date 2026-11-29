// Leaderboards (owner, 29 Nov 2026: "an leaderboards button… all the information that the end screen has but so we
// can keep track of everything… total ships of each player and total credit value, kills, deaths etc pretty much any
// stat that would be interesting"). Pure HTML from endReport() (world/stats.js), like the end card, so it always shows
// the same numbers. Opened from the top bar; refreshed while open.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');
/** 1,234,567 → "1.23M". */
export function short(n) {
  n = Math.round(n || 0);
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(a >= 1e10 ? 1 : 2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  return fmt(n);
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const pct = (x) => `${Math.round(x * 100)}%`;

/** Destroyed ÷ lost (credits); Infinity when they destroyed something and lost nothing. */
export const ratioOf = (r) => (r.lostValue > 0 ? r.killedValue / r.lostValue : r.killedValue > 0 ? Infinity : 0);
export const winRateOf = (r) => (r.battles > 0 ? r.wins / r.battles : 0);
const ratioText = (r) => { const x = ratioOf(r); return x === Infinity ? '∞' : x ? x.toFixed(x >= 10 ? 0 : 2) : '–'; };

// Every column: key, header, group, tooltip, value to sort by, cell HTML.
export const LB_COLS = [
  { k: 'worlds', h: 'Worlds', g: 'Empire', tip: 'Worlds held now (most held at once)', v: (r) => r.worlds, c: (r) => `${fmt(r.worlds)}${r.peak > r.worlds ? ` <em>(${fmt(r.peak)})</em>` : ''}` },
  { k: 'income', h: 'Income', g: 'Empire', tip: 'Credits per hour from their worlds now', v: (r) => r.income, c: (r) => `${fmt(r.income)}<em>/h</em>` },
  { k: 'credits', h: 'Credits', g: 'Empire', tip: 'Credits in the bank now', v: (r) => r.credits, c: (r) => short(r.credits) },
  { k: 'yards', h: 'Shipyards', g: 'Empire', tip: 'Shipyards now (what they cost)', v: (r) => r.yards, c: (r) => `${fmt(r.yards)}${r.yardValue ? ` <em>${short(r.yardValue)} cr</em>` : ''}` },
  { k: 'ships', h: 'Ships', g: 'Forces', tip: 'Ships they have now, at their worlds and in flight', v: (r) => r.ships, c: (r) => fmt(r.ships) },
  { k: 'defences', h: 'Defences', g: 'Forces', tip: 'Defences standing at their worlds now', v: (r) => r.defences, c: (r) => fmt(r.defences) },
  { k: 'fleetValue', h: 'Force value', g: 'Forces', tip: 'Credits of every ship and defence they have now (full block price)', v: (r) => r.fleetValue, c: (r) => `${short(r.fleetValue)} cr` },
  { k: 'kills', h: 'Kills', g: 'Combat', tip: 'Enemy ships and defences they destroyed (a ship several players hit is shared by damage; counted since 29 Nov 2026)', v: (r) => r.kills, c: (r) => fmt(r.kills) },
  { k: 'killedValue', h: 'Destroyed', g: 'Combat', tip: 'Credits of enemy ships and defences they destroyed', v: (r) => r.killedValue, c: (r) => `${short(r.killedValue)} cr` },
  { k: 'lost', h: 'Deaths', g: 'Combat', tip: 'Their own ships and defences destroyed', v: (r) => r.lost, c: (r) => fmt(r.lost) },
  { k: 'lostValue', h: 'Lost', g: 'Combat', tip: 'Credits of their own ships and defences destroyed', v: (r) => r.lostValue, c: (r) => `${short(r.lostValue)} cr` },
  { k: 'ratio', h: 'K/D', g: 'Combat', tip: 'Credits destroyed for every credit lost', v: ratioOf, c: ratioText },
  { k: 'battles', h: 'Battles', g: 'Combat', tip: 'Battles won / fought', v: (r) => r.battles, c: (r) => `${fmt(r.wins)}<em>/${fmt(r.battles)}</em>` },
  { k: 'winRate', h: 'Win %', g: 'Combat', tip: 'Share of their battles they were on the winning side of', v: winRateOf, c: (r) => (r.battles ? pct(winRateOf(r)) : '–') },
  { k: 'taken', h: 'Worlds taken', g: 'Combat', tip: 'Worlds they captured (militia worlds included)', v: (r) => r.taken, c: (r) => fmt(r.taken) },
  { k: 'biggest', h: 'Biggest battle', g: 'Combat', tip: 'Ships in the biggest battle they fought', v: (r) => r.biggest?.ships || 0, c: (r) => (r.biggest ? `${fmt(r.biggest.ships)} <em>${esc(r.biggest.planet)}</em>` : '–') },
  { k: 'earned', h: 'Earned', g: 'Economy', tip: 'Credits earned all game: income plus bounty', v: (r) => r.earned, c: (r) => `${short(r.earned)} cr` },
  { k: 'bounty', h: 'Bounty', g: 'Economy', tip: 'Bounty earned all game', v: (r) => r.bounty, c: (r) => `${short(r.bounty)} cr` },
  { k: 'built', h: 'Built', g: 'Economy', tip: 'Ships their shipyards built (+ defences built)', v: (r) => r.built, c: (r) => `${fmt(r.built)}${r.builtDefences ? ` <em>+${fmt(r.builtDefences)}</em>` : ''}` },
];

// Who leads each category (shown as cards above the table).
const LEADERS = [
  ['worlds', 'Emperor', 'most worlds', (r) => `${fmt(r.worlds)} worlds`],
  ['fleetValue', 'Armada', 'strongest forces now', (r) => `${short(r.fleetValue)} cr`],
  ['kills', 'Ace', 'most kills', (r) => `${fmt(r.kills)} kills`],
  ['killedValue', 'Warlord', 'most destroyed', (r) => `${short(r.killedValue)} cr`],
  ['ratio', 'Sharpshooter', 'best K/D', (r) => `${ratioText(r)} K/D`],
  ['earned', 'Tycoon', 'most credits earned', (r) => `${short(r.earned)} cr`],
  ['bounty', 'Bounty hunter', 'most bounty', (r) => `${short(r.bounty)} cr`],
  ['built', 'Shipwright', 'most ships built', (r) => `${fmt(r.built)} ships`],
  ['taken', 'Conqueror', 'most worlds taken', (r) => `${fmt(r.taken)} worlds`],
  ['battles', 'Veteran', 'most battles', (r) => `${fmt(r.battles)} battles`],
  ['lost', 'Martyr', 'most ships lost', (r) => `${fmt(r.lost)} ships`],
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
  const rows = R.standings;
  if (!rows.length) return '<p class="hint">No players yet.</p>';
  const sw = (c) => `<span class="ec-sw" style="background:${esc(c)}"></span>`;
  const who = (r) => `<span class="lb-who">${sw(r.color)}<b>${esc(r.name)}</b>${r.id === me ? ' <span class="lb-tag you">you</span>' : ''}${r.bot ? ' <span class="lb-tag">bot</span>' : ''}${r.winner ? ' <span class="lb-tag gold">victor</span>' : r.eliminated ? ' <span class="lb-tag dim">out</span>' : ''}</span>`;

  const leaders = LEADERS.map(([k, title, what, val]) => {
    const col = LB_COLS.find((c) => c.k === k);
    const best = sortRows(rows, k, -1)[0];
    if (!best || !(col.v(best) > 0)) return '';
    return `<button class="lb-lead" data-lb-sort="${k}" style="--c:${esc(best.color)}" title="Sort the table by ${esc(col.h)}"><small>${title}</small><b>${esc(best.name)}</b><span>${val(best)}</span><i>${what}</i></button>`;
  }).join('');

  const B = R.biggest, L = R.longest;
  const tile = (v, k, s = '') => `<div class="lb-tile"><b>${v}</b><small>${k}</small>${s ? `<i>${s}</i>` : ''}</div>`;
  const galaxy = `<div class="lb-tiles">
    ${tile(fmt(R.battles), 'Battles fought')}
    ${tile(fmt(R.destroyed), 'Ships destroyed', 'militia included')}
    ${tile(fmt(rows.reduce((t, r) => t + r.ships, 0)), 'Ships in play', `${short(rows.reduce((t, r) => t + r.fleetValue, 0))} cr with defences`)}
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

  return `<div class="lb-leads">${leaders}</div>${galaxy}
    <div class="lb-scroll"><table class="lb-table"><thead>${head1}${head2}</thead><tbody>${body}</tbody></table></div>`;
}
