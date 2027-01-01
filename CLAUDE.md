# Large Space Battles with Friends: project context

**Version 3 is LIVE (owner, 15 Dec 2026): his friends are playing a real game on it; he is no longer testing.** Treat every push to
`main` as a change to their game: say what it does to the game in progress.

This file holds the rules and the decisions that still stand. **The full history** (every decision with the owner's
words, what changed, measurements, replays sent) is in **`docs/HISTORY.md`**: grep it when you need the why or an old number.

**Keep this file small (owner, 13 Dec 2026).** It is re-read on every request, so every line costs tokens all session.
Stay under ~15 KB: only rules, standing decisions (one line each) and where things are. Measurements, quotes, code
details of a change and anything superseded go to `docs/HISTORY.md`, never here. When this file grows, move the
oldest detail into HISTORY.md. Don't read HISTORY.md whole (600+ KB): grep it for what you need.
How the battle engine works: `docs/ARCHITECTURE.md`. The online game and Railway: `docs/SERVER.md`.

## The owner and how to work with him

- flamesoldier, in Australia (Sydney time). **Not a programmer, doesn't use a command line**: give click-by-click
  steps (Railway dashboard, the `/admin` page, the game), never terminal commands. When something breaks, ask for
  the Railway logs (service → Deployments → newest → View logs).
- **Ask before changing anything listed below as his decision.** Offer options with measurements (AskUserQuestion)
  when a rule is his to set; pick sensible defaults otherwise and tell him which.
- After any change to how battles look or play, **send a replay page** (before and after if it helps):
  `npm run build:viewer && node tools/replay-page.mjs …` (see `tools/`). No spaces in file names (his phone saved
  pages as .txt). When he asks to keep testing light, run `npm test` only.
- **Record each change** in `docs/HISTORY.md` (top of Version 3.0, newest first: his words, what changed, where in
  the code, what was measured, live or not) and, if it sets or changes a standing rule, a short line in the
  Decisions below. Keep this file short: no measurements or history here.

## Branches and going live

- Work on **`v3-dev`** (start from `origin/v3-dev`). **Never change `v1.0-stable` (65fcad7) or `v2.0-stable`
  (7ddd91c)**: finished versions, frozen forever.
- `main` is what Railway runs (Railway **Pro**: 24 vCPU / 24 GB a replica; redeploys ~2–3 min after a push, ~1 min
  down). **Push to `main` only when he says "make it live"**: fast-forward `v3-dev` onto `main`, keep both in step.
- Before pushing: `npm run build` (keep `dist/` committed), `npm test` (~a few minutes; the server test's "its
  replay is listed" sometimes fails on timing and passes on rerun), and `npm run bench -- 1000` after sim changes
  (compare survivors / block deaths / MB to see whether battles changed shot for shot).
- **Patch notes** (15 Dec, now 3 is live): every change players can notice gets a note in `src/shared/patchNotes.js`, in a new dated entry
  at the top with its own id (or a line in that day's entry), so the "new" badge shows. The **Version 3.0** entry is finished: leave it.
- **Never break the live save** (`game.json` = `{ world, anchor, speed }`): world-format changes need defaults in
  `upgradeWorld()` (`src/world/world.js`). Rule numbers apply to the running game at once; map generation only to
  new games. He replaces the game from `/admin` when he wants a fresh one.

## The game and the code

Persistent online space strategy for a small group of friends (up to 18 players, 15 worlds each by default):
build shipyards, design ships, admirals fight for you; the server resolves huge 2D battles headlessly and saves
replays everyone can watch. Players can log in once a day and still do well. Plain JS ES modules, Node server, no
dependencies but esbuild, WebGL2 viewer.

- `src/shared/blocks.js`: **every block and weapon number** (single source of truth; tooltips read from it).
  `economy.js`: money numbers. `src/world/rules.js`: map, travel, battle length, admiral planning numbers.
- `src/sim/battle.js` (battle resolver), `spatial.js`; `src/shared/replayFormat.js`; `src/viewer/` (model.js,
  renderer.js); `src/designer/` (editor, app); `src/shared/shipStats.js` (designer analysis, must match
  `Battle.refit()`: `tools/test-designer.mjs` checks).
- `src/world/`: pure functions on one JSON world + a game clock (world.js, research.js, citizens.js, trade.js,
  pirates.js, government.js, power.js, traits.js, admiralBonus.js, stats.js, battleSetup.js, galaxyGen.js…).
- `src/galaxy/`: the page (`dist/play.html` online, `dist/galaxy.html` offline hot-seat for testing). `server/`:
  game.mjs (clock, lock, battle workers, battles fought ahead in parallel), server.mjs, worldSync.mjs (deltas).
- Tools kept in the repo (use and extend them; `/tmp` scripts are lost between sessions): `tools/weapon-roles.mjs`
  (weapon roles), `tools/sim-war.mjs` (whole galaxies of admirals), `tools/horror-battle.mjs`, `tools/horror-value.mjs` (a horror unit's true credit value),
  `tools/replay-shots.mjs` (headless Chrome screenshots: `/usr/bin/google-chrome`, Playwright in
  `/opt/npm-tools/node_modules`), `tools/sim-galaxy.mjs`, `tools/replay-page.mjs`, `tools/fortress-gen/`, `tools/melee.mjs` (how far the sides get in among each other),
  `tools/bot-game.mjs` (a bot game on the real server code: time per game day, the server thread's longest stall), `tools/map-fairness.mjs` (how even new maps are),
  `tools/admiral-audit.mjs` (admirals flying back and forth, waiting, passing their own besieged worlds), `tools/defence-sight.mjs` (guns vs enemies inside a fort), `tools/horror-share.mjs` (what horrors destroyed in a replay page, at other burst counts), `tools/horror-aegis.mjs` (horrors stuck at an Aegis), `tools/aim-audit.mjs` (where cannon shells and flak bursts land, from a replay page), `tools/wall-audit.mjs` (ships in a big hull's walls, fighters at their own fortress's corners, from a replay page). `tools/next-battles.mjs <balance download>` fights the battles a saved game is about to fight and times them (`--list` first), `tools/prof-top.mjs` reads a `node --cpu-prof` profile. `tools/replay-load.mjs <page> <prefix>` opens a replay page in headless Chrome (time, memory, crash, two pictures). `tools/refight.mjs --merchants <side>` re-fights a pirate attack. `tools/flak-fighters.mjs` times flak and fighters round giants and counts fighters on top of each other. `tools/refight-from.mjs` fights a replay on from part way through (huge battles). The balance download has every admiral move (`kind: 'admiral'`) and the saved `world`.

## Decisions that stand (his; ask before changing)

**Priorities**: battles that look cool, chaotic, huge, lots of destruction first; ships killing efficiently second.
A time-poor player (logs in once a day to build shipyards) must not be at a disadvantage.

Battles and weapons
- **Every weapon does the same damage to every block type**: no per-block damage modifiers (flak's `vs` stays all 1s).
  Immunity is allowed (shielded ships are immune to flak while the shield is up).
- Each weapon has a **role and a counter**, shown in its tooltip as "Best against: … Beaten by: …" (designer
  `BLOCK_HINT`). Keep the roles when balancing; the agreed table is in HISTORY.md (13 Dec 2026, weapon roles).
  Lasers: one big slow shot, poor damage over time, range 340 (cannons must get shots off). Horror pods: good when
  outvalued, bad when you outvalue; **a pod counts as a weapon**. Support units (angel, dragon, witch): weak alone,
  strong with a fleet. Rift: strong vs everything, not cost effective, hurts its own side.
- Friendly fire off (allied hulls block shots), except plasma (carves allies), cook-offs, rift blasts and horror pod /
  horror death bursts (hurt everyone).
- Firing arcs = line of fire through the ship's own grid, never a fixed cone. Giant ships wanted ("even ridiculous").
- **Ships fight until destroyed** (26 Dec, `FIGHT_ON`): no guns left = still in the fight (goes in close, holds the field, kept afterwards); a beaten side still runs (his choice, next line); unarmed merchants still run. `canShoot` = has a gun, `armedShip` = still in the fight. Check with `tools/fight-on.mjs`.
- **A battle past `BATTLE_LOAD_MAX` (20M: blocks + 900 a ship) is fought whole by a second resolver** (28 Dec, his: "by any means necessary", its look and results may differ from battle.js): `src/sim/fleet.js`, damage by hull sections, every real ship there; `battleFor` (`src/sim/fight.js`) picks; its scenario has `whole` and no `ships` (use `shipsIn`). Viewer: `wholeHulls.js`. A new weapon or battle rule needs doing in both. Check with `tools/whole-check.mjs`, `tools/whole-worker.mjs`.
- **Past 150,000 ships (`WING_FROM`) small ships fight as wings** (30 Dec, his: "another engine for really really big battles"): still `fleet.js`, but a unit is a wing of `num[i]` ships (`src/sim/wings.js`, `src/shared/wings.js`); every ship still there and dying on its own. Check with `whole-check.mjs --wings n`, `tools/wing-shots.mjs`.
- Battle end: rout by **value** (under 20% left, ships without guns included, and outgunned 2:1 counting allies), stalled 60 s with nobody
  closing (18 Dec; was 20 s), 15-minute limit. **No "mutual exhaustion" rule.**
- Block health ×3 and battle speed ×1.5 (`BLOCK_HP_MULT`, `BATTLE_SPEED_MULT`); **galaxy map speed = battle speed**.
  Missiles about twice the fastest ship. The "dance" movement exists but is **off** (he didn't like it).
- **Fleets fight on the move** (14 Dec, `MELEE` in battle.js; his: "whatever it takes to get it looking cool it was the number 1 complaint of
  my players"): Front line, and Artillery with a stance distance under 250, make long passes right through the enemy (defences and giant hulls
  they still fight holding); long-ranged Artillery and Skirmisher as before. Flankers on the ends sweep round the wing, Raiders run right through
  and back, Charge dogfights enemy close-in ships first; close-in ships fly wide arcs, form columns and go in with the main body. Measure
  movement with `tools/melee.mjs` **and at real size** (`tools/refight.mjs` re-fights a replay page he uploads; small battles hide crowding).
- Thrusters push only from the outside of the hull, through empty space only (15 Dec: other thrusters block them; a mega / giga / tera
  unit sees out through its own blocks); placement decides movement (forward/back/sideways/turn). Thruster 20 thrust / 40 cr; each size up
  (mega 2×2, giga 3×3, tera 4×4) is 10× the thrust, price and weight of the one below. Health (21 Dec): every thruster block = a gun block's 300, all sizes. Huge ships may still struggle for speed (his: "that's ok").
- Frame, armour and heavy armour weigh 4/9 per credit of price (17 Dec), so thrusters never change which gives more health per credit: change a price, change its weight.
- Turn rate has a soft cap (15 Dec, `MOVE.turnCap` 3.5 = 301°/s): each turning thruster helps less near the top.
- Hulls swing (17 Dec, `MOVE.swing`): a ship builds up to its turn rate, the slower it turns the longer (a 300°/s ship must clearly out-turn a 39°/s one); ships turning faster as they're shot up stays (his: "that's cool").
- Debris stays solid, hittable and clearly visible all battle; wrecks split when shot through.
- Stances (Front line, Artillery, Skirmisher, Charge, Flanker, Raider) and Start positions, changeable for ships in
  play from Fleet and admirals (18 Dec: also lists every admiral with their orders, changeable there); each admiral's ship has its own. Escort/Brawler/Interceptor removed.
- Horrors: angel/dragon/witch are horrors from another dimension, **named on screen Dimension Aurora / Inferno / Umbra Horror**
  (never angel/dragon/witch in player text); their units are fragile (killing the unit tears the
  creature back); **no strike reaches past an intact block**; the witch has no hat, no back legs, no violet glow when
  attacking, holds onto hulls with two bony appendages; the Inferno horror has no legs and faces its mark before it breathes
  (its neck never bends far). The Aurora horror hangs in the air facing her mark and strikes in combos of three (cut, backhand,
  thrust; 14 Dec), kept as strong in a battle as before. Pod horrors: green, three mouths each firing over its third,
  hostile to everyone, immune to interdimensional damage; horror worlds sit like militia.
- Laser beams and plasma bolts **stop at the first enemy horror** (pod, Aurora, Inferno, Umbra) and do their full damage to it (14 Dec). Fighters only route round their own side's big hulls.
- Ships with only horror pods wait for the main body like every close-in ship (22 Dec: letting them charge straight in was built, measured and **declined**: pods are strong enough; HISTORY.md).
- Aurora / Inferno / Umbra units **count as weapons** (26 Dec) while whole; a ship with no other gun (point defence aside) hangs back at 540 (as a 900 range) on Front line, Artillery, Skirmisher; close-in stances still go in. Check with `tools/horror-only.mjs`.
- Only horrors left to fight (22 Dec, `HORROR_STAND`): Artillery, Skirmisher and Front line keep their stance's distance from the nearest horror; Charge, Flanker and Raider make passes through the horrors' middle as before (measured: better for them).
- Rift engines never open on a side that has broken and run (26 Dec: one fleeing ship drew 6,000 more horrors a minute); no horror comes through once a battle is decided (28 Dec).
- **Horrors must be killed to finish a battle, not to take the world** (28 Dec): ones left at the time limit fade back and whoever holds the field takes it; horrors already holding a world keep it while any are left; no fleet left = they take it.
- Horror unit prices (14 Dec, from measured value): Aurora circle 8,000, Inferno gate 11,500, Umbra mirror 6,500.
- Support abilities every 30 s, reach 800, one creature gift per ship, the angel never tops a shield up.
- **Never regenerate the Aegis fortresses for price changes** (their prices just follow).

Galaxy
- New maps (15 Dec): home worlds on a ring, each in an equal region (same worlds, lanes, income; one outer and one inner lane to each neighbour, two into the core), a shared core in the middle; only the home is owned, the rest militia; homes 6+ lanes apart (his: at least 5), nobody surrounded.
- Admirals have no gender in player text ("the admiral"/"they"); the no-orders order is "Independent command".
- Player text says an admiral's ship teleports out **just before** it would be destroyed (15 Dec; how it really works stays secret).
- Players don't command fleets: **admirals** (one per shipyard world) fight for them; orders Attack / Defend / Fight a
  player / Come home still think. **The war council is secret**: admirals of every player arrange even battles by
  learned strength per design, protect shipyard worlds, give fair warning (12 h) before attacking core worlds, the
  defender has the edge, but worlds can still be taken. **Nothing players see may say admirals seek even fights.**
- Admiral designs (25 Dec): a player's default admiral's ship per level, level 1 to 2 past their best admiral; reaching a level with one replaces any ship, setting one leaves hand-made ships of that level alone; other players don't see it until flown.
- A Defend order (21 Dec): enemy fleets count **together** for how close the admiral must stay, a siege at that world counts, and the admiral's own Defend order comes before Attack orders given to other admirals; with no enemy near it still fights and captures close by.
- Combining (21 Dec): an admiral too weak alone joins his player's other admirals with the same purpose (same Attack / Fight a player order, or no order) when they could be there sooner than home-and-back for ships: up to the last friendly world, waits (`rally`), they attack together; never under Defend.
- Fair warning (21 Dec; **the rule is secret: never in patch notes**): not waited out when most of the defender's fleets (1/1.5 by strength of those the 12 h would bring) can be there for the battle anyway; fleets away: the full warning. Under one Attack order every admiral comes, those flying home too.
- **Once a siege starts, nobody with an enemy at that world leaves** (18 Dec): admirals (a Come home waits for the battle), garrisons, hand-sent fleets; no enemy there: free to go. A fleet flying home through its own world under siege lands and fights, then goes on home.
- Won, but another attacker (not an ally, not at war) got the world (23 Dec): not beaten; the fleet flies to the nearest friendly world and decides afresh. A beaten fleet that wins a battle on its way home still goes on home (his: as intended).
- Admirals don't turn straight back to the world they just came from (18 Dec, `A.came`): only for shipyard defence, a battle already certain there, or nothing else to do (his: a little back and forth with good reason is fine, three in a row is waste; waiting for reinforcements is fine). Check admiral changes with `tools/admiral-audit.mjs`.
- Nearest war first (28 Dec): admirals leave attacks and allies' worlds over 8 h away alone (further only when every enemy is far), and don't drop an Attack order for an ally's world further off than it; a player's own worlds are defended from any distance. Check with `tools/admiral-trips.mjs`.
- A retreating (or called-home) fleet flies a small white flag on the galaxy map (18 Dec).
- Every admiral shows a Status with why (19 Dec): Following orders / getting ready / what holds it when it has no choice (In a siege, Already in flight, Falling back…) / **Not following orders for now: only ever the admiral's own choice** / Deciding for itself (no order). `admiralReport` in world.js gives the reason, `admiralStatus` in galaxy/app.js the sentence: a new reason needs both.
- Turn-taking locks last 12 h. A shared ally's world is neutral ground; an owner's ally only holds a world against its
  own enemies. Allies arriving together draw lots weighted by everything each brings. Every player has their own start
  spot; 3+ player battles line up head on with the biggest attacker facing the holder.
- Diplomacy: Allied / Trading / Neutral / At war; **only war fights**; raising needs both, dropping is one-sided.
- Vassals (25 Dec, `src/world/vassals.js`): either side asks, the other accepts; whoever becomes the vassal reads one warning and types "understood" (none for the lord); the vassal can't end it: free only if the lord is knocked out or declares war on them; relations always the lord's; every world a vassal takes is the lord's (own old ones too); no pirates against the lord's side, no credits to the lord's enemies; vassals share the win; a lord who becomes a vassal brings theirs along.
- **Winning** (1 Jan 2027): one alliance holds every world, militia's included; worlds held by horrors don't count (`checkPlayers`). The win pauses the game once (2 Jan, `pauseWon` in game.mjs); 1× on `/admin` plays on.
- Governments are **permanent** (Commonwealth: admirals +5% damage, health and income per species at home, the first too (28 Dec: his players want the old one back for this version, after a morning of +60% income only), and when it loses a world 10% of every species there flees to its nearest world, past housing (16 Dec); Purist: double royalties, purge
  declares war; Liberation: births ×2, "take up arms" never declares war, and a rising against one world's owner at most once every 12 h a player and world (27 Dec, `REBEL_AGAIN_HOURS`, `inciteWait`; joining an own or allied garrison unlimited)). Each unlocks its unit.
- Purist send-away (22 Dec): the whole species on one world to another player's world (not at war, never militia or own worlds); they must accept (24 h, bots decline), arrive at once past housing; several offers at once, the first to accept gets them.
- Research tree gates blocks; players may pick any item (the way there is researched first). Militia and ready-made
  admiral ships are exempt; pirates can be hired from any design and join battles on a player's side only, never the militia's (20 Dec: tried and taken out); a pirate fleet rests 2 h 50 min after every battle it fights (20 Dec; just under two merchant intervals: every second departure of one route).
- Economy: start 20,000 cr and 1,000 home citizens = 2,000 cr/h (15 Dec, to curb income snowballing); citizens pay tax + royalties; biosphere domes, cloning vats (pay back in 40 h; a free dome every 18 h); empty worlds stay empty;
  dynamic bounty 5–15% (10% even; pirates and militia always 15%, 16 Dec) by worlds ratio, paid for what each player destroys; species traits (Warlords / Peaceful) chosen once.
- Trade: each world makes one resource and wants three (common/uncommon/rare); no route length cap; tolls are paid on top, never out of the trip's pay (17 Dec); merchant
  shipyards make 1 ship every 90 min at 3× its price; merchant ships need no cargo or vats (18 Dec: an armed empty fleet is a pirate trap); pirates holding the field win unless an armed merchant is still fighting: escaped or still-running unarmed ones don't save the cargo (18 Dec); pirates go for armed merchants first, unarmed ones only when close or once no armed one is left (24 Dec); Build merchant shipyard is greyed out until the world has a
  route (13 Dec). Piracy is anonymous on screen until the galaxy is won: **only the final
  end screen** names who hired the most (Pirate king, 15 Dec); destroying pirates may show anywhere.
- Auto build (22 Dec, `src/world/autoBuild.js`): off until a player sets it; domes first (keep N places empty, 0 = when full), the rest **takes turns** (one each, credits saved for whoever's turn it is); targets (blank = none); a design can be kept on all worlds held, later ones too (`planet: null`, 28 Dec); domes / vats set for all worlds with a per-world change; a keep-back amount; a pirate fleet can be kept at the ships it had (Auto replenish, never in the log); beaten by merchants it waits for orders, unless its player ticked "attack the same trade route again" (23 Dec, off by default).
- A battle that crashes the server twice (26 Dec, `server/battleGuard.mjs`) **pauses the game just before it**: never decided any other way; everyone is told it's paused, why, and that he's working on it; an update or `/admin` → Try the battle again gives it one more go.
- **As few limits as possible** (25 Dec): an order or one auto build check buys up to 1,000,000 of a thing; credits are the limit.
- Shipyards build 3 ships every 90 min (14 Dec; slows army growth, battles must stay fightable by ~day 20).
- Defences: no thrusters, 1/5 of block price, **built at once** (14 Dec), **front faces the enemy**, can be arranged and saved as blueprints.
- Tutorial tours open the designers on their own starter design, never the player's last one (14 Dec).
- Nobody has a colour until they pick one: joining shows all 18, taken ones with the player's name; bots give theirs up (15 Dec).
- Bots earn double income. Tutorial: Basic starts on first login; the **Advanced tutorial is his to build**; an
  immigration system comes later.
- Chat (17 Dec): group and private; messages live in `server/chat.mjs` / `data/chat.json`, **never in the world** (every browser gets all of it).
- World panel: shipyards first; every section folds and starts closed (open ones remembered per browser); shipyards of one design share a folding box with Edit all (14 Dec; merchant shipyards too, 20 Dec).
- Phones: every phone change sits inside the phone media queries (`PHONE` in `galaxy/app.js`); computers unchanged. Screens live behind the Menu button, the panel folds, tooltips show on a held finger (14 Dec); check with `tools/phone-audit.mjs`.

## Engineering rules learned the hard way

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

## Known loose ends

- Open seats nobody takes have undefended home worlds. No fog of war (every browser gets the whole world).
- The hot-seat page's replay store reads every stored replay to prune; heavy with giant replays.
- About 1 ship in 60 can wedge on the corner of its own side's defences and stay there (17 Dec, HISTORY.md).
