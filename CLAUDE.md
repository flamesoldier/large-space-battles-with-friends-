# Large Space Battles with Friends: project context

**Version 4 is being made (since 2 Jan 2027); version 3 is finished** (its galaxy was won on 2 Jan 2027). `main`, and so the live site, still runs version 3
with the finished game paused on it: his friends may be looking at its results and replays.

This file holds the rules and the decisions that still stand. **Keep it under ~15 KB**: it is re-read on every request. Rules and decisions only, one line
each; measurements, quotes and code details go to `docs/HISTORY.md`. Read the others only when needed:
- `docs/HISTORY.md` (700 KB: **grep it, never read it whole**): every decision with his words, what changed, what was measured. Version 3's rules in full are
  under "The rules as version 3 ended": grep there before changing a rule below.
- `docs/ENGINEERING.md`: read before changing the battle engines, viewer, designer, server or save. `docs/ARCHITECTURE.md`: the battle engine. `docs/SERVER.md`: the online game and Railway.
- `docs/V3-BALANCE.md`: what the finished game's data says (how fast strategies paid off, what broke): read before any balance or economy work.
- `docs/TOOLS.md`: the measuring tools in `tools/`.

## The owner and how to work with him

- flamesoldier, in Australia (Sydney time). **Not a programmer, doesn't use a command line**: click-by-click steps (Railway dashboard, `/admin`, the game), never
  terminal commands. When something breaks, ask for the Railway logs (service → Deployments → newest → View logs).
- **Ask before changing anything listed below as his decision**; offer options with measurements. Pick sensible defaults otherwise and say which.
- After any change to how battles look or play, **send a replay page** (before and after if it helps; pictures if it is too big to open):
  `npm run build:viewer && node tools/replay-page.mjs …`. No spaces in file names.
- **Record each change** at the top of Version 4.0 in `docs/HISTORY.md` (his words, what changed, where, measured, live or not); a standing rule also gets one line here.
- Keep token use down: only the tests and checks the change needs.

## Branches and going live

- Work on **`v4-dev`** (start from `origin/v4-dev`). **Never change `v1.0-stable` (65fcad7), `v2.0-stable` (7ddd91c) or `v3.0-stable` (d789f20)**; leave `v3-dev` alone.
- `main` is what Railway runs (Pro: 24 vCPU / 24 GB; redeploys ~2–3 min after a push, ~1 min down). **Push to `main` only when he says "make it live"**: fast-forward `v4-dev` onto it.
- **Before version 4 first goes live, tell him what happens to the finished version 3 game.** Starting a new game on `/admin` deletes its replays, chat, passwords and saved designs
  (`makeNewGame`, `replaceGame`); the balance file stays on the server. Never wipe them without asking him.
- Before pushing: `npm run build` (`dist/` is committed), `npm test` (a few minutes; "its replay is listed" can fail on timing), `npm run bench -- 1000` after sim changes.
- **Patch notes** (`src/shared/patchNotes.js`): while version 4 is being made, one "Version 4.0" entry collects everything players can notice. Once friends play it, a dated entry a change.
- Once a version 4 game is being played: **never break the live save** (`game.json`); world-format changes need defaults in `upgradeWorld()` (`src/world/world.js`).

## The game and the code

Persistent online space strategy for a small group of friends (up to 18 players, 15 worlds each): build shipyards, design ships, admirals fight for you; the server resolves huge 2D
battles and saves replays. Plain JS ES modules, Node server, no dependencies but esbuild, WebGL2 viewer.

- `src/shared/blocks.js`: **every block and weapon number**. `economy.js`: money numbers. `src/world/rules.js`: map, travel, battle length, admiral planning.
- `src/sim/`: `battle.js` (block by block), `fleet.js` (huge battles), `wings.js`, `fight.js` (picks). `src/shared/replayFormat.js`, `src/viewer/`, `src/designer/`, `src/shared/shipStats.js`.
- `src/world/`: pure functions on one JSON world and a game clock. `src/galaxy/`: the page (`dist/play.html` online, `dist/galaxy.html` offline testing). `server/`: game.mjs, server.mjs, worldSync.mjs.

## Decisions that stand (his; ask before changing)

**Priorities**: battles that look cool, chaotic, huge, lots of destruction first; killing efficiently second. A time-poor player (logs in once a day) must not be at a disadvantage.

Battles and weapons
- Every weapon does the same damage to every block type (immunity allowed: a shield up = immune to flak). Each weapon has a role and a counter in its tooltip (`BLOCK_HINT`; table: HISTORY, 13 Dec 2026).
  Lasers: one big slow shot, range 340. Horror pods: good when outvalued; count as weapons. Support units: weak alone, strong with a fleet. Rift: strong, not cost effective, hurts its own side.
- Friendly fire off, except plasma, cook-offs, rift blasts and horror bursts. Firing arcs = line of fire through the ship's own grid. Giant ships wanted ("even ridiculous").
- Ships fight until destroyed (`FIGHT_ON`), gunless ones too; a beaten side runs; unarmed merchants run. Debris stays solid, hittable and visible; wrecks split.
- Past `BATTLE_LOAD_MAX` (20M) `fleet.js` fights the battle whole; past 150,000 ships (`WING_FROM`) small ships fight as wings. Every ship is really there. A new weapon or battle rule needs doing in both engines.
  In big battles every kind of fighter and horror gets a share of the drawing places, and the replay shows the real number of horrors and the number drawn.
- Battle end: rout by value (under 20% left and outgunned 2:1), stalled 60 s, 15-minute limit. No "mutual exhaustion" rule.
- Block health ×3, battle speed ×1.5; galaxy map speed = battle speed; missiles about twice the fastest ship. The "dance" movement stays off.
- Fleets fight on the move (`MELEE`): Front line and close Artillery pass right through the enemy, Flankers sweep, Raiders run through and back, Charge dogfights; measure at real size.
- Thrusters push only from the outside through empty space; placement decides movement; each size up = 10× thrust, price and weight; every thruster block has a gun block's health. Frame and armour weigh 4/9 per credit: change a price, change its weight. Turn rate has a soft cap; hulls swing up to it; shot-up ships turning faster stays.
- Stances: Front line, Artillery, Skirmisher, Charge, Flanker, Raider, and Start positions, changeable in play. Escort / Brawler / Interceptor are gone.
- Horrors on screen: **Dimension Aurora / Inferno / Umbra Horror, never angel / dragon / witch**. Killing the unit tears the creature back; no strike reaches past an intact block; looks are settled (witch: no hat, no back legs, no violet glow, two bony appendages; Inferno: no legs, faces its mark; Aurora: hangs in the air, combos of three). Pod horrors: green, three mouths, hostile to all, immune to interdimensional damage.
- Lasers and plasma stop at the first enemy horror. Ships with only pods wait for the main body. Aurora / Inferno / Umbra units count as weapons; with no other gun they hang back at 540. Only horrors left: ranged stances keep their distance (`HORROR_STAND`).
- Rift engines never open on a side that has run, nor once a battle is decided. Horrors must be killed to finish a battle, not to take the world; horrors holding a world keep it while any are left.
- Horror unit prices: Aurora 8,000, Inferno 11,500, Umbra 6,500. Support abilities every 30 s, reach 800, one gift a ship. Never regenerate the Aegis fortresses for price changes.
- A battle that crashes the server twice pauses the game just before it, and players are told why (`battleGuard.mjs`).

Galaxy
- Maps: homes on a ring in equal regions, a shared core, 6+ lanes apart, only the home owned. Every player has their own start spot. Nobody has a colour until they pick one.
- **Winning**: one alliance holds every world, militia's included; horror worlds don't count. The win pauses the game once (`pauseWon`); 1× on `/admin` plays on.
- Players don't command fleets: **admirals** do (one per shipyard world; orders Attack / Defend / Fight a player / Come home; none = "Independent command"). No gender in player text.
- **Secret, never in player text or patch notes**: the war council, that admirals seek even fights, the 12 h fair warning and when it is skipped, how an admiral's ship really escapes (players read: teleports out just before it would be destroyed).
- Admirals (each rule in full in HISTORY): default ships per level; Defend counts enemy fleets together and comes first; weak ones combine; once a siege starts nobody with an enemy there leaves; no turning straight back (`A.came`); nearest war first (8 h), own worlds from any distance; beaten fleets go home with a white flag. Every admiral shows a Status with why; "Not following orders for now" only for the admiral's own choice (`admiralReport` + `admiralStatus`).
- Turn-taking locks 12 h. A shared ally's world is neutral ground. Allies arriving together draw lots by what each brings. 3+ player battles line up head on.
- Diplomacy: Allied / Trading / Neutral / At war; only war fights; raising needs both, dropping is one-sided. Vassals: either side asks; the vassal can't end it, follows the lord's relations, its worlds are the lord's, shares the win.
- Governments are permanent: Commonwealth (+5% admiral damage, health, income per species; 10% flee a lost world), Purist (double royalties; purge declares war; send-away must be accepted), Liberation (births ×2; rising at most every 12 h a world). Each unlocks its unit.
- Research gates blocks, any item may be picked. Pirates: any design, on a player's side only, never the militia's; rest 2 h 50 min; anonymous until the final end screen.
- Economy: start 20,000 cr and 1,000 citizens; tax + royalties; domes and vats priced for 40 h; a free dome every 18 h; empty worlds stay empty; bounty 5–15% by worlds ratio (pirates, militia 15%); Warlords / Peaceful traits.
- Trade: a world makes one resource and wants three; no route length cap; tolls on top; merchant shipyards 1 ship / 90 min at 3× price, greyed out without a route; an armed merchant still fighting saves the cargo; pirates go for armed ones first.
- Auto build: off until set; domes first, the rest take turns; a keep-back amount; pirate fleets can be replenished.
- **As few limits as possible**: up to 1,000,000 of a thing an order; credits are the limit. (Version 3's economy broke on this: see V3-BALANCE.md; what to do is his choice.)
- Shipyards build 3 ships every 90 min. Defences: no thrusters, 1/5 price, built at once, front faces the enemy, blueprints.
- Bots earn double. Basic tutorial on first login, on its own starter design; the **Advanced tutorial is his to build**; an immigration system comes later.
- Chat is never in the world. World panel: shipyards first, sections fold and start closed, same-design shipyards share a box. Phone changes stay inside the phone media queries; computers unchanged.
- Designs are saved on the server and in the browser, and Save says where it went. A new block needs its own picture in the designer.

## Engineering rules for every change (the rest: `docs/ENGINEERING.md`)

- Battles depend only on their scenario (`battleKey`): no hidden state in a seed. Old replays must still open; the viewer is a pure function of replay time.
- Never spread a big list into a call. Shipyards are stacks: use `countYards` / `yardN`. Every server action takes the player from the session.
- Nothing heavy on the server's own thread. Only what changed is sent to players: big per-world data goes at the top level of the world.

## Known loose ends

- **Recording to add before the next real game**: each purchase with its time; trade, merchant shipyards, citizens, domes and vats in the hourly snapshots (V3-BALANCE.md).
- Open seats nobody takes have undefended home worlds. No fog of war. The hot-seat page's replay store is heavy with giant replays. About 1 ship in 60 can wedge on its own defences.
