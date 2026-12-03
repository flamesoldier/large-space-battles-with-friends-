// Builds the balance-data download (src/world/balance.js) off the main thread: analysing every design
// (fortresses take ~0.2 s each) would otherwise hold up the live game for seconds. Receives a copy of the
// world and the path of the recorded lines, sends back the file's text.

import { parentPort, workerData } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { exportBalance } from '../src/world/balance.js';

const { world, file, extra } = workerData;
let lines = [];
try {
  lines = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
} catch { /* nothing recorded yet */ }
parentPort.postMessage(JSON.stringify(exportBalance(world, lines, extra)));
