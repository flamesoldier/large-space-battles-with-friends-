// The game pauses by itself the moment it's won, once (owner, 2 Jan 2027; Game.pauseWon).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Game } from '../server/game.mjs';
import { createWorld } from '../src/world/world.js';
import { HOUR_MS } from '../src/world/rules.js';
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks++; };
const dirs = [], fresh = (speed, owner) => {
  const dir = mkdtempSync(join(tmpdir(), 'lsb-win-')); dirs.push(dir);
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 21 }); for (const p of w.planets) { p.owner = owner(p.id); p.garrison = []; }
  Game.create(dir, w); return { dir, g: new Game({ dir, speed, log: () => {}, aheadWorkers: 0 }) };
};
const saved = (dir) => JSON.parse(readFileSync(join(dir, 'game.json'), 'utf8'));
const fly = (g, id, h) => g.world.fleets.push({ id, owner: 0, ships: { [Object.keys(g.world.designs)[0]]: 2 }, from: 0, to: 1, depart: g.world.clock, arrive: g.world.clock + h * HOUR_MS, next: g.world.clock + h * HOUR_MS, leg: 0, legs: [{ from: 0, to: 1, depart: g.world.clock, arrive: g.world.clock + h * HOUR_MS }] });

{ // won by something that happens: time stops there, what comes later waits
  const { dir, g } = fresh(1, (id) => id % 2); ok(g.speed === 1 && !g.world.winner, 'two enemies hold the galaxy: running');
  const t0 = g.world.clock; fly(g, 900, 2); fly(g, 901, 5); for (const p of g.world.planets) p.owner = 0;
  await g.jump(10 * HOUR_MS);
  ok(g.world.winner?.length === 1, 'A has won'); ok(g.speed === 0, 'and the game is paused');
  const at = g.world.clock - t0; ok(at > 0 && at <= 2 * HOUR_MS + 1, `at the moment of the win (${at / HOUR_MS} h), not when the jump ended`); ok(g.world.fleets.some((f) => f.id === 901), 'the later fleet is still flying');
  const c = g.gameNow(); await new Promise((r) => setTimeout(r, 30)); await g.catchUp(); ok(g.gameNow() === c && g.world.clock === c, 'time stands still');
  ok(g.snapshot(0, -1).speed === 0, 'the players are told'); ok(saved(dir).speed === 0 && saved(dir).wonPaused, 'and it is saved');
  const g2 = new Game({ dir, speed: 1, log: () => {}, aheadWorkers: 0 }); ok(g2.speed === 0 && g2.gameNow() === c, 'still paused after a restart');
  g2.setSpeed(1); await new Promise((r) => setTimeout(r, 30)); await g2.catchUp(); ok(g2.speed === 1 && g2.gameNow() > c, 'the admin can play on: it is not paused again');
  ok(new Game({ dir, speed: 1, log: () => {}, aheadWorkers: 0 }).speed === 1, 'nor after another restart');
}
{ // won by an order: the last two enemies ally
  const { dir, g } = fresh(1, (id) => id % 2); const a = await g.act(0, { type: 'propose', player: 1, level: 'ally' }); let b = await g.act(1, { type: 'accept', player: 0 });
  if (!g.world.winner) b = await g.act(1, { type: 'propose', player: 0, level: 'ally' });
  ok(g.world.winner?.length === 2, `the alliance wins (${a.error || b.error || 'ok'})`); ok(g.speed === 0 && saved(dir).speed === 0, 'an order that wins pauses it too');
}
{ // a game already won when this update loads
  const { dir, g } = fresh(1, () => 0); ok(g.world.winner && g.speed === 0 && saved(dir).wonPaused, 'already won: paused on load');
}
for (const d of dirs) rmSync(d, { recursive: true, force: true });
console.log(`test-win: ${checks} checks passed`);
