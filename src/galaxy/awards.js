// Honours (15 Dec 2026, owner: "update leaderboards and the end game screen with new achievements now that we have added
// so much more stuff"): one list for both screens, each held by the player who leads it. Rows are standings() lines
// (world/stats.js). `k` is also the leaderboard column a card sorts by. Who hired pirates stays secret until the galaxy
// is won: only the final end card names the Pirate king (`finalOnly`; its number is only in the rows finalize() freezes).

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
/** Destroyed ÷ lost (credits); Infinity when they destroyed something and lost nothing. */
export const ratioOf = (r) => (r.lostValue > 0 ? r.killedValue / r.lostValue : r.killedValue > 0 ? Infinity : 0);
export const ratioText = (r) => { const x = ratioOf(r); return x === Infinity ? '∞' : x ? x.toFixed(x >= 10 ? 0 : 2) : '–'; };
const many = (n, one, more = `${one}s`) => `${fmt(n)} ${n === 1 ? one : more}`;

export const AWARD_GROUPS = ['War', 'Empire', 'Strange powers'];
// k, title, what it's for, group, shown value, then (optional) v: number to rank by (default r[k]), min: least that earns it,
// throne: true = the end card leaves it out (the throne picture and the standings already say it).
export const AWARDS = [
  { k: 'fleetValue', title: 'Armada', what: 'strongest forces now', g: 'War', c: (r) => `${short(r.fleetValue)} cr`, throne: true },
  { k: 'kills', title: 'Ace', what: 'most kills', g: 'War', c: (r) => many(r.kills, 'kill') },
  { k: 'killedValue', title: 'Warlord', what: 'most destroyed', g: 'War', c: (r) => `${short(r.killedValue)} cr` },
  { k: 'ratio', title: 'Sharpshooter', what: 'best K/D', g: 'War', c: (r) => `${ratioText(r)} K/D`, v: ratioOf },
  { k: 'best', title: 'Devastator', what: 'most destroyed in one battle', g: 'War', c: (r) => `${short(r.best.value)} cr`, v: (r) => r.best?.value || 0 },
  { k: 'upset', title: 'Giant slayer', what: 'won against the longest odds', g: 'War', c: (r) => `against ${r.upset.odds.toFixed(1)} to 1`, v: (r) => r.upset?.odds || 0, min: 1.1 },
  { k: 'held', title: 'Guardian', what: 'most attacks beaten off', g: 'War', c: (r) => many(r.held, 'attack') },
  { k: 'admiral', title: 'Living legend', what: 'most famous admiral', g: 'War', c: (r) => `${r.admiral.name}, level ${r.admiral.level}`, v: (r) => r.admiral?.total || 0 },
  { k: 'taken', title: 'Conqueror', what: 'most worlds taken', g: 'War', c: (r) => many(r.taken, 'world') },
  { k: 'battles', title: 'Veteran', what: 'most battles', g: 'War', c: (r) => many(r.battles, 'battle') },
  { k: 'bounty', title: 'Bounty hunter', what: 'most bounty', g: 'War', c: (r) => `${short(r.bounty)} cr` },
  { k: 'pirates', title: 'Pirate hunter', what: 'most pirate ships destroyed', g: 'War', c: (r) => `${short(r.pirates)} cr` },
  { k: 'hired', title: 'Pirate king', what: 'secretly hired the most pirates', g: 'War', c: (r) => `${short(r.hired)} cr of pirates`, finalOnly: true },
  { k: 'lost', title: 'Martyr', what: 'most ships lost', g: 'War', c: (r) => many(r.lost, 'ship') },

  { k: 'worlds', title: 'Emperor', what: 'most worlds', g: 'Empire', c: (r) => many(r.worlds, 'world'), throne: true },
  { k: 'earned', title: 'Tycoon', what: 'most credits earned', g: 'Empire', c: (r) => `${short(r.earned)} cr` },
  { k: 'built', title: 'Shipwright', what: 'most ships built', g: 'Empire', c: (r) => many(r.built, 'ship') },
  { k: 'builtDefences', title: 'Fortress builder', what: 'most defences built', g: 'Empire', c: (r) => many(r.builtDefences, 'defence') },
  { k: 'trade', title: 'Merchant prince', what: 'most earned from trade', g: 'Empire', c: (r) => `${short(r.trade)} cr` },
  { k: 'tolls', title: 'Toll keeper', what: "most earned from others' merchants", g: 'Empire', c: (r) => `${short(r.tolls)} cr` },
  { k: 'citizens', title: 'Great ancestor', what: 'most citizens of their species', g: 'Empire', c: (r) => `${short(r.citizens)} alive` },
  { k: 'species', title: 'Melting pot', what: 'most species on their worlds', g: 'Empire', c: (r) => many(r.species, 'species', 'species'), min: 2 },

  { k: 'summons', title: 'Summoner', what: 'most Dimension horrors summoned', g: 'Strange powers', c: (r) => many(r.summons, 'horror') },
  { k: 'pods', title: 'Mad scientist', what: 'most horror pods taken to battle', g: 'Strange powers', c: (r) => many(r.pods, 'pod') },
  { k: 'rifts', title: 'Doomsayer', what: 'most Doomsday Rift Engines taken to battle', g: 'Strange powers', c: (r) => many(r.rifts, 'engine') },
  { k: 'armed', title: 'Firebrand', what: 'most citizens who took up arms', g: 'Strange powers', c: (r) => `${short(r.armed)} rebels` },
  { k: 'purged', title: 'Tyrant', what: 'most citizens purged', g: 'Strange powers', c: (r) => `${short(r.purged)} purged` },
];

const listed = (end) => AWARDS.filter((a) => (end ? !a.throne : !a.finalOnly));
const valueOf = (a, r) => (a.v ? a.v(r) : r[a.k]) || 0;
const rankedBy = (a, rows) => rows.filter((r) => valueOf(a, r) >= (a.min ?? 0) && valueOf(a, r) > 0)
  .sort((x, y) => { const p = valueOf(a, x), q = valueOf(a, y); return p === q ? x.rank - y.rank : q > p ? 1 : -1; });

/** Who holds what: [{ a, r }] in list order (honours nobody has earned are left out). */
export function honoursOf(rows, { end = false } = {}) {
  return listed(end).map((a) => ({ a, r: rankedBy(a, rows)[0] })).filter((h) => h.r);
}

/** The honours a player came closest to without holding them: [{ a, place }], best places first. */
export function nearHonours(rows, pid, { end = false, n = 3 } = {}) {
  return listed(end).map((a) => ({ a, place: rankedBy(a, rows).findIndex((r) => r.id === pid) + 1 }))
    .filter((x) => x.place > 1).sort((x, y) => x.place - y.place).slice(0, n);
}
