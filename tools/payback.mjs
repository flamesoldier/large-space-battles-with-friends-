// How long things took to pay off in a real game (owner, 2 Jan 2027: "how long it took for particular strategies to pay off in the real
// game"): reads a balance download.
//   node --max-old-space-size=6000 tools/payback.mjs <balance download> [--hourly "player name" --from 7 --to 9]
// 1 each player's money in and out by kind (world.money)   2 how fast tax + royalties doubled, day by day (hourly snapshots; trade is NOT in them)
// 3 merchants: what a trip pays against the merchant shipyard's price, hours until it has paid for itself, and doubling time if all is put back in
// 4 warships: bounty against what shipyards cost
import { readFileSync } from 'node:fs';
import { MERCHANT_YARD_MULT, MERCHANT_INTERVAL_MIN } from '../src/shared/economy.js';
const args = process.argv.slice(2), flag = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const r = JSON.parse(readFileSync(args[0], 'utf8')), w = r.world, S = r.records.filter((x) => x.kind === 'snapshot'), name = (i) => w.players[i].name, DAY = 864e5;
const f = (v) => (Math.abs(v) >= 1e12 ? `${(v / 1e12).toFixed(2)}T` : Math.abs(v) >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : Math.abs(v) >= 1e4 ? `${(v / 1e3).toFixed(0)}k` : String(Math.round(v)));
const at = (d) => S.reduce((a, b) => (Math.abs(b.t - d * DAY) < Math.abs(a.t - d * DAY) ? b : a));
const P = (s, id) => s.players.find((x) => x.id === id) || { income: 0, credits: 0, worlds: 0 };
if (flag('--hourly')) {
  const id = w.players.findIndex((p) => p.name === flag('--hourly')); let prev = null;
  for (const s of S) { const d = s.t / DAY; if (d < Number(flag('--from', 0)) || d > Number(flag('--to', 99))) continue; const p = P(s, id); console.log(`day ${d.toFixed(2)}  credits ${f(p.credits).padStart(8)}  tax+royalties ${f(p.income).padStart(8)}/h  worlds ${p.worlds}  credits since last hour ${prev ? f(p.credits - prev.credits) : ''}`); prev = p; }
  process.exit(0);
}
console.log('1. MONEY');
for (const p of w.players) { const m = w.money?.p[p.id]; if (!m) continue; const L = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${f(v)}`).join(', '); console.log(`${p.name} (${w.gov?.[p.id]?.cur || 'no government'}${w.gov?.[p.id] ? ` from day ${(w.gov[p.id].at / DAY).toFixed(1)}` : ''})\n   in:  ${L(m.in)}\n   out: ${L(m.out)}`); }
console.log('\n2. TAX + ROYALTIES: hours to double');
const last = Math.floor(S.at(-1).t / DAY), spans = []; for (let d = 1; d + 2 <= last; d += 2) spans.push([d, d + 2]);
for (const p of w.players) console.log(`${p.name.padEnd(26)}${spans.map(([a, b]) => { const x = P(at(a), p.id).income, y = P(at(b), p.id).income; return `day ${a}-${b}: ${x > 0 && y > x * 1.02 ? `${((b - a) * 24 / Math.log2(y / x)).toFixed(0)} h` : y > 0 ? 'falling' : 'out'}`.padEnd(17); }).join('')}`);
console.log('\n3. MERCHANTS (trips on their way at the end; each world\'s own shipyards)');
const seen = new Set();
for (const t of [...w.trips].sort((a, b) => b.net - a.net)) {
  const Y = (w.planets[t.from].myards || []).map((y) => ({ n: y.n || 1, paid: y.paid, holds: w.designs[y.design].holds ?? w.designs[y.design].cargo ?? 0, name: w.designs[y.design].name, cost: w.designs[y.design].cost })).filter((y) => y.holds > 0), per = t.holds ? t.profit / t.holds : 0, h = (t.back - t.depart) / 36e5;
  for (const y of Y) { const key = `${t.owner}|${y.name}|${y.cost}|${t.stops.length}`; if (!per || seen.has(key)) continue; seen.add(key); const pays = per * y.holds, price = y.cost * MERCHANT_YARD_MULT, every = MERCHANT_INTERVAL_MIN / 60, n = Math.ceil(price / pays), back = h + every * n;
    let lo = 1e-6, hi = 5; for (let k = 0; k < 60; k++) { const g = (lo + hi) / 2; if ((pays * Math.exp(-g * (h + every))) / (1 - Math.exp(-g * every)) > price) lo = g; else hi = g; }
    console.log(`${name(t.owner)}: ${y.name}, ${y.holds} holds, shipyard ${f(price)}, route of ${t.stops.length} worlds (${h.toFixed(1)} h): ${f(pays)} a trip, paid back in ${back.toFixed(1)} h, money doubles every ${(Math.LN2 / lo).toFixed(1)} h if put back in`); }
}
console.log('\n4. WARSHIPS: bounty per credit of shipyards and defences');
for (const p of w.players) { const m = w.money?.p[p.id]; if (!m) continue; const c = (m.out.yards || 0) + (m.out.yardEdits || 0) + (m.out.defences || 0) + (m.out.pirates || 0); if (c > 0) console.log(`${p.name.padEnd(26)}${f(m.in.bounty || 0)} / ${f(c)} = ${((m.in.bounty || 0) / c).toFixed(3)}   worlds most at once ${w.stats.p[p.id]?.peak}`); }
