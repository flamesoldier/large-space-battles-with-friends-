// Stacks of shipyards (owner, 25 Dec 2026: "Can you stack multiple shipyards of the same design to save on resources?"). Shipyards and
// merchant shipyards of one design on one world are ONE record with a count, like defences: { id, design, list, paid, built, …, n }.
//   n      how many shipyards it stands for (absent: 1, as in every save from before)
//   list   list price of EACH; paid, built: of all of them together
// Never count records: use countYards(list). Changing one of a stack takes it out first (splitYard); records that have become the same
// are put together again by stackYards (after every buy and change, and once for an older save: upgradeWorld).

/** How many shipyards this record stands for. */
export const yardN = (y) => y.n || 1;
/** How many shipyards there are in a list of records (undefined: 0). */
export function countYards(list) { let n = 0; for (const y of list || []) n += y.n || 1; return n; }

/** Put together the records that are the same: one design, one price, building at the same moment, none being changed or sold. In place. */
export function stackYards(list) {
  if (!list || list.length < 2) return list;
  const by = new Map();
  let m = 0;
  for (const y of list) {
    if (y.editAt == null && y.sellAt == null) {
      const key = `${y.design}|${y.list}|${y.next ?? ''}`, s = by.get(key);
      if (s) { s.n = yardN(s) + yardN(y); s.paid += y.paid; s.built += y.built || 0; if (y.since < s.since) s.since = y.since; continue; }
      by.set(key, y);
    }
    list[m++] = y;
  }
  list.length = m;
  return list;
}

/** Take one shipyard out of record y (its share of what was paid and built goes with it) as its own record `id`, or y itself if it is only one. */
export function splitYard(list, y, id) {
  const n = yardN(y);
  if (n === 1) return y;
  const one = { ...y, id, paid: Math.round(y.paid / n), built: Math.floor((y.built || 0) / n) };
  delete one.n;
  y.paid -= one.paid; y.built -= one.built;
  if (n > 2) y.n = n - 1; else delete y.n;
  list.push(one);
  return one;
}
