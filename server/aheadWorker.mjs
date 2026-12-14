// Looks ahead for the battles due next, off the server's own thread (lookAhead.mjs). One of these lives as long as
// the game; each message is a copy of the world as it stands, and the answer is the battles to start now.
import { parentPort } from 'node:worker_threads';
import { scanAhead } from './lookAhead.mjs';

parentPort.on('message', ({ id, world, ev, plan, opts }) => {
  try {
    const t0 = performance.now();
    const out = scanAhead(world, ev, plan, opts);
    parentPort.postMessage({ id, ...out, ms: Math.round(performance.now() - t0) });
  } catch (err) {
    parentPort.postMessage({ id, found: [], want: [opts?.keep], error: String(err?.stack || err) });
  }
});
