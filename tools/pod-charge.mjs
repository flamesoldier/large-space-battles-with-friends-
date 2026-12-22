// How fast do ships with only horror pods close on the enemy? (owner, 22 Dec 2026: a player said "ships with only horrors pods
// don't move towards the enemy as fast as they should"; his: "ships with only horrors pods as there weapons should charge at the
// enemy so the horror pod range should be a close range weapon even though it doesn't attack".)
// Pod-only ships (a generated cruiser, its guns turned to armour, one pod) in each stance, alone or ahead of a main body of
// gun ships, against a gun fleet 2,400 blocks away. For the pod ships it prints their stance distance, the share of their
// top speed they make toward the enemy on the way in (from 3 s until the first of them is within 300 of an enemy), the
// time until half of them are within 150 of an enemy hull, and how many pods burst among the enemy (within 250 of one).
//
//   node tools/pod-charge.mjs [seeds=3] [pods=8] [body=16] [pod class=cruiser] [body class=cruiser] [body stance=line]
//   node tools/pod-charge.mjs --replay old|new out.bin [stance=charge] [seed=1]     one battle (8 pod cruisers ahead of 16 Artillery
//                                                                                titans) as a packed replay for tools/replay-page.mjs
//   every stance: alone, with a main body under the old rule (close-in pod ships wait for it) and under the new one (POD_RUSH:
//   pod-only ships never wait). A slow body (titan, standoff) shows what the waiting cost.
import { writeFileSync } from 'node:fs';
import { Battle, POD_RUSH } from '../src/sim/battle.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { makeDesign } from '../src/shared/designs.js';
import { BT, isWeapon } from '../src/shared/blocks.js';

const A = process.argv.slice(2), REP = A[0] === '--replay';
const [seeds, nPod, nBody] = REP ? [1, 8, 16] : [+(A[0] || 3), +(A[1] || 8), +(A[2] || 16)];
const DEF = REP ? { podClass: 'cruiser', bodyClass: 'titan', bodyStance: 'standoff' } : { podClass: A[3] || 'cruiser', bodyClass: A[4] || 'cruiser', bodyStance: A[5] || 'line' };

/** A generated ship with its guns turned to armour and one 10×10 pod where it costs the hull least. */
export function podShip(seed, stance, cls = 'cruiser') {
  const base = makeDesign(cls, seed), { w, h } = base, cells = base.cells.map((t) => (isWeapon(t) ? BT.ARMOR : t));
  const hx = base.hub % w, hy = (base.hub / w) | 0;
  let best = null;
  for (let y = 0; y + 10 <= h; y++) for (let x = 0; x + 10 <= w; x++) {
    if (hx >= x && hx < x + 10 && hy >= y && hy < y + 10) continue;
    let full = 0;
    for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) if (cells[(y + j) * w + x + i]) full++;
    if (!best || full > best.full) best = { x, y, full };
  }
  for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) cells[(best.y + j) * w + best.x + i] = BT.HORROR;
  return { ...base, name: 'Pod ship', cells, stance };
}
const median = (a) => { a.sort((p, q) => p - q); return a.length ? a[a.length >> 1] : NaN; };

export function run(seed, stance, body, rush = true, { podClass = 'cruiser', bodyClass = 'cruiser', bodyStance = 'line', pods: nPod = 8, out = null } = {}) {
  POD_RUSH.on = rush;
  const designs = [podShip(seed * 3 + 1, stance, podClass), { ...makeDesign(bodyClass, seed * 5 + 2), stance: bodyStance }, { ...makeDesign('cruiser', seed * 7 + 4), stance: 'line' }];
  const ships = [];
  for (let k = 0; k < nPod; k++) ships.push({ design: 0, team: 0, x: -1200, y: (k - (nPod - 1) / 2) * 90, a: 0 });
  for (let k = 0; k < body; k++) ships.push({ design: 1, team: 0, x: -1320 - ((k / 8) | 0) * 80, y: ((k % 8) - 3.5) * 90, a: 0 });
  for (let k = 0; k < 24; k++) ships.push({ design: 2, team: 1, x: 1200 + ((k / 8) | 0) * 80, y: ((k % 8) - 3.5) * 90, a: Math.PI });
  const b = new Battle({ designs, ships, seed, maxTime: 240 });
  const pods = b.ents.filter((e) => e.kind === 0 && e.team === 0 && e.design === 0 && !e.chunk), foes = () => b.ents.filter((e) => e.kind === 0 && e.team === 1 && !e.dead && e.alive > 0);
  const pref = pods[0].prefRange, top = pods[0].maxSpeed, bodyTop = b.ents.find((e) => e.kind === 0 && e.team === 0 && e.design === 1)?.maxSpeed ?? 0;
  let sp = 0, n = 0, contact = 0, half = 0, among = 0, burst = 0;
  const had = new Map(pods.map((e) => [e, e.pods ? e.pods.up : 0]));
  while (b.step()) {
    const F = foes();
    if (!F.length) break;
    const near = (e) => { let bd = Infinity; for (const o of F) { const d = Math.hypot(o.x - e.x, o.y - e.y) - o.radius; if (d < bd) bd = d; } return bd; };
    for (const e of pods) { // a pod gone since the last tick: did it burst among the enemy?
      const up = e.pods ? e.pods.up : 0;
      if (up < had.get(e)) { burst++; if (near(e) < 250) among++; had.set(e, up); }
    }
    if (b.tick % 5) continue;
    const live = pods.filter((e) => !e.dead && e.alive > 0);
    if (!live.length) break;
    const ds = live.map(near);
    if (!contact && Math.min(...ds) < 300) contact = b.tick;
    if (!contact && b.tick > 30) for (const e of live) { sp += e.vx / e.maxSpeed; n++; } // the enemy is in +x
    if (!half && median(ds.slice()) < 150) half = b.tick;
  }
  POD_RUSH.on = true;
  if (out) { const r = b.toReplay(); writeFileSync(out, packReplay(r.meta, r.cols)); }
  return { pref, top, bodyTop, share: n ? sp / n : NaN, contact: contact / 10, half: half ? half / 10 : NaN, burst, among };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (REP) {
    const rule = A[1] || 'new', out = A[2] || 'pod-charge.bin', stance = A[3] || 'charge', seed = +(A[4] || 1);
    const r = run(seed, stance, nBody, rule !== 'old', { ...DEF, out });
    console.log(`${stance} pod ships, ${rule} rule, seed ${seed}: ${Math.round(100 * r.share)}% of top speed on the way in, half within 150 at ${r.half} s → ${out}`);
  } else {
    console.log(`${nPod} pod-only ${DEF.podClass}s against 24 gun cruisers 2,400 blocks away, ${seeds} seeds; "with body": ${nBody} ${DEF.bodyStance} gun ${DEF.bodyClass}s behind them.`);
    for (const [body, rush] of [[0, false], [nBody, false], [nBody, true]]) for (const stance of ['charge', 'flank', 'raid', 'line', 'standoff', 'skirmish']) {
      const rs = [];
      for (let s = 1; s <= seeds; s++) rs.push(run(s, stance, body, rush, { ...DEF, pods: nPod }));
      const avg = (f) => rs.reduce((t, r) => t + f(r), 0) / rs.length, sum = (f) => rs.reduce((t, r) => t + f(r), 0);
      console.log(`${body ? (rush ? 'with body, new' : 'with body, old') : 'alone         '} ${stance.padEnd(8)} stance distance ${Math.round(avg((r) => r.pref))}, top speed ${Math.round(avg((r) => r.top))}${body ? ` (body ${Math.round(avg((r) => r.bodyTop))})` : ''} | speed on the way in ${Math.round(100 * avg((r) => r.share))}% of top | first within 300 at ${avg((r) => r.contact).toFixed(0)} s, half within 150 at ${rs.some((r) => Number.isNaN(r.half)) ? 'never (' + rs.filter((r) => Number.isNaN(r.half)).length + '/' + rs.length + ')' : avg((r) => r.half).toFixed(0) + ' s'} | pods burst among the enemy ${sum((r) => r.among)}/${sum((r) => r.burst)}`);
    }
  }
}
