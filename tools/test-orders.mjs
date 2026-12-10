// Orders while a battle is being fought (owner, 10 Dec 2026: "i noticed i can't do anything while a battle is being
// calculated is there a way to fix this?"). The server used to make every order wait until the battle was over. Now an
// order that doesn't change the battle goes through at once, one that would is refused, and the battle, its result and
// its replay are exactly what they would have been without the orders.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Game } from '../server/game.mjs';
import { createWorld } from '../src/world/world.js';
import { HOUR_MS } from '../src/world/rules.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const world = createWorld({ players: Array.from({ length: 6 }, (_, k) => ({ name: `Bot ${k + 1}`, bot: true })), seed: 11, planetsPerPlayer: 5 });

/** Run the galaxy until its first battle is over; `during(g, B)` is called while that battle is being fought. */
async function firstBattle(during) {
  const dir = mkdtempSync(join(tmpdir(), 'lsb-orders-'));
  Game.create(dir, structuredClone(world));
  const logs = [];
  const g = new Game({ dir, speed: 0, log: (m) => logs.push(m), aheadWorkers: 0 });
  const orig = g.fight.bind(g);
  let seen = null, fought = 0;
  g.fight = (B, ev, plan) => {
    fought++;
    const done = orig(B, ev, plan);
    if (!seen) seen = { B, ev, out: during ? during(g, B, done) : null };
    return done;
  };
  // Stop right after the first battle: jump in small steps.
  const early = g.act(0, { type: 'research', tech: 'gov', now: false }); // sent before the battle, waiting for its turn
  let t = 0;
  while (!seen && t < 40) { await g.jump(HOUR_MS / 2); t++; }
  const earlyR = await early;
  const out = seen && (await seen.out);
  const id = g.world.log.find((e) => e.battle)?.battle.id;
  const replay = id ? readFileSync(join(dir, 'replays', `${id}.bin.gz`)).toString('base64') : null;
  const res = { g, B: seen?.B, out, earlyR, replay, fought, logs, world: g.world };
  rmSync(dir, { recursive: true, force: true });
  return res;
}

const base = await firstBattle(null);
ok(base.B, 'the test galaxy has a battle');
const inBattle = new Set(base.B.groups.map((g) => g.owner));
const outsider = base.world.players.find((p) => !inBattle.has(p.id) && !p.eliminated).id;
const fighter = base.B.groups.find((g) => g.owner !== null && base.world.designs[g.design]?.owner === g.owner);
ok(fighter, 'a player fights with a design of their own');

const run = await firstBattle(async (g, B, done) => {
  let finished = false;
  done.then(() => { finished = true; });
  ok(g.fighting, 'the server knows a battle is being fought');
  // An order that has nothing to do with the battle: goes through at once.
  const r1 = await g.act(outsider, { type: 'research', tech: 'gov', now: false });
  const stillFighting = !finished && !!g.fighting;
  // Renaming a ship design that is in the battle changes the battle (its names are in the replay): refused.
  const r2 = await g.act(fighter.owner, { type: 'rename', design: fighter.design, name: 'Renamed mid-battle' });
  // A nonsense order still gets its normal answer.
  const r3 = await g.act(outsider, { type: 'research', tech: 'nonsense' });
  return { r1, r2, r3, stillFighting };
});
const { r1, r2, r3, stillFighting } = run.out;
ok(r1.ok, `an order that doesn't touch the battle goes through (${r1.error || 'ok'})`);
ok(stillFighting, 'it went through while the battle was still being fought');
ok(run.world.research.p[outsider].next === 'gov', 'and it really happened');
ok(!r2.ok && /would change the battle/.test(r2.error), `an order that would change the battle is refused (${r2.error})`);
ok(run.world.designs[fighter.design].name !== 'Renamed mid-battle', 'and nothing changed');
ok(!r3.ok, 'a bad order is still refused');
ok(run.earlyR.ok, `an order waiting its turn when the battle started went through too (${run.earlyR.error || 'ok'})`);
ok(run.fought === base.fought, 'the battle was fought once');
ok(run.replay === base.replay, 'the battle and its replay are exactly the same as with no orders');
const strip = (w) => { const c = structuredClone(w); for (const p of Object.values(c.research.p)) p.next = null; c.log = c.log.filter((e) => e.battle); return JSON.stringify(c.log); };
ok(strip(run.world) === strip(base.world), 'the battle log is the same');
ok(!run.logs.some((l) => /failed/i.test(l)), 'nothing failed');
console.log(`test-orders: ${checks} checks passed`);
