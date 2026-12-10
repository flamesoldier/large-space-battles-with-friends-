// Battles fought ahead in parallel (owner, 9 Dec 2026): the same galaxy run with and without spare battle
// workers must end exactly the same (world, battle log, replays), and some battles must really be fought ahead.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Game } from '../server/game.mjs';
import { createWorld } from '../src/world/world.js';
import { HOUR_MS } from '../src/world/rules.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const HOURS = Number(process.argv[2]) || 30;
const world = createWorld({ players: Array.from({ length: 6 }, (_, k) => ({ name: `Bot ${k + 1}`, bot: true })), seed: 11, planetsPerPlayer: 5 });

async function run(workers, memory) {
  const dir = mkdtempSync(join(tmpdir(), 'lsb-ahead-'));
  Game.create(dir, structuredClone(world));
  const logs = [];
  const g = new Game({ dir, speed: 0, log: (m) => logs.push(m), aheadWorkers: workers, ...(memory ? { memory } : {}) });
  const t0 = Date.now();
  await g.jump(HOURS * HOUR_MS);
  const ms = Date.now() - t0;
  g.dropAhead();
  const rep = readdirSync(join(dir, 'replays')).sort().map((f) => [f, f.endsWith('.json') ? JSON.stringify({ ...JSON.parse(readFileSync(join(dir, 'replays', f), 'utf8')), computeMs: 0 }) : readFileSync(join(dir, 'replays', f)).toString('base64')]);
  const out = { world: JSON.stringify(g.world), rep, ahead: { ...g.ahead }, ms, battles: g.world.log.filter((e) => e.battle).length, logs };
  rmSync(dir, { recursive: true, force: true });
  return out;
}

const one = await run(0);
const par = await run(3);
console.log(`  ${one.battles} battles in ${HOURS} game hours: one at a time ${(one.ms / 1000).toFixed(1)} s, with 3 spare workers ${(par.ms / 1000).toFixed(1)} s; fought ahead ${par.ahead.started}, used ${par.ahead.used}, wasted ${par.ahead.wasted}`);
ok(one.battles >= 5, `the test galaxy has battles (${one.battles})`);
ok(one.ahead.started === 0, 'with no spare workers nothing is fought ahead');
ok(par.ahead.used > 0, `battles were fought ahead and used (${par.ahead.used} of ${par.ahead.started})`);
ok(par.world === one.world, 'the world ends exactly the same either way');
ok(par.rep.length === one.rep.length && par.rep.every(([f, b], i) => one.rep[i][0] === f && one.rep[i][1] === b), `every replay is byte for byte the same (compute time aside) (${one.rep.length} files)`);
ok(!par.logs.some((l) => /failed/i.test(l)), 'nothing failed');
// 10 Dec 2026: how many battles run at once is limited by memory too (each battle counted by its ships).
const tight = await run(3, 1.2e9);
ok(tight.ahead.started === 0 && tight.world === one.world, `with too little memory nothing is fought ahead, same world (${tight.ahead.started})`);
ok(par.ahead.most >= 2, `with room, the waited-for battle and battles ahead run at once (up to ${par.ahead.most})`);
console.log(`test-ahead: ${checks} checks passed`);
