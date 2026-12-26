// A battle that crashes the server (owner, 26 Dec 2026): two goes, the second alone, then the game pauses just before it
// and tells everyone; an update or the admin tries it again; it ends exactly as if nothing had happened. Also when the
// whole server dies in the middle of the battle, and when a battle gets stuck.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Game } from '../server/game.mjs';
import { createWorld } from '../src/world/world.js';
import { HOUR_MS } from '../src/world/rules.js';

const SELF = new URL(import.meta.url);
const crash = (kind) => new URL(`data:text/javascript,${encodeURIComponent({
  error: `import { parentPort } from 'node:worker_threads'; parentPort.on('message', () => { throw new Error('test crash'); });`,
  stuck: `import { parentPort } from 'node:worker_threads'; parentPort.on('message', () => { for (;;); });`,
  kill: `import { parentPort } from 'node:worker_threads'; parentPort.on('message', () => { process.kill(process.pid, 'SIGKILL'); });`,
}[kind])}`);

async function toBattle(g) { for (let t = 0; t < 80 && !g.pause && !g.world.log.some((e) => e.battle); t++) await g.jump(HOUR_MS / 2); }

if (process.argv[2] === 'child') { // a server that dies at its first battle
  const g = new Game({ dir: process.argv[3], speed: 0, log: () => {}, aheadWorkers: 0, worker: crash('kill'), version: process.argv[4] });
  await toBattle(g);
  if (g.pause) console.log(`PAUSED ${g.world.clock} ${g.gameNow()}`);
  process.exit(0);
}

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const world = createWorld({ players: Array.from({ length: 6 }, (_, k) => ({ name: `Bot ${k + 1}`, bot: true })), seed: 11, planetsPerPlayer: 5 });
const dirs = [];
const fresh = () => { const d = mkdtempSync(join(tmpdir(), 'lsb-crash-')); dirs.push(d); Game.create(d, structuredClone(world)); return d; };
const open = (dir, o = {}) => { const logs = []; const g = new Game({ dir, speed: 0, log: (m) => logs.push(m), aheadWorkers: 0, version: 'v1', ...o }); g.logs = logs; return g; };
const firstBattle = (g) => JSON.stringify(g.world.log.find((e) => e.battle));

const good = open(fresh()); await toBattle(good);
ok(good.world.log.some((e) => e.battle) && !good.pause && !good.guard.now, 'a normal battle leaves nothing behind');

for (const kind of ['error', 'stuck']) {
  const g = open(fresh(), { worker: crash(kind), stuckMs: kind === 'stuck' ? 600 : 60e3 });
  await toBattle(g);
  if (!g.pause) await g.catchUp();
  ok(g.pause, `${kind}: the game is paused`);
  ok(g.logs.filter((l) => /Resolving a battle/.test(l)).length === 2 && g.logs.some((l) => /alone: it crashed/.test(l)), `${kind}: after two goes, the second alone`);
  const s = g.snapshot(0, -1), clock = g.gameNow();
  ok(s.paused?.ships > 0 && s.speed === 0 && s.paused.why === undefined && !s.status, `${kind}: players are told, without the technical reason`);
  g.setSpeed(3600); await new Promise((r) => setTimeout(r, 50)); await g.jump(HOUR_MS); await g.catchUp();
  ok(g.gameNow() === clock && clock === g.world.clock, `${kind}: time stands still`);
  ok(g.logs.filter((l) => /Resolving/.test(l)).length === 2, `${kind}: and it isn't tried again by itself`);
  g.setSpeed(0);
  if (kind === 'stuck') continue;
  const free = g.world.players.find((p) => !g.fighting.B.groups.some((x) => x.owner === p.id)).id;
  const r = await g.act(free, { type: 'research', tech: 'gov', now: false });
  ok(typeof r.ok === 'boolean' && !/paused/.test(r.error || ''), 'an order that does not touch the battle is answered as usual');
  await g.retryBattle(); await g.catchUp();
  ok(g.pause && g.logs.filter((l) => /Resolving/.test(l)).length === 3, 'the admin tries again: one more go, then paused again');
  const same = open(g.dir); await same.catchUp();
  ok(same.pause && !same.logs.some((l) => /Resolving/.test(l)), 'a restart without an update stays paused');
  await same.retryBattle(); await same.catchUp();
  ok(!same.pause && same.world.log.some((e) => e.battle), 'the admin tries again and it works: the game carries on');
}

{ // the whole server dies in the battle
  const dir = fresh(), run = (v) => spawnSync(process.execPath, [SELF.pathname, 'child', dir, v], { encoding: 'utf8' });
  ok(run('v1').signal === 'SIGKILL' && run('v1').signal === 'SIGKILL', 'the server dies twice');
  const third = run('v1');
  ok(/^PAUSED (\d+) \1$/m.test(third.stdout), 'and the third time it starts paused instead');
  ok(run('v2').signal === 'SIGKILL' && /PAUSED/.test(run('v2').stdout), 'an update that does not help: one more go, then paused again');
  const g = open(dir, { version: 'v3' });
  await g.catchUp();
  ok(!g.pause && firstBattle(g) === firstBattle(good), 'an update that helps: the battle ends exactly as it would have');
  g.guard.start('x'); g.guard.stop();
  ok(open(dir, { version: 'v3' }).guard.used('x') === 0, 'a restart in the middle of a battle is not a crash');
  Game.create(dir, structuredClone(world));
  ok(!existsSync(join(dir, 'battle-guard.json')), 'a new game starts clean');
}
for (const d of dirs) rmSync(d, { recursive: true, force: true });
console.log(`crash: ${checks} checks passed`);
process.exit(0);
