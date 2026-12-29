// Runs one battle off the main thread, so the server keeps answering players while a big fight
// (seconds to minutes of compute) resolves. Receives the Battle scenario from planEvent(), sends
// back progress, readBattle()'s result and the packed replay.

import { parentPort } from 'node:worker_threads';
import { DT } from '../src/sim/battle.js';
import { battleFor } from '../src/sim/fight.js';
import { readBattle, stampReplay } from '../src/world/battleSetup.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { battleBalance } from '../src/world/balance.js';

// Ships left on each side of the summary (0 attackers, 1 the world's side), for the progress bar.
function sideAlive(b, scen) {
  const out = [0, 0];
  const sideOf = [];
  for (const g of scen.groups) sideOf[g.team ?? g.side] = g.side;
  b.teamAlive.forEach((n, t) => { out[sideOf[t] ?? 0] += n; });
  return out;
}

parentPort.on('message', ({ scenario }) => {
  try {
    const t0 = performance.now();
    const b = battleFor(scenario);
    let lastNote = 0;
    while (!b.done) {
      b.step();
      const now = performance.now();
      if (now - lastNote > 500) {
        lastNote = now;
        parentPort.postMessage({ type: 'progress', seconds: Math.round(b.tick * DT), frac: Math.min(1, b.tick / b.maxTicks), alive: sideAlive(b, scenario) });
      }
    }
    const result = readBattle(b, scenario);
    let balance = null;
    try { balance = battleBalance(b, scenario); } catch {} // balance data must never cost a battle
    let bytes = null, lost = null; // a recording that can't be put together costs the replay, never the battle (30 Dec 2026: 10 hours of work thrown away, twice)
    try { const rep = b.toReplay(); stampReplay(rep, scenario); bytes = packReplay(rep.meta, rep.cols); } catch (err) { bytes = null; lost = String(err?.stack || err); }
    parentPort.postMessage({ type: 'done', result, balance, bytes, lost, computeMs: Math.round(performance.now() - t0) }, bytes ? [bytes.buffer] : []);
  } catch (err) {
    parentPort.postMessage({ type: 'error', error: String(err?.stack || err) });
  }
});
