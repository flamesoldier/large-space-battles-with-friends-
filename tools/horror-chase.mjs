// Do ships turn on the horrors once the other fleet has broken and run? (owner, 21 Dec 2026, Zephuvex III: "ships don't seem to
// target horrors properly": 213 of his ships chased Leigh's last 7 fleeing Mini Cubes across the map for 450 s while 60 horrors held
// the world.) Takes two designs from a replay page: a big fleet of A against a small fleet of B, with horrors holding the world.
//
//   node tools/horror-chase.mjs <replay page .html> "<design A>" "<design B>" [nA=120] [nB=40] [horrors=20] [seed=1] [away=0] [out.bin]
// away: the fleets fight this far from the world (where the horrors start), as when horrors come out of pods over time.
// Prints, every 30 s: ships left, horrors left, who has run, and how far A's ships are from the horrors' middle.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Battle } from '../src/sim/battle.js';
import { unpackReplay, packReplay } from '../src/shared/replayFormat.js';

const [src, nameA, nameB, nA = 120, nB = 40, nH = 20, seed = 1, away = 0, out] = process.argv.slice(2);
const s = readFileSync(src).toString('latin1'), tag = '<script id="lsb-replay" type="text/plain">', a = s.indexOf(tag);
const { meta } = unpackReplay(gunzipSync(Buffer.from(s.slice(a + tag.length, s.indexOf('</script>', a)), 'base64')));
const pick = (n) => { const d = meta.designs.find((x) => String(x.name).toLowerCase().includes(n.toLowerCase())); if (!d) throw new Error('no design ' + n); return { ...d, cells: Uint8Array.from(d.cells) }; };
const designs = [pick(nameA), pick(nameB)], ships = [];
const row = (team, n, x0, ang) => { for (let k = 0; k < n; k++) ships.push({ design: team, team, x: x0 + (k % 4) * 40 * Math.sign(x0), y: +away + (((k / 4) | 0) - n / 8) * 40, a: ang }); };
row(0, +nA, -900, 0); row(1, +nB, 900, Math.PI);
const b = new Battle({ designs, ships, seed: +seed, maxTime: 900, teams: 2, horrors: +nH });
const near = () => { const d = []; for (const e of b.ents) if (e.kind === 0 && !e.dead && e.team === 0) d.push(Math.hypot(e.x - b.horX, e.y - b.horY)); d.sort((p, q) => p - q); return d.length ? d[d.length >> 1] | 0 : '-'; };
while (b.step()) if (b.tick % 300 === 0) console.log(`${b.tick / 10 | 0} s  ships ${b.teamAlive.slice(0, 2).join(':')}  horrors ${b.hN}  run ${[...b.routedTeams].join('')}  A's median distance to the horrors ${near()}`);
console.log(`end ${b.tick / 10 | 0} s (${b.endReason}), ships ${b.teamAlive.slice(0, 2).join(':')}, horrors left ${b.hN}`);
if (out) { const r = b.toReplay(); writeFileSync(out, packReplay(r.meta, r.cols)); console.log('replay →', out); }
