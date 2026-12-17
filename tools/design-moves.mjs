// How every design in a balance-data export moves: turn rate each way, speed forward / back / sideways, and how it gets its turning.
// Usage: node tools/design-moves.mjs <balance-data.json> [owner name filter]
import { readFileSync } from 'node:fs';
import { thrustInfo, moveStats, MOVE, BLOCKS, isThruster } from '../src/shared/blocks.js';
import { decodeDesign } from '../src/shared/shipStats.js';

const [file, who] = process.argv.slice(2);
const data = JSON.parse(readFileSync(file, 'utf8'));
const deg = (r) => Math.round(r * 57.2958);
const rows = [];
for (const [id, v] of Object.entries(data.designs)) {
  if (v.fixed) continue; // defences don't move
  if (who && !v.ownerName.toLowerCase().includes(who.toLowerCase())) continue;
  const d = decodeDesign(v.data);
  const info = thrustInfo(d.cells, d.w, d.h), m = moveStats(info, d.w);
  let thr = 0; for (const t of d.cells) if (isThruster(t)) thr += BLOCKS[t].thrust;
  const raw = (MOVE.turnK * Math.min(info.tp, info.tn)) / info.I;
  rows.push({ id, owner: v.ownerName, name: v.name, cls: v.cls, size: `${d.w}x${d.h}`, stance: v.stance, mass: Math.round(info.mass), I: Math.round(info.I), thr,
    turn: deg(m.turn), raw: raw.toFixed(2), fwd: m.maxSpeed, back: m.backSpeed, up: m.upSpeed, down: m.downSpeed, ag: m.agility, sideAg: Math.min(m.upAg, m.downAg), backAg: m.backAg });
}
rows.sort((a, b) => a.owner.localeCompare(b.owner) || a.mass - b.mass);
console.log('owner        id     name                   class      size   stance    mass      I  thrust | turn°/s raw | speed fwd back  up  down | accel fwd back side');
for (const r of rows) console.log(`${r.owner.slice(0, 12).padEnd(12)} ${r.id.padEnd(6)} ${r.name.slice(0, 22).padEnd(22)} ${r.cls.padEnd(10)} ${r.size.padEnd(6)} ${r.stance.padEnd(9)} ${String(r.mass).padStart(4)} ${String(r.I).padStart(6)} ${String(r.thr).padStart(6)} | ${String(r.turn).padStart(5)} ${r.raw.padStart(6)} | ${r.fwd.toFixed(0).padStart(6)} ${r.back.toFixed(0).padStart(5)} ${r.up.toFixed(0).padStart(4)} ${r.down.toFixed(0).padStart(4)} | ${r.ag.toFixed(2).padStart(6)} ${r.backAg.toFixed(2).padStart(5)} ${r.sideAg.toFixed(2).padStart(5)}`);
