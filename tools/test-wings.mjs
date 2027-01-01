// Battles fought in wings (src/sim/wings.js, 30 Dec 2026): every ship is accounted for, and the recording says the same as the result.
import assert from 'node:assert/strict';
import { battleFor } from '../src/sim/fight.js';
import { planWings } from '../src/sim/wings.js';
import { makeDesign } from '../src/shared/designs.js';
import { makeBattleScenario, readBattle, stampReplay } from '../src/world/battleSetup.js';
import { battleBalance } from '../src/world/balance.js';
import { packReplay, unpackReplay } from '../src/shared/replayFormat.js';
const D = ['corvette', 'corvette', 'frigate', 'cruiser'].map((c, i) => makeDesign(c, i + 3)), G = [[0, 0, 900], [0, 1, 400], [1, 0, 700], [1, 2, 300], [1, 3, 5]];
const B = Object.assign(makeBattleScenario(G.map(([side, d, n]) => ({ team: side, side, owner: side, design: d, n, color: side ? '#ff6b4a' : '#4aa3ff' })), (id) => D[id], 5, { teams: 2, campOf: [1, 0], camps: 2, guestCamps: [], layout: null, maxLoad: 1 }), { maxTime: 300, hostile: [[0, 1]] });
assert.ok(B.whole); assert.equal(planWings(B), null, 'a battle this small is never fought in wings by itself');
const b = battleFor(B, { wings: { from: 0, units: 120 } }).run(), r = readBattle(b, B), bal = battleBalance(b, B);
assert.ok(b.n < 160 && b.ships === 2305, `${b.n} units for ${b.ships} ships`);
r.groups.forEach((g) => { const lost = g.killedBy.reduce((x, v) => x + v, 0) + g.unclaimed; assert.ok(g.survived >= 0 && Math.abs(g.survived + lost - g.n) < 0.5, `ships lost and left add up: ${g.n} = ${g.survived} + ${lost}`); });
assert.ok(r.groups.some((g) => g.survived < g.n), 'somebody died'); assert.equal(bal.groups.length, r.groups.length);
const rep = b.toReplay(); stampReplay(rep, B); const { meta, cols } = unpackReplay(packReplay(rep.meta, rep.cols));
let left = 0; const alone = Array.from(cols.wgNum).map((n) => n === 1); let at = 0; alone.forEach((one, i) => { for (let j = 0; j < cols.wgNum[i]; j++, at++) if ((one ? cols.shipT1[i] : cols.wgT1[at]) === 65535) left++; });
assert.equal(at, 2305); assert.equal(meta.ships, 2305); assert.equal(left, r.groups.reduce((x, g) => x + g.survived, 0), 'the recording has as many ships left as the result');
// More fighters and horrors than can be drawn: every kind of every side gets a fair share of the places (31 Dec 2026: 1.3 million Auroras, none drawn).
{ const q = battleFor(B, { wings: { from: 0, units: 400 } }), INF = 12, AUR = 11; for (const p of q.P) p.tot[INF] = p.tot[AUR] = 0;
  for (let i = 0; i < q.n; i++) q.P[q.design[i]].tot[q.team[i] ? AUR : INF] = q.team[i] ? 1 : 5;
  q.initRecorder(); q.initSquads(); q.room = 60; q.planShown(); assert.ok(q.places, 'too many to draw them all');
  for (let i = 0; i < q.n; i++) for (const k of [0, 1]) { const u = q.P[q.design[i]].tot[AUR + k] * q.num[i]; if (u > 0) q.addSquad(2 + k, q.team[i], 0, 0, u, i, true); }
  q.showMore(q.room, q.Sq.n * 5, true); const seen = [2, 3].map((k) => [0, 1].reduce((x, t) => x + q.showN[t * 5 + k], 0));
  assert.ok(seen[0] >= 15 && seen[1] >= 15 && q.drawnN <= 60, `Auroras and Infernos both drawn: ${seen}`); }
// The horrors' number at the top of a replay is how many there are, not how many are drawn (2 Jan 2027).
{ const C = Object.assign({}, B, { horrors: 50000 }), q = battleFor(C, { wings: { from: 0, units: 120 } }); if (q.hT >= 0) { q.run(); const H = q.toReplay().meta.horror; assert.equal(H.count[0], 50000); assert.equal(H.count.length, Math.floor(q.tick / 10) + 1); assert.equal(H.count.at(-1), H.left); } else assert.fail('no horrors side'); }
console.log('wings: ok');
