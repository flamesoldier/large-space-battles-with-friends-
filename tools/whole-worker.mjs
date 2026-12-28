// The next battle of a saved game that is fought whole, put through the server's own battle worker (server/battleWorker.mjs) as the live game would:
// how long planning it takes on the server's thread, how long the fight takes, the worker's result applied to the world.
//   node tools/whole-worker.mjs <balance download> [ships at least, 0]
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { upgradeWorld, advanceTo, dueEvent, planEvent, applyEvent } from '../src/world/world.js';
import { battleRecord } from '../src/world/balance.js';
import { shipsIn } from '../src/world/battleSetup.js';
import { guessBattle, battleKey } from '../server/lookAhead.mjs';
import { battleBytes } from '../server/game.mjs';
const world = JSON.parse(readFileSync(process.argv[2], 'utf8')).world, least = Number(process.argv[3] || 0); upgradeWorld(world);
const end = world.clock + 6 * 3600e3;
for (;;) {
  const ev = dueEvent(world, end); if (!ev) { console.log('none due'); break; }
  advanceTo(world, ev.at); let t0 = performance.now(); const plan = planEvent(world, ev), B = plan.battle;
  if (plan.kind !== 'battle' || !B.whole || shipsIn(B) < least) { applyEvent(world, ev, plan, plan.kind === 'battle' ? guessBattle(world, B) : null); continue; }
  const planMs = performance.now() - t0; t0 = performance.now(); battleKey(B); const keyMs = performance.now() - t0; t0 = performance.now();
  const w = new Worker(new URL('../server/battleWorker.mjs', import.meta.url)); let notes = 0;
  const out = await new Promise((r) => { w.on('message', (m) => { if (m.type === 'progress') notes++; else r(m); }); w.on('error', (e) => r({ error: String(e) })); w.postMessage({ scenario: B }); }); w.terminate();
  if (out.error) { console.log('FAILED', out.error); process.exit(1); }
  const ms = performance.now() - t0, entry = applyEvent(world, ev, plan, out.result), rec = battleRecord(world, B, out.result, out.balance, entry, {});
  console.log(`${world.planets[B.planet].name}: ${shipsIn(B)} ships. Planned in ${planMs.toFixed(0)} ms, key ${keyMs.toFixed(0)} ms, fought in ${(ms / 1000).toFixed(1)} s (${notes} progress notes, counted at ${(battleBytes(B) / 1e9).toFixed(1)} GB), replay ${(gzipSync(out.bytes, { level: 6 }).length / 1e6).toFixed(0)} MB gzipped`);
  console.log(entry.text); console.log(JSON.stringify({ seconds: entry.battle.seconds, whole: entry.battle.whole, ships: entry.battle.ships, survived: entry.battle.survived }), rec ? 'recorded' : 'NOT RECORDED'); break;
}
