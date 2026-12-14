// Looking ahead for the battles due next (see "Battles fought ahead" in game.mjs), and what both sides of it share.
// The search itself runs in its own thread (aheadWorker.mjs; owner, 14 Dec 2026: "the galaxy freezes up" while late
// battles are worked out): it plays a copy of the whole world forward, admirals and all, which by day 5 of an 8-bot
// game took 1.3–2 s at a time on the thread that answers the players, at the start of every battle and every 15 s
// of one.
import { createHash } from 'node:crypto';
import { advanceTo, dueEvent, planEvent, applyEvent, worthOf } from '../src/world/world.js';

/** What a battle is, as one short key: the same scenario always gives the same result and replay. */
export function battleKey(B) {
  // Designs' blocks are hashed as bytes: as JSON a giant ship's grid is megabytes of text for every key (13 Dec 2026).
  const h = createHash('sha1').update(JSON.stringify({ ...B, designs: null }));
  for (const d of B.designs || []) {
    const { cells, ...rest } = d || {};
    h.update(JSON.stringify(rest));
    if (ArrayBuffer.isView(cells)) h.update(Buffer.from(cells.buffer, cells.byteOffset, cells.byteLength)); else h.update(JSON.stringify(cells ?? null));
  }
  return h.digest('hex');
}

/** A quick stand-in result for a battle still being fought (only for looking ahead): the side worth most wins. */
export function guessBattle(world, B) {
  const val = {};
  for (const g of B.groups) { const t = g.team ?? g.side; val[t] = (val[t] || 0) + g.n * (world.designs[g.design] ? worthOf(world, g.design) : 0); }
  const teams = Object.keys(val).map(Number).sort((a, b) => val[b] - val[a] || a - b);
  const top = teams[0], rest = teams.slice(1).reduce((x, t) => x + val[t], 0), keep = val[top] > 0 ? Math.max(0, 1 - rest / val[top]) : 0;
  return { attackerWon: false, routed: [], seconds: 60,
    groups: B.groups.map((g) => ({ ...g, survived: (g.team ?? g.side) === top ? Math.floor(g.n * keep) : 0 })) };
}

/**
 * Run W on from the battle it waits for (ev, plan: both pointing into W), that battle given a guessed result, up
 * to `horizon` game time and `maxEvents` events. CHANGES W: hand it a copy. Returns the battles it reaches, in
 * order: { found: [{ key, B }], want: [key] } (want: every battle still worth keeping a worker on).
 */
export function scanAhead(W, ev, plan, { keep, horizon, maxEvents, maxFound }) {
  const want = [keep], seen = new Set(want), found = [];
  let cev = ev, cplan = plan, error = null;
  try {
    for (let n = 0; n < maxEvents; n++) {
      if (n) {
        cev = dueEvent(W, horizon);
        if (!cev) break;
        advanceTo(W, cev.at);
        cplan = planEvent(W, cev);
      }
      let res = null;
      if (cplan.kind === 'battle') {
        res = guessBattle(W, cplan.battle);
        if (n) {
          const key = battleKey(cplan.battle);
          if (!seen.has(key)) { seen.add(key); want.push(key); found.push({ key, B: cplan.battle }); }
          if (found.length >= maxFound) break;
        }
      }
      applyEvent(W, cev, cplan, res);
    }
  } catch (e) { error = String(e?.stack || e); } // what was found before it failed still counts
  return { found, want, error };
}
