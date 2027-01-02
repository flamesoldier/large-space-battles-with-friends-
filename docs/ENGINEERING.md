# Engineering rules learned the hard way

Moved out of CLAUDE.md on 2 Jan 2027 (word for word). Read this before changing the battle engines, the viewer, the designer, the
server or the save. New rules go here; only a rule every change needs goes in CLAUDE.md.

- **Shipyards are stacks** (25 Dec, `src/world/yards.js`): one record a design with a count `n`; never count records, use `countYards` / `yardN`.
- A hull's blocks only ever go through `damageCell` or `makeChunk` (27 Dec): `resolveDamage` looks only at the blocks lost (`this.deaths`), so anything else that kills or removes a block must list it too.
- A ship's `hp` / `types` are its design's, shared, until `ownHull` (27 Dec): call it before writing either, and never keep `e.hp` / `e.types` in a variable across a `damageCell`. Guns' `cells` and `blk` are shared too (`_recipe`): never write to them in place.
- Memory is counted by grid squares (`server/game.mjs` `battleBytes`), and a replay stops at `REPLAY_MAX` (`cutReplay`; the battle goes on unrecorded). Check a giant battle's memory on a small copy (`next-battles.mjs --every 20`).
- Speed changes may alter a battle where a player can't see it (27 Dec, his: checking less often is fine; never firing backwards, blocks dying inside hulls, guns falling silent). Not as straightforward as it seems: five such changes made a tick a fifth cheaper and battles longer (fleets cleared their horrors more slowly), and were taken out (HISTORY.md; `next-battles.mjs --seed k`, `--side 1 --horrors 700` show it). Fighters with nothing to dogfight steer every 3rd tick (`FIGHTER_STEER`; `LSB_FIGHTER_STEER=1` = the old way, same mark as before); horrors every tick.
- Declare every entity field in `makeEntity()`; the entity literal is at **127 properties**: 128+ gives every ship its
  own V8 hidden class (bench compute doubled). Put new per-ship data in an existing typed array (`mv`, `ang`) instead.
- **A new block or weapon needs its own picture in the designer too** (15 Dec, his: no plain squares): a unit a line in `UNIT_ART`, a single
  block a branch in `glyph()` (`src/designer/app.js`), matching its battle look. `test-designer` fails without; look at a screenshot as well.
- Viewer: a ship's blocks are its design's, shared (26 Dec, `e.tpl`): never write to a ship's `lx/ly/type/unit/gun/nb/thr*`; only `death` becomes its own (first lost block). Anything kept per ship that grows with its blocks goes on the template while `e.death === e.tpl.death`.
- Saved designs (26 Dec): on the server per player (`server/library.mjs`, `data/designs/`, never in the world; a new game clears them) with a copy in the browser's IndexedDB (`src/shared/designLibrary.js`); Save hands it to the server at once and **says where it went** (his: a browser that can't store it must still save on the server and tell the player); a browser drops a design only when the server says it was deleted. Nothing that grows with design size goes in localStorage (~5 MB for everything). Check with `tools/library-sync.mjs`, `tools/library-fill.mjs`.
- The viewer is stateless: everything drawn is a pure function of replay time (scrubbing must work). Old replays must
  still open.
- Never spread a big list into a call (`push(...b)`, `Math.max(...b)`): stack overflow past ~100k items.
- Replay block indexes are 32-bit (giant ships); event positions use a per-battle scale (`evQ`).
- A shot's flight time is written when it ends; `toReplay()` finishes shots still flying.
- Every server action takes the player from the session, never from the request.
- Only what changed is sent to players (egress is billed): keep big per-world data at the top level of the world
  (e.g. `world.layouts`, `world.citizens`), not on planets.
- The server's own thread answers the players: nothing heavy on it (battles, the look-ahead and replay compression run
  in workers; `catchUp` breathes). Faster than 1× the clock waits for the world (`HOLD_MS`); at 1× it never does.
- Compare battle compute side by side (old and new at the same time): one run after another varies ±5% here.
- Slow battles: measure the owner's real ones (26 Dec, `tools/next-battles.mjs` on his balance download; the bench's fleets hid a 5× cost). A speed-only change must print the same "mark" as the old code (`--every 12` = a small copy in a minute; `LSB_NO_TRACK=1` turns off the one exception, big damaged hulls' tracked mass sums, 27 Dec; `LSB_REFIT_CHECK=1` checks every quick refit).
- Battles depend only on their scenario (`battleKey`): that's what lets battles be fought ahead in parallel and orders
  go through during a battle. Don't add hidden state (e.g. ids from `world.nextId`) to a battle's seed.
