# Project history (archive)

Moved here from CLAUDE.md on 13 Dec 2026 so sessions don't load it every time. It holds every past
decision word for word: the owner's quotes, what changed, where in the code, what was measured. Look
things up here (grep for a name or date) when the short CLAUDE.md isn't enough. New entries go at the
top of the "Version 3.0" section, newest first, in the same style.


Read this first, then `docs/ARCHITECTURE.md` for how the battle engine works and
`docs/SERVER.md` for the online game. **Current phase: version 4.0 is being made (since 2 Jan 2027); version 3.0 is finished**: see "Version 4.0" just below. Version 2.0's rules (the section after it) are the starting point for 3.0;
where anything later in this file disagrees with "Version 3.0", 3.0 wins. "Working on the live game" at
the end still applies.

## Version 4.0 (started 2 Jan 2027)

**Setting up version 4 (owner, 2 Jan 2027: "We did it! The game is over and now we can work on version 4!", "you may aswell do the version 4 set up now")**.
`v3.0-stable` = d789f20, the finished version 3 (also what `main` still runs, with the won game paused on it); `v4-dev` made from the same commit. CLAUDE.md cut from 28 KB to
about half: its version 3 decisions are kept word for word at the end of the Version 3.0 section below ("The rules as version 3 ended"), engineering rules are in
`docs/ENGINEERING.md`, tools in `docs/TOOLS.md`. What the finished game's data says: `docs/V3-BALANCE.md` (`tools/payback.mjs`).

## Version 3.0 (5 Dec 2026 – 2 Jan 2027, finished; frozen on `v3.0-stable`)

**The game pauses when it's won (owner, 2 Jan 2027: "Can the game be automatically paused when someone wins?")**, **live 2 Jan 2027** (his: "Great work make it live"). Patch notes `2027-01-02-win-pause`.
`pauseWon` (server/game.mjs): the moment `world.winner` is set (an event, a battle, an order such as an alliance, or a game already won when the update loads) the
speed becomes 0 with the clock at the win; later events wait, battles fought ahead are dropped. Once a game (`wonPaused` in game.json): the admin can press 1× to play
on. Banner "... won the galaxy. The game is paused."; `/admin` says why next to Game speed. A new game starts at normal speed as before. `tools/test-win.mjs`.

**The horrors' number at the top of a replay (owner, 2 Jan 2027: "How come the battles don't show the true numbers of horrors in the numbers at the top?")**,
**live 2 Jan 2027** (his: "Nice, make it live"). Patch notes `2027-01-02-horror-count`. Then: "I want the number drawn and the actual number in the replay": "399,250 horrors, 2,400 drawn" (`horrorsDrawn`). The viewer counted the horrors drawn (`computeStrength`), and `fleet.js` draws a few thousand at most: his battle
b69437 (8,329,506 ships, 26,555,714 horrors) said about 4,500. Now `fleet.js` records the horrors alive each second (`hCount` -> `meta.horror.count`) and the viewer
shows that; big replays from before say "4,660 drawn, of 26,555,714 horrors" (only the total is known). battle.js draws every horror: unchanged. Battles are fought
exactly as before. Test in `test-wings.mjs`; looked at on computer and phone width. Not counted at the top, as always: Aurora, Inferno and Umbra horrors.

**Horror worlds don't have to be taken to win (owner, 1 Jan 2027: "Can you make it so horror controlled planets don't need need to be taken to win the game")**,
**live 1 Jan 2027** (his: "Great work again, make it live"). Patch notes `2027-01-01-horror-worlds`. `checkPlayers` (world.js): worlds with no owner and `horrors > 0` are left out of the count; militia
worlds still count, also one whose horrors were destroyed but that nobody took. Horrors on every world: nobody wins (an empty list would have made
everyone a winner). As before, enemies left with only fleets don't stop a win, so a player whose last world horrors overrun can't hold it up. A game already there ends
when the update loads (`upgradeWorld` checks). Tutorial text; four tests in `test-world.mjs`.

**Aurora horrors not seen in the biggest battles (owner, 31 Dec 2026: "my player has complained he can't see aurora horrors, I've seen inferno horrors myself
but I haven't seen aurora horrors either")**, **live 31 Dec 2026** (his: "Yes please, make it live"). Patch notes `2026-12-31-horrors-seen`.
- **Why**: `fleet.js` draws at most so many fighters and creatures at once (9,000; 5,000 in wings) and gave the places to whoever came first. The 3.4M battle:
  321,634 Infernos took all 5,000, 1,292,348 Auroras none. They fought all along. Umbra, fighters and pod horrors could be crowded out the same way.
- **Now** (`planShown`, `placesFor`, `show`, `showMore`): when not all fit, the places are shared evenly between the kinds of each side (what one doesn't need goes
  to the others; some kept for fighters and pod horrors, which come later), spread over a kind's packs, and places freed by the dead go to packs not
  drawn yet every 10 s. 7,000 places in wings. With room for all, nothing changes (s7: same bytes).
- **Measured**: 3.4M battle: 2,135 Auroras and 2,135 Infernos from the start, 2,100-2,300 Auroras to 600 s, 986 at 800 s, 1,050 pod horrors, ~1,600 fighters; 311 s, 373 MB
  (173 zipped), same winner. 73k battle s1: 40,559 -> 40,629 left (other dice, same battle). Saved replays stay as they are: the missing ones were never recorded.
- **Tools**: `wing-shots.mjs ... 1280x720 2` goes to the Auroras (3 Inferno, 4 Umbra). A test in `test-wings.mjs`.

**Knocked out screen crossed out (owner, 30 Dec 2026: "my knocked out screen everything is crossed out can that be fixed")**, **live 30 Dec 2026** (his: "nice go live"). The end card's
wrapper had the class `out`, which `index.html` uses to cross out eliminated players in lists (`.out`). Now `fallen` (`endCard.js`). A line in the
30 Dec patch notes. Looked at in headless Chrome, before and after, computer and phone width; nothing but the page changed.

**Wings: battles of millions of ships (owner, 30 Dec 2026: "the game crashed again this time from a really really big battle ... I think the easiest
option would just be another engine for really really big battles ... 3.4 million ships ... But the battle also took 10 hours to work out which is
too long")**, **live 30 Dec 2026** (his: "Great work! make it live"). Patch notes `2026-12-30-wings`.
- **The crash**: `RangeError: Invalid typed array length: -1322200336` in `packReplay`: `(offset + 7) & ~7` is 32-bit, and the recording was ~3 GB. Now plain
  arithmetic. And the worker sends the result even when the recording can't be put together (`lost`; logged, no replay), so hours of work are never lost.
- **The battle**: Rowan's Cuck Chair, 3,392,315 ships (3.33M small ones, 1.6M of them 3 x 1, against 64,105 giants, mostly 305 x 301). One by one a step
  cost 5-5.7 s here (59% `move`, 21% `fire`), 1,800 steps to the limit.
  Fought in wings here: the 64,105 giants (player 9, attacking) beat the 3,328,210 ships holding it (player 11), 904 s, about 52,000 giants left.
- **`src/sim/wings.js`**: past `WING_FROM` (150,000 ships) `planWings` groups the ships of one group and design into wings so there are about `WING_UNITS`
  (110,000) units whatever the battle's size: small ships first, a giant only when there is no other way (here none); defences, admirals' ships
  and merchants never. `placeWhole` lays each wing out as one ship of its formation's size. `fleet.js` then runs on units: `num` (alive), `num0`,
  `fr` (formation radius); one ship a unit (num 1, fr 0) is exactly the old code (battle s7, 29,257 ships: same bytes, same result).
- **Hits on a wing** (`hitWing`): as many separate hits as ships fired; `toughness` finds beforehand, by shooting one ship of the design with fleet.js's own
  section damage, how many hits of each size destroy it. Shields: pooled, but the emptier the more gets through. Pods burst a step later (`bursts`).
  A gift (Aurora, Inferno, Umbra) reaches a wing as often as it would one of its ships. Ships with nobody within 1,500 blocks think every 4th step.
- **Recording**: tracks a unit, `wgNum` (ships a unit), `wgT1` (each ship's death), `meta.ships`; fewer shots drawn, giants' wear in bigger steps past 5M records.
- **Viewer**: `src/shared/wings.js` `wingPlace` = a ship's place in its wing at a time (used by the fight too, for where shots start and land); a ship of a wing
  gets an ent only while drawn (`WholeHulls.member`, at most 300,000); its last seconds of damage are made up (`lastSeconds`). Deaths are typed lists.
  Very far out only a share of the effects is drawn (`drawEffects` `share`): the whole field was a white smear at 2.4 s a frame, now 0.1 s.
- **Measured**: the 3.4M battle 304 s here alone (was hours), 169 ms-290 ms a step, worker peak 1.7 GB, recording 363 MB (169 MB zipped), opens in ~25 s, tab ~2.2 GB.
  397,493 ships (Turducken 5): 40 s. Wings of ~20 against one by one, 34 past battles of 3,000-51,000 ships: same winner 34, average gap 8 points
  of 200, no lean to small or big ships. (A first try flipped b41383: 489 defences used up the unit budget and whole fleets became one wing: hence the
  budget rule in `planWings`.)
- **Not checked**: speed on his server (expect slower than here), a real graphics card, phones (too heavy for most).
- **Tools**: `whole-check.mjs --wings n [--per 20] [--id b41383 --seed k]`, `wing-shots.mjs` (pictures of the thick of it), `test-wings.mjs` (in `npm test`).

**Whole battles, however big (owner, 28 Dec 2026 22:34: "my game is basically over now and players are complaining about not seeing the full
battles is there anyway at all to see the full battles? i don't care about the sacrifices by any means necessary disregards rules about
battles having to look or be the same that doesn't matter anymore")**, **live 29 Dec 2026, 00:22 Sydney** ("That's so amazing,make it live!"). Patch notes `2026-12-29-whole-battles`.
- **Why a second resolver**: 98 battles in his download were past the 20M limit, 20M to 9.2 billion blocks (718,583 ships, fought at 1/494).
  `battle.js` keeps every block; no speed-up reaches that. Battles within `BATTLE_LOAD_MAX` still use it, unchanged (same code).
- **`src/sim/fleet.js` (`FleetBattle`)**: every ship, typed arrays by ship number, a step every 0.5 s. A hull is up to 24 x 24 sections with their
  blocks' health; a shot goes in from the edge to the first live sections on its line; guns, thrusters, shields, pods and summoning units go with
  their section in sixths; the hub's section two thirds gone = destroyed; sections cut off from the hub break off. Guns of one type fire as up to
  6 volleys, with the design's real lines of fire (16 ways). Fighters are squadrons, creatures packs. Shields, admiral bonuses, gifts, rifts,
  horrors, pods, missiles against point defence, routs, merchants getting away: all there. Far from the enemy ships fly up to 6x as fast.
- **Given up**: single-block damage; wrecks are never hit and never in the way; no cook-offs, no routes round forts; no friendly hulls blocking shots;
  not every shot is drawn (`budget`). Two ships of a crowd can still overlap a little.
- **Around it**: `src/sim/fight.js` `battleFor` picks the resolver; `makeBattleScenario` past the limit returns only its groups (`whole`, no `ships`:
  planning 34,154 ships takes 13 ms on the server's thread) and `placeWhole` places the ships in the worker; `scaleGroups` stays behind
  `opts.shrink`. `stillArmed` reads a finished ship of either. Log entry `whole: 1` ("every ship fought").
- **Viewer** (`src/viewer/wholeHulls.js`, `drawFar`, `drawWorn`): columns `sd*` (section, sixth, side hit) and `bk*` (broken off); blocks and wreck
  pieces are worked out only for ships on screen, 40M blocks' worth kept. Overlapping shields dim (they added up to white).
- **Measured** (`tools/whole-check.mjs`, `TUNE.hull` 0.65): 60 even battles both can fight: same winner 46 (77%), total length 19,000 s real, about the
  same whole. All 98 shrunk ones: no crash, 15 min of work in all, same winner as the shrunk fight in 97. 718,583 ships: 35 s, 1.0 GB, page 37 MB.
  b47243 (Turducken 9, was 1/49): 92,842 ships, 83 s, 1.3 GB. Slowest: 316,000 ships, ~0.9 s of work a battle second (a full 15 min ~ 15 min).
- **Not checked**: frame rate on a real graphics card (only a software renderer here), phones with the biggest replays.
- **Tools**: `whole-check.mjs` (compare / one battle / all), `whole-worker.mjs` (the next one through the server's own worker), `next-battles.mjs` fights them too.

**Flak looks at outer blocks only, and fighters spread out (owner, 28 Dec 2026 21:37, passing on his player Alex: a "frontier" of outer
blocks so area effects like flak need only a proximity check instead of ray tracing; for fighters a flow-field-like idea, "forces resisting
or pushing them further from congested points")**, **live 28 Dec 2026, 22:29 Sydney** ("if all of this is just savings and no cost, good job! make it like"). Patch notes `2026-12-28-fighters-spread`.
- **What was there**: flak has been an area effect since 21 Nov, but walked a line from every block in its circle (radius 35, up to ~4,900
  squares a hull) to see if it was hidden. Ships already follow flow fields round forts (`navField`), fighters round their own side's
  big hulls (`markField`); nothing kept fighters off each other. Bench 1,000 v 1,000: `raycast` 1% of the time, `sweep` 5%.
- **Flak** (`flakBurst`, battle.js): a block whose three neighbours on the burst's side all live is hidden for certain: skipped before any distance
  or line; each row only inside the circle. No list of outer blocks kept (nothing to keep up to date as blocks die). Same marks as the old
  code (`tools/flak-fighters.mjs` flak f594e2c958aacfd5, both cc481e5b93cab7de with `--no-spread`). A burst 77 -> 24 us (66 -> 22 in
  "both"); flak-heavy against giants 31% -> 13% of the time, the battle 1.93 -> 1.46 s; ordinary battles: too little flak to notice.
- **Fighters** (`FIGHTER_SPREAD`, `buildCrowd`, `crowdBend`): each side's fighters added up in 6-block squares once a tick; a steering fighter bends
  its heading sideways (at most 0.6 rad, half that in a dogfight) away from the friends round it. Not while going round a big hull
  (`fighterDetour`) or clear of a hull ahead. Creatures not touched. `FIGHTER_SPREAD.on` = false: the old way.
- **Measured**: fighters within 2 blocks of a friend 21.3% -> 9.4% (carriers), 20.6% -> 4.9% (carriers and flak). `weapon-roles --only bay`, 4 seeds,
  old -> new: swarm -0.89 -> -0.94, capitals -0.77 same, artillery -0.84 -> -0.79, mixed -0.57 -> -0.60, PD wall 0.03 -> 0.00, missiles and shielded same.
  Mirror match, 200 seeds: side 1 wins 96 -> 107 (chance), length 417 -> 414 s, compute 1.51 -> 1.65 s (carriers only: the worst case).
  Fighters inside a hull ~1% both ways, 96% of it in their first second, leaving their own carrier; the rest ~0.04% of fighter time.
- **Correction and second round (owner, 28 Dec 21:56: "he meant the fighter change to save compute")**: the first version did not save, it cost
  9% in 9 v 9 carriers and **44% in a swarm of ~15,000 fighters** (46 -> 67 ms a tick; `flak-fighters.mjs carriers --size 5`). Now every fighter's
  push is worked out at once every 3rd tick (`FIGHTER_SPREAD.every`, `Fi.cx` / `Fi.cy`; `crowdBend` is gone): overlap 21.3% -> 10.2% (carriers), 27.2% ->
  9.1% (the swarm), and `bigBlockNear` asks `clearAt` first (same marks). Live -> new, in turn, medians, ms a tick: carriers 7.8 -> 7.1, mixed
  8.9 -> 7.8, swarm 59.9 -> 57.9 (runs vary by 10-20%: no cost that can be measured).
- **Tried and taken out: one shared map of squares near a hull** (8-block squares, every fighter's look for hulls and walls one read; the same
  battle exactly): not faster, spreading off: 6.6 -> 6.9, swarm 46 -> 51. `buildClear`'s coarse map already answers most looks, the rest are cheap, and
  the map costs what it saves. Hull checks are only ~10-15% of a swarm battle; finding enemies (`huntFighter`, `nearestFighter`) ~23%: look there next.
- **Not done**: missile blasts and cannon explosions (few percent at most; missile blasts reach inside hulls on purpose).

**Nearest war first (owner, 28 Dec 2026 15:50: "my player flamesolider(not flamesoldier) says his admiral is going half way across the galaxy
instead of fighting closer to home"; with a screenshot)**, **live 28 Dec 2026, 16:19 Sydney** ("We may aswell try, make it live!"; 8 h is my default, he may want it changed). Patch notes `2026-12-28-nearest-war`.
- **Cause** (screenshot: Nathan Shrosbree at Kaluxnar II, Attack Rowans Bastion, "not following orders for now: the shipyards at Xanarmir…"):
  Xanarmir is his ally Eni's, 17.3 h off; Rowans Bastion 6.1 h. Defending in time costs only `PLAN_HOUR_DEFEND` 0.005 an hour (10 Dec, meant
  for a player's own shipyard worlds) and counted allies' worlds too, and `admiralRoute` let any such defence override an Attack order. With no
  orders, an even fight (3+) at 0.08 an hour beat everything near: Zeus set off on 12-25 h trips six times in 12 h (balance data 26 Dec).
- **Now** (`src/world/world.js`, `PLAN_OPTIONS.nearFirst`): `warPlan` leaves alone attacks and allies' worlds further than `PLAN_FAR_HOURS` 8 h,
  or than the nearest enemy + `PLAN_FAR_MORE` 4 h when that is more (`tooFar`). Exempt: his own player's worlds, the world he's ordered to
  attack, Fight a player. Under an Attack order an ally's world only comes first when it's no further than the ordered one. Attackers no
  longer count on an ally's fleets from over 8 h away (`answers`). No change to the save.
- **Measured**: his save of 26 Dec played on 24 h with stand-in battles (new `tools/admiral-trips.mjs`, one seed): trips of their own choosing
  over 12 h 51 -> 16, over 8 h 152 -> 67, typical 4.4 -> 3.4 h; player battles 114 -> 118, within 1.5:1 20 -> 17; fleet value parked 5% -> 13%;
  worlds lost 39 -> 46. `sim-war` 4 galaxies x 8 days: busy 90% -> 89%, worlds taken back within 24 h 59 -> 96. Tests in `test-world.mjs`.

**Made live 28 Dec 2026, 15:40 Sydney (owner: "Ok thankyou that was really good,make it live")**: the three entries below (auto build on all
worlds, the old Commonwealth back, one-off defences and giants rounded up in battles fought smaller). `main` = `v3-dev`.

**Auto build on all worlds (owner, 28 Dec 2026 15:27: "players have asked for is autobuild shipyards for all planets so lets say they want 1
or more of a design on all planets")**, **live 28 Dec 2026**. Patch notes `2026-12-28-auto-all-worlds`.
- A rule with `planet: null` (autoBuild.js `everywhere`): `max` a world (null = no limit) at every world held, worlds taken later too; each of its
  turns buys one, at the world with the fewest. Still one auto-build among the others for taking turns. The server action is `autoAdd` with
  `planet: 'all'`. No change to the save's format (old rules all have a planet).
- My defaults, told him: shipyards, merchant shipyards (worlds with a trade route only) and defences; a world with its own auto-build of the
  same design follows that one (as domes and vats do). There is no "never at this world" for it.
- Page: three buttons under "All my worlds" in the Auto build window; "On all my worlds" tick in the Build windows; the list shows "38 of 42
  worlds at the target". The log says "6 X shipyards across 4 worlds". Tests in `test-world.mjs`, `test-server.mjs`; looked at on a computer and
  a phone size.

**The old Commonwealth back (owner, 28 Dec 2026 15:27: "the players have agreed that for this version they want the old overpowered commonwealth
back so do that too please")**, **live 28 Dec 2026**. Same patch note. Undoes this morning's change (below) as it was before it: +5% ship
damage, ship health and income a species on each admiral's home world (`COMMONWEALTH_SPECIES_BONUS` 0.05, `admiralBonusFor`'s `extra` to all
three). Starting fleet values in battle reports stay.
- In the running game (save of 28 Dec 12:27): Leigh 31 admirals, 5.7 species on average, at most 17 (+28% on average, up to +85% damage and
  health), income 3,442M -> 1,580M cr/h; New space Republic 12 admirals, 4.1 species, at most 6, income 1.16M -> 0.66M. Told him.

**One-off defences and giants rounded up to 1 in a battle fought smaller, and paid for (owner, 28 Dec 2026 12:30: "my player complained he
didn't have any defences at his world… this is difficult for our ratio fix"; 15:08, after the two versions below: "Maybe how it was is the
best way? It would be good to round up a bit more and remove other ships to pay for it though")**, **live 28 Dec 2026**. Patch
notes `2026-12-28-round-up`.
- **Cause**: `scaleGroups` rounds n / scale per design. Turducken 9: Eggvasion (b47243, 92,842 ships, about 1/49): all 20 of Ciggith's defences (6
  Doom Cubes, 10 Cubes of Death, 4 different Aegis citadels) rounded to 0 and were lost with 0 damage dealt.
- **Now** (`scaleGroups`, battleSetup.js; nothing else): counted per side and design; a design that rounds to 0 sends 1, defences first, then
  cheapest, while the side can pay with its others down to `ROUND_UP_KEEP` 0.5 of their share; those then all send fewer in proportion (or up
  to 1.1x if the side is short), so the side is worth its real credits / scale. An admiral's ship (always fights) is paid for too.
- **Measured on his balance download** (91 sides worth over 0.2M in battles of the last 60 h that are over the limit): value off by 0.9% on
  average (was 2.2%), worst 26% (was 63%); stacks of defences left out 12 -> 5, all 5 at Eggvasion; the load stays within 1% of the limit.
  **Eggvasion can't be fixed this way**: the side's share is 2.0M, one citadel about 1M, one Doom Cube 1.7M: only 1 Cube of Death comes. Told him.
- **A battle three ways** (4 each; 200 Bifurcator_H v 110 Goose Raiders and 4 one-off defences): whole, attackers keep 118; live rule at 1/3 (no
  defences) 188; new at 1/3 (3 of 4 defences, the citadel too dear) 152. Value ratio 1.27 / 1.68 / 1.38.
- **Tried first the same day, both replaced**: (1) every defence stands with 1 / sqrt(scale) of its health and shots (commit d8c60e4): closest
  to the whole battle; he wanted them at full strength. (2) every defence at full strength (8382ec6): the defender gains more the more
  a battle is shrunk (40 Bifurcator_H v 16 Forge world Flak Defense: attackers win whole with 69% left, lose at 1/4): "this won't work
  afterall".
- **Replays sent**: `rounding-before.html`, `rounding-after.html` (the battle above at 1/3).

**Made live 28 Dec 2026, 08:45 Sydney (owner: "Excellent make all 4 live!")**: the four entries below (leftover horrors, late rifts,
Commonwealth +60% income and fleet values in battle reports, defences in the Battle simulator). `main` = `v3-dev`.

**Leftover horrors don't stop a winner taking the world (owner, 28 Dec 2026 08:13: "The rule that all horrors must be killed to take the
planet is not a good rule, i meant it as they should have to be killed to finish the battle makes more sense")**, **live 28 Dec 2026**. Patch notes `2026-12-28-horrors-and-worlds`. Corrects how his 8 Dec words were read.
- `world.js` (battle outcome): `cands` is emptied by horrors left only when they already held the world (`hadH > 0`); otherwise whoever
  holds the field takes it as in any battle and the horrors left fade back (`horrorText`). `battle.js` already goes on while any horror
  lives, up to the 15-minute limit or a stall: unchanged, so battles are the same shot for shot.
- My defaults, told him: the 15-minute limit stays; horror worlds are still only taken by killing them all (they are the defenders, like
  militia); horrors that outlive every fleet still take the world; a defender still holding the field still keeps it.
- In his data at least three wins were lost to the old rule, all Leigh's with no defender left or only 4 running: World Forge (b28884,
  2 of 1,855 horrors left), Anakin, my allegiance is (b43175, 42 of 4,235), FREEDOM FOR DWARVES (b46917). Past results are not changed.
- Tests: `test-world.mjs`, winner with 7 left takes it, defender still there keeps it, horrors holding it keep it.

**A won battle lost to the winner's own late rifts (owner, 28 Dec 2026 07:49, b46917 FREEDOM FOR DWARVES: "Why did Leigh lose this
battle?")**, **live 28 Dec 2026**. Patch notes: in `2026-12-28-horrors-and-worlds`.
- Leigh (331 ships, 62.3M cr) lost nothing and Ciggith (251 ships, 0.57M) kept 4 fleeing ships, but the world stayed Ciggith's: "80 horrors
  came through; the 75 left faded back". The battle was decided at 57.3 s; it plays on 4 s (`endTick`); Leigh's 30 rifts, opened at
  30.1–32.9 s, burst from 60.1 s: 16 × 5 horrors in the last 1.2 s, and any horror left means nobody takes the world (8 Dec rule).
- Fix: `addHorror` does nothing once `endTick` is set. (The 8 Dec rule itself changed the same morning: the entry above.) The battle up to its end is the same tick for tick.
- Fought again (`refight.mjs --seed 1`; no admiral bonuses, other seed): the same with old and new code, 213 s, all horrors destroyed,
  330 of Leigh's 331 left, he wins. Test in `test-designer.mjs`: enemies die 2 s before a rift bursts.
- Four earlier battles in his data ended before the time limit with horrors left and may be the same (b14397, b21679, b24239, b33151):
  not checked. Results already in are not changed.

**Commonwealth: income only, +60% a species (first built as 35%); starting fleet values in battle reports (owner, 28 Dec 2026 07:35: "governments shouldn't
get military bonuses, commonwealth should get a % income boost per type of citizen for that planets admiral. I want it to be stronger
than the others bonuses at 3 types of citizens. I also want to know on battle reports the starting credit value of fleets not just
lost")**, **live 28 Dec 2026**. Patch notes `2026-12-28-commonwealth-income`. Replaces +5% damage / health / income (11 and 16 Dec).
- **35% → 60% (owner, 28 Dec 07:49: "60%? because technically to keep up with liberation plus 200% minus house cost")**. My "births ×2
  give no lasting %" below was wrong for his game: players keep buying housing and vats, so double births compound. His save of 27 Dec
  (cr/h): Liberation 53.9M, 39.2M, 8.3M, 0.68M, 0.45M; Purist 13.7M, 1.28M, 0.56M; Commonwealth Leigh 1.49M → 2.63M at 35% → 3.57M at 60%
  (42 worlds, 26 with an admiral, mostly 4–9 species), New space Republic 0.52M → 0.73M → 0.90M (22 worlds, 11 admirals). Much of the
  gap is the size of their populations, not the government alone.
- `COMMONWEALTH_SPECIES_BONUS` 0.05 → 0.6 (economy.js); `admiralBonusFor`'s `extra` goes to income only (flagship.js), so battles
  (`applyAdmiralBonuses`) and the war planner (`admiralPower`) see levels and strategic worlds only. Still the tax of a world with an
  active admiral of its holder, first species counted, a species from 1 citizen.
- **Why 35% at first (my number)**: a citizen pays 1 tax + 1 royalty. Purist adds +1 a citizen of their own: at most +100% of a world's tax,
  when all of them are their own. Three species × 35% = +105%, two = +70%. The Liberation Front's births ×2 only fill housing sooner,
  no lasting %. It is the *bonuses* that compare so: other players' species on a Commonwealth world still pay their royalties to those
  players, so in total income a Purist world of only its own species pays 3 a citizen, a Commonwealth world of three equal species 2.38;
  overtaking that at three would take about 56% a species. Purist royalties also come from every world, the Commonwealth's only from
  worlds with an admiral.
- The governments' units (Aurora / Umbra / Inferno) kept: "each unlocks its unit" is his own decision; told him.
- Combat log (`renderCombat`): "N ships worth X cr, M lost (Y cr)" per side, and per player with 3+ players (who now show credits lost
  too). `battle.value` / `players[].value` were already in every entry, so old battles show it. An admiral's ship counts in the worth
  and is never in the lost (it teleports out), as before.
- In the game in progress: a Commonwealth player's admirals lose the damage / health bonus and gain the income at once.

**Battle simulator: new defences missing from the list (owner, 27 Dec 2026 23:11: "my player said his new defence designs arent showing
up In the battle simulator")**, **live 28 Dec 2026**. Patch notes `2026-12-28-sim-defences`.
- Causes, all in `designer/app.js` ("battle simulator"), reproduced on the live build with the new `tools/sim-list.mjs` (150 ship designs):
  1. `renderSimResults` stopped at 80 rows in all, and defences are listed after every ship: with 80+ ship designs in the game no defence
     showed unless its name was typed. Designs were also oldest first, so new ships were past the end too.
  2. Saved designs had to be armed, so a saved defence with no guns (wall, shield) was never listed, typed or not.
- Now: `SIM_SHOW` 40 **of each group**, the player's own first, newest first, the heading saying how many there are; All / Ships / Defences
  buttons on side 2 (`simKind`); unarmed saved defences listed (unarmed saved ships still not); saved designs with red issues named under
  the list (`simDrafts`); the screen waits for `libraryReady`, and the lists are drawn again when the Library changes
  (`simLibraryChanged`: picked rows and typed numbers stay).
- The first-time example could put your own defence on side 1 (attacking) if you had no ships: now only a ship.
- Unchanged: defences on side 2 only (22 Nov). Only the page: no world, server or battle change.

**Made live 27 Dec 2026, 19:05 Sydney (owner: "Let's make it live and see how it goes!")**: everything of 27 Dec below (the entries
marked "not live yet"): the biggest battles about twice as fast, giant battles no longer out of memory, replays cut at 1.5 GB,
battles past 20M fought smaller, fighters with nothing to dogfight steering every third tick, Liberation Front risings once every
12 hours a world. `main` = `v3-dev`. The game was paused at the time (the crashing battle at World Forge; and by him): the update
gives that battle a fresh go (now fought at 1/19), and he sets the speed back to 1× on `/admin` if he paused it himself.

**Liberation Front: a rising on one world at most once every 12 hours (owner, 27 Dec 2026 18:48: "I need to change rebellions to only be
able to be done once every 12 hours for liberation front one of my players is doing it constantly to keep the planets tied up as his very
long route continues to drop citizens on the world")**, on `v3-dev`, **not live yet**. Changes his 8 Dec answer "no limit on how often".
- `REBEL_AGAIN_HOURS` 12 (economy.js); `inciteWait(world, pid, planet)` and `world.rose` = { 'player|world': clock of the last rising }
  (world.js; a new top-level object read with `?.`, so the live save needs nothing; old entries are dropped when a new one is written).
  `inciteProblem` refuses with how long is left; `inciteRebellion` notes the rising.
- **My reading, the least limit that stops it** (his "as few limits as possible"): per player and per world, and only a rising against
  the world's owner (the siege that ties the world up). Taking up arms on your own or an ally's world, which only adds ships to the
  garrison, is as free as before; other worlds are not held up; another Liberation player's species there is not held up. Told him; a
  wait across all of a player's worlds, or on garrisons too, would be a small change.
- Page (`govRows`, galaxy/app.js): the button is greyed out with "Take up arms… (in 7 h 20 min)" and a line saying why; the hint under
  an available rising says the 12 hours; the government's description and the tutorial say "once every 12 hours a world".
- Tests (`tools/test-world.mjs`): can't again at once (and nothing happens), a minute short of 12 h, 12 h on, own world and other
  players free, allied since.
- In the game in progress: nothing counts from before the update, so every player's first rising after it is free and the 12 hours
  run from there.

**More speed looked for, and a lesson: a cheaper tick is not a cheaper battle (owner, 27 Dec 2026 15:11: "currently it's paused and I
don't want to run into more issues can you work on more optimisation while we can before we make all that live")**, on `v3-dev`, **not
live yet**.
- **Kept (the same battle, same mark)**: `LOOSE_CAP` 4,000 → 12,000 and `LOOSE_WORK` 40,000 → 60,000 (`looseParts`: a giant whose
  loose-piece search gave up was flooded whole, 1.7 ms a time, 1.8 a tick in "please?"; now almost never: 6.4 → 3.9 ms a tick for the
  search and floods together, mark `820338b0e94f0cf2` both ways); `horrorMouths` no longer makes a list for every horror every tick.
- **Changed back: horrors steer every tick again, and so does a fighter that is after an enemy fighter or horror.** Only fighters with
  nothing to dogfight (flying to a ship, circling one) steer every third tick (`FIGHTER_STEER`). Rhodehedron Gardens (159,000 fighters)
  side by side: 442 s → 366 s. Why: "please?" fought whole at 1/9.8 with other seeds (new `--seed`), ships Leigh keeps of 241:
  every tick 169, 129, 109, 170, 158, 159, 109, 148 (mean 144; three of the eight over before the 15 minutes); everything every third
  tick 129, 139, 119, 119, 138, 109 (mean 126; none over early). Not certain (one battle's seeds scatter ±25) but the wrong way, and
  a fleet that clears its horrors more slowly loses more ships and makes a longer, dearer battle.
- **Tried and taken out again** (each made a tick cheaper; together they made battles dearer): lines of fire looked at again at most
  once a second for a damaged ship (refit's 64 checks a gun were 5% of a tick); a horror finding its nearest ship from the list of
  armed ships, not the grid with every wreck in it (2%); smaller cells for the grid of creatures' bodies; a wreck tested against a
  giant's squares every other tick; two giants' overlap worked out once for the pair (and, first, kept for two ticks). With all of
  them a tick of "please?" at 1/2.5 was about a fifth cheaper (28 s of samples for 20 s of battle, was 36). But Leigh's fleet at
  1/4.9 against 700 horrors and nothing else (new `--side 1 --horrors 700`), six seeds, seconds to kill them all: old code 344 (318,
  407, 529, 326, 257, 227); with these 474 (355, 490, 330, 687, 439, 546), for the same compute. "please?" whole at 1/9.8, six
  seeds: Leigh keeps 102 (was 126), 218 s of compute a battle (was 170). One at a time the scatter hid which: lines of fire alone
  366 s, the horror's search alone 391 s. Not found out; none kept. (The code as tried is not in the repo.)
- **The finding** (owner, 18:48: "You don't need to make a tick time rule I don't think. just comment your findings that it's not
  as straight forward as it seems": so a note in CLAUDE.md and in battle.js at `FIGHTER_STEER`, no rule): a cheaper tick is not a
  cheaper battle. What showed it: `tools/next-battles.mjs <save> --n 1 --load 5 --seed k` (ships kept, compute) and `--load 10 --side 1 --horrors 700 --seed k`
  (seconds to clear the horrors). One run of either says nothing: the same battle with another seed differs by ±25 ships, ±100 s.
- **Where the time still goes** ("please?" at 1/2.5, the minutes after the enemy is gone: 80 giants, 2,000 horrors, 10,000 fighters,
  5,000-11,000 wrecks; no one thing): fighters and horrors 36-40% (steering 10-13, horrors keeping off hulls and each other 8, guns
  looking for a fighter or horror 6-9), damage 17-19 (which pieces came loose 8, refit's lines of fire 5), giants against giants'
  squares 8, guns 10. Exact ways left to try: refit's lines of fire only for the guns whose blocking block died (an index from block
  to guns), the giants' square test by rows.
- Checked as it now stands: Leigh's fleet against 700 horrors, six seeds: the very same six battles as the code before any steering change (318, 407, 529, 326, 257, 227 s: every fighter there has a horror to chase). Romaine Reserve with `LSB_FIGHTER_STEER=1`: mark `32be0a8455d14b85` as before.
- `tools/next-battles.mjs`: `--seed`, `--side t --horrors n`, `--audit`, horrors and rifts in the progress line.
- **Replay sent**: `romaine-reserve-new-steering.html` again, with the steering as it now is.

**Second round of speed, battles allowed to change a little (owner, 27 Dec 2026: "I'm happy with changing the battles if humans cant really
notice the difference like if ships change targets slower because they check for enemies less often… players will notice only when ships do
something really stupid like firing backwards or a inside block of a ship blows up because ships are inside one another or its stops firing
at all")**, on `v3-dev`, **not live yet**.
- **Smaller battles are laid out close** (`makeBattleScenario`, battleSetup.js): only the ships that fight are laid out, as a fleet of
  that size always is. The first version kept every ship's place in the whole battle and took the others out (fleets as wide as really,
  only thinner). Checked against the one big battle whose real result is known, "please?" (whole, on the live server: 508 s, Leigh keeps
  162 of 241: citadels 76 of 96, rift cubes 68 of 69, Mini Cube 2 17 of 71, flagship 1). At 20M (1/2.5), thin and wide: the enemy is gone by
  180 s but 4,300 horrors are out and the fleet is too spread to kill them: the full 904 s, Leigh keeps 107 (citadels 34), 1,014 s of
  compute. Laid out close: 549 s, Leigh keeps 175 (citadels 84, cubes 69, Mini Cube 2 22, flagship teleported out), 609 s of compute.
  World Forge at 1/19 laid out close: over at 30 s, raiders break, the garrison loses nothing (as thin and wide).
- **A giant's next live block** (`nextLive`, battle.js): `aimPoint` picks a random block of the target and, on a miss, walked the grid to the
  next live one: on a shot-up 400,000-square giant that walk was 14% of Rhodehedron Gardens (9,765 ships firing at one defender). Now a list
  of the hull's live squares (kept per hull, made again when a third have died) and a binary search: the same block every time
  (same mark `5d3b69f440acb21f` before and after; `LSB_REFIT_CHECK=1` checks each against the walk).
- **Fighters and horrors steer every third tick** (changed later the same day, entry above: now only fighters with nothing to dogfight) (`FIGHTER_STEER`, battle.js; `Fi.st`): the tick after their place is written to the
  replay (the viewer joins those places with straight lines anyway), turning three ticks' worth at once; how often they look for prey
  or a new target is unchanged (`% n < sk`). Every tick still: keeping off hulls and each other (`fighterWall`, `horrorBody`), a creature
  in a breath, combo or strike, and anything with a hull or wreck ahead, on its way round a big hull, at a wall or just pushed off a hull.
  `LSB_FIGHTER_STEER=1` = every tick as before: prints the same mark as the code before it (Romaine Reserve `32be0a8455d14b85`, to
  DEMOCRACY! `c62ca3e70e5bfda7`).
  - First try (no "hull ahead / going round" rule): fighters within a block of their own side's big hulls 0.47% → 0.87% of the time
    (corridors between a fortress's arms need every tick). With the rule: 0.50%. `tools/next-battles.mjs --audit` counts it.
  - Strength, 40 battles each (`tools/horror-battle.mjs <unit> --measure 40 4`, enemy's value kept, old → new): Aurora 0.62 → 0.63,
    Inferno 0.58 → 0.56, Umbra 0.70 → 0.68. Pods, 12 seeds (`weapon-roles --special 12`): outvalued −0.56 → −0.57, outvaluing 0.80 → 0.76.
  - Time: Rhodehedron Gardens (159,000 fighters), old and new side by side: 547 s → 370 s (687 → 475 ms a tick); new alone 354 s; the battle 80 s → 78 s, 10,401 → 10,392 survivors. "please?" at 1/2.5, first 180 s: 234 s → 220 s (its fighters are mostly
    at hulls, and horrors pushing each other; fighters' share of a tick 59–74 ms → 53–66 ms).
- `tools/next-battles.mjs`: the progress line also counts horrors and open rifts; `--audit`.
- **Replays sent**: `romaine-reserve-as-live.html`, `romaine-reserve-new-steering.html`.

**Battles too big to work out are fought smaller (owner, 27 Dec 2026 10:59: "The actual solution will be to reduce numbers of both sizes so
the ratio is the same but the fight can resolve I just wanted as many memory saving and compute optimisations as I could get first… we will
make the other changes live to when we have finished as many optimisations as we can get… I'm happy with changing the battles if humans cant
really notice the difference like if ships change targets slower because they check for enemies less often… playerd will notice only when
ships do something really stupid like firing backwards or a inside block of a ship blows up because ships are inside one another or its
stops firing at all")**, on `v3-dev`, **not live yet**. The size it starts at (`BATTLE_LOAD_MAX`, 10M for now) is his to set: asked.
- **The rule** (`src/world/battleSetup.js` `scaleGroups`, `battleLoad`; `src/world/rules.js` `BATTLE_LOAD_MAX`): a battle's load is every
  ship's blocks + `SHIP_LOAD` 900 a ship (from his own battles' times on the server: seconds a tick ≈ 0.0265 × M blocks + 0.0235 ×
  thousand ships, old code). Past the limit, scale = load ÷ limit and every group fights n ÷ scale ships, rounded, the leftover carried to
  the side's next group of the same design; an admiral's own ship always fights; every side has at least one ship. Horrors holding the
  world are divided too (`battleOptions`).
- **Where they start** (changed the same day, see the entry above this one): at first every ship of the whole battle was given its
  place and the ones not fighting taken out, so fleets were as wide as really, only thinner. Now the smaller fleets are laid out as
  the smaller fleets they are.
- **Reading it back** (`readBattle`): a group's survivors, kills by side, unclaimed losses, damage dealt, cargo and escapes are multiplied by
  n ÷ fought (lost ships still add up to n − survived); a group none of whose ships fought shares the fate of its player's ships on that
  side, else of the side; horrors that came through and were left × scale. `result.scale` goes into the battle's log entry (`scale`),
  the battle list says "fought at 1/38 size" (`scaleNote`, `galaxy/app.js`), the replay's heading "Fought at 1/38 of its size: each ship
  here stands for about 38." (`stampReplay` → `meta.scale`, `viewer/app.js`). Groups keep their real `n`; `m` = ships fought (only in
  a scaled battle, so every other battle's scenario and `battleKey` are as before). `balance.js` and `shipColors` go by `m`.
- **Tried and dropped**: carrying the rounding leftover across designs by load. A third of a giant rounded up took 37 small ships off the
  next group: all 71 of Leigh's Mini Cube 2 in "please?" fought as 0.
- **Measured, "please?"** (1,601 ships, 49M load; on his server, old code, whole: 508 s, 111 min, Leigh keeps 162 of 241, Lil Juana 0 of
  1,360). Fought smaller here, new code: at 20M (1/2.5, 660 ships) 972 s of compute, Leigh keeps 103 (older rounding); at 10M (1/4.9, 324
  ships) 464 s, Leigh keeps 131 (citadels 62 of 96 for 76, cubes 69 of 69 for 68, Mini Cube 2 0 of 71 for 17, his flagship teleported
  out), replay 276 MB for 1,126; at 5M (1/9.8) 254 s, Leigh keeps 130. Lil Juana 0 every time. All three ran the full 904 s (horrors
  still alive at the limit) where the real one ended at 508 s: not looked into.
- **Measured, World Forge** (2,907 ships, 382M load): at 10M (1/38, 75 ships: 16 citadels, 8 cubes, 14 horror balls, 7 flak cubes
  against 27 Chicklings, 1 Weak Spiky Egg, 1 Weak Egg) the raiders break at 37 s before a rift opens: Leigh keeps all 1,710, Ciggith 40
  of 1,197 run. 16 s of compute, 0.5 GB, 12 MB replay. At 20M (1/19) the same: 37 s, 1,710 and 96. (The crude 1-in-20 copy used for the
  memory work, every 20th ship of each design, went the other way: the raiders were still there when the rifts opened at 33 s and the
  garrison then lost 37 of 86 giants to its own horrors over 15 minutes. Which the whole battle would do can't be known.)
- `tools/next-battles.mjs --load n` tries the rule at n million and prints each group's ships / fought → survived. `tools/test-world.mjs`:
  whole when under the limit (scenario unchanged), a quarter-size battle against the whole one, lost ships adding up, a group too small
  to send a ship, real starting places.
- **Replay sent**: `world-forge-fought-at-one-38th.html`.
- **His answers (27 Dec, 12:10)**: the size: "Players are not going to like smaller battles so it should only be reduced by a small amount
  and ony when needed fought at 1/2.5 doesn't sound too bad" → `BATTLE_LOAD_MAX` **20M** (was my 10M; a full 15-minute battle at 20M takes
  about 16 minutes to work out here), to be raised each time battles get faster. The tracked weight sums of the speed work: "Faster is
  alot better I don't mind battles changing a bit as long as they look similar as battles are cool now so keep it for sure" → kept. The
  replay cut-off at 1.5 GB: yes.
- **Not done yet**: the optimisations that may change a battle a little (his words above). Next.

**A battle too big for the server's memory (owner, 27 Dec 2026 08:34: "this is a great change! a battle finally crashed the server can you
optimize some more so it would not crash", with a balance download of 08:32 Sydney)**, on `v3-dev`, **not live yet** (nor is the entry
below: `main` was still b8b0d05, so the crash was on the old code).
- **The battle** (`tools/next-battles.mjs --list`, #0): Ciggith's 1,197 small ships attack Leigh's World Forge, held by 1,710 giants (300
  Mobile Aurora Rift Cube, 600 Mobile Aegis Star Citadel Aurora Rift, 270 Flak Cube Max, 540 Mobile Aegis Horror Ball): 2,907 ships,
  **379.5M blocks** (838M grid squares), 3.4 million guns, 5,400 rift engines, ~350,000 fighters. "please?" was 47.6M blocks.
- **Why it crashed** (measured on a 1-in-20 copy, `--every 20`, × 20): 13 GB before the first shot (block health 3.35 GB, block types 0.84,
  each gun's own 64-entry line of fire 0.87 + 0.7 of headers, each multi-block gun's own list of its blocks 0.89, 3.4M gun objects), while
  `server/game.mjs` counted it by ships: 2,907 × 170 KB + 600 MB = **1.1 GB**. So its first go ran beside other battles on a worker's
  usual 4 GB heap, its second alone into the 24 GB. Had it got going, its replay would have been ~16 GB (the copy fought to the end:
  904 s, 813 MB of replay, 2.6 GB of memory; two thirds of a replay is fighters' paths, 12 bytes a fighter every 0.3 s).
- **Changed, same battle shot for shot** (the small copy of "please?" still marks ddef6543b4cb4d62 with `LSB_NO_TRACK=1`, the World Forge
  copy 794c4977065e5665 before and after, bench 300 v 300 the same output, `npm test` passes):
  - Ships share their design's blocks and full health until first damaged (`battle.js` `_hull0`, `ownHull`, `mv` `MV_COW`; `makeEntity`
    takes the shared health). The only writers of a ship's `hp` / `types` are `damageCell`, `makeChunk` and `teleport`: each calls
    `ownHull` first. Nothing keeps a reference to `e.hp` / `e.types` across a `damageCell`.
  - The first ship of a design builds its guns as before; the rest take them from that recipe (`_recipe`): the same guns and units in the
    same order with the same dice, sharing the block lists (`w.cells`, pods, generators, summoning units) and each gun's line of fire
    (`w.blk`, copied when it first changes: `w.shr`, `arcs.js` `updateLineOfFire`). No 64 rays cast per gun per ship: setting up the copy
    took 9.6 → 4.3 s. Bay exits are still worked out per ship (`bayExit`).
  - Setup memory of the copy: heap 187 → 83 MB, arrays 463 → 219 MB (about 180 of that is grids that don't grow with the ships): the
    whole battle about 13 → 2.5 GB before the first shot.
  - A destroyed ship or wreck gives its blocks back when it leaves the battle (`release`: `byId` keeps every entity for ever, and a dead
    giant held 2-3 MB; its `hp` / `types` become views of one shared run of zeros, which is what a destroyed hull reads as). The copy
    ended with 103 MB of dead giants = 2 GB at full size. `next-battles.mjs`'s mark no longer counts destroyed hulls' blocks (old code
    and new are both marked with the new tool: "please?" copy 7f1a4efb655ce950 from both).
- **Changed, the server** (`server/game.mjs` `battleBytes(B)`): a battle is counted by its ships' grid squares too (16 bytes a square + 20
  more, up to 4.5 GB, for the replay), not by ships alone: World Forge 1.1 → 18.9 GB, so nothing is fought ahead beside it, and any battle
  counted over 2 GB (`BIG_BATTLE`) gets the big heap from its first go.
- **Changed, what players see (his to approve)**: a replay stops growing at `REPLAY_MAX` 1.5 GB of recorded events (his biggest so far:
  1.13 GB). `cutReplay` ends the recording there; the battle is fought on to its end exactly as it would have been (same mark with the
  replay cut at 15 MB) and counts as usual; the replay plays up to the cut and its heading says "Too big to record whole: the replay stops at
  1:31. The battle went on to 3:20." (`meta.cut`, `src/viewer/app.js`). Shots and pushed debris are still written after the cut (the battle
  reads them back: `shotT0`, `sv*`) and dropped when the replay is put together. World Forge would be cut about two minutes in. Tried
  first and taken out again: thinning fighters' paths past 50,000 fighters (halved the copy's replay, not enough alone, and changes the
  look of what is recorded).
- **Measured after** (the copy with the cut at 75 MB = 1.5 GB ÷ 20, fought to its end, memory counted after a garbage collection every
  20 s): 0.30 GB at the start (was 0.65), 1.25 GB at the end (2.6 GB before, with the whole 813 MB replay; its replay now 80 MB, same mark
  a1d01ac179eacd24 = the battle itself untouched). Of that about 0.42 GB is grids and maps that don't grow with the ships. At the end:
  151,732 hulls and pieces ever made (their objects, ~1.1 KB each, are the heap: 378 MB), damaged giants' own blocks 78 MB, dead giants'
  103 MB (now given back), tile maps 51 MB, shots still recorded for the battle to read back 41 MB, thrust sums 27 MB. Whole battle,
  × 20 on what grows: **about 15–18 GB at its worst** on a 24 GB server, plus ~3 GB for a moment when the replay is put together. Not
  run at full size here (8 GB machine). Railway Pro stops at 24 GB a replica (48 GB is Enterprise): no more to be had there.
- **Not fixed: the time.** The copy takes 1,530 s for its 904 s (169 ms a tick, new code): the whole battle about 8.5 hours on this machine
  if it scales evenly, the game waiting all the while. The attackers are gone inside 5 minutes; the other 10 are the garrison against
  the ~27,000 horrors its own rift engines let out (the copy's garrison goes 86 → 49 ships). Shortening that is a rule of his (asked
  26 Dec, 1 horror a rift instead of 5: not answered).
- **Tools**: `next-battles.mjs --replay-max n` (MB). The Railway logs of the crash were not seen.

**The biggest battles worked out about twice as fast (owner, 27 Dec 2026: "the server is 3 hours behind working out these battles I've
paused the server… we have to get a big win here to catch up and be able to keep playing i don't want to sacrifice anything to do with
battle experience such as reducing numbers happy to use more resources", with his balance download of 26 Dec 23:32 Sydney)**, on `v3-dev`,
**not live yet**.
- **His queue** (`tools/next-battles.mjs --list`): 21 battles in 6 h, the heavy ones all Leigh's rift fleets: #0 "please?" (1,601 ships, 47.6M
  blocks), #4 (1,352, 17.2M), #8 (425, 18.0M), #14 (260, 16.0M), #9 (2,911), #11 (9,708 small ships). The server's own log: b42553 (1,033
  ships, 835 s) took 94.5 min, one earlier 203 min; 780 min of compute in the last 30 game hours.
- **Where the time went, "please?"** (profiles at 0–110, 100–125 and 200–225 s; old code, 2 cores here): by 200 s a tick was 1.02 s:
  `resolveDamage` 39% (every hull hit that tick gone over whole: `thrustInfo` 20%, refit's count 9%, the flood 4%, its look for loose
  pieces 3%; 6 ms a giant, 200 giants a tick), `updateFighters` 40% (25,000–41,000 fighters and horrors: `huntFighter` 9%,
  `nearestFighter` 9%, `fighterDetour` 6%, `horrorBody` 4%, `horrorBolt` 4%), and while rifts swirl `stepRifts` 20% (`riftParticle` 13%:
  1,200 rifts × 2,000 projectiles, placed every tick, dead ones too).
- **Changed, the same battle shot for shot** (`LSB_NO_TRACK=1` turns off the one thing below that isn't: "please?" to 110 s mark
  009ac93aeadc7754 and to 226 s bc088331980383ec, battle #7 whole 71c425744dabc6fc, bench 300 v 300 the same output, all = old code):
  - `resolveDamage` (`battle.js`): blocks lost are listed as they go (`this.deaths`, `damageCell`). `stillWhole` takes them out one by one:
    nothing can have come loose while each one's live neighbours hold together through the ring of eight round it (no flood). If one fails,
    `looseParts` finds the loose pieces from the lost blocks' neighbours (a nearest-first search for the hub, `LOOSE_CAP` 4,000 squares a
    piece, else the old flood); pieces are still flooded from their lowest block in order, so the wrecks are the same. `refit(e, D, DW)`
    then looks only at the blocks gone (gun credits and plating in `mv` `MV_GUN` / `MV_PLT`, `shrinkBox`, `dropTiles`, units recounted
    only if one of their blocks went); `MV_OK` = the hull was whole after its first flood. Wrecks the same way (`splitChunk` only when
    `stillWhole` fails). `FAST_REFIT` is false if a gun price ever stops being a whole number of 64ths (the kept sum would drift).
  - Fighters: the fighter grid again per side with only that side's enemies (`fgF[side]`), one of bodies (`fgB`), built with `fgrid` from
    the same list in the same order; `huntFighter` also looks at slots another fighter was moved into since (`_moved`, `_ft0`: the old
    search met those through the grid). `horrorBolt` picks ships from its enemies' side grids. `fighterDetour` asks a grid of the big hulls
    alone (`bgrid`). `tilesOnLine` and `fighterOnSegment` make no arrays or functions per call.
  - `buildClear` / `clearAt`: once a tick (rifts open, many shots, or many fighters) every main-grid cell gets a lower bound on the distance to
    any hull's box (`CLEAR_CAP` 64); `sweep`, `solidAt` and `horrorBody` return at once where nothing is in reach. `focc`: 8-block squares
    any fighter's body covers; `fighterOnSegment` returns at once where a shot's step crosses none.
  - `stepRifts`: a projectile flies a loop round a centre that creeps round the eye (`rift.js` `riftLoops`, `RIFT_PREC`); with no hull's box
    within the loop's radius of that centre it is not placed at all (`riftXY` = `riftParticle`'s x and y alone, same sums); where it was a
    tick ago is worked out again when next needed (`r.pt`). Dead ones are skipped.
- **Changed, not shot for shot (the one exception to the mark rule; told him)**: a big hull (6,400+ cells) that has lost blocks keeps its
  mass and thrust sums up to date instead of adding up 400,000 blocks twice (`blocks.js` `thrustTrack` / `thrustLost` / `thrustNow`, `this.track`
  in `battle.js`; exposure redone only for the rows and columns of the blocks gone). Sums of masses like 4/9 depend on the order they are
  added in, so these are counted in whole 36ths (`MASS_Q`, found from the masses; positions in half blocks): exact whole numbers up to 2^53
  (worst possible hull 7.9e15; past it, or with a mass that isn't a whole number of small parts, the hull is not tracked). The result differs
  from `thrustInfo`'s in about the 12th digit (largest seen 2.1e-12), which is enough to make a battle with damaged giants a different roll of
  the dice: battle #7 old 158 s, pirates keep 6; new 203 s, pirates keep 7; same winner. Ships whole, small ships, the designer and the galaxy
  map still use `thrustInfo` unchanged. `LSB_REFIT_CHECK=1` checks every quick refit against a count of every block and a fresh
  `thrustTrack` (run on the small copy and on #7: no difference).
- **Measured, "please?" on 2 cores here, ms a tick old → new** (30 s windows ending at): 60 s 596 → 306, 90 s 642 → 464, 120 s 415 → 253, 150 s
  616 → 332, 180 s 844 → 367, 210 s 1,022 → 420, 240 s 1,055 → 436, 270 s 1,178 → 459; the first 300 s in 2,372 → 1,121 s. Late, where a
  long battle spends its time, 2.4–2.6×. Without the tracked sums about 1.6×. Battle #7: 96.9 → 58.0 s for the same battle. A one-twelfth
  copy (`--every 12`, 141 ships): 200 s in 123–133 → 60 s. Bench 300 v 300: 6.02 → 6.01 s (ordinary battles: no change either way).
- **What is left** (late tick, new code): fighters 58% (`fighterDetour` 13%, `horrorBody` 9%, `solidAt` 7%), damage 11%, ships colliding 9%,
  fire 8%, GC 6%. Rift projectiles in flight after a release still cost ~200 ms a tick for a few seconds (2 million of them). One battle
  still runs on one core: more cores don't help a single battle, only the ones fought ahead. A bigger young heap for the workers
  (`--max-semi-space-size=64`) measured 5%, within noise: not done.
- **Tools**: `next-battles.mjs` got `--every k` (a small copy of a huge battle, to compare old and new in a minute), `--phases` (ms a tick by
  part of the step), `--prof a:b:file[,…]` (profile only some battle seconds). Old against new: a second checkout of `origin/v3-dev` beside
  this one, both run at once.
- **Replay sent**: `pirates-at-turducken-xv-new-code.html` (battle #7 of the save fought with the new code, 14 MB).

**Rifts on a fleet that has run, and giant hulls among wreckage (owner, 26 Dec 2026: "there is a currently a battle taking forever to finish
one side has zero ships, I'm guessing leigh is fighting the horrors he's made why is it taking so long the last one he fought took ages as
well", with his balance download)**, **live 26 Dec 2026** (his: "Great work go live!").
- The battle ("please?", Leigh attacks Lil Juana): 1,601 ships, 47.6M blocks; Leigh 96 Mobile Aegis Star Citadel Aurora Rift + 69 Mobile Aurora Rift
  Cube = 1,200 rift engines. First rifts at 63 s: 6,000 horrors. Lil Juana ran at 70 s. The runners still counted in `foeArmed`, so `riftSpot` opened
  1,200 more on one of them: 12,000 horrors at 126 s. Live code at 209 s: 10,792 horrors, 18,197 pieces, 6.3 s a tick (53 min on 2 cores here).
- **Fix**: `riftSpot` leaves out sides that have run (as `move` / `pickGoal` since 21 Dec). Same battle: stays at 6,000.
- **Compute, same marks shot for shot** (battles #1 and #7 of the save; #0 same counts to 175 s): `tileOverlap` works its axes out once a call (39% of a
  late tick → 2%), `exposure` stops at the first wall, `thrustInfo` reads masses from a flat table. 140 s: 1.01 → 0.69 s a tick.
- Still slow: about 5,000 horrors against 210 ships at 175 s, over a second a tick here. A rule to shorten that is his to pick. Offered: 1 horror a rift instead of 5 (same battle: 98 horrors left at 270 s); not answered, still 5.

**Ships fight until they're destroyed (owner, 26 Dec 2026: "The disarm rule in general is disliked ships should just fight till they are
dead")**, **live 26 Dec 2026** (his: "Great work go live!"). Asked whether a badly beaten side should still break and run (nobody ever runs / keep fleets running):
**"Keep fleets running"**.
- **Before**: a ship with no gun, pod or summoning unit left fled, didn't hold the field and counted as lost even if it survived; an admiral's
  ship left at once.
- **Now** (`battle.js`, `FIGHT_ON`): `armedShip` = still in the fight (any ship but a merchant until its hub goes), `canShoot` = the old test. A
  ship without guns has a point-blank stance distance, so it goes in. Targets: ships that can shoot first (distance × 3 for the others, −2 as a
  goal). Rout counts hulls without guns in a side's value. Merchants keep the old rule; pirates with no gun left between them break off (else
  they'd win the cargo). `readBattle`, `summarise`, balance data and the admiral's teleport follow `armedShip`.
- **Measured** (`tools/fight-on.mjs`, old → new): 200 v 200, 3 seeds: 174 → 168, 398 → 179, 247 → 546 s; close battles can go the other way
  (seeds 2 and 3 did or nearly did). 200 v 156, 3 seeds: 72 → 82, 112 → 100, 111 → 108 s, same winner, value kept within 5 points.
  1,000 v 1,000: 161 → 162 s, kept 26% / 13% → 25% / 11%, compute 12.2 → 11.5 s, replay 13.6 → 13.9 MB. Ships without guns are 0–2 points of
  what is kept: most lose their hub soon after. Not taken, nobody ever runs: 40–80 s longer mostly, the loser keeps 0% instead of 8–19%.

**Summoning units count as weapons (owner, 26 Dec 2026: "My player complained about his ships running away all the horror weapons(inferno,Umbra
etc) should count as weapons so a ship with only horror weapons doesn't count as disarmed and runs it should still hang back as if it has a
huge range")**, **live 26 Dec 2026** (his: "Ok go live with both").
- **Before**: only guns and pods made a ship armed (`armedShip`). A horror-only ship fled, was never a survivor (`readBattle`), and a fleet of
  only those lost in 4 s with every ship whole and written off.
- **Now** (`battle.js`): `sumUnits` (ship → its units' cells), `refit` counts the whole ones (fewer than `SUMMON_BREAK` 40 blocks lost) in
  `mv[MV_SUM]`, which `armedShip` reads. No gun but point defence and not a close-in stance: `mv[MV_HANG]`, `prefRange` = `SUMMON_HOLD` 540 (60% of
  the rift engine's 900), no Front line passes (`lineMoves`), not in the main body close-in ships wait for. Counts on after the creature dies (as
  pods do). Pod-only ships unchanged (22 Dec decision). Designer: `analyzeDesign().armed`, a warning, tooltips, simulator lists.
- **Measured** (`tools/horror-only.mjs`): 8 carriers alone against 17–25 cruisers: 4 s → 94–192 s, still lost (support units are weak alone).
  With 60 cruisers beside them, Front line, mean x (start −420, own side left): before −220 at 45 s then fleeing to −472; now −364 to −387 from 15 s on.
  Generated carriers are slow (7.5) and the enemy hunts them now, so with a beaten fleet they are overrun. Bench 300 v 300 identical (no such ships).

**A battle that crashes the server pauses the game (owner, 26 Dec 2026: "what happens when a battle crashes the server"; offered: fight it
smaller / the side worth more wins / a draw. His: "the server should pause before fighting the battle let all the players and me know with a
message and I can work on making the replay easier to watch then update the game", and players see "that the game is paused, why it's paused
and that I am working on fixing it")**, **live 26 Dec 2026** (his: "Ok go live with both").
- **Before**: a worker that failed was started again every second for ever, the world standing still; the whole process running out of memory
  was restarted by Railway into the same battle (at most 10 times, `railway.json`), then the game stayed down; a stuck battle waited for ever.
- **`server/battleGuard.mjs`** (`data/battle-guard.json`): the battle being fought and which go it is, battles being fought ahead (after a
  crash of the process they are never fought ahead again), the pause, and a hash of the code. `Game.fight` gives 2 goes, the second alone
  (`dropAhead`, heap limit raised to most of the memory: a worker's own default can be far below the machine's), then `holdBattle`: `gameNow()` = the
  moment of the battle, `fighting` stays set so `actDuringBattle` still takes orders that don't change it. Silent for `STUCK_MS` 15 min = crashed.
  New code hash at start, or `retryBattle()` (`/admin`), = one more go, alone. A redeploy in mid-battle doesn't count (`guard.stop()`).
- **Page**: `#paused` bar (`showPaused`), the clock says paused. The error text goes only to `/admin`.
- **Measured, for the options not taken**: 4 battles of 680–800 ships fought with 1/2 and 1/4 of each design's ships: uneven ones keep the
  winner and losses (46% : 7% left → 48% : 8% → 41% : 7%), close ones wobble (7% : 4% → 15% : 10% → 7% : 9%).
- `tools/test-crash.mjs` (in `npm test`, 21 checks, 6 s): error, stuck, process killed, update, admin retry, same result afterwards.

**Designer: Select tool and a second mirror (owner, 26 Dec 2026, passing on a player: "Can ship builder have like a select area tool and copy
paste and rotate duplicate etc large designs are so tedious to make", and "another player wanted a mirror tool for the other axis")**, **live
26 Dec 2026** (his: "Great work, make that live!").
- **Editor** (`src/designer/editor.js`): a selection is a *piece* (`{ x, y, w, h, data, src, home }`): `selectBox` (units whole), `copyPiece`
  (never the hub), `movePiece`, `rotatePiece`, `flipPiece`, `placePiece`, `deletePiece`. The grid changes only in the last two, one undo step
  each. A unit the piece lands on goes whole; blocks that would cover the hub or leave the grid are left out and counted. `mirrorX` is the
  second mirror (the hub's column); `images()` lists where a box goes with the mirrors on and serves paint, stamp, previews and pieces.
  With a mirror on, a piece's true twin (same blocks opposite) moves, copies and goes with it; not a piece with the hub or across the axis.
- **Page** (`src/designer/app.js`, "the Select tool"; `#selbar` in `index.html`): a moved piece floats and the design is untouched until Place,
  a click outside, another tool, or anything in the top row (Save, Test, Build). Esc / Undo gives it up. Any other change to the design
  (`ed.version`) ends the selection. The copied piece sits on the page around the designer (`lsbCopiedPiece`), so it outlives closing the
  designer, not a page reload; nothing goes in localStorage. Pasting leaves out thrusters on defences and cargo on warships. Keys: comma =
  Select, Shift+M = the second mirror. Phones: the buttons take the block list's place while Select is on; both mirrors moved to the row under
  the tools, which stays seven.
- **Fixed on the way**: `setTool` swapped a picked unit for Armour for the Hand tool too, and that jumped back to the Pencil.
- **Checked**: `test-designer` (new block), new `tools/select-check.mjs` (real mouse and finger, 1360 x 800 and 390 x 780), a 980 x 600 hull:
  select 35 ms, place 128 ms, a redraw 32 ms before and 35 with a selection. No battle, server or saved-game change.
- **Chosen without asking, told him**: both mirrors start off (as his 11 Dec rule); the mirror line runs through the hub.

**Saved designs kept on the server (owner, 26 Dec 2026, shown the IndexedDB fix below: "Can't we just have all of a players designs saved on
our server?")**, **live 26 Dec 2026** (his: "Awesome, make it live!"; the entry below went live with it).
- **Server** (new `server/library.mjs`, routes in `server.mjs`): each player's saved designs in `data/designs/p<player>/` (one gzipped
  file a design, named by a hash of its name, and `index.json`), like chat never in the world. `GET /api/library` (list), `GET
  /api/library/<id>` (one design, sent gzipped as stored), `POST /api/library/put {design}` (checked with `decodeDesign`), `POST
  /api/library/delete {name}`; whose they are comes from the session. Safety caps, not game rules: 2,000 designs and 200 MB (stored) a
  player. **Size measured on his game**: all 536 designs in the 25 Dec download are 23.9 million characters as saved and **0.92 MB**
  gzipped; the biggest (850,588 characters) is 24.8 KB. A new game clears them and makes a new `epoch` (seats change hands, as for chat).
- **Browser** (`src/shared/designLibrary.js` `syncWithServer`, started by the online galaxy page once logged in: `startLibrarySync`): the
  browser's own list (the IndexedDB one below) stays what the pages read and write; the galaxy page keeps it in step with the server: at
  login, whenever a design is saved or deleted in any frame, when the page is looked at again, and every 5 minutes. Each design remembers
  the server Library it was handed to (`up`: epoch:player); a design deleted here is noted (`gone`) until the server has deleted it; the
  server remembers deletions too, and **a browser only drops its copy when the server says the design was deleted** (one merely missing
  there, a lost index or a new game, is handed in again). The newer save of a name wins. Lists are changed in one IndexedDB
  transaction (`idbChange`) so the designer frame and the galaxy page can't undo each other.
- **Tested**: new `tools/library-sync.mjs` (the real server, two Chrome profiles): three designs saved the old way on a "computer"
  (one 999 × 626) are on the server after logging in; a "phone" logging in as the same player gets all three whole; one deleted on the
  phone goes from the server and then from the computer; another player sees none; after a new game the browser still has them and
  hands them in again. `tools/library-fill.mjs` now also deletes one in the designer (noted as deleted). `test-server`
  has 10 new checks (283 pass); `npm test` all pass (the server test's "its replay is listed" failed once on timing, passed on rerun).
- **A browser that can't store it (owner, 26 Dec 2026, told that saving could still fail in a private window or on a full device: "It
  shouldn't fail in private windows or with no free disk space because it would save on our server and it would tell them that")**:
  `saveLibrary()` now hands the design to the server itself, at once, from whichever page saved it (the designer frame too), and
  answers `{ ok, local, server, error }`; when the browser refuses a write (or has no IndexedDB) the page carries on with its list in
  memory (`full`, `change()`), and a page opened later gets everything from the server (`syncOnce()`, which the designer now also runs
  when it opens). The designer's message says where it went: "Saved “X” on the game server." / "…on the game server. This browser has no
  room to keep its own copy (or won't store one), so the server's is the only one: it's there whenever you log in." / "…in this browser
  only for now: <why>. It goes to the game server by itself when it can." / "Couldn't save: …" only when neither took it. Tested in
  `tools/library-sync.mjs` with a Chrome profile whose IndexedDB and localStorage refuse everything and one whose database is "full":
  the design is on the server, the message says so, that browser's Library lists everything the server has when the game is opened
  again, and the computer gets it. 14 checks pass.
- **Chosen without asking, told him**: a new game clears the server's copies; the caps; two people sharing one browser share its list
  (as before). The offline hot-seat page and a designer opened on its own keep to the browser.

**Saved designs no longer run out of room (owner, 26 Dec 2026: "My players said they couldnt save some designs when their local storage filled
up")**, **live 26 Dec 2026** (with the entry above).
- **Why**: the saved designs ("Library" in the designers, "Saved" in the Build windows) were one JSON text in the browser's localStorage
  (`lsb.designs.v1`), which a browser caps at about 5 million characters for the whole game. A design is 1.33 characters a cell
  (`encodeDesign`: base64), so a hull the size of an Aegis citadel (999 × 626) is 834,000 characters. Reproduced with the new
  `tools/library-fill.mjs <designer page> [n]` (headless Chrome: two old saves in localStorage, a 999 × 626 hull on the bench, Save
  pressed under 12 names): **the old page saved 5 and refused the 6th** ("Couldn't save: browser storage is unavailable").
- **Fix** (new `src/shared/designLibrary.js`, used by `src/designer/app.js` and `src/galaxy/app.js`): the list lives in the browser's
  IndexedDB (database `lsb-designs`; limited by disk space, not a fixed cap). What localStorage holds is brought over the first time a
  page opens (by name, the newer save winning) and removed from localStorage only once it is safely written, which also frees the room
  the designers' own autosave of the design on the bench needs. `library()` still answers at once (from memory); `saveLibrary()` writes
  and tells the game's other open pages and frames (BroadcastChannel) to read it again, and the galaxy page reads it again when the
  designer closes. Where IndexedDB can't be used (some private windows) it falls back to localStorage as before. The refusal message
  now says what happened and to use Export.
- **Measured** (same test, new page): 12 of 12 saved, the Library lists 14 (the two old ones came over), nothing left in localStorage,
  still 14 after reloading the page. The galaxy page loads with no errors. `npm test` all pass; `npm run build` done.
- Not changed: saved designs are still kept per browser (a phone and a computer each have their own). Keeping them on the server
  instead was offered to him as a later step. Designs a player failed to save before this are not recovered.
- Only tried in Chrome here, not Safari or Firefox.

**A replay of 28,597 ships wouldn't open (owner, 26 Dec 2026, after the Hesennar merchant battle was fought: "The merchant battle didn't take to long
I assume the merchants teleported away, but still my player couldn't load it do you have a fix for that? A simple fix would be to combine ships
but let's not do that yet it would be better to get it working as it is")**, **live 26 Dec 2026** (his: "Great work! make it live").
- **Reproduced**: the first 60 s of that battle fought here from his balance download (`tools/next-battles.mjs … --skip 3 --until 60 --out`):
  the replay itself is small (49 MB raw, 8.5 MB gzipped), so it was never the download. Opened in headless Chrome with the new
  `tools/replay-load.mjs <page> <picture prefix>` (says how long it took to open, the tab's memory, whether the tab crashed, and saves a
  picture of the whole field and one close up): **the old viewer's tab crashed after 13 s, out of memory.**
- **Why** (`src/viewer/model.js`): the viewer gave every ship its own copy of its design's blocks: where each is, its type, unit, gun,
  neighbours and time of death, about 32 bytes a block. 27,455 "Merchant Armored" of 12,804 blocks and the rest are 360 million blocks:
  over 11 GB. Building it also pushed five numbers a block onto a plain list first.
- **Fix: ships share their design's blocks** (`shipTemplate`, `e.tpl`, `model.tpls`): `lx`, `ly`, `type`, `unit`, `gun`, the neighbours
  table, thrusters and rift engines are made once a design and every ship of it points at them. `death` is the one thing a ship can
  need of its own: it shares the design's all-alive one until `applyBlockDeaths` gives it its first lost block (copied then). In this
  replay 91 of 28,597 ships lose a block.
- **Two more things only a fleet this size showed** (`src/viewer/renderer.js`): the far-zoom cells (`lodCells`) were made for each ship
  the first time it was seen from far off (4 bytes a block a ship, per zoom level); undamaged ships now share one set a design, coloured
  once for each side's palette (`lodBuild`, `L.by`). And every shielded ship had its own bubble map and its own texture, and had all
  its blocks counted again every 0.3 s of replay: the first whole-field frame took **60 s** (27,455 shielded merchants). Undamaged ships
  now share their design's map and texture (`shieldMap`, `shieldMapOf`; `shTex` is keyed by the map).
- **Measured** (headless Chrome, software drawing, 1280 × 720): opens in **4 s**, the tab holds **292 MB**; whole field 111 ms a frame
  here, close up 4 ms. An ordinary battle (300 a side, every ship damaged) drawn by the old viewer and the new: the pictures are the same
  pixel for pixel, whole field and close up (only the fps read-out differs). Five minutes of the same battle (232 MB raw, 8,851 wrecks, 302 damaged ships): opens in 10 s, 674 MB. A full 15 minutes of it was not tried (the battle here needs more memory than this machine has to write that replay); by these numbers about 2 GB, fine on a computer, too much for most phones.
- Nothing about battles changed (viewer only). Tests: `npm test` all pass, `npm run build` done. Replay page sent: `Hesennar-28597-ships-first-minute.html` (the battle as fought here from the 25 Dec download, not the server's own).
- Still as it was, and noticeable at this size: each shielded ship in view is its own draw call (27,455 at the whole field), and the
  minimap draws a square a ship every frame. Fine on a real graphics card as far as can be told from here (not measured on one).

**Battles an hour behind: real battles measured and made faster, same results shot for shot (owner, 26 Dec 2026: "battles are taking a long
time to compute were currently 58 min behind with more battles backed up, can you do anything to help?"; he sent the balance download of
25 Dec, 13:18 UTC)**, **live 26 Dec 2026** (his: "Great work, We will go live with that and see how it goes"; `npm test` all passed before the push).
- **Measured on his game, not the bench** (new `tools/next-battles.mjs <balance download | game.json>`: plays the saved world on exactly as
  the server does and fights the battles it reaches; `--list`, `--skip`, `--until`, `--out`; prints a "mark" (sha1 of every ship's place and
  every block's health) so old code and new can be compared exactly; `tools/prof-top.mjs` reads a `node --cpu-prof` profile). The download:
  855 battles, 11.7 h of compute in all, 6.8 h of it on day 8; b26540 2,826 ships 122 min, b28884 2,894 ships (57 mobile Aegis citadels) 102
  min. Hulls are now giant (Aegis citadels 173,250 blocks, =uwu= 201,779, a 399,863-block cube). Due when he wrote: **#0** the siege of
  "to DEMOCRACY!" (5,492 ships, 6.82M blocks, 30 giant defences: the one the game was waiting on), **#3** +21 min pirates (88 ships) against
  Leigh's merchants at Hesennar: **28,597 ships, 360M blocks** (27,455 "Merchant Armored" of 12,804 blocks from 28,508 merchant shipyards,
  possible since the limits went on 25 Dec), **#4** +29 min World Forge, 132 mobile Aegis citadels, 25.7M blocks; #7 +124 min 14,375 ships.
- **#0's first 30 s, old code: 329 ms a tick; `navReach` 36% and `nearestFighter` 17%.** From 60 s it got far worse: 1,281 ms a tick
  60–90 s, 2,028 ms 90–100 s (`navGrow` 49% at 82 s and climbing).
- **Route maps round a side's own defences** (`battle.js` `navField` / `navReach`; the no-fly maps of 23 Nov): a side's map kept the 32
  distance maps last used (`NAV_FIELDS`) and worked any other out from nothing. This battle's ships wanted 244 in its first 30 s and over 500
  every 5 s in the fight (one per goal square and ship size): 2,802 maps made in the first 30 s, 4,483 in the 5 s before 80 s (56 s of
  compute for 5 s of battle). Now, with the rules untouched (`G.recent` is the same 32 in the same order; anything else is "a new map"):
  - a map made on the defences' map as it is now (`G.gen`) has the same answers as a new one, so it is kept (`G.fields`, up to
    `NAV_KEEP_BYTES` 384 MB over a battle's maps, 16-bit distances, `navWiden` to 32 if one ever outgrows them) and handed out in a new
    one's place. `F.vcur` is how far the new one would have grown; `navTurn` puts each of the 32 exactly there before the defences' map
    changes (they then grow on the new map, as ever, so their mixed history is the old code's);
  - the defences' map is only "changed" when a square of it really changed (`navGrid` draws into a second buffer and compares: most lost
    blocks don't free a 9-block square);
  - when it does change, the kept maps outside the 32 are carried over instead of dropped (`navMend`, `navOpen`): defences only lose blocks,
    so squares only open, and each newly open square takes its distance from its neighbours and passes shorter ways on (a decrease-only
    repair; anything final below `F.cur` is corrected, the rest goes in the map's own queue). A map whose starting squares could change
    (`F.sr`, the edge for a goal off the map) is dropped, and all of them if anything closed or the map's box moved;
  - a ship in a square nothing its size fits in asked for a distance that can't exist and the old code grew the whole map (375,000 squares)
    to find out, ~300 times every 5 s: `navReach` now answers at once and `navTurn` grows it to the end only if that map is still one of
    the 32 when the defences' map changes.
- **Guns looking for fighters** (`nearestFighter`, `fighterNear`): every idle gun of a fortress searched its own reach every 0.2–0.4 s: 13.3
  million searches in #0's first 30 s, 1 in 364 finding one. A ship with 8+ guns (`FIGHTER_LOOK_GUNS`) now looks once a tick for the
  nearest enemy fighter to the ship (out to the reach of the gun asking) and each gun whose reach that is beyond skips its search; the
  search itself walks the grid's cells directly instead of making a function per search.
- **Start spots** (`battleSetup.js` `fleetSpots`): placing Hesennar's 28,509 ships took **66 s** (525 million candidate spots, 18,000 a
  ship, 49 million full tests), each time the battle was planned: on the server's own thread when it starts, again for every order a
  player gives while it is fought (`actDuringBattle` plans it again on a copy), and in the look-ahead thread every 15 s. Now the "certainly
  taken" map is drawn for the ships being placed (each run of one size) instead of the fleet's smallest ship (full tests 49M → 0.23M, 66 →
  16 s, every ship in the same place), and the last 6 fleets of 400+ ships are remembered by each ship's size and first spot (`spotMemo`):
  the same battle planned again costs nothing. (A "cells to the nearest free cell" map to skip whole rings is in there too, `findNear`; on
  this fleet it skips little, because thin slivers between boxes stay unmarked. Left as is: it only runs when a search is already costing
  more than it.)
- **Thrusters once a design** (`refit`, `_ti0`): `thrustInfo` for a ship with every block still there is its design's; 27,455 merchant
  ships of one design spent 20 s on it before the first tick. Hesennar's set-up (plan + build the battle): 139 → 61 s.
- **Server**: `WORKER_BYTES` 200 → 600 MB a battle (`game.mjs`), for the route maps kept.
- **Measured, #0** (2 CPUs here, another job running beside each): first 100 s of the battle **1,187 s old, 277 s new**; the same mark
  (`debae5a13df1db8c`: every ship in the same place, every block the same health) from old code and new at 100 s, through 8 changes of the
  defences' map. Ticks at 90–100 s: 2,028 → ~300 ms. Whole battle with the new code: 904 s (the time limit) in 2,146 s here, 237 ms a tick, 2.4 GB, mark `28f0eb5cd72555b3` (the old code was not run to the end: at 2 s a tick and rising it was on course for 5 hours or more here). Hesennar's 28,597-ship battle: same mark after
  3 s (`531303181e6f4712`) with the new start spots and thrusters; its ticks start at 177 ms, memory 3.1 GB at the start. World Forge (#4):
  ~300 ms a tick in its first 60 s, profile flat (fighters 33%, guns 17%, start spots 10%).
- Tests: `tools/test-designer.mjs` passes (it caught the first version of the thruster shortcut trusting `e.alive`, which a test sets blocks'
  health behind; it now counts the live blocks itself). `npm run bench -- 1000`: identical to the old code line for line (218,425 block deaths, 12,261 chunks, 13.61 MB). `test-world`, `test-ahead`, `test-server` pass. `npm run build` done.
- **What is left in #0 with the new code** (whole battle): `refit` 21% (with `thrustInfo` 8%), `markField` 10%, `flood` 9%: a giant hull (140,000–200,000 blocks) is gone over block by block every tick it loses a block. The next thing to make cheaper.
- **Not solved, told him**: Hesennar. Any player can make the server fight 28,000+ big ships every second merchant departure by hiring a few
  pirates, and no tuning makes 360 million blocks quick. His decision what to do about battles that size: offered leave it / cap the merchant ships that fight / fight a scaled-down sample / limit merchant shipyards; he chose to go live and see how it goes first.

**Vassals (owner, 25 Dec 2026: "i want an option that's like conquering but so the other players can still have fun: the vassal diplomatic option… both players have to agree… once this is done it can't be undone unless the player that owns
the vassal dies then their vassals are free. vassals have the same diplomatic relations as their lord… vassals can no longer use pirate fleets against their lord or any of their lords allies any planets they take go to their lord. there should
be several warnings and a explanation when agreeing to become a vassal")**, **live 25 Dec 2026** (his: "Great work, Make it live").
- Asked first, his answers: vassals share the lord's win; a vassal's own old world won back goes to the lord too; a lord who becomes a vassal hands their vassals to the new lord; credits to the lord's enemies are blocked.
- Changed before going live (owner, same evening: "lords should still be able to declare war on a vassal this would also free the vassal. a player can also ask to become a vassal which will give the same warbing. The warning should be a text box
  saying all that's going to happen and the player types understood. Accepting a vassal from the lords side or asking another player to become their vassal does not need a warning"): `dropRelation` to war on your own vassal frees them;
  `askVassal(…, serve)` offers yourself (crossing offers agree at once); the three-step warning became one box. A Purist lord may purge a vassal's species again (it declares war, so it frees them).
- Mine: the vassal keeps the worlds they hold; freed vassals keep the relations they have at that moment; bots can't be asked; the lord's own pirates are not restricted; a purge that would declare war is
  refused for a vassal (their lord's species and fellow vassals' too), and purging a vassal's species is war with the lord.
- Code: `src/world/vassals.js` (rules, lookups; `world.vassals`, `world.vassalAsks`, defaults in `upgradeWorld`); `world.js` diplomacy section: `askVassal`, `acceptVassal`, `declineVassal`, `followLords` (copies the lord's relations into
  `world.relations` after every change, so nothing else had to change), `vassalBound`, `vassalEnds` (from `checkPlayers`); `capture(…taker…)` gives the world to the lord, `capture.via` = the vassal, who is credited with taking it. Pirates:
  `piratesBarred`, `battleBarred`; orders already given are called off by `tidyPirates`. Server actions `vassalAsk`, `vassalAccept` (`sure: true` from whoever becomes the vassal), `vassalDecline`. Page: Diplomacy window, `#vassal` (one box with everything that happens and
  changes, type UNDERSTOOD).
- Checked: all of `npm test`; clicked through at 1360x850 and 390x844. Battles untouched, so no replay. Patch note `2026-12-25-vassals`.

**Liberation Front wording (owner, 25 Dec 2026: "The liberation front explainer makes it seem like they can't declare war where it meant that rebellions on friendly planets doesn't declare war can you fix this")**, **live 25 Dec 2026**
(his: "go live thankyou"). "Never declares war" replaced in the government card (`GOVS`, `src/world/government.js`) and the governments lesson (`src/galaxy/tutorial.js`): taking up arms on an ally's world doesn't start a war with them; you can still declare
war on anyone. Words only, no rule changed.

**Designers: finding a block that isn't joined to the ship (owner, 25 Dec 2026: "One of my players was complaining they couldn't build their ship because of a red block(not connected to the ship) and couldn't find it could you
fix this for all the designers?")**, **live 25 Dec 2026** (his: "Great work, Make it live").
- Why: a loose block only had a faint red tint on its own square; Fit zooms out to include it, so on the 1024 x 640 grid it was under a pixel; Checks said how many, not where.
- New `src/designer/problems.js` `problemSpots` (each clump of loose blocks, each broken unit; if most blocks are loose the hub is what's out of place: it is shown and Remove is not offered). `designer/app.js`: `syncProblems` (bar
  `#fixbar`: Show me, Remove), `drawProblems` (rings when small on screen, an arrow at the edge when none is in view), red dots on the overview. `ShipEditor.removeCells` is one undo step. One page serves every designer. Phone messages moved below the Stats button.
- Checked: test-designer (spots, removal, undo, hub cut off), screenshots at 1360 x 800 and 390 x 780. No battle or saved-game change.

**Cargo or citizens, measured, nothing changed (owner, 25 Dec 2026: "my player says citizens eventually are more profitable than trade even though i designed trade to be more profitable is this correct?"; "all tests should be reinvesting
tests")**: `tools/trade-vs-citizens.mjs` (`--real 7` plays it on the real rules). Everything reinvested from 100,000 cr, no pirates, cr/h on day 7: 5 worlds at 1,300 a hold: cargo 37.4M, vat ships 3.4M; 3 worlds at 300: cargo 67k, vat ships
1.07M; domes 408k. Cargo beats vat ships from about 600 a hold on 3 worlds, 850 on 5, 1,450 on 8 (Purist 750 / 1,100 / 1,900, Liberation 850 / 1,300 / 2,300). Typical best route pays 500 / 2,100 / 4,400. Advised: leave the numbers.

**Admiral designs: a ship for every level, two levels ahead (owner, 25 Dec 2026, after his admiral reached level 9 still flying a level 8 ship: "this is probably a
problem for all my players i think it requires a new button admiral designs. allowing to change the default design for every level of admiral they have and 2
additional levels")**, **live 25 Dec 2026** (shown to him first; his: "great work, make it live!"). Asked whether setting a design should also replace hand-made ships at that level (or a "Use it for all of them" button): not answered, so they stay.
- Before: a default for a level (15 Dec) could only be set from an admiral already at that level, so nobody could prepare the next one.
- New top button and window (`#lvl`, `renderLevels` in `galaxy/app.js`): every level from 1 (new admirals start there; mine, he said "every level they have") to the best
  admiral's + `LEVELS_AHEAD` 2. Design / Change opens the designer (`designerMode` 'level'; the designer gets mode 'flagship' + `forLevel`), starting from that level's
  design, else the best one below it, else the ready-made ship.
- `setLevelDesign` / `topDesignLevel` in `world.js`, server action `levelDesign`; stored in the same `world.flagshipDefaults`, so no save change. The 15 Dec rule is kept:
  ready-made and default ships of that level change, hand-made ones stay (the window says how many). `flagshipDesign` = the checks shared with `setFlagship`.
- A design planned for a level to come is hidden from other players' designer and simulator until flown (`designerInfo`); admirals' ships could never be hired as pirates.
- Checked: `npm test`; clicked through at 1400x850 and 390x844. Battles untouched, no replay. Patch note `2026-12-25-admiral-designs`.
- Same day, not a game change: his "broadside level 9" ship (154 Umbra mirrors, 2,553,970 cr), sent as a file.
**Shipyards of one design are one stack (owner, 25 Dec 2026: "Can you stack multiple shipyards of the same design to save on resources?")**, **live 25 Dec 2026** (his: "Great work,make it live!").
- New `src/world/yards.js`: a record in `planet.yards` / `planet.myards` has a count `n` (absent = 1); `list` is each, `paid` and `built` are totals. `stackYards` joins records with the same design, list price and
  build moment that aren't being changed or sold (after every buy and change, and once in `upgradeWorld` for older saves); `splitYard` takes one out for "Edit one". Every reader counts with `yardN` / `countYards`
  (world, trade, pirates, autoBuild, stats, balance, the page, tools/sim-*). Lost: each yard's own built / paid history inside a stack.
- **One way**: code from before this would read a stack of 12,205 as one shipyard, so never roll the server back past it without splitting the stacks first.
- Measured on his save of 25 Dec: 14,001 records -> 539 (1,088 shipyards and 12,913 merchant shipyards, unchanged), save 24.0 -> 22.7 MB; the extreme case below 72 -> 22.9 MB. Old and new code played that save forward 24 game
  hours side by side with stand-in battles (5,220 events, 75 battles): credits, ships, fleets, trips, shipyards built and paid all identical.
- The page: a design's box shows the stack; opened, "Edit one" (a stack) or "Edit". In patch note `2026-12-25-build-limits`.

**Order and auto build limits raised to 1,000,000 (owner, 25 Dec 2026: "my players wanted the auot build limit moved from 100 every 10 minutes to 1000000 … I understand this will
let lil yuana and Leigh build and absurd amount of things but that's fine I want the game to have no limits(as much as possible)")**, **live 25 Dec 2026** (his: "Great work,make it live!").
- `MAX_SHIPYARD_ORDER`, `MAX_BUILDING_ORDER` (100), `MAX_DEFENSE_ORDER`, `MAX_PIRATE_HIRE` (1,000), `MAX_AUTO_NUMBER` (100,000) -> 1,000,000; so by-hand orders too (same checks). In autoBuild.js `MAX_AUTO_DOMES`
  (500) and the 5,000 turns a check (`MAX_AUTO_TURNS`) -> 1,000,000. `MAX_AUTO_RULES` stays 100.
- `buildShipyard` / `buildMerchantYard` no longer spread the new yards into push (overflow past ~100k); `buildShipyard` and the page's `yardsQuote` price the design once, not once a yard, and too dear an order is refused first.
- Measured on his save of 25 Dec (copy): one check for everyone 0.6 s; Leigh (768M cr, "Merchant Armored" yards at 679,005) 12,205 -> 13,335 merchant shipyards at Hesennar, 767M spent, save 24.0 -> 24.1 MB.
  Worst case, all his credits on the cheapest merchant yard anyone has (1,374 cr): 558,908 yards, 0.2 s, but the save 72 MB and that world 49 MB (1.6 MB zipped) each time it's sent: a yard is one record (since fixed: stacks, above).
  Vats / domes, no limit: 0.1 s, no growth (they're counts). Not measured: a battle with hundreds of thousands of ships or defences (the out-of-memory loose end in CLAUDE.md).
- `tools/test-world.mjs`: 150,000 shipyards in one check. Patch note `2026-12-25-build-limits`.

**Horrors carried off the map by wrecks (owner, 25 Dec 2026, replay page b28884 World Forge: "it said that leigh lost this battle but he shouldn't of. it
went to time which is why he lost but i should of been well and truly defeated by then")**, **live 25 Dec 2026** (shown to him first; his: "Just the horror fix is fine": World Forge itself stays his, no one-off change).
- The battle: Leigh 495 ships (107M cr, 57 Aegis with rifts) v Flamesoldier 2,399 (27M). Flamesoldier had 20 ships at 300 s, his last fortress fell at 408 s, 3 broken
  runners after 510 s. 1,855 horrors came through; the last ones near the fleets died about 610 s, nobody fired from 630 to 840 s, 2 horrors were left at the 15-minute
  limit, so by the 8 Dec rule (all horrors must be killed) nobody took the world and Leigh was "beaten off" with 189 ships.
- Why: the last three horrors sat in hollows of big flying pieces of Aegis (277x235, 238x138, 404x192 cells) and were pushed along at exactly the wrecks' speeds, 60.8 / 39.5 /
  47.7 (a horror's own speed is 20, `HORROR_SHOVE` allows 3x; ships top out at 33), past 16,384 blocks, where a replay's positions stop. One was carried for 331+ s. In the whole battle 415 of 1,855
  were carried over 5 s, 85 over 10 s, 16 over 20 s. `creatureFree` (21 Dec) didn't count: the hollow was open to the outside, the horror just couldn't outfly it.
- Fix (`battle.js`): `creatureDrop(i)`, once a second for every creature: moving faster than 1.2x its own speed, at a wreck that flies faster than the creature can, `CREATURE_CARRY.s` = 10 s in a
  row (`Fi.cr`, a fighter array) -> it comes out behind the wreck's outline with its arrival flash, the jump recorded at one tick. `CREATURE_CARRY.on` = false: the old way. The win rule is unchanged.
- Measured with the new `tools/refight-from.mjs` (fights a replay on from a moment part way through, big wrecks included): World Forge from 330 s, old beside new:
  904 s, time, 2 horrors left (41,000 blocks out), just as in the game -> 774 s, every horror destroyed, Leigh wins with 226 ships. 26 horrors dropped 28 times, 221 drops of Auroras (some of those are `creatureFree`), jumps 214 blocks at the median.
  `npm run bench -- 1000`: identical shot for shot (160.5 s, 141 v 55, 218,425 block deaths, 13.61 MB).
- Replays sent: `World-Forge-BEFORE.html` / `World-Forge-AFTER.html` (from 330 s, one ship in 5, wrecks of 1,500+ blocks: 904 s with 1 horror left -> 503 s, all destroyed).
- Patch note `2026-12-25-horrors-carried-off`.

**Ship speeds and the slowest ship on fleets (owner, 24 Dec 2026: "one of my players is confused as to which ship is slowing down his fleet can
you add which ship is the slowest ship of a fleet and also show ship speeds on fleets not just at planets")**, **live 24 Dec 2026** (shown to him first; his: "Awesome! Make it live!").
- `src/galaxy/app.js` only: `slowestOf` / `slowestRow`. The fleet panel's ship table has a Speed column and a "slowest" tag; a "Slowest ship" line
  (its speed, and the fleet's without it) on the fleet panel, both admiral sections of a world, and Fleet and admirals. The admiral's ship counts.
- Also fixed: the fleet panel showed `f.speed`, which is the ships' speed × `TRAVEL_SCALE` (1/3), so a fleet of 33s said 11. Shown ÷ that now; no
  travel change. Checked on the 83 fleets of his save: 80 match their slowest ship; 2 set off
  before their admiral levelled up into a new ship (the panel says so), 1 retreats through normal space, where `f.speed` is boosted (`fleetSpeedText`).
- Patch note `2026-12-24-slowest-ship`.

**The Pirates window says when no merchants are sailing (owner, 24 Dec 2026: "One of my players can't raid a particular planet with pirates
anymore"; the player: "My pirate fleets 28 and 29 are both assigned to turducken 5 but neither has left")**, **live 24 Dec 2026** (shown to him first; his: "Awesome! Make it live!").
- Not a raid bug: in the save of 24 Dec 15:22 Sydney, Ciggith had 17 merchant worlds and only one route (TURDUCKEN X). The other 16 stopped
  about 21:30 on 23 Dec, just after a wave of raids; all other players' routes were there. Code only drops a route when its owner deletes it or the
  world is captured (which destroys the shipyards too). 16 of Leigh's 20 waiting fleets were at such worlds.
- The fault: the window went on counting down to a departure (`mnext` runs on without a route). New `notSailing(world, planet)` in pirates.js (same
  test as `planAmbush`) gives the reason; `pirateOrderText0` shows it and the list marks those worlds. No rule changed.
- Checked: `tools/test-world.mjs`, and the window with his real save. Patch note `2026-12-24-pirates-not-sailing`.

**Pirates go for the armed merchants first (owner, 23 Dec 2026, replay page b18690 Hesisvex IV: "this battle says the merchant ships got away but the pirates won so they shouldn't have got away"; asked whether to change the win rule: "the rule is fine but how did the armed merchant live? thats the issue")**. **LIVE 24 Dec 2026, ~1 am Sydney (owner: "Great work,make it live").**
- The battle: 100 unarmed cargo merchants + 10 armed escorts (5×39, 32 lasers) vs the Astral Maggot Dreadnought + 20 Myuk destroyers. 9 escorts dead by 205 s; no cargo ship
  was ever destroyed (93 jumped away, 7 still running). The 10th escort (27 lasers left) lived to the 15-minute limit (904 s), so by the 18 Dec rule the merchants kept
  everything (101 of 110 "made it", 228,160 cr).
- Why it lived: **every design in the battle is at the top speed cap** (`moveStats`: 22 × 1.5 = 33), and `pickTargets` / `pickGoal` treated an unarmed merchant as a full
  target (`armedShip(o) || o.cargo`), nearest first. After the first clash every pirate was behind an unarmed runner it could never catch (the gaps stayed ~750–1,100 for 600 s,
  just inside gun reach so the runner never jumped away either, and "still flying in" kept the stall rule off), and no pirate had the armed merchant as a target; it trailed a
  pirate at the same speed. Re-fought 3 times with the old code (`tools/refight.mjs … --merchants 0`): all three ran to 904 s; seed 3 ended the same way (1 armed left, nobody hunting it).
- Fix (`src/sim/battle.js`): `this.guns[t]` = ships of a side that can still shoot (counted in `teamStats`, only in battles with merchant ships). While a merchant side has
  any, its unarmed merchants are treated like disarmed hulks in `pickTargets` (shot within 150, never chased) and are no goal in `pickGoal`; when the random sample finds
  nobody, every enemy is looked at for an armed merchant. No armed merchant left: unarmed ones are targets as before. The win rule (`ambushEnds`) is unchanged.
  Battles without merchant ships can't change (every new test starts with `o.cargo` / `hasCargo`); `npm run bench -- 1000` old and new side by side: identical
  (218,425 block deaths, 12,261 debris chunks, 13.61 MB). `npm test` passed.
- Measured (same battle re-fought, seeds 1 / 2 / 3): before 904 / 904 / 904 s (time limit), merchants destroyed 13 / 11 / 9, armed left 0 / 0 / 1; after **89 / 99 / 92 s**
  (ended "destroyed"), all 10 escorts destroyed, all 100 cargo ships jumped away, pirates left 14 / 15 / 11 of 21: pirates take the cargo every time. Side effect: pirates
  shoot fewer cargo ships while escorts live (they were destroying 0–3 of 100 here anyway).
- `tools/refight.mjs --merchants <side>` (new): flags that side's ships as merchant ships and prints how they ended. Test in `tools/test-world.mjs` (fails on the old code).
  Patch note `2026-12-24-pirates-armed-first`. Replay page sent: `Hesisvex-IV-refought-pirates-go-for-armed-first.html` (seed 3; the real seed isn't in a replay).
- Loose end, not changed: a merchant fleet with **no** armed ship (or once the last one is dead) can still be trailed at the speed cap until the 15-minute limit; the result is
  right (runners don't save the cargo) but the replay is mostly a chase. Offered to the owner.

**Beaten pirates can go back to the same trade route (owner, 23 Dec 2026: "one of my players wants to keep attacking a enemy trade route even
though his pirate fleet is wiped out and loses. Can you make that a tickable option when autofilling a pirate fleet that once the fleet is
rebuilt it will attack the same target again as most players would not want it to work that way")**, **live 23 Dec 2026** (shown to him first; his: "Good job,Make it live").
- A tick box on a fleet with Auto replenish on (Pirates window), **off by default**: `again: true` on its `'pir'` auto-build
  (`setAutoPirateAgain`, server action `autoPirateAgain { fleet, on }`). A fleet beaten in an ambush remembers `F.beaten = { planet, owner }`
  (`ambushEnds`); `sendPiratesBack` (pirates.js, after each auto build check) orders it there again once it is at full strength.
- Defaults I chose and told him: only at full strength (designs that can't be hired any more aren't waited for); the usual 2 h 50 min rest
  still counts; any new order or Recall cancels it; not if the merchant shipyards are gone or the world has another holder (`tidyPirates`);
  merchant routes only (a siege battle is over once fought). Nothing goes in the log (pirates stay anonymous).
- Saves: both fields missing = off, so the running game needs no upgrade; fleets beaten before this have nothing to go back to.
- Checked: `tools/test-world.mjs` (new checks), `test-server` (stopped once with an error not looked into, then 4 clean runs), `test-sync`, the
  hot-seat page clicked through at phone size and seen at computer size. No battle code changed. Patch note `2026-12-23-pirates-go-back`.

**Horror pod bursts down a third (owner, 23 Dec 2026, on the Pyrorvex III replay b17395: "we just had a massive battle in our game but I think
horrors overperformed a simple nerf to projectile count should work but how much?")**, **live 23 Dec 2026** (owner: "Make them 160/80 live on main"; my recommendation; the
number confirmed by him).
- `blocks.js`: `HORROR_POD.count` 240 → **160**, `HORROR_DEATH.count` 120 → **80** (before 19 Dec: 120 / 60). Bolts, health, price unchanged. The
  death burst is also that of horrors a rift engine lets out. Patch note `2026-12-23-smaller-horror-bursts`.
- The battle: he attacked with 31.5M cr of ships, AlexanderTehAverage held with 13.6M (full block price) and 600 pods (900k cr), 598 burst.
- New tool `tools/horror-share.mjs`: fights a replay page again with given burst counts, credits of blocks destroyed by source. Pyrorvex III,
  seed 1 (no admiral bonuses), at 240/120, 160/80, 120/60. Horrors' (bursts + bolts) damage to the attacker: 3.74M / 3.15M / 2.42M cr = 24 / 20 /
  15% of his losses, 4.2 / 3.5 / 2.7 × the pods' price; to their own side 0.51M / 0.41M / 0.30M. Bolts alone about 1M each time. Defender's
  value still armed at the end 6.9M / 5.7M / 5.4M, attacker's 3.4M / 2.6M / 2.0M (rout): **the defender wins every time**, and the attacker's
  total losses hardly move (15.3 / 15.9 / 15.7M): flak takes what the bursts don't.
- Also seen (nothing changed): the defender's flak destroyed 4.8M for 1.06M cr of flak (4.5×). The attacker's 462 Inferno gates cost 5.3M and
  destroyed 0.54M (0.1×).
- Pod cannon ships vs the mixed fleet, mean of seeds 1-5, 240 / 160 / 120: outvalued 0.4:1 −0.35 / −0.57 / −0.68; even −0.01 / −0.05 / +0.02;
  outvaluing 2.5:1 +0.68 / +0.84 / +0.81. Replays sent: `pods-small-before-240` / `-after-160`, `Pyrorvex-refight-160`.

**DON'T USE: admirals' ships in the designer's Start from menu (23 Dec 2026).** **Built, never live, taken out again** (owner: "this fix
wouldn't help him after all so don't worry about it mark it as don't use").
- A player asked: "Can you make an update so i can see my admiral ships in use on the designer". Built as a "Your admirals' ships" group in
  Start from (commit ec48a91 on `v3-dev`, reverted by the commit after it; code, patch note and pages all back as they were).
- What he really wanted: he had a great design on a level 4 admiral, who reached level 6 before he set it as the default for all of them.
- Found while checking, nothing changed: a level-up only replaces a hand-made ship if the player has a default for the new level
  (`grantAdmiral`); otherwise the admiral keeps flying it. The world never deletes a design, so a replaced one is still in
  `world.designs`, but the designer can't open it. "Use as default" only sets the admiral's level now, so an old level's default is
  set from an admiral of that level.

**Won, but someone else got the world: no longer sent home as beaten (owner, 23 Dec 2026: "how come goo's fleet is retreating after they
won the battle for Orura?", then "goo didn't lose the 3 way battle earlier though?").** **Live 23 Dec 2026** (owner: "good job, go live"; all tests passed, `v3-dev` fast-forwarded onto `main`).
- Found in his balance data (22 Dec export): Goo (382 ships) and Lil Juana (1,114), trading, not allied, beat Eni (942) at Tararvex II
  (b16510, 06:37 Sydney). Juana had started the siege, so she got the world; Goo's 174 ships had destroyed 4.8M of Eni's 5.5M and were
  still on the field, but `siegeEnds` sent every fleet not allied with the winner through `fallBack` = "beaten, all the way home".
  On the way they stopped at Orura (under siege), won there too (b16911) and flew on home (the 18 Dec rule), leaving Orura empty.
- His decision (offered two changes): **yes** to "Won, but someone else got the world: the fleet isn't marked as beaten. It flies to the
  nearest friendly world and the admiral decides afresh from there. The status would say something like 'Won the battle, but the world
  went to Lil Juana'". **No** to ending a retreat when the fleet wins a battle on its way home: "this works as intended don't change".
- Changed: `wonElsewhere` (`src/world/world.js`, called in `siegeEnds`) for a fleet still holding the field (not routed) and not at war
  with whoever got the world: flies to the nearest friendly world (a lane neighbour, else through normal space), `retreat: false`, no
  white flag, order kept, no "Come home" mark; `fleet.won` = who got the world. Never turned back in flight (`turnBackLate`,
  `settleSwap`): the world behind it is someone else's. No ships left = home for new ones ('alone'). A fleet that broke, or is at war
  with the new holder, goes home as before; allies of the new holder stay as before. Status reason `won-elsewhere` (`admiralReport`,
  `admiralStatus`): tag "Battle won". Battle report: "174 of Goo's ships won too and flew on". Balance journal: `what: 'won'`.
- Checked: the outcome of b16510 put back into his saved world: Goo's fleet flies to Kaliska IV (1.0 h) and is free to decide there.
  Tests in `test-world`; world, sync, storage, ahead, orders and server tests pass. No replay page: nothing in the battles changed.
  Saved game: nothing to convert; fleets already flying home keep going.

**Ships squeezed through an Aegis's walls; its fighters circling its corners (owner, 22 Dec 2026: "a ship moved through walls to get
inside the aegis just after 2 minutes. fighters seemed to swarm in circles at the corners of the aegis's instead of attacking"; replay
Battle of Xanisra Major b15464, 655 ships, 904 s to the time limit: 4 Aegis Star Citadel III + 60 corvette defences against 591 ships).**
**Live 22 Dec 2026** (owner: "Sounds good make it live"; full `npm test` passed, `v3-dev` fast-forwarded onto `main`). Nothing asked (two fixes; no rule of his changed).
- Found in his replay (the ships' tracks against the fortress's live blocks): ~50 "Machine gun rogue" flankers (11×17) crowded into
  the angle between two arms of one Aegis, circling it as flankers do. From 125.6 s on 28 of them ended up in the closed-in spaces
  inside the arms. Cause: a wall pushes a ship back 2 blocks a tick at most while every neighbour in the crowd adds its own shove, so
  a ship's middle went into the wall, and from there "the short way out" (`tileOverlap`, 1 Dec) was the far side or a closed-in space.
- Fighters: the Aegis's own (12,009 launched in the battle) sat in knots at the corners of its grid. Cause (`fighterDetour`, 14 Dec): at
  a corner from which the fortress was still in the way it was sent to the next corner, and 8 blocks on, back to the first ("the
  corner that makes the way shortest" always being the one right behind it). It shows whenever the mark is straight ahead of the
  fortress and the fighter comes from a back bay, which with fortresses side by side is nearly always.
- Changed (`src/sim/battle.js`, switch `HULLS = { wall, round }`, both on; off = the old rule, for measuring):
  - `keepOut` / `wallOn` / `onBlocks`, called at the end of `move()`: the middle of a ship's box of live blocks never goes onto a
    square (TILE) of a fortress's or giant ship's hull that holds blocks, nor right across one, nor cornerwise between two (a wall
    shot down to squares touching at corners). The step, turn included, is cut to the part along one of the hull's two directions
    that stays clear (it slides along the wall) and the speed into the wall is lost. `collide` lists the big hulls near (`_walls`).
    Not for wrecks, and a ship already in a wall when its step began (a giant sailed onto it) still takes the short way out.
  - `buildTileDist`: the open-distance map (`odist`, the short way out of a wall) no longer counts closed-in spaces as open.
  - `fighterDetour`: the corners in order (the way on from each corner round the box, then the corner it can fly straight to with the
    shortest way in all), and for a mark in among the hull's arms or within DETOUR_M of its grid `markField` / `markWay`: steps over
    open squares (plus a margin of 8 squares round the grid) to the mark's square, one map shared by marks within 4 squares for 2 s,
    at most 96 kept (Uint16, ~70 KB each for an Aegis III). Own side's and allies' hulls only, as before.
- Measured with the new `tools/wall-audit.mjs` (re-fights a replay page; `--old` for the live rules), Xanisra Major, 300 s, seed 1, old
  → new: ship-seconds with the middle in a fortress wall 2,127 → 1; ships shut inside a fortress 18 (the first at 128 s) → 0;
  the Aegis's fighters' time within 45 blocks of a corner of their own fortress 59.9% → 3.0%, within gun range of what they're after
  1.7% → 5.9%; survivors 9 : 289 → 20 : 278 (the fortress's fighters now fight). Small ships with their middle in one of their own
  side's moving giants (the Beetle Leviathans sail onto them): 465 → 226 ship-seconds, left as it is. Compute 102 s → 101 s side by
  side; bench 1,000 vs 1,000 identical shot for shot (no big hulls in it), 20.5 s old / 19.4 s new side by side.
- Test in `tools/test-designer.mjs` (a ship shoved 8 blocks a tick into an Aegis II wall never has its middle in it; a fighter 12
  blocks past a back corner flies on to the next; both fail with `HULLS` off). `npm run build` done; full `npm test` passed before going live. Patch note
  `2026-12-22-solid-walls`. Replays sent: `xanisra-major-before.html` / `xanisra-major-after.html` (the first 300 s re-fought).
- Seen and left alone: the flankers still crowd into the angle between the arms and circle there (that is the Flanker stance at a
  star-shaped hull; his to decide).

**Ships with only horror pods: investigated, a change built and NOT kept (owner, 22 Dec 2026: "ships with only horrors pods as there
weapons should charge at the enemy so the horror pod range should be a close range weapon even though it doesn't attack. That may be how
it already works… (He said ships with only horrors pods don't move towards the enemy as fast as they should)"; after the numbers: "Ah
that's fine the horror pods are already very strong at the moment would not want to make them stronger")**. Nothing changed in the game.
- Found: the range was not the cause. A ship with no gun already has a point-blank stance distance in every stance (`refit`: no
  weapon → 60, so Front line 27, Artillery / Skirmisher 36, Charge / Flanker / Raider hull + 14), and in Front line, Artillery and
  Skirmisher pod-only ships already close at 100% of top speed.
- The cause of what the player saw: in a close-in stance (Charge, Flanker, Raider) a pod-only ship keeps station just ahead of its
  own main body until that is about to open fire, like every close-in ship (`laneIn`, the 14 Dec "go in with the main body" rule):
  with a slower main body it comes in at the body's speed (for up to 60 s).
- Built and measured, then reverted (commit bae452b on `v3-dev`, reverted; never on `main`): `POD_RUSH`, pod-only ships never keep
  station and are not counted in the main body. 8 pod-only cruisers (top speed 15) ahead of 16 Artillery titans (top speed 10)
  against 24 gun cruisers, 4 seeds, old beside new: speed on the way in Charge 71% → 97% of top, Flanker 80% → 97%, Raider 63% →
  96%; half of them within 150 of an enemy hull at Charge 60 → 54 s, Flanker 89 → 55 s, Raider 61 → 55 s; pods burst within 250 of
  an enemy Charge 10 → 19, Flanker 15 → 17, Raider 13 → 19. That is pods made stronger, which he does not want. The measuring tool
  (`tools/pod-charge.mjs`) and the code are in that commit if it is ever wanted again.
- For a player who wants pod-only ships to go straight in today: give them the Front line, Artillery or Skirmisher stance.

**Long-range ships keep their distance when only horrors are left (owner, 22 Dec 2026: "One of my players also noticed that long range
ships fight normally but then when only horrors are left to fight they charge either at the horrors or maybe the center of the field he
told me both in seperate messages")**, **live 22 Dec 2026** (replay pages sent first; his: "you can make the other 2 changes live").
- Why (both of the player's messages were right): `think()` only ever picks SHIPS as targets, and every stance rule in `move()`
  (close to the distance and hold, back off, kite) needs a ship target. With no enemy ship left `move()` aimed at `horX / horY`, the
  middle of all live horrors (8 Dec 2026, so battles would end), with no target: so no stance rule ran and every ship flew at full
  speed into that point. Horrors bunched together: the ships charge the horrors. Horrors spread out chasing ships: their middle is
  empty space near the centre of the field.
- Change (`src/sim/battle.js`): `teamStats` keeps every live horror's position (`hPos`, `hCnt`); in `move()` a ship that is not
  close-in (Artillery, Skirmisher, Front line) with only horrors left takes the horror NEAREST to it as its reference (looked up
  every `SPACING_EVERY` ticks, kept in the ship's `mv` array: `MV_HX`, `MV_HY`, `MV_HT`; `MV_N` 14 → 17, no new entity field) and
  runs its ordinary stance rule against that point (`hor`). Switch `HORROR_STAND = { on }` (off = the old rule, for measuring).
- Tried and not kept: the same for Charge / Flanker / Raider. Going for the nearest horror one by one lost them far more ships
  (Charge 68% → 98% of credits lost, Flanker / Raider 68% → 92%; stopping beside it 68% → 81%), so close-in stances keep the old
  rule (passes through the horrors' middle) exactly. Holding without backing off was worse than with (Artillery 29% against 18%).
- Measured (`tools/horror-range.mjs`, new: a generated fleet in one stance against horrors holding the world, old rule beside new;
  24 ships against 8 horrors, 6 seeds; every horror killed in every run): ships lost Artillery 93 → 36 of 144 (68% → 19% of
  credits), Skirmisher 93 → 10 (68% → 11%), Front line 93 → 63 (68% → 36%); time inside the horrors' reach of 120: Artillery
  48% → 16%, Skirmisher 48% → 3%, Front line 60% → 43%; usual distance to the nearest horror, Artillery 120 → 239 (stance 420:
  horrors keep coming at them). Charge and Flanker identical in both. 60 Artillery against 20 horrors (4 seeds): 211 → 103 of 240
  lost, horrors killed 76 → 80 of 80. Equal credits (24 against 22 horrors): the fleet still loses (97% → 83% of credits lost).
- Told to him: this makes leftover horrors, and worlds the horrors hold, clearly cheaper to clear for long-range fleets.
- Battles without that phase are unchanged shot for shot (`npm run bench -- 1000`, old beside new: 160.5 s, survivors 141 vs 55,
  218,425 block deaths, 13.61 MB in both). `tools/test-designer.mjs`: Artillery inside the horrors' reach 82% → 23% of the time,
  Charge identical. Replay pages sent: `horrors-left-before.html` / `horrors-left-after.html` (24 Artillery ships, 10 enemy
  frigates first, 8 horrors, seed 2: 13 → 7 ships lost). Patch note `2026-12-22-horrors-left`.

**Auto build replenishes pirate fleets (owner, 22 Dec 2026: "Can you add replenish priate fleet to auto build")**, **live 22 Dec 2026** (shown to him first; his: "That's perfect").
- A new kind of auto-build in `world.autob[pid].rules`: `{ id, kind: 'pir', fleet, ships: { designId: n } }` = the fleet's full
  strength. `setAutoPirate(world, pid, fleetId)` (autoBuild.js) takes the fleet as it is at that moment (an empty fleet is refused:
  hire the ships first); called again it re-takes it (the Pirates window's "Set to what it has now"). `autoPirateGrew` (called from
  `hirePirates` and `mergePirates` in pirates.js) raises the full strength when more ships are hired by hand or merged in;
  `autoPirateGone` drops the auto-build when its fleet is merged away or disbanded. Stop = the ordinary `removeAutoRule`.
- In a check it is one more turn-taker under the standing rule (one ship a turn, credits saved for whoever's turn it is, the
  keep-back amount respected): the design furthest under its number (by share) first, hired with the ordinary `hirePirates` (same
  price, Pirates research, spending stats). At most `MAX_PIRATE_HIRE` a check. A fleet wiped out is hired again whole.
- Defaults I chose and told him: full strength = what the fleet had when switched on (no numbers to type); replenishing does not
  wait for the fleet's rest; a beaten fleet still comes back with no orders (the existing rule), so the new ships wait for the
  player to send it out again.
- Anonymity kept: hires never go in the log (as by hand); only the player's own Auto build window says what was hired (`last`).
- Server: action `autoPirate { fleet }`. Page: an **Auto replenish** button on every fleet in the Pirates window (on: the full
  strength, how many it has now, Set to what it has now, Stop replenishing); the Auto build window lists it with a Stop button.
- Checked: `tools/test-world.mjs` (14 new checks: turns by share, full and no further, hired by hand raises it, wiped out, merge,
  re-set, empty refused, disband, nothing in the log), `tools/test-server.mjs`, the hot-seat page at computer and phone size.
  Patch note `2026-12-22-auto-replenish`.

**World names in admirals' orders are links (owner, 22 Dec 2026: "my player was asking if planets on admirals orders like defend planet 1
be highlighted and clickable which takes you straight to that planet once that's done make both live")**, **live 22 Dec 2026** (with Auto build).
- `wlink(id)` in `galaxy/app.js`: the world's name as a `button.wlink` (azure, dotted underline; `index.html`) with `data-goto`; one
  click handler on the document closes the window the link is in, centres the map on the world and selects it (phones: its panel comes up).
- Used in `ORDER_NAME` / `ORDER_TEXT` (Attack / Defend / Come home to), every world named in `admiralStatus` (`N = wlink`),
  `admiralPlanText` (Heading for) and `admiralWhere` (Doing now): so the world panel's Admiral section, visiting admirals, a fleet's
  panel and the Fleet and admirals window all get it. Titles and toasts strip the tags as before.
- Checked in the hot-seat page (an admiral under Defend: the link selects the world; in the Fleet and admirals window it closes the
  window first). Patch note `2026-12-22-world-links`.

**Auto build (owner, 22 Dec 2026: "my players have been asking for an auto build function for a while to auto build anything when the
player has enough money merchant shipyard,shipyards,defences,vats and for domes it should have an option to build when a planet gets full
or they could even set how much spare space they want each planet to have")**, **live 22 Dec 2026** (shown to him first on `v3-dev`; his: "That's really good").
- Asked first (AskUserQuestion), he chose all three recommendations: **take turns** (each auto-build buys one, then the next gets its
  turn; credits are saved for whoever's turn it is; not "player's own order", not "cheapest first"), **a target on every auto-build**
  (blank = no limit), **domes and vats set once for all worlds with a per-world change**. Told with the questions: domes always go first,
  and a player can set credits auto build never touches.
- Why "spare places" and not just "when full": citizens fill 1% of the empty housing an hour and every world gets a free dome each 18 h,
  so a world without vats never fills (it settles near 100 ÷ 18 ÷ 1% ≈ 550 empty places). "When full" (spare 0, bought when under 1
  place is left) only ever fires on worlds with vats; "keep N empty" is the setting that speeds growth. Both are one number.
- Rules engine `src/world/autoBuild.js` (new): `world.autob[pid] = { keep, dome: { on, spare }, vat: { on, max }, w: { planet: { dome?,
  vat? } }, rules: [{ id, kind: 'yard' | 'myard' | 'def', planet, design, max }], turn, last }` at the top level of the world; rules
  name designs by id (never the blocks: a giant design would be re-sent with every change). Absent = off, so old saves need nothing in
  `upgradeWorld()`. `autoPlan(world, pid)` is pure (what a check would buy, what it is saving for, why something waits); the page shows
  it and `runAutoBuild` carries it out with the ordinary `buildShipyard` / `buildMerchantYard` / `buildDefense` / `buyBuildings`
  (one order per auto-build per check, so prices, research, stats and admirals are exactly as by hand).
- Order in a check: (1) domes, one at a time to the world furthest under its spare places, and while a world is still short the
  credits are saved for domes (nothing else is bought); (2) turns in list order with cloning vats last, starting after whoever bought
  last (`turn`). Passed over, not waited for: not researched, world lost, target reached, merchant shipyards on a world with no trade
  route, vats on worlds with no empty housing (a vat there makes nobody). Vats are one auto-build for all worlds: each goes to the
  world with the fewest vats that has room and is under its target; vats robbed from merchants are used first (free).
  Defence targets count the defences standing there, so destroyed ones are rebuilt. Guards: 100 auto-builds a player, 500 domes a check.
- Timing: an `autob` event (`dueEvent` / `planEvent` / `applyEvent` in world.js, like the bots' turn) every `AUTO_EVERY_MIN` = 10 game
  minutes while anybody has something switched on (`world.autobNext`; nobody: no events at all), and at once when a setting changes.
  Deterministic (no randomness), so battles fought ahead see the same purchases. Bots don't use it.
- Log: one line a check for shipyards / merchant shipyards / defences ("Ann's auto build: 2 Lancer shipyards at Vega, …") instead of
  one per order; domes and vats stay out of the log as when bought by hand. `last` keeps what the last check bought for the player's
  own window.
- Server (`game.mjs`): actions `autoSet`, `autoWorld`, `autoAdd`, `autoRule`, `autoStop` (settings only; the buying happens on the
  clock, so they go through during a battle).
- Page (`galaxy/app.js`, `index.html`): an **Auto build** button at the top (phones: Menu) opens one window: credits to keep, domes
  and vats for all worlds, the selected world's own dome / vat setting, every auto-build with its count, target box, status
  (saving for / waiting why / target reached) and Stop, and what was bought last. The world panel has an **Auto build** section right
  under Shipyards (Set up). The Build windows (shipyards, merchant shipyards, defences) have an **Auto build** tick box with a target:
  ticked, picking a design sets the auto-build up instead of building now (no need to afford it).
- Measured / checked: `tools/test-world.mjs` (29 new checks: turns, saving for the dear one, keep-back, targets, rebuilt defences,
  domes to spare / when full, per-world setting, vats fewest-first and free ones, domes before everything, lost worlds, old saves),
  `tools/test-server.mjs` (the actions). Screenshots at computer and phone size (390 px). Patch note `2026-12-22-auto-build`.
- For the game in progress: nothing changes until a player switches something on.

**Cannon lead and flak at giants fixed (owner, 22 Dec 2026: "cannons seem to be shooting way to far Infront of a ship also the flak
cannons were targeting a spot in front of the aegis shooting at nothing can you fix both of these bugs"; replay Battle of Orura b12258,
1,408 ships, Goo's flak dreadnoughts / titans vs Eni's Aegis Star Citadel IV)**, **live 22 Dec 2026** (owner: "make this live and the purist one live too").
- Measured with the new `tools/aim-audit.mjs` (re-fights a replay page; every cannon shell's closest pass to the ship it was aimed at,
  every flak burst that hurt nothing). Cannon lead was range ÷ speed × target velocity: shells (45 blocks/s) at ships flying ~32 led
  100 blocks (median), 285 (1 in 10), up to ~700. Flak: from 180 s on, once the ships round the Aegis were gone, ~48% of bursts at it hurt
  nothing: they went off in its hollow middle, 40-50 blocks from any block.
- Cannons (`battle.js` fire loop): shells lead by the true intercept time (`leadTime`, exported: smallest positive root of
  |d + v t| = speed t), capped by the cannon's new `maxLead` 8 s (= range ÷ speed, `blocks.js`). Tried on Orura (90 s): cap none 28% of
  shells within 2 blocks of the target's hull circle, 8 s 31%, 5 s 29%, 2 s 25%, 1 s 20%; leading only half / ¾ of the way 25% / 27%;
  before 24%. So most remaining misses are ships turning during a 5-8 s flight (slow shells), not the aim. Auto guns use the same
  intercept (they lead under a second).
- Flak (`fireFlak`): a target's middle is used only when its whole hull is in range (+ `FLAK_STAND[1]`); otherwise a live block in range
  (`aimInRange`), as for giants whose middle is out of range. Bug: an Aegis whose middle was in range but not all of it was aimed at its
  middle. The walk to the hull now stops only at the target's own live blocks (new `liveBlockOf`, half a block a step); it stopped at any
  block (friendly hulls, debris) and could step over a lone block. Orura late bursts at the Aegis hurting nothing 48% → 1.4%.
- Re-fought Orura: before 377 s, survivors 66 : 84; after 312 s (rout), 55 : 86. Bench 1,000 v 1,000 side by side: before 244 s,
  survivors 88 : 42, 89,463 cannon shells (95.3% hit something), 246,788 block deaths, 4.99 MB, 19.8 s compute; after 160.5 s,
  141 : 55, 82,117 shells (96.8%), 218,425 block deaths, 4.66 MB, 15.6 s. Battles change shot for shot; cannon fleets kill faster.
- Patch note `2026-12-22-cannon-flak-aim`. Replay pages sent: Orura-before-fix.html / Orura-after-fix.html.

**Purist Regime: send a species away (owner, 22 Dec 2026: "the purist regime need another option to get rid of citizens I was thinking
of a option to send a type of species from a world to another world but the other player has to accept them they can exceed population
they can't be sent to a milita world as there would be no way to accept them")**, **live 22 Dec 2026** (with the cannon / flak aim fix).
His picks (asked): the whole species on that world goes; any player not at war; never to the Purist's own worlds; they arrive at once
when accepted. Defaults I picked: an unanswered offer lapses after 24 h (`EXILE_OFFER_HOURS`, economy.js); bots decline at once (as they
do proposals); a new offer of the same species from the same world replaces the old one; a war, a lost world or the species gone makes
the offer out of date at Accept.
- Rules (`src/world/world.js`, after `purgeSpecies`): `exileProblem`, `offerExile`, `acceptExile`, `declineExile` (receiver declines or
  sender withdraws), `exilesFor`. Offers in `world.exiles` = [{ id: 'src|species', from, to, src, dst, species, t }] (`upgradeWorld` adds
  `[]`). No housing check, no rebels, no war, not counted as purged.
- Server (`game.mjs`): `exile { planet, species, to }`, `exileAccept { id }`, `exileDecline { id }`. Bots: `bots.js` declines.
- Page (`galaxy/app.js`): world panel Citizens, Purist rows: "Send the X away…" opens a world picker (by player, with housing) + Offer;
  a waiting offer shows with Withdraw. Receiver: "Citizens offered to you" at the top of the Diplomacy window (Accept them / Decline),
  counted in the Diplomacy badge. Government card text mentions it. Patch note `2026-12-22-purist-send-away`.
- Then (owner, 22 Dec 2026: "make it so you can select the world on the map as well as a drop down list"): a "Choose on map" button
  beside the list (`exilePick` / `exileMapPick` in app.js; the arrow and hover ring as for a Destination pick, via `pickFrom()`). A world
  that can't take them shows why and keeps choosing; empty space or Esc stops; the chosen world is then selected in the list, and Offer
  sends it. Phones: the panel folds while choosing and comes back after. Checked in headless Chrome (militia refused, Bo's world picked).
- Then (owner, 22 Dec 2026: "oh and you can make several offers at once only the first one to accept gets them"): offers are one per
  destination world (id `src|species|dst`; the same world twice is refused); `acceptExile` cancels every other offer of that species from
  that world (their players are named in the log entry). The panel lists each waiting offer with Withdraw, then "Offer the X to another
  world too…" (worlds already offered are left out of the list and refused on the map); the receiver's Diplomacy row says the first to
  accept gets them. Test: offers to two of Bo's worlds and one of Cy's, Cy accepts, all three gone, Bo's accept refused.
- Tests in test-world (militia / own world / own species refused, only Purist, offer waits, all 5,000 arrive past housing, war makes it
  out of date, lapses after 24 h, older saves). Looked at in headless Chrome on `dist/galaxy.html` (offer, waiting row, Diplomacy offer,
  accept moved 800 natives to a 500-housing world: 1,220). No battle change, so no replay.

**Ordered attacks go in: everyone with the order comes, and no fair warning when the defenders can be there anyway (owner, 21 Dec
2026, after the combining change went live: "this doesn't quite hit the nail on the head... the main issue is leigh wanted to
attack world forge with 11 admirals which were strong enough to take it but none of them attacked world forge that's the core of the
issue can you fix it"; asked attack-as-ordered / keep-them-safe / only-if-close, he asked "What's the 12 hour warning?", then: "The
warning isn't needed at all if admirals can get to shipyards to defend them before enemy admirals get to them to attack")**,
**live 22 Dec 2026 about 00:05 Sydney** (owner: "Yes you can make it live but make sure the patch notes don't give anything away the
warning rule would be a secret": the patch note says nothing of the warning, only that ordered admirals come and attack together).
- Traced on Leigh's save (all 11 on Attack World Forge, 24 h forward, stand-in battles, scratch scripts): World Forge 1.67M standing,
  Leigh 4.67M. Live code: 6 reach the border (3.0M) and wait out the fair warning (`prepare`); by hour 9.5 Flamesoldier has 3.1M
  standing there and 1.1M flying in; what "could come" passes what they can match and at hour 10 they turn for home; no attack.
  `fairWarning` held the attack until EVERY fleet of the holder's side could be there, so one small fleet far off ran the full 12 h.
- Changed (world.js): `fairWarning`: of the holder's fleets the whole warning would bring (reach ≤ battle + 12 h), at least
  1 / `PLAN_FAIR` by strength can be there for the battle as it is → no waiting (all in time: as before). Attack order
  (`admiralRoute`): every admiral with the order rallies while the pool is enough (`combineHours` … `homeToo`: those flying home
  count and turn at their next stop; no longer only "one of those it takes"; the `homeward` exception is gone for this); the
  rally keeps the notice set all the while (it was dropped once the warning was satisfied, and started again).
- Tried and taken out: once warned, count only what stands at the world or is flying to it (not what could still come): 7 admirals
  attacked at hour 12 into 5.1M (the main fleet back inside the siege) with 2.5M. The no-suicide test is unchanged.
- Measured, same save and order: the first three set off at hour 3.7, seven of the eleven are in the battle at World Forge at hour
  6.9 (2.26M against 3.25M by credit worth in the stand-in; the council rated it within its 1.5). Of the other four, two were
  falling back beaten at the save, one caught in a siege at Australia Post, one still on the way.
- `sim-war` 24 galaxies (4 players, 8 days), live → new: shipyard worlds attacked 55 → 60, lost 22 → 28, lost with the fleet away
  1 → 2, homes lost 10 → 13, knocked out 2 → 2 (18 of them), battles 587 → 591, defender keeps 52–55% → 51–54%. `admiral-audit` 18
  galaxies: battles 798 → 825, back-and-forth 854 → 888, three in a row 63 → 62, thrown away 180 → 181, hours on `prepare` 37 → 25.
- Tests: test-world +2 (most of the defender's fleet next door, a small one five jumps off: no wait; half of it far off: waits).
  npm test passes. No replay (battles unchanged). Patch note `2026-12-22-ordered-attacks-go-in`.
- Still on screen from before, told to him: the status line "Preparing an attack on a shipyard world: the fleet sets off within
  12 hours" (`warning` in galaxy/app.js).

**Ships turn on the horrors once the other fleet has run (owner, 21 Dec 2026: "ships don't seems to target horrors properly", with the
replay of the Battle of Zephuvex III, b11490)**, on `v3-dev`, **not live yet** (waiting for "make it live").
- The replay: 1,202 ships, 7 sides; pods burst into 109 horrors. From ~200 s Leigh had 7 Mini Cubes left (a side that had broken and run);
  Flamesoldier's 213 ships chased them across the map for 450 s (median distance to the nearest horror 3.5k at 200 s, 18.9k at 650 s, none
  within 300 from 300 to 600 s) while 60 horrors held the world: "Interdimensional horrors overran Zephuvex III", 5 shipyards lost.
- Why: `move()` went for `foeCx` (the middle of `foeArmed`, which includes ships of routed sides) whenever any armed enemy was left, and
  only for the horrors (`horX`) with none; `pickGoal` scored routed ships too (it just didn't keep them). Guns were fine: with no ship
  target in reach they already shoot horrors (`fireAtFighter`); the ships were just thousands of blocks away.
- Change (`src/sim/battle.js`): `teamStats` keeps `foeFight[t]` (armed enemies of sides that haven't run) and puts `foeCx` at the middle of
  those when there are any; `move()` goes for the horrors when only runners are left; `pickGoal` skips ships of routed sides. Ships that run
  still get shot when close (the 150 limit in `think` unchanged). Two-side battles without horrors end at a rout, so they can't change:
  `npm run bench -- 1000` identical to the block (246,788 block deaths, 4.99 MB).
- Measured: new `tools/horror-chase.mjs` (two designs from a replay page, the fight 4,000 away from the world's horrors): 150 Mini Cube 2
  vs 120 Pee Shooter Beserkers, 30 horrors. Before: the Beserkers run at ~25 s, the Mini Cubes chase them, median distance to the horrors
  3.4k → 4.4k at 240 s; the horrors only die at 724 s when they finally reach the ships. After: the Mini Cubes turn round, all 30 horrors
  dead at 114 s (112 Mini Cubes left; before 150, the horrors fought them on the way). Replays sent: "BEFORE: ships chase the runners",
  "AFTER: ships turn on the horrors".

**Admirals combine instead of flying home for ships (owner, 21 Dec 2026, on Leigh's complaint that "his admirals haven't attacked
flamesoldier that alot of them have stayed home"; on the finding that each admiral judged an Attack order alone: "They should already
combine for any of the activities they do not just attack orders if it's faster than getting more ships combining with another fleet
should be one of the things they do")**, on `v3-dev`, **not live yet** (waiting for "make it live").
- The save (7:48 pm): Leigh, 45 worlds, 11 admirals, 4.67M of strength between them against 1.2–1.7M needed for Front line Balls and
  2.0–2.7M for World Forge; the strongest single admiral 0.74M, so every one alone was "too weak" for every Flamesoldier world. 184
  orders in 7 h; after each Attack order admirals turned for homes 15–18 h away (5 admirals, 9 departures, 4–26 min after the order).
  `attackOdds` counted only friends parked and free within his own arrival + hold; a friend who had set off no longer counted at all.
- Built (world.js): `combineHours` (the nearest of his player's admirals with the same purpose, added up until they bring what the
  target needs; those flying home don't count). Attack order (`admiralRoute`): too weak, the same-order admirals enough between them →
  `rally`: up to the last friendly world on the way, or wait there; with ships worth going home for only as one of those it takes and
  for as long as home and back would (else a day, `PLAN_RALLY_HOURS`); fair warning starts at once. `warPlan` (no order, Fight a
  player): too-weak attacks kept in `short`; where he'd have gone home (`gather`) or sat (`muster`) he rallies to the one soonest
  combined, same limits, never straight back the way he came or once homeward; never under Defend. `A.rally = { t }` is the one
  stretch of waiting (set in `admiralRound`, cleared at home or on a real move; no save change needed). `attackOdds` help also counts
  his side's fleets on their last lane to the target when he'd be in the same battle. `wayHop`: on the way to an ordered world he
  goes round the first world not his side's that he'd lose at, by the `raid` measure, when that is another way (tried and dropped:
  that measure for every ordered move, +58 back-and-forth in the audit; counting every friend flying anywhere toward the target).
  New reason `rally` in `admiralWaits`, `admiralReport` (getting ready) and the page (status text, `WHY_TEXT`, `waitSay`).
- Measured on Leigh's save, 24 h forward with stand-in battles (scratch script, other players as saved): all 11 on Attack Front line
  Balls: legs flown home 60 → 29, the attack on it one admiral with 124 ships → three admirals with 479 ships; battles with his ships
  4 → 7. Attack World Forge: its defence grew to 8.5M in the run, more than all of them: they wait at the border about 10 h, then go
  home (home legs 53 → 66, no attack either way). Fight Flamesoldier and no order: one rally each, otherwise as before.
- `admiral-audit` (orders all, 6 days), 36 galaxies in two lots of 18, old → new: player battles 1611 → 1591, back-and-forth 1716 →
  1736, three in a row 101 → 122, flew past own world with an enemy on the last lane 313 → 338, thrown away 364 → 373; parked hours
  on `rally` 48 of about 11,100. Rare in random-order games; the three-in-a-row rise is the cost to watch.
- Tests: test-world +3 (waits next door for the admiral behind with the same order; that one sets off counting him; alone he goes
  home as before). The 18 Dec check "no admiral waits half a day away from the ships built at home" counted any 12 h build-up; it
  now counts those away from home with ships waiting the whole time (the audit records `home` and `waiting` per spell): a 20 h
  build-up at home in the new run had tripped it. npm test passes. No replay (battles unchanged). Patch note
  `2026-12-21-admirals-join-forces`.
- Not done, told to him: allies' admirals aren't counted in the pool (only his own player's); the straight-through-a-fortress route
  is only avoided when he would lose there.

**Horrors shut inside a big hull come out (owner, 21 Dec 2026, replay `battle-Ixinar-b11743.html`: "It's ok its happened in a actual
battle now"; earlier: "a horror getting stuck inside an aegis if it happened to one it could probably happen to every horror")**, **live 21 Dec
2026** (owner: "Yes make it live good job"; test-designer, test-ahead, test-server passed).
- The replay (1,353 ships, 208 s): side 0 had two **Aegis Star Citadel III with 6 Aurora circles added** in their solid armoured cores
  (2,400 unit cells each; the original has none). Summoned creatures appear at their unit's middle; three came through inside the core,
  were pushed into small sealed rooms of the design (cavities 7–15 blocks across) and sat there 127–207 s; one of them first flew out, came
  back and ended in a sealed room. 48 Auroras in all (36 from "Leighs mega ship"), only these three stuck. `tools/refight.mjs` re-fights it
  and reproduces all three (still 236 / 210 / 162 s).
- Fix (`battle.js`): `fitMap(e)` (kept in `this.fitMaps`, no entity field: the literal is at 127) = tiles of a big hull a creature's body
  (HORROR.r + skin) can reach from outside the grid over tiles with that much room; `shutIn(e, x, y)` = inside the grid with no reachable
  tile in the 3×3 round it; `freeSpot` = nearest reachable tile (else just past the nearest edge). Summoning (constructor): a creature
  whose unit is shut in comes through at `freeSpot`. `creatureFree(i)` once a second for every creature (`Fi.tr`, new fighter array):
  shut in for `CREATURE_SHUT` = 3 s → it tears back through at `freeSpot`, with its arrival flash (17 / 21 / 22, pods 15), the jump recorded
  at one tick.
- Measured: Ixinar re-fought, old v new side by side: longest still spell 236 s → 25 s (an Aurora hovering in the open middle of an Aegis
  III, reachable; 19 s in the old too), 2 tears out. `tools/horror-aegis.mjs all push 1 300`: results identical to before the fix, 0 tears
  (no false alarms at hull walls). `test-designer` passes. Replays sent: `Ixinar-BEFORE.html` / `Ixinar-AFTER.html` (re-fought, 240 s).
- Patch note `2026-12-21-horrors-shut-in`.

**A horror stuck inside an Aegis: not reproduced yet (owner, 21 Dec 2026: "One of my players reported a horror getting stuck inside an
aegis if it happened to one it could probably happen to every horror").** New `tools/horror-aegis.mjs`: titans carrying an Aurora, an
Inferno and an Umbra unit plus pod ships, beside an Aegis (`own`: they start behind it and must get round it to the enemy fleet) or
attacking it (`foe`, with an escort); every creature tracked each second: stuck = moved < 40 blocks in 30 s with no enemy hull within 150,
or its middle on the fortress's blocks. All four Aegis, both ways, 1–2 seeds, 240–600 s: 0 creatures stuck (Aurora / Inferno / Umbra 0 of
24, pod horrors 0 of 76 apart from 1 s at a battle's end). (A first run showed every creature frozen at Aegis III: the tool's own bug, it
kept the fighter list from the start and the battle reallocates it as it grows; fixed.) Asked him for the replay of the battle. No game
change.
- His follow-up: it was in the Battle simulator, not a real battle; "what if there was a large force of ships behind the horrors pushing them
  into the fortress every other time a ship has got stuck in the fortress it's because it was pushed in by alot of ships". Added `push` to
  the tool (the horrors attack with a Front line fleet worth over twice the fortress coming in behind them) and a finer check (the body
  over live blocks: middle and 8 points at 0.7 r). All four Aegis, 1–2 seeds, 300 s: no creature pushed into the blocks (1 s touching an
  edge, once); idle spells of 1–36 s hemmed in by their own fleet away from any enemy, then on again. Not reproduced; the simulator has no
  replay download, so asked for the setup (which Aegis, which side the horror was on, what ships).

**A Defend order really keeps the admiral close: enemy fleets count together, a siege counts, his own order first (owner, 21 Dec 2026,
with a phone screenshot and a balance download: "One of my players keeps ordering his admiral Whitlock to defend his planets and he says
he is following orders but he is still attacking"; offered Add fleets together / Sieges only / Every enemy fleet any size with
measurements: "Add fleets together")**, **live 21 Dec 2026 18:00 Sydney** (owner: "Make it live thank you").
- The save: Dario Whitlock (New space Republic, 54 ships / 1.7M) had Defend Ixinar for 5 h (given 3 times) and set off three times to
  `engage` (Zephuvex III, Front line Balls, Selaris), status "Following orders… close enough to get back to Ixinar", while Ixinar had
  been under siege 1.4 h (battle in 1.6 h) and he was 3.8 h away. Two faults in `warPlan`:
  1. `if (!isOrdered && leashed(c))`: `ordered` is every world any of his player's admirals has an Attack order on (the player had
     Attack Zephuvex III and Attack Selaris ×2 on others), so those worlds were exempt from his Defend leash.
  2. The leash was Infinity: each enemy fleet was judged alone against `PLAN_LEASH_SHARE` (0.5) of what guards the post (Ixinar 2.5M →
     1.27M); the eight besieging fleets (1.78M together, biggest 0.72M) each counted for nothing, and an open siege wasn't looked at.
- Changed (`warPlan`, the leash block): with `guard`, enemy units are sorted by `raid` hours to the post and added up; the leash is the
  hour at which their sum reaches the share (no order: one fleet at a time, as before). A hostile siege open at the post caps the
  leash at its `startsAt` − margin. An admiral with a Defend order is leashed for ordered worlds too. Nothing new in the save format.
- Measured: the saved moment re-created (Whitlock parked at Somerset): live → Singline Ave for Kaluxnar II (`engage`), new → Romaine
  Reserve for Ixinar (`cover`, status to-post). The other 37 parked admirals of the save: same decision. `admiral-audit` 6 galaxies ×
  6 days, orders all: player battles 272 → 274, back-and-forth 281 → 279, three in a row 14 → 14, passed own besieged world 47 → 50.
  The two rejected options: Sieges only = identical to live in the audit; Every fleet any size = 270 battles, 276, 9, 56.
- test-world: three new checks (own Defend before another admiral's Attack order; one fleet under half the guard doesn't hold him; two
  such fleets together do). npm test passes. No replay (battles unchanged). Patch note `2026-12-21-defend-order-stays-close`.

**Credit gifts show in the two players' private chat (owner, 21 Dec 2026: "can you add when a player gives you money in the chat between
2 players then make it live")**, **live 21 Dec 2026** with the fort fix below (owner: "make it live").
- Read as: a note in the private chat of giver and receiver whenever credits are sent (Diplomacy → Send credits, unchanged).
- `server/chat.mjs` `Chat.gift(world, from, to, amount)`: a message `{ id, from, text: 'Sent N cr', gift: N }` in room `a-b`, marked read
  for the giver; nothing if either is a bot or an empty seat. Called by `server.mjs` `/api/act` after a gift action succeeds (wakes both
  players' waiting pages). Only the server makes `gift` messages (`send()` never copies it from the request). Not in the world.
- `src/galaxy/chat.js`: a gift message is drawn as a gold pill ("Sent you 5,000 cr" / "Sent Ben 5,000 cr"); the pop-up says "Ann sent you
  5,000 cr". Counts as unread like any message.
- `tools/test-server.mjs`: gift note seen by both, a typed message can't carry `gift` (put at the end: earlier checks expect an empty
  chat). Old gifts (before this) have no chat note.

**Guns shoot enemies that are in among their own ship's blocks (owner, 21 Dec 2026: "my player is saying some weapons don't seem to
fire from defenses if their line of sight is blocked when they're built. Like I wanted to have rockets behind a kind of barrier to funnel
the enemy through, but when the enemy goes through they don't seem to fire even if in range")**, **live 21 Dec 2026** (owner: "make it live").
- The bug: a gun's 64 arc slices (`arcs.js`) are open only if a ray leaves the whole grid without meeting a live block of its own ship.
  An enemy that had come inside the grid's box (through a gap in a fort's wall, into the bay of a U-shaped hull) sat in a slice closed by
  a block *further on* (the far wall), so `bears()` said no though the line to it was clear. Reproduced with `tools/defence-sight.mjs`
  (new): a 60×61 U-shaped fort, front wall with a 9-block gap, cannons and missile launchers at the back; an enemy inside off to one side
  or on the far side was never shot in 60 s (0 shots), one just inside the gap was. Barriers built as *separate* defences were fine
  (arcs only see a ship's own blocks; missiles fly over allies).
- Fix (`battle.js`): `bears()` — when the slice is closed (or the gun buried; not fighter bays) and the target point is inside the ship's
  grid box, walk the exact line from the gun to the target through its own grid (`ownHullInWay(…, len, any = true)`, the giant-hull check
  with a new `any` flag for small ships). Outside the box the slice answer is right (a convex box: any own block on the line is before the
  target). Also the big-hull own-hull checks in `fire()` (lasers, shells) now look only as far as the target (+ its radius), not the
  weapon's full range, so a giant's guns shoot an enemy inside its courtyard too. Designer arcs unchanged.
- Measured: funnel fort, enemy inside off to the side / far side: 0 shots → 36 / 28 shots, destroyed. Bench 1000/side: the new path
  opened 3 of 2.4M arc checks (none on defences), so ordinary battles are the same apart from butterfly effects (bench diverges:
  survivors 143 v 58 at 162 s → 88 v 42 at 244 s; ms/tick not slower). `test-designer`: new check (fort shoots enemies inside it); the
  Aegis own-hull test now probes directions with a point far outside the hull (a point 1 unit away is now checked exactly).
- Replay pages sent: `Fort-gap-BEFORE.html` / `Fort-gap-AFTER.html` (`node tools/defence-sight.mjs --demo`, fixed gunboats: 4 inside, 3
  in front). Before: the fort never shoots the 4 inside and loses all 11 guns; after: it kills the 4 inside and keeps all 11.
- Patch note `2026-12-21-guns-inside-defences`.

**A Defend order sets off for its post when the friendly way there is "blocked" (owner, 21 Dec 2026, with a balance download and a
screenshot: "AlexanderTehAverage is wondering why more ships arent defending Pyrorvex III he says he has admirals doing nothing"; on the
finding: "that sounds like a bug and fixing bugs is always good, make it live")**, **live 21 Dec 2026** (see the commit).
- What the save showed (played forward to the battle with `runWorld` and a stand-in resolver): Alexander 5.2M cr of ships in all, 1.49M
  (527 ships, 373k of it defences) at Pyrorvex III for the battle against Flamesolider's 4.8M (715). Away: Yi 810 ships / 1.45M, 7.5 h
  off (left Pyrorvex 12 h before for the Coraedon III side, never fought); Falk Marlowe 184 / 0.75M, about 20 min late (set off from
  Kalisvex Minor the other way 7 min before the enemy launched; held at Kalisvex by "no arriving late"); 477 ships / 1.54M waiting at six
  shipyard worlds for admirals held in the siege. Pyrorvex's only friendly neighbour is Kalisvex Minor (4 of 5 lanes to the enemy).
- The bug: Yi, parked at Moroka III, got Defend Pyrorvex III five times in 35 min and stayed (status "getting ready": "Pyrorvex III is held
  too strongly for this fleet… building up"), leaving only when the siege opened. `warPlan`: Pyrorvex's battle he would miss (skipped),
  Cororis Major and Coraedon III dropped by the Defend leash, and the last resort "back to the post" needs `best[G.id]`, which was
  Infinity: the only way runs through Cororis Major, a friendly world with an enemy aiming for it (no way through for `best`). So
  `muster`. With no order he would have left at once (defend Cororis Major).
- Fix (`warPlan` in world.js, two places): the post joins the cut-off search (`want`, like home) when `best` can't reach it, and the
  "back to the post" pick takes `best2` then (`cut: true`): friendly worlds free, a world not his side's costs its hold, as for home.
- Checked: the saved moment re-created (Yi parked at Moroka, siege not yet open): old `muster` / build-up, new → Ulusca II for Pyrorvex
  III, `cover` / to-post. All 49 parked admirals of the save: same decision old and new. Would not have saved this battle (Yi 7.5 h away).
- Not changed, noted to him: the build-up sentence reads wrong for a Defend order on one's own world (can no longer come up this way);
  Yi's 12 h of moves without a battle; new ships waiting at home for admirals who are away (his rule: reinforcements = Come home).

**Every thruster block 300 hp, a gun block's (owner, 21 Dec 2026, half an hour after the entry below, before it went live: "make all
thrusters blocks the same health as weapon blocks that should be fair i don't want tera thrusters tanking plasma shots and i want
thrusters to live longer")**, **live 21 Dec 2026 12:10 Sydney** (owner: "sounds good make it live"). Replaces the 110 / 220 / 440 / 880 below.
- `blocks.js`: thruster, mega, giga, tera all hp 300 per block (in battle 900; units 900 / 3,600 / 8,100 / 14,400). Designer unit tooltip
  now says "each block as tough as a gun block (300 hp)" (`unitThrHint`). test-designer checks every size = the laser's hp.
- Ariska (`tools/thruster-life.mjs`): Goo most stranded at once 259 (live) → 78; thrusters wear at the pace of the rest (60 s: 86% vs
  87%). Eni's titans now lose theirs faster (100 s: 69% left vs 81–82% before). `refight.mjs`: value still armed Goo:Eni 17%:78% → 18%:53%,
  in among the enemy 0.50 → 0.35, past 0.44 → 0.13, battle 201 → 227 s.
- Bench 1000 side by side vs live (28de8c0): 244 s → 162 s battle, survivors 98:44 → 143:58, block deaths 248,825 → 214,871, 4.28 → 4.72 MB,
  compute 15.6 → 13.7 s total but 6.2 → 8.1 ms a tick (more ships still moving).
- Patch note `2026-12-21-thruster-health` rewritten (same id, not live yet). npm test passes. Replay sent: "Ariska-thrusters-300".

**Thrusters as tough as armour; bigger sizes 2× per size (owner, 21 Dec 2026, with a replay of the Battle of Ariska: "its looks like
thrusters died too quickly here i want to buff their health"; offered ×2 / ×3 / ×5 with measurements: "make thrusters the same health as
armour let me know every block health of every thruster too"; on mega/giga/tera: "a less steep scale maybe required the bigger thrusters
have to be tough but not unkillable")**, never live (replaced by the entry above before it went live).
- `blocks.js` hp per block (before the ×3): thruster 60 → 110 (armour's), mega 120 → 220, giga 360 → 440, tera 1080 → 880 (my reading
  of "less steep": 2× per size instead of 2×, 3×, 3×; the tera goes down a little). Thrust, price, weight unchanged. In battle (×3) a
  thruster 330, mega unit 2,640, giga unit 11,880, tera unit 42,240.
- Why they died: Goo's 318 MAuto Frigates carry 3 thrusters on the stern edge inside heavy armour (810 in battle) at 180 in battle.
- New `tools/thruster-life.mjs` (re-fights a replay page; share of thruster / other blocks alive every 20 s, stranded ships; `--thr --mega
  --giga --tera` try other numbers). Ariska, Goo's 379 ships, most stranded at once: 259 now, 208 at armour (110), 190 ×2, 150 ×3, 83 ×5
  (300, a gun's). At 60 s thrusters left 32% → 62% (other blocks 87%).
- Side effects: `refight.mjs` Ariska "in among the enemy" 0.50 → 0.25, past 0.44 → 0.21, mix 0.05 → 0.07 (stranded ships used to coast
  through the enemy); test-designer melee block (heavy, seed 1): old movement 0.47 → 0.56, Front line 0.64 → 0.59, so its "Front line ×1.3
  the old movement" check is now just "more than" (×1.3 over MELEE without line kept). Horror-overlap test: flung debris exemption 30 → 25
  blocks/s (a 27 blocks/s chunk 4.27 in for one tick). Bench 1000 side by side: survivors 98:44 → 76:51, block deaths 248,825 → 258,288,
  4.28 → 4.58 MB, compute 15.1 vs 14.6 s.
- Patch note `2026-12-21-thruster-health`; tooltips read the numbers. npm test passes. Replays sent: "Ariska-thrusters-BEFORE" / "AFTER".

**Pirates rest 2 h 50 min after each battle (owner, 20 Dec 2026, balancing pirates; first 1.5 h, then the same evening before it went live: "what about a 2 hour 50 minute resting time that way that can only attack the same trade route every second time it leaves and makes them harder to hit all over the galaxy". `PIRATE_REST_MIN` 170: a raid at t, rests through t+90, ready for t+180 (10 min spare, in which it may catch something else instead). Two fleets taking turns can still rob every departure, at twice the pirates. Was first asked as: "for the moment can a pirate fleet have a 1.5 hour cooldown before being able attack again after they have attacked so they can still raid the same trade route over and over again but nothing extra in-between")**. Live 20 Dec 2026 (20:46 Sydney).
- Before this he asked about one-time hires (one mission each); advised a reduced per-mission price if so, or a contract / upkeep; he chose this cooldown "for the moment".
- `PIRATE_REST_MIN` 90 (`src/shared/economy.js`, kept equal to `MERCHANT_INTERVAL_MIN`); `F.rest` = when the fleet may fight again, stamped in `pirateLosses` (every fleet that was in a battle, ambush or siege) as the battle's game time + 90 min. Departures are on a fixed 90-min grid (`P.mnext += MERCHANT_MS`), so the next departure of the same route is exactly `F.rest` and `restingAt` is strict (`rest > t`): it is caught.
- Resting fleets: `ambushersAt` skips them (that departure goes by), `joinersOf` skips a siege starting before `rest`, `setPirateTarget` refuses one, the Pirates screen hides such battles and says "Resting after its last battle: ready … in". `mergePirates` keeps the later rest. Missing `rest` = ready, so the live save needs nothing; fleets in the running game start ready.
- Checked: `tools/test-world.mjs` (after a raid the next departure goes by and the one after is robbed; a minute before the rest ends it doesn't count; siege refused and never joined; a save keeps `rest`); the "two pirate fleets at one departure" and "merchants that held out" checks clear the rest of their copied worlds. `npm test` passes.
- Patch note `2026-12-20-pirate-rest`; tutorial line on pirates mentions the rest.

**Pirates can no longer fight for the militia (owner, 20 Dec 2026, an hour after it went live: "can you make it so pirates can no longer fight for militia and make it live")**. Live 20 Dec 2026 (19:18 Sydney).
- Undoes "Pirates can fight for the militia" below: `battleTargets` lists players only again, `setPirateTarget` refuses `side: null`, the `pirateOrder` server action and the Pirates screen are back as before.
- Orders already given in the hour it was live: `joinersOf` skips `side: null` (they never join a battle), `tidyPirates` drops them ("Pirates can no longer fight for the militia: back with no orders."), and `upgradeWorld` runs `tidyPirates` so they're dropped as soon as the server restarts. The fleets keep all their ships.
- Checked: the test block now checks the militia is not offered, the order is refused, and an old order is dropped on load; `npm test` passes.
- Patch note `2026-12-20-pirates-militia-removed` (the old note stays as history).

**Leaderboard Shipyards column by value (owner, 20 Dec 2026: "make shipyards on leaderboards value based and the number of shipyards the extra information rather than the other way round")**. Live 20 Dec 2026 (18:15 Sydney).
- `src/galaxy/leaderboard.js` (`yards` column): sorts by `yardValue` (shipyards' list price, `yardsOf` in stats.js; merchant shipyards not counted, as before) and shows "1.2M cr (14)"; "–" with none. Tip: "What their shipyards cost (how many they have now)". No data change.
- Patch note: a line added to `2026-12-20-merchant-edit-all` (same day; that entry's id isn't live yet, so the "new" badge still shows).

**Merchant shipyards grouped, with Edit all (owner, 20 Dec 2026: "also can you make merchant shipyards be grouped together and edited together the same as shipyards can")**. Live 20 Dec 2026 (18:15 Sydney).
- Trade section of a world (`tradePanel`, `src/galaxy/app.js`): merchant shipyards of one design share a folding box (fold key `myg:<planet>:<design>`, remembered per browser like `yg:`), folded one line "Name ×n" with totals and **Edit all**; opened it lists each with its own Edit. A design with one merchant shipyard stays a plain row.
- Edit all opens the yard dialog in mode `meditall` (editId = the design) and the designer with `editCount` (`src/designer/app.js`: "Change merchant shipyards", price × n). New rules in `src/world/trade.js`: `merchantYardsOf`, `quoteMerchantEditAll`, `editMerchantYards` (at once like a single merchant edit, difference paid for each if dearer, all or nothing, one log line); server action `meditall` (`server/game.mjs`). No save format change.
- Checked: new checks in `tools/test-world.mjs` (3 yards changed at once for 3× the single difference, back for free, refusals, all or nothing); world and designer tests pass. Panel not looked at in a browser (same markup as the shipyard groups).
- Patch note `2026-12-20-merchant-edit-all`.

**Pirates can fight for the militia (owner, 20 Dec 2026: "players should be able to send pirates to help militia")**. Live 20 Dec 2026 (18:15 Sydney).
- Join battle on the Pirates screen now also offers "fight for the militia" at an upcoming battle where the militia has ships of its own (not horrors alone; militia rebels at a player's world count too). Target `{ kind: 'battle', siege, side: null }`.
- Code: `battleTargets` / `setPirateTarget` (`joinable`) and the after-battle text in `src/world/pirates.js`; the `pirateOrder` action in `server/game.mjs` accepts `side: null`; the Pirates screen in `src/galaxy/app.js` (option value `siege|m`). The battle side needed no change: `addSiegePirates` already finds the militia's team (owner null), and with `eff` null the pirates are at peace with the militia and at war with every player there. As before, pirates never hold or take a world and earn no bounty, so if they beat the attackers the world stays militia. No battle engine or save format change.
- Checked: new block in `tools/test-world.mjs` (Bo's 6 destroyers beat Ann off a militia world: "Pirates (6 ships, 5 left) fought for Militia"); world tests pass.
- Patch note `2026-12-20-pirates-militia`.

**Fix: long trade routes wouldn't save (owner, 19 Dec 2026: "one of my players wants to make a trade route that's the size of the whole galaxy and he said the save route button didn't work")**. Live 19 Dec 2026 (23:40 Sydney).
- Cause: the server's `route` action (`server/game.mjs`) refused any route over 50 stops with "No such route." (the offline page has no such check, and the standing rule is no route length cap). Live galaxy: 210 worlds, longest saved route 39 stops.
- Fix: the cap is now the number of worlds in the galaxy (`nP`); `routeProblem` already refuses a world twice, so a real route never reaches it. A 210-stop request is ~1 KB, far under `MAX_BODY`. No save format change.
- Patch note `2026-12-19-long-routes`.

**Fix: an unarmed merchant jumped out at the start of a battle the merchants had already won (owner, 19 Dec 2026: "why did this merchant ship teleport out? that's only for admirals", then "the merchant immediately teleported away at the start of the battle")**. Not live yet (on `v3-dev`).
- His replay (Draistis): 2 merchants (one unarmed with 100 cargo holds, one with a laser) vs 1 pirate with a single missile launcher. The laser merchant destroyed the pirate at 0.7 s; at the next escape check (1.0 s) `escapeMerchants` found no armed enemy, so `near` was Infinity, `near - escFrom` beat `MERCHANT_ESCAPE` and the unarmed ship "got away" with the teleport effect at 1.1 s.
- Fix (`escapeMerchants`, `src/sim/battle.js`): with no armed enemy left (destroyed or disarmed) a merchant has nothing to run from and stays. Result of a battle unchanged (when the merchants hold, escaped and surviving ships both sail with their cargo); only the jump is gone. Battles without merchants untouched.
- Checked: `tools/refight.mjs` on his page: no teleport, both merchants survive (sent `Draistis-after-fix.html`); `tools/test-world.mjs` passes (fast merchants still escape slow pirates). Not changed: a merchant starting more than 2,400 from every pirate also jumps at its second check (`escFrom` capped at 2,000); told him.
- Patch note `2026-12-19-merchant-jump`.

**Economy screen: tax and royalties an hour; leaderboard Income tip (owner, 19 Dec 2026)**. He asked "does income per hour on the
leaderboards include royalties?": yes, the Income column is `citizenRates` = tax + royalties (Purist double royalties, traits and the
bot ×2 included; not trade, tolls, bounty or loot). His: "change it to credits per hour from income and royalties and on the economy
screen can you show the hourly rate for royalties and tax and make it live". Changed: the Income column's tip in
`src/galaxy/leaderboard.js` is now "Credits per hour from income and royalties" (his words; was "Credits per hour from their worlds
now"); `economyHTML` in `src/galaxy/economy.js` adds "Tax now" and "Royalties now" tiles (+N cr an hour, always shown, even at 0;
"Income now" notes "Tax plus royalties", was a tax · royalties line shown only with royalties). Checked a rendered screen at computer
and phone width. **Live** 19 Dec. Patch note `2026-12-19-economy-rates`.

**Several enemies in the designer's Test battle (owner, 19 Dec 2026, after the search boxes: "can you add the ability to have
multiple different enemies too")**, **live 19 Dec 2026** (with the admiral status push, his choice there: "Everything"). "+ Add an enemy" under the Enemy box adds rows (search box, list, ✕)
with the same choices as Enemy (mixed fleet, a copy of this design, designs in this game, saved). Each enemy gets an equal share of the
enemy budget (your whole side's value), in whole ships (at least one each); a mixed fleet fills its share as before. The result table
adds a line per enemy (a mixed fleet is one line); the replay's enemy side is called "Enemy fleet". Rows stay when the dialog reopens.
Code: `makeTestScenario(..., opponent)` in `src/designer/testBattle.js` takes a list (returns `enemyGroups` {name, from, to});
`oppChoices`, `fillOpp`, `addOppRow`, `oppDesign` in `src/designer/app.js`; `#t-opps`, `#t-opp-add`, Seed moved below the enemies in
`src/designer/index.html`. **One enemy is unchanged shot for shot**: old vs new `makeTestScenario` gave identical ships in 18/18 cases
(3 seeds × mixed / frigate / titan × ships / defences, with an extra on your side). Three enemies on a 24,948 cr budget: mixed 7,734,
frigates 8,595, destroyers 9,235. `tools/test-designer.mjs` passes; headless Chrome (computer and phone): two enemies fight, per-enemy
lines show, the row is kept on reopening, no page errors. Patch note: a line in `2026-12-19-test-battle-search` (not live yet, so the
same entry, retitled).

**Search boxes in the designer's Test battle (owner, 19 Dec 2026: "can i have a searchable box for when i do a test battle with a
design I've made")**, **live 19 Dec 2026** (with the admiral status push, his choice there: "Everything"). The Test battle dialog (ship and defence designers) gets a search box above
the Enemy list and above each "Also on your side" row's list. Typing narrows the list and picks the best match (a word in the line
starting with what was typed first, then anywhere in it; so a name, an owner, "sample", "saved" or a hull class all work); Enter keeps
the top match; no match turns the box's edge red and leaves the list alone; clearing it shows the whole list again with the pick kept.
Code: `makeSearchable(sel, q)` in `src/designer/app.js` (test battle section; called in `openTest()` for `#t-opp` and in `addSideRow()`),
`#t-opp-q` and `.pick` / `.pick-q` in `src/designer/index.html` (search inputs styled like the other boxes, 16 px on phones). The row
count is now read from `input[type=number]` (the row's first input is the search box). The Battle simulator already had its own search
(22 Nov) and is unchanged. Battles unchanged. Checked in headless Chrome on `dist/designer.html`, computer and phone width: filtering,
picking the top match (and its default count), no match, clearing, a fight with two added rows, no page errors. Patch note
`2026-12-19-test-battle-search`.

**Admirals say whether they are following their order, and why not (owner, 19 Dec 2026: "My players are confused when an admiral isn't
doing what they are telling it to do. To help I think we should make it more clear what a admiral is doing and why and when an admiral is
disobeying orders and why for instance disobeying order to return home to fight at planet1 or following orders to attack planet1 by
waiting and building up forces")**, **live 19 Dec 2026** (his, on the revised version: "this seems really good, make it live").
*His correction on seeing the first version (19 Dec):* "when i said not following orders i meant more as in a admiral choosing to do
something that's not requested like flying to fight in a battle at a neighboring planet when ordered to go home. if they are in a siege
they have no choice but you can show in a siege for that if you would like". So a fourth kind, `follows: 'cant'` (grey tag naming what
holds the fleet: In a siege / Already in flight / Falling back / No ships left / Enemy arriving / No way there; reasons siege-first,
in-flight, beaten, alone, unwelcome, pinned, nothing), and **`no` ("Not following orders for now", amber) is only ever the admiral's own
choice**: shipyards, too-strong, enemy-coming (`meet`), guard, intercept, other. A called-home admiral never chooses otherwise in the
code (parked, `admiralPlan` sends it home at once): under Come home the status is only ever following, In a siege or Already in flight
(a test checks no `home no …` turns up). (Below, read the first version's "no" list with that split.)
*After it went live (19 Dec, his three screenshots, all his admirals on Independent command):* "it seem to have went through (patch notes
screenshot) but the both admirals screens are identical to how they were before". The first version gave a Status only to admirals with an
order, and a fleet's own panel never said why an independent admiral was flying anywhere. Now `admiralStatus` answers for `follows: 'free'`
too: tag **Deciding for itself** (`.st-free`, violet) + "Heading for X to engage the enemy there" / "Fighting for X" / the waiting reason
(`waitSay`, hoisted out of `admiralWhere`), or the same grey no-choice tags (In a siege, Falling back, No ships left, Enemy arriving,
Waiting for ships). The Status row replaces "Heading for" wherever it shows (`admiralPlanText` is only the fallback), and "Doing now"
gives just where the admiral is (`admiralWhere(A, bare)`), so nothing is said twice. No short note in folded titles or Your admirals for
admirals with no order. Checked on the offline page: Fleet and admirals and a fleet's panel. **Live 19 Dec 2026** (his: "make it live,
thankyou"; asked whether the two Designer test-battle changes waiting on `v3-dev` from his other chat should go live with it, he chose
"Everything": they went live in the same push).
- `admiralReport(world, A)` (`src/world/world.js`, changes nothing): `{ order, then, doing, at, target, why, wait, until, follows, reason,
  enemyAhead }`. `follows`: `free` (no order) / `yes` / `preparing` (the order stands and he is getting ready: his "following orders to
  attack planet1 by waiting and building up forces") / `no` (something else first). Reasons: on-way, battle, through, coming-home, to-post,
  at-post, in-reach (yes); gather, build-up, warning, late, no-ships (preparing); siege-first, in-flight, beaten, alone, unwelcome,
  shipyards, too-strong, enemy-coming, guard, intercept, nothing, other (no). It reads the same things the planner acts on
  (`admiralWaits`, `admiralNextMove`, `A.aim` / `A.why`, the fleet's siege / retreat).
- New optional admiral fields (no `upgradeWorld` needed): `A.back` (why he is going home: `called` / `beaten` / `alone` / `unwelcome`; set
  by `sendAdmiralHome`'s new last argument and by the Come home order, cleared when he next sets off) and `A.orderAt` (when the order was
  given: a flight that began before it is `in-flight`, a siege joined before it `siege-first`). A recall the game set itself (18 Dec: a
  retreat stopped by a siege) is not shown as the player's Come home: the order stays as given.
- Page (`src/galaxy/app.js`): `admiralStatus(A)` holds the sentences (one per reason; never that admirals look for even fights: a test
  greps for it), `admiralStatusRow` adds a **Status** row (tag `.st-yes` green / `.st-prep` blue / `.st-no` amber + sentence) under Orders
  on the world's Admiral section, visiting admirals, the fleet panel and Fleet and admirals; `admiralStatusShort` puts "not following
  orders for now" / "getting ready" in the folded Admiral section's title (own admirals) and under the name in Your admirals. `ORDER_TEXT`
  is now just the order (Come home shows "then back to: …"; the "held too strongly" hint moved into the status); "Where" renamed
  "Doing now"; the order toast adds the status when it isn't a plain yes; `toast()` stays up longer for long text.
- Checked: two galaxies of 8 with every order button in use, every admiral every hour (7,541 reports): never without a report; "other"
  (no better reason than "something else first") 1 time. Before `A.orderAt`, 14 "Fight a player" reports called a flight begun under the
  old order "not following" with no reason; now `in-flight`. Screenshots (offline page, sim world): Fleet and admirals, a world's Admiral
  section (called to Fight P0 but held by a siege), Your admirals. Tests: `test-world` (the report in a siege, every reason of its kind,
  a sentence for every reason).

**Pod and horror death bursts doubled (owner, 19 Dec 2026, on the numbers below: "i don't want to buff rift engine damage though, damn but
i want them to do the same damage, can you make horror pods have twice as many projectiles on death of the pod and death of the horror what
does that look like?"; then "thats much better, make it live and say in the patch notes that horror pods bursts were underwhelming for
something that was supposed to be a destructive suicide unit that damages your own ships and enemies")**, **live 19 Dec 2026** together
with the bursts going off on fighters (entry below). Before going live: `npm test` passes; `npm run bench -- 1000` identical to before
today's changes (248,825 block deaths, 4.28 MB gzip: the bench has no pods or rifts).
- `blocks.js`: `HORROR_POD.count` 120 → **240**, `HORROR_DEATH.count` 60 → **120**; damage 150 / splash 8 unchanged (= the rift's, which is
  unchanged). Pod tooltip and designer warning read the count.
- Pod ships vs equal-credit-share mixed fleets (`weapon-roles` `fight`, pod side's score = enemy share lost − own share lost), ×1 → ×2:
  outvalued 0.4:1 seeds 1/2/3: −0.75/−0.25/−0.65 → −0.17/−0.27/−0.15; even: −0.18/+0.06 → +0.03/−0.04 (seeds 2/3); outvaluing 2:1:
  +0.86/+0.77 → +0.86/+0.14. Fits the role (good when outvalued, bad when you outvalue). Replays sent: `pods-double-before.html` /
  `pods-double-after.html` (`--replay-pods 0.4 1 … mixed`; pods burst at 50, 57, 63, 71, 73, 76, 80 s after).
- `tools/test-designer.mjs` horror-body test failed after the doubling: one tick, 1.84 blocks in, a wreck chunk flung at 36 blocks/s
  into a horror (pushed clear the next tick). The test now skips debris faster than 30 blocks/s (unavoidable); passes (0.29 deepest).

**Bursts go off on fighters again, rift too (owner, 19 Dec 2026, on the entry below: "No they should still burst on fighters maybe I
haven't balanced pod damage since the health increase, how much do the horror attacks do and how much does a pod burst do? Maybe the pod
bursts just need higher damage and aoe can you show me pods bursting near ships?")**, **not live yet** (on `v3-dev`). Supersedes the
pass-through below (never live). **Live 19 Dec 2026** with the doubling above.
- `voidFighter()` (`battle.js`): a `K_VOID` or `K_RIFT` projectile goes off on the first fighter in its way (any side's, never a horror:
  `fighterOnSegment(…, anyone = true)`) before the hull it would hit; the usual blast, centred on that fighter. `voidThrough` removed.
- Numbers told to him: pod burst 120 projectiles (horror death 60, rift 2,000), each a blast of 150 at the centre falling off (f²) to 0 at
  8 blocks, ~5,000 hp spread over a solid hull, never kills a whole armour block (330) in one hit; horror bolt 1,800 spent on the nearest
  blocks (4 blocks), 3 mouths ~1 a second; fighter 600 hp (fighters didn't get the ×3). Pods came 8 Dec, after health ×3 (6 Dec), but
  copied the rift's 150 / 8 blast, set before it. Per projectile on solid armour (flat calc, `/tmp`): 300/10 = 3.1× hull damage, 600/10
  = 5.9× (21 armour blocks destroyed), 600/12 = 8.5×, 1,200/12 = 13× (kills fighters within 3.5 blocks).
- Pods vs carriers seed 1: bursts killed 82 fighters. Replay sent: `pods-near-ships.html` (`--replay-pods 0.4 1 … mixed`; pods burst at
  50, 57, 65, 65, 66, 67, 75 s). Asked him for burst numbers.

**Interdimensional projectiles tear through fighters; rift too (owner, 19 Dec 2026, on the entry below: "nice make rift engine do damage
to fighters too, they didn't seem to do much damage to fighters? i was imagining a whole wave of fighters wiped out by a burst(aoe not big
enough? the damage seems high?) i don't want damage to ships increased noticeably though and my rule that damage has to be the same for
everything still applies")**, **not live yet** (on `v3-dev`). Replaces the "goes off on the first fighter" change below (never live).
- Why the first fix was weak: each projectile spent itself on one fighter, and 150 damage is a quarter of a fighter's 600 hp.
- Change (`battle.js`): new `voidThrough()`: a `K_VOID` (pod burst, horror death burst) or `K_RIFT` projectile does its full damage
  (`P.dmg`, 150, the same a block at the blast's centre takes) to every fighter it passes (any side's, angel/dragon/witch too, never a
  horror), up to the hull it hits, and flies on; skipped for a fighter behind the step's start (no double hits). The blast on hulls is
  unchanged (same numbers, same code), so damage to ships per hit is exactly as before. `fighterOnSegment` back to as it was.
- Tried and not taken: 600 damage / 4-block splash (same total hull damage in a flat sum, `/tmp` calc) killed hardly more fighters than
  pass-through at 150 (pods vs carriers, seeds 1–3: 122/126/186 vs 110/112/155 kills) and kills several hull blocks per hit where 150/8
  kills ~none, so it would have changed ship damage.
- Measured: rift ship vs 9 carriers (`/tmp/t/rf.mjs`-style count, seed 1): fighters alive after the rift opens at 70 s:
  old 307 → 239 → 145 → 123 → 99 (10 s steps); new 277 → 208 → 71 → 18 → 2 → 0.
- `tools/weapon-roles.mjs --replay-rift ratio seed out.bin [target=carriers]`: one 130×230 rift ship. Replays sent: `rift-before.html` /
  `rift-after.html` (`--replay-rift 6 1`), `pods-vs-fighters-after-2.html` (`--replay-pods 0.5 1 … carriers`).

**Pod and horror death bursts hit fighters (owner, 19 Dec 2026: "horror pods and the horrors don't do damage to fighters can you fix
this")**, **not live yet** (on `v3-dev`).
- Cause: `K_VOID` projectiles (a pod's burst, and `horrorBurst` when a horror dies) only checked hulls and wrecks (`sweep`), so they flew
  straight through fighters; their blast only reached fighters within 8 blocks of where they went off on a hull. Measured (6 pod
  gunships vs 6 carriers, `/tmp` script, seed 2): bursts did 439 damage to fighters in a whole battle, 0 kills.
- Horror creatures' bolts already hit fighters (same test: 128–253 fighters killed by bolts), but a mouth shoots a ship in its third
  first, a fighter only when none is there; asked him whether close fighters should come first: "Leave as is".
- Change (`battle.js`): the `K_VOID` branch also looks for the first fighter on the step (`fighterOnSegment(…, anyone = true)`: any side's
  fighter or angel/dragon/witch, never a horror, `Fi.hor === 1`) before the hull it would hit; the blast (unchanged, `voidDmg`, hurts
  everyone) goes off centred on that fighter. Rift engine projectiles unchanged (still fly through fighters).
- After: bursts did 72,260 damage to fighters, 123 kills, same test. Patch note `2026-12-19-pod-bursts-hit-fighters`.
- `tools/weapon-roles.mjs --replay-pods ratio seed out.bin [target]` now takes a target fleet (e.g. `carriers`). Replays sent:
  `pods-vs-fighters-before.html` / `pods-vs-fighters-after.html` (`--replay-pods 0.5 1 … carriers`, old and new code).

**Purist Regime: purge wording (owner, 19 Dec 2026: "change the text for purist regime it reads like you can only purge a species once on
one planet but you can do it as much as the player wants")**, text only, **live 19 Dec 2026**.
The rules were already unlimited (`purgeProblem()` in `src/world/world.js`: any species but your own, on any world you hold, whenever some
live there). Reworded to say so: the Government card (`short` and `what` in `src/world/government.js`), the Basic tutorial
(`src/galaxy/tutorial.js`) and the Citizens hint in the world panel (`rebellionRows()` in `src/galaxy/app.js`). Patch note
`2026-12-19-purist-wording`. No battle or rule change, so no replay; checked with `npm run build` only.

**Admirals: fleets going home stop at their own besieged worlds; no turning straight back; Fight a player gathers; the admirals'
journal (owner, 18 Dec 2026, his live game's balance data and three screenshots: "why would his ships be leaving at about the same time the
battle started the green ships had about 3 times the value of purple ships? also can you try and find other bugs with the admirals.
like admirals not going the way they should of, or going back and forth doing nothing or waiting for no reason etc if you need different
information in the balance data make that change too")**, **live 18 Dec 2026** (with the white flag below).
*His answer (18 Dec, on seeing it):* "admirals are allowed to build strength as that is doing something if they actually are building
strength by waiting for reinforcements. they are also allowed to go back forth a little but there would have to be a good reason to turn
around going back and forth 3 times in a row sounds like a huge waste… to make it more obvious which ships are retreating can you put a
small white flag next to their fleet on the galaxy map and make it live. save the choices for later as i don't have time now".
*White flag:* `retreatFlag()` in `src/galaxy/app.js`, drawn upright beside the chevron of every fleet with `f.retreat` (beaten, or called
home: the panel tags both "retreating"); a line in the map key (`index.html` `.legend`). Checked in headless Chrome on the offline page
with a sim world holding two retreating fleets and one attacking (flags on the two, none on the third).
*Still to ask him (saved for later at his word):* choices (a) and (b) under "Not done, asked" below.
*What happened in his game (day 3, 07:05–07:12):* Tiff's four admirals (202 ships, 408,858 cr) attacked Xaniophe (Leigh: 57 ships and
defences, 506,229 cr) and were beaten at 06:05 (b3285; lost 303,659 against 62,226). Admiral Brann Bronzebeard's 18 Drones and his own
ship (77,929 cr) were flying home Xaniophe → Coremir II → Quinorlon II → Ironforge. Leigh's Admiral Aldric Goss (9 Mini Cubes + his ship,
30,016 cr) followed and opened a siege at Coremir II (Tiff's, 6 ships) at 07:05; Brann's fleet reached Coremir II minutes later and flew
straight on. Cause: `planEvent` gave every fleet at a friendly stop that isn't its last `pass`; the 18 Dec siege hold only held ships
parked there. And nobody's plans saw a fleet going home at all (`u.retreat` skipped everywhere, no `coming` entry), so Goss counted
6 ships at Coremir II. Goss shows "Coming home…" because Leigh pressed Come home after he had set off (a Come home never turns a fleet
in flight; at Coremir II the siege hold keeps him for the battle).
*Changes (all `src/world/world.js`):*
1. `passStops()` in `planEvent`: a fleet flying on through a world of its own side lands (`join`) when `siegeHeld` there (a siege with
   its enemies in it). `fleetArrives`: a retreating admiral stopped like this gets `A.recall = true` (he goes on home after the battle),
   and the log says "…stopped at X on its way to Y: X is under attack, and nobody leaves a world under siege."
2. `council()`: a fleet going home is put in `coming` at home and (`pass: true`) at every world of its side on the way; `side(id, by, open)`
   counts a `pass` entry only for a battle whose siege is open when it gets there (hostile: his own arrival ≤ its eta ≤ the battle;
   friendly: the enemy's eta ≤ its eta). `attackOdds` likewise. Switch: `PLAN_OPTIONS.homeSeen`.
3. No turning straight back: `A.came = { from, to, n }` set when he sets off (cleared by any siege ending where he is, and when sent
   home); in `warPlan` a candidate whose first hop is `A.came.from` goes to `pickBack` unless `turnOk` (why defend / repel, a siege at
   the target, or an enemy on its last lane to a world of his side: `pinned`); `pickBack` is used only when nothing else is picked.
   Gathering back the way he came the same, unless the waiting ships would double his fleet. Switch: `PLAN_OPTIONS.noTurn`.
   `admiralRoute` (Attack order): once turned for home to gather he finishes the trip (`homeward`).
4. `admiralRoute`, Fight a player: `warPlan` never weighed going home with `foe` set, so a too-weak admiral sat on `muster` wherever
   he was (seed 4: one ship for 41 h with 285,936 cr waiting at home). Away from home with ≥ `PLAN_GATHER` of his fleet waiting: home.
5. Balance data: `traceAdmirals(world, fn)` / `noteAdmiral` (a WeakMap on the live world object: copies for look-ahead write nothing):
   one `kind: 'admiral'` line per go / home / stop / order / turned / gone, with why, the order and the odds he counted on
   (`odds: [his side, enemy, hours to battle]`); hourly snapshots get `admirals[]` (who is parked with ships and why,
   `admiralStates`); the download carries `world` (the whole saved game, for replaying a situation with the game's own code).
   `server/game.mjs` hooks it up; admiral lines aren't counted as snapshots. Fields: `src/world/balance.js`.
*New tool:* `tools/admiral-audit.mjs` (whole galaxies via `sim-war.mjs`, every admiral followed hop by hop: passed a besieged own world,
X → Y → X with nothing done, three in a row, stuck, idle spells by reason, attacks rated hopeless at battle time);
`sim-war.mjs --orders all` (random none / attack / defend / fight a player / come home at each login).
*Measured* (8 players, 15 worlds, 3 shipyard worlds, 8 days). Audit, 8 galaxies, no orders: flew on through own besieged world 38 → 0;
X → Y → X 1,367 → 455 (109 → 36 per 100 admiral-days); three in a row 262 → 29. With every order button in use: 1,096 → 554, 219 → 35;
spells of 12 h+ on `muster` 22 → 1 (parked hours on muster 1,147 → 349). `sim-war`, 48 galaxies, no orders, old → new: player battles
3,629 → 3,714; within 1.5 : 1 true strength 71% → 69% (inside the noise: 73 → 69 on 16 galaxies, 70 → 69 on the other 32); shipyard
worlds lost 112 → 92; fleets disbanded 106 → 83. Orders `all`, 16 galaxies: shipyard worlds lost 81 → 66, close 47% → 47%.
*Not done, asked:* (a) `PLAN_OPTIONS.stopNear` (off): stop too when an enemy is on its last lane to that world but no siege has
started (122 such passes in 8 galaxies; 16 galaxies with it on: battles 1,243 → 1,316, shipyard worlds lost 30 → 24; it would also make
a Come home wait there, which changes the 18 Dec "no enemy there: free to go"). (b) Come home turning a fleet round in flight.
*Also seen in his data, no change:* Tiff's admirals (Fight Leigh) lost 480,000 cr for 69,000 in four attacks on Leigh's fortified
worlds at 0.56–0.81 of the defenders' credits; the balance file couldn't show what they counted on when they set off (defences are
built at once, so they can appear after an attacker commits). The journal's `odds` will show it next time.
Tests: `test-world` (the siege stop, the audit on 3 galaxies, the journal), `test-server` (journal and `world` in the download).

**Follow-up (owner, 18 Dec 2026: "my start from doesn't have any of my designs on it i want my current shipyard designs to be on it for
both normal shipyards and merchant in case i want to turn a normal ship into a merchant ship… make it glow bright red instead that will
stand out more than blue")**, **live 18 Dec 2026**. `designerInfo()` now also sends the other kind's shipyard designs (yours, in a shipyard or
merchant shipyard) with `merchant` and `startOnly` (startOnly ones skipped by the designer's test-battle lists); `addYardTemplates`
shows "Your shipyards" and "Your merchant shipyards" in both ship and merchant designers (own kind first; defence designer as before).
Loading keeps the design's name. Highlighted route: `#ff2a2a` in `<g class="route-hi">` with a red drop-shadow glow; table row red.

**Trade route highlight + merchant ships in Start from (owner, 18 Dec 2026: "the start from menu of merchant ships should include
other merchant ships from merchant shipyards i have. on the trade screen it helpfully has all my trade routes but i can't tell them
apart i want it so i can click on each one and it highlights the trade route by changing the colour of that route")**, **live 18 Dec 2026**.
Start from: `designerInfo()` (galaxy/app.js) now marks `yard` for designs in `P.myards` as well as `P.yards`; in the merchant
designer the group is labelled "Your merchant shipyards" (`addYardTemplates(list, defence, merchant)`, designer/app.js). Trade
overview: `tradeHi` = the picked route's home world; clicking its row in the route table (`data-thi`) toggles it, clicking a route's
home world on the map picks it; `renderTradeMap()` draws it cyan `#3ee0ff`, width R·0.014, on top, others fade to 0.4. Reset when
the trade map opens. CSS rows `.route-row` / `.hi` in galaxy/index.html. Patch note `2026-12-18-trade-highlight`.

**Siege hold only with enemies there (owner, 18 Dec 2026: "Sorry I think I've said before it's ok if ships with no enemies leave but if it does have enemies then it definitely can't leave. Can you fix this bug then make it live")**, **live 18 Dec 2026**.
Narrows the entry below: `siegeHeld(world, P, who)` = a siege at P **and** `enemyHere(world, P, who)` (horrors, a hostile
garrison stack, or any hostile siege fleet, even one with no ships left besides an admiral's flagship). Callers pass the player
(`mayLeave`/`holdReason` who, `admiralRound`/`admiralWaits` A.owner, `sendFleet` pid). Texts now say "with your enemies in it".
Test: recalled admiral held while Bo's fleet is in the siege, no hand-sent ships; Bo's fleet removed (siege still there) → he goes
home. `test-world` 1,427,000 checks passed; full `npm test` before going live.

**Nobody leaves a world under siege (superseded above: only with enemies there) (owner, 18 Dec 2026: "my player said an admiral left a siege at a planet admirals or anyone can't leave once a siege starts")**, live 18 Dec 2026 with the change above.
Cause: a world's siege only held ships there through `pinned()`, which needs an enemy fleet *with ships* in the siege and is
skipped by the `settleSwap` tie-break; and a parked admiral going home (`admiralPlan` → `{ home }`: Come home / `A.recall`,
or no ships left) went straight to `sendAdmiralHome()` with no check at all. Fix (`src/world/world.js`): new
`siegeHeld(world, P)` (any siege at P); `admiralRound` skips a parked admiral there (a recall stays set and runs after the
battle), `mayLeave` refuses (garrison groups and fleets moving on), `sendFleet` refuses with "A siege is under way at X",
`holdReason`/`admiralWaits` return `'held'` (texts in `galaxy/app.js`: world panel, Fleet and admirals). Rally points
already stayed (`dispatchRallies`). Not changed: retreats after a battle, arrivals sent home on peace, merchant trips.
Test (`tools/test-world.mjs`, admiral orders): recalled admiral parked at a besieged world stays, no hand-sent ships,
leaves once the siege is gone; the check fails on the old code. `test-world` 1,426,998 checks passed. No battle change (no replay).
Patch note `2026-12-18-siege-hold`.

**Population list in the Species window (owner, 18 Dec 2026: "can we have a population menu(combine it with species) of some sort that shows how pop growth/housing/and the ability to buy domes and vats cause it's tedious having to go to each world and see if they need more housing").**
- The top button and window are now **Species and population**. Under the picked species (if any), before "Your species": *Your worlds' population*: a summary line
  (citizens / housing on all your worlds, total growth an hour, how many full / nearly full, when the next free dome goes up), a "Each button builds [n]" box with
  dome and vat prices, then one row per world you hold: name (click = close the window and show it on the map), domes · vats, citizens / housing with a bar, Full /
  Room for N (amber under 10% room, red when full), growth an hour (vats included; "needs domes" / "nobody to grow: build a vat"), and **+n dome / +n vat** buttons.
  Full worlds first, then fullest. Count goes back to 1 after a build (as on the world panel).
- Code: `populationHTML()`, `refreshSpecies()` (redraws while open when a count, credits/500, research or vats change; not while typing in the box), `popNow()`
  (growth maths moved out of `citizensPanel` so both agree) in `src/galaxy/app.js`; CSS `.pop-*` in `src/galaxy/index.html` (phone: buttons on their own line);
  Basic tutorial text names the new button. Builds go through the existing `buy` action (`buyBuildings`), so no server or save change.
- Checked in headless Chrome at computer and phone size (no page errors; +3 domes built from the list took the right credits). Patch note `2026-12-18-population`.
  **Live 18 Dec 2026** (owner: "great work, make it live"; `npm test` passed).

**Fix: unarmed merchants outrunning pirates kept their cargo (owner, 18 Dec 2026: "merchant fleets that get away from pirates still count as losing (in theory pirates could just keep chasing and get all loot eventually the only way to stop pirates from getting loot is to destroy them) running away is still good for unarmored merchant ships in case the merchant ships win and then the merchant fleet can keep more resources"; then "if the time runs out merchants win that's fine")**. LIVE 18 Dec 2026.
- His screenshot: 1 pirate vs 1 unarmed merchant, 296 s, nothing lost, "got away from pirates… This trip now pays 3,168 cr". The merchant outran the pirate,
  so the battle ended **stalled** before `escapeMerchants` marked it escaped; still in the battle, it counted as present, so `ambushEnds` let the merchants hold.
- A first attempt (pirates holding the field always win, even against armed merchants at the time limit) was wrong for him and reverted (commit 3b48f23).
- Fix (`readBattle`, `src/world/battleSetup.js`): a merchant ship still in the battle at the end with no weapons counts as `escaped`. So pirates holding the field win
  unless an **armed** merchant is still fighting (time limit / stall with armed merchants: merchants hold, as before); when merchants hold, the runners sail with their cargo.
- Tutorial Pirates page wording; patch note `2026-12-18-running-merchants`.
- Then (owner: "that should work and maybe make it 60 seconds of no damage before a battle ends just to cover our assess. make it live"): stall end 20 s → **60 s** for
  every battle (`STALL_TICKS` = 600 in `src/sim/battle.js`). `npm run bench -- 1000` old vs new side by side: identical (244 s, survivors 98 vs 44, 248,825 block deaths,
  12.73 MB; it ends by destruction). Only battles that stall run up to 40 s longer. **LIVE 18 Dec 2026 (with the fix above).**

**Merchant ships without cargo (owner, 18 Dec 2026: "merchant fleets should be able to be built without a cargo hold or cloning vats (so pirates attack a fully armed merchant fleet with no cargo by as a trap) make it live when your done")**. **LIVE 18 Dec 2026 (owner: "make it live").** No battle or save-format change; applies to the running game at once.
- `merchantProblem()` (`src/shared/shipStats.js`): dropped "needs at least one whole Cargo hold or Cloning vats unit"; thrusters on the outside still required.
- `registerDesign()` (`src/world/world.js`) takes `merchant` (5th arg) and only reuses a design entry of the same kind, so a warship design put in a
  merchant shipyard gets its own `merchant: true` entry instead of turning the warship entry into a merchant (trade.js passes `true`). Old saves: merchant entries already carry `merchant`.
- Merchant shipyard picker (`src/galaxy/app.js`): library designs no longer need holds/vats to be listed for merchant shipyards (warship shipyards still refuse them). Hints updated.
- Battles unchanged: an armed merchant already fights instead of running (`escapeMerchants` skips ships with guns). Empty trips sail and pay 0;
  an ambush fought off by an empty fleet reads "They carried no cargo." (`ambushEnds`, pirates.js). Pirates who win get nothing.
- Patch note `2026-12-18-empty-merchants`. Checked with `npm test` only (no replay: battles don't look or play differently).

**Chat emoji: the space snake (owner, 18 Dec 2026: "my friend wants an emoji for the chat. a snake with a space helmet")**. **LIVE 18 Dec 2026, 15:4x Sydney (owner: "make it live").** Page only: no server, rules or save change.
- `src/galaxy/chat.js`: `EMOJI` table (one entry, `spacesnake`, an inline SVG drawn for it: green coiled snake, glass dome helmet with
  antenna and metal collar). Messages are still plain text; `:spacesnake:` is what's sent and stored, and `emoji()` swaps it for the picture
  after `esc()`/`link()` (unknown `:codes:` stay text). A message that's only emoji shows them 56 px high; inline 1.8em.
- Snake button beside Send opens a tray of the emoji (`#chat-emo`); a tap inserts the code at the cursor. Pop-ups (toasts) show "[Space snake]".
- More emoji: add a line to `EMOJI` (lowercase letters/digits name, SVG). Checked in headless Chrome with a stub chat (no tests needed).
- Patch note `2026-12-18-space-snake`.

**Fleet stances renamed Fleet and admirals; admirals commanded from it (owner, 18 Dec 2026: "can you make it be called fleet and admirals,
and can it be even another place you can command admirals it would be handy because it has the full list of admirals you can quickly scroll
down and see which admirals are doing things you don't want and change them")**. **LIVE 18 Dec 2026, 13:1x Sydney (owner: "make it live").** Page only (no rules or save change).
- Button, window title, tutorial line, today's patch note (`2026-12-18-admiral-stances`, retitled "Fleet and admirals: command every admiral
  from one list"). Old patch notes keep the old name.
- Each admiral's row (`admiralStanceRows` in `src/galaxy/app.js`): ship's stance and start, then Where (`admiralWhere`), Orders (`ORDER_TEXT`),
  Heading for (`admiralPlanText`), the panel's order buttons (`admiralOrderRows`: Independent command, Attack…, Defend…, Come home, Fight a
  player) and Show on the map. Clicks handled on `#orders-list`; Attack… / Defend… close the window, centre the admiral's world and pick on
  the map; `ordersReturn()` reopens the window at the same scroll after the pick or a cancel (map click, empty space, Esc, Cancel).
- Checked in headless Chrome at computer and phone sizes: Fight a player and Defend (pick on the map, window back) set the orders; no errors.

**Admirals' ships get their own stance and start position (owner, 18 Dec 2026: "is there a way to give my admiral ships stances and
positions?")**. **LIVE 18 Dec 2026 with Fleet and admirals (owner: "make it live").** Before: only inside Redesign the admiral's ship (the designer's stance and start
boxes); Fleet stances didn't list admirals' ships, ready-made ones were always Front line / Auto, and a level-up put it back.
- Now kept on the admiral (`A.stance`, `A.place`; absent = the design's, so no `upgradeWorld` default and nothing changes in the running game
  until a player picks). `setAdmiralStance(world, pid, aid | 'all', { stance, place })`, `admiralStance(world, A)` in `world.js`; server action
  `admiralStance`. Stays through level-ups, ready-made and level-default ships; a redesign by hand clears it (the designer opens on the current
  ones and its choice counts). From the next battle; private (no log). New admirals start on their design's.
- Battle: `planEvent` puts `stance` / `place` on the admiral's group only where they differ from the design's; `makeBattleScenario` adds the
  design once more with them, so admirals sharing a design differ. Sim untouched (no bench).
- Page: `admiralStanceRows` in Fleet stances under the designs (an "All admirals" row first with 2+, "Mixed" where they differ);
  `admiralStanceRow` in the admiral's panel and for visiting admirals. Patch note `2026-12-18-admiral-stances`.
- Measured (`tools/admiral-stance-demo.mjs`, level 4 ready-made ship, 60 v 60, 4 seeds, Front line / Auto -> Artillery / Back): starts 49-132 ->
  158-218 blocks behind its fleet's middle; nearest enemy in the first 90 s, median: 112 -> 208, 103 -> 117, 144 -> 165, 114 -> 110; his side's
  survivors 5, 6, 7, 7 -> 2, 1, 4, 5 (few seeds, but holding the ready-made ship back may cost its fleet). Replays sent: seed 5 before / after.

**Swing: a ship builds up to its turn rate, the slower it turns the longer that takes (owner, 17 Dec 2026, on the entry below: "39/s is
not fast though? 300 is the fastest that's a tenth of the fastest turning ship"; the cube that looks too agile: "The big Admiral Cube";
then, shown a first version (30 deg of build-up for every ship: 39 deg/s reached full rate in 1.5 s): "I like ships being shot up and
getting faster that's cool. Make it even harder to reach a full turn they still seem agile so a 300/s needs to very clearly out manuavuer
something that's about 10 times slower turn rate at 39/s")**. **Live 17 Dec 2026** (owner: "patch notes should be added acceleration to turning rate, turning rate matters more now and make it live good job"; the patch note was reworded to that: title "Turning now has acceleration").
- Why a 39 deg/s hull looked nimble (re-fight of b705, the Admiral Cube second by second): hulls started and stopped turning at once, so
  it flicked its nose from full rate one way to full rate the other 55 times in 88 s (Skirmisher range bands and crowd steering each
  change the heading it wants), at 33 speed (the cap) all the while; and its rate climbed 39 -> 59 once 8% of its blocks were gone
  (armour shot off beside the mega thrusters opens them to the side). **He likes ships turning faster as they're shot up: kept.**
- Change: `MOVE.swing` 0.52 rad (30 deg) and `MOVE.swingMax` 1.57 (90 deg), `swingOf(rate)` and `turnTime(rate, angle)` in `blocks.js`:
  a hull gets up to its turn rate, and comes off it, over swing x sqrt(top rate / its rate) of turning (at most swingMax), at a steady
  rate^2 / (2 x that angle). `battle.js`: `refit` puts the two accelerations in `mv` (`MV_AP`, `MV_AN`; they rise with the turn rate as
  blocks are lost), the steering (where `e.a` is set) keeps a spin in `e.va` (was unused on ships) and brakes to stop on the heading
  wanted. `MOVE.swing` 0 = off. Turn rates themselves unchanged.
- Quarter turn from rest to rest, was -> now: 301 deg/s 0.3 -> 0.5 s; 180 0.5 -> 0.9; 143 0.6 -> 1.2; 100 0.9 -> 1.9; 58 1.6 -> 3.8;
  39 2.3 -> 6.3; 20 4.5 -> 12.7; 18 5 -> 14.1; 8 11.3 -> 31.8. 300 against 39: 7.7x apart before, 12.6x now.
- Designer: new stat row **Quarter turn** (`analyzeDesign().quarterTurn`, `#s-qturn`) under Turn rate, tooltips say why; patch note
  `2026-12-17-swing` ("Big ships swing round slowly").
- Measured (`tools/turn-watch.mjs`, `--swing 0` against now, 3 Mini Cubes + Admiral Cube v 17 militia): Admiral Cube's average hull
  turning 21 -> 11 deg/s, time at its full rate 18% -> 0%, changes of turn direction 37 -> 15 a minute, fastest 59 -> 42; fight 88 -> 75 s,
  ships left 3:6 -> 4:4. `tools/melee.mjs mixed 1` (`--swing 0` against now): mix 0.31 -> 0.39, in 0.37 -> 0.49, past 0.23 -> 0.30,
  close-in ships got inside 67% -> 79% (a rout at 169 s instead of the 240 s limit). Bench 1000 v 1000 side by side: 244 s both,
  survivors 85:29 -> 98:44, block deaths 255,391 -> 248,825, 4.30 -> 4.28 MB, compute 14.73 vs 15.86 s (more ships alive).
- `npm test` first failed one Umbra check ("no joint of hers leaps": 8.4 blocks in 0.2 ticks at t 259.6): an old drawing edge case in
  `renderer.js` `witchFace()`, reached because the test battle plays differently: flying in past the blocks she was about to strike,
  they crossed the line dead behind the way she came and the shorter way round flipped mid-turn (her heading jumped 3.4 rad in one
  frame). **Fixed** (drawing only): the way round is settled by where the blocks are at her first strike. `npm test` passes.
- Replays sent: "Cube-turning-BEFORE" / "Cube-turning-AFTER" (first version) / "Cube-turning-AFTER-2" (this one); the pages open
  between the fleets (press Fit).

**Leigh's cubes and turn rate: measured, nothing changed yet (owner, 17 Dec 2026: "leigh has been building cubes that have a much
poorer turn rate than other ships but they seem very agile still i know they are fast but it seems like they turn quickly too")**.
From his balance-data export (66 battles), two new tools: `tools/design-moves.mjs <export> [owner]` (every design's turn rate, speeds and
accelerations each way) and `tools/turn-watch.mjs <export> "d46x3,d418x1" "d2x7,d1x6,d3x4"` (fights those designs and watches every
hull's heading each tick against its turn rate at that moment; `--out` writes a replay). Found: (1) the cubes don't turn poorly for
their size: Mini Cube frigates (9x9, back thrusters) 179-194 deg/s, frigates in his galaxy 105-282 (median ~172); Admiral Cube
battleship (27x29, mass 792, 4 mega thrusters wide apart on the stern) 39 deg/s, the other battleships 18-22 (a square has the least
inertia for its mass, and wide-set stern engines turn it); (2) no hull ever turned faster than its turn rate (re-fight of b705, 88 s:
0 ticks over for the cubes); (3) the rate rises as blocks are shot off (refit: less mass and inertia): Admiral Cube 39 shown, 51
average in that fight, 59 at most; Mini Cube 179 -> 202; (4) every ship here is at the 33 speed cap with the top acceleration (3.0),
and dampers stop a skid in ~0.5 s, so a hull's course follows its nose almost at once, whatever its mass; (5) Skirmishers are turning
100% of the time (kiting bands). Above ~150 deg/s (a quarter turn in 0.6 s) differences can't be seen. Options put to him; his answer
goes in the next entry.


**Chat fits above the phone keyboard (owner, 17 Dec 2026, with screenshots of two Pixels: "It's working on my phone a pixel but on my friends phone also
a Pixel the text field is slightly hidden by the keyboard")**, **live 17 Dec 2026** ("yes go live thankyou").
- His own was wrong as well, the other way: the window stopped short of the keyboard with the map showing under it. The height came from
  `visualViewport` at its resize event, which was not the final visible height on either phone.
- Now (`fitPhone`, `src/galaxy/chat.js`): while the chat is open on a phone the viewport meta gets `interactive-widget=resizes-content`, so Chrome shrinks the
  page itself and the window is pinned top and bottom; put back on closing, so nothing else changes. Where the keyboard still lies over the page
  (iPhones) the height that can be seen is used, re-measured 4 times a second while open.
- Also: the private chat's heading is shorter ("private, just you two"), it was cut off.
- Checked in headless Chrome at phone size with a pretend keyboard, both ways; a real keyboard can't be tested here: he checks on the Pixels.

**Chat (owner, 17 Dec 2026: "my game is overdue for a chat function it should be a separate button and it has the ability to chat to each player and
a group chat with everyone in it")**, **live 17 Dec 2026** ("Good job, make it live").
- Chat button in the top bar (first in the phone Menu), with a count of unread messages. Everyone, then a private chat with each player, latest first;
  bots and seats nobody has joined aren't listed. New messages also show as a toast. Computers: a window over the map, the game stays playable.
  Phones: full screen, list then conversation with Back. `src/galaxy/chat.js` (window and its styles), `Net.chat` in `net.js`.
- Private means private: messages are never in the world (every browser gets the world whole) but in `server/chat.mjs` and `data/chat.json`, and the
  server sends a player only their own conversations. The sender is the session's player. Message ids are times, so gaps in them give nothing away.
- Sent through the long poll (`cv` / `cm` on `/api/state`): only the people in the conversation are woken, and only new messages are sent. No game
  lock, so it works during battles. What's read is kept on the server: phone and computer agree.
- My defaults (he can change them): 500 characters a message, the last 500 messages kept per conversation, 10 messages in 10 s at most; a new game
  starts with an empty chat; the admin page doesn't show messages (they are readable in the file on the Railway volume); no delete or edit.
- The tutorial's card hides while the chat is open (it covered it), and comes back after.
- The game in progress: nothing in the save changes; the chat starts empty.
- Checked: `tools/test-server.mjs` (new: privacy, impersonation, bad input, flood, read state, instant delivery, restart, new game), storage / sync /
  ahead / orders tests, and three players in headless Chrome (1440, 1280, a 390 phone). No battle change, so no replay. Patch note added.

**Messages show on top of the ship designer (owner, 17 Dec 2026: "my player says they can't redesign their admiral is there a time when this is not
allowed?", then "just fix this bug and make it live")**, **live 17 Dec 2026**.
- Cause: `#toast` (z-index 3) and the `#update` refresh bar (6) sat under the designer's `.overlay` (10), so a refused order from the designer (the
  admiral's battle being worked out, `actDuringBattle`; a page out of date after an update) looked like a button that does nothing.
- Now: `openDesigner` / `closeDesigner` put the class `designing` on the body; with it both are fixed below the designer's toolbar at z-index 11 (so Save isn't covered)
  (`src/galaxy/index.html`). The refresh bar also says to press Save first there, as refreshing closes the designer.
- Found, not changed (offered): the admiral designer opens on the ready-made ship, whose cannons and point defence a new player hasn't researched, so
  its button is greyed out until those blocks come off.
- Checked: headless Chrome, both visible and on top at 1280, 1000, 760 and 390 wide, Save not covered; `npm test`. No battle, rule or save change.

**Tolls are paid on top; no hourly rate in the route planner (owner, 17 Dec 2026, with a screenshot of the planner's "Each trip" box: "hourly rate is
just confusing people you can remove it. also tolls should not reduce the trade income its just extra money for other players( canonically its already
compensated for by getting more trade from another empires planets) once this fix is done make it live")**, **live 17 Dec 2026**.
- Rule (`quoteTrip`, `src/world/trade.js`): `net = profit`. Each world on the route held by another player still earns its owner `TOLL_SHARE` (5%) of
  the profit, now new money on top instead of taken from the trip. His screenshot: 800 cr trip, 160 cr of tolls: he got 640, now gets 800; the other
  player gets 160 either way. So trade through other players' worlds brings more money into the galaxy than before (his call).
- The game in progress: `upgradeWorld()` sets `net = profit` on trips already out, so they pay in full when they come home. Nothing else in the save changes.
- Pirates: unchanged in credits (they take the trip's profit, nobody is paid its tolls); the tutorial no longer says "tolls included".
- Route planner (`tradeSide`, `src/galaxy/app.js`): "about N cr/h once trips come back" removed; the Profit row removed (it is the same number as
  You get); the Tolls row is now "Tolls earned by others … (extra, not taken from you)" under You get. Wording that said tolls are taken from the trip
  changed on the world panel, the Trade screen's hint, the route tour, the tutorial, and the Trade tips on the economy screen and leaderboard.
- Checked: `npm run build`, `tools/test-world.mjs` (1,426,983 checks; the quote and trip-home checks now expect the whole profit, plus a new check
  that a trip already out is paid in full after an upgrade). No battle change, so no replay. Patch note added.

**Frame and armour weigh what they cost (owner, 17 Dec 2026, after seeing each block's price with its thrusters counted: "health per credit should
be better for armour and frame than heavy armour i didn't even think about this can the weight of armour and frame be reduced so that the health per
credit ratio is the same as the health per credit price only")**, **live 17 Dec 2026** (owner: "make it live").
- Cause: carrying 1 mass at top speed (33) takes 1.55 cr of thrusters (0.75 at half speed; every thruster size alike), so with thrusters counted frame /
  armour / heavy gave 53 / 54 / 53 health per credit (price only: 135 / 110 / 90).
- Change (`BLOCKS` in `src/shared/blocks.js`): mass = 4/9 a credit for all three: frame 1 → 4/9, armour 2 → 4/3, heavy stays 4. Thrusters then add the
  same 69% to each, so the ratio holds at any speed: 80 / 65 / 53 at top speed. The designer's tooltip rounds the mass to 2 decimals.
- Measured, median of 20 generated ships, speed and turn rate: cruiser 20.1 → 27.7, 44 → 61°/s; battleship 12.2 → 16.5, 16 → 23; titan 7.1 → 10, 5 → 8;
  corvette, frigate and destroyer were at top speed already (destroyer turn 121 → 156). His 27×29 Mini Cube 31.7 → 33, 28 → 39°/s.
- No ship's design changes (owner, 17 Dec 2026: "i don't want to make any design changes to admiral ships or any ships just a simple weight change";
  faster ships are fine): `makeFlagship` lays ships out with the old weights (`layMass`, `src/shared/flagship.js`), or levels 1-3 would have come out
  different. Checked block for block against the old code: ready-made admiral ships levels 1-12, 20 generated ships of every class.
- Battles: Morenka (b296) fought again with 5 seeds: he wins all 5 both ways, 64–81 s → 60–81 s. Bench 1,000 v 1,000: survivors 87 : 38 → 85 : 29,
  block deaths 255,965 → 255,391, replay 4.25 → 4.30 MB, compute 16.2 → 19.2 s (one run each, side by side).
- `test-designer`: the far-from-the-middle check's window 10,500–11,500 → 9,500–12,500 (lighter destroyers chase further; still well past the old 8,191 limit).
- Found, **not fixed** (older than this change): in the test's maze of own defences a ship can wedge nose first on a wall's corner for good (pushing
  at 12-17 speed, not moving). Destroyers 1-40, 8 each: 6 of 320 stuck with the old weights, 5 of 320 with the new. The test's ship (destroyer 7) became
  one of them, so it now uses destroyer 5, which gets through with both.
- `test-designer`, Umbra holding on: the test destroys two hull blocks under her; she may now creep into the gap just after (as designed).
- `test-world`, free-for-all: its own copy of who holds a world lacked the 28 Nov rule (an owner's ally only holds it against its own enemies); added.
- `test-world`, neutral ground (2.0 rules): Cy's ship is a battleship now (both destroyers reached top speed, so the tie-break sent the other fleet).
- `test-world`, admiral teleport: "leaves no wreck" now counts the pieces before and after the teleport (the cut that disarms the ship can also
  sever pieces; what is already cut off the hub's hull has always stayed behind).
- Replays sent: Morenka BEFORE / AFTER (seed 1). Patch note added.

**Tried and turned down: Front line and Artillery holding again, with open ranks (owner, 17 Dec 2026: "I've had complaints from players that
there is no difference between artillery and front line and the other stances… front line seems the same as raider i still want to keep the new
dog fighting battles")**, **never live; taken back off `v3-dev` the same day** (his, on the replays: "that's a lot less cool of a battle", then
"ok it's better how it is now we will just leave it"). **The 14 Dec movement stands** (Front line and short-ranged Artillery fight on the move).
- What was built (commit `522e0c7` on `v3-dev`, reverted; the code is there if wanted): `MELEE.line` off so Front line held at 45% of main gun
  range and every Artillery ship at 60% of its longest weapon; holders parted for close-in ships 7 s / 160+ blocks ahead of them (`MELEE.open`,
  in `threadGap`, a wider gap between holders for 90 ticks); Front line dogfought an enemy close-in ship within 150 of it. He had picked "hold
  like before, but the formation must be penetrable by close-in ships (backing away, spreading out or dogfighting, whatever looks coolest)".
- Measured (`tools/melee.mjs`, mix over 40-160 s, seeds 1-3, moving -> holding): `mixed` 0.37 -> 0.26, `heavy` 0.43 -> 0.34, `line` 0.23 -> 0.11;
  2,576 ships 0.19 -> 0.15; close-in life after contact 36-41 -> 27-30 s (`mixed`). Plain holding with no parting or defending: 0.25 / 0.30 /
  0.09, so **the parting and dogfighting added almost nothing; holding itself is what loses the mixing.** New side v plain holding: even.
- Front line v Raider as live (told to him): Front line passes about a quarter of gun range off, 150-350 blocks past each target then the
  next one ahead; a Raider skims the hull (7-30 blocks) and runs right out the far side of the formation before turning; Raiders go in as
  columns ahead of the main body; Front line holds against defences and giant hulls. Alike on screen in a crowd. Offered and not taken up:
  Front line pushing through as a line abreast, slower, re-forming on the far side.
- Replays sent: `Stances-1-BEFORE-mixed-fleet`, `Stances-2-AFTER-mixed-fleet`, `Stances-3-BEFORE-line-only`, `Stances-4-AFTER-line-only`.

**Fleet credits include the admiral's own ship (owner, 16 Dec 2026, screenshot of Battle here: "Flamesoldier 3 ships, 5,676 cr": "it doesn't
look like admiral credits is included in fleet credits my fleet should be at least 15,000 credits. once this is fixed make it live")**, **live 16 Dec 2026**.
- Cause: the admiral's ship isn't in `fleet.ships`, and every total on the page added up only those. His fleet: 5,676 + 9,803 (ready-made) =
  15,479 cr, 4 ships. Display only: the ship was always in the battle, and the war council already counted it (`admiralValue`).
- Fix: `fleetWorth` / `fleetCount` / `flagOf` (`src/world/world.js`) used by the Battle here box (parked admirals' ships too: they were in the
  ship count but not the credits), map tooltips, arrow sizes, stacked fleets, fleet panel (Value, Ships list), Ships here, Your fleets. Admiral panel:
  new Whole fleet line. Leaderboard Force value and Ships in play (`shipsOf(…, true)` in `standings`) count admirals' ships.
- **Not changed, his to decide**: allies who arrive together draw lots by `s.together`, which still leaves out admirals' ships. Event log
  sentences ("3 of X's ships arrived") still count without the admiral.
- Tests in `tools/test-world.mjs`; checked on the built page (battle box, fleet, home world). No battle change: no replay. Patch note added.

**An ordered attack counted the admiral's own fleet twice (owner, 16 Dec 2026, first hours of the friends' game: "all of our shipyards
were built at the same time and the same cost… how come only 4 of our fleets launched?"; then, with the balance data: "one player is
attacking a 521 credit world and another player won't attack a 421 credit world")**, **live 16 Dec 2026** (owner, after reading the game's chat log: "it said he did order the attack, good job, you can fix the bug and make it live").
- Why only some launched (nothing wrong): after the first wave a fleet is 3 ships (up to 6,000 cr) + the ready-made admiral ship (9,803) =
  13,796–15,806 in his game. An admiral starts no fight worse than 1 : 1.5 (`PLAN_FAIR`), so he needs militia ÷ 1.5. His galaxy (seed 27437,
  14 seats, rebuilt from the seed: positions and militia ship counts match his screenshot): 2-lane militia worlds 22,805–23,490 (needs
  15,204–15,660), 3-lane 23,805–24,860 (needs 15,870+), 4-lane 25,017+ (needs 16,678+). Only homes 5, 10, 11, 12, 13 have a 2-lane
  neighbour; of the claimed ones 5, 10 and 11 launched (13 is Razz: 14,600, too little; 12 unclaimed). The rest go after the second wave.
- The bug: the fourth launch (home 3, Fenenmir IV; nearest need 16,363) can't happen without an order. `council()` counts a parked admiral's
  attack order at its target as if he had set off (so defenders see it); his own `warPlan` then took that entry for a friend on the way and
  judged the attack with twice his strength (debug: M 31,600 for V 15,800 against 25,995), so an order went at once against anything up to
  3× his fleet, against the 13 Dec rule and the panel's own text ("held too strongly for this fleet for now"). The same for a fair-warning
  notice (`A.notice`). Which player gave the order isn't in the balance data; the owner confirmed the order from the chat log.
- Fix: `goingTo` entries carry their admiral (`A`); `side()` in `warPlan` skips his own (`src/world/world.js`). Now: ordered at Morenka
  (25,995) with 15,800 he stays (muster, order kept) and sets off after the second wave (21,800). Test in `tools/test-world.mjs` (a world held
  by 2.25× his fleet: he waits). Patch note added. No battle code changed: no replay.

**Choose how many biosphere domes and cloning vats to build (owner, 16 Dec 2026: "can you make it so players can choose how many biosphere
domes and/or cloning vats they build")**, **live 16 Dec 2026** (owner: "sounds good, make it live!"). Before: buttons for 1 dome, ×10 domes or 1 vat. Now the Citizens
section has a row each: name and price, a number box, and a Build button with the total (free robbed vats counted first); "Not enough
credits" shows when it's too dear. The ×10 button is gone (type 10).
- `buyRow` / `buyQuote` / `buyN` (`src/galaxy/app.js`), `.buy-row` (`index.html`). The number survives panel rebuilds, goes back to 1 after a
  purchase (no accidental repeat) and on another world. Empty counts as 1, over 100 as 100 (`MAX_BUILDING_ORDER`, unchanged).
- Page only: the server's `buyBuildings` already took 1 to 100 at once; prices, rules, the save and battles are unchanged. Tutorial line
  reworded, patch note added. Checked in headless Chrome on computer and phone sizes; no replay (no battle change).

**Militia always pay 15% bounty (owner, 16 Dec 2026: "militia should be like pirates they should always pay 15%. make it live when your
done, don't bother to add a patch note")**, **live 16 Dec 2026**, no patch note as asked. Before: militia counted as a player with 1 world
(10% with 1 world, 5% from 4 worlds up). A typical 3-lane militia world (25,040 cr of ships) now pays 3,756 cr whatever your size.
`payKillBounties` (`src/world/world.js`); native rebels are militia, so they pay it too. Tutorial line reworded. Test "militia always pays
the top rate". No battle changed. The finished Version 3.0 patch note still says "Militia counts as one world".

**Commonwealth: +5% for every species, and the safe haven (owner, 16 Dec 2026: "the commonwealth I think looks weak on paper a simple fix
would be for them to gain 5% for every race instead of after the first"; "both the other governments get an ability as well as a bonus and a
unit, maybe commonwealth get an ability?"; "when a player with a commonwealth government loses a world 10% of their citizens leave to the
nearest world controlled by that player these citizens can exceed housing but more importantly it would be a mix of the citizens of that
world so that increases the amount of species on commonwealth worlds but only if they are losing planets so it's self balancing")**,
**live 16 Dec 2026** (owner: "Great work, Make it live"). He turned down my "Invite settlers" button ("just hit a button get stronger its not very exciting").
- Rule: losing a world by any way (players, horrors, rebels: all go through `capture()`) moves 10% of each species there (at least 1 of each
  with 1+ citizen) to their nearest other world in a straight line. They leave the lost world, so nobody is created. No other world: they
  stay. **Nearest world, shipyard or not, is his choice** (offered: nearest with a shipyard; his: "probably be close to the front lines adding
  even more strategy if the player wants to take advantage of it and build a shipyard there or not"). My default, told to him: no upper limit on the bonus (he didn't take up my +40%).
- Code: `economy.js` `COMMONWEALTH_REFUGEES`; `citizens.js` `refugeesFrom` (quote) / `refugeesFlee`; `world.js` `capture`; `admiralBonus.js`.
  Texts: government card, tutorial, Citizens section line, admiral panel, battle log, patch note `2026-12-16-safe-haven`. No save change.
- Measured before choosing (own estimate on current maps): Purist adds +28% income at day 3 with 4 worlds, +15% at day 7 with 8 worlds,
  +42% with 5 vats a world; +5% damage and health is worth about 5% more ships in an admiral's battles.
- Tests: `tools/test-world.mjs` "Commonwealth safe haven". Battles unchanged shot for shot, so no replay.

**Version 3 is live with players; testing is over (owner, 15 Dec 2026: "can you make note that version 3 is now live with my friends and
I'm not longer testing", "I'm now playing live with my friends so add a patch note for each change")**. Notes only, no game change, so no
patch note; on `v3-dev`.
- Patch notes: each change players can notice gets its own dated entry again (or a line in that day's entry). Ends the "one entry for 3.0"
  rule of 5 Dec; the `2026-v3` entry is finished. Why new entries: the "new" badge compares the newest entry's id, so lines added to the
  old entry would never show as new.
- He asked whether everyone trading or neutral sets off victory: **no**. `checkPlayers` (`src/world/world.js`) needs every world held (no
  militia) and all holders **Allied** with each other. Checked with 4 players holding every world: war / neutral / trading = no winner, all
  allied = all four win, all allied but one trading pair = no winner. Rule unchanged.

**New honours on the Leaderboards and the end screen (owner, 15 Dec 2026: "can you update leaderboards and the end game screen with new
achievements now that we have added so much more stuff")**, **live 15 Dec 2026** (owner: "once that is done make it live"). Screens and counting only: no battles changed.
- One list for both screens: `src/galaxy/awards.js` (`AWARDS`, `honoursOf`, `nearHonours`), 26 in three groups. New: Devastator, Giant
  slayer, Guardian, Living legend, Pirate hunter (War); Fortress builder, Merchant prince, Toll keeper, Great ancestor, Melting pot
  (Empire); Summoner, Mad scientist, Doomsayer, Firebrand, Tyrant (Strange powers). The end card leaves out Armada and Emperor (the throne).
- Leaderboards: a column for every honour plus Honours held; the cards moved below the table (26 pushed it off the screen); a card still
  sorts the table and scrolls to it. End card: Your honours (or the three closest), four more Your war tiles, Honours column.
- Counts (`stats.js`): `best`, `upset`, `held` (`noteFeats`; `backfillFeats` fills them once from the log of older saves, `stats.feats`),
  `pirates`, `summons`, `pods`, `rifts`, `armed`, `purged` (`noteCount`, from 0 in older saves), `stats.horrors`. Trade, tolls, citizens,
  species and admirals are read from the world, so they cover the whole game. `world.final` of a galaxy already won is left as it was.
- Piracy (owner, 15 Dec 2026: "only victory screen should have anything to do with … owning pirates. destroying pirates is fine"): Pirate king
  (most credits spent hiring pirates, `hired`) is `finalOnly`: the number is added to the rows by `finalize()` only, so live standings,
  Leaderboards (also after the win) and the Knocked out card never have it. The Leaderboards column is now "Pirates destroyed".
- "tyrant should be for most citizens purged": it already counted that; its words now say purged.
- Two fixes found on the way: a world overrun by horrors counted as a battle won for its defender (now nobody wins); bounty for pirates
  beaten off a merchant fleet was paid but missing from the Leaderboards' Bounty and Earned.
- Tests in test-world (honours, older saves, purge, rebels, pirates, a real battle with summoning ships); looked at in Chrome, computer
  and phone size, with a bot game's numbers.

**Players pick from every colour; no colour until picked (owner, 15 Dec 2026: "when players first start they should be able to choose from
every colour which means worlds should have no colour before chosen by a player and it should say which colours are already picked so
players can choose to stay away from picked colours")**, **live 15 Dec 2026** (owner: "make it live"). Screens and setup only: no battles changed.
- The cause: every empty seat held a placeholder colour from `CHOOSABLE_COLORS`, so a colour nobody had chosen was hidden from the list.
  Now an untaken seat is `NEUTRAL_COLOR` (`createWorld`, `addLatePlayer`; `upgradeWorld` does it to older saves' untaken seats) and its
  home world has no owner ring on the map, only the grey dashed starting-world ring.
- Claim dialog (`openClaim` in `galaxy/app.js`): all 18 colours; picked ones are struck through with the player's name and can't be pressed
  (still one colour per player). Nothing is preselected; if someone takes your colour while you're choosing, it says who.
- `colorChoices()` replaces `freeColors()`. Seats the admin names keep the name and pick only a colour (`isOpenSeat` is true while neutral).
- My default: bots get a colour at the start but it counts as free; if a person picks it the bot moves to a spare one (`claimPlayer`).
- Tests: test-world, test-server; checked in a real 9 player + 2 bot game in Chrome, computer and phone size.

**Big thrusters were plain squares in the designer; a check so new blocks can't be (owner, 15 Dec 2026: "I've noticed that when adding new
weapons or blocks they come up as just a plain square in the designer the new thruster blocks do this can you fix the thrusters then add an
instruction for future claude chats so it stops happening")**, **live 15 Dec 2026** (owner: "great work make it live"). Looks only: no numbers or battles changed.
- The bug: the same one as the summoning units' (entry below). Units skip `glyph()` and were drawn only from hand-kept lists of groups; the
  mega / giga / tera thrusters became units on 15 Dec and were in no list (their one-square pictures in `glyph()` never ran; removed).
- Fix: `analyzeDesign()` returns `unitGroups` = every unit that isn't a gun (replaces `podGroups`, `summonGroups`, `merch`), and
  `designer/app.js` draws from one table, `UNIT_ART`. New `thrusterUnit()` matches the viewer's nozzle: 2 rings and a blue core (mega),
  3 and violet (giga), 4 and cyan (tera).
- `tools/test-designer.mjs` now fails if any block in `BT` lacks a picture, a colour or a palette place, or a unit isn't handed over to
  draw. CLAUDE.md has the rule. Checked in screenshots: the three thrusters, and every other unit but the rift engine still draws as before.

**Smaller start (owner, 15 Dec 2026: "i'm still trying to lower the infinite curve of income scaling lets try the starting planet with
1000 citizens so 2000 income and 20,000 credits")**, **live 15 Dec 2026** (owner: "make it live"); npm test passes (`tools/test-server.mjs` now gives its test players 40,000 at setup, since it buys a lot). `HOME_CITIZENS` 2,000 → 1,000 (home world 4,000 → 2,000 cr/h; bots
8,000 → 4,000) and `STARTING_CREDITS` 40,000 → 20,000 (`src/shared/economy.js`; the 40,000 was his 7 Dec decision). Both are set when a
galaxy is made (`seedCitizens` / `createWorld`, `addLatePlayer`'s admin default), so the running game is unchanged until he replaces it from
/admin. Tutorial and server read the constants. `tools/test-world.mjs` updated (now reads HOME_CITIZENS where it had 2,000/1,900) and passes.
Patch notes: the "Starting out" line in Version 3.0.

**Thruster bug check (owner, 15 Dec 2026: "i recently did an update to thrusters creating the new mega thruster and giga thruster and
terathruster it took quite a while and i think i created a few issues, can you check for any bugs?")**, **live 15 Dec 2026** (owner: "great work make it live"). npm test passes; bench 1000 side by side vs 79510cd: identical
(survivors 87:38, block deaths 255,965, 4.25 MB; that battle has no unit thrusters), compute 15.6 vs 16.0 s.
- **Damaged unit thrusters lost too much push** (`exposure()` in `blocks.js`): a destroyed block inside a mega/giga/tera reset the
  "own unit" run, so every block behind it in that line stopped pushing that way (a tera mid-hull with one block of its 2nd column shot
  out: 16,250 thrust left instead of 18,750). A dead cell of the unit's own kind now keeps the run (units of a kind never touch, so
  it is the same unit). Changes battles with damaged unit thrusters. test-designer checks it.
- **Designer keys**: gigathruster W and terathruster D were also the WASD pan keys, so they panned and never picked the block. Now
  Z (giga) and . (tera).
- **Prices with decimals**: giga blocks cost 4000/9 each, so the palette showed "4000.0000000000005 cr" and design prices / flagship
  worths came out as 3999.9999… or 19,995.000000000007. `designCost()` and `analyzeDesign().cost` round to whole credits; palette and
  tooltip round too. test-designer checks.
- Checked and fine: every ready-made flagship (L1–12) and generated class is valid with no buried thrusters; viewer, upgradeWorld,
  defences, research. Not a bug but noted to him: players' ships built before 15 Dec with stacked thrusters or old one-block megas
  are much slower (upgradeWorld turns lone megas into plain thrusters).
- test-designer and test-world pass. Replays sent: "Thruster fix BEFORE" / "AFTER" (200 a side, seed 5, plus 3 generated
  dreadnoughts a side with gigas/teras; /home/claude/scratch/dread.mjs, not kept).

**Thruster sizes ×10 each, new terathruster (owner, 15 Dec 2026, after I explained the ready-made flagships could no longer be both fast
and worth their budget: "lets up the scaling of thrusters then. mega thruster 10 times the cost and thrust of new thruster giga thruster
now 10 times more thrust and cost than mega thruster each block of the 9 has 3 times the health of the mega thruster terathruster 10 times
the thrust and cost of gigathruster 4*4 block each block has 3 times the health of giga thruster. this way even big ships can have decent
thrust truly massive ships can still struggle that's ok")**, **live 15 Dec 2026** (owner: "Nice work we did it, make it live!"), with the entry below.
- `blocks.js` per block: mega 2×2 50 thrust / 100 cr / 3.75 mass / 120 hp (unit 200 / 400 / 15); giga 3×3 2000/9 / 4000/9 / 150/9 /
  360 hp (unit 2,000 / 4,000 / 150); new `BT.TERA` 25, 4×4, 1,250 / 2,500 / 93.75 / 1,080 hp (unit 20,000 / 40,000 / 1,500). Weight 10×
  a size too (my default, like the mega's own "10x the weight too", 22 Nov): thrust per weight the same for all four. `THRUSTERS` list.
- Designer key D, icon, tooltip (`unitThrHint`), errors; viewer var 40+ (4×4 nozzle, 4 rings, cyan core), flames 4.2×; galaxy colour
  and start list. `backUnits` tries tera, giga, mega in turn. Flagships: unit steps cheapest first; the `MAX_LEN` 60 limit of the entry
  below is gone again: ready-made ships are back to the old worth at fleet speed (L1 98%, L4 87%, L5 73%, L7 413k, L11 4.88M, map speed
  21–33); `fitThrust` works out whether a step can come off before taking it (undo/redo churn made level 11 take 7 s; now 0.8 s).
  test-world flagship checks back to their 13 Dec thresholds. npm test passes.
- Bench 1000 vs 1000 side by side vs live (64a0ef7): survivors 90:68 → 87:38, block deaths 250,835 → 255,965, 4.20 → 4.25 MB, compute
  16.4 vs 16.1 s. Replay sent: "Terathrusters AFTER" (the dreadnought battle; gigas and teras across their sterns).

**Thrusters don't push through each other; mega 2×2, new gigathruster 3×3 (owner, 15 Dec 2026: "i figured out the real issue with turn
rate because of how thrusters can work through other thrusters positioning doesn't really matter"; then, offered one-way thrusters:
"we make it so thrusters don't work through each other but they cost twice as much but are twice as effective make mega thruster a 4
block square each square has twice the health of a thruster make a gigathruster 9 block square with 5 times the thrust and cost of mega
thruster and twice the health mega thruster"; on tuning: "Make it so the designer gives the buried warning with the new thruster rule and
change the tooltips and tutorials as needed")**, **live 15 Dec 2026** (with the entry above). Measured first (/tmp script): a thruster pushed at full strength out of
every side it could see out of, through other thrusters, so a solid block behind the stern pushed forward, up and down at once and
turned as well as a spread layout (cruiser 95 vs 88°/s, full sideways speed).
- **Rules** (`blocks.js`): `exposure()` now lets a push out only through empty cells and destroyed blocks; a MEGA/GIGA block also through
  the run of its own kind next to it (its own unit: units of a kind never touch). Thruster 20 thrust / 40 cr (was 10 / 20), hp, mass
  unchanged. `BT.MEGA` is a `MULTIBLOCK` size 2 (per block hp 120, mass 3.75, thrust 25, cost 50 = the old unit's 100 / 200 / 15, my
  reading: he gave only shape and health); new `BT.GIGA` 24, size 3 (per block hp 240, 500/9 thrust, 1000/9 cr, 75/9 mass). Start blocks
  (no research). `isThruster` covers all three. Gimbal (0.5) and the soft turn cap unchanged.
- **Designer**: palette key W, icon, tooltips (thruster: "through empty space only… don't stack them"; mega/giga units), buried warning
  text ("buried and won't push… other thrusters included"), "must be whole 2×2 / 3×3 units" errors, tutorial thruster step, defence
  designer removes gigas too. Galaxy: colour, start-blocks list.
- **Sim / viewer**: unit thrusters skipped as guns (`refit`), excluded from flak's gun cost; viewer `unitPos` places mega/giga blocks
  in their unit (an old one-block mega draws as before); shader type 5 var 16+ (mega unit) / 24+ (giga) draws one nozzle across the
  unit; giga flames 3.2× (mega 2.2×). Old replays open; their stacked thrusters now draw as buried (the viewer reads today's rules).
- **Saves**: `upgradeWorld` turns any mega block not in a whole 2×2 unit (the old kind) into a thruster; stacked thrusters in players'
  designs stay and are buried (those ships get slower until redesigned; map speeds recomputed on load). Every non-custom admiral gets
  today's ready-made ship on load (was level 7+).
- **Generated ships** (`designs.js`): one thruster on the rearmost block of each row (was thrustCols stacked columns);
  `backUnits()` lays giga/mega units across the back (dreadnought and up only). Generated fleets got faster (frigate map 22 → 33,
  destroyer 13 → 32, cruiser 16 → 20, titan 8 → 7). **Flagships** (`flagship.js`): thrust steps = a thruster per back row, then
  backUnits; plating only while fast enough (`PLATE_SPEED` 1); past `MAX_LEN` 60 the hull grows taller, not longer (forward thrust
  per row is capped by the back face: a giga gave ~167 a row). Map speed 21 at every level, worth vs budget: L1–3 ~98%, L4 64%,
  L5 54%, L7 44% (281k), L9+ ~415k (was up to ~4.8M at L11). Told him; superseded the same day by the ×10 sizes (entry above).
- **Tests**: test-designer thruster blocks rewritten (unit thrusters, placement, outside rule), rift test's frigates made tough (they
  routed before the release now that frigates are faster); test-world flagship worth thresholds (L4 > 60%, high levels > min(40%,
  350k)), the war-council destroyers keep their old speed (3 in 4 thrusters swapped for armour). npm test passes.
- **Measured**: bench 1000 vs 1000 side by side: survivors 110:59 → 87:38, block deaths 249,165 → 255,965, 4.24 → 4.25 MB, compute
  16.1 vs 16.2 s. Replays sent: "Thrusters BEFORE / AFTER" (300 vs 300 seed 1: 242 s → 119 s, faster generated ships) and
  "Gigathrusters BEFORE / AFTER" (dreadnoughts with frigates vs cruisers).

**Soft turn-rate cap (owner, 15 Dec 2026: "getting ships to max turn rate seems very easy could we make this harder to do and maybe
even increase max turn rate")**, **live 15 Dec 2026** (owner: "make both changes live"; kept my default 301°/s). Measured first (`tools/turn-rate.mjs`, new): with the hard cap (raw turnK × torque ÷ I,
capped at 2.5 = 215°/s) every generated corvette sat on the cap (raw 2.75–7.7, median 4.7), and 4 corner thrusters put a frigate there;
destroyers and up never got near (cruiser 0.55, battleship 0.2). My default, told to him: `moveStats` (`blocks.js`, shared by sim and
designer) now gives `MOVE.turnCap` × tanh(raw ÷ turnCap) with **turnCap 3.5 (301°/s)**: near-straight for slow ships (destroyer
64 → 63°/s, cruiser and up unchanged), corvette median 215 → 262°/s (best 294), frigate median 157 → 144, frigate + 4 corner
thrusters 215 → 190; 90% of the top takes ~2.1× the turning thrust that used to reach the cap. Other options shown (turnCap 3: top 258;
4: top 344). Designer turn-rate tooltip and patch notes Ships line. Replays sent: "Turn rate BEFORE / AFTER" (300 vs 300, seed 1:
400 s → 242 s, both routs). `test-designer` now fails one Umbra check (an appendage tip snaps 17 blocks in 0.2 s at t 378 as she reaches
for a hull): an old edge case in `renderer.js` witchRig `swing()` (its branch flip at d·sd > 0.5 mid-reach), reached because the test
battle now plays differently; passes on the old numbers. Showed him (frames 1/50 s apart + page "Umbra-glitch"); he: "i couldn't see
the bug at all" but fix it. **Fixed** (drawing only, battles unchanged): `swing()` blends the two ways round (smoothstep over d·sd
0.2–0.8) instead of flipping at 0.5; test-designer passes. Bench 1000 vs 1000 side by side (old/new): survivors 110:59 → 90:68, block
deaths 249,165 → 250,835, 4.24 → 4.20 MB gzip, compute 17.00 vs 17.06 s (same). npm test passes.

**Version 2.0 is finished** (owner, 5 Dec 2026: "my friends and i have just finished playing version 2
of the game it was great fun… now it's back to testing and improving the game and making version 3").
Its code is frozen on **`v2.0-stable` (commit 7ddd91c, the last live 2.0 build): never change that
branch**, just like `v1.0-stable` (65fcad7).

**Branches.** Work for 3.0 goes on **`v3-dev`** (made from 7ddd91c). `main` is still the 2.0 build
until the owner says otherwise. Nobody is playing, so a push to `main` hurts no one, but the owner's
rules still hold: **show him first, push to `main` only when he says "make it live"** (merge `v3-dev`
into `main` then), and after any big change to how battles play send him a replay page. When 3.0 is
ready he starts a fresh game from `/admin` ("Replace the current game"), so 3.0 only has to load the
2.0 save without crashing, not keep it playable. Keep `v3-dev` in step with anything pushed to `main`.

**Before the 2.0 game is replaced**: its balance data (designs, weapons, battles; "Balance data" on
`/admin` → Download balance data) is the best evidence for 3.0's balance. Ask the owner for that file
when balance comes up; a replaced game starts a new file but old ones stay on the volume.

**Patch notes for 3.0: one entry, not one per change** (owner, 5 Dec 2026: "the latest patch note will be
version 3 and have a short summary of everything we have done in one entry"). Players last played 2.0, so
everything done on `v3-dev` goes into a single **Version 3.0** entry in `src/shared/patchNotes.js` (id
`2026-v3`, newest first, written for players): the first change of 3.0 creates it, every later change adds or
updates a short line in it (merge or reword lines so it stays a readable summary, grouped e.g. Battles /
Weapons / Ships / Galaxy / Screens). Don't add separate dated entries during 3.0. Set its date when 3.0
goes live. This replaces the "every update adds an entry" rule in "Working on the live game" until then.
(**Ended 15 Dec 2026**: 3.0 is live with players, each change gets its own entry again; see the top of this section.)

**First 3.0 changes live 6 Dec 2026** (owner: "all great changes make it live"): `v3-dev` fast-forwarded onto `main`
(the weapon changes, fighters hunting fighters, fair dogfights below); the running 2.0 save keeps going on the new rules
until the owner replaces the game. The Version 3.0 patch notes entry got its date then; later 3.0 changes keep adding lines
to it.

**Plan for 3.0:** admirals (7 Dec 2026, below) are the first big galaxy change; research (7 Dec 2026, below) gates weapons and the economy; admiral level bonuses and strategic worlds (9 Dec 2026, below) are live. Citizens and species (7 Dec 2026, below) are the economy; trade and four diplomacy levels (7 Dec 2026, below) are in; piracy (7 Dec 2026, below) is live; governments and rebellions (7 Dec 2026, below) are live, their second version (Commonwealth admirals, Purist royalties, Liberation births, 11 Dec 2026, below) is live, and so are permanent governments with a unit each: the Commonwealth's angel, the Liberation Front's dragon and the Purist Regime's witch (11 Dec 2026, below); horror pods (8 Dec 2026, below) are live; the horrors' second round (angel, dragon and witch as horrors, fragile units, no hits past intact blocks, 11 Dec 2026, below) and the witch's third, fourth and fifth rounds are live (11 Dec 2026); their detailed deaths (12 Dec 2026, below) are live; the witch's sixth round (new look, movement, strikes and death; she leaps onto a hull and holds on with two long bony appendages while she strikes, 13 Dec 2026, below) is live; the coloured world panel sections, the rift hurting its own side and species traits (Warlords / Peaceful, 12 Dec 2026, below) are live; support units (the dragon's fury, the witch's curse, one creature's gift a ship, abilities every 30 s, 12 Dec 2026, below) are live; outside-only thrusters (8 Dec 2026, below) are live; thruster placement deciding movement (9 Dec 2026, below) is live; the admirals' war planner (8 Dec 2026, below) is live, defending shipyard worlds first and seeing attacks on them coming, gathering before fighting and fighting their way home (10 Dec 2026, below) are live; the war council (13 Dec 2026, below: admirals of every player arrange even battles, shipyards protected, orders that think, strength learned per ship design) is live; giant battles twice as fast (10 Dec 2026, below) is live; the ease-of-life round (pick any research, merchant shipyard Edit, pirate totals, shipyards by the number, admiral orders on his fleet, 10 Dec 2026, below) is live; trade balance (9 Dec 2026, below) is live; orders going through while a battle is worked out (10 Dec 2026, below) is live; every CPU for battles and background replay compression (10 Dec 2026, below) is live; simpler trade (one resource made, three wanted) and one speed everywhere (galaxy map speed = battle speed, 11 Dec 2026, below) are live; shipyards first in the world panel, trade routes with no length limit and the clearer trade map (wanting worlds glow, rarity marks, 11 Dec 2026, below) are live; the trade screen overview behind the Trade button, ring / triangle / star rarity marks and matches shown on a planned route (12 Dec 2026, below) are live; the route planner's second round (Create a route, green Add and red Remove marks, no match arrows, every matched resource ticked, 12 Dec 2026, below) is live; weapon roles (13 Dec 2026, below: every weapon's job and counter in its tooltip, lasers a huge slow shot, plasma every 5 s, point defence 135 cr, same damage to every block, shielded ships immune to flak, a horror pod counts as a weapon, the horror's three mouths) are live (13 Dec 2026, owner: "perfect this is great make it live and our the other changes earlier live"); an immigration system comes later (owner); the guided Basic tutorial (11 Dec 2026, below) and the glowing tours of defences, research, trade and pirates (12 Dec 2026, below) are live, and the Advanced tutorial comes later (owner will build it). Record the owner's decisions here as they are made, the way the
2.0 section below does (his words, the rule, where it is in the code, what was measured, live or not).

**Even regions round a shared core: home worlds 6 hyperlanes apart (owner, 15 Dec 2026: "my new game is going to be a 14 player 15 worlds each game but players are usually only 2 hyperplanes away from each other can you make the players as separated as possible i also want the maps to still look like a natural galaxy but to be as even as possible so no player has a disadvantage")**, **live 15 Dec 2026** (owner, after the second round below: "yes great success, make it live"; new games only, the running game's map is untouched; full `npm test` passed).
- Asked first, with pictures of two layouts (home worlds packed over the whole disc; a ring with an empty middle). His answer: "unfortunately the old design was good in the way that all players had even starts (no player surrounded in the middle) and when every player moved into the middle all players could meet easily (your other design has players that would probably never meet each other)"; how far apart: "at least 5, more is good". So both were dropped: the ring of home worlds and a middle everyone reaches stay.
- New `generateGalaxy()` (`src/world/galaxyGen.js`): home worlds evenly round a ring (the one that halves a region's area), each in the middle of its own slice (**region**); a **shared core** disc in the middle with `CORE_SHARE` 0.2 of the worlds (15 a player = 12 in the region with the home, 3 in the core; total is now exactly players × worlds, the old +3 is gone). The core is made first, then each region: worlds by dart throwing as before (`PLANET_SPACING`, `HOME_CLEARANCE`), `HOME_LANES` 3 home lanes to the nearest worlds pointing well apart, a spanning tree, then the same number of extra lanes in every region (`REGION_EXTRA_LANES` 0.5 a world), then its lanes out: `BORDER_LANES` 2 to each neighbour and `CORE_LANES` 2 into the core. A lane out only joins worlds far from both homes (each end ≥ 2 lanes from its home, both together ≥ 5; into the core from a world exactly `CORE_DEPTH` 3 from home, to two different core worlds, a core world takes at most `CORE_SHARED` 2), which makes `HOME_HOPS` 6 a guarantee by any way round. A region is thrown again (up to `REGION_TRIES` 80) until it has all that and `NEAR_HOME` 7 worlds within two lanes of home, nothing over `FAR_HOME` 4. Small maps scale down (under 10 other worlds in a region: 5 apart; under 6: 4). ~0.4 s a 14-player map. `generateGalaxy` also returns `core` (radius) and `regions` (per world; tools/tests only, not saved).
- `createWorld` sets `world.mapGen = 2`; `upgradeWorld` skips `linkHomesInward` for those (it would give some homes a 4th lane on load). Old saves unchanged.
- Measured, 14 players × 15 worlds, 30 maps (`node tools/map-fairness.mjs`, new tool; `--gen old.js` compares another generator, `--svg` draws a map). **Before**: nearest other home 2 lanes 38%, 3 41%, 4 19%, 5 2%; home lanes 1–6; worlds within 2 lanes of home 3–17; worlds nearest to you (ties shared) 1.5–27.7. **After**: nearest other home 6 lanes 98%, 7 2% (never under 6), second nearest 6–8; home lanes 3 for everyone; worlds within 2 lanes 6–8; region income identical (5,020 cr/h in every region on every map); 2 lanes to each neighbour and 2 into the core for everyone; every home exactly 4 lanes from the core; worlds nearest to you 10.3–18.8 (the difference is the core). Strategic worlds: nearest is 3 lanes from home (91%) or 4. Also tried: 7 apart works (93% at 7) but with fewer ways out; packed over the disc gave 6 apart but middle players bordered 5–7 others.
- **Second round, same day (owner, on the pictures: "only the homeworld should belong to each player the rest is militia controlled. some of the starting areas of players were only connected to 1 or 0 other players by the very outer ring of hyperlanes").** (1) Ownership was never changed: only the home world is a player's, every other world is militia (`createWorld`, `addMilitia`); the pictures had coloured whole regions, which read as owned. `svg()` in `tools/map-fairness.mjs` now draws it as in the game (homes coloured, other worlds grey, lanes between neighbours white, into the core yellow). (2) Real: the 2 lanes to a neighbour were the 2 shortest allowed, so 63% sat down by the core and a region could have 0–3 of its 4 round the outside. Now each neighbour gets exactly `BORDER_OUTER` 1 lane outside the ring of home worlds and `BORDER_INNER` 1 inside it (replaces `BORDER_LANES`); a missing lane out is the heaviest fault when a region is scored, the last region gets 4× the tries, and a map still short anywhere is thrown again whole (`MAP_TRIES` 8). 60 maps of 14 × 15: every region 1 outer + 1 inner to each neighbour and 2 into the core (100%), nearest home 6 (100%), second nearest 6–7, region income identical. ~0.8 s a map now; `test-world` takes ~2 min 45 s (was ~1 min 20 s) and checks the 2 + 2 + 2 lanes for every player count.
- Tests: `tools/test-world.mjs` generation checks now want 12 worlds a region + 3 a player in the core, 3 home lanes inside the region, every other home ≥ 6 lanes away (replaces the inward-lane check). Sent him before/after map pictures (no battle change, so no replay page). Patch note: new Galaxy line. Defaults I picked (his to change): 6 apart, 20% of worlds in the core, 3 home lanes, 2 lanes to each neighbour and into the core.

**Admirals teleport "just before" destruction, in player text (owner, 15 Dec 2026: "The players think that admirals are teleported
away just before they are destroyed, it's a secret the way it's actually done once that's fixed make it live").** Player text said
the ship teleports out "if/when destroyed"; now "just before it would be destroyed" in the patch notes (`2026-v3`), the admiral
panel hint (`galaxy/app.js`) and the Basic tutorial (`galaxy/tutorial.js`). Text only, no game change. Made live the same day.

**Version 3.0 patch notes trimmed (owner, 15 Dec 2026: "im about to launch version 3 but on the patch notes I've noticed
the version 3 updates have alot of redundant/uneccsary/repeated information can you trim this down").** The `2026-v3` entry in
`src/shared/patchNotes.js` went from 73 lines (~28,500 characters) to 38 (~11,200), regrouped in order Galaxy / Admirals / Battles /
Ships / Weapons / Horrors / Research / Citizens / Species / Bounty / Economy / Shipyards / Defences / Trade / Piracy / Diplomacy /
Governments / Rebellions / Starting out / Screens / Phones. Merged repeats (bounty and shipyard rate said twice, the merchant shipyard
order said both ways, horror strikes stopping at armour twice, the weapon number changes spread over 8 lines), cut server-internal
notes ("results are exactly the same", pauses fixed), death animations and summoning-unit artwork descriptions, tour step details and
Trade screen marker colours. Fixed an error: destroying pirates pays 15% (BOUNTY_MAX), not "the full 20%". Text only; not live yet.

**Default design for an admiral's ship at each level (owner, 15 Dec 2026: "when a player redesigns an admiral let's say a level 3
admiral is there an option to make that the default design for all new level 3 admirals for that player?…"; then, same day, after a
first version that only changed admirals reaching the level: "use this ship as the default design for level n all level n admiral ships
using the default design are changed to the new ship and all new admirals becoming level n are changed aswell but level n ships already
customised by the player stay as they are")**, **live 15 Dec 2026** (owner: "Nice work , make it live").
- Before: a redesigned ship stayed as it was when the admiral levelled up (only the ready-made ship grew).
- Now: an admiral with a redesigned ship has **Use this ship as the default design for level N** on their world panel. Pressing it:
  that admiral, and every one of the player's level N admirals on the ready-made ship or on the old default, change to it; level N
  admirals whose ship the player redesigned by hand keep it. Every admiral reaching level N from then on gets the default (whatever ship
  they had); a level 1 default goes to new admirals. With no default at the new level, a default ship grows into the ready-made one (like
  a ready-made ship). **Stop** removes the level's default (ships stay until the next level). The ship line says "your level N default".
- Code: `world.flagshipDefaults = { [pid]: { [level]: design id } }` at the top level of the world (egress); admiral field `dflt` (ship
  is the player's default, not hand-made; missing in old saves = false); `setFlagshipDefault` (returns `n` admirals changed),
  `defaultShip` (ignored if no longer within that level's budget), used in `grantAdmiral` and `ensureAdmiral`; `setFlagship` clears
  `dflt` (`src/world/world.js`). Server action `flagshipDefault { admiral, on }` (`server/game.mjs`); buttons in the admiral panel
  (`src/galaxy/app.js`). Tests in `tools/test-world.mjs` (after "and back to the ready-made one"). Doesn't change battles.

**Designer showed the summoning units as plain blocks; the Umbra mirror's pentagram replaced by a rune (owner, 15 Dec 2026: "on the
designer I couldn't see the blocks visual when I placed it for instance I was placing an Umbra weapon and it was just a plain purple
block… Can the purple one still be a rune of some sort but not a pentagram just incase I have religious players")**, **live 15 Dec 2026** (owner: "Great work, make it live"; `npm test` passed, `v3-dev` fast-forwarded onto `main`).
- The bug (there since the units were added, 11 Dec): the designer draws a unit's picture only for groups `analyzeDesign` hands it
  (weapons, gens, `podGroups`, `merch`); the circle, gate and mirror were in none, so they were plain colour. `shipStats.js` now returns
  `summonGroups` (ANGEL / DRAGON / WITCH groups) and `designer/app.js` draws them. Checked: a 20×20 mirror gives `summonGroups [[23, true]]`;
  `tools/test-designer.mjs` passes.
- The mirror's sigil (viewer shader and designer `witchUnit`): a stem with a bar at each end through a diamond, under a crescent bowl,
  three dots round it; the ring of runes and the moon stay. No pentagram anywhere in her unit now. Sent `umbra-new-rune.jpg` and a new
  `umbra-unit-after.html`.

**The horrors' summoning units redrawn (owner, 14 Dec 2026: "the aurora horror, inferno horror and umbra horror creatures have all been
updated but their weapon blocks haven't been updated in a while could you make them all look nicer and more detailed")**, **live 15 Dec 2026** (owner: "Great work, make it live"; `npm test` passed, `v3-dev` fast-forwarded onto `main`)
(shown first). Looks only: no numbers, sizes, prices or battle behaviour changed; nothing asked (no decision of his covers the units'
looks; themes and colours kept: pale stone and gold, obsidian and red, violet glass and silver).
- Viewer (`src/viewer/renderer.js`, shader type 14 with var 9000+/10000+/11000+; new helpers `hzSeg` and `hzRune` after `dgN`: a ring of
  engraved runes, each a stem, a bar and sometimes a slash or dot picked per rune). Each unit now sets its own colours per pixel (`alb`)
  and relief (`sh`) instead of one tint, and fades to its old flat colour when zoomed out (`d`).
  Aurora circle: marble slabs with veins, a gold line and four-pointed gold stars in the corners, a gold band of 36 runes lit by a wave
  running round, a dark channel with aurora light (gold / sea green / rose curtains) and seven motes circling in it, an eight-pointed gold
  star, and the emblem: a tapered sword with a fuller, a curved guard, a wrapped grip and a pale blue gem in its pommel, and two wings of
  seven long feathers and five coverts a side (each outlined, with a gold shaft). Its start-of-battle glow was turned down (it used to
  bloom the whole unit to white).
  Inferno gate: basalt plates split by Voronoi lava cracks that breathe, an iron rim with rivets and two curved bone horns at each corner,
  an iron ring round 30 flickering fire runes, a pit of red scales with a ridge down each and ember light between them, three molten claw
  gashes, and a slit eye (almond lids, a burning fibred iris, a slit pupil that looks about, a glint) that blinks about every 14 s;
  eight embers drift out of it.
  Umbra mirror: an ebony back with a faint damask, an oval mirror (crest at -y) in a beaded silver frame edged with thorns, a three-
  pointed crown with gems on the crest, gems at the sides and a teardrop below; violet mist turning in the glass, a fine pentagram in a
  double ring with 26 runes and a spark running round it, the crescent moon, a sheen sliding across; a destroyed block shows shattered
  glass (cracks from a point of impact).
- Designer (`src/designer/app.js` `angelUnit`, `dragonUnit`, `witchUnit`): redrawn on the canvas to match.
- `tools/replay-shots.mjs`: a `strip:` spec takes `dx,dy` after `lockAt` to move the locked camera (onto a creature's unit: about
  `0,0,14,1` with `tools/horror-battle.mjs` titans at seed 2).
- Checked: screenshots at zoom 5 and 16 of each unit (`horror-battle.mjs` seed 2, 1 titan, 60 s) and the designer drawings; no shader or
  page errors. Sent: `horror-units-before-after.jpg`, `aurora-unit-after.html`, `inferno-unit-after.html`, `umbra-unit-after.html`.

**Slower income growth: bounty 5–15%, a free dome every 18 h, domes and vats pay back in 40 h (owner, 14 Dec 2026: "I'm trying to curve the expentional increase of income a little I was going to change bounty to 5-15 percent so players will earn 10% bounty against a player the same size as them and 15% agaisnt pirates of course. This should push expected income of a shipyard to pay itself back off in 50 hours. worlds getting a free biosphere should go from 1 every 6 hours to one every 18 hours. If biosphere and cloning vats paid themselves off in the same time as shipyards there would be no reason to build them so they need to pay off faster than 50 hours they are currently at 30 what would you recommend? Trade should be fine as is").** `economy.js`: `BOUNTY_MIN/EVEN/MAX` 0.05 / 0.10 / 0.15 (was 0.08 / 0.12 / 0.16; pirates always pay `BOUNTY_MAX`, now 15%); `AUTO_DOME_HOURS` 18 (was 6); `BUILDING_PAYBACK_HOURS` 40 (was 30), so dome 1,410 cr (was 820), vat 6,930 cr (was 4,050). Measured (formula): a shipyard is 10× its design and builds 2 ships an hour, so trading ships evenly at 10% it earns back its price in 50 h (41.7 h at the old 12%); money reinvested doubles in ~35 h. Domes fill slowly (1% of empty housing an hour) so "payback" understates them: reinvested in domes, money doubled every ~15.5 h at 30 h payback; options offered 35 h (18.2 h), **40 h (21.0 h, recommended, chosen)**, 45 h (23.8 h). Patch-note lines updated (citizens, bounty, shipyards); `tools/test-world.mjs` now reads `BUILDING_PAYBACK_HOURS` and `AUTO_DOME_HOURS` instead of 30 h / 6 h; it passes. Applies to the running game at once (free-dome ticks are clock-based; built domes and vats keep working). **Live 14 Dec 2026, 23:15 Sydney** (owner: "Make it live"; `npm test` passed; no sim change so no bench; `v3-dev` fast-forwarded onto `main`).

**Designer on phones: Magnifier and Empty space moves toggles (owner, 15 Dec 2026: "to improve the moble mode designer even further can you add a toggle for the magnifying glass and can you also add a toggle to make it so if I try to place a block on empty space( not attached to the ship) it scrolls around instead(like switches to the hand tool but when I try to place the block onto the ship it works without having to switch back to the pencil tool)").** **Live 15 Dec 2026, 04:15 Sydney** (owner: "Make it live"; `npm test` passed first time; no sim change so no bench; `v3-dev` fast-forwarded onto `main`).
- A third row under the tools on phones (`.touch-opts`, `#loupe-opt`, `#emptypan-opt` in `src/designer/index.html`; labels read ": on" / ": off"), both **on by default**, remembered per browser (`lsb.designer.loupe`, `lsb.designer.emptypan`). Computers never see them.
- Empty space moves (`touchesShip()` + a check at the top of the canvas `pointerdown` in `src/designer/app.js`): touch only, Pencil tool only (Line / Rect / Fill unchanged). A finger that starts on a cell that is not a block and not beside one (4 sides; for a unit, its whole footprint and the ring round it; the mirrored spot counts when Mirror is on) pans like the Hand tool; starting on or next to the ship builds as before, and a stroke that started there keeps building wherever it goes. An empty grid always builds. First time: a toast says how it works (`lsb.designer.emptypanhint`).
- Checked in headless Chrome at 390×844 (`tools/phone-audit.mjs`): a drag from empty space moved the view and cost stayed 2,234 cr; a drag starting beside the hull built (2,246); with Magnifier off a further stroke built (2,252) with no circle. No sim change: no tests or bench run.

**Phones: Menu, fold-away panel, thumb-sized buttons, hold for help; designer block list, magnifier, Undo on the grid (owner, 14 Dec 2026: "a lot of my players use mobile to play the game which is possible but its very hard can you improve it to make it easier to use"; asked which parts: "i don't play on phone much i know the designer is very difficult though i assume the others aren't great"; the trouble he picked: "Map too small or cramped", "Can't find or reach things"; how phones are held: "Not sure").** **Live 14 Dec 2026, 22:45 Sydney** (owner, after the before/after pictures: "Make it live and I'll check it when I get home from work"; `npm test` passed, the server test's "its replay is listed" on its rerun; no sim change so no bench; `v3-dev` fast-forwarded onto `main`). He will try it on a real phone and report back.
- Measured first with the new `tools/phone-audit.mjs` (headless Chrome as a 390×844 touch phone; per step a screenshot plus counts of
  buttons under 40 px, text under 12 px, things wider than the screen; steps can be page code, `touch:` drags, `tap:` and `hold:`):
  before, most buttons were 22–32 px tall (Close 56×22, Research now 146×22, zoom 37×32), the main screen had 25 undersized targets,
  the galaxy's 13 screens sat in one sideways-swipe row showing two at a time, and the map got about a third of the screen. After:
  0 undersized buttons in the windows and the designer; the main screen's remaining small ones are the offline test page's speed
  buttons (36 px) and the Battles box filters (34 px).
- **Galaxy** (`src/galaxy/index.html` phone media queries, `app.js` "phones (14 Dec 2026)"): the top bar is one row (you, credits over
  income, time, **Menu**; grid on `.top`, readouts got classes `r-cr` / `r-inc` / `r-time`; the login name is hidden there). **Menu**
  (`#menu-btn`, `setMenu`) opens `.topbtns` as a two-column list of every screen with its tooltip written under it (CSS `attr(title)`),
  a dot on Menu while Patch notes / Diplomacy / Combat log has a badge, Reconnecting… / the battle wait mirrored beside it
  (`#phone-status`); a tap outside only closes it (backdrop on `#app::after`). The old swipe row is gone. **Panel** (upright phones
  only): a bar on it (`#sheet-bar`): Hide folds it to that bar (`#app.sheet-min`, bar then shows the world's name), Taller gives it
  74% (`sheet-tall`); `select()` opens it for a world or fleet and folds it on a tap on empty space. Buttons min 40 px, map zoom
  44 px, section headings' fold targets 36 px. Tours: `makeGuide(doc, reveal)` opens the Menu or the panel when a step points
  inside one; tour text says "in the Menu (top right)" on phones (`TOP`).
- **Hold for help** (`src/shared/holdTip.js`, both pages, touch screens only): holding a finger 0.55 s on anything with a tooltip
  shows it in a note at the bottom (inside the open window if there is one); the press after a hold is swallowed.
- **Designer** (`src/designer/index.html` last phone blocks, `app.js`): tools are one fixed row of seven (no swiping); **Undo / Redo**
  (`#undo2`, `#redo2`) and the cost / **Stats** button sit on the grid; top row order Build, Test battle, Save first; **All blocks**
  (`#pal-more`, `setPalOpen`, `#app.pal-open`) opens the whole palette over the grid, one block a row with its full tooltip (cost,
  health, what it does, Best against / Beaten by), locked ones saying why; picking one closes it. **Magnifier** (`drawLoupe`, set
  only by touch pointers while one finger draws): a 2.4× circle above the finger (beside it near the top edge). Fit leaves less
  margin on phones (sample destroyer 15 → 18 px a square at 390 wide). First-time hint reworded (key `touchhint.v2`).
- Checked in headless Chrome: 390×700 and 360×640 upright, 844×390 on its side, the in-game designer, the Basic tutorial's first step
  and the Research tour (Menu opens itself, ring on Research), taps with a simulated finger (fold / open / Menu / outside tap), no
  page errors; at 1400×850 none of the phone-only parts show. Not checked on a real phone (asked him to try it with his players).
  Not touched: the replay viewer, text sizes (much is still 11–11.5 px), the leaderboard table (still scrolls sideways).
  Patch notes: one "Phones" line in Version 3.0.

**Live 14 Dec 2026, 19:30 Sydney** (owner: "sounds good make it live"): the fireball replay fix, lasers and plasma stopping at every horror,
and the new horror unit prices (entries below). `npm test` passed; `npm run bench -- 1000` identical to the old `main` side by side (no horrors
in it); `v3-dev` fast-forwarded onto `main`.


**Horror unit prices set from the measurements (owner, 14 Dec 2026: "take the values from the 50 horror tests and the smaller test average them
so for aurora it would be 12200/5000 plus 0.8 + 1.5 divided by 3 =7,900 etc then we'll make that the new prices rounded to a resonable
number").** Ratios averaged (small test value ÷ price, the 50-carrier battle on his side, on the bot's side): Aurora (2.44 + 0.8 + 1.5)/3 =
1.58 → 7,900 → **8,000** (was 5,000); Inferno (16,750/7,500 = 2.23 + 1.8 + 0.65)/3 = 1.56 → 11,700 → **11,500** (was 7,500; middle of the
16,000–17,500 range); Umbra (8,100/5,000 = 1.62 + 1.3 + 0.9)/3 = 1.27 → 6,370 → **6,500** (was 5,000). Rounded to the nearest 500. `blocks.js`
cost a cell 20 / 28.75 / 16.25 (400 cells); prices in `government.js` and the three unit lines of the 3.0 patch notes. Not live.

**50 horror carriers in the real battle (owner, 14 Dec 2026: "before we change anything we have to get this right instead of 20 of those
ships on the big battle use 50 and see what changes").** `refight.mjs --hcount 50`, Selenar-Prime-b3883, seed 1; baseline bot armed value at
the end ~4,711k (3 seeds). On the bot (winning) side: angel 5,125k (+414k for 279k of carriers), dragon 4,976k (+265k for 404k), witch 4,964k
(+253k for 279k). On his (losing) side, bot's armed value: angel 4,489k (−222k for 278k), dragon 4,002k (−709k for 403k), witch 4,355k (−356k
for 278k). His side still routs at ~19% every time; winner never changed. Single runs are chaotic (20 witches on his side gave −485k, 50 gave
−356k). Roughly worth their carriers' price in a battle this size, far from the 1.5–2.5× of the 320k-fleet test. Nothing changed. Not live.

**Horror values re-measured after lasers/plasma stop at horrors (owner, 14 Dec 2026: "Yes do that").** `tools/horror-value.mjs`, 8 seeds
over 0–40 cruisers, then 12 round the crossing: Aurora ~26.5 cruisers (~110k) → **~12,200 cr a circle** (was ~12,600); Inferno ~36–40 (noisy)
→ **~16,000–17,500 a gate** (was ~15,700); Umbra ~16.7 (~69k) → **~8,100 a mirror** (was ~7,400). No real change: the test fleets have ~240
plasma cannons and ~210 lasers, but they aim at ships, so horrors are rarely in a beam's or bolt's path. Prices not changed. Not live.

**Lasers and plasma stop at every horror, full damage; 20 horrors added to a real battle (owner, 14 Dec 2026, after hearing what hurts
horrors: "well firstly laserbeams should do there full damage and not go through them same with plasma then try them out in a real battle(i
had this battle against a bot) make 20 ships that sit at the back with a horror block covered in 2 layers of armour and see how much they
change the battle result you don't need to add ships to either side apart from horrors on one side").** `horrorOnSegment()` now finds any
enemy horror (hor 1–4, each by its own radius); `fireLaser()` stops at it for every horror (the Aurora/Inferno/Umbra horrors were burnt all
along the beam, which went on); plasma (`moveProjectiles`, K_PLASMA) stops at the first enemy horror and spends what's left of the bolt on it
(was a flat `plasma` 2,500 and on through). `tools/refight.mjs --horrors angel|dragon|witch --hside S --hcount 20`: still ships (hub + unit in
two layers of armour, 24×24, no guns/thrusters) in a row 60 behind side S's rearmost ship (~1,650 behind its middle). His battle
`battle-Selenar-Prime-b3883.html` (5,370 ships; side 0 bot ~8.0M cr, side 1 his ~5.7M): refought with today's movement the bot wins (it lost
the real one). Baseline side 0 armed value at the end 4,680k / 4,754k / 4,698k (seeds 1–3, ±40k); side 1 always routs at ~18%, 250–255 s.
Horrors on the bot (winning) side: angel +183k kept, dragon +19k, witch +146k. On his (losing) side, bot's armed value: angel −131k, dragon
−142k, witch −485k (272 s). Carriers cost ~112k (angel/witch) / ~162k (dragon). Winner never changed. Sent
`Selenar-Prime-umbra-horrors.html` (witch, his side). Not live.

**Horror units' true credit values measured (owner, 14 Dec 2026: "i've reworked the 3 horrors now i have to balance them, i like them as they
are i just need to figure out their true credit values. we need 2 identical fleets add 10 of 1 type of horror weapon to 1 side, use extra ships
on the other side to compensate for the credit value. the baseline test will be extra ships on the horror side and no horrors vs extra ships on
the other side").** New `tools/horror-value.mjs`: both sides 10 titans (a 20×20 armour patch ringed by heavy armour, as horror-battle.mjs) + 6
battleships, 10 cruisers, 14 destroyers (~321k cr); on the horror side the 10 patches are the unit, the other side keeps armour and gets N extra
cruisers (4,150 cr each); every battle fought with the sides both ways round. Score = enemy share lost − own share lost. Baseline (no units, 0 or
16 cruisers each side): exactly 0.000, wins 0.50 (the setup is fair). Break-even (6 seeds, then 12 round it): Inferno ~35 cruisers (~145k for 10
gates over their armour) → **~15,700 cr a gate (listed 7,500)**; Aurora ~27 cruisers (~114k) → **~12,600 cr a circle (listed 5,000)**; Umbra ~15
cruisers (~62k) → **~7,400 cr a mirror (listed 5,000)**. Noise roughly ±10–15%; support units scale with the fleet they buff, so a smaller fleet
would value them lower. Prices not changed (his to set). Not live.

**Inferno fireballs drawn flying through a ship that was too close (owner, 14 Dec 2026: "the inferno horrors fireballs sometimes go through a
ship if it's to close").** The battle was right (the fireball burst on the hull); the replay was wrong. Shots fired in `updateFighters()` (dragon
fireballs, pod horrors' bolts) move in the tick they're fired, but their flight was counted from `shotT0` = that tick, so a fireball that hit in
its first tick got a flight below 0, which wrapped in the Uint16 column to ~6,550 s: the viewer drew it flying on through the hull (4 of 116
fireballs in a test battle). The rest were drawn stopping ~7.6 blocks short of their burst. Fix: `Battle.earlyShots` / `earlyRec` mark those
shots and `shotEnd()` counts their flight from a tick earlier (and never below 0); `meta.earlyShots: 1`. Viewer (`model.js` straight()): replays
without it unwrap the bad flights and add a tick to fireballs. Measured: drawn end to burst 7.65 → 0.22 blocks, no wrapped flights. Battles
unchanged shot for shot (replay recording only). Patch note line added to the Inferno entry. Not live.

**Horrors cut down at once, fighters trapped by an Aegis (owner, 14 Dec 2026, replay `battle-Selenar-Prime-b8054.html`, 1,761 ships: "at
about 2 minutes in this fight a bunch of horrors spawn but then almost immediately die for no reason. also friendly fighters get slid along
the aegis fortress instead of heading to the enemy and some fly directly backwards in a line through ships and everything").** **Live 14 Dec 2026** (owner: "good job, make it live!"; `npm test` passed).
- Horrors: the 2-minute rift opened inside the 1,670-ship enemy fleet; its 5 horrors lived 0.8-6.5 s in the replay (60 s wave: 23-62 s).
  Re-fought (`/tmp` tally on `hurtFighter`): 93% of their damage was lasers (1,000 a beam, `fighterHit` 1), both lasers with no ship in reach
  picking the horror (`fireAtFighter`) and beams aimed at ships burning it on the way (`fightersOnSegment` in `fireLaser`). Only stopping the
  passing beams: lived 3-18 s. First tried: lasers never hurt horrors (2-minute wave 18-35 s). **Owner, same day, replaced that: "it was
  lasers but that's fair the unfair part is it looked like lasers penetrated through the horrors which would of hurt the ones behind it making
  each laser do 1000-5000 damage instead of 1000".** Now `fireLaser` stops at the first enemy horror on the line (`horrorOnSegment`): it takes
  what's left after hulls in front, the beam ends there; lasers still aim at horrors; fighters still burnt along the beam. Angels, dragons,
  witches unchanged. Re-fought: 2-minute wave 4-20 s (was 2-12 s).
- Fighters: the Aegis IV Enhanced (999×626, star of arms) has 288 bays; back bays only open backwards and `launchFighter` flew them straight for
  (radius + bay offset) = ~26 s, through everything behind. Now a big hull (tiles) flies them only until out of its grid along that line + 4.
  Then on the way to a target, a fighter whose straight line on crosses the squares of another big hull (`tilesOnLine`) goes round it
  (`fighterDetour`): inside the grid it follows a new way-out field (`xdist`, BFS over open squares to the grid edge, built in `buildTileDist`);
  within `DETOUR_M` (30) outside it heads for the grid corner making the way round shortest; a wall slide then goes the detour's way. Re-fought
  150 s: share of fighter time inside their own fortress box with the target 120+ away 35% → 24%, worst fighter 72 s → 15 s; longest straight
  run 27 s → 15 s. Owner, same day: "make sure its only friendly fighters enemy fighters work well flying along an aegis fortress":
  `fighterDetour` only for its own side's and allies' ships (enemy fighters at an Aegis steer as before). Replays sent: `selenar-prime-before.html` / `selenar-prime-after.html`, then `selenar-prime-after-2.html` (beam stops at a horror) (both re-fought with `tools/refight.mjs`, old / new code).

**The Aurora horror (angel), second round: a real figure with jointed wings, a three-stroke combo facing her mark, a shield pose, a
new death (owner, 14 Dec 2026: "dimension aurora horror has probably my favorite design she looks really good, but can you make
improvements to her animations, looks and death animation. feel free to change the mechanics of how she moves and attacks to fit")**,
**live 14 Dec 2026** (owner, after `aurora-horror-after.html`: "wow so amazing! make it live"; `npm test` passed, `v3-dev`
fast-forwarded onto `main`). Replays sent: `aurora-horror-before.html` (3 angel titans, seed 3, the old build) and
`aurora-horror-after.html` (the same set-up). Nothing asked (he gave leave to change how she moves and attacks). **Kept,
because he settled them**: white and gold, feathered wings, a robe, a halo, a sword (11 Dec); each stroke a straight lance like a
laser, landing on the first block in its way (11 Dec); 44,000 hit points, range 24, splash 5; the white shield every 30 s within
800; **what she does to enemy ships in a battle** (12 Dec, "support first": see Measured).
- **Looked first** (headless Chrome, `tools/replay-shots.mjs` with `HOR=2`): lovely wings, but they only swung at the tips; a body
  the size of a dot with no arms; a thin stick for a sword, held at any angle to the stroke leaving it; her heading jumped at every
  recorded point; she struck once a second in passing, usually sideways. Death: two rigid wings sliding apart, 18 feathers.
- **Sim** (`blocks.js` `ANGEL`: new `combo` 3, `windup` 0.3, `gap` 0.4, `hover` 0.3, `swing` 2.5, `fan` 0.22, `face` 0.3, `wait`
  0.6; `damage` 1,800 → **1,000**; `cooldown` 1 kept, now seconds a stroke; `battle.js` `angelGuard`, `angelFacing`, `angelSword(i,
  off)`, the angel branch in `updateFighters`, `steerFighter` `breathing` now covers her too with `F.hover` / `F.swing`): in reach
  she begins a **combo**: her mark is the nearest point of the hull she's at (offset from that ship's middle in `Fi.lx/ly`, the ship
  in `Fi.ft`, as the dragon keeps its mark), she slows to 30% and swings round to face it at 2.5× her turn rate (steering by
  `Fi.hd`), and after 0.3 s (up to 0.6 s more until she is within 0.3 rad) strikes three times 0.4 s apart: 0.22 rad to one side,
  0.22 to the other, straight down the middle (`Fi.at` counts combos: odd and even open from opposite sides; `Fi.ab` is her stroke
  timer, `Fi.gc` stays her shield timer). A cut that would pass the hull's end goes straight at the mark; a stroke that finds
  nothing there tries the nearest stretch of hull up to three times before the combo ends. The rest after it makes the cycle
  `cooldown` × strokes made (3 s), less any wait. A path point is recorded every tick of a combo.
- **Measured** (`node tools/horror-battle.mjs angel --measure`, angel titans vs equal credits of destroyers / cruisers /
  battleships). The combo at 1,800 a stroke was **much stronger**, not the same: 48 battles, her damage into enemy ships 84k → 142k a
  battle, strikes 2,327 → 4,009, wins 11 → 15. Why (probe): flying past she had her target in reach 26% of her life and landed 0.21
  strokes a second; hanging at the hull 33% and 0.33 (three strokes in the first second of every contact). Tried 1,800 with a 5.1 s
  cycle (99k) and **1,000 with the 3 s cycle (84k)**: took the second, more to watch. Final build, 96 battles, old → new: **80k →
  85k a battle**, enemy value kept .51 → .52, wins 23 → 17, lives 54 → 56 s, killed outright 214 → 218 of 384: **as strong as
  before**. Told the owner; lever `ANGEL.damage`. Bench 1,000 v 1,000 identical (249,165 block deaths, 4.24 MB).
- **Viewer, how she moves** (`model.js`: kind-7 beams put down to their angel (`F.gfS`, `F.gfI`, `graceAt`), `comboAt`, `COMBO_GAP`
  6, `L.wk` 1–3 for her strokes; `renderer.js` `AU`, `AU_COL`, `auNewRig`, `auroraRig`, `auroraBody`, `drawAngel`). Stateless as
  before. Path = `creatureAt`'s curve, heading by the dragon's `pathDir` rule. `up` 0…1 takes her from stretched out along her path
  to upright in the air (head over shoulders, robe gathered and flared): in a combo, giving a shield, coming through, dying. Wings:
  shoulder, wrist, tip (2.2 + 2.6 blocks); 10 primaries fanned from the hand (the fan closes as the wrist folds), 7 secondaries, 2
  scapulars, 11 greater and 9 lesser coverts: 39 feathers a wing (was 17). Beat every 2 s, the hand 0.9 rad behind the arm and
  folding on the way up; the inner wing folds in a turn; folded round her as she comes through, open in 1.2 s. Robe of five panels,
  two gold ribbons and her hair trail towards where she was 4 blocks ago. Combo: from 4 ticks before the first stroke she pulls up
  and turns to the way the thrust will go; the blade's angle and the hand's reach run through keys (wind-up 2.1 rad to one side at
  −1.2 ticks, along the stroke's own line at the tick it lands, follow-through 1.5 rad past at +1.3; the thrust: hand drawn back,
  then 2.3 out with both hands on the hilt), speeding up into each stroke and slowing out of it; a crescent of light where a cut
  has passed; wings thrown back in the wind-up, snapped forward with the stroke. `drawAngelBeam`: the lance now leaves 6.6 out (the
  blade's tip), the thrust's lance 1.6× as heavy. Shield: both wings to full span, free hand held out towards the ship with a ring
  of light in it, halo flaring. Under about 40 px across she is drawn `lite` (no lesser coverts, ribbons, sleeves, rays). A lone
  stroke (replays from before): a single cut in flight, the body half turning.
- **Viewer, how she looks**: new shader shapes **4.1** (a feather: narrow root, broad vane, white shading to its own colour at the
  tip, shaft and barbs; `par` = burned away from the tip with a line of fire), **4.2** (her blade: two bevels off a ridge; `par` =
  heat), **4.3** (a robe panel: silk folds, a gold band above a scalloped hem; `par` = burned away from the hem), **4.40–4.49** (a
  glow: the crescent a cut leaves, either way round). A gold belt, gold on her shoulders, sleeves widening to the wrist, hands, a
  gold guard, grip and pommel, a circlet, the halo as two rings with eight turning rays. Palette `anTip2`, `anSkin`, `anGoldD`.
- **Her death** (`drawAngelDeath`, `ANGEL_DEATH` 100 → **120** ticks; throes in `auroraRig` with q: wings flung wide and trembling,
  the sword arm dropping): from the pose she died in (the same rig, frozen, drifting on by `deathFrame`). Flash, glint, pillar and
  rings as before; robe, ribbons and hair burn away from their ends and the body melts into light (14 ticks); the halo breaks into
  five arcs; the wings hold their shape, drifting apart, and shed every feather in a wave from the shoulders (tick 4) to the tips
  (30), each with a flash as it lets go, thrown out up to 17 blocks, rocking, burning from its tip after 12–42 ticks; the sword
  falls turning, its light guttering, and at tick 46 bursts into seven flashing splinters, the guard spinning off; a star at her
  heart pulses slower and winks out with a glint at the end. Unmatched death: lights and a burst of 40 feathers. Torn back:
  unchanged.
- **Tests / tools**: `tools/test-designer.mjs` "angels" (three strokes of 1,000 every 3 s; combos 0.4 s apart fanned from one
  mark; the viewer knows a combo before it begins and which shields she gave); the dragon's and witch's "than the angel" checks now
  name her 1,800 of 12 Dec. Only that file run (it passes) plus the bench: owner asked for light testing. `tools/replay-shots.mjs`
  `info` also lists shields given and "torn back". Seen in headless Chrome at zoom 1.2–26: flight, a wingbeat, a turn, arrival,
  all three strokes, a shield, death start to end, an old replay in the new viewer; no page errors.
- **Texts**: designer tooltip (`app.js`: "3 strokes of 1,000 every 3 s"), `shipStats.js` AURORA HORROR warning, patch notes (her
  unit line and her death in the horrors line). `CLAUDE.md`: one line once he had seen it and said make it live (the combo, facing her mark).

**Late-game battles and the galaxy while they are worked out (owner, 14 Dec 2026: "battles late game take a long time to calculate and use a
lot of memory and freeze up the galaxy. I've been told its a better idea to make it more efficient rather than use my extra spare cpu's as with
the current railway plan i have 24 but use them if you can… make the late games battles compute faster and the galaxy to run smoother whilst the
battles are calculated and reduce the memory required to watch the battles")**, **live 14 Dec 2026** (owner: "modest improvements but all good
work though, make it live": `v3-dev` fast-forwarded onto `main`). Asked what the freeze looks like:
"The page freezes I can still make orders and the game still progresses thanks to earlier fixes but each time a battle ends the galaxy jumps
forward it's hard to tell if the galaxy has caught up or not either"; watching battles: "Nothing has crashed yet… concentrate on the other issues
and we will deal with this later" (**viewer memory: not touched, his call**); a real battle to measure on: none given, "All battles with 10-20
thousands ships using all the new weapons take a decent time… if I play a bot game on 3600 speed usually it gets to a point where there is to
many battles and it looks permantaly frozen and can't keep up… if the compute times for battles could be decrease enough I could do that and
finish a bot game".
- **Measured first** (new `tools/bot-game.mjs`: a whole bot game on the real `Game` class, a line per game day; 8 bots, 123 worlds, this
  machine's 2 CPUs = 1 spare battle worker). Day 4: 34 battles, 28,642 ships (biggest 2,019), 238 s of battle workers, and the **server's own
  thread stalled up to 3.6 s at a time**: `lookAhead` (battles fought ahead) cloned the world and played it forward up to 400 events, admirals
  and all, on the thread that answers players, at the start of every battle and every 15 s of one (1.3–2.1 s each by day 5; it grows with
  players and days). The world's own rules took ~12 s a game day by day 5 (the war council: `warPlan`, `laneSearch`, `council`), so at 3600×
  (24 real s a game day) the clock ran away for good: battles alone needed 170+ s a game day here. Battles (bench, generated fleets, 244 s
  fights): 5,400 ships 49–55 s, 12,000 ships 175–190 s (1.3× real time), 600 MB / 1.3 GB; the profile is flat (collide 9–12%, refreshNear
  9–11%, lanceCount 8–12%, fire 7%, move 6%, grid build 4–6%) and gets worse with size because each ship's look at its neighbours waits on
  memory, not arithmetic.
- **Look-ahead in its own thread** (`server/lookAhead.mjs`: `battleKey`, `guessBattle`, `scanAhead`, moved out of `game.mjs`, which still
  exports `battleKey`; `server/aheadWorker.mjs`; `Game.lookAhead` posts the world, `Game.lookedAhead` starts/stops jobs when the answer comes,
  only while the world still waits for that battle and nobody's order changed it since (`worldVersion`); asked again meanwhile, it looks once
  more). One unref'd worker for the game's life, stopped by `dropAhead`. Same day-5 hours: longest stall **2,075 → 166 ms**, a look-ahead costs
  the server's thread 4–9 ms (posting the world), battles fought ahead as before (`test-ahead`: 22 of 23 used).
- **Catching up breathes** (`Game.catchUp`): players are told and the game saved at most every `TELL_MS` 250 ms instead of after every event
  (a battle's result at once, and everything before a battle starts), and every `BREATH_MS` 40 ms of events the loop yields so requests are
  answered. Saves in those hours 90 → 14.
- **A fast game's clock waits for the world** (`HOLD_MS` 2000, `Game.holdClock`, `clockLimit`; `jumpTo` so "jump ahead" is still carried out
  in full): faster than 1× the clock never gets more than 2 real seconds ahead of what has happened, so 60×–3600× now mean "as fast as the
  battles allow" and a bot game is never days behind. **At 1× nothing changes** (real time, downtime still counts). The state sends `limit`
  while a fast game waits for a battle and `net.gameNow()` stops there. My default, not asked: told him.
- **"Catching up · N min behind"** (`#behind` in the top bar, yellow; `Game.behind()` → `behind` in the state when the world is more than
  30 game s + 2.5 ticks behind; a `changed(false)` when it has caught up): answers "hard to tell if the galaxy has caught up". Seen in headless
  Chrome against a local server (jump ahead 24 h: "Catching up · 17 h 21 min behind", gone when done, no page errors).
- **Battles, same results shot for shot** (`battle.js`, `spatial.js`): `lanceAim` gathers the ships near all its candidate lines from the grid
  once and `lanceCount(…, list)` counts each line against that list, picking out the ships filed in that line's own box by the cells the grid
  filed them in (`grid.ex0/ex1/ey0/ey1`, new, with `grid.mark`), instead of walking the grid for each of up to 12 lines (`lanceShip` = the
  per-ship test, unchanged); `refreshNear` walks the grid itself with `grid.mark` (no callback, no list, no mark written on every entity).
  Side by side (old and new at once): 5,400 ships 54.3 → 50.9 s and 56.7 → 53.1 s (**−6%**), 12,000 ships 190.9 → 171.0 s (**−10%**);
  identical survivors, block deaths and replay size at 2,000 / 5,400 / 12,000 (110:59 249,165 4.24 MB; 316:226 661,476 13.80 MB; 825:586
  1,383,865 38.74 MB). Tried and dropped: the hot fields first in `makeEntity` (no gain), `--max-semi-space-size` (no gain); a band of cells
  along the beam instead of its box doesn't work (a 60 blocks/s bolt takes 10.8 s to cross its range, so friends 350 blocks away count).
- **World rules, same world** (`world.js`): `relKey` (the "a|b" strings of `allied`/`relationOf` made once), `council`'s cache checked on
  numbers before building its key strings, `advanceTo` looks the world's admiral up only when a shipyard has built (it ran for every world
  every frame on the page too). 36 game hours of the day-5 game with stand-in battles: 18.4 → 17.1 s, identical world.
- **Not done, told him**: no big win is left in the battle engine short of rewriting its hot loop (ARCHITECTURE "What's next" 6, WebAssembly);
  the freeze at 1× is the world waiting for the battle, which only goes away if battles take game time (a rules change, his to decide);
  viewer memory; a battle's memory on the server (93 KB a ship measured in the bench, counted at 170 KB by `SHIP_BYTES`).
- Tests: `test-ahead` (+6: fast clock waits, jump in full, "behind" told and cleared), `npm test`. `dist/` rebuilt. Patch notes: Galaxy line.

**The melee: fleets fight on the move (Flankers, Raiders and Charge reworked, then Front line too) (owner, 14 Dec 2026: "big battles tend to be just 2
sides mashing into one another i feel like if ships really penetrated into each others formation that would be really cool or even better start dog
fighting or anything that is visually appealing its what i designed flankers, raiders and charge to do but none of it works that well i even increased
health of ships by 3 times and speed by 1.5 times… cool battles are my number 1 priority with ships fighting well for the player as number 2 so if enemy
ships have to move out of the way of attacking ships that's completely fine")**, **live 14 Dec 2026** (B was first built off and waiting for his answer; he said go the same day, see the last points).
- **What was wrong (measured, `tools/melee.mjs`, new; real start layout from `makeBattleScenario`, generated designs with chosen stances; scenarios
  `mixed` small close-in ships + line + artillery, `heavy` close-in stances on cruisers/battleships too, `closein`, `line`).** Path plots of the old
  movement: everything flies straight in and stops in one band down the middle. By 40–60 s both fleets (700 deep at the start) have squeezed into
  two thin lines ~160 apart (Front line holds 45% of gun range from its nearest enemy and the rear ranks close up), so "inside the enemy formation"
  is a strip ~300 wide; close-in ships do get through it (47–84% got past the enemy's front) but come out into open space behind and die: median life
  after first coming within 360 of an enemy 28–30 s (`mixed`), 41–46 s (`heavy`), 31 s even in `closein`, i.e. it's how deadly point blank is, not the
  line's fire. In `closein` the two sides did mix (0.44) but in knots with a median 10–14 blocks between hulls: ships turn 60–215°/s (turning circle
  4–20 blocks), so they pivoted on the spot. Measures: `mix` = enemies among each armed ship's 6 nearest (0.5 = fully mixed), `in` = share of ships
  past the enemy's front quarter, `past` = past the enemy's middle.
- **A (on, `MELEE.on`, `battle.js` `steerMelee`, `laneIn`, `laneOf`, `pickGoal`, `teamStats`):** each side's picture of the enemy formation
  (`fUx/fUy` the way to it, set while the fleets are apart and turning only slowly; `fDep/fLat` its spread along and across). **Wide arcs**: a close-in
  ship's course turns no tighter than a circle of `MELEE_ARC` 20 + 1.5 × radius blocks (`mv[MV_HD]`, two new `mv` slots, no new entity fields).
  **Guns never cost speed**: the hull turns off its course (`face`) only if its thrusters still give `FACE_KEEP` 0.7 of its speed that way (a nose-gun
  ship flying away from its goal used to fly backwards at reverse speed 3.8). **Flanker**: further out than `FLANK_ROUND` 0.75 spreads → out to a point
  `FLANK_WING` 1.8 spreads + `FLANK_WIDE` 220 off the enemy's middle, round behind their back row, then picks its goal and circles it (phases 1–2–3);
  the middle ones go through as before. **Raider**: on through and out the far side of the whole formation (`RAID_FAR` 1.3 spreads + `RAID_CLEAR`
  150), round, a goal from behind, back through (phases 0–3). **Charge**: an enemy close-in ship within `DOG_REACH` 200 comes first and it steers for
  a point `DOG_TAIL` behind it (two hunting each other circle); otherwise passes as before. **Spearheads**: on the way in close-in ships close up into
  columns `LANE_W` 450 apart (each side's between the other's) and pick goals in their column; **they keep station `CHARGE_LEAD` ahead of their own
  main body until its front is within `CHARGE_GO` 400 of the enemy's** (or it has stopped, or 60 s), then go in together (`meleeGo`, `bodyFront`).
  Stance hints rewritten (`STANCE_INFO`), one Battles line in the Version 3.0 notes.
- **B (built, off: `MELEE.line`): Front line fights on the move.** It sails past what it's fighting at `LINE_PASS` 0.7 of its stance distance, guns
  on it, runs `LINE_OUT` 120 past, comes about and passes the next one (goal = what's near it; defences and giant hulls it still fights holding).
  Artillery and Skirmisher unchanged. **This changes his 22 Nov choice (Front line keeps holding), so it is his to decide.**
- **Measured, means over 40–120 s, 3 seeds, old → A → B.** `mixed`: mix 0.17 → 0.19 → 0.32, in 0.12 → 0.27 → 0.44, past 0.03 → 0.11 → 0.20.
  `heavy`: mix 0.28 → 0.26 → 0.35, in 0.23 → 0.25 → 0.44, past 0.08 → 0.11 → 0.21. `line` (no close-in ships, so A = old; one seed, 40–160 s): mix 0.06 → 0.22, in 0.04 → 0.22.
  `closein` (A): median gap between hulls 10–14 → 24–30, mix the same (0.43). So **A changes how close-in ships fly (sweeps, columns, dogfight
  circles, runs right through) but by itself hardly changes how far the two sides get in among each other when most of the value is Front line; B does.**
  Close-in ships live no longer either way (28–46 s after contact). Fighting well, new side against old side on the same fleets (`--team`, value
  still armed at the end, new − old, 3 seeds × both sides): A +5 points (`heavy`, `mixed`), −7 (`closein`), all inside the ±20 noise: no worse.
  B side against A side (`--line-team`, 2 seeds × both sides): even in `heavy`/`mixed` (+7, 0), **−20 points in `line`** (a moving Front line loses to a holding one; with the
  rule on for everybody nobody is disadvantaged, but Front line gets weaker next to Artillery). Bench 1,000 v 1,000: 12.2 → 13.2 s compute, replay
  4.25 → 4.07 MB (bench uses its own layout). Tests: `tools/test-designer.mjs` "the melee"; `tools/replay-shots.mjs` got `cam:seconds,zoom,x,y`.
- **Tried and dropped the same day:** Front line circling its target at 80% speed instead of 30% (mix 0.24 → 0.27, lines stayed lines).
- **On a real battle B does much less (owner, same day, uploading his replay page "Battle of Selenar Prime", 5,370 ships: "this is a real battle
  from one of my games that had very low levels of mixing. you can change the stances of the ships around. try it with your new movement changes B
  switched on").** New tool **`tools/refight.mjs`**: reads a replay page (or packed replay), rebuilds the designs and every ship's starting place and
  fights it again with `--old` / `--line` and `--stance "name=stance,…"` (a replay doesn't keep the seed, admirals' bonuses or which ships were
  defences: no thrusters = defence). His fleet: 448 missile + 42 laser frigates and 664 "Tanky Paladin" battleships on Artillery, 775 "machine gun
  lasers" destroyers on Front line out on the two wings, 293 raiders; Bot 1: 1,668 Front line, 1,149 flankers, 90 Artillery, 223 forts. Measured
  (`mix` over every 10th ship, mean from 60 s): **old 0.06** (he wins, as in the real one: 142 : 593 armed at 580 s); **B, his stances 0.15** (peak
  0.22; mean speed 0.25–0.3 → 0.7–0.9 of top, median hull gap 10–13 → 16–23), **but the Bot wins** (42% : 19% of value still armed: its fleet is
  mostly Front line, his mostly Artillery); B + Paladins Front line + machine guns Flanker 0.14 (54 : 19), + Paladins Charge + machine guns Flanker
  0.14 (52 : 18), + Paladins Raider 0.15 (55 : 19); old movement with the first of those stance sets 0.10. So stances barely move it. **Why: crowding.**
  ~2,500 ships a side press to within gun range of one 7,000-block front and stand hull to hull (median gap 10 blocks) in a solid wall ten ranks
  deep; nothing can pass through it. The 250–370-ship test battles had room (gap 30+), which is why B looked far better there: **movement must be
  tested at real size** (thousands a side). Tried and dropped: **"one-way streets"** (Front line right through the enemy in columns, back along the
  enemy's columns, so each column carries both sides one way): test fleets mix 0.35 → 0.42 (`heavy`), 0.22 → 0.27 (`line`), but on Selenar Prime
  0.04 and the battle dragged to 726 s with the Bot's columns shuttling past what was left. Not built yet, the likely real fix: ships that find no
  room at the front hold back in ranks and feed in as it opens (fight in depth), so the front never packs solid. Replay sent:
  `Selenar-Prime-refought-B`, picture `Selenar-Prime-old-vs-B`.
- **Front line fights on the move: on (owner, same day, after the Selenar Prime numbers: "whatever it takes to get it looking cool it was the number
  1 complaint of my players so build what you have to").** `MELEE.line` now **true**, and its movement rebuilt as **long passes** (`steerMelee`,
  `pickGoal`): a goal well ahead (score 1.5 × how dead ahead + distance up to `LINE_RUN` 600 + 0.3 log mass − hunters; candidates as before: its
  targets + 24 sampled within 900), past it `LINE_PASS` 0.5 of its stance distance off, on `LINE_OUT` 150 (+0–200 by id) blocks, pick again; with
  nothing ahead it comes about. Movers are `knife` (thread gaps, slide along hulls while on a pass; holders make way for them, and they for close-in
  ships). **Short-ranged Artillery moves too** (`lineMoves`: `standoff` with `prefRange` < `MELEE_ZONE` 250): what looked like crowding on Selenar
  Prime was mostly his 664 "Tanky Paladins", on Artillery with a stance distance of 48, standing hull to hull as a wall with the Bot's Front line
  holding against it (per-design breakdown at 200 s, old → new: Bot cruisers mix 0.04 → 0.28, his wing Front line 0.05 → 0.25, Paladins 0.33 → 0.72;
  hull gaps 4–14 → 8–36; speeds 0.2–0.5 → 0.9 of top). The whole-battle mix stays 0.18 (peak 0.22; old 0.06) because a third of the ships are not
  in the fight at any moment and can't be: his 440 missile boats holding at 420, the Bot's 222 forts, and ~850 Bot destroyers (speed 10) still
  marching in from 2,000 blocks back. `fU` no longer turns right round once the fleets have passed through each other.
  **Cost, measured:** movers against holders on equal fleets (`--line-team`, value still armed, 2 seeds × both sides): −13 points on average (`line`
  −7 +8 −19 −30, `mixed` −8 −27 −11 −9), so holding is the better way to fight and moving is the better-looking one; with the rule on for everyone
  that is even. **Selenar Prime's result flips**: old movement he wins (as in the real battle), new the Bot wins (59% : 18% of value still armed,
  over in 255 s instead of ~600): his fleet is a tank wall in front of unguided missile boats, and missiles (and every splash weapon) fed on
  packed, standing walls; the Paladins also die fast once they leave their wall (armour on the front). Weapon roles (`tools/weapon-roles.mjs`)
  **not re-run yet**. Test fleets, mix 40–120 s: `heavy` 0.38, `mixed` 0.35, `line` 0.24, `closein` 0.38. Bench 1,000 v 1,000 12.7 s. Tried and
  dropped: **ranks** (a ship closing to its distance slows behind whoever is in its way): no change on Selenar Prime (gap 16–26 either way) and it
  slowed ships threading their own defences (the maze test, 7 of 8). Tests: `test-designer` (maze, make-way and "the melee" pass), `test-world`.
  Replay sent: `Selenar-Prime-refought-NEW`, picture `Selenar-Prime-old-vs-new` (whole battle, centre, wing, close up at 180 s).
- **Live 14 Dec 2026** (owner, on the Selenar Prime replay: "wow thats so good! well done! make it live"): `v3-dev` fast-forwarded onto `main`
  after `npm test`. Weapon roles still to be re-measured under the new movement.
- Replays sent: `battle-1-BEFORE`, `battle-2-A-new-flankers-raiders-charge`, `battle-3-B-front-line-moves-too` (`heavy` ×1.5, seed 1),
  `frontline-only-1-BEFORE`, `frontline-only-2-B` (`line` ×1.5), and a picture of all four at 75 s.

**Shipyards of one design fold into one box with Edit all (owner, 14 Dec 2026: "sometimes I've built like 80 of one shipyard can you make shipyards of the same design a collapsible box too and add an edit all button, so i can expand and edit individually or collapse and edit all at once and make it live when your done")**, **live 14 Dec 2026**. World panel (`src/galaxy/app.js`, Shipyards part): yards are grouped by design id; a design with 2+ yards shows one `.ygroup` box "Name ×N" (fold button, key `yg:<planet>:<design>` in `ui.folds`, starts folded, remembered per browser) with Rename, **Edit all**, earliest next build, how many are changing, total built/paid; opened it lists each yard with its own Edit as before. Single yards unchanged. Edit all opens the yard dialog in mode `editall` (price = N × one edit, "Change all N") or the designer (`editCount` in the embed: "Change N shipyards", price × N). New `editShipyards()` / `quoteEditAll()` / `editableYards()` (`src/world/world.js`): all or nothing, one payment, one log line now; edit jobs get `n` (first) / `quiet` (rest) so finishing logs one line. Server action `editall` { planet, from, design } (`server/game.mjs`). Yards already changing or being sold are skipped. Test in `tools/test-world.mjs` (on a copy of the world). Checked in headless Chrome with 80 yards (folded, opened, dialog, after Edit all). Page only, battles unchanged (no replay). Patch note: Shipyards Edit line.

**The Inferno horror (dragon), second round: bigger, a new look, real animation, a swept breath, a new death (owner, 14 Dec 2026:
"dimension inferno horror looks pretty good but can you improve the animations and looks and death of this creature you can change how
it attacks to suit also it should probably be a bit bigger")**, **live 14 Dec 2026** (owner, after the second
`inferno-horror-after.html`: "great work, make it live!"; `npm test` passed, `v3-dev` fast-forwarded onto `main`). Replays sent:
`inferno-horror-before.html` (3 dragon titans, seed 5, the old build) and `inferno-horror-after.html` (seed 6, then seed 5 again
after the follow-up below). Nothing asked (he gave
leave to change how it attacks). **Kept, because he settled them** (11–12 Dec): a red dragon, 66,000 hit points and 1.5× the angel's
damage a second (2,700), fireballs that burn enemies only and stop on the first hull, range 80, gate 20×20 for 7,500 cr, the 30 s fury.
- **Looked first** (headless Chrome, `tools/replay-shots.mjs` with `HOR=3`): a small stiff red cross: ellipses for a body, a stub of a
  tail swinging on a sine, four straight fingers a wing, heading jumping at each recorded point, six fireballs appearing at once out of
  its middle whichever way it was flying (it circles, so usually sideways).
- **Sim** (`blocks.js` `DRAGON`: `r` 7 → **10**, `cooldown` 1.5 → **3** (the whole cycle), `count` 6 → **12**, new `windup` 0.4,
  `gap` 0.1, `hover` 0.35, `swing` 2.5, `mouth` 9, `neck` 1.2; `battle.js` `dragonAim`, `dragonInhale`, `dragonBreath`, the dragon
  branch in `updateFighters`, `steerFighter` `breathing`): a breath is a **stream**. When the rest is over and a block of its mark is
  within 80 it picks the block (kept as an offset from that ship's middle in `Fi.lx/ly`, the ship in `Fi.ft`: fields a creature never
  used), swings round to face it at 2.5× its turn rate while slowing to 35% of its speed, draws breath for 0.4 s, then breathes 12
  fireballs one a tick, swept from one side of the ±0.35 cone to the other (`Fi.at` counts breaths: odd and even sweep opposite ways),
  each from its **jaws** (9 blocks ahead of its middle, the neck turned up to 1.2 rad towards the mark), re-led every tick; the breath
  ends early if the mark dies or leaves 80 × 1.15 and nothing else is in reach. Damage a second unchanged (12 × 675 / 3 s = 6 × 675 /
  1.5 s). **Body 10 across**: its own hit circle in the fighter grid (`o.radius`; other creatures stay 7), bodies keep `H.r + o.radius`
  apart (was `2 × H.r` between equal bodies only), `bodyPad` uses its own `r`.
- **Viewer, how it moves** (`model.js` `matchBreaths` (each fireball put down to the dragon of its side nearest its start: `F.brS`,
  `F.brI`), `breathAt`, `BREATH_GAP` 2.5; `renderer.js` `DG` (its skeleton's numbers), `dragonRig`, `dragonWing`, `dragonHead`,
  `dragonBody`, `drawDragon`). Stateless as before. Its path is `creatureAt`'s curve; 13 stations down its back and tail take their
  direction from the path where its middle was that far back (`creatureDist` / `creatureTimeAt`), but the back may bend only 0.12 rad
  a station along the trunk and 0.34 along the tail, so in a tight swing it turns like a body and the tail curls after it (pure path
  following folded it up like a shrimp: tried, seen, changed); a slow wave runs down to the tail's blade. Head looks 3 ticks ahead;
  wings beat every 1.5 s (spread on the way down, folding to about 40% on the way up, the fan of fingers closing, the inner wing
  folding more in a turn), sweep forward and beat deeper while it hangs in the air. Breath: from 6 ticks before the first fireball the
  head draws back and to the side the sweep starts from, the seams of its neck light up one stretch after another from the chest, the
  chest swells, sparks are drawn into its jaws, forelegs reach out; then the jaws are held exactly where each fireball starts (the
  neck is a curve from chest to skull), a jet of flame at the mouth; for 8 ticks after, the glow sinks and smoke curls off. It comes
  through its gate at 30% of its size with wings folded and unfurls over 1 s, the tail following it out. Under about 46 px long it is
  drawn `lite` (no spines, legs, claws, sparks). Replays from before still play (fireballs that start at its middle: the head turns
  the way they fly).
- **Viewer, how it looks**: new opaque shapes in the fragment shader, codes **3.6** (a stretch of scaled hide: rows of plates, the
  paler belly along both sides, lit as a tube so stretches overlapping down its back read as one body; `par` = the fire inside
  glowing in the seams) and **3.7–3.89** (a panel of wing membrane: a wedge from the wrist between two finger bones of unequal length
  (the shape's fraction carries their ratio, 3.8… = long leg on the other side), scalloped trailing edge, folds; `par` = burned away:
  noise holes with a line of fire round each); helpers `dgWedge`, `dgHot`, `dgNewRig`. About 1.4× the old size: 28 blocks snout to
  tail blade (was ~14), wingspan ~28 (was ~18). Wings: upper arm, forearm, four long fingers from the wrist, five membrane panels
  (down to its flank), a claw at the wrist. Horned head (two long horns, two cheek horns, a crest, brows, eyes, nostrils, a lower jaw
  and fire in the throat when the mouth opens), a ridge of amber spines from skull to tail, an arrowhead blade on the tail (four
  small legs at first: removed the same day, below). Palette: `dgMem2`, `dgLimb`, `dgRidge`, `dgCoal`, `dgAsh` added. `drawFireballs`: tongues of flame and
  sparks behind each ball, a flare where it leaves the jaws. `drawDragonBoom` 21: a slit of fire, a ring, flames thrown out.
- **Its death** (`drawDragonDeath`, `DRAGON_DEATH` 110 → **130** ticks; throes in `dragonRig` with q): throes: head thrown back, wings
  flung wide, every seam blazing, fire from its jaws. Then its own fire burns it down **from the pose it died in** (the same rig,
  frozen, drifting on by `deathFrame`; the throes now drift by the same rule so nothing jumps): a blast at its heart, a ring and
  flames; the fire runs out from the chest (0.9 ticks a block) along body, neck and wings; where it passes the hide shrinks away and
  flings off red-hot scales, leaving backbone, ribs, skull, horns and wing bones white-hot, cooling through orange and red to coal
  (`dgHot`); the membranes burn through in holes ringed with fire from the flanks outward (55 ticks); the skeleton crumbles to ash
  from the tail tip and wingtips inward (ticks 60–83), the neck then the skull last (100), eyes guttering out by 52; its heart, a
  coal under the ribs, beats at ticks 14, 24, 36, 50, 66, 84, 104 (slower each time, a ripple of light with each) and goes out last
  in a puff of sparks; embers and smoke throughout. A death the replay can't put down to a dragon: fire and embers only. Torn back
  through a tear: unchanged (`drawSuckedIn`).
- **Measured** (`node tools/horror-battle.mjs dragon --measure 16 4`, which now also prints the unit's damage into enemy ships and how
  long its creatures live: dragon titans, heavy armour round the gate, vs equal credits of destroyers / cruisers / battleships,
  15-min limit; old build → new): 16 seeds × 4 titans: fire damage into enemy ships 185k → 160k
  a battle, dragons live 52 → 44 s, enemy value kept .57 → .66, wins 2 → 1; 32 seeds × 3 titans: 118k → 127k, 45 → 45 s, .64 →
  .59, 7 → 7. Together (48 battles) 140k → 138k: **as strong as before**; killed outright (not torn back) a little more often (30 →
  38 of 160), being a bigger target (with the old 7-block hit circle it did 205k in the first set: the size is what costs it).
  Told the owner; levers `DRAGON.damage` / `hp`. Bench 1,000 v 1,000 identical (149:59, 241,640 block deaths, 4.25 MB). Compute
  unchanged (0.4–0.7 s a battle). `tools/test-designer.mjs` "dragons" updated (one fireball a tick, breaths of up to 12, a breath
  every 3 s, body 10) and passes (only that file run: owner asked for light testing; `npm test`'s other files don't touch dragons).
  Seen in headless Chrome at zoom 3–20: flight, a wingbeat, swing-in, wind-up, breath, arrival, death start to end, an old replay.
- **Texts**: designer tooltip (`app.js`), `shipStats.js` INFERNO HORROR warning, patch notes line. `CLAUDE.md` unchanged (no new
  standing decision until he has seen it).
- **After he saw it (owner, 14 Dec 2026: "very cool! i don't think it needs its front and back legs and can it turn to face a ship a
  bit more before it fires as the neck looks like it unnaturally overextends")**; `inferno-horror-after.html` sent
  again (seed 5, 3 titans: the same battle set-up as the before page). **Legs removed** (`dragonBody`: wings, body, neck, tail
  only; now a standing rule in `CLAUDE.md`). **The neck**: measured first: in the replay he saw, the jaws were turned a median
  0.71 rad from the body when a fireball left (90%: 1.42; fire direction up to 2.4 off). Two causes. (1) It fired on a timer whether
  or not it had come round, with the neck allowed 1.2 rad. Now the first fireball waits until it points within `DRAGON.face` 0.25
  rad of its mark (`dragonFacing`; up to `wait` 1.2 s more, the wait taken off the rest after the breath so the cycle stays 3 s)
  and `neck` is 0.7. (2) The bigger cause: a creature's "heading" was just the way it last moved, and `horrorBody` shoving it off a
  hull, wreck or other body (or a ship moving into it) turned that, mid-breath, up to right round. A dragon drawing breath or
  breathing now steers by a heading it remembers (`Fi.hd`, new array; `steerFighter`), doesn't slide off along hulls (with one
  close ahead it slows to 15% of its hover speed instead; `horrorBody` still holds it off), and a breath whose mark dies carries on
  at another only if that is within `neck` of where it faces (else it ends). In the sim: fire direction off the body median 0.17
  rad, 90% 0.34, 4 of 967 fireballs over 0.8 (was 128 of 720 after fix 1 alone). A path point is recorded every tick while it
  draws breath and breathes. **Viewer**: the replay has no headings, so while it breathes the body is turned to the way it faced,
  worked out from the fireballs (each one's direction less its share of the sweep: `faceOf` in `dragonRig`), blended in over the
  wind-up and out after; the path's direction is now taken across 4 ticks of path (`pathDir`) and across 3 blocks for each
  station of its back (hanging in the air it moves under a block a tick and the curve's tangent shook). Strength on the same 16
  seeds × 4 titans as the old build: fire damage 185k → **192k** a battle, creatures live 52 → 49 s, enemy kept .57 → .58, wins 2
  → 3: as before. Bench identical (149:59, 241,640, 4.25 MB); `test-designer` passes. Seen in headless Chrome: a breath on the
  way in and one swung into from circling (neck in line with the body, sweeping the stream).

**Defences built at once; tours load their own design (owner, 14 Dec 2026: "ok lets make defences get built immediately to speed up the tutorial, 5 minutes was stupid anyway. when i went to build a trade ship the ship i had already designed last was loaded in not your ship i assume that's the same for all the tutorials so can we have it that it loads in your design for all tutorials when that's finished make it live")**, **live 14 Dec 2026**. `DEFENSE_BUILD_HOURS` 5/60 → **0** (`economy.js`); `buildDefense()` (`world.js`) puts them straight into the garrison when it's 0 (no job; log "X built a … defence"); the job path stays for a non-zero value and for jobs already in the live save (they finish at their old time). Player text from `defenceReadyText()` ("ready at once"): world panel, yard dialog, toast, Tutorial pages, designer hint, tour. Tests (`tools/test-world.mjs`): instant build checked; the defence-job/siege part only runs when the build time is above 0. Tours: the designer's tour start (`src/designer/app.js`) loads `tutorialDefence()` for Defences and `sampleMerchant()` for Trade (was: whatever you last drew in the Merchant Designer); Undo brings yours back. Basic tutorial already loaded its own hull; Research and Pirates tours don't open a designer. The Defences tour goes straight from Build to the arranging steps (its "being built" step only shows if build time is ever above 0). Checked in headless Chrome: full Defences tour on the hot-seat page, and both tours over a different saved design.

**Defences tour builds a tiny defence and teaches arranging (owner, 14 Dec 2026: "i want players to actually build a defence make it a very small defence because at the start of the game players shouldn't be spending money on defence (defence is very cheap anyway so few blocks and a laser isn't a big deal) the tutorial should then teach how to arrange the defences if it doesn't already (i couldn't get to that step)")**, **live 14 Dec 2026**. Designer: `tutorialDefence()` (`src/designer/tutorialShip.js`, 6×5: 5×5 armour, hub in the middle, one laser on the front edge, **46 cr** as a defence) is loaded when the Defences tour's designer part starts (Undo brings back what was there); its first step points at it (`shownDesignRect()`), says it's cheap and that shipyards come first early on, Aegis fortresses mentioned as for later. Galaxy (`tourTick`, defences): the yard-dialog step no longer suggests an Aegis fortress; after ordering, new steps replace the old one-step "done": **being built** (time left) → open the world → open the Defences fold if shut → **Arrange defences…** → inside the arranger (the tour no longer hides there) 3 steps: move and turn it (moves on by itself once something moved/turned, `arrangeInfo()`; the tour zooms onto the defence, `arrangeFocus()`, both new in `src/galaxy/arrange.js`) → Blueprints… / Build missing → Save → done (detected by the world's layout changing; Back without saving returns to the Arrange step). Version 3.0 patch note (tours line) updated. Checked end to end in headless Chrome on the hot-seat page (new galaxy → tour → designer → Build defence 46 cr → waited at 3600× → arranger → Save → done), screenshots of the designer and the arranger steps.

**Tutorials say why Build is greyed out (owner, 14 Dec 2026: "the defences tutorial isn't working in my game", screenshot: Aegis Star Citadel IV loaded, 187,716 cr with 38,314 cr, the Defences tour's last step saying "check the red issues on the right" with none there)**, **live 14 Dec 2026**. Cause: the tour's first designer step sends players to the ready-made Aegis fortresses (about 150–190k cr; players start with 40,000), and the last step's greyed-out text always blamed red issues, so a player short of credits was stuck. `buildBlockedWhy()` (`src/designer/app.js`, before the feature tours) reads the button's state: unresearched blocks → names them; red issues → the old text; short of credits (button title "You have …") → price, credits, how much short, and "make it smaller / pick a smaller design from Start from / come back later". Used by the Defences/Trade tours' last step and the Basic tutorial's "Almost there". The Defences tour's Start from step now says the Aegis fortresses cost far more than you start with. Version 3.0 patch note (tours line) updated. Checked in headless Chrome with the owner's case (Aegis IV, 38,314 cr). Page only, battles unchanged (no replay).

**Shipyards build 3 ships, bounty 8–16% (owner, 14 Dec 2026: "i like the infinite scaling battles but what would be a good way to slow down the curve? our game will probably end by day 20 but 37 billion credits would be too much for the server to handle"; then "ok i think its fine make the 3 ships, bounty 8–16% live")**, **live 14 Dec 2026**. `SHIPS_PER_BUILD` 5 → 3, `BOUNTY_MIN/EVEN/MAX` 0.10/0.15/0.20 → 0.08/0.12/0.16 (`src/shared/economy.js`); pirates' kill bounty follows BOUNTY_MAX (16%). Battle-log bounty text now reads the constants (`world.js`, was a hard-coded "10–20%"). Tutorial, panels and designer read the constants. Version 3.0 patch notes: Bounty line reworded, new Shipyards line. Applies to the running game at once (every built shipyard makes 3 from its next build).
Why: `tools/sim-war.mjs` (4 players, 20 days, seed 1, stand-in battles, ~4,000 cr a bot ship) found the **bounty loop** (destroyed ships → bounty → shipyards that build forever) makes battle size compound: typical / biggest player battle on day 20, friends logging in daily (`--login 24`): now 3.6B / 5.5B cr (~900k / 1.4M ships); 3 ships 1.2B / 2.7B; 8–16% 2.2B / 4.4B; **both 580M / 1.6B (~145k / 390k ships)**; no bounty 157M / 401M; bounty capped at 6 h of income per battle 271M / 819M. Bots spending hourly (`--login 1`, his 3600× test): now 30B / 63B; both 2.1B / 3.0B. One 120-day run (now): a winner holding all 63 worlds on day 53. Admirals unaffected by 3 ships (close battles within 1.5×: 82% → 73–82%, no shipyard worlds lost, busy ~90%). Server limit: ~100k ships in one battle on 24 GB (SHIP_BYTES 170 KB). So even with both, day-20 biggest battles exceed it; **offered and not built**: a 6-hour-of-income bounty cap per battle, and fighting battles over ~50k ships at reduced scale. Payback in credits (told the owner): shipyard via bounty ~20 h now → ~42 h; merchant shipyard ~10 h on a good route (compounds fastest; owner: "trade is fine i think and can be countered by pirates"); domes and vats 30 h. sim-war's stand-ins don't trade, so real games may grow faster.

**Every world panel section folds, closed to start (owner, 13 Dec 2026: "make all the planet menu's collapsible and start collapsed, like shipyards, defences, admiral, ships here etc and make it live when done")**, **live 13 Dec 2026**. Page only. `psec()` (`src/galaxy/app.js`) turns every `<h2>` in a section into a fold button (title up to the first `<button>`; Build / Build merchant shipyard stay in the header); the body after a heading is only drawn when open. Open headings are remembered per browser in `ui.folds` (key = section + heading words without counts or plural s, so "Admiral here" and "Admirals here (2)" share one); default closed, Shipyards too (was open by default with its own `ui.yardsOpen` fold, now removed). Headers that hid useful numbers got them: **Ships here (n)** and **Battle here · in 3 h 12 min**. CSS `.psec > h2.shut` drops the header line when closed (`src/galaxy/index.html`). The world's facts at the top (income, lanes, Can't attack…) stay out of the folds. Version 3.0 patch note (Worlds line) updated. Checked in headless Chrome: all six sections closed, each opens and shows its contents.

**Build merchant shipyard greyed out until the world has a trade route (owner, 13 Dec 2026: "build merchant shipyard should be greyed out till a trade route is created if a player hovers over it should say why, make it live when your done")**, **live 13 Dec 2026**. Page only (`src/galaxy/app.js`): `mbuildWhy(P)` (not researched, else no `world.routes[P.id]`) greys the Trade section's button with `aria-disabled` (not `disabled`, so the hover tooltip shows the reason in every browser) and a press toasts the reason (phones have no hover); CSS `button[aria-disabled="true"]` looks like a disabled button (`src/galaxy/index.html`). My defaults: the server still accepts a merchant shipyard without a route (only the button is greyed, as asked; nothing else reaches it); a world whose route is deleted greys it again. Trade tour: on a world with no route the Build step explains it and offers Finish. Tutorial Trade page and the Version 3.0 Trade line say to create the route first. `npm test` passes.

**Economy screen: spending no longer crossed out (owner, 13 Dec 2026: "in my economy my spent money is crossed out why? if its a bug can you fix and make it live")**, **live 13 Dec 2026**. A bug: the Spent tile and the Money out column used the class `out`, which the page also uses for knocked-out players (`.out { opacity 0.45; line-through }`), so they were faded and struck through. Now `ec-in` / `ec-out` (`src/galaxy/economy.js`, the `#econ` CSS in `src/galaxy/index.html`). Page only; `npm test` passes.

**Gender-neutral admirals; the horrors renamed Dimension Aurora / Inferno / Umbra Horror (owner, 13 Dec 2026: "admirals can be any
gender, change his own choice to something cooler and more descriptive, the names of the horror weapons shouldn't have witch,dragon,angel
they should be called something else dimension "something cool" horror … make it live when your happy"; then: "i didn't mean the players
choose the gender i just meant they would have what they thought in their heads")**, **live 13 Dec 2026**. Admirals have no gender: every
player-facing line about them says "the admiral" / "they" / "their" (galaxy `app.js` admiral panel, order buttons and tooltips, fleet panel,
rename hint; `world.js` battle-log lines and errors; `tutorial.js`; patch notes; designer flagship hints; `government.js`). No pronoun field
and no picker (his second message); admiral names unchanged. The no-orders order **"His own choice" → "Independent command"** (button,
orders line, tutorial, log line "Back to independent command"). Horror units, on screen only (ids `BT.ANGEL/DRAGON/WITCH`, `ANGEL`,
`DRAGON`, `WITCH`, replays and saves unchanged): angel → **Dimension Aurora Horror** (summoning circle), dragon → **Dimension Inferno
Horror** (summoning gate), witch → **Dimension Umbra Horror** (summoning mirror): block names in `blocks.js`, designer hints/toast,
`shipStats.js` errors and warnings (AURORA/INFERNO/UMBRA HORROR), government units, tutorial, patch notes. `test-designer` string checks
updated. Text only: no battle change (no bench, no replay).

**18 players (owner, 13 Dec 2026: "more and more of my friends are interested in my game can we get it to support a max of 18
players now?")**, **live 13 Dec 2026** (owner: "great work, make it live!"; new games only). `rules.js` `MAX_PLAYERS` 14 → **18** (= `MAX_SEATS`, the 18 `CHOOSABLE_COLORS`, so
every seat still gets its own colour); `/admin` new game: people 1–18, bots 0–17, the page's check 2–18 seats; comments in
`setup.mjs`, `galaxyGen.js`, `world.js`. New games only (map generation); a running galaxy could already take late joiners up to 18
from `/admin` → Add a player. Worlds per player unchanged (15). Measured: 15/16/17/18 players → 228/243/258/273 worlds,
417/431/439/463 lanes, radius 716/739/762/784 (14 players: 213 worlds, radius 692), ~60 ms to generate; 18 seats all unique
colours. Tests: `test-world`'s generation loop now covers 2–18; 18p seed 3's home 16 has two lanes ending at 0.851 × its radius,
just past the test's 0.85 line, so the test's "inward lane" check is 0.86 (generator unchanged, so loading saves can't add lanes);
`test-server` 2 + 17 bots refused. Patch notes Galaxy line "up to 18 players". No battle code changed (no bench, no replay).

**Basic tutorial: spend everything on shipyards, test your design, swap designs, defences when losing (owner, 13 Dec 2026: "the basic
tutorial should recommend spending all credits on shipyards straight away as the optimal play, it should also say you'll have more credits
soon anyway and it show how to test your design, if you end up not liking your design you can make a new design and edit all your shipyards
to that design just make sure the new design doesn't cost less and it should say if you are ever starting to lose try building defences find
out how in the advanced tutorial")**. Designer part (`src/designer/app.js` guideTick): new step "Test it before you pay" after the engines,
glowing on Test battle; the tour hides while the test window or its replay is open and moves on after it closes (or Next skips it;
`guideTested`, `guideSeenTest`). Galaxy part (`src/galaxy/app.js` guideTick): the finale is now two pages (`guidePage`): "Spend it all on
shipyards" glowing on the Credits readout (spend all credits now, more come every hour), then "That's all you need to play!" (admirals,
not happy with a design → new design + Edit each shipyard, not cheaper since nothing comes back; starting to lose → defences, see the
Advanced tutorial; Back/Finish). Patch-note line under Starting out reworded. Checked: build + page load only (no battle change, no
replay). **Live 13 Dec 2026** (owner: "Brilliant make it live!"; `npm test` passed; `v3-dev` fast-forwarded onto `main`).

**Weapon roles: each weapon has a job and a counter; lasers a huge slow shot, plasma every 5 s, point defence 135 cr (owner, 13 Dec 2026:
"its time to balance the weapons in the game, each weapon should have a distinct purpose what they are good at and should also have a
counterplay to beat it. you and i should be on the same page as to what each weapon should do and how it is countered and therefore what the
tooltip reads as well")**, **live 13 Dec 2026** with the rounds below (owner: "perfect this is great make it live and our the other changes earlier live"; `v3-dev` fast-forwarded onto `main`). Roles agreed first (my table, his corrections: "lasers have poor dps so they are also
bad against big ships aswell. auto guns are good against heavy armour too… best against everything in range bad against long range. guided
missile is also good against everything beaten by point defence… both missiles are good against shields. point defence is too good… lets
double its price as long as it's still cost effective versus missiles and fighters and is beaten by other weapons… fighter bays should be
good value when they outvalue the enemy… plasma probably needs a buff too attack rate it should be the best at taking down big ships…
shields are weak versus missiles. rift engine is strong versus everything, it should not be cost effective… horror pods should be bad when
you out value the enemy and good when the enemy out values you. the new units are support units they should lose cost for cost by themselves
but do well with a fleet… just test each weapon to make sure its good at what its good at in a cost effective way and bad at what its bad
at"). Then asked (AskUserQuestion) with measurements: point defence **"135 cr (+50%)"** (at 180 it lost to missile boats at equal value,
failing his own condition; offered 150 / 180); plasma **"Every 5 s"** (offered 7 s, recommended); lasers, **his words: "increase laser damage
and reload in a 20 vs 20 small ship battle the laser ships should obliterate half the ships before they even fire back but their dps will
still suck"**; auto guns, **his words: "auto guns have almost the best dps per price and don't miss very often unlike cannons… should already
be an excellent all round weapon"** (offered 75 damage: not changed); flak, **his words: "change the tooltip to great against fighters and small
ships decent versus everything does almost nothing to shields"** (offered: armour resists flak: not changed). The roles below are what the
tooltips now say; keep them when balancing.
- **Roles** (designer `BLOCK_HINT`, each ends "Best against: … Beaten by: …"): laser = small fast ships and fighters / heavy armour, shields,
  big ships; cannon = big slow heavily armoured ships / small fast ships, outranged by missiles; auto gun = anything in range, heavy armour
  too / long-range ships; missile = big slow ships, tight groups, shields / point defence; guided = everything / point defence; point
  defence = missiles and fighters, a hard-hitting gun up close / guns from beyond 80; fighter bay = an enemy you outvalue, long battles /
  point defence, flak, lasers; plasma = big ships in a line / spread-out small ships; flak = his words above; shield generator = flak and
  steady small hits / missiles; rift = strong vs everything, not worth its price, hurts your own fleet / spreading out, destroying it;
  horror pod = best when outvalued, bad when you outvalue; angel / dragon / witch = "a support unit: weak on its own, strong with a fleet".
  Rift projectiles already never hit horrors (they fly through fighters; `voidDmg` blasts skip horrors): nothing to change.
- **Numbers** (`blocks.js`): `BLOCKS[BT.PD].cost` 90 → **135**; `WEAPON[BT.LANCE].cooldown` 10 → **5**; `WEAPON[BT.LASER]` damage 400 → **1,000**,
  cooldown 15 → **35** (28.6 dps, was 26.7: "dps will still suck"), range 340 → **400** (my default, told to him: cannons reach 360, so lasers
  couldn't shoot first), new **`vs: { [BT.HEAVY]: 0.1 }`**: heavy armour takes a tenth of the beam (`fireLaser` in `battle.js` spends hp / share
  of the budget on such a block; for "bad against big ships"; my default, told to him). Patch notes Version 3.0: four new Weapons lines.
- **Measured with a new tool kept in the repo: `tools/weapon-roles.mjs`** (every weapon on one 60×30 hull, ~2,400 cr of that weapon on its
  edges, stance to suit, against equal credits (or `ODDS`) of 8 kinds of target: generated swarm, heavy-skinned capitals, artillery, mixed
  fleet, a PD screen, carriers, missile boats, shielded ships; `--set` tries numbers, `--small` the 20-laser-boat test, `--special` shields /
  overrunning carriers / horror pods, `--replay`, `--replay-small`). NB in `BT` heavy armour is **3**, armour 2, frame 4. Scores swing ±0.2
  with 4 seeds and every change moves the generated targets too (they carry every weapon). Before → after, against the average weapon
  (+ = better than most): **point defence** was best at almost everything (+0.2 to +1.3 in every column) → best only vs missile boats (+0.89)
  and carriers (+0.48), below average elsewhere; beats missile boats 0.63, carriers 0.82 outright. **Lasers**: 20 laser boats vs equal credits
  of cannon boats: lasers kept 15% / cannons 77% → lasers 80% / cannons 14% (replay seed 2); vs auto-gun boats score −0.78 → +0.84; about
  29% of cannon boats (17% auto) are out before they hit back, **not half** (told him); against big ships lasers are still above average
  (they snipe exposed 900-hp guns at 400; heavy-skinned capitals +0.66, cannons +0.86): told him; lower alpha (700 every 25 s) makes them bad
  vs big ships but also loses most of the small-ship win. **Plasma**: vs capitals +0.06 → +0.26 against the average (replay seed 2: score
  0.20 → 0.60, 190 → 65 s); **cannons are still better against heavily armoured big fleets** (told him). Shields: vs missiles −0.69 without →
  −0.82 with (weak vs missiles ✓), vs flak 0.01 → 0.90. Carriers at 2 : 1 vs the mixed fleet 0.97 (cannon ships 0.74), at 1 : 1 −0.54.
  Horror pods: outvalued 0.4 : 1 −0.84 with vs −0.85 without, outvaluing 2.5 : 1 0.76 vs 0.82: they barely matter either way in this test
  (told him). Support units and the rift not re-measured (earlier entries: support titans win more than plain ones; rift fleets narrowly lose
  to equal pure fleets). Bench 1,000 vs 1,000: 13.8 → 13.2 s compute, survivors 144:95 → 154:63, block deaths 208,124 → 239,256, 4.31 → 4.21 MB.
- Tests: `tools/test-designer.mjs` fighters-at-Aegis test needs 500 samples, not 1,000 (the fortress's 1,000-damage lasers now kill its
  fighters between refills; still 0 on blocks); `tools/test-world.mjs` bots' defence orders also counted from `botDef` (5-minute jobs came and
  went between the 15-minute samples once prices changed the game's course). `npm test` passes (the server's "its replay is listed" failed once,
  passed twice on rerun: known timing). Replays sent: `lasers-before.html` / `lasers-after.html`, `plasma-before.html` / `plasma-after.html`.

- **Second round (owner, 13 Dec 2026, after the replays: "i don't like changing damage for particular types of blocks or things i
  like the same damage for everything you can note that, so i would like to remove the reduced damage versus heavy armour and in the last
  version lasers dominated the meta because cannons couldn't even get a shot off so keep the range at 340… The low dps of lasers makes them
  bad against big ships but the bigger reason is other weapons don't miss versus big ships so lasers lose both their advantages i think
  that's enough even if its not reproduced in tests. i have decided i'm happy to make some things immune to damage though so lets say the
  mass of flak projectiles is so small that shielded ships are immune to flak damage make sure that is said on both shield and flak tool
  tips")**, **live 13 Dec 2026**. **Owner's rule: every weapon does the same damage to every block type; no per-block damage
  modifiers** (flak's `vs` map is all 1s; don't add others). Immunity is allowed. Laser: `vs` gone, `fireLaser` budget loop back to
  `min(hp, budget)`, **range 340** (1,000 every 35 s kept). **Flak `shieldMult` 0.01 → 0**: a shield that is up (blue or the angel's white)
  takes a flak hit whole and loses nothing (`shieldAbsorb` with m 0); once a shield is down (restarting at 25%) flak gets through; `damageCell`
  now tallies only what the shield really lost (× min(1, m)); `fireFlak` scores a ship with a shield up ×0.02 (it goes for others). Tooltips:
  flak "Its fragments are too light to get through a shield: a ship whose shield is up takes no flak damage at all", shield "Flak can't hurt a
  ship while its shield is up", weapon table flak line; laser hint now says beaten by big ships because "its damage over time is low, and other
  weapons don't miss them either". Patch notes laser and flak lines rewritten. Measured: 20 laser boats vs cannon boats 17% out before they
  hit back, score 0.55 (range 400: 29%, 0.63), vs auto 10% / 0.83, frigates 2% / 0.86, missile boats 8% / 0.02; replay seed 2 lasers kept 75%,
  cannons 18%; shields vs flak 0.10 without → 0.90 with, vs missiles −0.65 → −0.87, vs cannons −0.05 → −0.48. Bench 1,000 v 1,000: 15.6 s
  compute, survivors 149:59, 241,640 block deaths, 4.25 MB. Test: `tools/test-designer.mjs` (flak on a shielded ship: shield and block
  untouched). `npm test` passes. Replay re-sent: `lasers-after.html`.
- **Horror pods: why they miss their purpose** (measured for the owner, 13 Dec 2026, `/tmp`-style `pods.mjs`/`pods2.mjs`: 8 cannon
  gunships (7,359 cr) with a pod buried inside vs the mixed fleet, seeds 1–4): pods burst only when the ship is destroyed, its hub dies, 25
  of the pod's blocks are lost or it's cut off, but **most ships end a battle disarmed (guns shot off), not destroyed**: outvalued 0.4 : 1,
  6–7 of 8 ended disarmed, 1–2 destroyed, so ~2 horrors a battle (score −0.80 with pods vs −0.84 without; horror damage 26k to the enemy, 11k
  to the pod side); outvaluing 2.5 : 1, 0–3 burst, late, when the enemy is nearly gone, so the horrors fight the pod side (125k to it vs 7k
  to the enemy) and the battle runs on (score 0.48 vs 0.83 without: the "bad when you outvalue" half works). Asked the owner how to fix.

- **A horror pod counts as a weapon (owner, 13 Dec 2026, after being told why pods miss their purpose: "Having a pod is still
  considered a weapon even if it doesn't attack")**, **live 13 Dec 2026**. Nothing asked (his words settle it). `battle.js`
  exports **`armedShip(e)`** = `e.weapons.length > 0 || e.pods.up > 0` (`e.pods.up` = pods not yet burst, kept on the pods array so no
  new entity field: the literal is at 127); used wherever "armed" meant `weapons.length`: the armed lists (rout, battle end, targets),
  threats, flanker goals, dance partners, disarmed ships fleeing, fighters'/horrors' targets, an admiral's ship teleporting out,
  survival in `readBattle` (`battleSetup.js`), the designer's test / simulator results, balance data. Not changed: support units'
  gifts (ships with guns) and merchants' escape (guns in reach). Designer: a pod-only design warns "Only horror pods…" instead of "No
  weapons"; pod tooltip and the patch notes Weapons pod line say it. Measured (`/tmp`-style `pods.mjs`, 8 pod cannon ships vs the
  mixed fleet, seeds 1–4, before → after; plain ships −0.84 / −0.48 / 0.83): outvalued 0.4 : 1 −0.80 → **−0.54** (horrors 7 → 30 in 4
  battles, horror damage to the enemy 26k → 186k, to the pod side 11k → 40k; battles 82 → 165 s); even 1 : 1 −0.44 → **+0.09**;
  outvaluing 2.5 : 1 0.48 → **0.60** (still below plain 0.83 ✓). Bench 1,000 v 1,000 identical (149:59, 241,640, 4.25 MB). Test:
  `tools/test-designer.mjs` horror pods (guns gone, still in the fight; pod burst → disarmed; pod-only warning). `tools/weapon-roles.mjs
  --replay-pods ratio seed out` added. Replays sent: `pods-before.html` (seed 1: 2 horrors, −0.75, 83 s) / `pods-after.html` (7
  horrors, −0.54, 143 s). `npm test` passes.

- **Horror pods: three guns tried, then taken back (owner, 13 Dec 2026: "It would be cool if the horror pod had 3 weapons each from
  a different third of the pod…"; then "I meant the horror itself being a blob with multiple mouths")**: commit 21459c7 gave the pod
  three guns; reverted in d3da0df. The pod has no attack again (it still counts as a weapon).
- **The horror's three mouths (owner, 13 Dec 2026: "I meant the horror itself being a blob with multiple mouths i thought it would make
  sense to fire like that from the 3 angles"; his earlier words for the idea: "so they can still fire at one ship the same but when
  surrounded they have even more dps")**, **live 13 Dec 2026**. Nothing asked. `blocks.js` `HORROR_MOUTHS` 3, `HORROR_MOUTH_R` 3.6,
  `horrorMouthAngle(fid, t, s)` (= the viewer's slow spin of the mass `hash01(fid, 1)·2π + 0.004·t` + 0.5 + s·120°; fid = the horror's
  launch record `Fi.rec`, t in ticks; blocks.js now imports `hash01` from rng.js). Sim (`battle.js`): `horrorMouths(i)` (each mouth its
  own reload, in `Fi.cd` / `Fi.gc` / `Fi.ab`, which a horror used for nothing else; `addHorror` sets all three), `horrorBolt(i, m)`: a
  block of the ship it circles that lies in that mouth's third (3 tries of `aimInRange`), else the nearest other enemy ship whose
  middle lies there, else an enemy fighter there; the bolt leaves from the mouth (3.6 from its middle). Damage, range, reload per mouth
  unchanged (1,800 a bolt, 120, 1 s). Viewer (`drawHorror`): three big mouths on the rim at those angles (they turn with the mass), four
  small ones between them (was seven, the biggest in the middle). `horrorBody` now lets other bodies give way before the push off a hull
  and takes 3 passes, not 2 (the changed battles showed a horror squeezed between another horror and a stream of debris, pushed 3.6
  blocks into a chip; the old order let the last push be the horror-horror one). Patch notes Weapons pod line.
  - **Measured**: a still, unkillable horror among 12 still frigates 100 off, 60 s (`/tmp`-style `hm.mjs`): all on one side 60 → 71
    bolts (sometimes the cluster straddles two thirds as the mass turns), all round 60 → 180. 4 horrors vs 20,000 cr (`hstr.mjs`, 6 seeds;
    horrors alive at the end / armed ships left / battle length): frigate-destroyer-cruiser mix 5/6, 1.0, 75 s → 6/6, 0.8, 64 s; cruisers
    + battleships 6/6, 0.2, 70 s → 6/6, 0.2, 51 s; frigate swarms 3/6, 3.3, 51 s → 5/6, 0.8, 52 s (stronger mostly against swarms that
    surround them). Pod ships (8 cannon gunships with a buried pod vs the mixed fleet, 8 seeds; plain −0.86 / −0.46 / 0.85): 0.4 : 1
    −0.45 → −0.31 (horror damage to the enemy 199k → 388k), 1 : 1 0.24 → 0.12, 2.5 : 1 0.71 → 0.71: pods help more when outvalued, not more
    when outvaluing. Bench 1,000 v 1,000 identical (149:59, 241,640, 4.25 MB). Test in `tools/test-designer.mjs` "horror mouths" (52 bolts
    in 40 s at enemies on one side, 124 surrounded; every bolt from a mouth); "horror bodies" 0.00 deep. `npm test` passes. Replays sent:
    `horror-mouths-before.html` / `horror-mouths-after.html` (4 horrors vs a frigate swarm, seed 2: 65 s, 2 horrors left → 42 s, 3 left).

**The witch horror, sixth round: a new look, real animation, a new death; she leaps onto the hull and holds on while she strikes
(owner, 13 Dec 2026: "i made a "witch"(only inspired by the general idea of a witch) horror creature she comes from a dimension that
imbodies pride, beauty, deadliness i like the idea of her claws and how she moves and attacks but i was hoping you could improve her
animations and looks and death animation to look more professional if you need you can change the mechanics of how she attacks or moves
to suit your new better animations")**, **live 13 Dec 2026** with the appendages below (owner, after `witch-appendages.html`: "absolutely perfect! make it live"; `v3-dev` fast-forwarded onto `main`). He didn't ask for the crown, the hair or her strength (+52% strikes) to be changed.
Nothing asked (he gave leave to change how she attacks and moves). **Kept, because he settled them**: a woman, no witch's hat, a gown,
no back legs (she drags herself on her arms), four hooked claws a hand, no violet glow when she attacks, bursts of five strikes at five
blocks, her lingering eyes at death, damage 900 a strike, 30,000 hit points, speed 40, the 30 s curse. My design, told to him: a
diadem of six pale spines round her head ("a crown of thorns": pride; not a hat, said so, easy to take off: `witchCrown`), one long
tail of black hair bound with two pale rings instead of loose strands, bare pale arms (the sleeves and torn cuffs are gone).
- **Looked first** (headless Chrome is here: `/usr/bin/google-chrome`, Playwright in `/opt/npm-tools/node_modules`; screenshots of
  the live build): she read as a purple insect (a cluster of same-coloured ellipses, stick arms with visible joints, a tiny head),
  her heading jumped at every recorded point (straight pieces 0.3 s long), she stopped up to 15 blocks off the hull facing the
  *ship's middle*, so her arm was drawn stretched to twice its length to reach the block, and her death was a crack and then
  purple strips that looked like worms for 8 s.
- **Mechanics** (`blocks.js` `WITCH` + `leap` 60, `cling` 8, `creep` 10; `battle.js` `witchHold`, `witchLetGo`, `WITCH_BOX` 5, new
  fighter array `Fi.at`; her place on the hull in `Fi.lx / Fi.ly`, the taxi fields a creature never used): when a burst starts
  (unchanged: the hull within 15) she no longer stands where she is. During the 0.3 s wind-up she **leaps at the nearest stretch of
  the hull** at 60 blocks/s until the first block straight ahead of her (a ray, `sweep`; a small ship's `hullGap` is only the box
  round its blocks) is 8 from her middle, never nearer than 5 to the box; then she **holds on**: her place is kept in the ship's own
  frame, so the ship carries her along as it flies and turns; she faces the hull, creeps in 10 blocks/s after blocks she tears away,
  and when the burst ends lets go along the hull the way she circles. `horrorBody` and steering are skipped while she holds
  (`updateFighters` loop 1); a point of her path is recorded **every tick** of a burst (and where the leap starts). A burst begun at
  fighters with no hull in reach works as before (she stands still). Damage, burst, gap, rest, range, hit points, speed unchanged.
  **She lands more strikes** (bursts no longer break off when the ship moves away): see the numbers.
- **Viewer, how she moves** (`model.js`: `creatureAt` (a Hermite curve through her recorded points; `fighterAt`'s straight pieces
  stay for everything else), `creatureDist` / `creatureTimeAt` (distance travelled and its inverse, kept per fighter in `F._cum`),
  `burstAt(f, t, before, after, out)`, `BURST_GAP` 4.5, `L.wk` (a strike's number in its burst, set in `matchStrikes`: odd = left
  hand); `renderer.js`: `WR` (her skeleton's numbers), `witchFace`, `witchRig`, `witchPetals`, `witchCrown`, `witchTail`,
  `witchBody`, `drawWitch`). Nothing is kept between frames (scrubbing works): everything is worked out from the replay at time t.
  **Follow-through**: her head looks where she'll be in 0.9 ticks, then chest, hips (0.9 ticks ago), the three tiers of the gown
  (1.7, 2.7, 3.9) and each stretch of her hair later still, so train and hair swing out through a turn. **Planted hands**: strides are
  measured along the distance she has travelled since she last let go of a hull (`stride` 15 blocks, each hand planted for the first
  0.42 of it, left and right half a stride apart), so a hand stays where it lands in space while she hauls herself past, then
  reaches for the next hold (the future path is in the replay); a small pale ripple where the talons bite. **Arms**: two bones, the
  elbow always pointing away from her body and "raised" (drawn shorter) when the hand is straight out to her side, folding up when
  the hand is close to the shoulder: no side to flip to. **At a hull**: she turns from the way she was crawling to face the blocks
  she'll strike (never by her velocity there: the ship is carrying her), leans in up to 2.4 (+1.0 a strike, her shoulders stopping
  2.8 short of the nearest block), and for each strike the arm on its side draws back (from 2.4 ticks before), lashes out to the
  block (the strike's own beam, which rides the ship), rakes 1.3 across it and returns to guard by 2.8 ticks after; her shoulders
  twist into it and her head follows the block; pale streaks behind the talons, no colour. She grows from a quarter of her size as
  she steps out of the mirror (9 ticks). Under about 40 pixels long she is drawn `lite` (no lag, no fingers, locks, lacing, ripples).
- **Viewer, how she looks**: four new opaque shapes in the fragment shader (codes 8.6 a gown petal with satin shading and a thin
  pale hem, 8.7 a tapering limb, 8.8 a hooked talon, 8.9 a shard of mirror, 8.93 smooth skin; an opaque piece's alpha carries one
  shape parameter: `par(col, v)`). From above: a gown of three tiers of long pointed petals (peplum, skirt, train: `witchPetals`;
  the fan closes as she speeds up, opens when she stops, flares when she strikes and dies), a wine sash with two ribbons, a
  narrow-waisted laced bodice, pale lavender shoulders with shoulder blades and spine knobs, long bare arms with a spur of bone at
  the elbow, narrow hands with four long talons each, a pale face with dark eye hollows and burning eyes, the diadem, the tail of
  hair. Palette `wcSkin` … `wcChip` in `C` (old `wcGown`, `wcDress`, `wcHem`, `wcClaw` are unused now). `drawClaw`: four gouges one
  after another across the block (gone in 3 ticks: the block usually is too), a glint, sparks thrown the way the hand went, chips.
  `drawWitchBoom` 22: a slit of pale light opening and closing over the mirror, shards of glass.
- **Her death** (`drawWitchDeath`, `WITCH_DEATH` 100 → 112 ticks; throes in `witchRig`/`witchBody` with q): she rears back, arms
  flung wide, cracks of light running over her; then **she breaks like the mirror she came through**, from the very pose she died in
  (the same skeleton, frozen): a pale flash and one thin ring, 30 slivers of glass tumbling out and flashing as they turn, the
  gown's petals letting go tier by tier and drifting out like a flower shedding, each burning away from its tip into embers, her
  hands opening once more and snapping shut before they crumble, her hair thinning away, her diadem turning slowly off whole (the
  last solid thing, a glint running round its points), and her two eyes left where her head was, blinking once, narrowing, going
  out last. Torn back through a tear: unchanged (`drawSuckedIn`, new colours).
- **Measured**: 4 witch titans (mirror ringed with heavy armour) vs equal credits of destroyers / cruisers / battleships, seeds
  1–8, 15-min limit (`node tools/horror-battle.mjs witch --measure 8 4`), live → now: enemy value kept on average **0.64 → 0.53**,
  her side won 0 → 0 of 8, claw strikes landed **825 → 1,255** (+52%). So she is stronger by about that much; told the owner (the
  lever is `WITCH.damage`). Compute unchanged (0.4–0.6 s a battle). Bench 1,000 v 1,000 identical (144:95, 208,124 block deaths,
  4.31 MB). Her skeleton stepped through four battles 0.1 tick at a time (8 witches): no joint moves more than 2.9 blocks in 0.1 tick (a
  strike, the pivot off the hull, a hand reaching forward; before the fixes hands and elbows jumped up to 12.5), 108 pieces at most (69 when tiny; the old body
  ~120). Replays from before the change still play (no page errors). Seen in headless Chrome at 3–40 px a block: crawl, turn,
  leap, burst, departure, arrival, death, torn back.
- **Tools kept in the repo** (earlier sessions lost theirs with `/tmp`): `tools/horror-battle.mjs` (a battle with the angel's,
  dragon's or witch's unit as a replay, or `--measure`), `tools/replay-shots.mjs` (screenshots and sheets of frames of a replay
  page, following a creature). Tests: `tools/test-designer.mjs` "witches (sixth round)" (every strike at a ship made holding on,
  within 8 of the hull, her place on it never slips, the ship carries her, every strike put down to her, bursts of at most five
  numbered 1, 2, 3…, a burst seen 4 ticks ahead, the smooth path within 3 blocks of the recorded one, distance only grows; her
  drawing through her whole life and death with counters for the batches: no bad number, no joint leaps, arms within reach, fewer
  pieces when tiny, nothing left at the end of her death). `npm test` passes.
- Texts: designer tooltip, `shipStats.js` WITCH warning, Purist card, tutorial governments page, patch notes Version 3.0 (the
  Purist unit line and the horrors' deaths line rewritten). Replays sent: `witch-before.html` (live code) and `witch-after.html`
  (seed 5: 2 witch titans vs equal credits; first strikes at 14 s, deaths at 53 s and 72 s).
- **Two long bony appendages to hold on with (owner, 13 Dec 2026, after the replays: "wow so much better! "Now she leaps onto the
  hull, holds on while the ship carries her" i like this but it looks like she is breaking physics, could she hold on to the ship with
  something maybe two long bony appendages")**, **live 13 Dec 2026** (owner: "absolutely perfect! make it live"). For looks only: the battle is unchanged shot for shot
  (`--measure 8 4` identical: 0.53, 1,255 strikes; bench identical 144:95, 208,124, 4.31 MB). Nothing asked. My design, told to him:
  bone-coloured (`wcBone`, `wcBone2`), two bones of 5.6 blocks each and a hook, growing from between her shoulder blades; folded back
  along her gown while she crawls (knees out to her sides, tips trailing by the train, following her turns late), raised 5.5 ticks
  before she takes hold, swung round her own side and stabbed into the hull (a spark as each bites), planted there through the burst
  while the ship carries her, splayed wide and folded away as she lets go; flung wide in her death throes, then drifting off bent,
  turning and thinning.
  - **Sim** (`battle.js` `witchGrip(i, tg, nx, ny, fresh)`, called from `witchHold` once she holds; `WITCH_GRIP` the angles tried,
    `WITCH.hook` 11.8 = how far from her middle; `this.witchGrips` Map by her uid: [ship, left block, right block, next look ×2],
    dropped in `witchLetGo` and when she dies): per side the first block of that ship a line 0.62 rad off straight ahead meets
    (`sweep`; then 0.42, 0.85, 0.25, 1.1, and at a hull corner 0.08 and angles across to her other side), never the block her other
    appendage holds or one within 2 of it; recorded as a **beam of kind 11** from her to that block (`hit` 1 = her left, 0 = right,
    `dst` = the ship, so the point rides it); a held block that is destroyed is let go and another looked for (at most every 3 ticks).
    8 battles (`tools/horror-battle.mjs witch … 1–8 2 240`): both appendages hooked in 135 of 137 bursts, about one move to a new
    block a burst, never a block out of their reach (furthest 10.2 from the root; they reach 11.0).
  - **Viewer**: `model.js` `matchStrikes` also puts kind 11 beams down to her, in their own lists `F.grS` / `F.grI` (not strikes);
    `gripsAt(f, t, side, list)` (that side's grips up to t, latest first). `renderer.js`: kind 11 skipped in the beam loop;
    `witchRig` fills `R.Ap[2]` { r root, k knee, t tip, hold, stab } (the hold a grip belongs to = its burst, `burstAt(f, tg, 8, 2)`;
    the first grip of a hold is reached by `swing` (round the root, out through her own side, never through her body), later ones
    straight from the block before; release over 3.5 ticks from the burst's end + 1; knee by the same raised-joint rule as her
    elbows); `witchLimb` draws one (two tapering bones with knobs, a knuckle and spur at the knee, a hook); drawn in `witchBody`
    under her arms (also when `lite`) and in `drawWitchDeath`. Replays without grips (before this) keep them folded.
  - Skeleton stepped through 8 witches 0.1 tick at a time: no joint or tip moves more than 3.1 blocks (the reach); 140 pieces at
    most (89 tiny), her death 162. Seen in headless Chrome (crawl, reach, hold, a moved hook, release, death, far zoom).
  - Tests (`tools/test-designer.mjs` witches, sixth round): every hook into a live block of the ship she holds, within `WITCH.hook`,
    left and right apart; a hooked block destroyed under her (twice) → another; nothing held after she lets go or dies; the viewer
    puts every grip down to her; through her bursts each tip is exactly on its block (2,368 moments), folded tips trail behind her,
    bones never stretch, no leaps. `npm test` passes. Texts: designer tooltip, WITCH warning, patch notes Purist unit line. Replay
    sent: `witch-appendages.html` (the same battle as `witch-after.html`: seed 5).

**High-level admirals' ready-made ships: made in under a second, fast enough for their fleets; giant shipyard ships checked (owner, 13 Dec
2026: "can you fix the admiral issue and i presume that issue might extend to shipyards making big ships too like if a player could ever
afford to make an aegis fortress as a ship")**, **live 13 Dec 2026** (owner: "great work!… make both live"; `v3-dev` fast-forwarded onto `main`). Nothing asked (a fix; budgets and levels are his and unchanged).
- **Found** (`makeFlagship(level)` in `src/shared/flagship.js`, called on the server's main thread by `grantAdmiral` when an admiral levels
  up): time to make the ship, level 6 / 7 / 8 / 9 / 10: 0.9 / 2.5 / 7.6 / 22 / **64 s** (×3 a level; the whole game frozen meanwhile); from
  **level 7 the ship was too slow** (map speed 15 / 10.7 / 7.5 / 5.3 at levels 7–10 instead of 21: only the back four columns took thrusters,
  and a fleet flies at its slowest ship, so a high-level admiral slowed his whole fleet); from about level 12 the first hull tried was bigger
  than the 1024 × 640 grid (minutes wasted, then a smaller one), and far enough up no hull fitted and `makeFlagship` returned nothing (a crash).
- **Fix**: thrusters are fitted step by step as the ship gets heavier (`fitThrust` / `unfit` with a step counter; before, every thruster was
  taken off and refitted for every gun and every plate: O(blocks × thruster slots)); more thruster columns in from the back (to 30% of the
  length, never a gun's place; they go straight to mega thrusters and always have thrusters behind them in their row, so they count as outside)
  used only once the back four are all mega thrusters; a part that would leave the ship too slow is refused; the hull stops growing at
  `HULL_MAX` (999 × 433, ~376,000 blocks: from level 12 the ship stays that size, ~5.17M cr, the budget still doubles for a redesign).
  **Levels 1–6 are the same ships block for block** (checked by hash). Now: level 7 368,193 cr (was 343,936) speed 21.0; level 8 678,216 /
  20.8; 9 1,291,320 / 20.7; 10 2,474,880 / 20.6; 11 4,799,268 / 20.5 (960 × 417); made in 0.1–0.7 s each. `upgradeWorld`: an admiral of
  level 7+ still on a ready-made ship gets today's one when the game loads. Still true (not changed): from level 4 the ready-made ship
  spends well under its budget (about half from level 7: the edge runs out of gun slots).
- **Giant ships from shipyards, measured, nothing needed fixing** (`/tmp`-style `giant.mjs`, `gv.mjs`: an Aegis fortress with mega thrusters
  along its back, 153,197 blocks, ~1.0–1.4M cr): designer check (`analyzeDesign`) 134 ms; buying 2 shipyards 113–180 ms; loading a save with
  them 69 ms; 20 game hours of world rules with both players building them: builds 5 ms at most, planning a battle 28 ms. Real battles: 10
  Aegis ships a side (3M blocks) on Front line, 400 s: 210 s compute on one of this machine's 2 CPUs with another battle running beside it,
  13–80 ms a tick, worst tick 249 ms, 265 MB; 6 Aegis II ships a side on Charge: 208 s, 305 MB. No freeze anywhere: battles run in workers,
  and defences this size were already in play in version 2.
- **Battle keys** (`battleKey` in `server/game.mjs`, used to match battles fought ahead and to check orders during a battle): designs' blocks
  are hashed as bytes instead of as JSON text: a battle with two level-11 flagships 91 ms → 1 ms a key (8.6 MB of text before).
- Tests: `tools/test-world.mjs` (levels 7, 9, 11, 14, 30: valid, within budget, map speed ≥ 19, all five in a few seconds; an older save's
  level-8 admiral gets today's ship on load). No battle rules changed (bench and replays not needed). Patch notes Version 3.0: Admirals
  levels line adds "The ready-made ship of a very high level admiral (level 7 and up) now keeps up with his fleet, and getting it no longer
  makes the game pause."

**Replay storage follows the disk's size (owner, 13 Dec 2026, on Railway Pro, with a screenshot of `/admin` Storage "Disk 4.69 GB… Replays 0 MB of
2.00 GB": "admin still shows around 5 gig of storage and limited replay storage i assume we can increase both of those dramatically? once thats
done make both live")**, **live 13 Dec 2026** with the admirals' ships above. Changes his 23 Nov 2026 "only keep 2 gig" at his own request. The
disk's size is Railway's (the volume: he grows it in the dashboard; steps given); the limit was a fixed `REPLAY_CAP` 2 GB. Now
(`server/game.mjs`) `replayCapFor(total)` = max(2 GB, `REPLAY_SHARE` 0.6 × the disk − `REPLAY_SPARE` 1 GB): 2 GB on today's 4.69 GB, 5 GB on
10, 29 GB on 50, 59 GB on 100, 299 GB on 500; read from the disk at every prune (`Game.replayCap` getter; a set value or `LSB_REPLAY_CAP`
overrides), so growing the volume raises it with no deploy. The nearly-full rule (300 MB free) stays as the backstop. `/admin` Storage text
says the limit follows the disk and how to grow the volume. Test in `tools/test-storage.mjs`. My default, told to him: 60% (the rest is
room for the save, balance data, portraits and a giant replay being written).

**The war council: admirals of every player arrange even battles; shipyards protected; orders that think (owner, 13 Dec 2026: "I
want admirals to work just as well as a person commanding them I want them to work together and fight smartly. My players will want
them to protect their valuable shipyard planets and get good trades with enemy players and take planets. players want to win and
that's important but more than that secretly they want to have close battles and good wars because that's what makes the game fun. So
(secretly to the players) I want all players admirals to work together to get the most even battles and best wars. Even when one or
both players command their admirals to do things. Change admiral commands to whatever you want for this to fit well, giving players
control but at the same time I want a player that only logs in once a day to build shipyards to have a good chance of winning wars.
Players would not want to see their admirals doing nothing and would not want to lose ships or shipyard planets… don't worry about
[defences or pirates built in response]… defenders should always have the advantage because if a defender wins both sides can keep
playing… it still must be possible to take planets and make progress after all the game has to end at some point. We have already
tried to do this but you are the smartest model yet to give it a go")**, **live 13 Dec 2026** (owner, after his answers below and the per-design strength rebuild: "Yes thankyou, make it live";
`v3-dev` fast-forwarded onto `main`; applies to the running game at once, ratings start at par and are learned from the next battles). **Replaces the planner's scoring of 8 Dec and the 10 Dec rounds** (the 24-hour threat
window, "stay and guard", the 12-hour slack); their entries below are history. Everything stays **secret** (8 Dec): players only see
what a commander trying to win would say.
- **Measured first, with a new tool kept in the repo: `tools/sim-war.mjs`** (the earlier `/tmp` harnesses were lost with their
  sessions; use and extend this one). Whole galaxies played the way the owner's friends play: log in once a day (`--login`), spend
  everything on shipyards at 1–3 shipyard worlds (`--yards`; so 1–3 admirals each, not one per world like bots), never buy defences
  in answer to an attack; stand-in battles where each player has a hidden design quality (`--spread` 0.25: credits alone don't decide
  real battles) and luck (`--noise`); `--micro a` an always-online player 0 who orders raids on enemy shipyard worlds; `--orders
  defend|attack|mixed` everyone gives standing orders; `--real 1` every battle fought in the real engine (`--replays dir` keeps the
  typical one); `--opt leash=0,power=0…` switches parts of the council off (`PLAN_OPTIONS` in `world.js`). `planEvent(world, ev,
  { lite: true })` skips placing every ship (stand-in battles of 100,000+ ships). **Found with it, live code, 16 galaxies × 12 days, 4
  players, 2 shipyard worlds each**: fleets walked past each other (961 of 1,202 player worlds changed hands with no battle), 2.3
  player-vs-player battles a galaxy-day, 51% within 1.5 : 1 in true strength (68% by credits: "even" on paper only), **103 shipyard
  worlds lost (33 with their admiral away), 34 home worlds, 90 admiral fleets wiped out, 5 players knocked out by day 12**, admirals
  sat on guard 20% of the time (27% of fleet value).
- **The rules** (`world.js` "3.0: the war council"; one `council(world)` picture shared by every admiral deciding at that moment:
  `units` (every admiral: where he is or will be, when he's free, true strength), `stand`, `coming`, `tier`, `reach(u)` / `raid(u)`
  travel times by heap Dijkstra `laneSearch`, cached per moment; `warPlan(world, A, P, all, foe, guard)` keeps its place and shape):
  1. **True strength, per ship design** (`src/world/power.js`; rebuilt the same day from one rating a player after the owner's
     answer below: "as long as better designs can be reliably predicted as fleet mixtures and counter designs will usually be made
     as a war progresses"). `world.power = { d: { designId: [rating, seen] }, o: { playerId | 'm': [average, seen] }, x: {
     'designId|playerId': offset } }` (absent = par; ratings are logs of a strength multiplier, within ×⅓…×3). After every
     two-sided battle `notePower(world, sides)` (from `siegeEnds`, one part per player and design: value, lost, damage dealt, the
     admiral's known bonus; admirals' own ships left out) learns three things: (1) between the sides, what each side's credits
     were worth against the other's (Lanchester: strength ratio = √(hurt₁ ÷ hurt₀), hurt = share of the square-law fleet lost),
     against what the ratings expected; the surprise (at most `POWER_STEP` 0.7 a battle; big even battles count most,
     `POWER_FULL` 30,000 cr) goes to each side's designs by their share of its value, **more to the side whose designs are less
     well known**, a design's first battle moving it `POWER_FAST` 0.8 of the way and a well-known one `POWER_SLOW` 0.25; (2)
     within a side, a design that dealt more damage for its price and lost a smaller share than its fleet-mates is rated up
     against them (`POWER_WITHIN` 0.5), so the good and the poor design of one fleet come apart; (3) `POWER_PAIR` 0.3 of the
     surprise also goes into that design **against that opposing player in particular** (`versusPower`, ±0.5: a counter-design is
     good against the fleet it was built to beat, not against everyone). A design never seen starts at half its owner's average
     (`POWER_PRIOR`). The council counts every stack and fleet as Σ ships × price × its design's rating (`rated`, `rate` in
     `world.js`; admirals' own ships at par), and an enemy's strength as seen by an admiral is also × `versus` (the average of
     that enemy's designs against his player, less his player's against that enemy, over everything each has in play:
     `council().versus`). "Even" now means even in the fighting. Better designs still pay (they need fewer ships for a fight;
     the rest take worlds) but less brutally: see the numbers.
  2. **Meet**: an attacker counts the enemy fleets that can be at a world in time for its battle (parked and free, or flying to a
     world of their side; their own lanes; before his arrival + the hold) as its defenders: `pickResponders` picks the best fit
     (nearest to attack × `PLAN_DEFEND`, not first come), unless even all of them would be thrown away (then none; shipyard worlds
     tier 1+ always). He stores who he expects (`A.meet = { at, by: [admiral ids] }`, set in `admiralRound`), and they come:
     `PLAN_NAMED` + `PLAN_MEET` put answering before anything they'd start themselves; others leave it to those named while they
     can make it. So attacking an empty world next to an enemy fleet is how two fleets meet. **Intercept** (`PLAN_ICPT` 2.7): he
     moves to a world of his side next to where a matched enemy fleet on the move is heading. **Repel** (2.6): a raid on his side's
     world that he outmatches, in time. Defending in time is exact now (`battleAt` from the siege, his arrival + hold, or the
     soonest enemy + hold).
  3. **No fleet thrown away** (changes 8 Dec "unfair attacks can happen i don't want fleets sitting still"; asked, see below): a
     target he'd be under 1 : 1.5 at, with no friends who could make it even, is dropped; with nothing else in reach he goes home
     and gathers (`muster`). **A world he couldn't keep isn't taken** (`PLAN_RETAKE_HOURS` 12: its holder's fleets back there that
     soon outmatch him): the weaker side gathers and fights instead of trading empty worlds. A friend already taking an empty world
     isn't joined (1.3).
  4. **Outer worlds first** (`PLAN_CORE` [0.1, 0.34]: `tier` 0 under 10% of its holder's shipyards by value, 1 from 10%, 2 from 34%):
     a tier 1+ world isn't attacked while he could take a lesser world of that holder that no friend is already dealing with
     (so with several admirals one takes the outer world and the next goes on: the owner's 8 Dec example still comes out c take, a
     engage, b join, b engage). Not when ordered, when the battle there is on with his side in it, or when the war is decided (he
     alone outmatches everything they have `PLAN_DECIDED` 3 times over).
  5. **Fair warning** (`fairWarning`, `PLAN_NOTICE_HOURS` 12 in `rules.js`, `A.notice = { to, at }`): an attack on a tier 1+ world
     (the council's own or ordered) sets off only once every fleet of the holder's side could be there for the battle, or 12 hours
     after it was decided; the defenders see it from the moment it's decided (`coming`, with `late` = the latest it could arrive,
     so they count themselves in time) and **defend it above everything** (`PLAN_DEFEND_YARDS` 2.45 → **4.8**, also an admiral's
     own shipyard world whatever its share; worlds with a small share keep 2.45: `PLAN_DEFEND_SOME`; asked, see below). He waits as
     `prepare`.
  6. **The leash** (replaces "Stay and guard" and `PLAN_THREAT_HOURS`; asked, see below): an admiral whose home is tier 1+ goes no
     further than he can get back from (there + its hold + back) before an enemy fleet that could beat what guards it
     (`PLAN_LEASH_SHARE` 0.5 of it) could reach it fighting its way through (`raid`: 3 h a world in the way) + the hold. Only fleets
     that may come count: the world is on their border with no lesser world of his player's there, or they've been sent (order, aim,
     notice). Nothing allowed: home (`cover`), or stay (`guard`).
  7. **Orders** (`admiralPlan`, `admiralRoute`, `attackOdds`, `attackOnHold`, `orderPlan`): **Attack** still thinks: his side's
     shipyards first if attacked and in need of him (order kept), home for waiting ships first if too weak (`PLAN_GATHER`), his own
     choice while the world is held too strongly even with friends' help (no suicide; the panel says so), fair warning for shipyard
     worlds; the defenders see an attack order the moment it's given. **Defend** is no longer "sit there": he protects the world
     (the leash to it, every enemy fleet counting), fighting and capturing within that reach; nothing allowed → he stays (`defend`).
     Fight a player and Come home unchanged.
  `why` values now: engage, join, take, support, press, defend, repel, intercept, gather, cover; `admiralWaits`: home, defend, meet,
  guard, muster, intercept, prepare, pinned, siege, nothing. New admiral fields `meet`, `notice` (optional; no `upgradeWorld`
  change), `world.power` (optional).
- **Page**: `WHY_TEXT` (intercept "to cut off the enemy fleet near it", repel, cover), `admiralWhere` reasons (meet, guard, muster,
  intercept, prepare), Orders row (Attack "… held too strongly for his fleet for now: he fights elsewhere until he has the strength",
  Defend "he stays close enough to get back…"), Attack… / Defend… tooltips, admiral hint; tutorial admiral and orders pages; patch
  notes Version 3.0: the Admirals "choose where to go" line rewritten as three (choosing, shipyards first, orders). Nothing says
  admirals look for even fights.
- **Measured, live → now** (same 16 galaxies × 12 days; `node tools/sim-war.mjs --seeds 1-16 --days 12`): player-vs-player battles
  437 → **638** (2.3 → 3.3 a galaxy-day); within 1.5 : 1 in true strength 51% → **74%**, within 1.25 : 1 30% → 46%, over 3 : 1 14% →
  7%, median 1.48 → 1.27; **shipyard worlds lost 103 → 13** (attacked 183 → 52), home worlds 34 → 5, admiral fleets wiped out 90 →
  10, knocked out by day 12 5 → 0; admirals busy (flying, at a battle, falling back) 76% → 90% of the time, on guard 20% → 0%,
  waiting to meet an enemy coming at them 6%; worlds taken with no battle 961 → 789, taken back within a day 278 → 254; kill-to-loss
  of the best / worst designer in each galaxy 2.12 / 0.25 → 1.27 / 0.54, worlds they end with 22.6 / 6.0 → 17.6 / 11.9. One shipyard
  world each: battles 170 → 256, within 1.5 55% → 79%, shipyard worlds lost 36 → 5; three: 639 → 951, 49% → 72%, 148 → 7. **An
  always-online player ordering raids** (`--micro a`): live he ends with 17.3 worlds against the others' 13.3 and 105 shipyard
  worlds are lost; now 12.1 against 15.1 and 28. **Everyone ordering**: Defend home: live 96% of admirals sit and nothing happens;
  now 78% of battles within 1.5, 6% of time defending in place. Attack a random enemy shipyard world: within 1.5 17% → 42%, over 3 : 1
  58% → 24%, shipyard worlds lost 268 → 123, knocked out 11 → 1. Mixed: 36% → 68%, 87 → 22. **25 days** (8 galaxies): live 8 knocked
  out (the first on day 6) and 1 game won; now 4 knocked out (days 13, 15, 16, 21), nobody has won yet, the leader holds 29–50 of 61
  worlds: **wars last longer and the first players go out later** (told the owner). **Real battles** (`--real 1 --login 9999 --days
  7`, 5 galaxies, the real engine; measured before the last small changes): share of its value the winner kept, median 89% → 74%;
  walkovers (winner kept over 80%) 65% → **27%** (41% with ratings off: learned strength is worth a third of the walkovers); hard
  fought (kept under half) 15% → 30%. **All-bot galaxies** (a shipyard and an admiral on every world: no world has 10% of the
  shipyards, so none of the shipyard rules apply): about the same as live (within 1.5 47–51% vs 54%, more battles 388 vs 284 in 4 × 5
  days); 14 × 15 bots, 4 days of world rules 60 → 53 s.
- **Asked** (AskUserQuestion, after building, nothing live), **his answers (13 Dec 2026)**: wars lasting longer (outer worlds
  first, 12 hours' fair warning) = **"As long as the admirals are still moving attacking/defending and doing things shipyard
  worlds not falling and players staying in for longer is great!"**; even by real strength or by credits = **"Better designs
  should still win wars as that rewards players. But I think that's fine to judge by real strength as that just gives the player
  with better designs more left over fleets to fight with so the better designs still wins wars and there is even fights, as
  long as better designs can be reliably predicted as fleet mixtures and counter designs will usually be made as a war
  progresses"**; a fleet too weak for anything in reach = **"Build up at home"** (offered: press the attack anyway); guarding =
  **"Leave if back in time"** (the leash; offered: stay and guard). All four are what was built, except that strength was one
  rating a player: rebuilt per design (rule 1) to meet his condition, and measured:
- **Does it predict mixed fleets and counter-designs?** (`tools/sim-war.mjs` grew `--designs N` (N designs a player, each with
  its own hidden quality and a type), `--rps m` (a type beats the next: a design is worth e^m of its credits against the type it
  beats), `--counter d` (from day d each player brings in a new design against whoever hurt them most and changes every shipyard
  to it with Edit); it reports how far each battle's predicted strength ratio was from the true one (mean |log|) and how often
  the side rated stronger really was, for credits alone, one rating a player (the first version, kept in the tool to compare) and
  the council's ratings.) **Stand-in battles**, 16 galaxies × 12 days: one design each: credits 0.24 / 81% right, a player 0.093
  / 96%, council 0.097 / 97%; three designs each: 0.276 / 78%, 0.128 / 94%, **0.104 / 96%**; three designs with match-ups
  (`--rps 0.3`): 0.317 / 76%, 0.227 / 87%, **0.169 / 92%**; with counter-designs from day 4 as well: 0.42 / 64%, 0.24 / 82%,
  **0.214 / 86%** (battles there within 1.5 : 1 in true strength: 41% with ratings off → 67%). The battles' own luck (`--noise`
  0.12 a side) is about 0.17, and a design meets each opponent only a handful of times in 12 days, so the match-up part is
  limited by how many battles there are to learn from; learning rates were swept (slow 0.1–0.35, pair 0.3–0.6): flat. **Real
  battles** (`--real 1 --designs 3 --login 9999 --counter 3`; with `--real` each design's hidden quality is now real too: its
  ships get that damage and health multiplier in the engine): generated designs as they are (run before the hidden quality was made real; 16 galaxies × 14 days, 212 player battles): error
  against what each battle showed (the strength ratio its losses point to), credits 0.170 → a player 0.136 → council 0.128; of
  the 96 battles the council rated within 1.25 : 1 the winner kept 54% of its value (median) and **1 was a walkover** (winner
  kept over 80%); all battles: median 63%, walkovers 20%, hard fought 29%. **Designs that really differ** (hidden quality
  ×0.65…×1.5 in damage and health, 16 galaxies × 10 days, ~150 player battles; council planning by credits (`--opt power=0`) →
  by its ratings): walkovers **48% → 32%**, winner kept (median) 79% → 66%; of the battles planned as within 1.25 : 1, walkovers
  39% (27 of 70) → **16% (11 of 69)**, winner kept 73% → 57%; the side rated stronger won 90% of the time (credits alone would
  have called 77%, one rating a player 85%); error against the outcome credits 0.31, a player 0.21, council 0.19. So: reliably
  better than credits in every case measured, a clear step over one rating a player for mixed fleets and match-ups, a small
  one elsewhere; about one "even" battle in six is still one-sided (told the owner). The same 16 galaxies × 12 days as below
  with the final code: 643 player battles, within 1.5 : 1 79%, within 1.25 49%, over 3 : 1 5%, median 1.26, shipyard worlds
  attacked 32 / lost 7, home worlds 2, nobody out, busy 90%, best / worst designer end with 20.6 / 9.7 worlds, K/D 1.22 / 0.58.
- Tests: `tools/test-world.mjs` "3.0: the war council" (what a battle teaches: a design rated up/down, a first big battle teaches
  most, settles at 1.25, the owner's average follows, an unseen design starts part-way to it, bonus taken out, skirmish counts
  little, one battle's cap, nothing lost = nothing learned, two designs always side by side told apart by damage dealt and
  losses and a fleet mostly of the good one counts for more, a new counter-design known after two battles while the proven
  design it beat barely moves, three designs that beat each other in a circle each known against the others; meet: attacks expecting the fleet, it comes, a fifth
  his size stays out, five times his size he leaves the world, half the credits rated ×2 is an even fight; outer world before the
  shipyard world; fair warning: waits, defenders head home, sets off after 12 h; leash: stays with a threat next door, goes without;
  Defend order captures within reach, stays with an enemy next door; no attack at 5 : 1; a world he couldn't keep; attack order on
  hold at 5 : 1, goes at 1 : 1, defends her shipyards first), the 8 Dec example (now c take, a engage, b join, b engage; the map
  arrow test takes an outer world first), the 10 Dec "threat" test rewritten for fair warning. `npm test` passes (716,072 world
  checks). No battle code changed (bench not needed). The page was built and loads in jsdom with a mid-war save with no errors; the
  admiral panel texts were **not** clicked through in a browser (no map in jsdom). Replays sent (real battles from the war games):
  `admirals-before.html` (live code's typical battle between players: 1.48M cr attack 0.50M), `admirals-after.html` (the council's
  typical one: 164k attack 219k), `admirals-after-close.html` (one of its close quarter: 886k attack 921k, winner kept 46%).
- **Found on the way, not fixed**: ready-made flagships of very high levels take minutes to generate (`makeFlagship` → `fitThrust`;
  budgets double each level, so a level 12+ ship is tens of millions of credits of blocks): in a long game with huge battles an
  admiral levelling up could freeze the server. Told the owner; `tools/sim-war.mjs` keeps admirals' ships at level 1 for that reason.

**World panel in coloured sections; the Doomsday rift hurts its own side; species traits at the start (owner, 12 Dec 2026:
"there is a lot of information on planets now, can each part be better separated so i can tell shipyards from defences and from
citizens and trade etc the doomsday engine should damage the players own ships like the doomsday horrors do. when the game starts
after choosing their name and planet a player should choose their species name and bonus, so far i think the choices warlords(+10%
bounty income, so they make 100,000 from bounty they get 10,000 extra) or peaceful 10% tax and royalty income(if a player makes
1000cr/h with +100% royalties from the purist government included they now make 1100)")**, **live 12 Dec 2026** (owner:
"beautiful work, make it live"; `main` and `v3-dev` fast-forwarded). Nothing asked; my defaults, told to him below.
- **World panel** (`planetPanel` in `galaxy/app.js`, helper `psec(kind, html)`; CSS `.psec`/`.ps-*` in `index.html`, for computers
  and phones alike): each part is its own box with a coloured left edge, tint and heading: shipyards gold (still first), battle here
  red (the siege block got a "Battle here" heading), ships here azure, admirals violet, defences steel blue, citizens green, trade
  orange, destinations / rally grey. Facts stay plain under the name.
- **Rift** (`battle.js`): swirling (`stepRifts`) and released (`K_RIFT`) projectiles' blasts now `blast(..., team, true, false,
  team)`: they hurt every side like a horror pod's burst, horrors still immune (`voidDmg`). New `blast` args `cook` (plasma
  cook-off scale, default `anyone`; off for rifts so they don't do 6.25× to enemy plasma) and `by` (whose damage it counts as:
  the rift's side, so its kills and bounty still count; damage to its own side isn't tallied, as before). Projectiles still stop
  on friendly hulls. Measured (`/tmp`-style `rm/run.mjs`: 2 of the test's 132×124 rift ships on Artillery/Back + 84 generated
  escorts vs equal value of generated frigates/destroyers/cruisers/battleships, seeds 1–3): rift damage to the enemy 7.7–9.5M →
  8.1–9.8M, to its own side 0 → 0.05–1.3M (1–14%). Bench 1,000 v 1,000 identical (144:95, 208,124, 4.31 MB). Replays sent:
  `rift-before.html` / `rift-after.html` (seed 3).
- **Species traits** (`src/world/traits.js`, re-exported from `world.js`): `TRAITS` { warlords: bounty 0.1, peaceful: income 0.1 }
  (add more there), stored on the species `world.species['p<id>'].trait`, chosen once (`chooseTrait`, server action `trait {
  trait }`), `mayChooseTrait` (citizen galaxies, people still in, not bots, none chosen). Warlords: `payKillBounties` and
  `payBounties` × `traitBountyMult`. Peaceful: `citizenRateParts` × `traitIncomeMult` after every other multiplier (Purist,
  admirals, bots), so tax, royalties, `incomeOf`, the Economy screen and standings all include it. Page: `#traitpick` dialog
  (species name box + one card per trait, can't be dismissed) after the name/colour and home-world dialogs (`maybeOfferStart`,
  `maybeOfferTrait`; the Basic tutorial waits for it); Species window shows each player's trait and a "Choose your species'
  trait…" button. **My defaults: players already in a running game get the dialog the next time they open the page; no trait
  = no bonus until then; bots get none; the trait is for good, like governments.** Patch notes Version 3.0: Species, Worlds
  and Weapons lines; tutorial Citizens and species page.
- Tests: `tools/test-world.mjs` "species traits" (the owner's two examples exactly: 100,000 → 110,000 bounty, 1,000 cr/h with
  Purist royalties → 1,100; once only; older saves and bots; no species), `tools/test-server.mjs` (refusals, once, everyone sees
  them), `tools/test-designer.mjs` rift test now expects friendly damage. `npm test` passes. Checked in jsdom on
  `dist/galaxy.html` (new game → home world → trait dialog → Peaceful and a new name → panel sections → Species window; no
  page errors).

**Support units: the dragon's fury and the witch's curse; one creature's gift a ship (owner, 12 Dec 2026: "I just introduced 3 new
creatures to the game inspired by angel,dragon and witch, but they don't fit a role I was thinking the angel is perfect and a support
unit which the game doesn't have yet so let's make the other 2 support units aswell, make the dragon one give an effect to a allied ship
increasing its damage by 30% for the rest of the battle with the same cooldown as the angel ability and the witch ability would be to
decrease the damage of an enemy ship by 30% same cooldown no ship can have more than one creature buff it's just not targeted if it
already has one")**, **live 12 Dec 2026** with the second round below (owner: "Make it live"). Asked (AskUserQuestion): attacks = **"Keep attacks"** (offered: ability only); target =
**"Hardest hitters"** (offered: most valuable / nearest); one-gift rule = **his own words: "All three count but the angel doesn't top up a
ship it will pick a new one"** (offered: all three count with top-ups / dragon and witch only). Changes the 11 Dec angel rule "a new one
tops it up to full… never one still holding half a white shield or more" (his own new words). My defaults, told to him: "hardest hitter"
= damage dealt to enemy ships over about the last 10 s (`SUPPORT.dealWin`, fading like the angel's 5 s hurt), only ships with guns, not
on a routed side, within 400 of the creature (the angel's aura); a creature's own blows count for nobody (else the dragon always picked
its own summoner); fury/curse multiply the ship's own damage (guns, missiles, its fighters), not the creature its unit brings (`kSummon`);
they stack with admiral bonuses (multiply `dmgK`); a used-up white shield frees the ship for another gift; nobody fits → it tries again
a second later (like the angel). First gift 5 s in, then every 60 s (`ANGEL.grace` / `graceFirst`).
- **Numbers** (`blocks.js` **`SUPPORT`** { dragon { mult 1.3, grace 60, graceFirst 5, aura 400 }, witch { mult 0.7, … }, dealWin 10 }).
- **Sim** (`battle.js`): `hasAngel` → **`hasSummon`** (a circle, gate or mirror in any design); ships' `ang` grew 6 → **9 slots** (`ANG_N`):
  `ANG_FK` (slot 1, was unused: the factor applied), `ANG_D`/`ANG_DT` (damage dealt lately, `dealtOf`), `ANG_FX` (1 fury, 2 curse);
  still one entity field (the literal stays at 127). `tally` also credits the dealer (`dmgSrc`) unless the blow is a creature's.
  New fighter array **`Fi.ab`** (time to the next gift; witches use `gc`/`sv` for their bursts). **`creatureBoon(i)`**: dragon →
  friendly ships, witch → enemy ships; skips any ship with a white shield left or a gift; best `dealtOf` > 1; `dmgK *= mult`; records
  **`fxT / fxEnt / fxK`** and beam kind **9** (fury) / **10** (curse). `angelGrace` now skips ships with a white shield left or a gift
  (no top-ups). `kSummon(id)` = `dmgK / ANG_FK` for the angel's sword, the dragon's fireballs and the witch's claws.
- **Viewer**: `model.js` `decodeFx` → `e.fxT`, `e.fxK`. `renderer.js` `drawBoon` (a glow hugging the hull through the shield pass,
  colour 2 = `fxFury` red-orange / 3 = `fxCurse` violet, breathing, flaring as it's given; from close up embers rising off its blocks /
  violet wisps), `drawBoonBeam` (9: a stream of fire with tumbling embers and a burst on the ship; 10: a writhing violet thread and a
  hex ring closing on it). Old replays unchanged (no records).
- **Texts**: designer tooltips (`BLOCK_HINT`), `shipStats.js` ANGEL/DRAGON/WITCH warnings, government cards, tutorial governments page
  (+ a "support units" line), patch notes Version 3.0 (dragon and witch lines, the angel line's "it never refills", new "Support units" line).
- **Measured** (`/tmp`-style `sup/run.mjs`: 4 generated titans with the unit in their armour (Front line) vs equal credits of destroyers /
  cruisers / battleships, `makeVersusScenario`, seeds 1–4, 15-min limit; armed value kept own / enemy, live → now): dragon .00/.83,
  .25/.11, .00/.34, .00/.72 (win 1) → .50/.19, .00/.68, .75/.19, .00/.65 (win 2); witch .00/.78, .00/.78, .00/.73, .00/.36 (win 0) →
  .00/.78, .00/.23, 1.00/.09, .00/.78 (win 1); angel 1.00/.14, .75/.09, .75/.18, .25/.09 (win 4) → 1.00/.18, .75/.09, .50/.18, .00/.54
  (win 3; 5–8 white shields a battle either way). 4 furies / 3–4 curses a battle: with only 4 titans every one has a gift after the first
  round. Compute 0.6–1.5 s, unchanged. Bench 1,000 vs 1,000 identical shot for shot (144:95, 208,124 block deaths, 4.31 MB; 15.0 vs 14.7
  s compute). Checked in headless Chrome (the replay pages: the fire stream and red glow, the violet thread and glow; no page errors).
  Replays sent: `dragon-before.html` / `dragon-after.html`, `witch-before.html` / `witch-after.html` (seed 3: the same battle).
- Tests: `tools/test-designer.mjs` "support units" (the witch curses the enemy that hits hardest, ×0.7, then waits 60 s; the dragon's fury
  ×1.3 goes to the next friend with no gift; never a second gift; nobody left → a second later; a creature's blows count for nobody; the
  angel shields only a hurt friend with no gift, never tops up, a used-up shield frees the ship; the dragon's ship given fury keeps its
  dragon at ×1; recorded fx and beams 9/10; the viewer reads them; real 90 s battles give furies / curses). `npm test` passes (the
  server's "its replay is listed" failed once, passed twice on rerun: known timing).

**Support units, second round: abilities every 30 s with twice the reach, creatures hit half as hard (owner, 12 Dec 2026: "I want
their abilties to be more important make each ability a 30 second cooldown and with greater range. Also make the angel ability a 30
second cooldown. Reduce the damage of all 3 creatures but keep the health thats important for them to live so they can cast their
ability")**, **live 12 Dec 2026** (owner: "Make it live"; `v3-dev` fast-forwarded onto `main`). My defaults, told to him: range and damage. `blocks.js`: `ANGEL.grace` and `SUPPORT.dragon/witch.grace`
60 → **30**, their `aura` 400 → **800**; damage halved, health kept: `ANGEL.damage` 3,600 → **1,800**, `DRAGON.damage` 1,350 → **675** a
fireball, `WITCH.damage` 1,800 → **900** a strike. Patch notes angel/dragon/witch lines say 30 seconds, 800 blocks and the new strike damage.
Owner asked to keep testing light (tokens): `npm test` only, no measuring battles, benchmark or screenshots.

**Economy screen: money in and out by kind (owner, 12 Dec 2026: "can you add an economy button this should have how much a
player has made from every form on income and how much they have spent of different types of things")**, **live 12 Dec
2026** (owner: "make both live", with the trade screen fixes; put on top of them on `main` and `v3-dev`). Nothing asked (his words were exact). My defaults, told to him: only your own
money (the Leaderboards already compare players); trade counts what came home after tolls (tolls are the other worlds'
holders' income, not your spending); the free dome every 6 hours isn't spending; games started before this count from the
deploy (the screen says so). Another thread was changing the Trade button and trade screens at the same time: this touches
only the top bar's end (after Leaderboards), not the trade code paths beyond one line each.
- **Data** (`stats.js` "money in and out"): `world.money = { since, p: { [pid]: { start, in: { kind: cr }, out: { kind: cr } } } }`
  (top level), `MONEY_IN` tax, royalty, trade, tolls, bounty, loot, giftsIn, sales (2.0 refunds); `MONEY_OUT` yards, yardEdits,
  merchant (build + edit), defences, domes, vats, pirates, giftsOut. `setupMoney` (createWorld; `upgradeWorld` for older saves:
  since = clock, start = credits then), `moneyOf` (late players: `addLatePlayer`), `noteEarn` / `noteSpend` next to every
  `credits +=` / `-=` in world.js, trade.js, pirates.js; `moneyReport`. `citizenRateParts` (citizens.js) splits `citizenRates`
  into tax and royalties; `accrueCitizens` uses it. start + Σ in − Σ out = credits now (test).
- **Page**: **Economy** button after Leaderboards, `<dialog id="econ">`, `src/galaxy/economy.js` `economyHTML` (tiles: credits
  now, income now an hour (tax · royalties), earned, spent; two columns Money in / Money out, each kind with a bar and its share,
  biggest first, kinds with nothing listed as "Nothing yet from …"; a line "You started with X. X + earned − spent = now").
  Refreshed every second while open and after events. Phones: one column. Tutorial watching-battles page line, patch notes line.
- Tests: `tools/test-world.mjs` "the Economy screen" (every spending kind at its real price, a gift counted both ways, 48 h with a
  bot and stand-in battles: tax, royalties, trade, bounty; start + in − out = credits for everyone; tax + royalty + trade + tolls =
  stats `earned`; an older save counts from its load; the screen renders). No battle code changed (bench and replays not needed).

**The guided Basic tutorial; the Tutorial button offers Basic or Advanced; a buildable starter ship (owner, 11 Dec 2026: "i
need a proper tutorial one that guides the player through each click like glows yellows on what they need to press. The game
is very simple to start with build shipyard,design a ship(it should explain weapon and thruster positioning) and build it. That
should be the basic tutorial and that should tell players this is all you need to play the game log in once every now and then to
build more shipyards and thats all you need to do try the advanced tutorial for extra things you can do. But for now we will only
build the basic tutorial then I'll build the advanced tutorial. Currently I think we need to work on the UI so if you think we need
to do that before the tutorial say so")**, **live 11 Dec 2026** (owner: "great work make it live!"). Asked (AskUserQuestion): start = **"Start on first login"**
(replaces his 23 Nov 2026 rule "opens only from its button"; offered: only from the button); Tutorial button = **"Choice of Basic /
Advanced"** (Advanced = today's guide pages until he builds the real one; offered: Basic only); design step = **"Player places
blocks"** (offered: a ready-made ship explained). UI first? Looked at a new player's screens (1300×850 and 412×915) first: no
redesign needed before the tutorial (shipyards already lead the world panel; world → Build → Design a new ship → Build shipyard is
4 clicks), but found a real blocker: **a new player's designer opened on the sample destroyer with cannons and point defence,
which nobody has researched at the start, so Build shipyard was greyed out** (fixed below). Told him the top bar (13 buttons) is
the next UI tidy-up worth doing; not done.
- **Spotlight** (`src/galaxy/guide.js`, DOM only, used by the galaxy page and the designer frame): `makeGuide()` → `set(step)`,
  `tick()` every frame, `hide()`; a step = { key, rect(), el(), round, light, avoid(), pad, count, title, html, buttons, skip }.
  Everything dimmed but a yellow (#ffd23f) glowing, pulsing ring round the target (box-shadow cut-out, `::after` pulse, off under
  `prefers-reduced-motion`), a yellow-edged bubble placed below / above / right / left of it (or of `avoid`, the whole ship while
  placing blocks), else docked at the far edge. Clicks go through to the page (pointer-events none except the bubble). While a
  modal `<dialog>` is open the guide moves inside it (`dialog:modal`), since the top layer makes the rest inert. Scrolls its
  target into view once per step (phones: swipe rows, the panel under the map).
- **Galaxy** (`app.js`, "the guided Basic tutorial"): the step is worked out every frame from the screen (`guideTick`), so a
  cancelled dialog, Back to galaxy or a step done another way just moves it: welcome (Start / Skip) → (if your world isn't open)
  your home world, ringed in Your worlds or on the map (`planetRect`) → step 1 Build by Shipyards → step 2 Design a new ship… in
  the yard dialog → step 3–4 in the designer → finale once you have more shipyards than when it started (any way: the list
  too): "That's all you need to play!… Log in every now and then and build more shipyards… Try the Advanced tutorial from this
  Tutorial button" (ring on `#tut-btn`), Finish. Hidden while any other window, a replay, the end card or the designer for
  something else is open. **Auto-start** (`maybeAutoGuide`, from the 250 ms loop): once per page visit, after the name/colour and
  home-world dialogs, for a player not out, not a bot, with no shipyards anywhere and nothing stored under
  `lsb.guide.basic.v1.<online|local>.<seed>.<player>` ('done' / 'skipped'; Skip toasts how to restart). So nobody in a running
  game with shipyards sees it. **Tutorial button** → `#tut-choose` (Basic tutorial / Advanced tutorial); the old pages' dialog is
  titled "Advanced tutorial", unchanged otherwise.
- **Designer** (`designer/app.js`, "the guided Basic tutorial: designing the first ship"; ship in `src/designer/tutorialShip.js`):
  the galaxy adds `guide: 'basic'` to the embed message (yard mode, tour on); the first such message loads **`tutorialHull()`**
  (13×9: 11×5 armour, 3-block nose, hub in the middle; 211 cr), pencil tool, no block selected. Steps (from the grid every frame):
  intro (nose points right at the enemy, the hub) → pick Laser → put lasers on the **2 glowing squares** on the top and bottom
  edges (`TUT_LASERS`; why: a gun fires wherever its shot doesn't pass through its own ship, buried = red X; arcs shown, Q state
  put back after) → pick Thruster → **5 glowing squares** along the back (`TUT_THRUSTERS`; why: outside only, back pushes forward,
  nose backs off, top/bottom sideways, spread out turns, more thrust = faster in battle and on the map) → Build shipyard (price,
  10×, 5 every 90 min free; if invalid: fix the red issues). Squares pulse yellow on the canvas (`drawGuideCells`). Skip there
  posts `lsb-guide-skip`. Finished ship: 551 cr, shipyard 5,510, top speed 17.4, 2 lasers. Debug hook
  `shipDesigner.guideCells()` (screen points of the squares left).
- **Starter ship** (`applyResearch`): while the sample destroyer a new browser opens on is untouched (`defaultVer`), its
  unresearched single-block guns become lasers and other unresearched blocks armour, so it can be built (checked: Build enabled,
  "My destroyer").
- Patch notes Version 3.0: two Starting out lines (the tutorial; the buildable sample ship).
- **Checked** in headless Chrome on the real server (`/tmp`-style `tour.mjs`, fresh galaxy): the whole tour at 1300×850 and on a
  412×915 touch phone (welcome → home world → Build → Design → designer intro → Laser → 2 squares → Thruster → 5 squares → Build
  shipyard → finale → gone), no page errors; Tutorial chooser, Advanced opens the pages, Basic restarts it, Skip ends it; a player
  with a shipyard gets no auto-start. Test in `tools/test-designer.mjs` (the hull valid; finished: no issues, lasers not buried,
  thrusters outside, > 15 speed, no researched blocks). `npm test` passes. No battle code changed (bench and replays not needed).
- **Two more lines (owner, same evening: "you should add a bit that says thrusters make ships faster on the galaxy map too, and
  that your admirals will automatically fight for you so you don't have to do anything")**, live 11 Dec 2026 with it: thruster step adds "More
  thrusters also make your ships faster on the galaxy map, so its fleets reach the fighting (and get home to defend) sooner";
  finale adds "Your admirals fight for you automatically. They lead your ships into battle, capture worlds and defend your
  shipyards by themselves, so you don't have to do anything" (admiral galaxies only).

**Horrors, second round: angel, dragon and witch are horrors; their units are fragile and take the creature with them; strikes
never reach past an intact block; the witch's rapid claws; new angel and witch looks (owner, 11 Dec 2026: "i made some
interdimensional creatures angel, dragon and witch. they should all be called horrors and they are creatures from another
dimension.to inspire good ship design killing the weapon blocks should also kill the creature make their weapon blocks weak to
inspire putting them in a strong ship, they are only inspired by the angel,dragon,witch so no witch hat for the witch, for the angel i
want its animations improved. its attack projectile animation is good but can it be a straight attack like a laser not curved also it
looked like it penetrated behind blocks sometimes(no weapon in the game should do that as it could kill valuable blocks behind armour,
the witch looks creepy which is really cool i feel she should attack with her claws rapidly in melee range doing high damage to a single
block with each strike, can her animations and look also be improved")**, **live 11 Dec 2026** with the witch's third to fifth rounds (owner: "ok nearly there just remove the back legs and make it live"). Replaces the 11 Dec rule "a circle
shot away later changes nothing" (his own new words). Nothing asked; my defaults, told to him: when the creature dies (`SUMMON_BREAK`),
the units' hit points (frame's), the witch's numbers.
- **Names** (player text only; code names unchanged): blocks "Angel / Dragon / Witch horror's summoning circle / gate / mirror"
  (`blocks.js`), creatures "angel / dragon / witch horror from another dimension" in the designer tooltips and checks (`shipStats.js`
  errors and warnings, `designer/app.js` `BLOCK_HINT`, stamp toast), government cards (`government.js` `GOVS[].unit`), tutorial
  governments page (+ a line on fragility) and the patch notes (one Horrors line, the three unit lines rewritten).
- **Fragile units, creature torn back**: BT.ANGEL / DRAGON / WITCH hp 200 → **45** (frame's; 135 in battle). `SUMMON_BREAK` **40** of the
  400 blocks destroyed or broken off, or the ship destroyed / teleported, kills the creature (`battle.js` `this.summons` { uid, e, cells,
  t, alive } filled where the constructor summons; `checkSummons()` at the top of `updateFighters`, counting only when `e.alive` changed;
  hp → 0 and explosion **25**, drawn by `drawTornBack`: a white-violet tear snapping shut with light drawn into it). Designer tooltips and
  warnings start "VERY FRAGILE… protect it deep inside the ship".
- **No hit past an intact block**: angel and witch strikes used `aimInRange` (a random live block of the target within reach, often deep
  inside) and spent their damage there. New `strikeLine(i, r)`: toward the nearest stretch of the hull (`hullGap` normal ±0.45 rad, else a
  block in reach), `sweep` from the creature, stops on the first live block of anything (friend, wreck, enemy); damage only if an enemy.
  **`budgetBlast`** (cannon shells, angel, fireballs, hex missiles, horror bolts) now skips a block with a live block between it and the
  impact (`flakHidden`) until that block is gone (up to 4 passes). Area blasts (missiles, rift, horror pods, cook-offs, generator / flak
  pops) still hit every block in their radius: offered to the owner, not changed. Bench 1,000 vs 1,000 identical shot for shot (144:95,
  208,124 block deaths, 4.31 MB): a surface impact already went nearest first, so no cannon shell ever reached past an intact block.
- **Witch** (`WITCH`): claws `damage` 2,500 splash 4 every 0.8 s from `range` 22 → **700 on the one block hit** (`damageCell`, no splash)
  every **0.2 s** (±15%), `range` **16** from her middle (~9 past her body; 12 missed too often: she circles ~10–12 off the hull), `orbit`
  6. Salvo of hex missiles unchanged. Angel: same damage (3,600 budget, splash 5, every 1 s, range 24), now from the first block in line.
- **Viewer**: `model.js` `matchStrikes()` (in the 'aims' step) puts each beam kind 6 / 8 down to the angel / witch at its start
  (`F.atkS` / `F.atkI`), `strikeAt(f, t, back)`. `renderer.js`: `drawAngel` (motes drifting behind, wings of 9 primaries/secondaries +
  coverts with a glowing bowed leading edge, quick downstroke / slow lift, robe in three waving folds with glowing hems, streaming hair,
  turning halo; the sword winds up `STRIKE_PRE` 3 ticks before each strike, cuts through the aim as it lands, guard again over
  `STRIKE_POST` 5), `drawAngelBeam` kind 6 (straight: a gold bolt with a white core from her blade tip to the hit in ~1 tick, a fading lance,
  a flash and four-pointed glint), `drawWitch` (no hat: gaunt figure, ragged gown of 9 torn strips with frayed ends, six writhing hair
  strands, bony shoulders, jointed arms with four hooked claws; each strike the arm on that side lashes out to the block it hits and draws
  back over ~2 ticks, with a smear of motion; twitching narrow head with burning eyes trailing light; two after-images when fast; dark
  wisps shrinking away; casting: hands blaze over two counter-turning sigil rings), `drawClaw` (4 quick slashes on the one block, sparks).
- **Measured** (`/tmp`-style `hz2/str.mjs`: 4 generated titans with the unit in a 20×20 square of their armour vs equal credits of
  destroyers / cruisers / battleships, seeds 1–4, value kept own / enemy; before → after): angel won 1 → 1, dragon 3 → 0, witch 0 → 0;
  enemy kept (mean) angel .33 → .56, dragon .24 → .55, witch .61 → .71 (plain titans .73); creatures torn back 1–2 (angel), 3–4 (dragon), 0–2
  (witch) of 4 per battle (titans are only 29 high, so a 20×20 unit is ≤ 4 blocks from the surface). With the 6 blocks round the unit made
  heavy armour: before angel/dragon/witch won 1/0/0, after 0/0/0 (titans lose either way). Told the owner the horrors are much weaker
  unless well protected, and the levers (`SUMMON_BREAK`, unit hp, witch damage). 0.4–0.8 s compute. Replays sent: "Horrors BEFORE / AFTER
  - angel", "… - witch", "Horrors AFTER - dragon" (seed 3). No browser here: drawing checked with a stub WebGL over every creature's life
  at 3 zooms (no errors, no NaN), and crude rasters of the pushed shapes.
- Tests: `tools/test-designer.mjs` "Horrors, second round" (units as weak as frame; each creature alive with 39 blocks lost, torn back at
  40 with explosion 25, gone with its ship; angel and witch against a fort with an unbreakable heavy skin never touch the frame inside,
  each witch strike one block, ≥ 100 strikes a minute; `budgetBlast` never hits a block behind an intact one); the witch test allows a
  salvo cut off by the battle's end. `npm test` passes.

**Deaths of the government horrors (owner, 12 Dec 2026: "can you make better more detailed death animations for the 3 unique
government horror units")**, **live 12 Dec 2026** (owner: "the deaths look awesome! great work make it live"). Viewer only (sim, bench and replays' data unchanged; old replays get it). Nothing
asked; my design, told to him. `src/viewer/model.js` `matchDeaths()` (in the 'aims' step) puts each death explosion (18 angel, 20 dragon,
23 witch) down to the creature whose last point is there at that tick: `E.dF` (fighter), `E.dA` (heading), `E.dVx/dVy`; `E.torn` /
`F.torn` when explosion 25 is there too (torn back by a broken unit). `renderer.js`: `DEATH_POP` 8 ticks of death throes in the body
drawings (angel: wings flung up and back, trembling, light breaking out in rays, the halo flickering; dragon: writhing, wings thrashing,
head whipping, fire through cracks in its scales, flame sputtering from its jaws; witch: convulsing, rearing, arms flailing, head snapping,
eyes flaring, violet haze), then `drawAngelDeath` (`ANGEL_DEATH` 100 ticks: flash, four-pointed glint, a pillar of light from above, two
gold rings, the halo in five spinning golden arcs, both wings sheared off and drifting apart, feathers loosening outer first, fluttering,
burning tip to root into grey ash `anAsh` with a glowing edge, the sword flung spinning and going out, the robe drifting away, 36 motes),
`drawDragonDeath` (`DRAGON_DEATH` 110: layered fireball white / gold / orange / red, shock ring, tongues of fire, 7 more blasts along
its body, wings torn off with the membrane burning from the edges (char `dgChar`) down to the finger bones, the skull tumbling ahead with
its eyes going out, tail pieces writhing, 30 red-hot scales cooling to black, 40 embers, 12 smoke plumes), `drawWitchDeath`
(`WITCH_DEATH` 100: the dark pulled in, a violet thump and cracks like broken glass, a pale ghost lifting away, spiralling violet smoke,
16 gown strips fluttering away, the clawed hands flung off with the claws curling in, hair drifting, 12 mirror shards glinting, her two
eyes left hanging, blinking once, flickering out last), `deathFrame` (remains drift on and slow, `at()` in her frame), torn back:
`drawSuckedIn` (pieces spiral into the tear) and the body shrinks as before. Explosion-loop lookback covers the new lives; old death
branches removed from `drawAngelBoom` / `drawDragonBoom` / `drawWitchBoom`; `mixCol` helper. Measured (stub WebGL, every death at 4 zooms,
120 ticks): all deaths matched (12/12 in 3 battles, torn ones told apart), no NaN, ≤ 19k quads, worst frame ~13 ms on this CPU. Test:
`tools/test-designer.mjs` horrors' second round (each death put down to her, her heading, torn back told apart). Replays sent:
`angel-death-before/after.html`, `dragon-death-before/after.html`, `witch-death-before/after.html` (str.mjs PROTECT, seeds 1 / 3 / 2).
Patch notes horrors line adds the deaths.

**The witch horror, fifth round: no back legs; all the horror rounds live (owner, 11 Dec 2026, after the fourth-round replays: "ok
nearly there just remove the back legs and make it live")**, **live 11 Dec 2026**: `drawWitch` draws no legs or feet any more (she drags
herself on her clawed arms; the gown's folds still sway with the gait via `step`); patch notes witch line says so. Viewer only (sim,
bench and replays' data unchanged; old replays get it). `v3-dev` fast-forwarded onto `main`. Replay sent: `witch-final.html` (fourth-round
battle, seed 2). `npm test` passes, bench identical (144:95, 208,124, 4.31 MB).

**The witch horror, fourth round: five strikes at five blocks, no glow, a gown; cannons checked (owner, 11 Dec 2026, after the
third-round replays: "she can attack 5 different blocks with her 5 attacks and no longer needs to glow purple when attacking still
doesn't look very womanly maybe a dress sort of like the first version i like the claws though you said cannons couldn't hit through
blocks, it never could though, it was supposed to do 500 damage to the first blocks it hits only going through if it killed a block and
no missiles and rift are fine like that")**, **live 11 Dec 2026** (with the fifth round below). Answers the open blast question: **missile, rift and horror-pod
blasts stay as they are.**
- **Five blocks** (`witchClaw` in `battle.js`, `WITCH_SPREAD` [−2.4, 2.4, −1.2, 1.2, 0]): strike n of a burst aims that many blocks to the
  side of straight at the hull (`strikeLine(i, r, off)`, new `off` = a set turn), left and right in turn; a block already struck in this
  burst that still stands is passed over (`this.witchHit`, by her uid; up to 5 more tries nearer the middle, then anywhere in reach).
  Fewer misses too: the test (one frigate, blocks ×1,000 so none dies) 11 strikes in 7 bursts → 52 in 12, never the same block twice.
- **No purple when attacking** (`drawWitch`, `drawClaw` in `renderer.js`): the sigil ring, the glow round her while still, the claw-tip
  and hand glows and the motion smear are gone; claw marks are pale scratches with orange-white sparks (palette `wcScratch`, `wcSpark`).
  Her eyes and faint aura stay.
- **A gown like the first version**: long skirt (`wcDress`, folds `wcGown2`, pale hem edge `wcHem`) flaring from a narrow sashed waist
  (`wcSash`, ends trailing) over her legs, pushed out by her knees as she crawls, hem torn into 12 dragging strips; laced bodice; bare bony
  shoulders and a few spine knobs above the neckline; sleeves to the elbow with torn cuffs; clawed feet out under the hem. Claws, crawl,
  head and hair unchanged. Kept creepy, not sexualised.
- **Cannons: nothing changed.** The "never past an intact block" pass in `budgetBlast` (second round) never touched a cannon shell:
  measured 46,260 shells in three 300 v 300 battles, 0 had a block skipped (shells land on the surface and spend nearest first, so a
  shell still does 500 to the block it hits and only reaches further once that block is gone, as the owner describes); bench identical.
  The patch notes line that said cannon shells, fireballs and horror bolts were changed was misleading and now only names the angel's
  and witch's strikes.
- **Measured** (`hz2/str.mjs` witch titans, heavy armour round the unit, vs equal credits, seeds 1–4, enemy value kept): third round
  .96 / .64 / .88 / .89 → .92 / .48 / .75 / .64 (her side still never wins). Bench 1,000 v 1,000 identical (144:95, 208,124, 4.31 MB).
  Replays sent: `witch-old.html` (third round, seed 2), `witch-new.html` (same battle). Drawing checked with a stub WebGL (158 of 158
  strikes matched, no errors, no NaN) and crude rasters. `npm test` passes; `tools/test-designer.mjs` witch test now also checks every
  strike of a burst hits a different block.

**The witch horror, third round: no ranged attack, bursts of 5 claw strikes standing still, a crawling woman-horror (owner, 11 Dec
2026, after watching the replays: "ok angel and dragon are good, witch needs more visual work, so i don't want her to a have a ranged
attack anymore just a quick 5 melee strike whilst standing still. i liked the sort of crawling animation she did have but make it even
better make her body more like a woman but still horror like")**, **live 11 Dec 2026** (with the fourth and fifth rounds). Replaces the 11 Dec "occasionally she will
stop and fire 5 quick missiles" (his own new words). My defaults, told to him: 1,800 a strike so she keeps "higher dps than the angel" on
paper (9,000 a burst, ~3,750 a second at most vs the angel's 3,600); a 0.3 s wind-up, strikes 0.2 s apart, then she crawls on for 1.2 s.
- **Sim** (`blocks.js` `WITCH` { damage 1,800, splash 0, burst 5, gap 0.2, windup 0.3, rest 1.2, still 0.05, range 16, orbit 6 }; `hex`
  fields kept for old projectiles only): `updateFighters` hor 4: `Fi.sv` = strikes left, `Fi.gc` = time to the next; `witchNear(i)`
  (hull within range − 1, or an enemy fighter / horror) starts a burst; `steerFighter` stops her (`still`) facing her mark while `sv` > 0;
  each strike is `witchClaw` (strikeLine, one block); a missed strike ends the burst. `witchSees` / `witchHex` removed (K_HEX projectile
  code stays for old saves' battles, nothing fires it).
- **Viewer** (`drawWitch` rewritten): crawling on all fours in a diagonal gait (left arm with right leg, `amp` fades with speed), spine
  swaying; wide hips, narrow waist with a cord, ribcage with ribs and a ridge of vertebrae, shoulders; bony legs bent out to the side with
  knees and clawed feet; long spider-like arms, elbows out, four hooked claws; torn shroud from the hips; narrow twitching head, burning
  eyes trailing light, dark mouth; six hair strands falling to either side of the spine; striking: she rears, a sigil ring turns under her
  and the arm on each strike's side lashes out to the block it hits (`strikeAt`); after-images and shrinking wisps kept.
- **Measured** (`hz2/str.mjs` witch titans vs equal credits, seeds 1–4, enemy kept): second round .68 / .85 / .45 / .87 → now .87 / .74 /
  .96 / 1.00 (she gets ~40–70 strikes a battle and dies or is torn back); with heavy armour round the unit .96 / .64 / .88 / .89. Told the
  owner she's now the weakest of the three and offered levers (hit points, strike damage, rest). Replays sent (no spaces in the names, owner's
  downloads had saved pages as .txt): `witch-before.html` (second round, heavy-armoured unit, seed 2), `witch-after.html` (same). No browser
  here: drawing checked with a stub WebGL over every witch's life (no errors, no NaN, all strikes matched) and crude rasters.
- Tests: `tools/test-designer.mjs` witches (more damage a second than the angel in bursts of 5; no hex missiles; every strike while she
  stands still; bursts of ≤ 5; the viewer matches every strike); second-round test ≥ 40 strikes a minute. Patch notes witch line,
  tutorial, government card, designer tooltip and the WITCH warning reworded.

**Glowing tours of defences, research, trade and pirates (owner, 12 Dec 2026: "can you do an glowing button tutorial for
defences,trade,research and pirates")**, **live 12 Dec 2026** (owner: "Make it live"; `main` and `v3-dev` fast-forwarded).
Nothing asked; my defaults, told to him: four separate short tours (not one long one), started from Tutorial → "Glowing tours of
one feature" (buttons hidden where the galaxy hasn't the feature; ✓ once finished in this browser); none starts by itself; the
Advanced tutorial (old pages) is left for the owner to build. Same spotlight as the Basic tutorial (`guide.js`, one tour at a
time: starting one stops the other).
- **Galaxy** (`app.js`, "feature tours" after the Basic tutorial): `tour` { kind, stage, base, home, noRoute }, `startTour`,
  `endTour` (stores `lsb.guide.<kind>.v1.<online|local>.<seed>.<player>` 'done' / 'skipped'), `tourTick` (from `guideTick`),
  `toursHere`, `tourPickWorld`. Worked out from the screen every frame like the Basic one; explanation steps have Next, click
  steps move on when the click happened. **Defences** (4): open a world → Build by Defences → yard dialog (Design a new
  defence…) → designer part → once ordered (`myDefences` grows) a done step pointing at Arrange defences / blueprints.
  **Research** (4): Research button → current card → pick a card (Research now / Next; moves on by itself on a pick) →
  the Economy lane (two branches, government is for good). **Trade** (6): Trade button → map (rarity marks) → side panel →
  pick your world on the trade map → Create its route → Add (or, with nowhere to call yet, a step saying routes need your own,
  allies' or trading partners' worlds, then Next) → Save route → Close → your world's Build merchant shipyard (or the research
  it needs) → yard dialog → designer part → done once a merchant shipyard is built. **Pirates** (3): Pirates button → Hire
  list → orders (Intercept, Join battle, Recall, Send pirates after them…). Each waits while any window it doesn't use, a
  replay, the end card, the arranger or the designer is open.
- **Designer** (`designer/app.js`, "the feature tours' part here"): `tour: 'defences'` (defence mode) / `'trade'` (merchant
  mode) in the embed message (`designerInfo`) → two steps: Start from (Aegis fortresses, front faces right, no thrusters) or
  the Cargo hold block (holds, vats, thrusters, guns vs pirates), then the build button. Skip posts `lsb-guide-skip`.
- Patch notes Version 3.0 Starting out line; tutorial welcome page line; Tutorial button tooltip.
- Checked in jsdom (no browser here; installing Chromium was refused): a fresh hot-seat galaxy, each tour step by step to its
  end (research pick moves it on; trade both with nowhere to call and with a neighbour made yours, route saved, merchant
  shipyard), the designer part in both modes, ✓ marks, no page errors. `npm test` passes. No rules changed.

**Empty worlds stay empty; Mirror off; cloning vats rebalanced (owner, 11 Dec 2026: "if there is no species on a planet citizens
shouldn't spawn(for example a purge should get rid of everything then the player builds a clone vat). mirror should be off by default
in the ship planner.a name for housing dome that implies that is makes everything needed to survive.clone vats for trade 5 times more
expensive 5 times more effective world cloning vats half they now transfer 1 to 1.")**, on `v3-dev`, **not live**. Changes the 9 Dec
trade balance numbers (vats 1 citizen, 500 cr a unit, 1 free vat per 10) at his request. **Live 11 Dec 2026** with the trade rework and one speed everywhere (owner: "make both live"). My reading, told to him: "world cloning vats
half" = half the output and so half the price (the price is worked out from the output to pay back in 30 h); "transfer 1 to 1" = every
cloning vat unit pirates rob is one free cloning vat (was one per 10). Dome name: offered Habitat dome (recommended) / Life-support dome / Biosphere dome / Arcology; he chose **"biosphere dome"** ("lets go biosphere dome and make both live").
- **Biosphere dome**: player-facing "Housing dome(s)" → "Biosphere dome(s)" (world panel buttons and tooltip "makes the air, water and food for 100 more citizens", buy toast, research card name and text, tutorial, patch notes); code names (`dome`, `DOME_*`) and comments unchanged.
- **Empty worlds** (`census` in `citizens.js`): natural growth only happens where someone lives (was: an empty world grew its holder's
  species, or natives on a militia world). Vats and merchants' clones still bring a species. World panel: "Nobody lives here, so nobody
  is born" and the growth figure counts only vats there.
- **Mirror** (`ShipEditor` in `src/designer/editor.js`): `mirror` starts false in the ship, defence and merchant designers (M or the
  Mirror button turns it on; not remembered between visits, as before).
- **Vats** (`economy.js`, `blocks.js`): `VAT_RATE` 10 → **5** an hour, so `VAT_PRICE` 8,100 → **4,050**; Cloning vats block 5 → **25 cr**
  (2,500 a unit), `CLONES_PER_VAT` 1 → **5**; `VATS_PER_FREE_VAT` 10 → **1** (`lootVats` still keeps a part-unit tally for damaged
  ships). Pirates screen, tutorial and the ambush log line say one free vat per unit. Applies at once to vats already built.
- Tests: `tools/test-world.mjs` (an emptied world stays empty 12 h, a vat then brings only Ann's species; free vats 9 + 3 = 12, half a
  unit twice = 1; Bo's robbed unit is a free vat), `tools/test-designer.mjs` (mirror off when the editor opens). `npm test` passes. No
  battle code changed (bench and replays not needed). Patch notes Version 3.0: Citizens line (4,050 / 5 an hour, empty worlds), Trade
  line (2,500 a unit, 5 citizens), Piracy line (one free vat per unit), new Ships line (Mirror starts off).

**The Purist Regime's interdimensional witch; all three government units and governments v2 live (owner, 11 Dec 2026: "It's time
for the purist unit then once that's done make them all live, the purist unit will be a purple woman with claws sort of like a
beautiful interdimensional witch she has less hitpoints but is fast occasionally she will stop and fire 5 quick missiles in succession
same price as the angel but higher dps and speed")**, **live 11 Dec 2026** together with the dragon, the angel, permanent governments and
governments v2 (`v3-dev` fast-forwarded onto `main`). Nothing asked (his description was enough). My defaults, told to him: "less
hitpoints" / "higher dps and speed" read against the angel; works like the angel and dragon otherwise (one per mirror at the start,
until killed, counts for nothing in rout, admiral bonuses, Purist Regime only); claws are her ordinary attack, the salvo her special;
the missiles fly straight (aimed with lead, no homing), burn only enemies and point defence can't shoot them (like the dragon's
fireballs and horrors' bolts).
- **Block** (`blocks.js`): `BT.WITCH` **23**, 20×20 (minIntact 1), 12.5 cr a block (5,000, the angel's price), 200 hp, mass 4; not a gun.
  **`WITCH`** { hp 30,000, speed 40, turn 3, r 6, orbit 10, range 22, damage 2,500, splash 4, cooldown 0.8, salvo 8, count 5, gap 0.25,
  reach 260, hex 110, hexDamage 2,200, hexSplash 5, still 0.08, plasma 2,500, worth 10,000 }: claws ~3,125 a second + 11,000 every ~8 s
  ≈ 4,500 a second (the angel 3,600, the dragon 5,400). Gating `GOV_BLOCKS[BT.WITCH] = 'purist'`; Purist card `unit`. `shipStats.js`:
  error, warning "WITCH…", returns `witches`.
- **Sim** (`battle.js`): `addWitch` (`Fi.hor` **4**, shot kind **13**, arrival explosion **22**, first salvo 3–6 s in), `wN`, `wSpawned`;
  new fighter array **`Fi.sv`** (missiles left in the salvo; `Fi.gc` = time to the next shot / salvo, as for the angel's grace);
  `witchSees` (a block of her target within `reach`) starts a salvo: `steerFighter` slows her to `still` × speed facing the target and
  claws pause; `witchHex` every `gap` s (projectile `K_HEX` 13, shot kind **14**, burst explosion **24**, enemies only, `dmgW`
  BT.WITCH); `witchClaw` (beam kind **8**); death explosion **23**; `meta.witch`, `shotSpeed[13..14]`; `W_TYPES` 24, balance data +
  BT.WITCH.
- **Viewer**: `model.js` kind 13 → `F.hor` 4 (also in `fighters()`'s guard), `m.hex`. `renderer.js` `drawWitch` (violet skin, black
  and violet gown trailing into tattered strips, black hair, witch's hat brim with its point bent back, burning eyes, slender arms with
  three glowing claws each raking in turn; stopped to cast (recorded path < 1.2 blocks a tick) a turning ring of sigils under her and
  her hands blazing), `drawClaw` (three violet slashes), `drawHexes` (dark missile in magenta light, spiralling trail), `drawWitchBoom`
  (22 a violet tear, 23 flash + shards and gown strips, 24 burst); solid shape **9.2** (shape 9 without the quill, silk sheen) and
  **9.4** (smooth ellipse) in the fragment shader; mirror = shader type 14 var 11000+ (violet glass in a silver frame, glowing
  pentagram and crescent, bright while the battle is young). Designer key **Y**, `witchUnit`, tooltip.
- **Measured** (`/tmp`-style `ang/wstr.mjs`, the angel/dragon test with a mirror: 4 titans 22,228 cr each vs equal credits of
  destroyers / cruisers / battleships, seeds 1–4, kept own / enemy): witch 0 / .49, 1.00 / .10, .75 / .20, 0 / .64 (win 2);
  angel won 1, dragon 2, plain 0. Claw + hex damage 326–446k a battle (angel sword 270–344k, dragon fire 0.6–1.05M). 0.2–0.7 s compute.
  Bench 1,000 vs 1,000 identical (144:95, 4.31 MB, 14.8 s). Replays sent: "Witches BEFORE - 4 plain titans", "Witches AFTER - 4 titans
  with a witch each" (seed 3).
- Tests: `tools/test-designer.mjs` "witches" (valid unit, angel's price, fewer hp and faster than the angel, more damage a second, salvos
  of 5; summoned at the mirror; hurts only the enemy; every hex fired while she's stopped, a salvo within ~1 s; kinds 13 / 22 / 24 /
  beam 8; viewer reads her and `m.hex`); `tools/test-world.mjs` (Bo, Liberation, can't build a mirror; Ann, Purist, can, and can't
  build a dragon). `npm test` passes. Checked in headless Chrome (replay page: witch flying, casting, missiles, mirror; no page errors).

**The Liberation Front's red dragon (owner, 11 Dec 2026: "Let's work on the other 2 first. Next would be the liberation front.
They get a red dragon from another dimension. It would shoot a cone of fireballs at close range and has more health and damage than
the angel")**, **live 11 Dec 2026** (with the witch). Asked (AskUserQuestion): block = **"20×20, 7,500 cr"**; strength = **"1.5× the angel"**;
fireballs = **"Enemies only"**; range = **"80"** (his own number). The Purist Regime's unit comes later (owner will describe it). My
defaults, told to him: works exactly like the angel's circle otherwise (one dragon per gate at the battle's start, stays until killed,
counts for nothing in rout / battle end, hp × his ship's admiral health bonus, fireballs × damage bonus, horrors fight it, not immune
to interdimensional damage, Liberation Front players only, open in galaxies without research and the Battle simulator).
- **Block** (`blocks.js`): `BT.DRAGON` **22**, 20×20 (minIntact 1), 18.75 cr a block (7,500), 200 hp, mass 4; not a gun. **`DRAGON`**
  { hp 66,000, speed 26, turn 2, r 7, orbit 35, range 80, cooldown 1.5, count 6, cone 0.35, fire 90, damage 1,350, splash 4, plasma
  2,500, worth 15,000 }: 6 × 1,350 every 1.5 s = 5,400 a second, 1.5× the angel's sword. Gating: `GOV_BLOCKS[BT.DRAGON] = 'liberation'`;
  `government.js` Liberation card `unit`. `shipStats.js`: error "must be whole 20×20 units", warning "DRAGON…", returns `dragons`.
- **Sim** (`battle.js`): `addDragon` (fighters' list, `Fi.hor` **3**, shot kind **11**, arrival explosion **21**), `this.dN`,
  `dSpawned`, the circle spawn queue takes gates too; `dragonBreath(i)`: 6 fireballs in a ±0.35 rad cone at a block of the ship it
  circles within 80 (else an enemy fighter), projectile `K_FIRE` 12 (shot kind **12**, `meta.shotSpeed[12]`), stops on the first ship, wreck or enemy fighter it meets (`sweep -1`), `budgetBlast` only on enemies, burst explosion
  **19**; death explosion **20**; `meta.dragon`. `W_TYPES` 23, balance data + BT.DRAGON.
- **Viewer**: `model.js` fighters() reads kind 11 (`F.hor` 3), `m.fire` (fireballs, shot kind 12). `renderer.js` `drawDragon` (red
  scaled body and belly, swinging tail, long neck, horned head, glowing eyes, embers at the mouth, great bat wings of membrane over
  finger bones, beating), `drawFireballs` (white-hot core in an orange ball, glowing smoky trail), `drawDragonBoom` (19 fiery burst, 20
  death: flash, flames, falling scales, 21 arrival: a red tear and flames); gate = shader type 14 var 10000+ (obsidian, red rune ring,
  slit eye, claw marks). Designer: key **J**, `dragonUnit`, tooltip.
- **Measured** (`/tmp`-style `ang/dstr.mjs`: the angel test with a gate instead (4 titans 86×29, 24,728 cr each; angel titans 22,228,
  plain 20,828) vs equal credits of generated destroyers / cruisers / battleships, seeds 1–4, value kept own / enemy): dragon titans
  .25 / .15, 0 / .26, .75 / .25, 0 / .44 (win 2, the enemy loses 56–85%); angel titans win 1, plain 0. Fire damage 0.6–1.05M a battle
  (the angel's sword ~0.27–0.35M): range 80 lets it hit far more of the time, so it lands ~3× the angel, not 1.5×. 0.25–0.7 s compute.
  Bench 1,000 vs 1,000 identical shot for shot (144:95, 4.31 MB, 14.4 s). Replays sent: "Dragons BEFORE - 4 plain titans", "Dragons
  AFTER - 4 titans with a dragon each" (seed 3).
- Tests: `tools/test-designer.mjs` "dragons" (valid 20×20 unit, not a gun, 7,500 cr, 1.5× the angel's hp and damage, range 80,
  summoned at the gate on its side, fireballs hurt only the enemy, recorded kinds 11 / 12 / 19 / 21 in cones of 6, the viewer reads
  them); `tools/test-world.mjs` (Ann, Commonwealth, can't build a gate; Bo, Liberation Front, can). Patch notes Version 3.0 line,
  tutorial governments page. `npm test` passes (the server test's "its replay is listed" failed once, passed twice on rerun: replays
  are now compressed in the background, timing).

**Permanent governments; the Commonwealth's angel (owner, 11 Dec 2026: "My next change is I want a government choice to be permanent
and I'll give each of them an extra unit. Each one will be a weapon that summons a creature from another dimension once at the start
of a battle. Let's start with Commonwealth they get an angel creature glowing white/gold with angel wings and a sword that she attacks
with she can give ships a shield that glows white instead of blue it has no recharge and the same hitpoints as a single shield
generator, her ability to give a shield to a ship recharges though")**, **live 11 Dec 2026** (with the witch). Replaces the 7 Dec rule "switching
takes 24 hours" (his own words then). Asked (AskUserQuestion): block = **"20×20, 5,000 cr"** (offered 10×10 1,500 (recommended) /
10×10 3,000); strength = **"Double a horror"** (offered about a horror (recommended) / half); new shield **"Every 60 seconds"**; to
**"The ship taking most damage"** (offered most valuable nearby / unshielded first). My defaults, told to him: a switch already under
way in a save still happens, then stays; one angel per circle, summoned only at the battle's start (a circle shot away later changes
nothing; she stays until killed); she counts for nothing in rout / battle end (a side whose ships are gone is out, her with it); her
hp × her ship's admiral health bonus, sword × his damage bonus; the white shield goes on the friendly ship (own side or allies) within
400 hit hardest over ~5 s, never one still holding half a white shield or more (else all four angels shielded the same ship at once),
a new one tops it up to full (no stacking), it takes hits before the ship's own blue shield; on ships and defences alike;
horrors fight her like anyone; the angel isn't immune to interdimensional damage (horrors are); only Commonwealth players can build the
circle (shipyards, Edit, defences, flagships, merchant: `researchProblem`), greyed out for everyone else in the designer; galaxies
without research (older saves) and the Battle simulator leave it open; pirates can still be hired from any design (owner, 7 Dec).
- **Permanent** (`government.js` `chooseGovernment`): first pick at once, then refused ("Your government is permanent…"); `govChosen`.
  Research window: "Choose carefully: your government is permanent", two clicks "Click again: choose for good", no buttons after;
  Commonwealth card "Unlocks: Angel's summoning circle…" (`GOVS[].unit`). Tutorial and patch notes Governments line say it's for good.
  `GOV_SWITCH_HOURS` kept in `economy.js` (older saves' switches).
- **Block** (`blocks.js`): `BT.ANGEL` **21**, `MULTIBLOCK` 20×20 (minIntact 1), 12.5 cr a block (5,000), 200 hp (×3), mass 4; not a gun.
  **`ANGEL`** { hp 44,000, speed 28, turn 2.2, r 7, orbit 10, range 24, damage 3,600, splash 5, cooldown 1, plasma 2,500, worth 10,000,
  grace 60, graceFirst 5, aura 400, hurtWin 5, shield = `shieldCap(1)` 13,125 }. Gating (`research.js`): `GOV_BLOCKS { [BT.ANGEL]:
  'commonwealth' }`, `govBlockOk`, `govProblem` (in `researchProblem`), `lockedBlocks` adds it, `lockName` ("gov:Commonwealth" for the
  designer's palette text). `shipStats.js`: not a gun, error "must be whole 20×20 units", warning "ANGEL…", returns `angels`.
- **Sim** (`battle.js`): `this.hasAngel` (a design with a circle), `aN`, `aSpawned`; `spawnShip` queues each circle (`_angelSpawn`),
  the constructor summons them (`addAngel`: the fighters' list, `Fi.hor` 2, new `Fi.gc` grace timer, shot kind **10**, explosion **17**).
  Horror code generalised to bodies (`steerFighter`, `horrorBody` with ANGEL's numbers; only `hor === 1` is a horror for its burst,
  middle, void immunity). `angelSword` (a block of the ship she circles within reach: `budgetBlast` of 3,600, else an enemy fighter or
  horror; beam kind **6**, `dmgW` BT.ANGEL), `angelGrace` (beam kind **7**), `hurtOf`, `recWhite`; death explosion **18**. Ships: one new
  field **`ang`** (null, or a Float64Array [white shield, -, last record, its tick, damage lately, its tick] made in `tally` only when
  `hasAngel`): the entity literal is at 127 properties, 128+ gives every ship its own hidden class (see `mv`). `shieldAbsorb` drains the
  white shield first (`ANG_*` slots); `damageCell`, laser and plasma budgets and `killCells` check it too. Replay columns **wsT / wsEnt /
  wsV**, `meta.angel`, `shotSpeed[10]`. `W_TYPES` 22, balance data `WEAPON_TYPES` + BT.ANGEL.
- **Viewer**: `model.js` fighters() reads kind 10 (`F.hor` 2, horror counting only 1), `decodeWhite` / `whiteAt`, circle not a pointing
  unit. `renderer.js` `drawAngel` (gold aura, two white wings of gold-quilled feathers along a beating leading edge, white robe, gold
  sash, golden hair under a halo, a glowing sword sweeping ahead; true size, bigger only when tiny), new solid shape **9** (a lit
  feather/teardrop), `drawAngelBeam` (6: a bright arc slashed where it lands; 7: a ray of light to the ship, a halo flash), `drawAngelBoom`
  (17: a pillar of light, gold ring, motes; 18: a flash and her feathers scattering), white shield bubbles (shields list now 7 wide,
  `C.whiteShield`, drawn just outside a blue one), block = shader type 14 var 9000+ (pale stone, gold rings of runes, wings and a sword,
  bright while the battle is young). Designer: key **I**, `angelUnit`, tooltip, `lockText` ("only players with the Commonwealth
  government can build it").
- **Measured** (`/tmp`-style `ang/str.mjs`: 4 generated titans (86×29) with a 20×20 circle in their armour vs the same titans with heavy
  armour there, each against equal credits of generated destroyers / cruisers / battleships, `makeVersusScenario`, seeds 1–4; share of
  value left, own / enemy): plain titans 0 / .98, 0 / .71, .25 / .62, 0 / .86 (lose all 4); angel titans 0 / .20, .75 / .10, 0 / .48,
  0 / .42 (win 1, the enemy loses 52–90%). Each battle: 4 angels, ~270–350k sword damage, 4–9 white shields given; 0.2–0.8 s compute.
  Bench 1,000 vs 1,000 identical shot for shot (144:95, 4.31 MB), 14.5 vs 14.9 s compute. Replays sent: "Angels BEFORE - 4 plain titans",
  "Angels AFTER - 4 titans with an angel each" (seed 2).
- Tests: `tools/test-designer.mjs` "angels" (valid 20×20 unit, not a gun, 5,000 cr, twice a horror, white shield = one generator, broken
  refused; no circle: no `ang`, < 128 ship fields; summoned at the circle on its side; the hardest-hit friend gets 13,125, then 60 s;
  white before blue; never refills; recorded kinds 10 / 17 / 7 / ws; the sword hits only the enemy (beam 6); the viewer reads her and the
  white shield); `tools/test-world.mjs` permanent government (no second pick; an older save's switch still happens) and "government
  units" (greyed out with no government, refused, Ann Commonwealth builds, Bo Purist can't, nor as a defence, open with no research);
  `tools/test-server.mjs` the second pick refused. `npm test` passes. Checked in headless Chrome: Research window (two-click choose,
  then for good, 1300×850 and 412×915), designer palette and stamp, replay pages (angel, sword, light, white bubble; no page errors).

**Governments, second version: Commonwealth admirals, Purist royalties, Liberation births (owner, 11 Dec 2026: "I was thinking of
making the government types more interesting I was thinking Commonwealth could get a bonus to admirals(fleet attack,defence and world
income)depending on how many species are at that admirals world. Commonwealth would no longer get their old bonus. Purist would get 100%
extra royalties. Liberation get whenever one of there species gets put on a planet by any means they get an extra 1. so double population
rate")**, **live 11 Dec 2026** (with the witch). Replaces the Commonwealth's 1.5% growth (7 Dec entry below; he asked for that himself). Asked
(AskUserQuestion): size = **"+5% per extra species"** (offered: +5% per species counting all (recommended) / +10% per species); which
world = **"His home world"** (offered: where he is right now). My defaults, told to him: a species counts from 1 citizen
(`COMMONWEALTH_MIN_CITIZENS`), natives and other players' species alike, only while his player holds his home world; the Commonwealth
bonus adds to his level and strategic-world bonus (same damage / health / income paths, so the war planner's `admiralPower` counts it too);
purging (Purist) and taking up arms (Liberation) unchanged; Purist "royalties" = what its own species pays it (1 → 2 cr/h a citizen,
wherever it lives); Liberation "by any means" = natural growth (its species' share of the births doubled, never past the housing; the
mix is scaled down if it would overfill), cloning vats (20 an hour) and merchants' cloning vats (2 a vat unit a stop, set when the trip
leaves); rebel fleets still count the normal royalty (72 h of tax + 1 royalty); governments are read at the last population count's time
for income (so a switch shows from the next 6-minute count and a jump still equals small steps).
- **Numbers** (`economy.js`): `COMMONWEALTH_GROWTH` gone; `COMMONWEALTH_SPECIES_BONUS` 0.05, `COMMONWEALTH_MIN_CITIZENS` 1,
  `PURIST_ROYALTY_MULT` 2, `LIBERATION_BIRTH_MULT` 2.
- **Code**: `government.js` `growthOf` = `POP_GROWTH` for everyone, new `birthMult`, `royaltyMult`, card texts (`GOVS`). `admiralBonus.js`
  `speciesCount`, `commonwealthBonus(world, A, t)` → { add, species }; `admiralBonus(world, A, t)` passes it to `admiralBonusFor(level,
  boon, extra)` (`flagship.js`); `taxMults(world, t)`. `citizens.js` `countTime(world)` (= `popTick` × step), `citizenRates` (royalty ×
  `royaltyMult`, tax mults at the count time), `census` (Liberation: vats × 2, weighted shares; the old formula untouched when nobody has
  or is switching to the Liberation Front). `trade.js` `quoteTrip` clones × `birthMult`. `world.js` exports `speciesCount`,
  `commonwealthBonus`. Page: admiral panel Bonuses "(incl. Commonwealth +N% for K species at home)" and a hint line; world panel
  Citizens growth line names the Liberation species born twice as fast, royalty line names Purist players (2 cr/h). Tutorial governments
  page, Research window cards and the patch notes Governments line rewritten. No save format change.
- **Measured** (`/tmp`-style `gov/run.mjs`: 4 bots × 7 worlds, stand-in battles, 5 days, bot 0 given each government at hour 51 (the
  earliest Government can be researched going straight down the economy side), 4 seeds; bots buy no vats and don't trade): **Commonwealth
  gave nothing in all 16 runs**: every admiral's home world had 1 species (own home: his own; captured worlds: natives only), so it only
  pays with cloning vats on captured worlds (2 species = +5%) or other players' species arriving by trade or capture; **Purist** income
  at day 5 8,163 → 19,374 / 19,284 → 24,890 / 24,911 → 30,005 / 25,399 → 22,442 (bot incomes are ×2; for a person about +1 cr/h for
  each of his species' citizens, ~+2,800 at day 5, ~+50% of home world income at once); **Liberation** own species 2,803 → 3,169 (+13%
  in 2.7 days, home housing filling 2% an hour instead of 1%), income about +700 (bot ×2). Outcomes (worlds held) vary with the stand-in
  battles. Told the owner: Purist is now much the strongest early, Commonwealth the weakest unless the player mixes species.
- Tests: `tools/test-world.mjs` "governments, second version" (Commonwealth: one species nothing, 3 species (one with half a citizen
  not counted) +10% damage / health / income and `admiralPower` 1.1, level 4 → +25%, his fleet's groups get 1.25, another government or
  home held by someone else nothing, a switch away drops it at the switch; Purist: Ann's royalties double (incl. her species on Bo's
  world), Bo's unchanged; Liberation: home fills 1.99% an hour, her species on Bo's world grows 2× and his 1×, never past the housing,
  vats ×2, merchants' clones ×2; a 20 h jump = 200 small steps with Liberation and Purist in play); the 7 Dec test now expects the
  Commonwealth to grow 1% like everyone. `npm test` passes. No battle code changed (bench and replays not needed: the bonus goes through
  the 9 Dec admiral damage / health path). Checked in headless Chrome on `dist/galaxy.html` (1300×850 and 412×915: admiral Bonuses row
  with 3 species, Purist royalty line, Liberation growth line; no page errors).

**Every CPU for battles; replays compressed in the background (owner, 10 Dec 2026: "Late game with hundreds of thousands of
ships fighting battles can last a long time. I've already asked and using more CPU's( we have 8 and I can easily upgrade to 24)
is a huge job to speed up battles. Can you find a way to use them to speed up battles easily")**, **live 11 Dec 2026** (owner: "Make it live").
Server only (`server/game.mjs`, `server.mjs` shutdown, `admin.html` line); no battle code. Nothing asked (no decision of his
changed). Told him plainly: **one battle still runs on one CPU** (splitting a battle across CPUs is the rebuild he was told about);
what more CPUs speed up is the queue of battles. Railway (checked): Hobby 8 vCPU / 8 GB a replica, Pro 24 vCPU / 24 GB, so
**memory, not CPUs, limits how many giant battles run at once on Hobby**.
- **Profiled first** (`npm run bench` 2,500 a side, `--cpu-prof`): move 33% (refreshNear 9, collide 10, spacing 3, threadGap 3),
  fire 32% (plasma aiming `lanceCount` 10.5, PD 8, sweep 7), no single phase to farm out to other threads without a rebuild of
  the sim's data into shared memory (~1.15× at best for the read-only parts). GC tuning in the battle worker
  (`maxYoungGenerationSizeMb` 96 / 384, 3,000 ships, 2 runs each): 28.8–31.9 s, within noise: not done.
- **All the CPUs** (`cpuQuota()`: `availableParallelism()` and the container's quota from `/sys/fs/cgroup/cpu.max` or v1
  `cpu.cfs_quota_us`, exported `CPUS`): default extra workers = CPUS − 1, up to 31 (was clamped to 1–4); `LSB_BATTLE_WORKERS`
  still overrides. **Memory budget** replaces the fixed `AHEAD_SHIPS` 16,000 (which meant a battle over 16,000 ships was never
  fought ahead): `memoryLimit()` = `process.constrainedMemory()` (cgroup) else `totalmem()`, exported `MEMORY`; every battle being
  worked out, the one the world waits for included, counts `SHIP_BYTES` 170 KB a ship + `WORKER_BYTES` 200 MB, within
  `MEM_SHARE` 0.85 × memory − `MAIN_BYTES` 800 MB. Measured memory (peak rss): 1,000 ships 179 MB, 5,000 508 MB (and 20,000 with
  every newer weapon ~3.3 GB, 21 Nov). So Hobby (8 GB): ~5.9 GB for battles, e.g. a 20,000-ship battle (3.6 GB) plus ~13,000
  ships of others; Pro (24 GB): ~19.6 GB. `game.ahead` adds `cpus`, `memoryGB`, `most` (most battles worked out at once);
  `/admin` game line: "N extra workers (C CPUs, M GB memory found; up to K battles at once so far)". Game option `memory` (tests).
- **Replays compressed off the main thread**: `storeReplay` used `gzipSync` (level 6) on the server's main thread before the
  next event: 24 MB/s measured (5,000-ship bench replay: 35.8 MB raw → 12.6 MB, 1.5 s), so a 500 MB giant replay froze the whole
  server (no answers, no orders) for ~20 s and held up the next battle. Now `zlib.gzip` (thread pool, another CPU); the replay is
  written and listed (`replayVer`, `changed(false)`) when done, meanwhile Watch stays greyed (not in the list yet). Longest
  main-thread pause during the same compression: 11 ms. `replaysWritten()` waits for pending ones: `jump()` (admin and tests)
  and shutdown (`server.mjs`; Railway's 5 s exit still applies, a replay mid-compression then is lost, the battle isn't).
- **Measured**: 6 × 5 galaxy with 400,000 cr, 24 h, real battles, this 2-CPU machine: one at a time 27.1 s, 1 spare worker
  24.0 s (identical world and replays). Gains grow with how many battles are due while a big one is fought; couldn't measure 8
  or 24 CPUs here: the admin line shows what Railway gives.
- Tests: `tools/test-ahead.mjs` (with 1.2 GB of memory nothing is fought ahead and the world is the same; with room ≥ 2 battles at
  once). `npm test` passes. No battle code changed (bench and replays not needed). Patch notes Galaxy parallel line adds "using
  every processor the server has… Big replays are saved in the background…". `docs/SERVER.md` variable row.

**Orders go through while a battle is being worked out (owner, 10 Dec 2026: "i noticed i can't do anything while a battle is
being calculated is there a way to fix this?")**, **live 10 Dec 2026** (owner: "Nice work! Make it live"; applies to the running game at once). Server only (`server/game.mjs`) plus one seed in
`pirates.js`; no battle code, no save format change. Nothing asked (a fix, no decision of his reversed). Cause: every order (`act`)
waited for the one lock, and `catchUp` holds it for the whole battle while it `await`s the worker, so an order sent during a big
battle hung until the battle was over (the page said "Still sending your last order…" to every later click). The world still stands
at the battle's start time while it's fought (as before). Rule: while `fight()` waits (`this.fighting` = { ev, plan, B, key, job,
acted }), `act` → **`actDuringBattle`**: the order is tried on a `structuredClone` of { world, ev } (`apply(pid, a, W)` now takes the
world), the battle is planned again there (`planEvent`), and if `battleKey` is unchanged (same scenario = same result and replay) the
order is carried out on the real world at once (save, `changed`, `lookAhead` again); else it is refused: "That would change the battle
being fought at X right now. Try again when it's over." (e.g. defences or a new admiral's ship at that world, diplomacy between the
sides, renaming a design that's in the battle: its name is in the replay). My default, told to him: refuse rather than queue, so
nobody can change a battle after watching its progress card, and the page isn't stuck waiting. Orders already waiting for the lock
when a battle starts (`this.waiting`) are handed over the same way. After the battle `catchUp` plans it again if orders went
through (`acted`) and uses that plan (re-fights if the key somehow differs, logged). **Ambush seed**: `planAmbush` used
`world.nextId` in the battle seed, and most orders use up ids, so every order during a pirate ambush would have changed it; now the
seed is the departure time (`P.mnext` in minutes): ambush outcomes are re-rolled once, nothing else. Not changed: the species
portrait upload and admin actions still wait for the lock. `docs/SERVER.md` "How it works" reworded; patch notes Galaxy line "you can
keep playing while a battle is being worked out…".
- **Measured** (`/tmp`-style `lat.mjs`: bots, real battles, an order from a player not in the battle sent as each battle starts):
  6 × 5 worlds with 400,000 cr, 24 h: 12 battles up to 7.9 s compute (180 ships), order answered in 25 ms median, 65 ms max (before:
  it waited the whole battle); 14 × 15 worlds (world 160–190 KB), 14 h: 17 battles, orders 9 ms median, 16 ms max. The copy grows with
  the world (a late 892 KB world: roughly 50–100 ms an order during a battle).
- Test: `tools/test-orders.mjs` (in `npm test`): during the first battle of a 6-bot galaxy an outsider's research pick goes through
  while it's still fought, renaming a design in the battle is refused and nothing changes, a nonsense order gets its normal error, an
  order sent before the battle started goes through, the battle is fought once and its replay and the battle log are byte for byte the
  same as with no orders (old code: fails, the server never answers mid-battle). `npm test` passes. No battle code changed (bench and
  replays not needed: battles look and play the same).

**Ease-of-life round: pick any research, merchant shipyards editable, pirate totals, shipyards by the number, admiral orders from
his fleet and the world he's at (owner, 10 Dec 2026: "a bunch of small ease of life improvements, next research should be available
for any research( it will research previous researches if necessary). can select any research to research: example if i want trade
and the game just started i can just select that research it will research previous researches until it researches trade. merchant
shipyards should be editable as well. show total price of pirate ships to be hired. there should be an option to enter the amount of
shipyards wanted. admirals should be able to be given orders from their planet and their fleet")**, **live 10 Dec 2026** (owner:
"great work make it live"; applies to the running game at once). Nothing asked (his request was exact; it extends, not reverses, the 7 Dec research rule "if players want they can
choose what to research next"). My defaults, told to him: a merchant shipyard Edit takes effect **at once** (warship yards pause 5 min;
merchants don't build between departures, so there is nothing to pause; the next departure sails the new ship), price = the difference
in merchant shipyard price if dearer, nothing back if cheaper; several shipyards in one order are **all or nothing**, 1–100
(`MAX_SHIPYARD_ORDER`); "their planet" = his home world (as before) **and** the world he's parked at.
- **Research** (`research.js`): `researchPath(world, pid, key)` = the item and everything it needs, directly or further back, not done
  yet; `stepToward` = the open item on that path in the automatic order (tier, then the per-player random order); `pathLeft` = hours
  still to go. `next` is now a goal: `startNext` steps toward it and clears it once it starts the goal itself. `chooseResearch` no
  longer refuses locked items: **Research now** switches to the first step (stays on the current item if that's on the way; the one
  left keeps its progress) and keeps the goal; **Next** keeps the current item and goes on the way afterwards. No new save fields.
  `researchView` adds `path` per item, `left`, `nextLeft`. Page: locked cards are clickable (opacity 0.6, was 0.42), items on the way
  dashed with "On the way to X", the pick says "researching what it needs first, ready in about …", locked cards say how long with
  what they need; summary line lists the way there.
- **Shipyards by the number**: `buildShipyard(world, pid, planet, design, count = 1)` and `buildMerchantYard(…, count = 1)` (each priced
  as if bought one after another, so a 2.0 save's crowding surcharge still adds up; one log line "built N shipyards…"; return
  `yards`, `count`, `price`); server `build` / `mbuild` take `count`. Yard dialog: **How many** now for shipyards and merchant
  shipyards too (was defences only), price "N × each", button "Build N"; New shipyard / Build merchant shipyard reset it to 1. The
  designer's own Build button still builds one.
- **Merchant shipyard Edit** (`trade.js` `quoteMerchantEdit`, `editMerchantYard`; server `medit { planet, yard, design }`): Edit button
  on each merchant shipyard row, the yard dialog's `'medit'` mode (merchant designs only), designer in merchant mode with `editFrom` →
  "Change merchant shipyard" and the difference as its price.
- **Pirate hire total**: Hire button reads "Hire · total cr" and follows the number typed (disabled past your credits or outside
  1–`MAX_PIRATE_HIRE`).
- **Admiral orders**: the order buttons are `admiralOrderRows(A)` (`app.js`), shown at his home world (as before), on **his fleet's
  panel** ("Orders for Admiral X") and in a new **Admiral(s) here** section on the world he's parked at when it isn't his home
  (`visitingAdmirals`: orders, heading, ships, Show his home). Picking a world on the map works from any of them (the fleet panel's
  signature now includes the pick and his order). Fleet panel hint and tutorial reworded.
- Patch notes (Version 3.0): Research line ("pick anything…"), Shipyards Edit line (merchant shipyards too), new Shipyards "how many"
  line, Piracy line (total), Admirals line (orders at home, where he waits, on his fleet). Tutorial: research, shipyards, orders pages.
- Tests: `tools/test-world.mjs` (picking merchant shipyards at the start keeps point defence and researches pd → domes → vats →
  merchant in order, then picks for itself again; Doomsday from the economy side gets there with no other economy items; Next on
  Government after the current item; Don't pick it; 7 shipyards in one go = 7 × price, same build time, one log line; bad counts and
  not enough money build nothing; 4 merchant shipyards; Edit dearer pays the difference, back to cheaper free, refusals; the next
  departure uses the new ships; the old "vats need domes first" / "plasma needs tier 1" refusals now pick the way there);
  `tools/test-server.mjs` (3 shipyards priced together, bad counts, 3 merchant shipyards, merchant Edit and refusals). `npm test`
  passes. No battle code changed (bench and replays not needed). Checked in headless Chrome on `dist/galaxy.html` (1300×850 and
  412×915: Research window with a Doomsday pick, 5 shipyards dialog, merchant Edit dialog, fleet panel orders, Admiral here at Belora,
  pirate total 4 × 1,075 = 4,300; no page errors).

*(History: the threat window, stay-and-guard and slack below were replaced by the war council's leash and fair warning, 13 Dec 2026, above.)*

**Admirals defend shipyard worlds before taking empty ones (owner, 10 Dec 2026: "I was playing a pratice game against myself and my
admirals were taking planets that had no enemies or shipyards whilst my shipyard planets got taken by the enemy I would like them to
priorise fighting enemy fleets over taking planets")**, **live 10 Dec 2026** with both rounds below (owner: "make it live"). Changes the 8 Dec war planner's ranking, so asked first
(AskUserQuestion), after measuring: **"Defend shipyard worlds first"** (offered: defend every world first / defend above everything, even
above an even fight elsewhere). Cause: a world of his side under attack only scored high when he could make the fight close ("engage" 3–4.5
or "join" 2.6–2.9); when the attacker looked far bigger ("press" 1–1.5) or the fight already looked even without him ("support" 1.4), taking
an undefended world (2.0–2.3) won and he left. Rule (`warPlan`, `PLAN_DEFEND_YARDS` **2.45** in `world.js`): a defend target (his or an
ally's world) **with shipyards** where an enemy fleet is or is coming (`fleetThere`) never scores below 2.45 (+ up to 0.1 for closeness),
why **`defend`**; so it beats taking empty worlds, uneven attacks and going home for waiting ships, while an even fight against an enemy
fleet elsewhere (3+) still comes first. The owner's 8 Dec example (one engages, two join, the fourth takes) is unchanged (nothing of his is
under attack there). Page: `WHY_TEXT.defend` "to defend its shipyards" (neutral, the secret rule holds); patch notes Admirals line and
tutorial admiral line add "(a world with shipyards under attack comes before capturing an empty one)".
- **Measured** (`/tmp`-style `def/run.mjs` + `batch.sh`: 12 galaxies, 4 bots, 5 game days, stand-in battles (Lanchester square law);
  "lost" = a player's shipyard world captured by a player): live 789 shipyard worlds attacked, **122 lost**, defender keeps 84%, 805
  player-vs-player battles, 29% within 1.5 : 1, 35% over 3 : 1, median 2.24 → now 640 attacked, **76 lost**, defender keeps 88%, 657
  battles, 33% / 31%, median 1.93 (attackers meet more defenders, so fewer attacks get planned). Options offered: every world (any
  world, not only shipyard worlds) 80 lost, 87%, median 1.93; defence above everything (floor 3.6) 78 lost, 87%, median 2.14; also
  tried: raising it only when his side is behind without him 117 lost (most losses were worlds the planner thought were already held);
  raising every fight against an enemy fleet (attacks too) above taking 125 lost. Bots spread shipyards over every world, so in bot
  games nearly every attacked world has shipyards; worlds without shipyards keep the old ranking.
- Test: `tools/test-world.mjs` war planner (Bo heads for Ann's world a with 5× her free admiral, Bo's world c empty: with a shipyard at
  a he defends it (`defend`), without one he takes c; fails with the floor at 0). No battle code changed (bench and replays not needed).
- **Second round: seeing the attack coming (owner, same day: "In my practice game I had 3 shipyard worlds for each player and 60
  worlds… in my test both players had equal sized fleets but 1 players admirals didn't defend"; then "enemy fleets attacked worlds
  clearly heading towards a ship yard world this would of taken about a day pently of time for a fleet to return from about 7
  hyperlanes jumps away… Like if when a war starts all admirals from both sides wherever they are in galaxy decide where they will go to
  battle, any left overs can take planets")**, **live 10 Dec 2026**. Found (`/tmp`-style `def/two.mjs`: 4 seats × 15, two knocked
  out, 2 equal players keeping 3 shipyard worlds each; `owner.mjs`: Ann's admiral 3 jumps from her shipyard world Y next to an empty
  world, Bo's equal admiral 5 jumps out ordered to attack Y, 36 h, destroyers ~6 h a jump): (1) an admiral never weighed the world he's
  parked at, so with an enemy coming to it he left to take something; (2) every hour of travel cost `PLAN_HOUR` 0.08, so part-way
  home a nearby empty world beat the defence ("engage" with equal fleets, not covered by yesterday's floor) and he turned away; (3) an
  enemy admiral counted as coming only while flying with that aim, and the planner only sees it one hop out (the enemy works his way
  there taking worlds; a 3-hour hold vs ~4 h a jump on this map), so the threat kept vanishing. Rules (`warPlan`, `warPicture`,
  `threatMap` in `world.js`): **threats**: every admiral threatens each enemy shipyard world he could reach along the lanes within
  `PLAN_THREAT_HOURS` **24** at his own speed (stopping at worlds not his or his allies'; eta = his real lane route), worked out once
  per moment of game time (`threatCache`); a friendly shipyard world with a threat is a defend target even before anyone heads for it;
  **the world he's at** is a candidate too (`stay`: he stays, `admiralWaits` → `'guard'`, panel "an enemy fleet is heading here, so he
  stays to defend its shipyards"); **in time**: defending a shipyard world counts only if he gets there before the siege starts or the
  nearest threat's eta + the hold, and then distance costs only `PLAN_HOUR_DEFEND` 0.005 an hour (nearest goes) whatever the class;
  **only as many as needed**: the 2.45 floor applies only while what stands and comes there is under `PLAN_DEFEND` 1.15 × the enemy,
  so the others carry on (his "left overs take planets"). Patch notes Admirals line and tutorial admiral line reworded ("admirals from
  right across your empire come back in time to defend it, as many as it takes, while the rest keep capturing").
  - **Measured**: `owner.mjs`, 8 seeds: live Y fell in 4 (his admiral headed home, then turned to take an empty world part-way: the
    owner's report); first version (stay + floor only) the same; 12 h warning still turned away when Bo paused >12 h out; **24 h: he
    heads home at once in all 8, Y holds all 8** (88k v 73k). `two.mjs`, 24 galaxies × 10 days: live 65 shipyard worlds attacked, 15
    lost, 158 player battles; yesterday's change 59 / 17; **now 43 / 10, 154 battles** (69% within 1.5 : 1, live 68%). Losses left are
    near-even fights the attacker narrowly won (stand-in battles give it to the bigger side). Also tried: 12 h warning 54 / 11;
    a 6-hour hold at shipyard worlds 53 / 8; guard-and-stay variant 39 / 10; both 38 / 2 (those change the hold and "never sit": not
    offered). Speed (`big.mjs`, 14 bots × 15 worlds, 3 game days, stand-in battles): live 15.0 s of world rules, without the cache 55 s,
    **with it 12.7 s**.
  - Test: `tools/test-world.mjs` "admirals see an attack on a shipyard world coming" (the owner.mjs setup, seeds 2/3/6/7: his admiral
    heads for Y first and Y holds 4 of 4; live code 0 of 4 and 1 of 4).
  - **Guards stay (owner, same day: "I want to check how many admirals are sitting doing nothing, if an enemy is 3 hyperlanes away
    from a shipyard world the admiral can just leave to battle him before the enemy gets to the shipyard world")**, **live
    10 Dec 2026**. Measured (`two.mjs` + hourly sample of every admiral: flying / waiting and why): live admirals wait 2.4% of the time (home
    1.3, pinned 1.1), the 24 h guard rule adds **guard 5.9%**. While guarding, the threatening enemy was mostly flying or besieging
    another world 1–4 jumps out (541 samples): meeting him there is rarely possible (battles only at worlds, ~4–6 h a jump vs a 3 h
    hold). Built `stayC` in `warPlan` (the stay candidate is weighed after the rest) with `PLAN_GUARD_SLACK`: leave if (there + its
    hold + back) × slack still beats the threat's battle. Slack 1: guard 1.4%, shipyard worlds attacked / lost 52 / 17 (live 65 / 15,
    guard always 43 / 10, 152 player battles); slack 2: 5.7%, 48 / 12. Asked (AskUserQuestion): **"Stay and guard"** (offered: leave if
    back in time), so `PLAN_GUARD_SLACK` = Infinity (same as before the question; the code stays for a later change).
- **Third round: gather before fighting, fight the way home, threats not written off too soon (owner, same evening, with his practice
  game's balance data `balance-data-2026-12-10.json`: "right now 2 players auto guns and f are just taking the same worlds over and
  over again probably because 1 fleet has 3.4 and one has 5.9 whereas the correct decision would be for auto guns 3.4 mil fleet to
  return home gather more ships it would become a 5.7 mil fleet and fight f's 5.9 mil fleet. point defences fleet also at some point
  lost their shipyard planet even though it has the biggest most undefeatable fleet")**, **live 10 Dec 2026** (owner: "More progress! Make it live"; applies to the running game at once). His data: 4
  players, one design each, all yards on one world (f 6, cannons 3, auto guns 5, point defence 7 at Orormir III); 103 battles in 2,318
  game hours, f and auto guns swapping 12 ↔ 39 worlds with few battles; f took Orormir III at 2061 h while Admiral Magnus Graves was
  away ("349 ships waiting for Admiral Magnus Graves were lost"), 23,458 point defence ships left with nowhere to build. Found
  (`/tmp`-style `h4/run.mjs`: his setup, 4 × 15 worlds, yards 6/3/5/7 at home, one frigate design, stand-in battles, 20 days;
  `trace.mjs`, `tl.mjs`): (1) admirals roamed far with small fleets while half of every player's ships waited at home: going home
  (`gather` 1.8–2.2 minus `PLAN_HOUR` an hour) lost to any world to take nearby, so they never went (one led 3k with 16M waiting);
  (2) a threat's eta is only the soonest the enemy could come and he usually takes worlds on the way, so an admiral 10–17 h out
  counted himself late by under an hour and didn't go (point defence's home fell ~25 h after its admiral first saw the threat);
  (3) one whose way home ran through worlds others had retaken behind him couldn't see home at all (the route search only passes
  friendly worlds). Rules (`warPlan` in `world.js`): **gather** scores `PLAN_GATHER_FACE` **2.4** (distance only `PLAN_HOUR_DEFEND`)
  when the waiting ships are at least his fleet (`PLAN_GATHER_BIG` 1) or would make him a match (≥ 1 : 1.5) for an enemy admiral's
  fleet within 24 h that he isn't alone (his example); above taking (2.0–2.3), below defending shipyard worlds (2.45) and any even
  fight. **Threat slack** `PLAN_DUE_SLACK` **12 h** on top of the soonest eta + hold (no siege there yet; with a siege its real start
  counts, as before). **Cut off**: his side's threatened shipyard worlds and home that the friendly search can't reach get a second
  route search through any lanes, each world in the way not his side's costing the hold (3 h) on top of the flight; the hop goes
  along it (he fights through). Also tried and dropped: battle time for defence = the enemy's eta + hold instead of his arrival + hold
  (more home losses, 53 → 65 of 30 galaxies). Patch notes Admirals line and tutorial admiral line: "they come home by themselves for
  the ships built while they were away, before capturing more worlds when those ships would make them a match for an enemy fleet
  nearby or at least double their fleet, fighting their way back if enemies have taken worlds behind them".
  - **Measured** (`h4/run.mjs`, 30 galaxies × 20 days, live → now): player-vs-player battles **156 → 295**, players' worlds captured
    with no battle **5,028 → 2,307**, share of ships with their admiral (not waiting) **48% → 74%**, home shipyard worlds attacked 91
    → 129, lost 53 → 53 (58% → 41% of attacks), **lost while its admiral was away 42 → 13**, the strongest player losing its home 8
    → 7 (left: fair fights at home the stand-in gives to the bigger side, and admirals too far to make it back). Slack 0 / 12 / ∞:
    lost 68 / 53 / 51, away 29 / 13 / 13. The 10 Dec two-player setup (`def/two.mjs`, 24 galaxies × 10 days): attacked 44 → 44, lost
    12 → 15, player battles 156 → 235 (67% → 77% within 1.5 : 1). World-rule time (`big.mjs`, 14 × 15, 3 days) 14.6 → 13.6 s.
  - Tests: `tools/test-world.mjs` "admirals gather before they fight…": his example (34 with him, 23 at home, Bo's 59 next door:
    never takes a world, ≥ 2 of 4 gather; live take/take/engage/engage), 30 waiting for 10 four jumps out (gather 4 of 4; live take),
    home behind a world Bo took (heads home through it 4 of 4; live takes elsewhere), an admiral three jumps from a shipyard world Bo
    sits next to (defends ≥ 5 of 6; live 0 of 6). No battle code changed (bench and replays not needed).

**Shipyards first in the world panel; trade routes with no length limit; a clearer trade map (owner, 11 Dec 2026: "the game
was designed to be played by someone with zero time who could log in once a day and build some shipyards the planets menu is
cluttered and shipyards being the most important should be at the top. there should be no cap on how many planets you can have on
a trade route the long time it takes to complete will balance this. speaking of trade only highlight other planets that need that
resource not make that resource… also its hard to tell the next available planet for the trade route and the need that resource
symbol apart. on the trade galaxy each planet should have a little symbol next to it with so a player can easily tell the rarity of
the good it produces")**, **live 11 Dec 2026** (owner: "great job make it live"). Nothing asked (his words were exact; the route cap of 8 was my 7 Dec default,
not his decision). Page only, apart from the cap; no save format change.
- **World panel** (`planetPanel` in `galaxy/app.js`): order now facts → **Shipyards** (header "Shipyards (N · value)", still
  foldable, Build in the header) → any siege → ships here → admiral(s) → defences → citizens → trade → (2.0 destination / 1.0 rally).
  The facts' Shipyards row is gone (the section header says it).
- **No route cap**: `MAX_ROUTE_STOPS` removed (`economy.js`, `trade.js` `routeProblem`, trade map `tradeNext`, tutorial); a route
  still can't visit a world twice, so it's bounded by the map. Test: a 14-world chain of Ann's worlds is a valid route.
- **Trade map** (`renderTradeMap`): worlds that **want** the selected resource glow orange (filled translucent disc, class `wants`,
  drawn under every world); makers are no longer marked; worlds you can add next have a **solid gold ring and a +** (`nextok`,
  `nextplus`); a **rarity mark** up-left of each world for what it makes: grey dot common, blue diamond uncommon, gold star rare
  (`.rar`, `starPath`; since 12 Dec 2026 ring / triangle / star, below); key line explains all three. Side panel texts say "glow orange". Patch notes Trade lines and a Shipyards line;
  tutorial Trade page. Not checked in a browser (no headless browser can be installed here).

**Trade screen: an overview behind the Trade button, clearer rarity marks, matches shown on a route (owner, 12 Dec 2026, with
screenshots: "the trade button at the top just takes the player to the same screen as the plan a trade route button they should
be different also the common resource symbol and uncommon resource symbol are too similar. can you show matching resources on a
trade route")**, **live 12 Dec 2026** (owner: "make both live"). Page only (`galaxy/app.js`, `index.html`); nothing asked. (His fourth point, an Economy
button, went to another thread.)
- **Trade button = overview**: the top button always opens `openTradeMap(null)` (before: straight into planning the selected world's
  route, the same screen as its panel's Plan button). Title "Trade" vs "Plan the trade route from X" (`trade-title`). Overview side
  panel: your totals, a table of every world with a route or merchant shipyard (stops, matches with + cr a hold, what a trip nets and
  how long it takes, Change / Plan route), Trips out (soonest 10, net, back in a countdown), the resources table; your routes drawn
  bright gold. Clicking a world there only focuses it; your own world's card has **Plan its route** (it used to jump into planning).
- **Rarity marks**: common a hollow grey ring, uncommon a blue triangle (`triPath`), rare the gold star (was grey dot / blue diamond,
  which looked alike at map size); key icons 15 px.
- **Matches on a route** (`draftMatches`, same rule as `quoteTrip`): in the stop list each resource that matches is ticked and lit
  green (`.res-chip.match`), the rest dimmed; a "Matching resources" list (maker → wanter, + cr each, total a hold) above the trip
  quote (replaces the old "Trade goods" line); green curved arrows on the map from maker to wanter (`matchArrow`, marker `tm-arrow`).
- Tutorial Trade page and the Version 3.0 Trade line reworded. Checked in jsdom (no browser here: Chrome can't be installed) with
  a 6-world route: overview, focus, Plan its route, 2 matches, 2 arrows, 6 ticked chips, no page errors. `npm test` passes.

**Trade screen, second round: Create a route, green Add and red Remove marks, no arrows, every match ticked (owner, 12 Dec
2026: "instead of plan a route it should be create a route, adding planets to a route should be a green circle with add next to
it clicking on a planet to remove should have a red circle with remove written next to it, remove the green lines that connect the
planets it gets cluttered and hard to read. if 2 planets make nitrogen and they are matched they should both be green… a player can
easily tell what still needs matching that way by ticking all resources")**, **live 12 Dec 2026** (owner: "very happy thankyou make it live"). Page only (`galaxy/app.js`,
`index.html`); nothing asked.
- **Create**: "Plan a route / Plan route / Plan its route" → "Create…"; the planner's title is "Create the trade route from X", or
  "Change the trade route from X" when one is saved; merchant shipyard toast, tutorial and patch notes say create.
- **Add / Remove marks** (`renderTradeMap`): worlds you can add next get a green ring (`.tadd`) and the word Add (`.taddt`); the last
  stop (a click there takes it off, as before) a red ring (`.trm`) and Remove (`.trmt`). The gold ring and + are gone.
- **No match arrows**: `matchArrow`, the `tm-arrow` marker and `.match` CSS removed; the Matching resources list stays.
- **Every match ticked**: in the stop list a maker's chip is ticked if any world on the route wants that resource (`made` no longer
  only the one maker the trip counts it from), so two worlds making the same matched resource are both green.
- Checked in jsdom (6-world route; a copy with two Water ice makers ticks both; Remove then Add work; no page errors). `npm test`.

**One speed everywhere: galaxy map speed = battle speed (owner, 11 Dec 2026, after asking why his one-thruster merchant took 2.2
days: "currently 22 is max speed for ships but they go 33 in battle can we make them that much faster on the galaxy map too making
it equal everywhere and more simple, this would help ships maneuver better on the galaxy map(hopefully not mess up admiral ai) and
buff trade")**, **live 11 Dec 2026** (owner: "make both live", with the simpler trade below and the other task's citizens changes; pushed to `main` together from `v3-dev`). Nothing asked (his words were exact). Changes the 2.0 decision "travel ÷3" by his own
word: every fleet and merchant trip is now **1.5× as fast** as before. Merchants always moved by the same rule as warships
(`laneSpeed(travelSpeed(speed))`, slowest design); his ship was slow because one thruster gives the floor speed (2.5, now 3.75).
- **Code**: `blocks.js` `mobility` and `moveStats` return `travel` = the battle speed (× `BATTLE_SPEED_MULT` 1.5: 3.75–33); turn
  rate and agility still from the raw speed, so battles are identical (sim untouched). `rules.js` `LANE_REF_SPEED` 7.7 → **11.55**
  (× 1.5), so lane speed stays ∝ speed^0.485 and every fleet is exactly 1.5× faster on lanes and in normal space (a reference
  destroyer is still 10× faster on a lane). `upgradeWorld` already recomputes every design's map speed on load, so the running
  game's fleets speed up at the deploy (legs already in flight keep their times). `FLAGSHIP_SPEED` 14 kept (it's thrust ÷ mass × 30,
  as before), so ready-made flagships are the same ships. Designer: Top speed shows one number "· battle and map", Thruster
  tooltip "45 × thrust ÷ mass, max 33". Trade screen's sample merchant speed 11 → 16.5. Patch notes Ships line rewritten.
- **Admirals** (`/tmp`-style `trsim/war.mjs`: 4 bots × 15 worlds, stand-in battles, 5 days, seeds 1–7, before → after):
  player-vs-player battles 173 → 308 (fleets meet sooner), within 1.5 : 1 31% → 43%, over 3 : 1 26% → 25%, median of medians
  ~1.93 → ~1.64; nobody knocked out either way; world-rule time ~4.7 → ~8 s per 5 game days (more events). The planner's time
  numbers (24 h threat window, 3 h hold, `PLAN_HOUR`) are unchanged, so more worlds fall within a day's reach.
- **Trade again** (`trsim/run.mjs`, 1,100 cr a hold, 6-world route, seed 1; 100,000 cr once, back by day 1 / 3 / 5 / 10): domes
  0.07 / 0.5 / 1.2 / 3.6M; 1-thruster merchants (trip 69 → 46 h) 0 / 0.3 / 0.86 / 2.27M; 10-thruster (30 → 20 h) 0.03 / 0.52 /
  1.02 / 2.25M. All reinvested, income at day 7: domes ~7.9M cr/h, 1-thruster trade ~0.36M, 10-thruster ~4.3M (was 1.1M). A
  10-thruster merchant shipyard pays for itself ~29 h after it's built (first trip home at 20 h). Earlier the owner was offered
  4× faster trade trips (first pay the same day); he chose this instead.
- **Max-speed traders** (owner, same day: "trade should win as it can be stopped by piracy try max speed traders instead… and see if
  they win before we buff further"; nothing changed in the code): a one-hold hauler reaches 33 with **17 thrusters** (2,380 cr, yard
  7,140; 10 thrusters = 20.5; 1 mega + 7 thrusters costs the same). Same route (1,100 cr a hold), all reinvested, income an hour at day
  1 / 3 / 5 / 7 / 10: domes 6.5k / 105k / 0.94M / 7.9M / 191M; 10-thruster 4.8k / 89k / 0.79M / 6.6M / 153M; **17-thruster 8.1k /
  123k / 1.2M / 11.2M / 314M** (ahead of domes from day 1, ~1.6× by day 10). 100,000 once: speed barely matters (each yard sends one
  ship every 90 min whatever its speed; speed only shortens the wait for the first return). Poor routes lose: 400 cr a hold, day 8
  0.8M vs domes 21.7M. Told the owner no further buff is needed while players have a good route (median best 5-world route on a 14 ×
  15 map pays 2,300 a hold).
- Tests: `tools/test-world.mjs` lane-speed checks use the 11.55 reference; the turn-back test uses a 6-hour trip (hops are now
  shorter than the 3-hour hold). `npm test` passes. No battle code changed (bench not needed).

**Simpler trade: one resource made, three wanted; who wants it on the trade map (owner, 11 Dec 2026: compare "a bare-bones
merchant ship… reinvesting all money into merchant ships" with "a player who builds only housing domes"; bug "one rare resource
is wanted by only 1 planet" (screenshot: Exotic crystals 3 make / 1 want); "each planet makes ONE resource and wants 3: 1 common, 1
uncommon, 1 rare… 2 rare, 4 uncommon and 8 common… for every 14 planets 2 make rare, 4 make uncommon and 8 make common"; "clicking
on a planet that makes something should show all the planets that want that resource")**, **live 11 Dec 2026** (owner: "make both live"). Replaces the
9 Dec rules "one common + one uncommon want, 60% a rare" and "rare makers max(1, round(N/40)) + 0–1" for new games (owner's yes to
the plan below: "Yes, set them up"). Running games keep their resources.
- **Comparison first** (`/tmp`-style `trsim/run.mjs`: real world code, 3 players, research removed, each holding home + its 5
  nearest worlds, trader's route = chain of his worlds closest to 900 cr a hold like the owner's screenshot; ship = hub + one cargo
  unit + 1 thruster (2,060 cr, map speed 2.5, his ship) or 10 thrusters (2,240 cr, 13.7); domes bought at home): 100,000 cr once,
  earned back by day 3 / 5 / 10: domes 0.5M / 1.2M / 3.6M, 1-thruster merchants 0.01M / 0.5M / 1.6M (trips 62–69 h), 10-thruster
  0.3M / 0.7M / 1.75M (27–30 h). Everything reinvested, income at day 7: domes ~8M cr/h (200,000+ domes), 1-thruster trade
  0.08–0.11M/h, 10-thruster 0.7–0.9M/h. Told the owner: trade is underpowered (nothing until the first trip is home; a merchant
  shipyard's 600 cr/h for 6,180 vs a full dome's 200 cr/h for 820; merchants unlock 16 h after domes) and **domes compound with no
  limit** (5M domes by day 10); trade levers offered later, nothing changed there yet.
- **Resources** (`trade.js` `RESOURCES`, owner chose the names): common Water ice, Iron ore, Silicates, Grain, Hydrocarbons,
  **Nitrogen, Salt, Aluminium**; uncommon Copper, Rare earths, Spices, Medical gel; rare **Helium-3, Antimatter**. Exotic crystals
  retired (`RETIRED`, still in `RESOURCE` so older galaxies read; `resourcesIn(world)` lists today's plus retired ones a galaxy
  uses, for the Trade screen's table). Values unchanged (100 / 200 / 400).
- **`setupTrade`**: makers: each resource made by N ÷ 14 worlds (leftover round a shuffled list), handed out rare → uncommon →
  common, each new maker as far from the others making it as it can be (+ noise 0–60), rares never on home worlds, home worlds
  take commons first; every world makes exactly one. Wants: per tier every world wants one it doesn't make; worlds making one of
  the two rares want the other; the rest greedy by distance to the nearest maker ÷ 120 + noise 0–0.8 with a cap of
  floor(N ÷ resources in the tier); left-overs take the least wanted; then evened out (move a world from the most to the least
  wanted while they differ by 2+). Measured (2 / 4 / 6 / 14 players): every resource made by N/14 ± 1, wanted within ±2 of the
  others of its tier (14 × 15: commons 26–27, uncommons 53–54, rares 106–107). Best route pay (`trsim/pay.mjs`, 14 × 15, every 5th
  world, 3 seeds, per hold p10 / median / p90): 3 worlds 100 / 300 / 500 → 100 / 500 / 1,300; **5 worlds 600 / 1,000 / 1,500 →
  1,500 / 2,300 / 2,700** (every world now wants a rare, and rares are made 3× as often): trade pays about twice as much on good
  routes. Late players' worlds (`addLatePlayer`) already make one and want three.
- **Trade map** (`galaxy/app.js`): clicking any world sets the highlighted resource to what it makes (green rings makers, orange
  dashed rings wanters, other worlds faded to 40%); its side panel (now for your own worlds too) adds "N worlds want X" and the 8
  nearest by hyperlane jumps (`wantersText`, buttons focus that world, "can't call" where your merchants can't go). Key line under
  the map says so. Tutorial Trade page and the patch notes Trade line reworded.
- Tests: `tools/test-world.mjs` resources (2 / 4 / 8 resources by tier; one make, one want per tier, never its own; homes make a
  common; 2 / 4 / 6 / 14 players: makers N/14 ± 1, wants within 2). `npm test` passes. No battle code changed (bench not needed).
  Not checked in a browser here (no headless browser in this environment).

**Trade balance: every resource wanted; merchant shipyards 1 ship at 3×; cloning vats 1 citizen; robbed vats 1 free per 10
(owner, 9 Dec 2026: "i think its time to balance trade, firstly the last game i played no planet wanted common resources making
planets that made common resources useless. also we should balance how much merchant shipyard cargo holds and cloning vats cloning
vats should make 1 pop at each world(the minimum for the earliest possible affordability for players) make and cost. firstly merchant
shipyards should make alot of money but can be countered by pirates. pirates can make 1 ship for a ship price so that should be enough
to take down a merchant fleet merchant fleets should be able to counter by making more heavily armed ships on their fleet but that would
make it almost not profitable hopefully finding the perfect balance in the middle(you can change how much merchant shipyards cost maybe
10* ship price won't work maybe 1 ship at a time at 5 times cost? maybe pirates should cost less? )")**, **live 9 Dec 2026** (owner: "nice! make it live"; numbers apply to the running game at once, the new wants only to new games).
Measured first, then asked (AskUserQuestion): merchant shipyard = **"1 ship, 3x price"** (offered: 1 ship 5× (recommended) / keep 5
ships 10×); pirate price = **"Ship's price"** (kept; offered half); pay = **"About 11 hours"** payback for an unarmed hauler on a good
route (offered ~6 h / ~20 h); robbed vats = **his own words: "1 free vat for every 10 vats kept track over multiple raids so 9 vats one
raid and 3 the other gets 1 free vat with some excess"** (offered: same credit value, 1 per 27 / keep 1 per unit / credits). Supersedes
the trade numbers and the 1-free-vat-per-vat rule in the trade and piracy entries below.
- **Wants** (`setupTrade` in `trade.js`, new games only): every world wants **one common and one uncommon** resource it doesn't make, and
  `RARE_WANT_SHARE` 60% of worlds one rare: in each tier the one whose nearest maker is furthest (distance ÷ 120 + noise 0–0.8). Rare
  makers per resource `max(1, round(N / 40))` + 0–1 (was 1–2 whatever the map); floors grow too (commons ≥ max(4, N/12), uncommons ≥
  max(3, N/20)). Late players' worlds want ore, copper, he3. Before (`/tmp`-style `tr/wants.mjs`, 3 seeds): 14 × 15 map (213 worlds)
  each common wanted by 0–9 worlds, 12–110 worlds made only things nobody wanted, rares made by 1–2 worlds in the galaxy; now commons
  wanted by 28–62 each, rares made by 5–6 and wanted by 34–51, **0 worlds whose goods nobody wants** (4 × 7: 0–2).
- **Numbers** (`economy.js`): `MERCHANT_SHIPS` 5 → **1**; **`MERCHANT_YARD_MULT` 3**, `merchantYardPrice(design)` (was `shipyardPrice`,
  10×; `buildMerchantYard`, `quoteMerchantYard`, galaxy yard dialog, Merchant Designer); `TRADE_BASE` 60 → **100**, `RESOURCE_VALUE`
  40 / 100 / 300 → **100 / 200 / 400**; `CLONES_PER_VAT` 10 → **1**; new **`VATS_PER_FREE_VAT` 10**. `blocks.js`: Cloning vats 50 → **5 cr
  a block (500 a unit)**; Cargo hold kept at 2,000 a unit (a one-hold hauler, 2,285 cr, costs about a pirate destroyer). Payback
  (`tr/payback.mjs`: best route from every 5th world, 3 seeds; hauler yard 6,855 cr): 14 × 15 map, best 5-world route per hold p10 /
  median / p90 600 / 1,000 / 1,500 → **17 / 10.3 / 6.9 h**; best 3-world route 100 / 300 / 500 → 103 / 34 / 21 h (4 × 7 maps: 5-world
  12.9 / 6.9 / 4.1 h). A vat ship (785 cr, yard 2,355) on a 5-world route makes 5 citizens a trip: ~30 h to pay back like a vat building.
- **Armed traders vs a pirate-only player, measured 10 Dec 2026, nothing changed** (owner: "try a test game one player that only
  trades with a armed traders versus one player that only pirates at what cost percentage of a trade ship weapons compared to cargo
  does the pirate player die out. Leave out cloning vats"; `/tmp`-style `pirsim/`: 2 players, 15 worlds each, the trader holds the
  best 5-world route from home (1,000–1,400 cr a hold), 4 merchant yards of a hand-built 2-hold trader (guns on the top, bottom and
  nose edges; short = cannon/laser/PD, long = missiles/laser/PD; Front line or Artillery; thruster columns grow with length so
  speed stays ~8–12), weapons 0–600% of the cargo's 4,000 cr; the pirate tops one fleet back up to m × the departing guns (m 1 /
  1.5 / 2 / 3) of generated cruisers / battleships / titans before every departure; 24 h = 15 departures, real battles, 3 maps;
  his best strategy taken): **the pirate never died out**: robbed 100% at every share; best pirate net per day (trade worth
  ~140k a day) short-range traders 50% 140k, 100% 135k, 200% 127k, 300% 112k, 400% 73k, 600% 34k (fleet 287k, pays back in ~8.5
  days); long-range traders 106k at 600% (missiles are shot down by the pirates' PD); fastest pirate payback 1.4 h at 50% → 35–200 h
  at 600%. Why: the pirate fleet is kept and reused every 90 min (he only pays for losses) and brings 2–3× the guns, while each
  departure is only that hour's 4 ships; generated battleships/titans sit back on Artillery with plasma and missiles out of reach
  of short guns. Unarmed traders: lost everything to any pirate. Levers offered to the owner (not built).
- **Loot** (`pirates.js`): `lootVats(pl, units)`: robbed vat units go into `player.vatLoot` (new field, absent = 0; rounded to 0.001);
  every 10 make one `freeVats` and the rest carries over (9 then 3 → 1 free, 2 left). Log/last text: "N cloning vat unit(s) taken",
  "(K free cloning vats; X of 10 toward the next)". Pirates screen says the rule and the tally.
- **Pirates vs merchants, measured** (`tr/duel1.mjs`, `tr/duel2.mjs`: real ambushes through `runWorld`, merchants = generated warship +
  a cargo unit underneath, pirates generated frigates / destroyers / cruisers, 3–4 seeds): unarmed merchants lose to **any** armed pirate
  (1 pirate destroyer beats 5 unarmed haulers, losing nothing); against armed merchants pirates win with ~1.1× the value of the
  merchants' **weapons** (losing a quarter to half) and cleanly at ~1.5×, whatever pirate hull. E.g. 3 haulers + 1 cruiser-armed escort
  (weapons 3,592): 3 pirate frigates win 2/4 (lose 58%), 4 win 4/4 (19%); 2 pirate destroyers 1/4, 3 destroyers 4/4 (0%). So at 3× a
  merchant pays ~3 cr of shipyard per credit of guns it sails with, a pirate ~1.1–1.5 once (told the owner as "about 3 more trips of
  profit for each robbery more the pirate needs to break even" at 5×; 3× is cheaper to arm).
- Page: Trade panel button tooltip, yard dialog ("costs 3× the ship… makes one every 90 min"), toast, Merchant Designer price and hint,
  Cloning vats tooltip ("1 citizen"), Pirates screen hint; tutorial Trade and Pirates pages (wants, 3×, its ship, sail together, guns,
  1 free vat per 10); patch notes: the two Trade lines and the second Piracy line rewritten (numbers, no more "placeholders").
- Tests: `tools/test-world.mjs` resources (one common + one uncommon + ≤ 1 rare per world; 14 × 15 map: every resource wanted by ≥ 1 in
  20 worlds, rares made by 3–8, no world whose goods nobody wants); merchant yard = 3× its ship; vats' citizens ignore housing (a crowd
  that 30 h of domes won't house); piracy: 1 vat unit → tally 1 and no free vat, 9 + 3 → 1 free and 2 over, 25 more → 2 more and 7 over,
  20 units → 2 free vats bought free and the third paid; the fast-merchant escape test builds 5 runner yards (1 ship each now).
  `npm test` passes. No battle code changed (bench not needed). Checked in headless Chrome: `dist/galaxy.html` (Tutorial, Pirates, Trade:
  no page errors) and the replay pages. Replays sent: "Pirates BEFORE - one armed merchant shipyard sends 5 ships" (old rules, 5
  destroyer-armed haulers vs 2 pirate destroyers: merchants hold, 32 s), "Pirates AFTER - one armed merchant shipyard sends 1 ship" (same
  yard, same pirates: robbed, 35 s), "Pirates AFTER - 3 haulers and an armed escort fight them off" (99 s) and "… robbed" (seed 2, 114 s).

**14 players, 15 worlds each (owner, 9 Dec 2026: "can you expand the galaxy to 15 worlds per player by default and 14 players in the
game i was going to upgrade to pro railway would that give a smoother playing experience?")**, **live 9 Dec 2026** (owner, after
seeing both plans' limits: "so this wouldn't help? and make it live"; new games only). `rules.js`
`MAX_PLAYERS` 10 → **14**, `DEFAULT_PLANETS_PER_PLAYER` 7 → **15**; `/admin`: players 1–14, bots 0–13, worlds per seat 3–20 (default 15;
`setup.mjs` clamp 14 → 20); default colours from `CHOOSABLE_COLORS` (18) instead of `PLAYER_COLORS` (10, so seats 11–14 would have
repeated colours) in `createWorld` and the hot-seat new-game list. Only new games (map generation). Late joins still up to 18
(`MAX_SEATS`). Tests: `test-world` now builds its worlds at 7 a player (`createResearchWorld` wrapper; they were written on those maps);
the generation test covers 2–14 players at 15 each; `test-server` 2 + 13 bots refused. Patch notes Galaxy line.
- **Measured** (`/tmp`-style `big.mjs`: all bots, stand-in battles, seed 7, 5 game days): 4 × 7 = 31 worlds, 56 lanes: 102 battles,
  world rules 0.2 → 1.4 s a game day, world JSON 235 KB at day 5. **14 × 15 = 213 worlds, 375 lanes, radius 692 (was ~264)**: 510
  battles (5×), militia gone by day 5, 158k ships, 240 admirals, world rules 0.5 / 1.4 / 9 / 26 / 37.5 s per game day (war planner over
  3× the worlds), world JSON 892 KB (sent as deltas). Battles stay the server's cost: **the server fights one battle at a time in one
  worker thread** (`fight()` in `game.mjs`), so every event waits while a big battle runs (2.0's Xanarvex III took 40 min).
- **Railway Pro (told the owner)**: per-second prices are the same on every plan; Pro raises the per-service ceiling (Hobby already allows
  48 vCPU / 48 GB, more than one battle thread can use) and adds longer log history; the game uses 1 core for battles and ~3.3 GB at
  worst, so Pro alone wouldn't make it smoother. What would: fighting several battles at once in parallel workers (built and live the same day: "Battles fought ahead in parallel" below).

**Battles fought ahead in parallel (owner, 9 Dec 2026, after being told Railway Pro wouldn't help: "if the world pauses as a
battle is fought only 1 battle can be fought at a time anyway?", then "yes build it and make it live")**, **live 9 Dec 2026**.
Server only (`server/game.mjs`, "Battles fought ahead"); the world rules, sim and results are unchanged. Before, `catchUp` fought
each battle in a worker and waited, so every later event and every player order waited behind it. Now while it waits for a
battle, `lookAhead(ev, plan, key)` runs a `structuredClone` of `{ world, ev, plan }` on (that battle given `guessBattle`, a
stand-in: the side worth most wins) through events due up to `gameNow() + speed × AHEAD_MS` (3 min real; at most
`AHEAD_EVENTS` 400 events, 3 × workers battles) and starts the battles it reaches in spare workers (`startJob`; jobs in
`this.jobs` by `battleKey(B)` = sha1 of the whole scenario the worker gets); repeated every `AHEAD_EVERY` 15 s while the battle
runs; jobs the copy no longer reaches are stopped (`dropJob`). `fight(B, ev, plan)` uses a job with the same key (finished or
still running, its progress shown), else starts one. **The sim depends only on the scenario, so an identical key gives exactly
the same result and replay; anything that changed it (the earlier battle ended differently, a player's order) means a new key
and the battle is fought again.** Workers: `LSB_BATTLE_WORKERS` extra, default CPUs − 1 clamped to 1–4 (`availableParallelism`);
`AHEAD_SHIPS` 16,000 ships in all across extra workers (memory: a 20,000-ship battle can take ~3 GB). `dropAhead()` on shutdown
and when the game is replaced. `/admin` game line: "N of M battles fought ahead used · K extra workers" (`game.ahead`
{ started, used, wasted, workers }). Patch notes Galaxy line. `docs/SERVER.md` lists the variable.
- **Measured** (`tools/test-ahead.mjs`: 6 bots, 5 worlds each, real battles, 30 game hours by `jump`, here 2 CPUs): 31 battles,
  35 fought ahead, 28 used, 7 wasted; the world JSON and every replay byte for byte the same as one at a time (replay meta's
  `computeMs` aside). With 400,000 starting credits (bigger battles), 24 h, 1 spare worker: 17 battles, 22.5 → 18.1 s. Gains
  grow with more CPUs (Railway) and when many battles are due together (the 14 × 15 galaxy: ~5× the battles).
- Test in `npm test` (`tools/test-ahead.mjs`: nothing ahead with 0 workers, some used, same world, same replays, no failures).

**Giant battles twice as fast (owner, 10 Dec 2026: asked whether several CPUs could work on one battle, then sent the
replay of b547 "Battle of Tarophe": "this battle took a long time to compute")**, **live 10 Dec 2026** (owner: "great! make it live"). Not multi-CPU (told
him: a rebuild of the sim's core for maybe 2–3×); profiled instead. Tarophe: 20,790 "lasers" frigates + admiral vs 10,194
"cannons" frigates + admiral, 394 s, server compute 1,101 s (18.4 min). Rebuilt from the replay (`/tmp`-style `prof/rebuild.mjs`:
meta designs, ship start positions, flag on the flagships; seed 1): old code 1,125 s here, survivors 6,437/1,432 (real 6,444/1,372).
Two causes, both fixed in `battle.js`:
- **Ships outside the lookup grid**: the grids were always ±6,144 blocks; 21,531 of the 30,985 ships started beyond that (the
  fleets were 21,000 blocks wide), so they were all clamped into the grid's edge cells and every `refreshNear` / query near the
  edge looked through thousands of entities (`refreshNear` 48% of the approach). Now `gridHalfFor(reach)` (`GRID_HALF` 6144,
  `GRID_SPARE` 2,000, steps of 2,048, `GRID_MAX` 40,960) sizes `grid`, `mgrid`, `fgrid` and the team grids from the furthest
  start (`this.gridHalf`); battles within ±4,144 keep 6,144, so they are identical. Approach 250 → ~100 ms a tick.
- **`sweep` walked the segment's whole bounding box** (~120 cells for a diagonal 340-block laser instead of ~22) and never
  stopped early; mid-fight 50% of the time was `fireLaser` → `sweep`. Now a DDA over the cells the segment crosses, nearest
  first, stopping once a cell starts beyond the best hit: exact (an entity is stored in every cell its circle + margin overlaps,
  so a hit lies in a crossed cell at or after its entry). Bench 1,000 vs 1,000 identical shot for shot, raycasts 1.79M → 0.83M.
- **Measured**: Tarophe 1,125 → **567 s** (9.5 min); survivors 6,426/1,307 with the new grid (a wide battle's outcome shifts
  slightly because neighbour order changes; the sweep change alone changes nothing). What's left (ticks 2,900–3,000, 210 ms a
  tick): collide 17%, refreshNear 13%, GC 10%, sweep 7%, spacing 7%, fire 6%: no single hot spot. Patch notes Battles line.
  Test in `tools/test-designer.mjs` (a small battle keeps ±6,144, ships starting 11,000 out get ±14,336).

**Admiral level bonuses; strategic worlds (owner, 9 Dec 2026: "to make admiral levels matter more when admirals are created they
should have 0% buffs to their fleet and planet but after that each level should give 5% ship damage 5 % health and 5% planet income so
if they start at level 1 that should be 0% then at level 4 15% to everything etc. admirals only give their own fleet the buff if several
admirals are in a fight together they each only give their own fleets their buff ships back at their home planet do not get the buff. My
friend wanted strategic planets to fight over. some planets already have extra hyperlanes or rare resources but I want now some planets to
give admirals created there buffs like extra percentage damage to ships or health or income or whatever is easiest/sounds good")**,
**live 9 Dec 2026** (owner: "great work make it live!"; level bonuses apply to admirals in the running game at once, strategic worlds
only to new games). Nothing asked first (his numbers were exact; the strategic worlds' kinds and sizes were left to me). My defaults,
told to him: "planet income" = the tax his **home world** pays its holder (not royalties), whether he is home or away, while he is that
holder's active admiral there; "health" = every block's hit points, his ships' shield pools and refills, and the fighters his ships
launch; "damage" = every weapon of his ships (shells, missiles, lasers, plasma, PD incl. vs missiles and fighters, flak, rift, fighters'
guns); "his own fleet" = his ship, the ships flying with him and his ships parked with him, **only in a battle his ship is in**; defences
never; strategic worlds: three kinds, **Precursor forge +10% ship damage, Ancient drydock +10% ship health, Imperial mint +20% income**
(income doubled because 10% of one world's tax is small next to a fleet), for the admiral whose home it is (raised there, also a new
holder's admiral and a returning one), for good, added to his level's; ~15% of non-spawn worlds; new games only.
- **Numbers** (`src/shared/flagship.js`): `ADMIRAL_LEVEL_BONUS` 0.05, `levelBonus(level)` = 0.05 × (level − 1), `BOONS` { forge, drydock,
  mint } ({ name, stat dmg | hp | income, add, color, what, blurb }), `BOON_KEYS`, `admiralBonusFor(level, boon)` → { dmg, hp, income }
  (rounded to 0.001).
- **World** (`src/world/admiralBonus.js`, imports nothing from world.js so `citizens.js` can use it): `admiralBonus(world, A)`, `taxMults`
  (planet → 1 + income bonus for each active admiral at home with its holder), `taxMultAt`. `citizenRates` multiplies the holder's tax by it
  and `worldTax` (so `worldIncome`, the panels, standings, balance data) includes it; royalties unchanged; the 2.0 fixed-income path has no
  bonus (no admirals there). `world.js`: `applyAdmiralBonuses(world, groups)` (called in `planEvent` after pirates are added): admirals
  whose flagship group is in the battle → their non-fixed groups with that `adm` get `dmgK` / `hpK` = 1 + bonus (only when > 0); `admiralPower`
  = √((1 + dmg)(1 + hp)) (Lanchester: strength ∝ damage × health); the war planner multiplies admirals' values by it (`warPicture`: his ship,
  his parked ships (garrison stacks with his `adm` where he is parked), his fleet coming; `warPlan`'s own V), so it still aims for its
  fair fights. **`setupBoons`** (from `createWorld`, own seeded rng `hash32(seed × 7919 + 77)`, `BOON_SHARE` 0.15): candidates = non-spawn
  worlds ≥ 2 hyperlane hops from every spawn point (else all non-spawn), want = max(3, round(non-spawn × 0.15)), sorted by (2nd-nearest −
  nearest spawn, in hops) + random 0–1.5 (contested ground first), no two next to each other (second pass allows it on small maps), kinds
  dealt round a shuffled list so each appears; `P.boon` = key. No `upgradeWorld` change; older saves have no boons.
- **Sim** (`battle.js`): ship spec `dmgK`, `hpK` → entity fields `dmgK`, `hpK` (declared in `makeEntity`, default 1); `spawnShip` block hp ×
  hpK, shield `shieldMax`/`shieldRegen` × hpK (also in `shieldLost`), `addFighter` hp × its ship's hpK; damage × dmgK at the source:
  `fire()` shells/missiles/plasma `P.dmg` (budget weapons get a bigger budget, so they burn through more blocks), `fireAtFighter`, laser
  budget and its fighter burn, PD (ship bursts, `missileDamage`, fighters), `flakBurst` (`kOf(owner)`), rift projectiles and swirl hits,
  fighters' guns (`kOf(Fi.own)`), plasma vs horrors. `kOf(id)` = a ship's dmgK, else 1. Horror pods/bursts, cook-offs, generator blasts
  unchanged. `battleSetup.js` copies `dmgK`/`hpK` from groups to ship specs. **Bench 1,000 vs 1,000 identical shot for shot** (143:81, 244 s,
  4.30 MB; 15.8 vs 15.8 s compute) and to origin/v3-dev.
- **Page**: admiral panel **Bonuses** row ("+15% ship damage · +15% ship health · +15% income", "none yet" at level 1, "(incl. Precursor
  forge)", what goes where, next level's +5%), hint sentence; world panel **Strategic** row (coloured ◆ name, what the admiral raised there
  gets); map: a glowing ◆ in the boon's colour up-left of the world; tooltip line; legend "Strategic world: admiral bonus". Tutorial
  "Admirals lead your fleets" two lines (numbers from `flagship.js`). Patch notes: Admirals levels line rewritten (was "Fleet bonuses for
  levels are coming later"), new Galaxy strategic worlds line. Nothing says admirals look for fair fights. Checked in headless Chrome on
  `dist/galaxy.html` (1300×850 and 412×915, level-4 admiral and a forge world: no page errors).
- **Measured** (`/tmp`-style `adm/str2.mjs`: `makeScenario` 250 a side, seeds 1–6, the bonus on each side in turn = 12 battles each, 15-min
  limit; value left at the end): +0% the bonus side ahead 6/12, both lose 83%; **+5% 9/12** (lost 80% vs 88%); **+10% 12/12** (72 vs 87%);
  **+15% (level 4) 12/12** (65 vs 84%, median exchange 1.28); +25% 12/12 (57 vs 82%). So in an even fight a level-3 admiral already wins
  every time; the planner counts him √((1.1)(1.1)) = 1.1× as strong, so the fights it arranges stay about as even. Replays sent: "Admiral
  level 4 BEFORE - no bonus" (`makeScenario` 200 a side seed 5: level-1 side wins, 10 v 24 armed left, 292 s) and "AFTER - +15% damage and
  health" (same fleets: the admiral's side wins, 32 v 14, 196 s).
- Tests: `tools/test-designer.mjs` "admiral bonuses" (every block × 1.15, none without; +50% damage deals 1.50 / 1.49 / 1.50× on a
  heavy-armour slab from a generated frigate / destroyer / cruiser; +15% fleets end ahead on either side); `tools/test-world.mjs` "3.0:
  admiral bonuses and strategic worlds" (levels 1 / 2 / 4, boons add; boons for 2/4/6/10 players: count, every kind, never at or next to a
  spawn point, same seed same boons, galaxy unchanged; `applyAdmiralBonuses`: his ship/fleet/parked ships +15%, another admiral's waiting
  ships, defences, unled ships and a level-1 admiral's nothing; 30 h of stand-in battles: every battle with him tagged, nobody else, never
  without him; income: home tax 2,000 → 2,300 at level 4, royalties unchanged, none at level 1 or when inactive, a mint adds 20%;
  save/load).

*(History: the scoring below was rebuilt as the war council, 13 Dec 2026, above; the owner's answers here (1.5 : 1, both, obey with the AI picking the timing, secret, map-only, defender's edge) still hold.)*

**Admirals plan fair fights: the war planner (live 8 Dec 2026 with the second round below; owner, 8 Dec 2026: "for this game to be good i want players who are time poor to be
able to log in once a day or maybe even less for 1 or 2 minutes and to be at no disadvantage to players who log in all the time. this
is specifically relevant with the combat system, firstly players want even battles even battles are more exciting. players want to be
able to control their fleets(this is where we need uncontrolled ai admiral fleets to be just as strong as controlled ai admiral fleets)
so I'm thinking the admiral ai's need to be very smart they need to look ahead and coordinate with enemy admirals to meet at certain
planets favoring fair fights we need this to look natural and to still take into account planets the player wants them to attack or
defend. it can be assumed most wars will be between a player with a stronger fleet power and one with a weaker power(in credit value
of course as fleet numbers doesn't matter for strength)")**, **live 8 Dec 2026**. Measured first (`/tmp`-style `fair/run.mjs`: 4
bots, stand-in battles (Lanchester square law), 5 game days): with the live brain (nearest enemy, no strength check) the median
player-vs-player battle was 3–5 : 1, only 12–23% within 1.5 : 1, a third to a half 5 : 1 or worse. Asked (AskUserQuestion): fairness
**"Loose, anything up to 1.5 : 1"** (offered ~1.2 attacker edge / dead even); the stronger side's extra power **"Both"** (offered: more
fights at once / bigger targets); attack orders **"Obey, AI picks timing"** (offered: obey at once / a preference); waiting, **his own
words: "unfair attacks can happen i don't want fleets sitting still(player 1 has 4 fleets worth 1 million player 2 has 1 fleet worth 1
million and 1 fleet worth 2 million so 1 of player 1's fleets will fight 1, 2 will gang up on the second aand the 4th one will attack and
take a planet )"** (offered: wait up to ~3 h / as long as it takes / never). So version 2's "fleets never sit and build up" stands.
- **Rule** (`warPlan` in `world.js`, "3.0: the war planner", just before `admiralRound`): an admiral with no orders or "Fight a player"
  scores every world he can reach along friendly lanes (Dijkstra like `nextHop`'s seeking: locks, peace walls, too-late sieges skipped)
  — enemy worlds, and his or his allies' worlds an enemy is coming for. Per world, credits at battle time: what stands there
  (`warPicture`: garrisons incl. defences, parked admirals' ships and flagships, siege fleets, horrors × `HORROR.worth`), fleets on their
  way that arrive in time (admirals' `aim` with an eta; others' next leg), the world's own shipyards' builds until the battle (arrival
  + hold), the holder's credits as defences (`PLAN_DEFENCE_SPEND` 1 ÷ `DEFENSE_PRICE_SHARE`; half was measured worse), and enemy
  admirals parked next door answering only as far as stays fair for them. Classes: **fair** (his side behind before he joins, within
  `PLAN_FAIR` 1.5 either way with him; + closeness to `PLAN_IDEAL` 1.15; + `PLAN_ANSWER` 0.5 to join a friend who went in counting on
  help) 3–4.5; **gang** (too weak alone, but unpinned free admirals of his side within reach could make it fair) 2.6–2.9; **take** (no
  fleet there, ≥ 1.2 : 1, or nothing there) 2.0–2.3; **gather** (home for waiting ships worth ≥ `PLAN_GATHER` 25% of his fleet, not when
  home is under attack) 1.8–2.2; **pile** (already fair without him) 1.4; **unfair** (least uneven) 1–1.5. Minus `PLAN_HOUR` 0.08 per
  hour of travel, + `PLAN_KEEP` 0.3 for his current aim, + `PLAN_ORDERED` 0.5 for a world his player ordered another admiral to attack.
  A friendly world under attack is a target but not a way through (else passing admirals got pinned there, piling on). Nothing in
  reach → `nextHop` as before (so "wait rather than wander" still applies). 2.0 rules unchanged (pinned, turn-taking, no arriving late,
  tie-break: `mayLeave`). Attack / defend / come-home orders unchanged; `admiralRoute` picks planner or `nextHop`. `PLAN_FAIR` is in
  `rules.js` (tutorial uses it). New admiral fields `aim` (world he's heading for, set in `admiralRound`, home on `sendAdmiralHome`,
  cleared by `disband`) and `why`; no `upgradeWorld` change. `admiralNextMove` (exported) = the map arrow and the panel; `admiralWaits`
  uses the same route. 0.16 ms a decision (24 admirals, 31 worlds); 8-player 5-day stand-in game 60 → 43 s of world rules.
- **Page**: admiral panel Orders "His own choice: the fairest fight he can find", new **Heading for** row with the why (`WHY_TEXT`,
  `admiralPlanText`), button "Nearest enemy" → **His own choice** (tooltip explains), enemy-world hint, panel hint; tutorial admiral
  and orders pages; patch notes Admirals line rewritten. Checked in headless Chrome on `dist/galaxy.html` with a 40 h stand-in galaxy
  (1300×850 and 412×915, no page errors).
- **Measured** (`fair/batch.sh`: 12 galaxies, 4 bots, 5 days, player-vs-player battles; value ratio bigger side : the rest): live 891
  battles, **22% within 1.5 : 1, 47% over 3 : 1**, median of medians 2.71 → now 722 battles, **40% within 1.5, 31% over 3**, median
  1.84. Owner's example as a test: exactly one to the even fight, two gang up, the fourth takes the undefended world. Why the rest are
  uneven (6 galaxies): attacks planned as fair end even 57% of the time, and when not the defender is bigger 3.6× as often (more
  defenders and defences turn up than foreseen); ~30% of battles are "no even fight in reach" attacks (his no-sitting rule), ~10% of
  those even. **Measured, not built (told the owner): letting an admiral with no fair fight wait at home (or go home) instead gives 54%
  within 1.5 and 15% over 3 (median 1.5) with fewer battles (559).** Controlled vs uncontrolled (`MICRO=1`: an always-online script for
  player 0: Come home whenever more waits at home than he leads, Attack the easiest enemy world within 3 hops at ≥ 1.5 : 1): player 0's
  share of player worlds live 28.0% → 26.1% with the script, now 29.0% → 24.2% (K/D 1.41 → 1.17, 1.02 → 0.93): that kind of micro
  already lost to the AI and loses more now; a skilled human wasn't measured.
- Tests: `tools/test-world.mjs` "3.0: the war planner" (owner's example a / b / b / c with why fair, gang, fair, take, nobody at the
  10 V fortress; an ordered attack at twice his size draws the free admiral; a 1.1 V admiral defends a world Bo attacks with V, a 5 V one
  goes elsewhere; the map arrow = the server's choice). No battle code changed (bench not needed).
- **Secret, map-only, defender's edge (owner, 8 Dec 2026, second round: "all this should be secret from the players. The players
  think they want to win the game, admirals should look/say/act like they are trying to win the game for the player but what players
  actually want is to enjoy the game which means close battles and interesting wars that's where we come in organizing the wars behind
  the scenes secretly… admirals should take into account only what is currently on the galaxy map as most human players won't be online
  to buy defences for every battle and if they do that's ok its always better for the defender to win more, defender advantage is
  important in this game, if the attacker loses everyone gets to keep playing and having fun if the defender loses that player is
  eliminated. that said players of course still need to be able to take territory to keep things interesting")**, **live 8 Dec 2026** (owner: "sounds perfect, make it
  live!"). **Keep it secret: nothing players see may say admirals look for even/fair fights.** (1) `why` values are now neutral
  (`engage` / `join` / `take` / `support` / `press` / `gather`, were fair / gang / take / pile / unfair / gather); the panel's Heading
  for row says "to engage the enemy there", "to attack with your other admirals", "to capture it while no fleet defends it", "to
  reinforce the battle there", "to press the attack", "to collect the ships waiting at home"; Orders "His own choice"; button tooltip,
  enemy-world hint, admiral hint, tutorial (no `PLAN_FAIR` import) and the patch notes Admirals line describe a commander choosing
  targets to win. `grep -i "fair fight\|fairest\|even fight\|gang up\|1.5 to 1" dist/play.html` finds nothing (comments are
  minified away; NB no fog of war, so the world and the minified code still reach every browser). (2) **No more guess at defences the
  holder could buy** (`reserve`, `PLAN_DEFENCE_SPEND` gone): only what's on the map: ships and defences there, fleets and admirals on
  their way, enemy admirals parked next door, and ships the world's own shipyards build before the battle (they come whether anyone is
  online or not). (3) **Defender's edge**: attacks aim at `PLAN_ATTACK` **0.9** attacker : defender (was 1.15), up to `PLAN_UP` =
  `PLAN_FAIR` 1.5; defending admirals aim at `PLAN_DEFEND` 1.15 defender : attacker; neighbours answering an attack count up to
  `PLAN_DEFEND`. Measured (`fair/batch.sh`, 12 galaxies, 4 bots, 5 days; new metrics: defender wins = share of player-vs-player battles
  at a player's world that the holder keeps, player worlds taken, knocked out), with bots **not buying defences** (`XN`, like players who
  aren't online): pre-planner 22% within 1.5 : 1 / 50% over 3 : 1 / median 2.87, defender wins 96%, 38 player worlds taken; first
  planner (fa6cea2) 37 / 32% / 2.0, 88%, 84; no defence guess, 1.15 39 / 30% / 1.79, 89%, 91; **now (0.9) 45 / 28% / 1.61, 88%,
  96**; 1.0: 43 / 31% / 1.8, 89%, 94; 1.0 with defend 1.3: 38 / 32%, 89%, 96; 1.0 with attacks up to 1.3: 42 / 29%, 91%, 69. With
  bots buying defences as before (an online defender): now 29% / 36% / 2.26, defender wins 94%, 45 taken (fa6cea2: 40% / 31%, 91%, 62):
  attackers no longer expect them, so online defenders win more (owner: that's ok). Nobody was knocked out in 5 days in any run.
  Stand-in battles go to the bigger side, so "defender wins" is how often the holder's side was the bigger one; in real battles a
  0.9 : 1 attack against arranged defences is close and usually the defender's. Tests: why strings updated.

**Thrusters must be on the outside (owner, 8 Dec 2026: "Thrusters are currently bugged they work even inside a ship, they should be
stackable with other thrusters but they have to be on the outside of a ship")**, **live 8 Dec 2026** (owner: "You did great again, make it live!"). Asked (AskUserQuestion) which
way the line out must go: **"Out of any side"** (offered: out the back only). Rule: a thruster or mega thruster pushes only if a straight
line left, right, up or down from it reaches the edge of the ship's grid through empty cells, destroyed blocks or other thrusters.
`outerThrust(cells, w, h, hp, mark)` in `blocks.js` (four passes over the grid, shared scratch array); sim `refit` (live blocks, so armour
shot away uncovers a thruster) and `analyzeDesign` (returns `thrOut` per cell and `thrIn`, warns "N thrusters are inside the hull…", "No
working thrusters" if none push) both use it; `merchantProblem` needs outside thrusters. Designer: red X on buried thrusters, hover says
"inside the hull…", thruster / mega tooltips say it, defence mode drops the warning. `upgradeWorld` recomputes every ship design's map speed
(`d.speed`) from its outside thrusters, so ships already built with hidden thrusters slow down at the deploy. Viewer unchanged (flames still
drawn on any thruster with open space behind it). Measured: every generated design (9 classes × 20 seeds) and every ready-made flagship
(L1–4) already has all its thrusters outside (unchanged); bench 1,000 vs 1,000 identical shot for shot (143:81, 4.30 MB), compute within
noise back to back with the old code (10.4–12.9 vs 10.5–11.2 s). Test in `tools/test-designer.mjs` (a stack of 3 at the back and one on the
top edge push, 2 buried don't, designer = sim, shooting away the armour above them makes both work). `/tmp`-style `work/tpage.mjs`: 25
generated cruisers with their thrusters swapped for armour deep inside vs 25 normal ones (same price and mass), seed 3: before both 12.0
speed, hidden side won (6 vs 2 left); after the hidden ones crawl at 3.75 (hub jets) and lose (3 vs 13 left). Patch notes Ships line.
Replays sent: "Hidden thrusters BEFORE / AFTER".

**Thruster placement decides how ships move (owner, 9 Dec 2026: "Just hypothectically what do you think about thruster positioning
affecting how ships move?"; "There is a difference between turning and moving sideways would this work aswell with the new method? Using
the option you recommended"; "Yes that sounds really good,please make this")**, **live 9 Dec 2026** (owner: "thats super cool! make it live"; applies to the running game at once, map speeds recomputed by `upgradeWorld` at the deploy). The cheap version (no rigid-body
physics): per-direction speeds and accelerations plus a turn rate each way, worked out in `refit` when blocks change, not every tick.
My defaults, told to him: a thruster pushes its **full thrust in every direction it is open to** (the 8 Dec outside rule's line out:
back → forward, nose → backwards, top/bottom → sideways); turning = torque (thrust × lever from the centre of mass) ÷ moment of inertia ×
`MOVE.turnK` **9**, and every push also swivels by `MOVE.gimbal` **0.5** (half its thrust sideways with the lever along it, so a block of
engines in the middle of the stern still turns a ship, slowly); the hub's jets give every direction at least the old no-thruster speed
(2.5 map) and every ship its old no-thruster turn; inertial dampers (`MOVE.damp` 0.5: slowing down along an axis never slower than half
the forward engines' acceleration); **galaxy map speed = forward thrust only**, so ships whose thrusters only point sideways are slower
on the map; designs with no nose thrusters (every generated ship and ready-made flagship) back off at 3.75 (was their top speed).
- **Code**: `blocks.js` `EX_BACK/FRONT/TOP/BOTTOM`, `exposure()` (4 passes; `outerThrust` on top of it), `thrustInfo(cells, w, h, hp,
  mark)` → { all, fwd, back, up, down, tp, tn, mass, I, cx, cy } (`mark` = exposure bits), `moveStats(info, w)` → { travel, maxSpeed,
  backSpeed, upSpeed, downSpeed, agility, backAg, upAg, downAg, turnP, turnN, turn }, `MOVE`. Sim (`battle.js`): `refit` fills
  **`e.mv`** (Float64Array, slots `MV_BACK UP DOWN TP TN KF KB KU KD KSTOP`); `move()` turns at `MV_TP`/`MV_TN` by direction and blends
  velocity per axis in the ship's frame (wanted velocity clamped to the four speeds, own blend factor each way, braking never slower
  than `MV_KSTOP`). **NB not ten entity fields**: with them the entity literal reached 135 properties and every ship got its own V8
  hidden class (`%HaveSameMap` false between any two ships), bench compute 14 → 30.6 s; one typed array keeps it at 1 map. `horrorBody`
  keeps horrors `min(2, turn·DT·half size)` further from moving ships (a corvette swinging round put one 2.8 blocks in). `analyzeDesign`
  returns `move`, `thrustBy`, `thrOut` = exposure bits; `upgradeWorld` sets every design's map speed from forward thrust. Viewer
  (`model.js`): per thruster its exposure bits (`thrBits`) and 4 neighbours (`thrBehind`, −x +x −y +y); `renderer.js` lights a flame
  out of each open side (outermost of a stack, or a side a lost block opened) as hard as the ship's motion in its own frame asks (track
  points a step either side: cruising and speeding up, braking/backing, sideways, and the side whose push turns it the way it turns);
  pure function of time; old replays get it. Designer: **Reverse · sideways** stat row, turn-rate and thruster tooltips. Tutorial
  designing line, patch notes Ships line.
- **Measured**: generated designs (9 classes × 20 seeds) and flagships: forward and map speed unchanged, turn new/old median 0.96–1.17
  (titans 1.17, frigates 0.96; leviathans/colossi unchanged at the floor); sideways = forward for them (their stern stacks reach the
  top/bottom edges). Test hull 30×15, 14 thrusters (`/tmp`-style `ba.mjs`): "Brick" (7×2 block mid-stern) 35 → 14°/s, reverse/sideways
  11.5 → 3.75; "Agile" (same 14 in the stern corners + 2 nose sides) 36 → 28°/s, forward 11.6 → 10.0, sideways 5.8, map 7.8 → 6.7.
  Brick vs Agile, 20 a side, 4 seeds: before brick ahead 3/4, after 3/4 (one mutual wipe-out). Mixed generated fleets (`cmp.mjs`, 150 /
  400 a side, 3 seeds): all still end by rout (one 150 a side now ends destroyed at 723 s), lengths and value left move both ways
  (219–723 s vs 262–653). Bench 1,000 vs 1,000: 15.0 s compute (old 14.0–15.8), 244 s, 144:95 (was 143:81), 4.31 MB gzip.
- Tests: `tools/test-designer.mjs` "thruster placement" (no nose/side thrusters: hub jets only backwards/sideways; nose megas: back
  16.0; top/bottom megas: sideways 15.3; side megas at the ends turn 43 vs 11°/s; designer = sim on `e.mv`). Replays sent: "Thrusters
  BEFORE / AFTER - mixed fleets", "Thrusters BEFORE / AFTER - Brick vs Agile" (blue Brick, orange Agile).

**Interdimensional horror pods and horrors (owner, 8 Dec 2026: "my players wanted demon creatures. I wanted a weapon that's good when
outnumbered by the enemy so we could combine the 2 I was thinking another 1500 cost weapon that has no attack but when it's destroyed or
the ship hub is destroyed it releases an interdimensional horror creature in an explosion of interdimensional projectiles the projectiles
damage both friendly and non friendly ships and the creature is hostile to all fleets, naturally it's immune to all interdimensional damage.
Interdimensional doomsday weapons also make 5 horrors when the projectiles explode out. to win a battle all horrors must be killed if horrors
beat all sides horrors will control the planet with the amount of survivng horrors")**, **live 8 Dec 2026** (owner: "yes shorten the research so its still 5.3 days and make it live", with the green horrors below). Asked first
(AskUserQuestion): body = **"Big fighter-like creature"** (offered: a living monster of blocks); strength = **"About 5,000 cr (cruiser
size)"** (offered 1,500 / 15,000); horror worlds = **"Sit there like militia"** (offered: also spread to neighbours); research = **"Tier 2
(plasma, flak, shield)"** (offered: after Doomsday / tier 1). My defaults, told to him: the pod is flak's size, price and hit points (10×10,
1,500 cr, 200 hp ×3 = 600); it bursts when 25 of its blocks are gone, when its ship's hub dies or the ship is destroyed, or when it is cut
off from the hub (an admiral's ship teleporting out takes its pods along); the burst is 120 green projectiles flying out every way for 5 s
at rift-projectile speed, each a rift-sized blast (150 peak, 8 blocks) that hurts every side and wrecks, flying out through its own ship's
hull and wreckage (else nearly all of it went off on the ship it burst from); "interdimensional damage" = pod and rift projectiles and rift
engine detonations; horrors hunt the nearest armed ship of any side and swat fighters in reach; nobody gets bounty for horrors or for what
they kill; a battle that ends with horrors and a side still fighting (time limit) is won by nobody: the holder keeps the world and horrors
let loose there fade back (horrors that already held it stay); research now takes 5.8 days (tier 2 grew by 10.5 h; other times not cut:
asked him); every number is a first guess except the horror's strength, which was measured.
- **Green, slow, shooting (owner, 8 Dec 2026, second round: "what's the memory usage for creatures compared to block creatures like
  ships? also they should be green because that's the colour of interdimensional energy. i was thinking they would slowly fly round
  shooting green projectiles and either look like a dragon or similar to your design but chunkier and slower")**, **live 8 Dec
  2026**. Asked (AskUserQuestion): look = **"Chunkier current design"** (offered: dragon); speed = **"About 20"** (offered 12 / 30).
  Memory measured (`/tmp/hz/mem.mjs`, 2,000 of each, heap): a horror 0.12 KB, a generated frigate 6.1 KB, a cruiser 9.8 KB; in a replay
  a horror costs what a fighter does. `HORROR` now { speed **20**, turn **1.5**, r **7**, orbit **60** (circles 60 off the hull),
  range **120**, bolt **50** blocks/s, damage 1,800 a bolt every 1 s, splash 4 } (hp 22,000 unchanged). `horrorBolt(i)` replaces
  `horrorClaw`: a led bolt at a block of the ship it circles within range, else an enemy fighter; projectile **`K_HBOLT` 11**, recorded as
  rift shot kind 8 (green orb), stops on the first fighter, ship or wreck of any side, `budgetBlast` on what it hits, explosion 11.
  Ships with no enemy ship left now fly at the horrors' middle (`this.horX/horY` from `teamStats`, `move()`; before they flew straight on
  forever: slow horrors and fast frigates ran 15-min time limits). Look: `drawHorror` a dark green hulk of broad plates, two rows of
  shell plates, three horns, four thick short tentacles, glowing veins, a green maw and six yellow-green eyes, slow breathing; palette
  green (`hrPlate` added); side colour `HORROR_COLOR` and map `HORROR_WORLD` **#3dff8f**; pod vat green in the viewer shader and the
  designer's `horrorUnit`. Old replays' claw beams (kind 5) still draw. Measured (`str.mjs`, 4 horrors vs ~20,000 cr, 4 seeds): mix 2/4
  horrors win, big ships 2/4, frigate swarms 2/4 (old: 2/4, 1/4, 0/4), 31–81 s; outnumbered demo: 6 horrors, 34–37 of 70 enemy ships
  die (old 24–46), ~2.5 s compute. Bench identical shot for shot. Patch notes Weapons/Horrors lines reworded ("slow, armoured green
  creature… shoots green bolts", "green on the map"). Replays sent: "Horror pods BEFORE / AFTER", "Horrors vs 20000 cr BEFORE / AFTER".
- **Research back to 5.3 days (owner, 8 Dec 2026: "yes shorten the research so its still 5.3 days and make it live")**, live 8 Dec
  2026: Government kept at his 16 h, every other item cut ~8.6% so `RESEARCH_HOURS` = **128**: pd 2.25, tier-1 weapons 5 each, tier 2
  (plasma, flak, shield, horror) 9.5 each, Doomsday 19.25, domes 3.25, vats 6.5, merchant 9.75, pirates 13, government 16. Test now expects
  exactly 128 h; patch notes say 2¼ h and "about 5 days". Supersedes the 10.5 h / 138.5 h numbers below.
- **A mass of tentacles and mouths; no more clipping into ships; same size at every zoom (owner, 8 Dec 2026, third round: "i'm not
  happy with how they look and they have some bugs i want them to be much more detailed they should be me a mass of tentacles and
  mouths, sometimes parts of their body move into other ships maybe make the limbs stick out less so its not as much of an issue and
  fix the collision and how they avoid ships and debris. they get a lot bigger or smaller when zooming in or out.")**, **live 8 Dec
  2026** (owner: "That looks really good! Well done make it live!", with the death burst below). No rule numbers changed (HORROR stats as before). Causes found: (1) the drawing was scaled `k = max(2, minW / 0.3)`
  with widths × `minW` again, so it was ~2× its battle body zoomed in and grew without limit zoomed out (a blob ~30× too big at
  0.15 px a block), and its tentacles reached ~19 blocks while its body in the battle (`HORROR.r`) is 7; (2) in the sim a horror
  steered like a fighter: only its centre point was checked against hulls (pad 1 / 3, looking 0.3 and 0.7 s ahead, while it turns at
  1.5 rad/s), and the fighter wall check only covers big tile hulls, so its body sat on ship blocks. Measured (`/tmp`-style
  `hor-overlap.mjs`: generated fleets with horrors between them, depth = `HORROR.r` − distance from its middle to the nearest live
  block of any ship or wreck): 20 a side + 4 horrors, 3 seeds: touching 1.4–3.1% of horror-ticks, max depth 6.2–7.0 (middle on a
  block); 60 a side + 6: 7–9%, max 7.0 → **0.0% and 0.00 in all six**.
  - **Sim** (`battle.js`): `horrorBody(i)` runs after `steerFighter` for horrors (in place of `fighterWall`): if this tick's step
    would end closer than `HORROR.r` + `HORROR_SKIN` 1.5 to a ship's or wreck's hull (`hullGap`: box of live blocks, real outline for
    tile hulls; measured against where that ship will be after its own step, `o.vx·DT`, since ships move after fighters; a ship that
    rammed one used to end up 3–5 blocks in), the step is bent out by the shortfall (2 passes), and horrors closer than 2 × r to
    each other (found in last tick's `fgrid`, entries with radius `HORROR.r`) each give way half; capped at `HORROR_SHOVE` 3 × its
    speed. `steerFighter` for horrors: inside check pad 0.6 × body, looks ahead `HORROR_LOOK` 0.5 / 1.1 / 1.8 s with its whole body
    (`HORROR.r` + skin) and slides along the nearest side of any hull (hullGap normal), not off at ±1.2 rad from its middle.
    Fighters unchanged. Bench 1,000 vs 1,000 identical shot for shot (143:81, 244 s, 4.30 MB; 10.8 vs 11.9 s compute, noise).
    Strength (`str.mjs`, 4 horrors vs 20,000 cr coming in, 6 seeds, before → after, horrors won outright / still alive at the end):
    frigate-destroyer-cruiser mix 0 → 1 win (alive in 3 → 4), cruisers + battleships 4 → 3 (alive 6 → 5), frigate swarms 0 → 0
    (alive 3 → 2): about the same.
  - **Look** (`renderer.js` `drawHorror`, new shader shapes 6 / 7 / 8 drawn opaque with the hulls): 6 a wet domed mottled flesh lump,
    7 a mouth (ragged lip, 9 bone teeth pointing in, dark gullet glowing green), 8 a tentacle segment (capsule, rings, pale suckers
    along one side, darker along its sides so joints don't show). A horror = 12 tentacles of 5 segments round the rim (tips curl
    round, glowing tips, dragged 22% toward the back of its motion), a dark mass under 10 + 5 heaving lumps and a crown, 6 pulsing
    veins, 5 small tentacles squirming on top, 7 mouths gnashing open and shut at their own pace (the biggest in the middle), 8 eyes
    with slit pupils blinking; everything within `HORROR_REACH` 8.5 blocks (its body r 7 + skin), so tentacles stick out ~half as far.
    Drawn at true size at every zoom; only under ~12 px across (zoomed far out) it is drawn bigger, with a brighter aura so it can be
    found. The mass turns slowly by itself (no front), so the heading jump at each 0.3 s path piece never snaps it round. Dying: shrinks
    with tentacles curling up, mouths open. ~150 quads a horror. Palette `hrFlesh`, `hrTentS`, `hrDark`, `hrLip` added. Explosions,
    bolts and old replays' claw beams unchanged; old replays draw the new look (the viewer reads the same paths).
  - Test: `tools/test-designer.mjs` "horror bodies" (2 seeds, 20 a side + 4 horrors, 150 s: deepest < 1.5 blocks; now 0.00 in 3,105
    horror-ticks, old code 7.00, 71 touching). Checked in headless Chrome (zoom 30 / 8 / 6 / 2 / 0.5 / 0.15, no page errors). Patch
    notes: Weapons line now says "a slow, heaving green mass of tentacles and gnashing mouths", Horrors line adds "Horrors steer round
    ships and wreckage and never pass through them". Replays sent: "Horrors BEFORE", "Horrors AFTER - tentacles and mouths, no clipping"
    (`makeScenario` 25 a side, 5 horrors, seed 3).
- **Horrors burst when they die; a new death animation (owner, 8 Dec 2026, fourth round: "the death effect still looks cheap though
  and when they die they could explode in projectiles too")**, **live 8 Dec 2026** (owner: "That looks really good! Well done make it
  live!"). My defaults, told to him: `HORROR_DEATH`
  { count **60**, damage 150, life 5 } in `blocks.js` (half a pod's 120; same damage, splash `HORROR_POD.splash` 8, speed, and rule:
  `K_VOID`, hurts every side and wrecks, never horrors; recorded as rift shots kind 8). Sim: a dying horror pushes
  `[tick + HORROR_POP_TICKS 5, x, y]` onto `this.hBursts` (constructor field); `updateFighters` fires due ones (`horrorBurst`, owner −1,
  team `hT`) half a second after the death, when the viewer shows it splitting open. Viewer (`renderer.js`): the body bloats ×1.3 over
  `HORROR_POP` 5 ticks (light building inside, mouths open), then is gone in 3; explosion 14 redrawn (`HORROR_BOOM` 40 → 80): a flash, the
  tear it came through closing, a green fireball, 9 puffs of green mist drifting and thinning (~8 s), 12 ragged flesh chunks (lump + darker
  torn piece, shape 6) tumbling out and shrinking with drips of ichor behind, 5 severed tentacles (shape 8) curling as they spin off, 22
  glowing ichor drops flung up to ~75 blocks, 3 eyes going out; palette `hrMist`, `hrIchor`. Old replays get the new animation (no
  projectiles: they were never recorded). Measured (`str.mjs`, 4 horrors vs 20,000 cr, 6 seeds, third round → now; horror wins, ships left
  in all): mix 1 → 1 (7 → 6 ships), cruisers + battleships 3 → 4 (5 → 4), **frigate swarms 0 → 0 but 40 → 21 frigates left** (the burst
  shreds small ships round it). Bench 1,000 vs 1,000 identical shot for shot (143:81, 4.30 MB). Test in `tools/test-designer.mjs` (no
  projectiles while it bloats, then exactly `HORROR_DEATH.count`). Checked in headless Chrome (death frames −0.2 / 0.3 / 0.7 / 1.4 / 3 / 6 s,
  no page errors). Patch notes Horrors line adds the burst. Replays sent: "Horror deaths BEFORE / AFTER".
- **Blocks** (`blocks.js`): `BT.HORROR` 20, `MULTIBLOCK` 10 (minIntact 1), 15 cr a block; not `isWeapon`. `HORROR_POD` { after 25, count
  120, damage 150, splash 8, life 5 }; `HORROR` { hp 22,000, speed 45, turn 2.5, r 5 (hit radius), orbit 6, range 20, damage 1,800 a strike
  (spent like a cannon shell, splash 4), cooldown 1, plasma 2,500 (a bolt passing through; it kills a fighter outright), worth 5,000, rift 5 }.
- **Sim** (`battle.js`): a horrors' side `hT` is added only when a design has a pod or a rift engine or the scenario has `horrors` (option,
  spawned round 0,0 at the start): at war with every side, never with itself; otherwise `hT` -1 and nothing changes (bench 1,000 v 1,000
  identical shot for shot, 12.9 → 13.2 s compute, noise). Horrors live in the fighters' list (`Fi.hor`), recorded as shot kind **9** with
  fighter path points; `addHorror` (explosion **15**), death explosion **14**; `steerFighter` with HORROR's numbers, no dogfight hunting,
  retargets the nearest armed ship every 2 s (grid search within 250), keeps `lastClosing` fresh; `horrorClaw` (beam kind **5**). Pods:
  `e.pods` (`makeEntity` field), `popPod` via the flak/shield pop queue, `checkPods` in `resolveDamage`, `releasePod` (explosion **16**,
  projectiles `K_VOID` recorded as rift shots kind 8, explosions 11, `sweepOrg` skips its own wrecks, `blast(..., anyone)`).
  `voidDmg` makes `blast` skip horrors (rift swirl, rift shots, rift detonation, pod shots). `releaseRift` adds `HORROR.rift` horrors.
  Fighter-hit checks use each one's radius (`o.radius`). Battle end: horrors are in the fight while `hN` > 0; they never rout and count
  `hN × worth` against everyone in rout checks. `W_TYPES` 18 → 21. Replay `meta.horror` { team, spawned, left, r }, `shotSpeed[9]`.
  `readBattle` → `horrors` { spawned, left }; `battleOptions` passes `scen.horrors`.
- **Galaxy** (`world.js`): `P.horrors` (absent = none; no `upgradeWorld` change). `siegeParties` adds a militia (`null`) party for them,
  `enemyHere` true, `planEvent` sets `battle.horrors`. `siegeEnds`: H = horrors left; while H > 0 nobody captures; if no side holds the field
  the horrors take it (`capture` to null, text "Interdimensional horrors overran X: N horrors now hold it.", every fleet that fought falls
  back) or keep their own world; horrors already holding a world keep H; otherwise `P.horrors` is dropped; `horrorText` adds a sentence;
  `battle.horrors` { spawned, left, won }. A horror world is a militia world to everything else (targets, victory).
- **Research** (`research.js`): `horror` Horror pods, weapons tier 2, 10.5 h; Doomsday needs it too. `RESEARCH_HOURS` 128 → 138.5.
- **Viewer**: pod = shader type 14 with var 8000+ (riveted cradle, clamps, violet vat with a stirring dark shape, green sigils and eyes);
  `fighters()` reads kind 9 (`F.hor`); `drawHorror` (violet aura, six writhing tentacles, a knot of dark spined plates with glowing veins,
  green eyes, shrinks when killed), `drawLash` (beam 5: a writhing tentacle and a burst), `drawHorrorBoom` (14 / 15 / 16); horrors' side
  violet (`HORROR_COLOR`), labelled "Horrors" with its count from their paths (`computeStrength`).
- **Designer**: key **P**, `horrorUnit`, hint, "must be whole 10×10 units" error, a HORROR POD warning (`analyzeDesign` returns `pods`,
  `podGroups`). **Page**: horror worlds violet on the map with their count, "Interdimensional horrors" in the world panel and tooltip,
  the siege list. Patch notes: two lines (Weapons, Horrors) and the research line in Version 3.0; tutorial research line.
- Measured (`/tmp/hz/str.mjs`: N horrors spawned at a world vs N × 5,000 cr of generated ships, 4 seeds): hp 15,000 / 450 a strike: ships
  lose nothing; 40,000 / 2,500: horrors win 4/4; **22,000 / 1,800 (chosen)**: frigate-destroyer-cruiser mix 2/4, cruisers + battleships
  beat them 3/4, frigate swarms lose 4/4 (turn rate mattered: 1.6 → 2.5 made them much stronger). Outnumbered (`demo.mjs`: 6 cruisers +
  6 destroyers, 36k cr, vs 40 frigates + 30 destroyers, 124k, 3 seeds): plain cruisers kill 1–2 of 70 and rout in ~57 s; with a pod each
  6 horrors come out and 30–46 of the 70 die (24–40 left), 89–280 s, ~1 s compute. Rift test (one unkillable rift ship + 10 cruisers vs
  115 ships, 240 s): 4 rifts, 20 horrors, 2.5 s compute.
- Tests: `tools/test-designer.mjs` "horror pods" (valid unit, not a gun, warning, 1,500 cr, broken refused; no horrors' side without
  pods; hub destroyed → 120 projectiles, one horror (kinds 8/9, explosions 15/16), own side hurt; immune to a void blast, hurt by a missile;
  claws both of two allied fleets and the battle runs to the time limit; `readBattle` horrors; a rift lets 5 through; the viewer reads
  it); `tools/test-world.mjs` (3 horrors keep their world against 2 frigates; 40 battleships take it; 4 horrors loose at Bo's home take
  it from both sides; save/load); research tests now expect 138.5 h; `tools/test-server.mjs` gives the test players Horror pods.
  Checked in headless Chrome (replay pages, designer stamp, galaxy panel and Research window at 1300×850 and 412×915; no page errors).
  Replays sent: "Outnumbered BEFORE - plain cruisers", "Outnumbered AFTER - horror pod cruisers", "Doomsday rift lets horrors through",
  "Horrors holding a world vs 20000 cr of ships".

**Governments and rebellions** (the Commonwealth's 1.5% growth was replaced on 11 Dec 2026: see "Governments, second version" above) **(owner, 7 Dec 2026: "my players wanted government types this would be a research after pirates. reduce
other research times to compensate, once researched this would give you a choice between 3 government types the first gives the
player a boost to citizen production speed from 1% to 1.5%. the second type enables you to fight a species(not their own) this gets rid
of a species on a planet that player owns but the citizens create a mixed fleet rebellion equal to 72 hours worth of income of the
citizens of that type if it was a militia species the fleet is a militia fleet if it was a player species the fleet belongs to that
player if the militia or player takes the world they now own it, the citizen fleet never leaves. the 3rd government type can incite a
rebellion of their own species on any world even if they don't own it but it has to be that players species")**, **live 7 Dec
2026** (owner, after the preview and replays: "Great work! Make it live"; only new games have research, so only new games have governments). Asked first (AskUserQuestion): research = **"16 h, rest cut evenly"** (offered: 24 h cut evenly /
16 h cut economy only); battle = **"After the usual 3-hour hold"** (offered: straight away); limits = **"No limit"** (offered: once a day
per player / per world); changing = **his own words: "it takes 24 hours to switch during the switching time the player still benefits
from the current government"**. My defaults, told to him: names Commonwealth / Purist Regime / Liberation Front; the first choice is at
once, picking the one in force again calls a switch off; the Commonwealth's 1.5% applies to every species on every world its player holds;
"72 hours worth of income" = what those citizens pay in all (tax + royalty, so 144 cr a player-species citizen, 72 a native); the fleet is
the species' player's own warship designs (those their shipyards build, else any of theirs; never defences, merchants or flagships),
militia designs for natives or a knocked-out player's species, an equal share of the money per design and the rest in the cheapest, not
limited by research; **starting a rebellion against a player you're not at war with declares war on them** (only players at war fight, so
otherwise rebels between friends couldn't be fought; purging another player's species = war with that player, inciting = war with the
world's holder); rebels already wait at the world (no travel), join a siege already there or open one with the usual hold, and anyone can
still send ships; rebels on the winning side become the world's garrison with no admiral, so nothing ever moves them; rebels who lose (or
whose rebellion is called off by peace before the battle) are gone; inciting works on any world you don't hold where at least 1 of your
species lives (militia worlds and allies' too); bots never pick a government; nothing is logged when a government is picked (the Research
window lists everyone's).
- **Research** (`research.js`): new `gov` Government, economy tier 5, 16 h, needs Pirates; others ~12% shorter (pd 2.5, tier-1 weapons
  5.5, tier-2 10.5, Doomsday 21, domes 3.5, vats 7, merchant 10.5, pirates 14): `RESEARCH_HOURS` 127 → 128 h.
- **Numbers** (`economy.js`): `COMMONWEALTH_GROWTH` 0.015, `GOV_SWITCH_HOURS` 24, `REBEL_HOURS` 72.
- **Governments** (`src/world/government.js`, pure, re-exported from `world.js`): `GOVS`/`GOV`, `world.gov[pid] = { cur, next, at }` (top
  level, made on the first pick; no `upgradeWorld` change), `govOf(world, pid, t)` (the switch counts from `at`), `govSwitch`, `growthOf`,
  `chooseGovernment` (needs `gov` researched). `citizens.js` `census` uses `stepFor` = the holder's growth at the count's own time, so a
  jump and small steps still agree.
- **Rebellions** (`world.js`, "3.0: rebellions" before `planEvent`): `rebelOwner`, `rebelValue`, `rebelFleet`, `rebellionQuote`,
  `purgeProblem`/`purgeSpecies` (Purist, own world, not own species), `inciteProblem`/`inciteRebellion` (Liberation, a world you don't hold
  with your species); citizens removed at once, `rebelWar` (`dropRelation` to war), `startRebellion` = a fleet `{ rebel: { species, n } }`
  with one zero-length leg P→P, waiting in the siege (`f.wait` set before `turnBackLate`, else it turned itself back), logged kind `siege`
  with `rebellion`. `siegeEnds`/`rebelsEnd`: winners `addShips` to the garrison (no `adm`), others dropped; tail "N rebel ships stay to
  hold X for Y for good" / "The rebellion failed…" / "The rebellion was crushed". Militia rebels: `planEvent`'s capture now returns
  `capture` whenever there are candidates (winner null = militia) and `siegeEnds` uses `won = cands.length > 0`; before, a null winner
  could only mean nobody (militia never attacked), so older paths are unchanged.
- **Server** (`game.mjs`): `government { gov }`, `purge { planet, species }`, `incite { planet }`.
- **Page**: Research window: Government card at the end of the Economy lane (`.rs-lane.long` narrower columns) and a **Government**
  section (`govSection`: three cards, In force / Coming in, Choose / Change to this (two clicks, `govArm`) / Keep it, everyone else's
  government); world panel Citizens: Purist "Purge the X…" per other species on your world, Liberation "Incite a rebellion…" on others'
  worlds where your species lives (`rebellionRows`, two clicks via `rebelArm`, quote: ships, value, for whom, "declares war"); growth line
  shows the holder's rate. Tutorial page "Governments and rebellions" (numbers imported); two lines (Governments, Rebellions) in the
  Version 3.0 patch notes, research line says 2.5 h and "then government".
- Measured (`/tmp/pw/rebel-replay.mjs`, real battles): Bo incites 1,000 of his citizens on Ann's home → 74 ships, 143,094 cr (of 144,000),
  vs Ann's 177k cr: 269 s, Ann holds, 8 rebels scatter, 1.6 s compute; Ann purges 2,000 natives → 95 militia ships, 143,003 cr: 65 s,
  Ann holds, 1.0 s compute. No battle code changed (bench not needed).
- Tests: `tools/test-world.mjs` "3.0: governments" (16 h after Pirates, tree ~5.3 days, no government before research, first pick at
  once, Commonwealth 1.50% vs 1.00% an hour measured, switch 24 h with the old one in force to the second, call off, purge refusals,
  400 natives = 28,800 cr mixed militia fleet, siege after the hold, militia rebels take an undefended world and never leave in 24 h,
  Liberation refusals, inciting at peace declares war, Bo's fleet ~72 h of tax + royalty, a real battle the rebels lose and vanish,
  Bo's rebels take a militia world and stay 12 h, save/load); research tests now take times from `TECH`. `tools/test-server.mjs`
  (nonsense refused, Ann's pick only hers, purge own species / Ben's world / bad world refused, incite needs Liberation, a switch keeps the
  old one). Checked in headless Chrome on `dist/galaxy.html` (1300×850 and 412×915: Research window with the Government section, purge
  arm + confirm starts the siege, Bo's incite button and quote, war declared; no page errors). Replays sent: "Rebellion - Liberation
  Front - Bo rebels vs Ann", "Rebellion - Purist Regime - militia rebels vs Ann".
- **Take up arms; militia top-up (owner, 8 Dec 2026: "incite rebellion should be called take up arms and does not declare war on
  the world owner this enables the player to create garrison fleets at a friend's world or their own worlds. Purge should still
  declare war on that player if they are not at war already. If a rebellion gives 150,000 worth of credits of ships and that
  player has no designs worth less than that or does not equal right use milita designs too")**, **live 8 Dec 2026**
  (owner: "Have the button greyed out and let the player know they need to declare war or an alliance for it to work. Yeah
  that's ok that would be the one time ships could fly home then make it live"). Supersedes "starting a rebellion … declares war" for the Liberation Front (purges still do).
  `inciteProblem`/`inciteRebellion` (names kept; server action still `incite`): any world where your species lives that is
  **yours, an ally's, or at war with you (militia's too)**; on yours / an ally's the ships go straight into the garrison
  (`addShips`, no `adm`, so they never leave; no siege; logged kind `fleet` "took up arms: N ships … now guard it for good";
  returns `garrison`); at war it's a rebellion siege as before; never declares war. Refused on a **trading or neutral player's world**
  (nothing could fight there and guests only stay with allies); there the world panel shows the button greyed out with a line
  saying to declare war or make an alliance first (owner's answer). Guests on an ally's world still go home if the alliance
  ends, like any guest: the one time those ships move (owner: "that's ok"). `rebelFleet`: `spendOn` the player's designs (equal share each,
  then the rest in the cheapest that fits, then the next), whatever is left `spendOn` militia designs (`militiaDesigns`);
  natives / militia rebels are militia only. Page: "Take up arms…" (own and allied worlds too), quote says guard for good or
  rise up; government card, tutorial and patch notes reworded. Tests: neutral refused with no war, own home → garrison with no
  admiral and no siege, ally's world → guests that stay 6 h, at war → siege with no new war, purge of a trading partner's species
  → war, a titan dearer than the money → all militia ships, 2.6 titans' worth → 2 titans + militia change. Checked in headless
  Chrome (Bo on allied Ann's home: 120 citizens → 11 ships, 16,607 of 17,280 cr; no page errors). No battle code changed.

**Research tree: point defence, then weapons and economy branches; unresearched blocks greyed out (owner, 7 Dec 2026: "my players
want research and early game lasers were way stronger than other weapons and doing anything else other than build shipyards would be a
bad idea so i was thinking, research that automatically research's a tech tree but if players want they can choose what to research
next. so when players first start they have access to lasers, thrusters ,defence blocks and rockets then they have to research point
defence this will be the answer to early rocket builds from there they can choose to research into economy which will be being able to
build housing dome then after that cloning vats then merchant shipyards then pirates. on the other side of the research tree it would
their choice of auto guns, guided missile, fighter bay then their choice of plasma, flak, shield then finally doomsday when the research
automatically chooses it will always choose the weapon side of the tree first and it will choose it in whatever order you want randomly
would probably be the easiest .the whole tree should take about 5 days to research with the later items researching slower. if something
is not researched it should be greyed out and not clickable ,you can't build a design that already has a weapon that's not researched")**,
**live 7 Dec 2026** (owner: "great work!… then make it live"; only new games have research). Asked first (AskUserQuestion): cannons (not in his list) = **"Add cannons to the first weapon tier"** (offered:
open from the start / with point defence); exempt from research = **militia ships and the admiral's ready-made ship** (offered too and
not chosen: bots, planet defences, so those follow research); late players = **"Catch up to the game's age"** (offered: from nothing /
everything); timing = **"Use that schedule"**. My defaults, told to him: a weapons step opens once **every** item of the step before is
done ("their choice of … then their choice of …"); domes still go up by themselves every 6 h (research only gates buying them); ships
already built keep their weapons; hiring pirates needs Pirates researched but **any design can be hired whatever weapons it carries** (owner, 7 Dec 2026, after
the preview: "pirates can be hired from any design research doesn't matter for them"; my first version also checked the design's blocks);
the cloning vats block unlocks with Cloning vats, the cargo hold with Merchant shipyards; the Battle simulator (and the designer's Test
battle) can still try any block; nothing is logged when research finishes (the page shows a toast); only new games (2.0 and earlier 3.0
saves have no `world.research`: everything stays open there).
- **Tree** (`src/world/research.js`, re-exported from `world.js`; `TECHS`, `TECH`, `BLOCK_TECH`, `RESEARCH_HOURS` 127 h = 5.3 days; **times cut
  ~12% and Government added on 7 Dec 2026, see "Governments and rebellions" above**): start
  open = hub, armour, heavy armour, frame, thruster, mega thruster, laser, missile launcher. `pd` Point defence 3 h → weapons tier 1
  `cannon` / `auto` / `guided` / `bay` 6 h each (need pd) → tier 2 `plasma` / `flak` / `shield` 12 h each (need all of tier 1) → `doomsday`
  24 h (needs all of tier 2); economy `dome` 4 h (needs pd) → `vats` 8 h (+ CLONE block) → `merchant` 12 h (+ CARGO block) → `pirates` 16 h.
- **Data**: `world.research = { since, p: { [pid]: { done: { key: game time }, cur, start, spent: { key: ms }, next } } }` (top level; made
  by `setupResearch` in `createWorld`, everyone on `pd`). `researchEnds` = start + hours − spent; `dueEvent` takes `researchDue` (kind
  `'research'`, skips knocked-out players) → `applyEvent` → `finishResearch` → `startNext` (`next` if still open, else `autoPick`).
  `autoPick`: weapons before economy, tier by tier, within a tier ordered by `hash32(seed, pid, key)` (random per game and player, the same
  on page and server). `chooseResearch(world, pid, key, now)`: now = switch (time on the one left goes to `spent`, kept), else `next`;
  key null clears `next`. `addLateResearch` (from `addLatePlayer`) replays the automatic order for `clock − since` (done items + part of the
  next). `hasTech` (true with no research and for militia), `techOpen`, `lockedBlocks`, `missingTechs`, `researchProblem`, `needTech`,
  `techProgress`, `researchView` (for the page). `done` times are tested with `!= null` (a 0 counts).
- **Enforced** in `buildShipyard`, `editShipyard`, `buildDefense`, `setFlagship` (custom only; `readyShip` untouched), `buyBuildings`
  (dome / vats), `buildMerchantYard` (merchant + blocks), `hirePirates` (Pirates only, any design). Bots (`bots.js`): `botDesigns` cached
  per locked set; `adapt` turns locked cannons / point defence into lasers, guided into plain launchers, other locked blocks (plasma, auto…)
  into armour, so their generated ships stay valid and grow into the real designs as research comes in.
- **Server**: action `research { tech: key | null, now }` (`game.mjs`).
- **Page**: **Research** button after Tutorial with the current item and time left (`syncResearch` from `updateTop`; toast when one
  finishes); `#research` dialog (`renderResearch`/`rsCard`: summary + bar, "Researched from the start" chips, Point defence card, Weapons and
  Economy lanes with arrows, cards done ✓ / researching (azure, bar) / next (dashed) / open (Research now, Next) / locked (greyed, "Needs …"),
  re-rendered each game minute while open). Greyed out: designer palette blocks (`locked` { block: research name } in the embed message,
  not in the Battle simulator; designer `applyResearch` disables the `.blk` buttons, `setBlock` refuses them, `researchGate` disables Build /
  Change / Use with "Not researched yet: …"), shipyard / defence / edit / merchant dialog rows (`.design.locked`, "Not researched yet"),
  Housing dome / ×10 / Cloning vat / Build merchant shipyard buttons, Pirates hire rows; panel signature counts finished research. Tutorial
  page "Research" (numbers from `TECH`); two Research lines at the top of the Version 3.0 patch notes.
- Tests: `tools/test-world.mjs` "3.0: research" (5 days, later slower, start on pd, start blocks, cannon design refused / laser design built,
  defences and domes/vats refused, ready-made flagship exempt / redesign refused, militia keeps cannons, pd done at exactly 3 h then a tier-1
  weapon, automatic order (weapons first, step gating, same every time, differs by player), switch keeps progress, refusals, Next, domes then
  buyable, cannons then buildable, merchant yard / pirates refused then allowed, save/load, 129 h game (players at peace with a bot):
  everyone 13/13, Doomsday before domes for someone who never picked, the bot's early designs had no cannons / pd / plasma, late player after
  20 h has pd + 2 weapons and 5 h of the third, a pre-research save builds anything). The older sections strip `world.research` (`noResearch`,
  like `noCitizens`). `tools/test-server.mjs`: the Ann/Ben game is given everything but the Doomsday engine on disk before the server starts
  (a new game starts on point defence), then research refusals (already done, nonsense), Ann's pick only changes her research, a rift design
  refused. Checked in headless Chrome on `dist/galaxy.html` (1300×850 and 412×915: Research window, 3600× through point defence, Next on
  Housing domes, greyed dome/vat/merchant buttons, empty shipyard list, designer palette greyed with Build shipyard disabled; no page errors).
  No battle code changed (bench and replays not needed).

**Piracy: pirate fleets rob merchants and join battles, anonymously (owner, 7 Dec 2026: "I want to add piracy. Pirate ships can be
hired from any ship desgin(not defence or merchant or admiral) in the game and cost exactly the ship cost this immediately adds the ship
to a pirate fleet. You can have as many pirate fleets as you want and they are not tied to any planet. You can send them to intercept
when a merchant fleet is created… Pirate fleets are anonymous you can even send pirate fleets against allies or anyone, they don't
travel they simply appear in the battle and disappear after. If a pirate fleet defeats a merchant fleet they get every credit the fleet
would of earned including toll money that is no longer paid to the worlds owners… For every clone vat on the merchant fleet they defeat
they get that amount of clone vats to add to their worlds for free(when building clone vats the first however many they have will be
free) if they fail to destroy the merchant fleet the merchant fleets income is reduced by the amount of cargo bays and clone vats
destroyed. Pirate fleets will continue to intercept merchant fleets created by that planet till recalled or defeated.pirates can never
intercept merchant fleets already in their journey or returning(if a player changes diplomacy trade ships currently on a journey are
unaffected,new merchant fleets will automatically continue on a new reduced route). If a pirate fleet is defeated the surviving ships
will return to the pirate menu. Pirate fleets can also be sent to upcoming battles again anyomously, they will join the side requested,
any player you wish including yourself… they will fight in player 2's fleet with all the same diplomacy as player 2 but they will not
earn credits for ships they destroy. Destroying Pirate ships always gives max bounty 20% to the player destroying them")**,
**live 7 Dec 2026** (owner: "If so, make it live!", after the escape rule below). Asked first (AskUserQuestion): anonymity = **"Hidden on screen only"** (offered: truly hidden by the server); citizens =
**his own words: "Taking cloning vats is the gain here which they can use to make their own citizens, the citizens that would of been
created on the trade route simply aren't created"**; several pirate fleets at one departure = **"Free-for-all"** (offered: all vs merchants
with loot split / first come first served); designs = **"Anyone's designs in play"** (offered: only their own). My defaults, told to him:
nobody may rob their **own** merchants (it would turn a trip into instant cash plus free vats); pirates never hold, take or keep a world
(only the players there decide it); an ambush puts pirates `AMBUSH_GAP` 140 blocks from the merchants ("they simply appear"); merchant
sides never rout (each ship is destroyed or gets away); an unarmed (or disarmed) merchant ship runs and **gets away** once it has been out
of every pirate gun's reach for `MERCHANT_SAFE` 20 s after one had it in reach, or is `MERCHANT_ESCAPE` 400 blocks further from them than
when it first ran (fast merchants escape, slow ones are hunted down); "defeated" merchants: see the escape rule below; the loot goes to the pirate side still holding the field that destroyed most of them; a pirate fleet is "beaten" when
it doesn't hold the field (all lost or broke and ran); the merchants' owner isn't warned pirates are waiting; bots don't use pirates; only
trade galaxies (new games since 7 Dec) have piracy.
- **Data** (`src/world/pirates.js`, re-exported from `world.js`): `world.pirates = { fleets: [{ id 'x…', owner, num, name, ships { designId: n },
  target null | { kind: 'merchant', planet } | { kind: 'battle', siege, side }, since, stats { battles, loot, vats, lost }, last { t, text } }] }`
  (made on the first hire; no `upgradeWorld` change); `player.freeVats`. Public records use owner **`PIRATE` (−1)**: `playerName` → "Pirates",
  the page's `colorOf` → `PIRATE_COLOR`; replays name sides "Pirates" / "Pirates A, B…" (`B.teamNames`) in bone white and greys
  (`PIRATE_COLORS`). The pirate fleets' owners are in `world.pirates`, which every browser gets (owner chose screen-only anonymity).
- **Hiring and orders**: `hireProblem` (no `fixed`, `merchant` or `flagship` designs), `hireableDesigns` (every other world design, any
  owner incl. militia), `pirateCost` = `worthOf` (the ship's block price), `hirePirates(world, pid, design, n ≤ MAX_PIRATE_HIRE 1000,
  fleet | null)` (null = a new "Pirate fleet N"), `setPirateTarget` (merchant: another player's world with merchant shipyards; battle: a siege
  still in its hold and a player who is a party there; null = recall), `mergePirates`, `renamePirates`, `disbandPirates` (empty fleets only),
  `merchantTargets`, `battleTargets`, `tidyPirates` (after every event: merchant shipyards gone, the world now yours, or the siege gone →
  no orders).
- **Ambush** (`planAmbush` from `planEvent` for kind `'merchant'`): only if pirates wait there and `quoteTrip` says the merchants really
  sail; merchants = team 0 (`MERCHANT_SHIPS` per merchant yard, groups flagged `merchant`), each pirate fleet its own team, every pair at war,
  `closeIn`; `applyEvent` → `ambushEnds`: pirates won → `merchantsLeave(…, { taken: true })` (no trip), winner gets `quote.profit` (tolls
  included) and `freeVats += quote.vats`; otherwise `merchantsLeave(…, { left: { ships, holds, vats } })` = the trip re-quoted (`quoteTrip`
  with `extra`) from the cargo hold / vat blocks still on surviving ships ÷ 100 (fractional units; clones rounded to 0.001); beaten pirate
  fleets lose their order with a note; bounty `BOUNTY_MAX` × value of pirate ships to whoever destroyed them (`piratesBounty`); log entry
  kind battle, `battle.pirates: true`, `players` = owner + PIRATE rows, title "Pirates attack X's merchants at W". `buyBuildings` 'vat' takes
  free ones first (returns `free`). `trade.js`: `fleetOf` exported, `merchantsLeave(world, planet, cut)`.
- **Sieges**: `addSiegePirates` (planEvent): a fleet whose chosen player fights there gets its own team in that player's camp and side;
  `hostile` pairs from `eff` (the chosen player's diplomacy); `B.owners` shows PIRATE; `B.pirates` = { team: { fleet, owner, side } }.
  `siegeEnds`: pirate groups skipped for kills (no bounty for what pirates destroy) and for holding/winning/attackers/defenders;
  `siegePiratesEnd` puts survivors back, clears the order (also for release/capture with no battle) and pays BOUNTY_MAX for pirate ships
  destroyed; text adds "Pirates (N ships, K left) fought for X."
- **Sim** (`battle.js`, only when a scenario ship has `cargo`): `e.cargo` counts as in the fight (armed list, `think` threat) while its hull
  lives, so pirates chase merchants; `cargoTeam` never routs; `escapeMerchants()` every 10 ticks (`hasCargo`) → `e.escaped`,
  `cargoLeft/vatsLeft` counted, `teleport(e)` (drawn like an admiral jumping out). Multi-block loop and flak's `gunCost` skip CARGO/CLONE.
  `readBattle`: merchant groups survive by hull (or escape) and report `holdsLeft/vatsLeft`. Bench 1,000 vs 1,000 identical shot for shot
  (143:81, 244 s, 4.30 MB).
- **Viewer**: cargo holds drawn as wooden crates and cloning vats as glowing green tanks (shader type 4 frame with var 8+ / 16+,
  `renderer.js`; palette entries in both palette builders; merchant units don't point in `unitPos`).
- **Server** (`game.mjs`): `hire { design, count, fleet }` (answers `fleet` id), `pirateOrder { fleet, target }`, `pirateMerge { from, into }`,
  `pirateRename`, `pirateDisband`; replay meta uses `B.title` / `B.teamNames`.
- **Page**: **Pirates** button in the top bar (trade galaxies) → `#pirates`: your pirate fleets (ships, value, order text with countdown, last
  event, stats; Intercept from a list of merchant worlds, Join battle from upcoming battles × sides, Recall, Merge into, Disband, Rename),
  free vats line, Hire pirates (search by design or player name, count, into a new or existing fleet). World panel Trade section on another
  player's world with merchant shipyards: next departure + **Send pirates after them…**; Citizens section vat button says "free (N left)";
  combat log verdicts "Merchants robbed" / "Pirates fought off". Tutorial page "Pirates"; two Piracy lines in the Version 3.0 patch notes.
- Measured (`/tmp/work/pirate-replay.mjs`: Ann's 10 armed haulers (cargo unit, 4 lasers, 3 PD, 24 thrusters) + 5 unarmed vat tenders
  (map speed ~24.5) vs 18 pirate frigates (generated, ~23.3), seeds 81–84): 54–97 s battles, 0.2–0.3 s compute; haulers all destroyed,
  3–5 of 5 tenders got away (trip pays 0, 60–100 of 100 citizens). Two pirate fleets (14 frigates + 8 destroyers): free-for-all, 99 s, the
  destroyers routed the frigates, all 5 tenders got away. Unarmed slow haulers in the test world: pirates won.
- Tests: `tools/test-world.mjs` "3.0: piracy" (hire refusals for defences / merchants / flagships, anyone's designs, exact price, new and
  same fleet, orders refusals incl. own merchants, the departure becomes a battle with merchant ships in it, pirates win → no trip, whole
  pay to the pirate vs an unrobbed copy, free vats, anonymous log/record, keep waiting; save/load; merchants that held out sail with half
  holds/vats, beaten pirates idle, 20% bounty to Ann; fast merchants escape slow pirates (teleports) and sail, pirates keep waiting; two
  fleets fight each other, recall, merge, orders dropped when merchant yards go; a real siege joined on Ann's side: own team, starts with
  her, at peace with her, no bounty for pirates, never attackers/defenders, back idle after; no piracy without trade);
  `tools/test-server.mjs` (hire, refusals, others can't order or hire into a fleet, intercept, bad orders, recall, rename, disband refused).
  Checked in headless Chrome on `dist/galaxy.html` (1300×850 and 412×915: Pirates screen, hire into new then same fleet, rename, search; no
  errors) and the replay pages (crates, vats, "Pirates" side). Replays sent: "Pirate ambush - one pirate fleet", "Pirate ambush - two pirate
  fleets".
- **Escapes (owner, 7 Dec 2026, asked: "Pirates win they get all loot and the trade run doesn't go ahead even if ships escaped.
  pirates lose: all surviving ships set off on the trade route")**, live 7 Dec 2026 with piracy: `ambushEnds` counts merchant ships still
  in the fight (`survived − escaped`, `readBattle` now reports `escaped` per merchant group); none left and a pirate side holding the field
  → pirates win (all loot, no trip; log adds "N ships got away empty-handed; the trip is off"); otherwise every survivor (escaped too)
  sails with its remaining holds/vats. Before, any escape meant the pirates failed. Test: fast vat ships escape slow battleships → Bo gets
  all the vats, no trip, pirates keep waiting. Tutorial and patch notes reworded (running saves the ships, not the cargo).
- Told the owner: **allies could collude** (one robs the other's cheap vat merchants: instant gross pay + free 8,100 cr vats every 90 min);
  a balance point to watch. Not done: pirates can't be split into two fleets (only merged), bots don't hire pirates.

**Diplomacy levels (Allied / Trading / Neutral / At war) and trade: resources, merchant shipyards, routes, tolls (owner, 7 Dec
2026: "my players wanted a deeper economy system so I want to add trade and piracy. Firstly diplomacy options should be allied, trading,
neutral and at war/enemies. Players should have the option to build a merchant shipyard similar to the normal shipyard this will make 5
ships every 90 minutes but these ships will travel on a route chosen by the player probably on a separate galaxy screen. every planet will
have a list of resources some they need and some they produce several resources will be very rare to find a planet producing and most
planets will want those resources, some resources are worth more, how to decide what resources a planet wants; planets naturally want a
resource if a planet that produces that resource is far away or if there is not many planets producing that resource, trade ships that go
on a route that contains a resource produced by a planet and a planet that want the same something make way more credits. The owner of
every planet the ships go through will get paid a toll by the merchant fleet (this comes out of the total profits) by building more
merchant shipyards on the same planet the merchant fleet is only increased it can only have 1 route per planet. Unique to merchant shipyard
designer is the cargo hold block a 10*10 block that costs a certain amount and how many you have determines how much a merchant fleet will
make from each trip also unique is the cloning vats block also 10*10 block this makes 10 citizens of the players species at every world on
the trade route. When the merchant fleet sets off it does not need to be tracked it will just have a timer till it returns based on the
travel time of the route when it returns the player gets the credits and owners collect the tolls and citizens are given out and the fleet
disappears, the amount is calculated as soon as the trip starts the exact amount will have to be balanced later so just use placeholder
amounts for the moment. we will do piracy later but the basic idea is that any player other than the owner will plan to attack a merchant
fleet when it sets off, pirate fleets will be another separate type of fleet")**, **live 7 Dec 2026** (owner: "great work! Make it live"; only new games get resources and trade: the running save has no `world.goods`; the four diplomacy levels work in any save). On long routes (told him a long route costs only the wait, not throughput): owner, same message: "the last game we played lasted 12 days so if trade routes take long enough that will probably balance it as there is less time to use the money or reinvest it" (kept as is). Asked first (AskUserQuestion;
changes the decision "every pair of players is allied or enemies"): peace = **"Only war fights"** (Trading and Neutral are peace: warships
don't attack or fly through those worlds; offered: also pass through / labels for trade only); changing = **"Agree up, drop alone"**
(everyone starts at war; offered: start Neutral / each decides alone); route worlds = **"Own, allies, trade partners"** (offered: anything
not at war incl. militia / any world); vats = **"10 per block, no limit"** (per 10×10 unit per trip, ignores housing; offered: only if room /
10 per trip in total). My defaults, told to him: route = a chain of worlds joined by hyperlanes from the world, there and back (so every
world on it is "gone through" and pays a toll once); a match = a world on the route wanting a resource another world on it makes (either
direction, since they come back the same way); every number below is a placeholder.
- **Diplomacy** (`world.js` "diplomacy"): `world.relations["a|b"]` = `'ally' | 'trade' | 'neutral'`, no entry = war (so 2.0 saves read as
  before). `relationOf`, `RELATIONS` (war < neutral < trade < ally), `RELATION_NAME`, `atPeace`; **`hostile()` now means at war**
  (`relationOf === 'war'`), so everything that went through it (battle sides `hostile`/`campHostile`, `siegeParties` sitting out, pinned,
  tie-break, bounty, `kept`, admiral Fight-a-player) follows. `!allied` → `hostile` where it meant "enemy": `nextHop` targets, siege
  capture candidates, `togetherDraw`, `kept`, `pinned` (fleet heading in must be at war with the holder), admiral Attack. **Peace worlds
  are walls**: `nextHop` never passes through one (goal/foe routes too) and a goal at one is dropped; `planEvent` → `{ kind: 'peace' }` for
  a fleet arriving at a peaceful player's world (peace made while it flew): admiral fleets `sendAdmiralHome`, others `fallBack`, logged
  "turned back"; `setDestination` / admiral Attack refuse peace worlds. Proposals carry `level` (`proposalLevel`: old ones = 'ally');
  `proposeAlliance(world, from, to, level = 'ally')` (must be above the current level; proposing back the same level accepts; a new one
  replaces your old one), `acceptAlliance`, `declineAlliance`, **`dropRelation(world, pid, other, level)`** (alone, any lower level; ending
  an alliance sends guests home as before), `breakAlliance` = drop to war. Victory unchanged (one alliance holds every world).
- **Resources** (`src/world/trade.js` `setupTrade`, from `createWorld`, own seeded rng so nothing else changes): `RESOURCES` 12 (5 common,
  4 uncommon, 3 rare: Water ice, Iron ore, Silicates, Grain, Hydrocarbons / Copper, Rare earths, Spices, Medical gel / Helium-3, Exotic
  crystals, Antimatter). Each world makes 1–2 (weighted common 10, uncommon 4), each rare goes to 1–2 non-home worlds, floors: commons ≥ 4
  worlds, uncommons ≥ 3. Wants: score = N ÷ (makers × 8) + distance to nearest maker ÷ 120 + tier (rare 1.2, uncommon 0.4) + noise 0–0.8;
  up to 2 rares scoring ≥ 2 and up to 2 others ≥ 1.3 (at least 1 want). Measured (31-world 4-player maps, 3 seeds): each rare wanted by
  ~7–30 worlds (mostly 20–30), uncommons 0–25, commons 0–6. `world.goods[planetId] = { m, w }` (top level, never changes). Late players'
  worlds get grain / he3 + copper.
- **Blocks**: `BT.CARGO` 18 and `BT.CLONE` 19, 10×10 `MULTIBLOCK` (minIntact 1), 45 hp, mass 2, **cargo 2,000 cr a unit, vats 5,000**
  (placeholders); `isMerchantBlock`. `analyzeDesign` skips them as guns, errors for broken units, returns `cargo`/`clones` (whole units)
  and `merch` groups; `merchantProblem(design)` (shipStats.js) = needs a whole cargo or vats unit and thrusters. `buildShipyard`,
  `editShipyard` and `defenseProblem` refuse merchant blocks. They never reach a battle (merchant designs aren't sent to the battle
  simulator), so the sim/viewer have no art for them.
- **Merchant shipyards** (`buildMerchantYard`): holder only, price = `shipyardPrice` (10× the ship), design flagged `merchant`, `cargo`,
  `clones`; `P.myards = [{ id, design, list, paid, since, built }]`, `P.mnext` (first departure an interval after the first one is built).
  `capture` → `tradeCapture`: merchant shipyards destroyed (logged "N merchant shipyards destroyed"), route deleted; trips out still come home.
- **Routes** (`setRoute`, `routeProblem`, `liveStops`): `world.routes[planetId] = { owner, stops }`, stops[0] = the world, each next stop a
  hyperlane neighbour, no repeats, ≤ `MAX_ROUTE_STOPS` 8, own / allied / trading-partner worlds (`mayTradeAt`). At departure the route sails
  only as far as it still can (`liveStops`: stops at the first world no longer allowed); fewer than 2 = no trip.
- **Trips** (events): `dueEvent` takes `tradeDue` (kind `'merchant'` at `P.mnext`, `'trip'` at `T.back`); `planEvent` passes them through;
  `applyEvent` → `merchantsLeave` (every `MERCHANT_INTERVAL_MIN` 90, even with no route: then nothing sails) / `tripReturns`. `quoteTrip`
  works it out at departure: ships = `MERCHANT_SHIPS` 5 per merchant yard, holds/vats = ships × units, speed = slowest design, hours = 2 ×
  lane length ÷ `laneSpeed(travelSpeed)`; per hold `TRADE_BASE` 60 + Σ over matches of `RESOURCE_VALUE` (common 40 / uncommon 100 / rare
  300); profit = holds × per hold; toll `TOLL_SHARE` 5% of profit per stop held by another player (militia can't be on a route); net =
  profit − tolls; clones = vats × `CLONES_PER_VAT` 10 at every stop (home included). `world.trips = [{ id, owner, from, stops, ships, holds,
  vats, depart, back, profit, tolls [[pid, cr]], net, clones, matches }]`; on return net → owner, tolls → owners (both `noteIncome`), clones
  added to `world.citizens[stop].p[p<owner>]` with no housing limit; `player.trade = { trips, earned, tolls, clones }`. Trips overlap (a
  route longer than 90 min has several out at once), so a long route costs only the wait, not throughput (told the owner: a balance point).
  No log entries for trips (one every 90 min per trading world would flood the log).
- **Server** (`game.mjs`): `propose { player, level }` (default ally), `drop { player, level }`, `mbuild { planet, design }`, `route
  { planet, stops | null }`.
- **Page**: Diplomacy window rewritten (status per player; Accept/Decline the level they proposed; Propose peace / trading / alliance for
  every higher level; Drop to trading / neutral / Declare war, two clicks; overview rows Allies / Trading / Neutral / At war, empty
  Trading/Neutral lines hidden; hint text); world panel **Trade** section (`tradePanel`: Makes / Wants chips (`resChip`, tier colours),
  your merchant shipyards, route, next departure, per-trip pay and tolls, trips out, Build merchant shipyard, Plan/Change route on the trade
  map; on allies' / partners' worlds the toll line); yard dialog `'merchant'` mode (merchant designs only, `merchantProblem`); designer
  **Merchant Designer** (`mode: 'merchant'`: Cargo hold (O) and Cloning vats (N) shown only here, own memory key, a sample 1-hold merchant,
  no stance/test battle, Build merchant shipyard button, "Ready to trade."; drawn by `merchantUnit`: crates / green tanks); **Trade** button
  in the top bar (only in trade galaxies) → `#trade` dialog: SVG map (lanes, worlds in owner colours, faded where you can't call, your other
  routes faint gold, the route being planned bold gold with numbered stops, dashed gold rings = worlds you can add next), side panel (your
  worlds that trade, each stop's resources, the trip quote, trade goods found, Save / Remove last stop / Delete route / All your routes, the
  clicked world's info, the resource table: value, worlds making / wanting, click one to ring makers green and wanters orange). Tutorial:
  "Allies, trading partners and enemies" rewritten, new "Trade" page. Patch notes: three Diplomacy/Trade lines in Version 3.0.
- Tests: `tools/test-world.mjs` "3.0: diplomacy levels and trade" (start at war, propose/accept/drop rules, old proposals = alliances, peace
  worlds neither targets nor a way through, arriving after peace turns back, resources: every world makes/wants, never wants what it makes,
  rares 1–2 makers widely wanted, seeded; merchant design checks, warship yard/defence refusals, price, several yards; route rules incl.
  neutral refused / trading allowed / length; quote numbers and tolls; first departure on time, nothing before the timer, owner/toll/clone
  payouts, vats ignore housing, 10+ trips in 30 h, blocked route sails short, save/load, capture, 2.0 save has no trade);
  `tools/test-server.mjs` (propose trade, accept, nonsense level, drop, can't drop up, merchant yard on own world only, warship yard refuses
  cargo, route refusals). Checked in headless Chrome on `dist/galaxy.html` (1300×850 and 412×915: panel, merchant yard dialog, merchant
  designer → built, trade map planning and saving, resource highlight, 3600× for ~24 game hours: trips leave every 90 min, come home after
  12–15 h with pay, Bo collects tolls; Diplomacy window; no page errors). No battle code changed; bench 1,000 vs 1,000 unchanged (4.30 MB).
  Not done (told the owner): trade routes aren't drawn on the main galaxy map, merchants carry weapons uselessly (nothing attacks them until
  piracy), bots don't trade or answer trade proposals (they decline everything as before).

**Citizens, species, dynamic bounty, 40,000 start, choose your starting world (owner, 7 Dec 2026: "can you make it so when a
player joins the game they can choose their own planet out of the starting planets. my players asked to make their own alien
species when they spawn in they get a portrait that will just be blank and a random aliens species name they can rename the species
and upload a picture for what the alien looks like that other players could see or would that risk getting viruses on our server?
also i want to do more of an economy, my players complained that big players can too easily kill smaller players so i want to
introduce a dynamic bounty… starting at 20% for having 1 world and reducing down to 10%… (a 5 planet player versus a 10 planet
player would be similar to a 25 planet player versus a 50 planet player)… players should start with 40,000 credits. for the income
of a planet it should be based off its citizens, worlds will automatically make a housing dome every 6 hours and these increase max
pop the population will always increase by 1% of empty pop space per hour. players will be able to buy housing domes… cloning vats
which can make population at a flat rate… the costs of both these buildings should pay for themselves in 30 hours. citizens of a
players species produce normal tax plus an equal amount as royalties (so double tax)… if player 1 takes player 2's world player 1
will get the same amount of tax as player 2 would… only a players home world starts with a players species all militia owned worlds
come with their own species. when a world is conquered… to introduce his own species… they have to build cloning vats and even then
new citizens (the 1% of empty space are created at the ratio that already exists on the planet) later ill introduce a trade system and
a immigration system")**, **live 7 Dec 2026** (owner: "Great work, make it live"; only new games get citizens: the running 2.0 save has no `world.citizens` and keeps fixed incomes and the flat 10% until he replaces the game on `/admin`). Asked first (AskUserQuestion): bounty = **"Compare to the victim"** (offered:
killer's worlds on a log scale reaching 10% at 16/32/64 worlds, or killer ÷ victim); world size = **"Lanes still count"**; portraits =
**"Safe uploads + admin remove"**; militia = **his own words: "militia were actually too strong some players with good designs got a
fast start and other players with bad designs were crippled to handle this the double starting money and admiral ship should help can
you also make the starting planet income 4000 worth of citizens so taking planets makes less of a difference"** (militia unchanged:
20,000 + 12 h of the world's starting income). Supersedes the 2.0 decisions "income from hyperlanes", "home 850", "bounty 10%" and
"start 20,000" for new games; 2.0 saves keep them.
- **Mode**: `createWorld` calls `setupCitizens` (`src/world/citizens.js`); a world with `world.citizens` uses citizen income, the
  dynamic bounty and home choice; 2.0 saves have none and keep fixed incomes and the flat 10% (tests for older rules strip them with
  `noCitizens` in `tools/test-world.mjs`).
- **Numbers** (`economy.js`): `STARTING_CREDITS` **40,000**; `CITIZEN_TAX` 1 + `CITIZEN_ROYALTY` 1 cr/h per citizen; `HOME_CITIZENS`
  **2,000** (= 4,000 cr/h); other worlds start with `planetIncome(lanes)` natives (so a 3-lane world still pays its holder 420);
  `DOME_CAPACITY` 100 (worlds start with just enough domes), `AUTO_DOME_HOURS` 6, `POP_GROWTH` 0.01 of empty housing an hour,
  `VAT_RATE` 10 an hour; `BUILDING_PAYBACK_HOURS` **30** sets both prices: `DOME_PRICE` **820** (own species, tax + royalty, filling
  at 1%/h: 2 × 100 × (30 − (1 − e^(−30K))/K)), `VAT_PRICE` **8,100** (2 × 10 × (30²/2 − K·30³/6): the vat's citizens take housing
  natural growth would have filled; 9,000 without that term measured 8,130 of 9,000 back in 30 h); `MAX_BUILDING_ORDER` 100.
  Bounty `bountyRate(killerWorlds, victimWorlds)`: `BOUNTY_EVEN` 15% at equal worlds, `BOUNTY_MIN` 10% at ≥ `BOUNTY_SPAN` (4)× as many,
  `BOUNTY_MAX` 20% at ≤ ¼, log scale between (only the ratio matters: 5 v 10 = 25 v 50 = 17.5%), militia = 1 world, worlds counted when
  the bounty is paid (before the capture). My defaults, told to him: equal = 15%, span 4×.
- **Data**: `world.citizens[planetId] = { d domes, v vats, p { speciesKey: n } }` at the **top level** (worldSync re-sends a planet
  whenever it changes; this way only the small citizens entries change at each count: ~1.8 KB, 300 B gzipped, for 45 worlds);
  `world.species[key] = { name, owner, img? }` (`p<id>` a player's, `n<planetId>` natives, owner null, no royalties); `world.popTick`;
  `pl.homeSet` (false for people at the start, absent for bots and late players).
- **Rules** (`citizens.js`): population is counted on a **fixed grid** of game time (`POP_STEP_HOURS` 0.1, `census(world, tick)`): vats
  first (holder's species, while there's room), then 1% of the empty housing fills at the species ratio, numbers rounded to 0.001;
  every 60th count (6 h) every world gets a dome. `advanceTo` → `accrueCitizens`: income constant between counts (`citizenRates`:
  holder's tax + species owners' royalties, × bot multiplier, nothing for knocked-out players), so one 30-hour jump and hundreds of
  small steps give the same citizens and credits (test). `incomeOf` / `worldIncome(world, P)` (holder's tax) / standings, balance
  snapshots, map tooltip, panels, capture log "+N cr/h" use it. Natives grow on militia worlds too. `capture`: vats destroyed (logged
  "N cloning vats destroyed"), domes and citizens stay. `buyBuildings(world, pid, planet, 'dome'|'vat', n)` (instant, holder only),
  `renameSpecies` (1–30 chars, unique), `setSpeciesPortrait`, `chooseHome`/`homeChoices`/`mayChooseHome`: a person who hasn't built
  anything swaps starting worlds with an untouched seat whose player hasn't either (open or named, never a bot); the citizens record
  (domes + own species) goes with each player; keeping your own or building a shipyard / defence / dome settles you.
  `payKillBounties` multiplies each killer → victim amount by `bountyRate` (unclaimed/razed shares too); log "Bounty (10–20% of what
  each destroyed, by worlds held)". Late players get a species and 2,000 citizens (`addLateCitizens`). Species names: syllable
  generator (`speciesName`), seeded.
- **Server**: actions `buy {planet, kind, count}`, `home {planet}`, `speciesName {name}`. **Portraits** (`server.mjs` "species
  portraits"): the page crops to a square, redraws at 256×256 and re-saves as WebP (JPEG fallback) ≤ 60 KB (`src/galaxy/species.js`
  `shrinkPicture`), so only pixels leave the browser; `POST /api/portrait {data: base64}` (session, same origin, one per 3 s) keeps it
  only if its own bytes are a PNG/JPEG/WebP (`sniffImage`, header + size parsed), ≤ 64 KB, ≤ 512×512; SVG and anything else refused;
  stored as `DATA/portraits/<seed>-p<id>-<sha1 12>.<ext>` (old one deleted), `species.img` = that name. `GET /api/portrait/p<id>/<img>`
  (players or admin; only the file the world names) with its image type, nosniff, `default-src 'none'; sandbox`, private 1-year cache.
  Nothing on the server opens or runs it. `/admin` **Species pictures** section (`remove-portrait {player}`).
- **Page**: world panel **Citizens** section under the facts (species rows with portraits and shares, housing, next dome, growth,
  tax/royalty line; your worlds: Housing dome / ×10 / Cloning vat buttons); Income row says "tax"; **Species** button in the top bar →
  `#species` (your species: portrait, Rename, Upload/Change picture; every player's species; a clicked species first);
  **Choose your home world** dialog (`#homepick`: SVG map of free starting worlds + list, Move to / Keep) after the name/colour dialog
  online, at start / Playing-as change in the hot-seat page. Tutorial: "Worlds and credits" rewritten, new "Citizens and species" page,
  bounty line. Patch notes: six Citizens/Species/Bounty/Starting out lines in Version 3.0.
- Measured (`/tmp`-style `econ/run.mjs`: bots, stand-in battles, 5 days, per normal player; bots buy no domes or vats): 4 bots seed 5:
  income day 0 4,000 → day 5 8,363–21,051 (old fixed rules: 850 → 3,350–5,470), galaxy citizens 20,440 → 46,839 (auto domes alone),
  own species at home 2,000 → 2,803; 6 bots seed 9: 4,000 → 6,984–19,394 (old 2,310–4,930). Hourly world update to a page ~1.6× bigger
  (31–75 KB vs 18–41 KB ungzipped), mostly because richer players field more ships; the citizens part is ~300 B gzipped. Told the owner:
  incomes roughly double over 5 days from automatic domes alone, and domes/vats keep paying after their 30 h, so they compound.
- Tests: `tools/test-world.mjs` "3.0: citizens…" (start, 4,000 income, natives by lanes, unique names, exact hour, jump = small steps,
  dome every 6 h, 1% growth, royalties to the species' player when another holds the world, dome/vat buys and refusals, vats make own
  species and new citizens follow the mix, dome and vat pay back in 30 h, capture destroys vats keeps domes/citizens, bounty 20/10/15%,
  2.0 save flat 10%, home choice swap/refusals/settling, species rename/portrait, late player, 2.0 save fixed income);
  `tools/test-server.mjs` (buy, refusals, species name, real PNG round trip with headers, logged-out 401, wrong name 404, rate limit,
  SVG/oversize/over 64 KB/exe refused, admin lists and removes). Checked in headless Chrome on `dist/galaxy.html` (1300×850 and 412×915:
  home picker and moving, dome buy, mixed world panel, picture upload → WebP 2.4 KB, rename, native species card, tutorial; no errors).
  No battle code changed (bench not needed).

**Admirals: one fleet per world, levels, orders; no crowding tax; Edit replaces Sell (owner, 7 Dec 2026: "version 2 was good but
there were too many fleets late game and my players wanted special ships that give fleet wide bonuses and experience gain… each planet
gets an admiral when the first shipyard is built on that planet by a player that can be named he will command a special ship that starts
off as a premade design worth 10,000 credits (but this can be redesigned at any point) he will level up once his fleet destroys 200,000
credits worth of ships and he will get a ship worth 20,000, then 400,000 for 40,000 and so on… bonuses but we will do that later. ships
made on a planet cannot leave without their admiral. if an admiral is defeated he will not die (if an admirals ships is destroyed in a
battle there will be a teleport animation and the ship disappears…) he will retreat to his planet (via hyperlane travel) gather his ships
that have been produced there and leave again. admirals will be controlled by the ai but players will be able to tell them to attack
certain planets defend or fight specific players. if an admirals planet gets taken and his fleet is defeated the entire fleet will
disappear and the new owner of his planet can make a new admiral but if the old owner takes it back the old admiral will return… as soon
as the first shipyard is built. there will be no shipyard tax… the sell button will be changed to edit button this can change a shipyard
to any design and you pay the difference if it costs mores if it costs less players do not get money there is no limit… and it takes 5
minutes")**, **live 7 Dec 2026** (owner: "great work make it live"; only new games get admirals: the running 2.0 save has no `world.admirals` and keeps the 2.0 fleet brain until he replaces the game on `/admin`). Asked first (AskUserQuestion): levels **"On top each time"** (200k for L2, +400k for L3 = 600k,
+800k = 1.4M…); defeated = **his own words: "if his ship is destroyed but his fleet wins the battle he continues to command the fleet as if
his ship survived, if his ship lives and his fleet is defeated he counts as defeated and retreats to his home planet with whatever surviving
ships he has"**; reinforcements = **"'Come home' order"**; 2.0 fleet rules (turn-taking locks, no arriving late, tie-break, pinned) =
**"Keep them all"**. My defaults, told to him: flagship free, a redesign may cost up to the level's budget (needs thrusters), counts from his
next battle; random name, renamable; name/level kept for his return; militia and defences have no admirals; an admiral's credit = his
player's destroyed × his ships' share of that player's damage (`dealt`); a ready-made flagship is swapped for the next level's
automatically, a custom one is kept (log says redesign it).
- **Mode**: `createWorld` sets `world.admirals = {}`; 2.0 saves have none and keep the 2.0 fleet brain (`dispatchRound`); tests for 2.0 rules
  run on `create2World` (admirals deleted), 1.0 ones on `createWorld` (auto off, admirals deleted).
- **Data**: `world.admirals[id] = { id, owner, planet (home), name, total, level, ship (design id, `flagship: true` on the design), custom, at
  (world parked at | null), fleet (id while flying | null), order { kind: none|attack|defend|player, to }, recall, active }`. Garrison stacks
  and fleets carry `adm`; `addShips(…, goal, adm)` merges on it. `advanceTo` tags built ships with the world's admiral (`admiralOf`).
- **Rules** (`world.js` "3.0: admirals"): `ensureAdmiral` from `buildShipyard` (new, or the old one reactivated with level/name).
  `admiralRound` replaces `dispatchRound`: each parked admiral takes every flyable stack of his at that world (`armada` adds the flagship for
  speed); `admiralPlan` = Come home (`recall`) → `sendAdmiralHome`; no ships away from home → home; no ships at home → wait (`'home'`);
  defend W (stay when there) / attack W / fight player (nextHop `foe`: only that player's worlds are targets and the route goes through
  anything, like a goal) / none (2.0 seeking; **since 8 Dec 2026 none and fight-a-player use the war planner, see above**); finished/impossible orders are cleared and logged. Then `nextHop` + `mayLeave` (pinned,
  lateForSiege, tie-break) + `setOff(…, speedShips)`. Arrival at a friendly world parks him (`parkFleet`; home = gathers waiting ships,
  clears recall); `settleSwap` parks turned-back admirals. Safety net: an admiral neither parked nor flying goes home (or disbands).
  `homePlan`: lanes through friendly worlds only, else `retreatPlan` (straight, lane speed). Battles: `siegeParties` counts parked admirals
  (`flags`), `planEvent` adds a group `{ design: A.ship, n: 1, flag, adm }` per admiral (parked or in a siege fleet) and `adm` on stacks/fleet
  groups. `siegeEnds`: flag groups never lost (no kills/bounty, not put back in garrison or fleet), an admiral fleet on the winning side is
  released even with 0 ships; `fallBack` of an adm fleet → `sendAdmiralHome` (home lost → `disband`); `capture`/`sendHome`: parked admirals
  and adm stacks of the losers: home world fell while there → `disband`; home world fell while away → ships waiting there lost, he carries on;
  forward base → home with survivors. Planned event `'strand'` (an empty admiral fleet reaching a hostile world) → home or disband.
  `grantAdmiral` after each battle (`levelFor`, `flagshipBudget`, `levelStep` in `src/shared/flagship.js`). API: `setAdmiralOrder`,
  `renameAdmiral`, `setFlagship` (≤ budget, must have thrusters, `null` = ready-made), `admiralWaits`, `admiralShips`, `waitingFor`, `admiralsOf`.
- **Ready-made flagships** `makeFlagship(level)` (`src/shared/flagship.js`): symmetric lozenge hull, armour edge (heavy at the nose), guns
  cannon/laser/PD round the edge, thrusters (mega when the back columns run out) for map speed ≥ `FLAGSHIP_SPEED` 14, then plating upgrades
  with money left: L1 30×13 9,993 cr (49 guns), L2 19,996, L3 38,416, L4 64,431 (under budget from L4: gun slots run out).
- **Economy**: `SHIPYARD_CROWDING_VALUE` Infinity (surcharge 0). `editShipyard`/`quoteEdit` (`EDIT_HOURS` 5 min, job kind `'edit'`,
  `y.editAt`, `yardIdle(y)` replaces the `sellAt` checks; price = max(0, shipyard price of new − of current design at today's prices),
  finishes onto the world's build clock); `sellShipyard` and the sale gap are gone (`cancelSale` and the sale job kept for 2.0 saves).
  Bots spread yards to the world with the fewest (every world gets an admiral).
- **Sim/viewer**: scenario ship `flag` → `e.flag` (declared in `makeEntity`); hub lost / all blocks gone / disarmed → `teleport(e)` (dead,
  t1, blocks cleared, no wreck, explosion 13, `this.teleports` → `meta.teleports [[ship, tick]]`). `readBattle` adds `dealt` per group.
  Viewer: `model.tele` (no death fireball), `drawTeleports` (1 s shimmer + closing ring and motes on the ship, then white flash, beam of
  light, ring flung out, sparks), `TELE_PRE` 10 / `TELE_POST` 18 ticks. Bench 1,000 vs 1,000 identical shot for shot to `origin/v3-dev`
  (143:81, 244 s, 4.30 MB).
- **Server**: actions `edit {planet, yard, design}`, `admiral {admiral, order}`, `renameAdmiral`, `flagship {admiral, design|null}`; `sell`
  unknown, `dest`/`destAll` refused in admiral worlds.
- **Page**: world panel **Admiral** section right under Ships here (`admiralPanel`: name + Rename, level bar, Where / Orders / His ship /
  With him / Waiting at home, Nearest enemy / Attack… / Defend… (pick on the map: `admPick` + `destPick`) / Come home / Fight a player
  select, Redesign his ship… (designer `mode: 'flagship'` with `budget`, starts from his current ship via `start`) / Ready-made ship);
  shipyard **Edit** buttons + "changing to X" status, the yard dialog's `'edit'` mode (Change, price / free / builds this now) and designer
  `mode: 'edit'` (`editFrom`); Destination section and Next fleet row hidden; map arrows = parked admirals' next hop (`nextAdmiralMove`);
  fleet panel/tooltip "Admiral X's fleet", orders, home; overview "Your admirals". Tutorial: shipyards page, "Admirals lead your fleets",
  "Giving your admirals orders". Patch notes: six Admirals/Shipyards lines at the top of Version 3.0.
- Measured (stand-in battles, bots): 4 players 5 days ~39–42 admirals, ~100 battles, 5–11 disbands, 2–5 returns; 6 players 58 admirals; no
  stray stacks or admiral-less fleets. Seen in a preview galaxy: an admiral who keeps winning leaves early with few ships while ships pile up
  at home (130 waiting vs 34 with him after 30 h): that's what Come home is for (told the owner). Real battle 100 v 75 + flagships (8 seeds):
  the losing side's flagship teleports out every time (13–141 s).
- Tests: `tools/test-world.mjs` "3.0: admirals" (first yard brings him, waits with no ships, leaves with all, new ships wait, orders and
  refusals, foe targets, rename, Come home through friendly worlds and gathering, beaten → home, ship lost but won → carries on, home taken
  while there → gone and nothing left, new holder's own admiral, retaken → returns with level, level thresholds and budgets, ready-made costs,
  redesign refusals, 2 bot games' consistency, a real battle's teleport with no wreck); crowding and selling tests replaced by no-tax and
  Edit tests; `tools/test-server.mjs` (Edit, admiral orders/rename/ship refusals for others, `dest` refused). Checked in headless Chrome on
  `dist/galaxy.html` (1300×850 and 412×915; panel, Attack pick, Fight a player, Edit dialog, fleet panel, tutorial, flagship designer; no
  errors). Replay sent: "Admiral's ship teleports out".

**Live 6 Dec 2026: block health ×3, battle speed ×1.5, shields +75%, the dance switched off (owner, 6 Dec 2026: after
replays of his real battle Moriophe Minor b21848 re-fought at ×3 health / ×1.5 speed / old movement ("the 3 times health battle…
actually looked a lot better perhaps the dance mechanic is not needed"), an even custom fight, then mixed fleets with plasma, flak,
carriers, flankers and raiders: "unfortunately just use the old movement i don't like the dance at the moment"; then "ok lets do
health times 3, speed times 1.5 (missiles double that), shields + 75% both recharge and total and make it live")**, **live 6 Dec
2026**. Supersedes the numbers in the entry below: `BLOCK_HP_MULT` **3** (hub 180, armour 330, heavy 810 (9 cr), frame 135,
thruster 180, guns 900, plasma 2,250, flak 600, bay/shield 135, rift 60); `BATTLE_SPEED_MULT` 1.5 and missiles 66 unchanged;
`SHIELD.capacity` **13,125**, `regen` **262.5** (version 2 × 1.75: pool 13,125 / 20,595 / 58,627 / 261,878 at 1 / 2 / 10 / 100,
refill 263 / 398 / 1,045 / 4,160); **`DANCE.on` false** (code kept; the dance test switches it on). Side effect: a generator's blast
(200 peak) now kills 135-hp blocks only ~3.6 from its centre, so generators never chain and the "too close" warning can't fire
(test now checks it follows the numbers). Stance hints, tutorial line and designer speed tooltip back to version 2 wording (no
dancing). Measured (`/tmp/work/rebuild.mjs`, old movement, ×3): Moriophe Minor flamesoldier won all 3 (Rowans 0 of 124 left),
306–428 s, 32–38 s compute (real: Rowans won, 9.5 s compute); even custom fight 223k vs 218k flamesoldier won 3/3, 191–408 s; mixed
fleets 552k vs 473k: two 15-min time limits (6 v 10, 8 v 9 left) and a rout at 695 s (7 v 7); most deaths in the first ~3 min, then a
long tail, so expect more battles to end on the time limit. Bench 1,000 vs 1,000: 244 s (the bench's limit), 15.0 s compute, 6.05
ms a tick, missiles shot down 57%, replay 4.30 MB gzip. Patch notes: dance lines removed, health ×3, heavy armour 810, shields +75%.
Replays sent: "Moriophe Minor re-fought - health x3 speed x1.5 old movement", the even fight with and without the dance, "Mixed fleets
- plasma flak carriers flankers raiders - health x3 speed x1.5".

**Battles are a dance; block health ×2; heavy armour 9 cr / 270; shields +50%; battle speed ×1.5 (owner, 6 Dec 2026: "the number 1
complaint I had about version 2 was how the ships moved not elegant at all just like a big blob of ships crashing into one another…
Can you make two opposing sides do a literal Victorian era line dance like a waltz… start both sides in their normal positions. I want
it to look closer to a dance than a mash of ships. To survive the new combat system change all ship blocks to double the health thats
everything but not rockets or fighters. Blocks might need more than double and you may need to increase ship speed. also heavy armour
made normal armour not worth it so make it cost 9 and have 270 health (before increasing it with all other blocks)")**, on `v3-dev`,
**not live; see the entry above for what went live**. Asked first (AskUserQuestion): dance = **"Lines, then couples"** (offered: passing lines / waltz couples / promenade /
lines then couples); stances = **"Stances set where you dance"** (offered: that / replace all / only close-in stances dance);
shields = **"Give shields a 50 % bonus"** (his own answer; offered blocks only / double); speed = **"Missiles stay double"** the
fastest ship if the cap goes up.
- **The dance** (`battle.js`, `DANCE` exported, `DANCE.on` false = version 2 movement for tests; constants `DANCE_*`). `initDance()`
  on the first tick: per side, rows by stance (`DANCE_ROW`: Charge/Flanker/Raider/Brawler 0 front, Front line/Escort 1, Artillery/
  Skirmisher 2 back), each row sorted along the line (perpendicular to own centre → enemy centre) and matched by place to the enemy's
  same row (else all of them): the ship opposite is its `partner`. Phases `e.dance`: **0 opening pass** (`danceSteer`: on along `dux/duy`,
  steering so the partner is on its right shoulder at `max(hull clearance, min(DANCE_PASS_WIDE 240, prefRange))`, guns on the partner
  (`face` = `holdFacing`) once in reach; back row at `DANCE_PASS_SPEED` 0.8), until `DANCE_RUN` 60 + both hulls past it; **1 casting
  off** (turns left, away from the partner, until heading back, at most `DANCE_WHEEL_T` 15 s); **2 waltz**: round the middle of the
  couple (mutual partners) or round the partner (if it dances with someone else), distance = the smaller of the two stances' `prefRange`
  but at most what goes round in `DANCE_PERIOD` 30 s at `DANCE_WALTZ` 0.85 of the slower one's speed, every couple turning the same way
  (`DANCE_SPIN`), radial pull `DANCE_PULL` 0.8/s, couples drifting round the middle of all armed ships the other way at `DANCE_DRIFT` 0.2
  of speed (the ballroom's line of dance), hull facing the partner. `dancePartner()`: a dead / disarmed / routed / allied partner is
  replaced by the nearest enemy (targets + `DANCE_LOOK` 24 sampled) scored distance + 300 × its `dancers` − 150 if free; a free one
  takes the hand (mutual). Defences never dance: a ship with only defences to fight uses its stance's movement as before (fortress
  navigation, `navHeading`, unchanged). The partner goes first in the guns' target list; flank/raid/charge skip `pickGoal` while dancing.
  New entity fields `partner dance dancers dRow dux duy dT`; `this.midX/midY` from `teamStats`; `lastClosing` kept fresh while passing.
  Stance hints (`STANCE_INFO`) and the tutorial's stance line say where each stance dances.
- **Health**: `BLOCKS` keep the version 2 numbers (heavy armour now **270 hp, 9 cr**, was 240 / 7) and every block's hp is ×
  **`BLOCK_HP_MULT` 2** at load (hub 120, armour 220, heavy 540, frame 90, thruster 120, guns 600, plasma 1,500, flak 400, bay/shield 90,
  rift 40). Missile `hp` (90) and fighters (600) unchanged. Side effects: a cannon shell (500) no longer kills a heavy armour block
  (test updated to `floor(500 / hp)`); a laser burns ~1.8 armour blocks (was ~3.6); shield generators chain only within ~6.6 blocks (was
  ~10.5; test moved the second generator closer); cook-off scaling (`LANCE_COOK_SCALE`) follows the plasma hp so units still chain.
- **Shields +50%**: `SHIELD.capacity` 7,500 → **11,250**, `regen` 150 → **225** (pool 11,250 / 17,653 / 50,252 at 1 / 2 / 10).
- **Battle speed ×1.5**: `mobility(thrust, mass, w)` in `blocks.js` (shared by `refit` and `analyzeDesign`): `travel` = the version 2
  speed (2.5–22, still the galaxy map's: `registerDesign` stores `a.travelSpeed`), `maxSpeed`, `turn`, `agility` = version 2 ×
  **`BATTLE_SPEED_MULT` 1.5**. Designer Top speed shows "map · battle". Missile and guided `speed` = 44 × 1.5 = **66** (owner's rule:
  twice the fastest ship). Missile hp left at 90: PD does 45 a burst, so hp only matters in steps of 45; bench shot down 60% both before
  and after.
- Measured (`/tmp`-style `scen.mjs`/`run.mjs`: generated mixed fleets with every stance, 125 a side (24 Charge corvettes, 20 Raider
  frigates, 16 Flanker destroyers, 20 + 16 + 10 Front line frigates/destroyers/cruisers, 8 Artillery cruisers, 6 Skirmisher destroyers, 4
  Artillery battleships, 1 titan), `makeVersusScenario`, seed 1–3): **why ×2 health doesn't double life**: half the ships are gone 36–39
  s after first contact with version 2 movement, 39–45 s with the dance at ×2, 49–54 s at ×3, ~70 s at ×4 (the lines take ~30 s to
  meet; at ×1 with the dance 43 s). Ships that reach the waltz: 61–62% at ×2, 75–76% at ×3, 84–85% at ×4; ship-time passing / casting
  off / waltzing 58–60 / 2 / 38–39% at ×2. Owner asked for ×2: kept, ×3 offered as an option (replay sent). Speeds of the generated
  designs (version 2): corvette 17.5, frigate 13–20, destroyer 5–10, cruiser 10–12, battleship 6.9, titan 4.9, so waltzes at full stance
  distance took 1–4 minutes a turn before `DANCE_PERIOD` and ×1.5. Many ships end up crawling at 2.5 × 1.5 with their thrusters shot
  off. Test couples (6 v 6 unkillable Front line frigates): all 12 pass their partners, every couple goes round ~11 times in 290 s.
  Bench 1,000 vs 1,000: battle 124 → 244 s (the bench's 240 s limit), compute 9.1 → 15.9 s (6.4 ms a tick, was 7.1), survivors 192:84 →
  44:24, PD bursts 23k → 180k (ships come into PD range now), missiles shot down 60% → 60%, replay 2.41 → 4.50 MB gzip.
- Tests: `tools/test-designer.mjs` "the dance" (first partner opposite, everyone passes, couples go round > once, all the same way;
  fails on the old code: no partners); the stance movement tests switch `DANCE.on` off; shield numbers, cannon-vs-heavy and generator
  spacing tests follow the new numbers. Patch notes: Battles / Ships / Shields lines and the missile line (66) in Version 3.0.
  Replays sent: "Dance BEFORE - version 2", "Dance AFTER - health x2", "Dance AFTER - health x3 option", "Dance up close - small battle".

**Rift engine 300,000; cannons 300 cr, a shot every 3 s (owner, 6 Dec 2026: asked what the rift should cost, "i'm thinking it
needed a nerf?"; then "We could probably make them twice as expensive. I also want to make cannons twice as expensive but increase the
fire rate to 3 seconds a shot… rift engine ships with other ships in front of them fight a pure fleet"; then "Maybe make the cannons
cost 300 then and make both live")**, **live 6 Dec 2026**. `blocks.js`: rift block `cost` 15 → **30** (300,000 a unit), cannon `cost`
120 → **300**, cannon `cooldown` 9 → **3** (500 a shell unchanged, so 3× damage a second for 2.5× the price). 2.0 balance data first
(shown to him): rift engines destroyed 0.28 cr per credit fielded (bays 0.42, flak 0.37, cannons 0.35) but rift-carrying ships survived
95% (712 appearances, 38 lost) and traded 27.2M destroyed for 9.6M lost (everything else 0.88:1); flamesoldier's "Skin and Bones
Wizard" (d18467, 183,552 cr, a rift engine + 1 guided launcher, Skirmisher) 640 fought, 27 lost, 3.75 destroyed per credit lost; cause
offered: they hang back at 540 (the 3 Dec `stand` 900 rule), beyond cannons/lasers/auto guns; options offered (price, stand closer,
weaker rift); he chose price. Measured (`/tmp`-style `rift3.mjs`, ~1.5M cr a side priced at each run's block costs, 3 seeds; armed
value left rift side / pure side): 2 or 3 Skin and Bones (place Back) + Razgriz + Spear Rogues (place Front) vs Ark Birds, Bifurcators,
flagship sorcerers, Broadside Paladins (d351, 5 cannons) and Razgriz: today 10/21, 0/8, 0/16 (pure side narrowly every time); rift 300k
+ cannon 240 / 3 s 11/69, 0/24, 0/34; rift only 42/12, 0/39, 0/44; cannon only 55/12, 35/18, 4/34 (2–3 rift ships, so lumpy); **as
live (cannon 300)** 11/72, 15/48, 6/53. Cannon check, equal value, Broadside Paladins vs Spear Rogues: old 19/48–50 → 240 cr 36–38/17 →
300 cr 16–23/8–11; vs Frontier Assault Ships: old 4–9/9–19 → 240 cr 66/17 → 300 cr 59–61/18 (cannon ships much stronger; told the
owner). Bench 1,000 vs 1,000: battle 124 s, compute 7.1 s. Tests: the rift test's rift ship made unkillable (120 frigates with 3 s
cannons killed it before its first release); `test-world` gives player 0 100,000 cr before the second shipyard (the generated
corvette's yard got dearer). Patch notes: two lines in Version 3.0. Replays sent: "Rift fleet vs pure fleet: BEFORE / AFTER" (the
AFTER at cannon 240). Aegis fortresses not regenerated (owner's rule), their prices just follow.

**Missiles: speed 44, health 90, live (owner, 6 Dec 2026: "lets go 44 speed double that of the fastest ship but pd is weak now so
can you change the health of missiles so 69% still get shot down like the old version 2 but at 44 speed, then make it live")**,
**live 6 Dec 2026**. Missile and guided `speed` 46 → **44**, `hp` 150 → **90** (PD does 45 a burst, so 2 bursts instead of 4). Measured
first (`mis.mjs`, env `MHP`, speed 44, 2 seeds; overall share shot down = guided + unguided): version 2 (speed 23, hp 150) vs 164 Scarabs
was **54%**, not 69% (told the owner). At 44: hp 150 → 44% shot down by Scarabs, mmw vs 12 Craven Cubes 1 win / 1 both broke; hp 135 →
52%, Cravens win both; **hp 90 → 65%**, Cravens win both (Craven Cubes carry 8 PD, so weaker missiles help them too), Scarabs still lose
to mmw (296–309 of 357 left, 167–190 s); hp 45 → 73%. Told the owner the trade-off (AskUserQuestion); **he chose hp 90.** So missiles no
longer beat Craven Cubes 1-on-1 and Scarabs still don't beat missile boats (they can't catch kiting Skirmishers). Bench 1,000 vs 1,000:
battle 172 s, compute 7.9 s, heavy missiles shot down 51% (1,786 of 3,486), hit 47%. Tests pass. Patch notes line rewritten (44, 90
health). Replays sent: "Missiles (speed 44, 90 hp) vs Scarab Berserkers", "… vs Craven Cubes". The two entries below (69, then 46) were
steps on the way, never live.

**Missiles twice as fast again (owner, 6 Dec 2026: "missiles were very slow and the issue was that leigh built cravencubes on
skirmisher stance and they could run away from missiles. they are faster now but missiles still seem slow make them faster")**,
on `v3-dev`, **not live**. `blocks.js` missile and guided `speed` 34.5 → **69** (3× 2.0's 23); guided `turn` left at 0.6, so its
turning circle is now ~115 blocks (scaling `turn` to keep 58 made no difference to hits: 0.85–0.88 both). Craven Cube (Leigh,
d7126, 29,232 cr titan, top speed 21.9, Skirmisher, flak/lasers/plasma/bays/auto guns, 2 shields; 935 fielded, 4 lost in 2.0)
added to `/tmp/work/designs.json`. Measured (`/tmp`-style `mis.mjs`: 40 magic missile wizards vs 12 Craven Cubes, ~360k a side,
2 seeds; 34.5 / 46 / 69): guided missiles hitting 0.81–0.82 / 0.85–0.86 / 0.88, shot down 0.18–0.19 / 0.14–0.15 / 0.12, mean
flight to a hit 28–31 / 16–20 / 13–14 s, battle 72–81 / 49–59 / 38–48 s (wizards win all of them, the Cravens rout). vs 15
Bifurcators: hits 0.88 → 0.94, battle 35 → 24 s; vs 12 Razgriz (PD): 0.65 → 0.79, battle 83 → 44 s. Faster missiles spend less
time in point-defence range, so missiles get stronger against PD too (told the owner). Bench 1,000 vs 1,000: battle 174 → 175 s,
compute 13.1 → 13.3 s, heavy missiles shot down 43% → 33%, missed everything 40 → 12. Tests pass unchanged. Patch notes line
reworded ("three times as fast as in version 2"). Replays sent: "Missiles vs Craven Cubes: BEFORE / AFTER".

**Missile speed set to 46 (owner, same day: "the missiles now beat the craven cube comfortably as they should counter the craven
cube. but maybe they are to fast now. the scarab berserker was a mostly point defence ship it should counter missile ships can you
test it against the magic missile design until we find the perfect speed")**, on `v3-dev`, **not live**: missile and guided `speed`
69 → **46** (2× 2.0's 23). Designs added to `/tmp/work/designs.json`: `mmw` = magic missile wizard (d723, flamesoldier, 1,009 cr, 3
missile + 4 guided launchers, Skirmisher), `scarab` = Scarab Beserker (d697, 2,191 cr, 10 PD only, Raider), `rogue` = Anti Fighter
Cube Rogue; NB the earlier `wizard` key is "magic missile level 9 wizard" (d16167, 8,895 cr, 33 guided + 6 PD). Measured (`mis.mjs`,
~360k a side, 2 seeds, speeds 34.5 / 46 / 57.5 / 69): 357 mmw vs 12 Craven Cubes: 34.5 both sides break (mmw 63–74 left, Cravens 4–5)
→ **46 mmw win (118–166 left)** → 211–281 → 285–291; Craven 70% + Scarab 30%: same pattern (34.5 even, 46+ mmw win). 357 mmw vs 164
Scarabs: **mmw win at every speed, even 2.0's 23** (Scarabs rout with 18–32 left; mmw lose 1–40 of 357 at 34.5+, ~180–260 at 23,
battles 500–755 s); guided shot down 59% at 23, 41% at 34.5, 32% at 46, 24% at 69. Why: Scarabs (Raider, PD range 80, top speed 22)
can't catch Skirmisher missile boats (also 22, holding ~420 out and running when pressed), so they deal ~nothing; PD only slows the
losing. Also tried at 46, PD `missileDamage` 45 → 90 / 150 (env `PDM` in `mis.mjs`): guided shot down 55% / 70–85%, Scarabs still
lose (mmw 198–299 left), but then the Craven Cubes (8 PD) beat the mmw. **Told the owner no missile speed makes a pure-PD Raider beat
kiting missile boats; asked him how he wants PD ships to counter them.** Bench 1,000 vs 1,000 at 46: battle 157 s, compute 9.4 s,
heavy missiles shot down 41%, missed 28. Tests pass. Patch notes line: "twice as fast as in version 2". Replays sent: "Missile wizards
vs Scarab Berserkers (speed 46)", "Missile wizards vs Craven Cubes (speed 46)".

**2.0's balance data (owner sent `balance-data-2026-12-05.json`, 6 Dec 2026)**: covers only the last ~45 game hours
(recording started 3 Dec; 103 of 802 battles, BigDog in 78). Findings shown to him: flak 55% of ships destroyed and the
biggest weapon spend (27%); rift engines 16.5% of losses from 712 units, spend 8% → 19% in two days; fighter bays 31% of
damage but 10% of kills, best value destroyed per credit (0.42); PD, lasers, missiles, guided, auto guns ≤ 0.13 per credit;
big shielded ships almost never died (flagship sorcerer lost 35 of 4,647 appearances); BigDog built 94,251 defences (mostly
"Chungus Carrier", a 526 cr defence of two bays), behind the 10–14.7k-ship battles (Xanarvex III 40 min compute, 604 MB
replay); bounty ~3× world income for the top players. Analysis scripts were throwaway (`/tmp`), the file is the owner's.

**Weapon changes against fighter spam (owner, 6 Dec 2026: "fighter bays were way overused which was hard on the server
too lets make flak even better against swarms of fighters more aoe damage… flak damage only stops on blocks but piercers
through fighters and lower the damage to 1% against shields and point defence damage up from 30-45 damage. lasers no longer
have miss chance against fighters either. missile speed increased by 50%"; asked how to make flak better vs fighters (it
already hit every fighter in a blast; blocks hide blocks, fighters never): "Make the aoe for flak up to 35 blocks for
everything which buffs them against ships to but make them prefer to target fighters aswell")**, **live 6 Dec 2026** (owner: "all great changes make it live").
In `blocks.js`: flak `radius` 20 → **35** (ships and fighters), `shieldMult` 0.1 → **0.01**; PD `damage`/`missileDamage`/
`fighterDamage` 30 → **45**; laser `fighterHit` 0.65 → **1**; missile and guided `speed` 23 → **34.5** (guided `turn` still 0.6,
so its turning circle grows 38 → 58 blocks). `flakBurstValue` factor 0.67 → **0.58** (keeps designer firepower at the same
0.79 of measured damage per burst: 492–520 → 754–781 vs ships). `battle.js`: **`flakSwarm()`**, called first in `fireFlak`
when enemy fighters are alive: up to `FLAK_FPICKS` (12) random enemy fighters in range, each scored by enemy fighters within
0.6 × radius (× random 0.8–1.2), the best group whose middle the gun bears on; if it has ≥ `FLAK_SWARM_MIN` (3) the burst goes
off at its middle (`_sx/_sy`), else the old ship pick (and fighters only as the no-ship fallback). Designer flak tooltips say
it. Measured (`/tmp`-style `fight.mjs`: real 2.0 designs from the balance file, ~360k cr a side, `makeVersusScenario`, 15-min
limit, 2 seeds, before → after): 294 Chungus Swarm (4 bays) vs 22 flagship sorcerer (flak titan): titans routed with 5–12
left, swarm 248–251 left → **swarm routs, titans 22/22**, swarm 117–133 left; bay damage 1.43M → 0.11M; flak to fighters
0.27M → 2.4M; compute 4.2–5.1 → 2.6 s, replay 2.6 → 1.9–2.0 MB gzip. 294 Swarm vs 60 Anti Fighter Cube Rogue (48 PD): cubes
win both ways, 127–149 → 83–88 s. 84 Chungus Brood Mother vs 12 Razgriz: Brood won (8 Razgriz left) → **Razgriz wins**, 11–12
left; replay 1.7–1.9 → 1.0 MB. 40 magic missile wizards vs 15 Bifurcators: missiles win both, 40–54 → 32–35 s. 9 FlakBattery
vs 12 Razgriz (both shielded): FlakBattery won (4–5 left) → **FlakBattery routs, Razgriz 12/12** (its flak no longer drains
shields; told the owner). Bench 1,000 vs 1,000: compute 13.04 → 13.06 s, battle 184 → 174 s, missiles shot down 43% both,
missed everything 75 → 40. Tests: `tools/test-designer.mjs` "fighter swarms first" (9 fighters + a gunboat: every burst
among ≥ 3 fighters; 2 fighters: the gunboat; fails on the old code); the Aegis fighter-path test now makes fighters unkillable
too (the fortress's flak shot its fighters down). Patch notes: first lines of the **Version 3.0** entry (`2026-v3`).
Replays sent: "Fighter swarm vs flak titans: BEFORE / AFTER", "Brood Mother carriers vs Razgriz: BEFORE / AFTER".

**Fighters hunt fighters (owner, 6 Dec 2026: "now fighters should really target other fighters i think that would look
really cool too")**, **live 6 Dec 2026**. Before, a fighter always steered for a ship and only shot an enemy fighter
that came within its 60 gun range (`fighterGun`, unchanged). Now `steerFighter` first calls **`huntFighter(i)`** (when last
tick had enemy fighters: `fFoeLast`, a copy of `fFoe` taken before it's rebuilt): keeps its prey while alive and within
`FIGHTER_HUNT` (400) × 1.5, looks again every `FIGHTER_LOOK` (20) ticks, with none every `FIGHTER_IDLE` (15); a look is
bounded: enemy fighters within `FIGHTER_NEAR` (80) of it, at most `FIGHTER_SCAN` (40) fighters visited, else
`FIGHTER_SAMPLE` (16) random fighters, nearest enemy within 400 (taxiing ones skipped). Prey is kept by id: new Fi fields
`uid` (from `this.fUid`), `ft` (prey id, −1 none, −2 looked lately and none), `fi` (its last index; a removal that moves it
means look again). Chasing: head for the prey led by half its time-to-reach (≤ 0.75 s), at **`FIGHTER_BURN` 1.3× speed while
it's more than 0.8 × gun range away** (equal speeds never closed a tail chase); hull avoidance as before. With no prey,
ships as before. Also fixed with it: `objs` (the fgrid's list) was emptied at the top of `updateFighters`, so the grid
couldn't be used during steering; it's now emptied just before being rebuilt. Measured (`/tmp`-style `fight.mjs` battles from
the 2.0 designs, ~360k a side): share of fighter time within 60 of an enemy fighter, counting only moments with one within
400: 294 Chungus Swarm vs 84 Brood Mothers 21.9% → 29.7%, Swarm vs 6 Ark Birds 15.9% → 21.6%; the Swarm's fighters now
put all their damage into fighters (ships 58–73k → 0); outcomes unchanged (Brood Mothers / Ark Birds win). Compute
4.6–4.8 → 5.4 s (swarm v brood), 5.6–6.4 → 5.6 (v Ark), 3.5 → 3.2 (brood v Ark); a first version (3 ring searches to 400
every 5 ticks) took 15.6 s, 67% of it in the search. Search settings (hunt 800, near 150, look 10) made no difference;
the speed burst gave the last few points. Bench 1,000 vs 1,000 identical (no fighters). Tests: `tools/test-designer.mjs`
"fighters hunt fighters" (two enemy fighters 300 apart close to 2 blocks; 299 with hunting off); the Aegis hull-circling
test switches hunting off (its fighters are unkillable, so attackers chased the fortress's fighters forever). Patch notes
line in the Version 3.0 entry. Replays sent: "Carriers vs carriers: BEFORE / AFTER".
**Fair dogfights (same day, owner: "what does pure carrier no flak vs pure carrier no flak look like")**, **live 6 Dec 2026**. A mirror (294 Chungus Swarm vs 294, `fight.mjs` scenario `swarmVsSwarm`) showed the side that wins the opening dogfight
then sweeps: its fighters run out of prey and strip the loser's 45-hp bays (rout with ~290 ships left, all disarmed), while
the loser's fighters keep chasing and do ~0 to ships. The same side won every seed, and it flipped with the code, so two
biases were found and fixed: (1) the near search stopped after `FIGHTER_SCAN` 40 fighters, and the grid is scanned left to
right, so one side found enemies first: the cap is gone (every fighter within `FIGHTER_NEAR` 80 is looked at; profile:
the hunt is ~15% of a carrier battle); (2) fighters later in the list saw prey that had already moved this tick: the chase
now steers by the prey's start-of-tick position (`prey < i` → minus one tick of its velocity). Check: with the ship list
reversed (same positions) the same side now wins (before the fix the winner flipped). Side 0 still wins the mirror (the old
code also gave it a small edge, 1.43M vs 1.12M ship damage), so the start layout favours it slightly and the dogfight
amplifies that. Mirror, alone, old → new: dogfight 35.7% → 48.6%, battle 136 → 185 s, compute 12.5 → 17.3 s (same per battle
second), replay 9.0 → 9.4 MB gzip. Swarm vs 774 Hive wizards (1-bay corvettes): Swarm wins either way, dogfight 20.7% →
26.9%. Swarm vs Brood 4.8 s alone (4.6 before hunting). Bench identical. Replays sent: "Pure carriers, no flak: Chungus Swarm
mirror" and "Chungus Swarm vs Hive wizard".

### The rules as version 3 ended (CLAUDE.md of 2 Jan 2027, word for word)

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

## Version 2.0 (18 Nov – 5 Dec 2026, finished; frozen on `v2.0-stable`)

**Branches.** Version 1.0 is finished (the owner and friends completed their game). Its code is
frozen on **`v1.0-stable` (commit 65fcad7): never change that branch.** `main` is now 2.0. Nobody
is playing, so pushing to `main` is safe, but the owner's rules still hold: **show him first, push
only when he says "make it live"**, and after any big change to how battles play send him a replay
page. When 2.0 is ready he starts a fresh game from `/admin` ("Replace the current game"), so 2.0
doesn't have to keep the 1.0 save playable, only load without crashing.

**Why 2.0.** In 1.0 players had to keep logging on to defend their worlds or catch good moments to
attack. 2.0 makes the game play itself between visits: what matters is ship design, where you
build shipyards, which way you push, and diplomacy, not being online. **Players no longer command
fleets at all.**

**Owner's answers (18 Nov 2026), the plan to build:**

1. **Everything about 3× slower than 1.0**: income ÷3 (home 500 cr/h, other worlds 133–333),
   travel ÷3 (`TRAVEL_SCALE`), the battle hold 30 → **180 min** (owner, 18 Nov 2026; first 90: two build cycles, so a
   defender gets two waves of reinforcements), selling a shipyard and building defences 5 → **15 h**.
   Starting credits and militia strength: settle with the test games (militia is "4 h of income",
   so ÷3 income would weaken it; default: keep its credit value as in 1.0).
2. **Shipyards build every 90 minutes, 5 ships each time** (owner chose 5, not 6). **All
   shipyards on a world build at the same moment**: each world has its own 90-minute build clock
   (not one galaxy-wide clock: spreads server load, less predictable), and everything built
   there leaves together as one fleet. That's ~5× more ships compared with the rest of the
   slowed-down game; the owner accepts it because fleets fight until they die, so battles stay
   manageable, and the server gets 3× longer per battle. **The owner plans to raise weapon prices
   and the shipyard crowding tax** (to encourage more, smaller fleets); set the numbers with the
   test games.
3. **New fleets launch automatically.** Enemies = players you're at war with **and militia**
   (that's how players expand now). Distance = travel time **along hyperlanes**.
   - **No destination set for the world**: go and fight the nearest enemy target: an enemy world,
     or an enemy fleet. Battles only happen at worlds, so "an enemy fleet" means the world it's at
     or flying to (including your own or an ally's world it's attacking: fleets go to defend).
   - **Destination set** (any world, enemy or friendly; set per world by its owner, plus a "send
     every world's fleets here" button like 1.0's rally-all; replaces rally points): go there,
     fighting enemy worlds on the way (1.0's "stop at every world" rule), then keep seeking the
     nearest enemy after arriving. A friendly destination is a gathering point, not a parking spot.
   - **Fleets never sit and build up** (owner: "they fight till they die"). No "stay home"
     setting. The only ships that stay at a world are pinned ones (point 5).
4. **No manual fleet control**: 1.0's Send fleet, Stop at next world, Avoid worlds you don't
   hold and rally points go. Only the server launches fleets (like 1.0's rally fleets).
5. **No more "swap"** (1.0: two fleets fly past each other and take each other's worlds). Aim: a
   tug of war, the front line moving back and forth one world at a time.
   - **Pinned**: any of your ships at a world that an enemy fleet is heading to stay and defend it
     (not only new ships: this also makes a fleet that just took a world hold it while it's being
     counter-attacked). When the threat is gone they launch as normal.
   - **Hyperlanes only**: fleets choose routes along hyperlanes. Normal space only when there's a
     reason, e.g. a beaten fleet with no friendly world to fall back to along the lanes.
   - **Tie-break**, generalised from "two worlds launch at each other at the same moment": whenever
     two enemy fleets are flying at each other's worlds along the same lane, **the one that would
     arrive later turns back** to defend.
6. **Speed matters less on hyperlanes**: lane speed ∝ speed^0.485 (`log2(1.4)`), so a ship twice
   as fast is 40% faster on a lane (1.0: 100%). Normal-space travel and battle speed unchanged.
7. **No battle size cap** (owner: "the game is large space battles"): if the server struggles,
   optimise, don't cap.
8. **Bounty 20% → 10%** (more ships, more fighting). Everything else unchanged: defences,
   selling shipyards, alliances, credit gifts, victory, every battle and weapon rule.

**Build order (agreed):** (1) this section; (2) the slower numbers, 5-ship world builds, softened
lane speed; (3) the fleet brain (auto launch, targets, destinations, pinned, tie-break, lanes
only), removing manual fleet controls; (4) a headless test game with bot players at high speed:
check for a tug of war, battle sizes and server time, set prices from it; (5) map and panels
(arrows for each world's next fleet, "next fleet in N min", front line, patch notes); (6) send the
owner an offline `dist/galaxy.html` preview and a replay of a typical 2.0 battle, then "make it
live", then he replaces the game on `/admin`.

**Progress:** (1) done 18 Nov 2026. (2) done 18 Nov 2026 on branch `v2-dev` (not live): `SHIPYARD_INTERVAL_MIN` 90, `SHIPS_PER_BUILD` 5, world build clock (`nextBuildAt()` in `world.js`: a new or kept shipyard joins the next build moment of the yards already building there, else a full interval), income 500 / 130–330 (steps of 10), `TRAVEL_SCALE` 1/3, `laneSpeed()` in `routes.js` (`LANE_REF_SPEED` 7.7, `LANE_SPEED_EXP` log2 1.4), hold 90 min, sell/defences 15 h, bounty 10%, militia 12 h of income. (3) done 18 Nov 2026 on `v2-dev` (not live), "the fleet brain" section in `world.js`. Owner added: **before a fleet leaves any world it recalculates the nearest enemy**, so fleets move **one hyperlane hop at a time** and decide again at every world (`moveOn()`). `world.auto` (set by `createWorld`; 1.0 saves have none and keep 1.0 rules, so the old save loads harmlessly) turns it on. A world's build moment is an event (`dueEvent` kind `'build'`); `dispatchAll()` runs after every event (and after every player action on the server): every ship that can fly leaves unless `pinned()` (an enemy fleet's next stop is that world, or an enemy besieges it). `nextHop(world, from, who, goal)`: Dijkstra over lanes only; seeking passes only through friendly worlds; target = nearest non-allied world (militia included) or friendly world under threat. Fleets carry `goal` (from the launching world's `P.dest`, cleared on arrival there). Tie-break `settleSwap()`: only possible for fleets launched at the same moment along one lane; the later arrival turns back, and only if nothing else pins the world (a bug where both stayed was found by the 4-day test). Retreat (`autoRetreatTarget`/`retreatPlan`): friendly lane neighbour (where it came from first), else straight through normal space. `setDestination()`/`destinationAll()` (server actions `dest`, `destAll`; any world, not itself); `fleet`/`rally`/`rallyAll`/`stop` refused in auto worlds. Page: Destination section replaces Rally point, Move ships hidden, fleet panel shows the plan. Tests: `tools/test-world.mjs` "2.0: the fleet brain" (1.0 sections run with `auto: false` via a wrapper) incl. a 4-player 4-day game with stand-in battles: lanes only, no swaps, no idle unpinned ships, militia taken, worlds change hands; `tools/test-server.mjs` checks refusals, destinations and that Ann's ships fight by themselves. **Owner's additions to step 3 (18 Nov 2026):** (a) ships that stay at a world (pinned or waiting) **keep their own orders**: garrison stacks carry `goal` (absent = built there, takes `P.dest` when leaving; `null` = nearest enemy; a world id), `addShips(..., goal)` merges only equal goals, battle groups carry it so survivors go back to the right stack; (b) **fleets that fought together split up afterwards**: `dispatchAll` sends one fleet per player and goal; (c) **no arriving late to a siege**: a fleet doesn't set off for a world with a siege unless it arrives before `startsAt`, it waits instead (`lateForSiege`; owner: otherwise a stream of late fleets keeps the defender pinned so it can never strike back); (d) **after a battle the world's holder moves first** (`dispatchAll(world, first)`, fleets marked `first` = that moment are never turned back by the tie-break), so a successful defender strikes back while the attacker's waiting fleet stays pinned to meet it. `holdReason()` says why ships wait ('pinned' / 'siege' / 'nothing'), used by the test and the world panel. Tests for all four in `tools/test-world.mjs` (the priority test fails with the rule switched off). (e) **owner chose: fleets already on their way when a siege starts turn back** if they'd arrive after its battle starts (`turnBackLate()`, called when a siege is created): the leg is replaced by one from the besieged world back to where it came from, timed so the fleet turns round exactly where it is and takes as long back as it had flown (`f.turned` = the besieged world; the tie-break ignores turned fleets; fleet panel tag "turned back"); retreating fleets carry on. Back home it waits (`lateForSiege`). And **sieges hold 3 hours** (`BATTLE_HOLD_MIN` 180, owner, with this). Test in `tools/test-world.mjs`. **Worlds with 3–5 hyperlanes (owner asked, 18 Nov 2026)**: stand-in battle games (`/tmp`-style script, 4 and 6 players, 2 seeds each, 6 days): no rule problems: fleets went straight back to the friendly world they'd just left in 0–14 of 500–900 hops (~1%), never more than 3 hops in a row without a fight, turned back 45–78 times a game. Well-connected worlds are fought over far more (sieges per world: ~0.7 at 1 lane, ~1 at 2, ~3 at 3–4, ~6 at 5 lanes): crossroads are where the front lines meet, a natural reason to defend them; a world's new ships only go for its one nearest target, so on a crossroads the other directions are only covered by destinations.

**Allies checked, dispatch goes round again (owner, 22 Nov 2026: "in version 2 fleets now move on the galaxy map themselves
does that work with allies?"; then "if it doesn't significantly cost more compute or downloads… do it")**, **live 22 Nov
2026** (owner: "make it live"; no patch notes). Stand-in battle games (`/tmp`-style `allies/run.mjs`: 2 allies vs 2 and vs 1, 3 seeds each, plus both allies setting
the same enemy home as destination, 4 days): allies never besieged or took each other's worlds, fleets flew through and
to allied worlds (0–11 times a game to defend one), guests were held to defend (9–71), allies fought side by side
(2–11 battles), never off a lane. Found, not ally-related: `dispatchAll` went round the worlds once, so a fleet leaving a
world later in the round could free ships at one already passed, and they waited for the next event (once in 8 games:
5 ships, 13 minutes). Now `dispatchAll` repeats `dispatchRound` while a round sends anything (cap `DISPATCH_ROUNDS` 8).
Measured (5 games, 4–10 players, 5 days, stand-in battles): a second round sent ships once in 817 events; world-rule time
731 → 787 ms per 5 game days (noise-level; battles are the server's cost); no change to what is sent to players. Test in
`tools/test-world.mjs` ("2.0 with allies", fails with one round).

**A shared ally's world is neutral ground (owner, 27 Nov 2026: asked what happens when two enemy fleets meet at a world
owned by someone allied to both; chose "1", no fighting there: "fighting in a natural ally's home is often not allowed in real
life")**, **live 27 Nov 2026** (owner: "make it live once you're done"), patch notes `2026-11-27-neutral-ground`. Arriving at a
world allied with the fleet's owner was already join/pass with no siege, but `pinned(world, P, who)` counted any fleet hostile
to `who` heading to P, so (Bo allied with Cy and Di, Cy and Di at war) Di's fleet flying in to Bo's world kept Cy's guests there
waiting and, via `underThreat`, made Bo's world a target Cy's fleets flew to "defend". Now a fleet heading to P counts only if it
isn't allied with P's holder (`!allied(world, f.owner, P.owner)`), i.e. only if it will really attack P; sieges at P count as
before. After it, Cy and Di ignore each other there: targets are worlds, never fleets, so each goes for its own nearest enemy
world. Test in `tools/test-world.mjs` (fails on the old code). Stand-in bot games with that alliance setup (3 seeds, 4 days):
identical before and after (225 battles, no idle ships, no ally attacks).

**An owner's ally only holds a world against its own enemies (owner, 28 Nov 2026: his battle b8154 at Fenudis II was
"beaten off" though he lost 39 of 481 ships and Cupcake 189 of 219; "great fix, when its fixed make it live")**, **live 28 Nov
2026**, patch notes `2026-11-28-allies-hold`. Cause (from the downloaded replay): Cupcake routed at ~2:33; his ally Tiffinator
had come to fight Rowans saviour (dead by ~75 s) and was **allied with flamesoldier**, so with Cupcake out no two sides were
enemies and the battle ended; `siegeEnds` kept the world for the owner because an ally that fought (Tiffinator, 30 ships) still
held the field. Now `kept` = some holding defender is at war (`!allied`) with some holding attacker, or no attacker holds the field
(a time-limit or stalled battle still goes to the owner); otherwise the holding attackers are the candidates as before
(`pickWinner`). The owner's allies' ships there leave unharmed through `capture()`/fall back as for any capture. Not caused by the
flak deploy: no flak in that battle, and an interrupted battle reruns from the start with the same seed. Test in
`tools/test-world.mjs` (4 players as at Fenudis: the world goes to flamesoldier, Tiffinator's ships all survive; with Tiffinator
at war with flamesoldier the owner keeps it; fails on the old code).

**Stronger militia (owner, 22 Nov 2026: "militia planets are too easy to take… a fleet worth 10,000 credits with its first
attack… I don't want militia planets too strong though, enough for 1.5 attacks to take it")**, **live 22 Nov 2026**.
`NEUTRAL_GARRISON_BASE` **20,000** in `economy.js`: militia = 20,000 + 12 h of income (was 12 h only: 1,560–3,960 cr).
Only new galaxies (militia is made in `createWorld`). Measured (`/tmp`-style `mil.mjs`: the sim-galaxy bots, 4 players,
real battles, first 30 game hours, militia base swept via a copied tree): a starting player's first siege happens ~7 h in
and has gathered 2–3 waves (the 3-hour hold), ~20–30k of attackers, so the old militia always fell at once (12/12 first
try). Mean attempts per militia world taken (seeds 5 / 9): base 10k 1.12 / 1.00, **20k 1.57 / 1.43**, 30k 1.80 / 1.75.
At 20k a 3-wave first siege (~29k) usually takes it, a 2-wave one (~21k) usually holds and leaves it weak for the next.
Test in `tools/test-world.mjs`.

**Income from hyperlanes (owner, 22 Nov 2026: "planet income be a base value + an amount for how many hyperlanes connect
the planet, more hyperlanes harder to hold more value… fix planets giving random income")**, **live 22 Nov 2026**: every
non-home world pays `PLANET_INCOME_BASE` 60 + `PLANET_INCOME_PER_LANE` 50 per lane (`planetIncome()` in `economy.js`), set in
`generateGalaxy` after all lanes (incl. `linkHomesInward`); map size 0.5 + 0.1 per lane past the first (≤ 1). Homes stay 500.
Measured over 200 galaxies (2–10 players): lanes 1–7, mean 3.4 (1: 2%, 2: 15%, 3: 37%, 4: 34%, 5: 10%, 6+: 2%), so 110–410
cr/h, mean ~230 like the old random 130–330. The old random draws are still taken, so a seed makes the same map. New
galaxies only (running games keep their incomes; lanes `upgradeWorld` adds don't change income). Test in `tools/test-world.mjs`.
**Doubled the same day** (owner: "new players are going to want to build more shipyards in the first day… a 3 hyperlane
planet should make at least 420"): base **120** + **100** per lane, so 220 / 320 / 420 / 520 / 620 for 1–5 lanes, mean ~460;
**home worlds 850** (`HOME_INCOME`, owner, same day). Militia grows with it (20,000 + 12 h: ~25,000 at a 3-lane world instead of ~22,500; owner: "militia can be stronger"). **Live 22 Nov 2026.**

**Battle colours by credits destroyed (owner, 22 Nov 2026: "5 ships attacking a huge force is coded as important. importance should be in credit value of ships/defences destroyed")**, **live 22 Nov 2026** (owner: "make it live"; no patch notes): `battleSize()` in `galaxy/app.js` now ranks `battleDestroyed(B)` (sum of every side's `lost`: ships and defences that died in the battle, at `worthOf`) instead of ship count; same tiers (Epic top 5% and the costliest, unless nothing died; Huge 20%; Large half; Medium; Small bottom 20%). Chip "Huge · 184k cr destroyed" (`fmtCr`), tooltip "the 3rd costliest of 41 battles", key "Importance:". Defences razed after a captured world are not counted (the battle entry doesn't keep them). Checked in a headless browser with made-up battles (5 ships vs 2,000: Small; 300 vs 300 wiped out: Epic). **Legendary tier (owner, same evening: "a legendary tier for the top battle (most destructive battle in the game so far)… feel free to rearrange colours"), live 22 Nov 2026**: `SIZE_TIERS[0]` 'legendary' = the most destructive battle so far (ties share it; not when nothing died), Epic = the other top 5%; colours Legendary gold (thicker border, slow pulsing glow off under `prefers-reduced-motion`, glowing chip), Epic purple, Huge orange, **Large now blue** (was gold), Medium green, Small grey; key "Legendary (the most destructive)". Also tested 22 Nov 2026: big replays on the owner's Pixel 8a: a 20,000-ship battle (4 sides, 40% newer blocks, 154 MB download, ~2.4–2.9 GB in desktop headless Chrome) opened and played fine; no replay-memory work needed for now.

**Tutorial (owner, 23 Nov 2026: "my friends want a tutorial… a button to click that takes them to the tutorial")**, **live 23 Nov 2026** (owner: "make it live"; patch notes entry written), on
`v2-dev` first. Owner chose a **step-by-step guide window** (not a guided tour of the real screen) that opens
**only from its button** (no auto-open on first login). **Tutorial** button first in the top bar (`#tut-btn`), `<dialog
id="tutorial">` with Back / page dots / Next (Done on the last page closes and resets to page 1; arrow keys work; the
page it was left on is kept for the visit). Pages in `src/galaxy/tutorial.js` (`tutorialPages(CLICK)`: welcome, worlds and
credits, shipyards, designing ships, fleets move by themselves, destinations, sieges and battles (incl. turn-taking and
militia), defences, allies and victory, watching battles), each with a small original inline SVG in the page's colours.
**Every number is imported from `economy.js` / `rules.js`**, so the guide follows rule changes; if a rule or a button's
name changes, update the wording there too. Patch notes entry `2026-11-23-tutorial` written (patch notes are back on:
owner, 23 Nov 2026, friends playing again). Checked in headless Chrome at 1440×900 and a 412×915 phone: every page, no
errors, dialog fits the screen (long pages scroll inside it).

**Admin adds hyperlanes to a running game (owner, 24 Nov 2026: screenshot of the live map, "the 2 outside planets don't
connect in the bottom right hand corner… i would like them to connect in my live game")**, **live 24 Nov 2026** (owner: "make it live"; patch notes entry written). The
live save is only on the Railway volume, so instead of a one-off migration: `/admin` has a **Hyperlanes** section, an SVG map
of the galaxy (same way up as the game, worlds in their owner's colour; `adminState().game.map` = planets {id, name, x, y,
owner, home} + lanes + radius), click two worlds → dashed preview → **Add hyperlane** (click twice to confirm) →
`POST /api/admin/add-lane { a, b }` → `addLane(world, a, b)` in `world.js` (under the game lock, after `catchUp`, then save +
`changed`). Refused: same world, already joined, crosses a lane, passes within `PLANET_SPACING × 0.35` of a third world (the
generator's rules; `segmentsCross`/`pointSegDist` now exported from `galaxyGen.js`). It clears the `laneCache` (WeakMap keyed
on the world object, which the server keeps), sets both non-home worlds' income/size from their new lane count
(`planetIncome`; owner's lane-income rule; militia left as is), logs "New hyperlane: A ↔ B." and runs `dispatchAll` in 2.0
worlds. Patch notes entry `2026-11-24-hyperlane` written (names the bottom-right of the map, not the worlds). Tests in
`tools/test-world.mjs` and `tools/test-server.mjs`. Checked in headless Chrome.

**Stacked fleets shown under one click (owner, 25 Nov 2026: a friend thought ships went missing, "took arisvex with 29 ships
surviving and only 1 ship is attacking the next planet"; then "is there a way to see all fleets under a click i still want things
to work the way they are now")**, **live 25 Nov 2026** (owner: "make it live"). Checked first: no ships vanish (`/tmp`-style audit, 6 bot games with
stand-in battles, 4–10 players, 5 days: every player's ships = built + defences − battle losses after each of 30,889 events).
Why it looked that way: after a capture the winner's fleets are released and each wave moves on as its own fleet (`moveOn` per
fleet; only garrison stacks are merged by `dispatchAll`), so survivors usually leave as several fleets on one lane at the same
moment (most often 3, up to 14), drawn exactly on top of each other, and clicking showed only one; 76% of survivors flew on at
once, 18% stayed pinned (an enemy heading for the world just taken), 6% waited for a siege elsewhere. Owner chose display only
(merging fleets was offered and declined). `fleetsStackedWith(f)` in `galaxy/app.js` (every fleet within `STACK_PX` 8 screen px
of its arrow), `stackSummary()`: the hover tooltip adds "N fleets here · X ships in all (per player if several)", the fleet panel's
sub line says "1 of N fleets here" and a list of each fleet (click to select); the stack is in the panel signature. Also "1 ship"
not "1 ships" there. Patch notes `2026-11-25-stacked-fleets`. Checked in headless Chrome (1300×850 and a 412×915 phone). **List fixed the same day (owner: "buttons don't work… i assume that's because the fleets aren't mine… all players should be able to use these buttons on any fleet")**, **live 25 Nov 2026**, patch notes `2026-11-25-stack-list`: not ownership (selecting worked for anyone); `fleetsStackedWith` put the selected fleet first, so the clicked row jumped to the top and the list looked unchanged. Now the stack is in a fixed order (fleet id), rows are "Fleet N: …", the shown one has an azure outline/tint and "▶ … (showing)", header "Fleet k of N". Also `panelPress`: the periodic `renderPanel()` waits while a pointer is down on the panel (re-renders on release), so a list that changes between press and release can't swallow a click. Checked in headless Chrome as a non-owner with three identical stacked fleets.

**One shipyard sale every 12 hours, full price (owner, 25 Nov 2026: "people are complaining that its hard to sell bad designs but when attacked they can sell everything and not lose shipyards… you can only sell 1 design every 8 hours it sells in 5 minutes for it's full price"; then "8 hours is too quick make it 12… shared player wide over all their planets… multiple of the same design still need to be sold separately")**, **live 25 Nov 2026** (owner: "make it live"). One *shipyard* per *player*, galaxy-wide (`SELL_GAP_HOURS` **12**; was 8 in the first version shown). `SHIPYARD_SELL_REFUND` 0.65 → **1** (of what was paid, crowding tax included), `SELL_GAP_HOURS` in `economy.js`; selling still takes `SELL_HOURS` 5 min. `pl.sellReady` = game time the next sale may start (absent = now; no `upgradeWorld` change), set to start + 12 h by `sellShipyard` (refused before it: "You can sell one shipyard every 12 hours. Your next sale can start in …"); `nextSaleAt(world, pid)`. Each sale job keeps `started` and `prevReady`; **Keep it** (`cancelSale`) and a sale lost with its world (`capture`) give the turn back (`giveSaleBack`). Sales already running when this goes live keep the 65% their job stored. World panel: a line under Shipyards ("one shipyard every 12 hours… next sale can start in [countdown]"), other Sell buttons disabled with that in their tooltip, panel signature includes it. Tutorial shipyard page and patch notes `2026-11-25-selling` written. Test in `tools/test-world.mjs`. Checked in headless Chrome on `dist/galaxy.html`.

**Allies arriving together draw lots (owner, 25 Nov 2026: "allies will be arriving at the same planet at the same time a lot… the planet is randomly gifted based on credit value of ships… 70k… 30k… 70% chance")**, **live 25 Nov 2026** (owner: "make both live", with Fleet stances). Before: the siege's leader (whoever's arrival event ran first, i.e. arbitrary for a same-moment arrival) took the world. Now a siege stores `opened` (clock) and `together` = `[[player, value], …]`: the leader's fleet value, plus every fleet of the leader or an ally joining within `ARRIVE_TOGETHER_MIN` (1 game minute, `rules.js`) of `opened`, at `fleetValue` on arrival. `pickWinner` first calls `togetherDraw(world, s, cands)`: if 2+ of the candidates (attackers still holding the field, or for an undefended world those with fleets there) are in `together`, one is drawn weighted by that value, seeded by `hash32(world.seed * 7919 + s.id)` (same answer every time asked, page and server agree); else the old rule (leader, then most ships). Weight = what each **arrived with**, not survivors (owner's wording; offered the other). Log adds "Ann and Bo arrived together, so the world went by lot, weighted by fleet value: Ann 70% (…cr), Bo 30% (…cr)."; world panel shows the odds under "Under attack by". Old sieges have no `together`: old rule. Tutorial allies page and patch notes `2026-11-25-arrive-together` written. Tests in `tools/test-world.mjs` (70/30 over 4,000 draws, both capture paths over 200 seeds, an ally an hour ahead keeps it). Stand-in 2-allies-vs-2 games (different designs/speeds): 1 draw in 70 ally captures, so it matters most for same-speed fleets leaving a battle together.

**The lot counts everything each ally brings (owner, 3 Dec 2026: Chungus #17 b20237 "gave butz a much lower chance than his 6000000 worth fleet… it only counted 20000")**, **live 4 Dec 2026** (owner: "can you still make this update live"), patch notes `2026-12-04-lot-counts-all`. From the replay: flamesoldier brought 2,013,549 cr, Ophelia butz 5,634,278 (Ark Bird ×63, Razgriz ×53, Hrimfaxi ×5, Gatling flankers ×8), but only her 8 Gatling flankers (20,512) arrived within `ARRIVE_TOGETHER_MIN` of the siege opening; the rest came later in the hold and wasn't added. Now who is in the draw is still decided by the first minute, but every later fleet of a player already in `s.together` adds its value (`fleetValue` on arrival) until the battle; at Chungus that would have been ~26% / 74%. Trade-off told to the owner: a small early fleet is enough to get into the draw. Running sieges keep what they've counted so far. Tests in `tools/test-world.mjs` (fails on the old code).

**Fleet stances (owner, 25 Nov 2026, a player's request: "start positions and stances of his ships can be changed at any point for all ships of that design currently in play… a fleet stances button which has all your current designs")**, **live 25 Nov 2026** (owner: "make both live"). `setDesignOrders(world, pid, designId, { stance, place })` in `world.js`: owner only; stance must be a key of `STANCE_INFO` (the designer's six), place of `PLACE_INFO`; defences (`fixed`) refuse a stance but take a place; writes `d.data.stance` / `d.data.place` (Auto = no `place`, as `encodeDesign` does) and clears the `decoded` cache. Every yard, garrison stack and fleet refers to the design id and `planEvent` decodes designs when a battle starts, so the change reaches every ship at once from the next battle (fleets already flying included); a battle already in the worker keeps its scenario. No log entry (private, like `setLayout`). No `upgradeWorld` change. Server action `orders { design, stance?, place? }`. Page: **Fleet stances** button in the top bar (after Battle simulator), `<dialog id="orders">`: `ordersInPlay()` lists your designs with ships (garrisons + fleets), shipyards or defences, a Stance and a Start select per row (option tooltips = the designer's hints; defences "None"), a change is sent at once with a toast. NB `registerDesign` still treats another stance/place as its own design, so a shipyard bought later from a designer-library copy with the old stance is a separate design (the in-play entry in the shipyard dialog keeps the new one). Tutorial (designing ships page) and patch notes `2026-11-25-fleet-stances`. Tests in `tools/test-world.mjs` (a fleet already in flight fights with the new stance; refusals; defences; save) and `tools/test-server.mjs`. Checked in headless Chrome (1300×850 and a 412×915 phone).

**Mine / Allies filters, shorter fall-back text, ship and credit totals (owner, 25 Nov 2026, friends' requests: "filter battle log and the top left events box, by truly mine and allies"; "battles don't say where fleets have fallen back to as there is to many" (a player spamming cheap fleets); "total credit value for when multiple fleets fly together or multiple fleets siege a planet and if there is an alliance total ships and fleet power of that alliance")**, **live 25 Nov 2026** (owner: "make it live when your done"). (1) `entryPlayers(e)` / `involves(e, pid, alone)` / `passesFilter(e, f)` in `galaxy/app.js`: **Mine** = entries naming you only, **Allies** = you or any ally (the old "Mine"), **Everyone**. Combat log: three buttons (`data-cfilter` mine/allies/all, remembered as `ui.combatFilter`, read in `renderCombat` since `ui` loads after the module top). Battles window: **Mine** and **Allies** toggles (`data-evf`, `ui.evFilter`; click again = everyone; an old saved `ui.mine` true reads as allies). The combat badge and toasts still count you + allies. (2) `fallBack()` returns `{ owner, n, lost }` and `fallBackText()` gives one phrase per player with the total and no destination ("12 of Cy's ships fell back; 3 of Di's ships had nowhere to go and were lost"); routed guests' "leaves X" lines from `capture()` are unchanged. (3) `forceSummary(items)` (per player and per alliance group = players linked by alliances, 2+ only), `forceText` ("27 ships · 43.5k cr", `fmtCr`), `forceLines`, `stackSummary` and `siegeSummary` (garrison stacks at `worthOf` + siege fleets at `fleetValue`): stacked-fleet hover tooltip and fleet panel (header, by player, alliance, each row's value), world panel siege block (each party's ships · cr, Alliance lines, Everyone here) and the world's hover tooltip ("Here now: …" + lines). Tutorial (watching battles page) and patch notes `2026-11-25-filters-totals`. Tests in `tools/test-world.mjs` (no "back to" in battle reports; three beaten fleets → one phrase "4 of Ann's ships fell back."). Checked in headless Chrome (filters with Ann-only / ally / enemy battles, siege and stack totals, 1300×850 and a 412×915 phone).

**Enemies never start mixed together (owner, 26 Nov 2026: "player 1 enemies with everyone, player 2 allies with player 3
and player 4, player 3 only allied to player 2, player 4 only allied to player 2… player 3 and 4 get spawned intermixed with
player 2 and then their fleets basically get cannibalized into immediate close combat")**, **live 26 Nov 2026**. Cause:
`planEvent` put every player who `defends` the world (owner + owner's allies) in camp 0, though two of those allies can be at
war with each other (relations aren't transitive); at Bo's world Cy and Di started mixed in with Bo, 64 blocks apart. Now camp 0
= the owner (first) plus allies allied with everyone already in it; an ally that conflicts goes to its own camp round the world
by the same mutual-allies rule as attackers (`fits`), and camps made only of the owner's allies are `guestCamps` (passed to
`makeBattleScenario`: no defence rows face them). Also found: with 3+ camps each camp started only 220 out while fleets are
hundreds wide, so neighbouring enemy camps' wings nearly touched (Ann's world in the same test: 89 blocks). Now each camp
starts at least `CAMP_GAP` (200)/2 / sin(π/n) + its widest |across| / tan(π/n) out, so it stays inside its slice of the
circle (`battleSetup.js`; two camps unaffected, no extra random draws). Closest enemy pair at the start (4 players as above,
25 ships each): Ann's / Bo's / Cy's world 89 / 64 / 106 → 303 / 304 / 340. Test in `tools/test-world.mjs` (fails on the old
code). Replays sent: "4-way at Bo's world: BEFORE / AFTER". **Then every player in their own spot (owner, same day: "why does player 3 get mixed in and player 4
doesn't perhaps it would be easier if all players just spawn with their own fleets and do positions work correctly in a 4
player battle?")**, on `v2-dev`, not live: which of the owner's two warring allies shared the owner's spot was just list
order, so now `planEvent` gives **every fighting player a camp of their own**: camp 0 = the holder (or, with no holder ships
there, the first defender), everyone else round the world, allies included; owner's allies' camps are `guestCamps`. The log's
"N-way" still counts groups of mutual allies (`sides`, `battle.camps`). Start positions checked with 2/3/4/6 camps (Front <
Middle < Back toward the world, Top/Bottom flank on the designer-top/bottom wing, all facing the world); test in
`tools/test-world.mjs`. Closest enemy pair at the start: 304 / 282 / 289. Replay sent: "4-way at Bo's world: every player in
their own spot". **Both changes live 26 Nov 2026** (owner: "that works really well good job, make it live"); patch notes `2026-11-26-start-spots`.

**Combat log search (owner, 26 Nov 2026: "can the battle log have a search function too")**, **live 26 Nov 2026** (owner: "make it all live"; patch notes `2026-11-26-combat-search`). A search
box in the combat log's header (`#combat-search`, full width on phones), read by `renderCombat` on every `input`; works on top of
Mine / Allies / Everyone. `searchWords()` lower-cases and splits on anything not a letter or digit; `combatHaystack(e)` = the
entry's story **without the bounty sentence** (it names everyone paid, and "bo" matched "Bounty" in every battle), the world's
current name, the players in it (`entryPlayers`, militia as "militia"), the verdict label, the importance label and the battle id.
**Every typed word must match the start of some word** ("bo" finds Bo, "moru" Morutis Minor, "legendary", "large"). A line under
the key says "N of M battles match"; no match says so and suggests Everyone. Not remembered between visits. Checked in headless
Chrome (18-battle bot galaxy, 1300×850 and a 412×915 phone; "bo" = exactly Bo's 5 battles).
**Aegis prices (owner, same message: "i've changed the price of a few things but aegis citadels are still 150,000")**: they are
exactly 750,000 cr of blocks (150,000 as a defence) because the 2.0 price rise (cannon/laser 120, PD 90) was met by regenerating
them to the same budget (fewer guns in II/III, much armour turned to frame). The v1.0 versions at today's prices would be I
816,890 / II 857,680 / III 835,920 / IV 825,630 cr of blocks (163,378 / 171,536 / 167,184 / 165,126 as defences). **Owner's decision (26 Nov 2026): keep the current designs, drop the exact price; "next time there is a weapon cost change don't
bother about redesigning the fortress"**, live 26 Nov 2026: the menu group is now "Aegis fortresses" and each option shows its real
defence price (`defensePrice` of the loaded design, filled in when `loadFortress` resolves); `tools/test-designer.mjs` checks only
that they're valid (no exact 750,000 / 150,000). **Never regenerate the fortresses for price changes.**

**Late players (owner, 26 Nov 2026: "a 10 person game going but i have friend who wants to join late… create a new planet for him… more
than the usual starting credits… this planet doesn't have any hyperlanes… then i can use the add hyperplane ability… let me know the
limit")**, **live 26 Nov 2026** (owner: "make it live"). `/admin` **Add a late player** section: an SVG map (to `LATE_REACH` 1.4 × radius, dashed circle),
click an empty spot (a ring of `HOME_CLEARANCE` round it, red with the reason if refused), Starting credits (default `STARTING_CREDITS`;
the hint shows players' average income, worlds and unspent credits from `adminState` `players[].income/credits`), **Add player** (two
clicks) → `POST /api/admin/add-player { x, y, credits }` → `addLatePlayer(world, …)` in `world.js` (lock, `catchUp`, save, `changed`),
then `accounts.setPassword` and the password is shown like a new game's. The new seat is an open seat "Player N" (`claimed: false`,
picks name and colour on first login), the first free `CHOOSABLE_COLORS` colour, at war with everyone; its home world (`nameGen` from
`galaxyGen.js`, now exported with a `taken` list) has `HOME_INCOME`, **no lanes** and `late: true`; `world.radius` grows to keep it on
the map; logged "A new player has joined the galaxy…". `lateSpotProblem()`: `HOME_CLEARANCE` from every world, ≥ `PLANET_SPACING`/2
from every lane, inside `LATE_REACH`. **Limit `MAX_SEATS` = `CHOOSABLE_COLORS.length` (18)**: every player needs their own colour (late
joins only; new games stay 2–10). Found and fixed with it: (1) **`linkHomesInward` runs in `upgradeWorld` on every load**, so a
lane-less home would have got a lane by itself at the next deploy: it now skips `late` homes (always: the admin decides their lanes);
(2) a fleet whose **goal no lane reaches** waited forever (another player setting Destination to the late world froze that world's
fleets): `nextHop` now seeks the nearest target whenever a goal isn't found (was: only when locks cut it off); (3) beaten fleets
retreating through normal space no longer pick a friendly world with no lanes (an ally of the late player would be stuck there) unless
there's nothing else. While isolated his ships wait at home (`holdReason` 'nothing') and pile up; once `addLane` joins it they set off
at once (`dispatchAll`). The Hyperlanes map marks lane-less late worlds with a dashed ring and lists them. Tests in
`tools/test-world.mjs` (10 bots + a late player, 2 days: nothing flies to or from it, 300+ ships pile up, a destination at it falls
back, the save gives it no lane, after a lane his ships fight; up to 18 players then refused) and `tools/test-server.mjs` (endpoint,
login, claim). Checked in headless Chrome (admin section, game page as Player 11 with the name/colour dialog). Patch notes
`2026-11-26-late-join` written.
**Room in the middle (owner, same day: "i wanted to put him in the middle of the map is it possible to make the circle smaller")**,
**live 26 Nov 2026** (owner: "ok make it live"): `lateSpotProblem` used home-world spacing (`HOME_CLEARANCE` 95, lanes ≥ 29), which left no free spot within half
the radius on any of 20 generated 10-player maps. Now `LATE_CLEARANCE` = `PLANET_SPACING` (58, what every ordinary world was generated
with) and `LATE_LANE_GAP` = `PLANET_SPACING` × 0.35 (the `addLane` rule): 20 / 20 maps have a spot, median 0.21 × radius from the centre
(45 / 15 would give 0.09, tighter than the map's own worlds; not offered). Admin map ring and wording follow; patch note says "in a gap
somewhere on the map". Test in `tools/test-world.mjs` (a spot within 0.4 × radius, joined to 2+ neighbours). Checked in headless Chrome.

**Player colours respread (owner, 26 Nov 2026: "in my current game the 2 purples and the 2 oranges are too similar could you
make all the double up colours further apart")**, **live 26 Nov 2026** (owner: "thats good, make it live"). `PLAYER_COLORS` / `CHOOSABLE_COLORS` in `rules.js`
replaced slot for slot: the old 18 had pairs 6–10 apart in CIEDE2000 (orange/orange 6.4, green/green 8.6, purple/purple 10.0);
now every pair of the 18 is ≥ 15 and of the first ten ≥ 18.7 (lightness ≥ 50, chroma ≥ 40, ≥ 22 from `NEUTRAL_COLOR`; the first
ten hand-picked near the old hues, the other eight searched to spread round them, so the extras are darker/earthier: dark green,
olive, brown, dark teal, magenta). `RECOLOR` (old → new, same slot) and `recolor()`: `upgradeWorld` moves every player on an old
palette colour to the new one (unless someone already has it; also `world.final.standings`), so the running game switches at the
deploy; the viewer's `applyColors` recolours old replays' `meta.colors` / `sideColors`. Custom colours untouched. Patch notes
`2026-11-26-colours`. Test in `tools/test-world.mjs`. Checked on an 18-player map in headless Chrome.
**Four pairs swapped (owner, same evening: "swap the oranges, the greens, the purples and the (player 7/player17 one) so that my
players get the colours they want")**, **live 26 Nov 2026** (owner: "make it live"): `COLOR_SWAP` in `rules.js` (#ff9a1f ↔ #b07840, #8fe04a ↔ #309800,
#b77cff ↔ #e800e8, #2fd1a0 ↔ #009878); `RECOLOR` now maps old #ffb35c → brown, old #ff9f1a → orange, etc. The live game was
already moved by the first remap, so `upgradeWorld` swaps those pairs once (`world.colorFix`; `createWorld` sets it so new games
aren't swapped; a world still on old colours has none of them, so the swap is a no-op there). Replays recorded between the two
deploys keep the colours they were recorded with. Tests in `tools/test-world.mjs`. **Then (owner, same evening: "player 15 wants the player 3 colour and player 11 wants the player 8 colour then
make it live"; "player N" = slot N of `CHOOSABLE_COLORS`, as labelled in the swatch picture sent)**, **live 26 Nov 2026**:
`COLOR_SWAP2` (#989000 ↔ #8fe04a, #f89890 ↔ #ff5a3a), applied once in `upgradeWorld` while `colorFix` < 2 (now 2; `createWorld`
sets 2); a swap, so whoever already had the wanted colour takes the other.

**Replay share links (owner, 26 Nov 2026: "one of my friends said it would be cool to send each other replays i downloaded a replay and
sent it into the Facebook group chat but it doesn't open on my phone"; chose "Share links": anyone with the link can watch, no login)**,
**live 26 Nov 2026** (owner: "Perfect, make it live!"). The downloaded `.html` can't work there (Messenger and phone file viewers don't run a local page's scripts), so:
**Share** button in the combat log (online only, between Watch and Download) → `net.share(id)` → `GET /api/share/<id>` (session) →
`{ url: '/watch/<id>/<key>' }`; on touch screens `navigator.share` (share sheet), else the link is copied (fallback `prompt`).
`key` = HMAC-SHA256 of `${world.seed}:${id}` with `SHARE_SECRET` (32 random bytes in `DATA/share.key`, made on first start), 16 base64url
chars: links can't be guessed from battle numbers, and a replaced game (new seed, ids restart) never plays an old link as another battle.
`GET /watch/<id>/<key>` serves `dist/watch.html` (built by `tools/build-viewer.mjs` from `watchPage(viewerDoc)` in
`src/galaxy/replayFile.js`: the viewer in a blob iframe + a loader) with `<!--LSB-OG-->` replaced by og:title "Battle at X" /
og:description (the log text without the bounty sentence) when the key is right, plain "Battle replay" when not. The page fetches
`GET /api/watch/<id>/<key>` (no session; key checked with `timingSafeEqual`; 404 otherwise), the stored gzip with `X-Replay-Meta`
(+ `sideColors` from the log), `Cache-Control: public, max-age=86400`, counted as replays traffic. Messages: no WebGL 2 → "open in Chrome…",
404 → "isn't available… copied in full / newest battles / new game". Pruned replays (2 GB cap) stop playing. Each view downloads the
replay (egress). Download's tooltip now says phones and chat apps can't open the file; tutorial (watching battles) and patch notes
`2026-11-26-share-replays`. Tests in `tools/test-server.mjs` (players only make links, same link for everyone, page and replay with no
login and the same bytes, wrong key / other battle 404, wrong link's page doesn't name the battle). Checked in headless Chrome: the link
opened as a stranger at 412×915 with a Messenger in-app user agent plays the battle; combat log Share buttons.

**Big fleets start as close as small ones; bounty by what each player destroys (owner, 29 Nov 2026: "bigger fleets seem to
spawn too far away when fighting small fleets, also my friends aren't happy with bounty they want it tracked by how many ships
are destroyed by each player… if the costs aren't too high")**, **live 29 Nov 2026** (owner: "make it all live", with the leaderboards), patch notes `2026-11-29-bounty-kills`
written. (1) **Start distance**: with 3+ camps each camp had an equal slice (2π/n) and stood `CAMP_GAP`/2/sin(π/n) + its half
width/tan(π/n) out (26 Nov rule), so a wide fleet stood far out: Fenudis II b8154 (owner's replay) flamesoldier's 481 ships front
2,546 out, the 35/38-ship fleets ~600. Now `makeBattleScenario` lays out every camp's fleet first (same draws and order; `k` from the
even angle, top/bottom flanks are k-invariant), `half` = max |across| + the ship's half diagonal, plus the half width of the defence
rows facing it (`defenceBlockHalves`, sharing `defenceBlocks()` with `layoutDefences`); slice half-angle β = atan2(half, R) +
asin(`CAMP_GAP`/2 / hypot) (corner `CAMP_GAP`/2 off the slice edge), and R = the least ≥ 220 with Σ 2β ≤ 2π (bisection); spare angle
goes evenly into the gaps, camp 0 stays at angle 0, others follow in order; every camp's front at R (or its defence clearance);
defence rows use β + spare/2 as their slice (`layoutDefences(..., halfAngles)`). Two camps: identical (checked, 30 scenarios).
Equal camps: within tens of blocks of before (all at one R now). Rebuilt Fenudis (designs/counts from the replay, Auto places):
fronts 1,133 / 525 / 1,738 / 588 → 883 / 868 / 889 / 880, flamesoldier to Cupcake 1,397 → 638, first damage to flamesoldier 30 → 16 s.
Trade-off told to the owner: small fleets in a battle with a big one now start further out (a shared distance); a deeper (less wide)
formation for big fleets in 3+ camp battles would shrink R for everyone (not done, offered). 60 random 3–7 camp battles: furthest
front avg 2,348 (max 4,884) → 1,206 (2,639), camps' fronts within ~46 of each other, closest enemy hulls min 69 → 132. Test in
`tools/test-world.mjs` (450-ship camp vs 30-ship camps, 3/4/6 camps; old code: 1,011 / 1,668 / 2,820). Replays sent: "Fenudis II
re-fought: BEFORE / AFTER". (2) **Bounty**: `Battle.hitBy` (Float32Array ships × `MAX_TEAMS`) = damage each ship took from each side
at war with it (hull hp removed + shield absorbed), via `this.dmgBy` = the side whose weapon is dealing damage (set in firePD,
fireBeam, fireLaser, flakBurst, plasmaStep, fighterGun, blast (−1 if `anyone`), killCells (−1), and per projectile in
moveProjectiles); friendly damage isn't counted. `readBattle` adds per group `killedBy[team]` (each lost ship shared by damage) and
`unclaimed` (lost with no enemy damage). `siegeEnds` builds `kills` (killer → victim → cr at `worthOf`) and calls
`payKillBounties(world, per, kills, razed, unclaimed, winner)`: each player BOUNTY_SHARE of what they destroyed of hostile players
and militia; unclaimed losses go to the victim's enemies by what each destroyed of that victim; razed defences the same, the
winner's allies first; militia never paid; allies don't pool. Results without `killedBy` (a battle from before) use the old
`payBounties`. `q.destroyed` on `battle.players`; stats `killedValue` uses it. Log "Bounty (10% of what each destroyed)". Tutorial
line updated. Cost: bench 1,000 vs 1,000 identical shot for shot, compute the same (13.3 / 12.1 s, noise), memory ~1.3 MB at 20,000
ships, replays unchanged. Re-fought Fenudis, old → new bounty: Cupcake 17,556 → 18,888, Tiffinator 1,861 → 267, flamesoldier
27,225 → 23,333, Rowans saviour 4,135 → 8,027. Tests in `tools/test-world.mjs` (payout cases + a real 2-allies-vs-1 battle: every
lost ship shared among its enemies, none to self or allies).

**Leaderboards (owner, 29 Nov 2026, before the bounty/start-distance change went live: "my friends were asking for an
leaderboards button… all the information that the end screen has… total ships of each player and total credit value,
kills, deaths etc pretty much any stat that would be interesting")**, **live 29 Nov 2026** with the change above; owner chose kills start at 0 (no estimate for old battles, offered); added to
patch notes `2026-11-29-bounty-kills` (title and two lines). **Leaderboards** button in the top bar after Combat log
(`#lb-btn`), `<dialog id="lb">`; `src/galaxy/leaderboard.js` (pure HTML from `endReport(world)`, like the end card):
`LB_COLS` (19 columns in groups Empire: worlds (peak), income, credits, shipyards (count + list value); Forces: ships,
defences, force value; Combat: kills, destroyed cr, deaths, lost cr, K/D (destroyed ÷ lost cr, ∞ if nothing lost), battles
won/fought, win %, worlds taken, biggest battle; Economy: earned, bounty, built (+defences)), each with a tooltip;
`LEADERS` cards (Emperor, Armada, Ace, Warlord, Sharpshooter, Tycoon, Bounty hunter, Shipwright, Conqueror, Veteran, Martyr;
click = sort by it); galaxy tiles (battles, ships destroyed, ships in play, biggest, longest); `sortRows(rows, key, dir)` (ties
keep standings order; 'rank' = standings). Sort kept in `ui.lbSort`; a click on a column already sorted reverses; sorting
scrolls the table to that column (phones). Refreshed while open from `afterEvent()` (scroll kept). Sticky header rows and
player column; your row tinted; tags you / bot / victor / out. New stats: `kills` per player (`blank()`, `noteBattle` adds
`q.kills`; `siegeEnds` sets `q.kills` = ships destroyed, each lost ship shared by damage (`shipKills` from `killedBy`), 1
decimal); counted only from this change (older battles have none, said in the window's hint and patch notes). `standings()`
rows add `kills`, `yards`, `yardValue` (`yardsOf()`: list price), `bot`. End card wording: "Enemy losses" → "Destroyed".
Tutorial (watching battles page) line. Tests in `tools/test-world.mjs` (kills add up to ships lost in the real battles,
renders, sorts both ways, K/D with nothing lost, one row per player). Checked in headless Chrome on `dist/galaxy.html` with a
5-bot 1.5-day game with 63 real battles (`sim-galaxy` copy that saves its world), 1300×850 and a 412×915 phone, no errors.

**Huge carrier replays crashed the viewer (owner, 30 Nov 2026: "one of my friends is massing fighters i tried to simulate a battle
with 4000 of these carrier ships (4 fighter bays connected)… when i tried to watch the simulation it crashed")**, **live 30 Nov 2026**
(owner: "Great work, make it live!"), patch notes `2026-11-30-fighter-replays`. Viewer and designer only: no sim, replay format or server change, so old
replays and the live game benefit. Reproduced (`/tmp`-style `work/carrier2.mjs`: a 13×13 carrier, four 6×6 bays round a thruster row /
frame column cross, hub in the middle, Artillery, 1,192 cr, like his screenshot; 4,000 of them vs `makeTestScenario`'s equal-value mixed
fleet (2,500 ships), seed 1): carriers rout them at 213 s, ~47,000 fighters in the air at the start (4,000 a side mirror: ~96,000),
**18.7M fighter points** (`gmRec/gmT/gmX/gmY`, 12 bytes each), 284 MB packed / 137 MB gzip, 176 s compute in Node. Cause: `fighters()` in
`model.js` made a JS list per point (a Map of arrays) and a 10-number JS array per piece, then sorted them, and `withGuided()` collected
every fighter point into its own Map too (it didn't skip shot kind 4). Old viewer on that replay: Node 58 s / 4.7 GB rss; headless
Chrome 27–29 s and **JS heap up to 4.16 GB** (Chrome's per-tab limit). Now: `fighters()` keeps each fighter's points as indexes into the
replay's own gm columns (`F.pt` from `F.start[f]`, first entry = the launch shot, 4 bytes a point; the raw columns stay in memory anyway
because the laser arrays are views into the same buffer), per-fighter `team/dead/tA/tB`, and `F.live(t)` / `F.liveIdx` slices of
`FIGHTER_SLICE` (16) ticks over fighters (shot-down ones listed `FIGHTER_POST` 13 ticks past their last point; the renderer's
`FIGHTER_DEATH` 12 must stay under it, it throws otherwise). `fighterAt(F, f, t, death, out)` gives the piece (or the last piece of a
shot-down fighter); shortcuts `hint` (last point found) and `c0/c1/cx/cy/cvx/cvy/cfirst` (last piece) make it O(1) during playback; the
answer never depends on them, and its numbers go through `Math.fround` so both paths equal the old Float32 lists exactly.
`drawFighters`/`drawFighterDeath` in `renderer.js` read it. `withGuided` skips non-guided points. Same replay now: Node 2.3 s / 149 MB heap;
headless Chrome 3–10 s, JS heap 550–790 MB; frame JS paused at 2.2 px/block 3–13 ms (old 4–16; a first version with a binary search per
fighter per frame took 25–45 ms), whole battle 16–21 ms (old 24–32). Designer: `lastReplay` is a **Blob** (the browser keeps it outside
the page's heap) posted to the viewer as `blob` (viewer `app.js` reads it with `arrayBuffer()`; the galaxy page still posts `bytes`),
instead of the page keeping the bytes and posting a second copy; `b.R = null` after `toReplay()` (it copied the recorder's columns)
before packing. Test in `tools/test-designer.mjs` (12 four-bay carriers: every fighter drawn at the same place, piece, launch flash and
shot-down tumble as the old code, forwards and scrubbing back, 63k positions). Checked in headless Chrome: the 284 MB replay through the
designer's Blob path and the galaxy's bytes path, the designer's test battle → Watch replay, no errors. Not done (told the owner): a 4,000
v 4,000 all-carrier mirror runs the full 15 min (fighters dogfight, carriers barely die): ~430 MB packed per 3 battle minutes (~2 GB for
15), which would still be too much for a browser to simulate and then hold; and a real 4,000-carrier battle on the server makes a
~140 MB gzip replay each player downloads to watch (egress). Levers if needed: record fighter points less often or more compactly.

**Fighters reach big hulls; ships pushed out of solid hulls; holder's defences with its fleet (owner, 1 Dec 2026: "an aegis
fortress fighters will circle but they are out of range and cant attack it"; with a replay, Yoraesca Prime b15102: "his defence was to
far from his fleet and enemy ships bugged inside the defence and killed the fragile doomsday engines"; "once your done, i trust you make
it live")**, **live 1 Dec 2026**, patch notes `2026-12-01-fighters-defences`. (1) **Fighters**: `steerFighter` circled `tg.radius + orbit`
from the target's centre, which round a big square/hollow/long hull is 50–150+ blocks from its nearest block. Now `hullGap(o, x, y)` (box
round live blocks for ordinary hulls; for tile-map hulls the `tdist` map read bilinearly between tile centres by `tileGapAt`, gradient for
the outward direction `_hnx/_hny`): circling holds `orbit` (14) off the real hull (bend scale `FIGHTER_BEND` 30), and on the way in to a big
hull a fighter heads for its nearest block (switch at gap > orbit + 40). Measured (`/tmp`-style `fi.mjs`: 40 unkillable 4-bay carriers vs
each Aegis, 2 seeds; share of fighter time within 100 blocks of the target that is within gun range 60 of a block): live: fighters never
came within 100 of any Aegis block, 0 damage; now Aegis I/II/III/IV 70/50/52/83%; generated ships (30 carriers vs 2): battleship 69 → 80%,
titan 89 → 91%, dreadnought 50 → 92%, leviathan 19 → 87%. 150 carriers vs Aegis I (150 s): 0 → 449k damage. (2) **Collisions**:
`tileOverlap` summed the pushes of every overlapped tile, so once a small ship was ~half a tile into solid hull the tiles behind it cancelled
the ones in front and it drifted through solid armour (b15102: corvettes 200+ blocks deep in a solid 455×577 defence, over 25/25 live blocks,
shooting its 8 rift engines from inside: all 80,000 rift blocks lost at 39.2 s). Now `buildTileDist` also builds `odist` (distance from each
solid tile to the nearest open one, outside the grid open); when S's centre is on a solid tile, the push goes toward the neighbour with the
least `odist`, depth `odist × TILE + min half size`, and `collide` caps that push at 12 (`_tin`; else 4). Rebuilt b15102 (defence + Rowans
saviour's 150 ships from the replay, 2 seeds): deepest 201–204 → 15–19 blocks (brief, craters), rift blocks lost 80,000 → 0. (3) **3+ camp
start layout** (`makeBattleScenario`, `holderRows`): loose defences used to be one block of rows per attacking camp pushed out into its slice;
at b15102 the lone defence faced a 1-ship attacker, 3,500 from Leigh's 199 ships and 770 from Rowans' Charge swarm. Now (3+ camps only;
two-camp battles and the designer unchanged) they are one block laid with `layoutDefences(loose, designs, [π], 2)` and moved out so its back
edge stands `HOLDER_ROW_GAP` (60) in front of camp 0's front (front row at least `inner` = arranged defences' reach + 40 and `fits` = rows'
half width / tan(camp 0's half-angle) + 15 out, so the block stays inside camp 0's slice), facing the middle; the block's half width counts
toward camp 0's slice (`need[0]`), other camps no longer reserve room for rows. Arranged defences (`layoutAt`) still stand where the owner put
them. **Then (owner, same evening: "the owners fleet should start right behind the arranged defences… make it live when your
happy")**: with arranged defences (`placed`) in 3+ camps (`behindArranged`), camp 0 is placed first with its front at
`defenceReach(all fixed, 0) + 60` (not `campOut`), extra rows go straight on from the arranged ones (no `campOut − 60` floor), and
every other camp also starts `defenceReach(camp 0's ships, φ) + CAMP_GAP` out (a half-plane, so ≥ CAMP_GAP from the world's fleet).
Rebuilt b15102 with Leigh's defence arranged at the world: Leigh's nearest ship 1,303 → 370. Layout checks (6 walls / a ring of 8 /
a 300×400 fort + 3 extras, 3/4/6 camps): fleet 58–166 behind them (hull estimate), enemies ≥ 200 from it. Test in
`tools/test-world.mjs` (fails on the old code: 408). Replays sent: "Arranged defence: BEFORE / AFTER". Patch note line added.
Rebuilt b15102 start: Leigh's nearest ship to his defence 1,146 → 370 (the real battle: 2,182). Re-fought (allies guessed: Tiffinator
with Rowans and Ophelia): live: rift blocks all lost; new: none lost, Leigh keeps 186/199. Tests: `tools/test-designer.mjs` (corvette 40 blocks
inside a solid wall pushed out; ramming stays < 4 in; fighters at Aegis I ≥ 50% in reach: 75%) and `tools/test-world.mjs` (3/4/5 camps with a
455×577 and four small defences: rows start by the fleet, between it and the middle, facing it, no attacker within 150); all three fail on the
live code. Bench 1,000 vs 1,000 identical shot for shot. Replays sent: "Fighters vs Aegis fortress: BEFORE / AFTER", "Yoraesca Prime
re-fought: BEFORE / AFTER".

**Fighters don't fly through fortresses (owner, 2 Dec 2026, replay b16700 "Battle of Forge World Draeka Prime": "fighters were
flying through the aegis fortress now… fix this then make it live")**, **live 2 Dec 2026**, patch notes `2026-12-02-fighters-fortress`.
Cause: since the 1 Dec fix fighters circle 14 off the real hull, and their hull dodging in `steerFighter` still steered away from the
hull's *middle* (inside: straight out from the middle; ahead: middle-direction ± 1.2 rad), which across a 700-block fortress runs
along or into a wall; before, they never came within 100 blocks so it never showed. Now for tile-map hulls: `hullGap` on a solid
square returns the short way out (descent of `odist`, 8 neighbours) and a negative gap (depth); inside a hull a fighter turns to that
direction (2.5×); a hull ahead (0.3 / 0.7 s) → slide along the outline the way it's going, angled 0.6 away (1.5×). Ordinary hulls
unchanged. Measured (`/tmp`-style `fin.mjs`: 40 unkillable 4-bay carriers with unkillable fighters vs each Aegis and b16700's
"Aegis Star Citadel Doomday Rift Defense", 90 s, 2 seeds; fighter-ticks inside the outline on a live block): live 2.0–12.2% → 0–0.56%,
in gun range 95–99% → 98% (unchanged). Replay metric (`rp4.mjs`, recorded fighter points inside the outline on live blocks): b16700
2.5%; re-fight of that fortress vs 400 of its "Chungus Swarm" carriers, live 3.5% (2,749 fighters) → 0.2% (349; depth p50 2, max 8).
Test in `tools/test-designer.mjs` (Aegis II, < 2%; live code 10.8%, now 0.16%). Bench identical. Replays sent: "Fighters vs Doomsday
Aegis: BEFORE / AFTER". **Then (owner, same morning: "some still make it in a little can you fix that, hopefully all this doesn't cost to much
extra memory")**, **live 2 Dec 2026** (owner: "make this and the latest fighter change live"; patch note line in today's entry): `fighterWall(i)` after `steerFighter` (free-flying fighters only, not
taxiing or launching): if this tick's step would end within a block of a live block of a tile-map hull (`bigBlockNear`: one grid query,
3×3 cells), the velocity into the hull (normal from `hullGap`) is removed and the rest kept at full speed (slide along the wall); if
that still lands on blocks it holds for the tick. No new memory (reuses `tdist`/`odist`). Measured: `fin.mjs` 0.00% in all 10 runs
(gun range 98%); swarm re-fight: recorded points on blocks 0.2% (536) → 0, drawn lines between points: attackers 0 (live ~980 of
~1M samples); the ~1,350 left are the fortress's own fighters taxiing through hangar tunnels, where a 1-tick line cuts a tunnel
corner (pre-existing, legitimate). Peak memory 523 → 521 MB, replay size unchanged (an every-tick point near walls was tried: no gain
for attackers, +7% replay, dropped). Test threshold now ≤ 0.05% (yesterday's code 0.16% fails it). Bench identical. Replays sent:
"Fighters at the Aegis walls: BEFORE (live now) / AFTER".

**Battles of 3+ players start head on (owner, 2 Dec 2026, replay b17006 "Battle of Lyradis": "because of flamesoldiers
reinforcing fleet made bigdogs fleet get put at an angle… the largest attacker (by cost) and world defender should always face
each other as they would in a 1v1… enemies don't attack defences from the angle that the defences were meant to be attacked
from")**, **live 2 Dec 2026** (owner: "make this and the latest fighter change live"; with the fighter wall-slide above; patch note lines in
today's entry). Cause: since 26/29 Nov every camp had its own slice of a circle round the world; at Lyradis flamesoldier (Ophelia's
ally, a guest camp) took the slot at 96°, so BigDog (2.08M cr) came in at ~220° instead of 180°, missing the way Ophelia's arranged
defences faced. Now `makeBattleScenario` with 3+ camps (`campSides` + `lineUp` in `battleSetup.js`; the circle code, `holderRows`
and `behindArranged` are gone) lays it out like a 1v1: the world's side on the right (camp 0 at y 0, guest camps beside it), the
attackers on the left facing it, the **biggest attacker by block value** (`BLOCKS` costs) at y 0. Each side's other camps go
beside, middle camp's allies first then the rest (biggest first), each on the wing with fewer of its enemies (so two camps at war
on one side end up on opposite wings), else the wing nearer the middle; `CAMP_GAP` (200) from any camp it's at war with,
`ALLY_GAP` 80 from allies. **Every other attacker stands round the world on the biggest one's wing, turned to face the world** (owner, same morning,
after a push-back version at 35° / 1,500 then 60° / 500: "still to far away… in the case that there is a player thats not allied with
the primary attacker or defender they can spawn at an angle… side 4 and side 5 to be moved forward and facing at an angle"): the
attackers' side is placed ship by ship (`SpatialHash` of placed ships: the world's side, defences with 60, then each attacker camp),
each wing camp at the smallest distance out (from the biggest's 220-line, ×1.1 steps), then the smallest angle (0.5° steps, at
most `FLANK_MAX` 80° off head on) where every ship keeps `CAMP_GAP` / `ALLY_GAP` and its middle is out to the side of the camps
already on that wing (at least half its width), never behind them. **Attackers are placed before the holder's allies**
(owner, same morning: "side 5 should spawn where side 4 spawns but on its own side"; Bo, Ann's ally, sat on Ed's wing and pushed
him out to 145° while Di got 102° on the other): only the holder's camp and the defences go in first, then every attacker, then
each of the holder's allies steps straight back (+x, 20 at a time) until it keeps its gaps. 5-player test: Di −102°, Ed 100°, Bo
300 further back; Lyradis: flamesoldier 100 further back. Defences: `layoutDefences(loose, …, [π], 2, placed)` as in a 1v1; world's side starts at
`defenceReach(0) + 60` (min 220, or 60 with arranged defences: owner's 1 Dec rule), attackers at `defenceReach(π) + 60` (min 220).
Nobody defending (two attackers at an empty world): the biggest camp at war with the biggest attacker takes the right side with its
allies. `planEvent` passes `campHostile` ([[campA, campB]] at war); without it everyone is at war except camp 0 and its guests. Two
camps: identical (80/80 scenarios). Measured (60 random 3–7 camp battles, live → now): attacker camp middles off head on median 66°
(max 153°) → 48° (max 88°; the biggest attacker always 0–6°), closest enemy hulls min 222 → 200, furthest camp front median 1,029 →
1,495 (max 2,101 → 2,664; push-back versions 2,447 and 1,815; a straight line 1,643). A wide biggest attacker reaches far round
the world itself (2,000 blocks across at 220 out spans ~±78°), so its allies beside it end up near 90°. Lyradis rebuilt from
the replay (arranged spots from it): BigDog 218° → 179°, flamesoldier beside Ophelia; re-fought (seed 7): BigDog wins both, 787 → 585
ships left. Tests in `tools/test-world.mjs` (Lyradis head on, 7 camps: sides, middles, warring allies on opposite wings, the
everyone's-enemy further out, no enemies within 120; fail on the live code). Replays sent: "Lyradis re-fought: BEFORE / AFTER",
"5 players: BEFORE / AFTER", "5 players: AFTER, closer", "5 players: wings forward, at an angle", "5 players: both wings the same".

**Fleet arrows sized by value (owner, 2 Dec 2026: "hard to spot the really big fleets on the galaxy map can you make the arrow
size represent fleet value… taking into account relative fleet value so an expensive fleet at the start of the game looks as big
as an expensive fleet at the end")**, **live 2 Dec 2026** (owner: "make it live"). Display only (`galaxy/app.js`): `fleetSizes()`
runs once per frame: every fleet's screen position, `fleetValue`, and the total of the fleets stacked with it (within `STACK_PX`,
bucketed by screen cell so it stays O(fleets); same idea as the stack tooltip, so an army that left a world as several fleets counts
as one); reference = the largest stack total on the map now; chevron size `ARROW_MIN` 6 + (`ARROW_MAX` 19 − 6) × √(value ÷ reference)
(area ∝ value; was 7–12 px by log of ship count). Drawn biggest first (small fleets stay visible on top); `pick` reach grows with the
arrow (`fsLast`); hover tooltip adds "Worth X cr" and "Arrow size: N% of the most valuable fleet on the map (Y)" / "The most valuable
fleet on the map"; map key line "Fleets: bigger = more valuable" (`.legend b.fleets`, hidden on phones like the rest of the key).
Early game (stand-in bot galaxy, 14 h) fleets are 15–21k, so all near full size; day 5 the top fleet is 579k and the median 24k, so
the few big armies stand out. Tutorial (fleets page) line and patch notes `2026-12-02-fleet-arrows` written. Checked in headless
Chrome on `dist/galaxy.html` with saved 6-player galaxies (no errors). Image sent: "Fleet arrows: BEFORE / AFTER".

**Balance data recorded for download (owner, 3 Dec 2026: "its getting to the very late game… there is a lot of data in what ship
designs are being used what weapons are being used how effective each weapon is… record all of that and when the game is over I could
download all that recorded information in the admin page and give it to you")**, **live 3 Dec 2026** (owner: "Once you've done all that
make it live"), patch notes `2026-12-03-replay-loading` (last line). **Never part of the world or sent to players** (egress): the server
appends JSON lines to `DATA/balance-<world seed>.jsonl` (a replaced game starts a new file; old ones stay on the volume).
(1) **Sim tallies (bookkeeping only, bench 1,000 vs 1,000 identical shot for shot, compute the same: 13.9 / 14.5 → 13.8 / 14.3 s)**: next to `dmgBy`, `this.dmgW` (block type of the
weapon dealing damage) and `this.dmgSrc` (ship that fired, −1 unknown) are set in `fire()` (per weapon), the projectile loop
(`P.wtype`/`P.owner`), `fighterGun` (`BT.BAY`, `Fi.own` = new fighter field, the carrier) and `stepRifts`; `damageCell`'s tally goes
through `tally(e, by, d)`: `hitBy` as before plus `hitW[ship × W_TYPES + type]` (damage taken per weapon type), `dealt[ship]`, and
`wStat[(side × W_TYPES + type) × 3]` (0 damage to enemy ships, 1 to enemy fighters via `hurtFighter(j, d)` which replaced every
`Fi.hp[j] -= d`, 2 missiles shot down by PD). `W_TYPES` 18. Memory: 76 bytes a ship (1.5 MB at 20,000 ships). (2) **Worker**:
`battleBalance(b, scen)` (`src/world/balance.js`) → per group `dealt`, `taken`, `takenBy {type: dmg}`, `lostTo {type: ships}` (each lost
ship shared by the damage each weapon type did to it) and per side × weapon `ship/fighter/missiles`; posted as `balance` beside `result`
(wrapped in try: never costs a battle). (3) **Server** (`server/game.mjs`): after each battle `battleRecord(world, B, result, balance,
entry, { computeMs, replayBytes })` (players with value/lost/destroyed/kills/bounty, groups per player × design incl. killedBy, weapons
with `units`/`cost` of those guns present from the designs), and `snapshotRecord(world)` once per game hour (`snapshotIfDue`, after
events and at the end of every `catchUp`): per player credits, income, worlds, and per design ships alive / yards / `built` of current
yards. `recordBalance` never throws (`balanceInfo.error`, logged once). (4) **Admin**: **Balance data** section (counts, MB) and a
**Download balance data** link → `GET /api/admin/balance` (admin cookie) → `server/balanceWorker.mjs` builds `exportBalance(world,
lines)` off the main thread (analysing fortress designs takes ~0.2 s each): `about`, `weaponNames`, players with `world.stats`,
`summary` (per weapon: fielded units/cost, ship/fighter damage, missiles shot down, ships and value destroyed, per credit fielded; per
design: battles, fielded, lost, kills and value destroyed (its side's kills shared by its share of the side's damage), damage dealt/taken,
per credit, survival), `designs` (every design: owner, cost, blocks by name, guns, `analyzeDesign` stats, the design data), the battle
log entries and every record. Data starts when this went live: earlier battles have only what the log keeps. Tests:
`tools/test-designer.mjs` (all damage put down to a weapon type, ≥ 90% to the firing ship, bay/fighter damage counted) and
`tools/test-server.mjs` (players refused, file download, a battle per design with weapons, lost ships put down to weapons, snapshots,
catalogue, nothing in the players' state). Checked in headless Chrome (admin section, download).

**Replays open with a progress bar for each step (owner, 3 Dec 2026: "I'm getting complaints that replays won't load I think they are
loading it's just taking a long time after clicking watch… can you make some sort of progress bar for each step")**, **live 3 Dec 2026**,
patch notes `2026-12-03-replay-loading`. Before: Watch showed a toast, downloaded the whole replay with nothing on screen, then opened the
viewer, which built the model in one blocking call. Now `watch()` (`galaxy/app.js`) opens the overlay and viewer at once and downloads with
`net.replay(id, onProgress, signal)` → `readWithProgress(res, onProgress)` (`net.js`: streams the body into a buffer sized from
**`X-Replay-Size`**, the unzipped size the server now sends from the stored gzip's last 4 bytes, `rawSize()` in `server.mjs`, on
`/api/replay` and `/api/watch`); progress goes to the viewer as `{ type: 'lsb-progress', got, total, title }` (latest one re-sent when the
viewer says ready); Back aborts the download (`closeReplay()`, `watchSeq`/`watchAbort` so a stale download never feeds a newer viewer).
The share-link page (`watchPage` in `replayFile.js`) does the same. Viewer (`viewer/app.js`): `#steps` list in the progress card,
`STEPS` download / unpack / ships / wrecks / shots / aims / overview / draw, each row with its own bar (download: MB of MB; the others a
moving stripe while working, a CSS transform animation so it keeps moving while the page is busy; a ✓ and the time when done), overall bar
weighted by `WEIGHT` (measured on a 3,000-ship replay: wrecks ~45%, shots ~28%, ships ~15%) with the download as half when there is one,
"Step k of n", a note for replays over 30 MB. `ReplayModel.steps(m, input)` / `static async load(input, before, after)` in `model.js`
build exactly what the constructor builds (it now runs the same steps), awaiting `paint()` (rAF + timeout fallback for hidden tabs) before
each. `show()` is async (callers `.catch(fail)`); the side names stay hidden while loading. Designer test battles and downloaded replay
pages get the steps without the download row. Test in `tools/test-designer.mjs` (steps in order, same model). Checked in headless Chrome
with a 15 MB replay over a throttled 1–1.5 MB/s connection (1300×850 and 412×915, game page and share link; Back during the download, then
Watch again).

**Diplomacy window easy to read (owner, 5 Dec 2026: "the diplomacy grid is hard to read… the game is about to end as we have all agreed to be allies but there are some still fighting… easy to see at a glance each person's enemies and allies and for it not to include those eliminated")**, **live 5 Dec 2026** (owner: "I don't think the still at war box is needed… then make it live"; the first version's Still at war box was dropped), patch notes `2026-12-05-diplomacy`. `renderDiplomacy()` in `galaxy/app.js`: the ●/× grid is gone; `#dip-grid` now shows one row per player still in (`.rel-row`, yours outlined) with **Allies** and **Enemies** as coloured name chips (`.rel-chip`), and a line naming who's out. Knocked-out players are also left out of the list of players above it. Heading "Everyone's allies and enemies". Phones: rows stack. Checked in headless Chrome (8 players, 1 out, 2 broken alliances; 1300×900 and 412×915).

**Defences and selling, 5 minutes (owner, 18 Nov 2026, after 2.0 went live):** "building defences will be much more important and should be able to be done reactively": `DEFENSE_BUILD_HOURS` and `SELL_HOURS` = 5/60 (were 15 h), **selling a shipyard gives back 65%** (`SHIPYARD_SELL_REFUND`, was 95%). Texts use `fmtHours()` ("5 min"). Test: defences ordered 10 min before a battle are ready for it, ones ordered 2 min before are lost with the world. Live 18 Nov 2026. **No patch notes for now** (owner: nobody is playing; he'll say when to start again).

**Bots (owner, 18 Nov 2026: "they don't have to be good, just basic bots"):** `src/world/bots.js`. A bot is a player with `bot: true` (no password; sessions refused). Every `BOT_EVERY_MIN` (10) game minutes a world event `'bots'` (`dueEvent`, after anything else due then; `world.botNext`) runs `runBots()`: alliance proposals to it are declined; any of its worlds `pinned()` by an enemy gets defences (a generated cruiser with thrusters turned to armour, up to half its credits, ≤ 200, once per world per 3 h); then shipyards for its own generated frigate/destroyer/cruiser/battleship (random, weighted to mid sizes) on the cheapest world, keeping 2 h of income back. Works on the server and the hot-seat page alike (it's an ordinary event); the server saves bot turns once per catch-up. Admin page: **Bots** field when making a game (extra seats "Bot 1"…, after the people; 1+ person, 2–10 seats in all; `bots` in `/api/admin/new-game`, `--bots` on the command line) and **Make it a bot** per seat (`makeBot()` in `world.js`, `/api/admin/make-bot`: an open seat becomes "Bot N", a named one keeps its name; its password is deleted). Diplomacy window tags bots and hides Propose. Names "Bot N" are reserved. Tests in `tools/test-world.mjs` and `tools/test-server.mjs`. Live 18 Nov 2026.

**Bots earn double (owner, 22 Nov 2026: "i found the ai too easy my designs destroy them… give them double the income as a
normal player would get so that i can play test games against them")**, **live 22 Nov 2026** (no patch notes): `BOT_INCOME_MULT` 2 in
`economy.js`; `incomeMult()` in `world.js` used by `advanceTo` (credits and stats) and `incomeOf` (so totals in the
standings, diplomacy window and the bots' own 2-hour reserve show it). A single world's income in its panel and the
capture log's "+N cr/h" stay the normal figure; militia strength unchanged. Applies to bots in a running game at once.
Test in `tools/test-world.mjs`.

**Turn-taking (owner, 19 Nov 2026)**, after playtesting against bots at 600×: a world kept being attacked and never struck back. Not the server pausing for battles (reproduced with no server, stand-in battles, exact game time: one world pinned 92% of the time, up to 12 h in a row): an enemy neighbour launching every 90 min keeps a fleet always in flight, so `pinned()` never let go. Owner's rule: "planet 1 attacks planet 2, planet 1 cannot attack again till planet 2 attacks planet 1; planet 1 can still attack planet 3 and planet 3 could still attack planet 2; if planet 2 gets conquered… that refreshes it". `world.locks` = `[{ from, to, by, def, at }]` (`upgradeWorld` default []): `addLock()` in `siegeEnds` for every fleet beaten off at a player's world (not militia, which never attacks back; origin = the fleet's leg `from`); `liftLocks()` when a fleet of `def` from `to` arrives to attack `from` (siege or joining one); `capture()` drops every lock to or from the world. `nextHop` skips locked lanes into non-allied worlds; a destination cut off by locks falls back to seeking. World panel rows **Can't attack** / **Safe from**. Fleets already flying when the lock is made carry on. After it: worst world pinned 47% (longest stretches = attacks from two different neighbours in turn, which the rule allows). Test in `tools/test-world.mjs` (fails with 2,837 locked launches with the rule off). Also: in 2.0 games fleets joining an allied attack are no longer logged (they flooded the battle log); a new enemy arriving at a siege still is. **Locks run out after 12 hours (owner, 2 Dec 2026: "the safe from rule is permanently locking out planets if players don't choose to attack back… give it a time it cant attack for? whatever makes it so planets take turns hitting each other but also so it can't be exploited")**, **live 2 Dec 2026** (owner: "Good job, make it live."). `LOCK_HOURS` 12 in `rules.js`; a lock carries `until` (`addLock`: clock + 12 h; `upgradeWorld` gives old ones `at` + 12 h, so the live game's old locks drop at the deploy); `isLocked`/`locksOf` ignore expired ones; `dueEvent` kind **`'unlock'`** at `nextUnlock(world)` (2.0 worlds) → `dropExpiredLocks`, and the usual `dispatchAll` after every event sends ships the lock held at once. A strike back still lifts it sooner; captures still clear it. World panel: each Can't attack / Safe from world shows "(up to [countdown] more)", then "· sooner if attacked from there" / "· less if it attacks there"; tooltips say so. Measured (`/tmp`-style `locks/run.mjs`: bot games with stand-in battles, 4/6/8 players, 5 days): before, lifted by a strike back after median 3–4 h, 90% within 7–12 h, but 6–8 locks a game lasted over 24 h (up to 88 h); after, none over 12 h, ~15% run out, strike-back times unchanged (median 2.8–4.2 h). Tutorial (sieges page) and patch notes `2026-12-02-turns-run-out`. Tests in `tools/test-world.mjs` (no lock older than 12 h in the 3-day bot game; holds until its time, then gone and the neighbour can be attacked; old saves get a limit). Checked in headless Chrome (a 52-hour-old lock in a saved galaxy is gone, a 6-hour one shows 5 h 57 min left).

**2.0 prices (owner, 18 Nov 2026):** cannon **120** (1.0: 50), laser **120** (80), point defence **90** (60) in `blocks.js`; shipyard crowding tax **+100% per 325,000 cr** of yards already on a world (`SHIPYARD_CROWDING_VALUE`, 1.0: 750,000; read as the same straight-line rule with a smaller number). Generated ship prices now: frigate ~950, destroyer ~1,200, cruiser ~2,600, battleship ~6,000, titan ~13,700. The Aegis fortresses were regenerated with the `tools/fortress-gen` commands so they stay exactly 750,000 cr.

**(4) Test games, first round (18 Nov 2026): `tools/sim-galaxy.mjs`** (`--players --seed --days --budget-min --out`): bots buy a shipyard whenever they can afford one, on their cheapest world, random design from their own frigate/destroyer/cruiser mix (same mix for every bot, so it's fair; an earlier version gave bots different hull sizes and the ones with dear designs couldn't build); no destinations or defences. Real battles one at a time like the server's worker; prints worlds/yards/ships per half day and where ships are (flying / in a siege / pinned / waiting for a siege), then battle sizes, compute, replay MB, memory, income vs bounty; writes `battles.csv` and the biggest and typical replays. 4 players, seed 5, 6 game days:
- **Shipyard 10× (now)**: a good tug of war (worlds 7/7/8/9 at day 6, 68 captures, 26 taken back) but **runaway growth**: yards ~double every 1.3 days (77/54/85/51 at day 6), **bounty is ~4× world income** (e.g. 1.27M vs 287k), biggest battle 118 → 730 → 2,456 → 3,058–3,796 ships (days 1/3/5/6). Server fine so far (worst battle 36 s, 527 MB peak, 43 MB of replays a game day, ~1% of the CPU) but heading for 10–20k-ship battles by day ~10.
- **20×**: slower (yards 34/0/23/26 at day 6, bounty ≈ income), but one bot knocked out on day 3 and the front froze (15/0/8/8 from day 4); biggest battle still 4,000 by day 6.
- 30× / 50× (unfair first-version bots): one bot took the galaxy by day 4.
- **Ships pile up at the front**: battles are big because whole armies wait at front worlds, pinned or waiting for a 3-hour siege to end (Bot1 at day 6 in one run: ~3,700 pinned + ~4,900 waiting of ~9,700 ships), not because they're idle. Raised with the owner with the options.
- **Owner's verdict (18 Nov 2026): "a success".** Huge battles are what he wants ("we will find other ways later so Railway can handle it"); the runaway economy is fine (1.0's game lasted 8 days); no economy change. He noted the bots never build battleships, titans or defences, as real players would.

**Redirect (owner, 18 Nov 2026):** a fleet with no orders of its own (none given, or it has reached its destination) goes for the nearest target it can reach **before that target's battle starts**; it only waits if every target is like that. A fleet still on its way to a destination waits as before. `nextHop(world, from, who, goal, ships)`: with `goal` null and `ships` given, any world with a siege whose `startsAt` comes before these ships could arrive (path length / `laneSpeed`) is neither a target nor a way through (the first version only skipped it as a target, so ships whose route ran through a besieged friendly world waited; caught on the page). `holdReason` says 'siege' when only late targets are left. Test in `tools/test-world.mjs`.

**Wait rather than wander (owner, 19 Nov 2026):** "one of my fleets that couldn't make it to a battle tried to get to a front line across the galaxy, the fight finished and it turned back around, it should have waited". In `nextHop` (seeking with ships known) a target whose battle these ships would miss now counts as *time until its battle starts + the trip there* (`waitDist`, as lane distance at their speed) instead of being skipped; Dijkstra stops once nothing left can beat it (`lateBest`), and if the late target wins the ships wait (null → `holdReason` 'siege') and decide again after the battle. Stand-in bot games (3 seeds, 3 days): fleets going straight back the way they came 13.8% → 4.5% of hops, hops 1,164 → 601. Test in `tools/test-world.mjs` (late by a minute: waits; late by 90% of the trip with another target a bit further: goes there). **Then move up and wait** (owner, same day: "some fleets wait 2 or 3 planets away from the fight, they may as well keep moving towards the fight then wait"): when the late target wins (`lateT`), `nextHop` returns the first hop along the friendly path to it, and null (wait) only once the fleet is next to it. Bot games: back-the-way-they-came 3.4% of 1,029 hops. Test in `tools/test-world.mjs`. Live 19 Nov 2026.

**Normal space at half lane speed (owner, 19 Nov 2026):** beaten fleets with no friendly lane neighbour retreat straight through normal space, which at 10× slower took a day or more, and a fleet whose destination fell meanwhile kept that world pinned the whole time. Offered: no routs, faster normal space, or (my suggestion) retreating fleets don't pin + re-route if their destination falls; owner chose **faster normal space**. `SPACE_VS_LANE` 0.5 in `rules.js`: in auto worlds `retreatPlan()` flies at `laneSpeed(speed) × 0.5` (only retreats use normal space in 2.0; 1.0 travel unchanged). Test in `tools/test-world.mjs`. Live 19 Nov 2026.

**Retreats through normal space at full lane speed (owner, 5 Dec 2026: "make retreating ships that aren't using hyperlanes just as fast as normal hyperlane travel and make it live")**, **live 5 Dec 2026**, patch notes `2026-12-05-fast-retreats`: `SPACE_VS_LANE` 0.5 → **1**. Test in `tools/test-world.mjs` updated.

**Destination chosen on the map (owner, 19 Nov 2026: "click select target then click the planet on the map, I don't want to select it from a list"):** the Destination section's list is gone: a **Fleets from here go to** row, **Choose on map** (`destPick` = the world being set, in `galaxy/app.js`; crosshair cursor, a white dashed arrow from the world to the one under the pointer, hover ring; a click on another world calls `setDest`; empty space, the world itself, Esc or Cancel stop; `select()` clears it), **Show X** and **Nearest enemy instead**. `destPick` is in the panel signature. Checked in a headless browser on `dist/galaxy.html` (set, clear, Esc).

**(5) Map and panels done 18 Nov 2026 (not live):** lanes between players at war glow red (front lines); every world of yours with shipyards draws an arrow part-way along the lane its next fleet will take (`nextFleetOf()` / `nextFleets()` in `galaxy/app.js`, refreshed ~3× a second); the world panel's **Next fleet** row ("10 ships in 1 h 30 min → Hesugon Prime (for Oridis)"); map key updated (Hyperlane / Front line / Where your next fleet goes); patch notes entry `2026-11-v2` written for players (date to be set when it goes live). Checked in a headless browser with a mid-game galaxy (bots, stand-in battles): no page errors.

**(6) Preview sent 18 Nov 2026:** `dist/galaxy.html` (offline hot-seat game with every 2.0 rule) and two replay pages from the 10× test game (`node tools/replay-page.mjs --file <packed replay> <out> <title>`, new option): a typical 179-ship battle and the biggest, 3,796 ships (15 MB page). **Live 18 Nov 2026** (owner: "make it live"): `v2-dev` pushed to `main`; he starts the fresh game on `/admin`. Patch notes entry `2026-11-v2` dated 18 Nov 2026.

## The game

A persistent online space strategy game for a small group of friends (4 to 10 players, about 4 to
start), played like OGame or Travian: build an economy, build fleets, send them out. When fleets
meet, the server resolves the battle headlessly and saves a replay that every player can watch.
Battles are huge (up to thousands of ships), 2D top-down, and chaotic: lasers, shells, missiles,
debris everywhere, hulls breaking apart. Players never control battles directly.

Build order chosen by the owner: hardest part first. Battle engine (done, being polished) →
ship designer (first version done, being tuned) → world, economy and fleets (**galaxy map: first
version done**) → server and accounts (**first version done**: the real game runs online, see
`docs/SERVER.md`). The hot-seat page (`dist/galaxy.html`) still works for testing.

## Status: battle engine

Working and tuned with the owner over several rounds. Stack is plain JavaScript (ES modules),
Node for the server sim and tools, WebGL2 in the browser, esbuild for the single-file viewer.

- `src/shared/blocks.js`: block catalogue and all weapon numbers. Single source of truth.
- `src/shared/designs.js`: ship design format plus a procedural generator for test fleets.
- `src/sim/battle.js`: the battle resolver. `src/sim/spatial.js`: broadphase grid.
- `src/shared/replayFormat.js`: replay container. `src/viewer/`: replay viewer.
- `npm run bench -- 1000` simulates 1,000 vs 1,000 and prints compute time, replay size and
  weapon stats. `npm run build:viewer` writes `dist/viewer.html` (open in a browser).

Ship design format (what the designer must save):
`{ name, cls, w, h, cells: Uint8Array(w*h) of block types, hub: cell index, stance }`.
Cell (i, j) is index `j*w + i`; column `w-1` is the nose (local +x is forward).

## Decisions the owner has made (keep these)

Weapons (numbers in `blocks.js`):
- **Laser**: long range (340), always hits, every ~15 s. Since Nov 2026 (owner's request: "penetrate
  like the heavy laser, to a lesser degree", then "even more damage, maybe 400, every 10 s", then
  15 s) the
  beam carries 400 damage that burns through blocks until spent: about three armour blocks,
  often into a second ship. Holds fire if a friendly ship is first in line. Drawn as a slim
  team-coloured bolt with an impact flash (kept slim so it can't be mistaken for a heavy laser).
- **Cannon**: slow visible shell with a bright trail, aimed with lead, then flies dead straight.
  The main damage dealer. Range **340** (owner, Nov 2026: was 260, so it still has a reason over point defence at 80). **Shells fly 30 s and missiles 90 s**
  (owner: misses mustn't vanish mid-battle; were 7 s / 45 s), so misses fly on past the fight and
  can still hit something; a shot that does run out fades over its last 2 s in the viewer.
- **Missile launcher**: huge, slow, unguided missile, range 700, flies over friendly ships,
  150 hp (was 100 until PD reached 80) so point defence can shoot it down, fires every 30 s (owner, Nov 2026: was 40 s, blast
  lowered to compensate). Blast hits everything within
  9 blocks with damage `150 × (1 − d/9)²`: one missile craters, a volley tears ships apart.
  All launchers on one ship fire together as a volley. Lead is capped at 3 s.
  **Speed 23** (owner, Nov 2026: +15%, "too slow"; was 20).
- **Guided missile launcher** (`BT.GUIDED` = 11, owner, Nov 2026: a friend wanted guided missiles):
  the heavy missile's exact stats (`guided: true` on the same `kind: 'missile'`, so volleys, aiming
  at the biggest ship, flying over friends and point defence all work the same), **135 cr** a
  launcher. In flight `steerMissile()` turns it toward its target, led like at launch, at up to
  `turn` 0.6 rad/s; if the target dies it looks (every 5 ticks) for the nearest enemy ship within
  `seek` 150, else flies straight. Replays: shot kind 3, plus a point on its path every
  `MISSILE_EVERY` (3) ticks and at its end (`gmRec/gmT/gmX/gmY`, gmT in 0.01 s); the viewer
  (`withGuided()` in `model.js`) turns the points into straight pieces drawn like heavy missiles
  (`a0` = age at the piece's start, so the smoke trail keeps growing). Looks like the missile
  launcher with a green seeker eye; designer key G. Measured (8 all-missile cruisers vs an
  equal-cost mixed fleet, 4 seeds): unguided 28% of missiles hit, score −0.30; guided 85% hit,
  score +0.35 even at 110 cr; the owner then set 135.
- **Guided missiles keep steering (owner, 25 Nov 2026: "sometimes guided missiles stop being guided"; "once this is fixed
  can you make it live")**, **live 25 Nov 2026**, patch notes `2026-11-25-guided`. Measured first (`/tmp`-style `gm/run.mjs`:
  `makeScenario` 300 v 300 with every missile launcher turned guided, 3 seeds): ~1 missile in 6 gave up for good (the 14 Nov
  "D < 2r·sin|θ|" rule set `target` −2), **2/3 of those within 3 s of picking a new target** (the nearest enemy within `seek`
  150, often right beside it inside its ~38-block turning circle), and ~22% of flight time had no target at all (none within
  150). Steering 61–69% of flight time. Now: (1) a missile that can't make the turn **flies straight past and comes round
  again** (`P.over` = flying past, kept until it's 2 turning circles away so it turns round in one clean turn; at the edge of
  reach it otherwise flipped every tick and used up its passes in seconds) and only gives up after `MISSILE_PASSES` (3) passes
  (`P.pass`; both reset on a new target); (2) **`missileSeek()`** picks the new target by distance to its hull + turning radius ×
  bearing, ships it can't turn onto +4r; **`seek` 150 → 300** in `blocks.js`. After: steering 95–97% of flight time, give-ups
  ~210 → 0 a battle, missiles that loop once 1–10 a battle, never 3 times; hits on ships / wrecks the same as before (most end
  on debris in big battles), compute per battle second the same. Bench identical shot for shot (it has no guided missiles).
  Test in `tools/test-designer.mjs` (a target beside the missile: flies past and comes back within 6 blocks; new target ahead
  beats a nearer one beside it; fails on the old code). Replay sent: "Guided missiles keep steering".
- **Point defence** (named **Anti-missile point defence** since Nov 2026: a friend didn't know it
  shoots missiles down; its palette tooltip now says so first): **range 80 against everything, 15 damage
  every 0.2 s** to ships, fighters and missiles alike (owner, Nov 2026, third round; see below;
  `fighterDamage` 15: 40 against fighters was tried in the fighter rework and the owner found it
  too good); missiles first, then fighters, then ships.
  Before: range 30, a burst every 0.2 s, "super close range, high dps" against ships.
- **Point defence fires through its own and allied ships at missiles and fighters** (owner, 13 Nov
  2026: "that's needed"). Fighters always worked this way; at missiles an allied ship in the way
  used to soak the burst (`firePD`), now only an enemy ship does. Bench 1,000 vs 1,000: missiles shot
  down 33% → 40%, missile hits 64% → 57%. Bursts at ships still stop on what's in the way.
- AI (Nov 2026): missile launchers aim at the biggest ship in range (all launchers on a ship
  agree, so volleys still land together), and a ship whose only guns are missiles sets its
  stance distance from missile range (it used to fall back to 60 and dive in).
- **Plasma cannon** (block `BT.LANCE`, weapon kind `'lance'` in code; **was the heavy laser**
  until Nov 2026, when the owner asked for it to be a projectile "to make its destructiveness more
  obvious and cool"): 10×10 multi-block turret, range 650, every **17 s** (owner, 11 Nov 2026, was 20: "a bit weaker now"), a **5,000-damage budget**
  (owner, 11 Nov 2026, was 25,000: a colossus defence fell in ~20 s. Almost all of it is pieces
  cut off from the hub, not blocks burnt: 25,000 burnt ~5% and ~90% broke off. Measured with
  `/tmp`-style harnesses, generated plasma battleships vs the same ship with heavy armour in place
  of the plasma, 60,000 cr a side, 3 seeds, advantage 25k → 5k: vs titans +0.93 → +0.96,
  battleships +0.49 → +0.35, cruisers +0.10 → +0.13, destroyers ≈ 0 both; a generated 97k-block
  colossus defence vs 90k cr of plasma battleships: destroyed in ~20 s → 4–6 min (10,000: 1–1.5
  min). Replays sent of "Bastion", a frame-cored 51k-block fortress with plasma at its nose: it
  still falls in under a minute at 5,000 (frame 45 hp is cut ~100 deep, its own nose plasma cooks
  off, hub reachable): design decides. NB `battle.now` counts ticks (0.1 s), not seconds),
  1 block wide (**reload 10 s since 13 Nov 2026**, see "Fighter nerf, plasma buff"). Now a **big glowing blue bolt with a long trail** (`K_PLASMA`, replay shot kind 2,
  `drawPlasma` in `renderer.js`; blue for every side) flying at **60 blocks/s** (cannon shells:
  45), aimed with lead (cap 6 s), life 30 s. Each tick `plasmaStep()` burns every live block on
  the segment it crosses, in order, ship after ship, until the budget is spent, then a big blue
  blast (explosion size 5); a blue burst (size 4) each time it breaks into a new hull. **Friendly
  fire on** (owner: "something that powerful has got to carve through friendly ships and enemies
  alike"): it damages allies and wrecks too, never its own gun ship. Aiming (`lanceAim` /
  `lanceCount`): the line through the most enemy ships, each ally on the line counting −2; holds
  fire if a friend is first in line or allies outweigh enemies, checked along the real led
  direction. **Friends that can't move** (`e.still`: defences, and ships with
  every thruster gone, set in `refit()`; owner, Nov 2026: plasma defences in rows hardly fired)
  count only if the bolt's path really runs through their blocks (`raycast`), not the hull-circle
  safety zone kept for ships that move. The bolt **still damages** them (owner's choice; a
  pass-through version was offered and turned down). Measured against the version before: 20
  plasma defences in designer-test rows 11 → 13.8 shots a battle, a world battle with 24 plasma
  defences 9.2 → 10.2, and zero friendly plasma damage to defences in both. **Moving friends are checked where they will be** when the bolt
  reaches them as well as where they are (owner, Nov 2026: bolts fired with a friend flying into
  the line). A ship with no thrusters counts as still only once it has stopped (speed < 1): it
  can drift on at its old speed. Measured (2 × 600 vs 600 + 4 world defence battles): friendly
  ships hit by friendly plasma 126 → 19, enemy ships hit 638 → 543, ship plasma shots 241 → 183
  (a margin of 3 on top barely helped; margin 5 without prediction was worse on both counts).
  So the "1 in 3 shots hits an ally first" figure below is out of date. `LANCE_ALLY_MARGIN` (0) widens the ally check: at 0, about 1 shot in 3 hits an ally
  first and ~4 enemies are killed per ally; at 5 allies are almost never hit but it holds fire
  far more and kills ~40% fewer. Measured at 600 vs 600 (2 seeds): ~2.2 enemy ships hit and ~1.4
  destroyed or broken per shot, ~0.4 allies destroyed. Keeps a 0.6 s blue charge-up glow at the
  gun before it fires and a muzzle flash. Old replays still draw the old white beam (beam kind 2).
  **Its blocks explode when destroyed** (`COOKOFF` in `blocks.js`: 300 peak damage, radius 16,
  ignores friendly fire, hurts its own ship and allies). One destroyed block chain-reacts through
  the whole unit: a battleship loses ~43% of its blocks and an ally flying alongside loses ~260.
  **Plasma blocks have 750 hp** (owner, Nov 2026, was 120: a friend's plasma dreadnoughts lost
  their guns at once; 1,500 was tried first, but small plasma-only ships became far too tanky for
  a squishy back-line weapon, so the owner split the difference). Cook-off blasts scale their damage to plasma blocks by hp / `COOKOFF.refHp`
  (120), so a unit still chain-reacts exactly as before once one block goes. Measured at 1,500 hp (equal-cost
  mixed fleet, 5 seeds; score = enemy ships lost share − own lost share): plasma dreadnoughts
  −0.61 → −0.33 (same ship with heavy armour instead: −0.36), first plasma block lost at 14 s → 61 s,
  plasma shots per ship 1.8 → 5.8; 2,500 hp gave −0.10 (beats the plain ship: too strong). Titans
  barely changed (−0.36 → −0.31): their plasma fires only ~1.5 times a battle whatever its hp. At
  the chosen 750 hp: plasma dreadnoughts −0.51 (plain −0.35), first plasma block lost at 29 s,
  3.7 plasma shots per ship.
- **Fighter bay** (`BT.BAY` = 12, weapon kind `'bay'`; owner, Nov 2026: friends wanted carriers,
  "more similar to missiles"): a **6×6 multi-block unit** (owner: its role is to take up space inside
  ships; was 3×3 in the first version), **225 cr** a unit (6.25 a block), 150 hp a block, keeps
  working while half its blocks survive. Every **30 s, for as long as the battle goes on (no range
  limit, owner)** it launches one **fighter** at the nearest enemy ship (`e.targets`, else
  `foeArmed`), along the open line of fire nearest that direction (the same `arcs.js` rule as guns,
  along the middle of an open slice): a bay on the hull edge launches straight out, one inside
  needs a tunnel of empty cells to space (straight at first; since Nov 2026 it can turn corners, see below). `WEAPON[BT.BAY].range` (600) only sets where a
  carrier stands (stances), the designer shows range "any". The fighter flies straight until clear
  of its ship (`ln` ticks), then `steerFighter()`: heads for its target with a little lead, then
  **circles it `orbit` (14) blocks off its hull** (owner: keep this distance), half each way round; a
  dead or disarmed target → nearest armed enemy ship (every 5 ticks). **Avoids hulls and debris**
  (owner; no real collisions, too costly): `solidAt()` box test on the ship grid at its position
  (inside → turn straight out, 2.5× turn rate) and 0.3 s / 0.7 s ahead (→ steer round, 1.5×).
  Measured: time spent inside a hull or wreck 5.4% → 0.8%. **Fighters aren't made of blocks**: like
  missiles they are separate objects with hit points, kept in their **own list** `this.Fi` (not `P`,
  so removing shells never moves them; dead ones are only removed in `updateFighters()`, which runs
  before `updateProjectiles()` and rebuilds `fgrid`). **They live until killed; no cap** (owner:
  Hobby plan; measured 1,003 ships incl. 120 carriers with 4 bays: 582 fighters at once, 4.4 ms a
  tick, 3.2 MB gzip replay, ~200 MB). Stats (owner, second round): `WEAPON[BT.BAY].fighter` = **hp 150**
  (2 cannon shells, 5 point-defence bursts), speed 30, turn 3 rad/s, **range 60** (it couldn't reach
  big ships it circled at 40), **45 damage every 3 s**; drawn about 3 blocks long (owner: bigger),
  hit radius `FIGHTER_R` 2. Third round (owner): **45 damage every 2.5 s**. Fourth round: **hp 300**
  (4 cannon shells, 20 point-defence bursts; one laser shot still kills it). Fifth round (owner, "pull
  the lever harder"): **hp 450, 45 damage every 1 s**. Measured: fighters live ~11–12 s and fire 4–6
  shots; line 2 bays −0.57, **4 bays −0.38**, heavy armour instead −0.58 (standoff −0.67 / −0.55 /
  −0.71): bays now clearly worth it, 4-bay carriers strongly. 1,003 ships incl. 120 carriers:
  630 fighters at once, 5.1 ms a tick, 4.0 MB gzip replay, ~205 MB. Gun (`fighterGun()`): an **enemy fighter in reach first** (dogfights),
  else a block of the ship it circles; never missiles. **Every weapon can kill them**: shells stop on
  an enemy fighter met before any hull (`fighterOnSegment`), lasers burn out every enemy fighter
  along the beam, plasma bolts kill every fighter they pass (friend or foe), missile and cook-off
  blasts hit fighters in the radius, point defence 15 a burst. **Targeting** (owner): point defence
  prefers missiles, then fighters, then ships; **any other cannon or laser with no enemy ship it can
  reach and bear on shoots fighters, gun by gun** (owner chose this over a whole-ship rule: an idle
  gun should fire). Missiles and plasma never aim at fighters (they only explode on ships).
  Measured with the second-round rules (PD 30 vs ships / 0.2 s, fire every 3 s; simple 44×22 test carrier, equal-credit fleets vs the usual mixed
  enemy, 6 seeds, score = enemy value lost share − own): line 2 bays −0.63, 4 bays −0.65, same hull
  with heavy armour instead −0.61; fighters live ~6 s and fire ~1 shot: most die on the way in to
  guns with no ship in reach (75% of fighter damage is aimed cannon/laser fire when carriers stand
  back; a laser kills one with a single 400 shot at 340). A whole-ship rule (guns only turn on
  fighters while no enemy ship is within the ship's reach) gave fighters 10–14 s and ~7 shots; it
  was offered and the owner chose gun by gun. Replays: shot kind 4 plus a point every
  `MISSILE_EVERY` ticks in the guided-missile columns (`gmRec/gmT/gmX/gmY`), beams of kind 3 for
  fighter guns, explosion size 0 when shot down; the viewer's `fighters()` (`model.js`) turns the
  points into pieces and `drawFighters()` draws a swept-wing craft in the side's colour with an
  engine glow, a trail and a launch flash. The bay is drawn as one hangar (shader type 12, unit
  position via a generalised `unitPos()`): dark deck in a hazard-striped frame with a parked
  fighter. Designer: key **C**, whole-unit stamps (`ShipEditor.stamp(x, y, type)`, editor
  generalised from the 10×10-only plasma code), "sealed in" warning and red X for a bay with no
  way out, hover shows its launch directions, weapon table "1 fighter / 30 s".
- **Fighter rework** (Nov 2026, second chat; owner: "rework the direction or adjust the stats, your
  choice"). The owner's four roles for fighters: (1) look cool as they fight and die, (2) at the
  start absorb a little enemy fire and do small, reliable damage, (3) hunt down ships late in the
  battle when long-range ships are shooting each other, (4) be countered by point defence. Changes:
  - Each bay opens with a **squadron of 3** (`squadron`, `squadronGap` 0.4 s; weapon field `w.sq`,
    declared for every weapon in `arcFields()`), then one every 30 s as before.
  - Fighter **speed 30 → 40**; hp and damage: tried 300 / 30 a second, then the owner chose
    **hp 600, 45 damage a second** (final, live since 10 Nov 2026).
  - Point defence against fighters: `WEAPON[BT.PD].fighterDamage`. 40 a burst was tried; **the
    owner set it back to 15** like everything else ("point defence was too good"): 40 bursts, 8 s
    of one PD, to kill a fighter.
  - **Lasers aimed at a fighter hit it only 30% of the time** (`WEAPON[BT.LASER].fighterHit`; a miss
    is drawn sweeping just past it): one 400 shot always killed one, so artillery swatted every
    fighter on the way in and role 3 never happened.
  - Targeting stays **nearest enemy ship, any range**. A "hunt the ship furthest back from the
    fighting" rule was built and measured, and did worse (fighters flew through the whole enemy
    fleet and its PD); late in a battle nearest already means the artillery left at the back.
  - Viewer: a shot-down fighter **breaks in two and the halves tumble on, burning and smoking,
    for 1.2 s** (`drawFighterDeath`, `F.dead` in `fighters()`; pure function of time, no replay change).
  - **Owner's own test** (the fair one): 100 identical 32×16 cruisers with one bay each vs the
    same cruiser with frame where the bay is, equal credits (so ~110 plain ones), 6 seeds. First
    version (cannons only, 6 thrusters, fighters 300 hp / 30 dps, PD 40 to fighters): bays lost every
    run (−0.16 no PD, −0.11 PD): a bay's ~18 fighters do ~180 damage each, while its 189 cr buys ~4
    cannons. My earlier tests flattered bays (they compared them with heavy armour, not more guns).
    Owner's second version (cannon/laser mix, 12 thrusters): today's 300/30 fighters about even;
    600 hp / 45 dps with PD 40: +0.26 no PD, +0.01 PD; **final (600 / 45, PD 15): +0.26 no PD,
    +0.16 with PD** (bays win all 6 both ways). Owner: fighters should excel in long drawn-out
    fights between tanky ships, and they do. Carrier tests below at final stats: carriers alone vs
    the mixed fleet +0.80 (plain −0.18), 30% carriers +0.34 (plain −0.04), artillery duel +0.39
    (plain +0.06), vs extra-PD enemy +0.45 (plain +0.25). The owner was told PD no longer clearly
    counters them and that all-carrier fleets are very strong; levers if needed: PD
    `fighterDamage`, squadron size, launch interval. 1,122 ships incl. 120 four-bay carriers: 1,440
    fighters at once at the opening, 3.9 ms a tick, 6.5 MB gzip replay. Bench 1,000 vs 1,000 (no bays)
    unchanged: 187.5 s, ~5.4 ms a tick.
  - Earlier measurements at 300 hp / 30 dps / PD 40 (harness in the chat, 8 seeds, 60,000 cr a side vs a generated mixed fleet; score =
    enemy value lost share − own; "delta" = 4-bay carriers minus the same hull with heavy armour in
    the bays). Old (round 5) → rework: carriers alone +0.73 → +0.62; 30% carriers in a mixed fleet
    +0.19 → +0.25; artillery duel (both fleets standoff) +0.04 → **+0.16**; vs an enemy that adds
    PD to its hull skin +0.06 → +0.09 (fighter damage there 33.7k → 12k a battle, but PD shooting
    fighters isn't shooting ships, so they still pay as decoys). In the first minute fighters soak
    ~34k hp of enemy fire in the fleet test. Fighters live ~12 s (was ~18). Pure carrier fleets are
    still strong against fleets with little PD: the levers are squadron size and fighter damage.
  - Against an enemy with **no point defence** (owner asked; the same generated fleet with every PD
    block turned into armour, 8 seeds): deltas carriers alone +0.79, 30% carriers +0.44, artillery
    duel +0.24 (vs +0.62 / +0.25 / +0.16 against the normal mixed fleet); fighters live ~20 s
    instead of ~12 and do ~2.7× the damage. Carriers win hard there, as role 4 intends.
  - Cost: bench 1,000 vs 1,000 (no bays) unchanged (187.5 s, ~5.5 ms a tick). 1,122 ships incl. 120
    four-bay carriers: 1,440 fighters at once at the opening, 3.6 ms a tick, 5.2 MB gzip replay.
- **Fighter nerf, plasma buff, 13 Nov 2026** (owner: "fighters are op… they bog down the enemy who
  eventually die"; he first chose 3 / 2 at 1 min / then 1 a minute, then before it went live
  changed to this). Where the numbers above disagree, these win:
  - Bays launch **3 at the start, then 1 every minute** (`waves: [3]`, `cooldown` 60 on
    `WEAPON[BT.BAY]`; was squadron 3 then 1 every 30 s). Sim: `w.sq` = fighters left in the current
    wave, `w.wv` = wave index (declared in `arcFields()`); entries after the first in `waves` size
    the next waves, then every wave is 1. The old schedule is `waves: [3, 1]`, `cooldown: 30`. Test in
    `tools/test-designer.mjs` checks the launch times.
  - **Lasers hit fighters 65%** of the time (`fighterHit` 0.3 → 0.65).
  - **Point defence 30 a burst** to everything (`damage`, `missileDamage`, `fighterDamage`; was 25).
  - **Plasma reload 10 s** (was 15).
  Measured against the live version (`/tmp/live` worktree of d454161): owner's-style mirror test (100
  32×16 cannon/laser/PD cruisers with one bay vs 108 with frame there, 6 seeds, 15-min limit, battles
  12–15 min): 0.00 (≈2,000 fighters a battle) → −0.14 (≈1,050; bays lose all 6). The 3 / 2 / 1-a-minute
  version alone gave −0.08. 4-bay 44×22 carriers vs the mixed fleet (120k cr, 6 seeds, ~4-min
  battles): −0.43 → −0.47 (heavy armour instead −0.51 → −0.54). Generated plasma battleships vs the
  same ship with heavy armour, vs the mixed fleet (60k, 4 seeds): −0.12 vs −0.37 → −0.06 vs −0.51.
  Bench 1,000 vs 1,000: 207 → 197 s, 5.3 → 5.0 ms a tick, missiles shot down 40% both.
- **Fighter bay tunnels with corners** (owner, Nov 2026, live since 10 Nov: "it just needs a path out of the ship"):
  a bay with no straight open line to space can still launch if a path of empty cells (4-connected,
  corners allowed, 1 cell wide is enough) leads to the edge of the ship's grid. `src/shared/bayRoute.js`
  (`bayRoute(types, hp, w, h, group)`: breadth-first search, shortest path, returns the unit's
  centre, the corners and an exit point 2 cells past the edge) is shared by the sim and the
  designer, so both agree which bays are sealed in. Sim: `bayExit()` runs after `lineOfFire` for
  bays; a straight line still wins (those bays launch exactly as before: the owner's cruiser test
  gives the identical result), otherwise the route is stored once in ship-local coordinates
  (`this.fRoutes[w.route] = { e, pts }`; blocks are never added, so it stays open) and a sealed bay
  looks again after losing blocks, at most every 2 s (`w.rtT`). A fighter launched along a route
  **taxis** (`taxiFighter()`, Fi fields `rt`/`rs`/`lx`/`ly`): it follows the points at full speed,
  moving with its carrier, doesn't shoot or steer, and its position is recorded every tick so the
  replay's corners stay sharp; past the exit (or if the carrier dies) it flies free. Designer: the
  hover readout says "fighters taxi out along an N-block tunnel" and draws the route as a dashed
  line with an arrow; the "sealed in" warning and tooltip say tunnels can turn corners. Test in
  `tools/test-designer.mjs` (L-shaped tunnel: designer and sim agree, fighters get out).
- **Point defence, cannons and missiles, Nov 2026 (owner, two rounds)**: first PD range 80 against
  missiles and fighters only (30 against ships kept) with missile hp 300; then the owner chose **PD
  range 80 against everything, a burst every 0.8 s** (was 0.2: "decent but not overpowered against
  ships", and fighters last longer), **cannon range 260 → 340** (so it's still worth picking over PD),
  **missile hp 150** (normal and guided). Flanker/raider circling distance is half the shortest
  weapon range (PD included), so PD flankers now circle at ~40 instead of ~15. Measured (missile
  boats vs the usual mixed fleet, 3 hulls × 4 seeds, share of missiles shot down / missile fleet
  score): old rules 22% / −0.29; PD 80 every 0.8 s with hp 100: 30% / −0.33, **hp 150: 19% / −0.27**,
  hp 200: 12% / −0.31. Fighters (44×22 test carrier, 6 seeds): live ~8–9 s and fire ~2 shots; line
  2 bays −0.61, 4 bays −0.62, same hull with heavy armour −0.66 (standoff −0.67 / −0.70 / −0.70):
  bays now slightly better than more armour. Bench 1,000 vs 1,000: ~6.8 ms a tick (was ~5.9, PD looks
  further and cannons reach more) but battles end sooner (140 s vs 164 s), so the same total work.
  **Fourth round (owner)**: PD **15 damage every 0.2 s** (ships, fighters and missiles), fighters
  **300 hp**, missile hp **left at 150** (owner). Measured: missiles shot down 34%, missile fleet
  score −0.41 (was 22% / −0.29 before any of this: missiles are weaker now; the owner was told);
  fighters live ~8–10 s, ~2 shots, 60% of their damage taken is aimed cannon/laser fire; line 2 bays
  −0.68, 4 bays −0.57, heavy armour instead −0.58 (standoff −0.73 / −0.66 / −0.71): about even.
  Bench 1,000 vs 1,000: 187.5 s, 5.75 ms a tick.
- **Weapon buff, 12 Nov 2026 (owner: "point defence, cannons and plasma cannons are not good
  enough")**: PD **25 damage a burst** (was 15; `damage`, `missileDamage` and `fighterDamage` all
  25), cannon shell **100** (was 75), plasma reload **15 s** (was 17), and **300 hp for laser,
  cannon, PD, missile and guided launcher blocks** (were 130 / 150 / 80 / 200 / 200; plasma and
  bays unchanged). Where the numbers above disagree, these win. Bench 1,000 vs 1,000: 244 s → 182 s,
  missiles shot down 27% → 33%, 4.7 → 6.4 ms a tick (same total work, shorter battles).
- **Flak cannon** (`BT.FLAK` = 13, weapon kind `'flak'`; owner, 14 Nov 2026: big ships had no answer to
  swarms of small ships; he turned down rule changes (plasma-first targeting, longer gun ranges, tougher
  armour) and asked for a new weapon): a **10×10 unit, 1,500 cr** (15 a block, the plasma cannon's size and
  price), **200 hp a block** (owner, 15 Nov 2026: 750 → 200 → 750 with the blow-up → "way too tanky", 200 again), **once `FLAK_POP.after` (25) of its 100 blocks are destroyed the whole unit blows up**
  (`flakPops` queue → `resolveCookoffs()`, `w.popped`; recExplosion size 3 plus a blast of radius 8, peak
  30, barely hurting the ship). The owner suggested 1 block: measured below, that lost big ships the fight. Range 700. **Every 10 s a salvo** (owner, 15 Nov 2026: "in line with plasma"; was 5 s)
  of `salvo` 5 shells, `salvoGap` 0.3 s apart, all at one ship** (owner, 14 Nov 2026: one shell was
  "underwhelming for the equal most powerful weapon"; `w.sq` = shells left in the salvo, `w.ft` = its
  target, declared in `arcFields()`), each landing within `scatter` 6 blocks of the aim point. Shells fly
  at 75 blocks/s (lead capped 4 s) with a **proximity fuse** (`K_FLAK` = 5): **a shell flies through every ship and wreck, friend or
  foe** (owner, 15 Nov 2026: "so it can get to the backlines and explode in empty space next to a ship";
  before that it burst on the first enemy hull) and bursts within `fuse` 6 of its target's live-block box
  (`boxGap()`, checked at 4 points per tick), or where it was aimed. **The shrapnel is real projectiles** (owner, 14 Nov 2026, third round: "still underwhelming";
  `K_FRAG` = 6, replay shot kind 6, `meta.shotSpeed[6]`): `flakBurst()` throws `fragments` 20 pieces (owner, 14 Nov 2026: was 30, "visually overpowering") at
  `fragSpeed` 90 (±15%), each flying up to `fragLife` 4 s until it meets something: **any** ship or wreck
  stops it (`sweep(..., -1)`), but only enemies take its `damage` 30 (60 until 15 Nov 2026) (allied hulls shield, owner's
  rule); enemy fighters on its path take it too. Directions are **uniformly random all round** (`cone` 0; owner: "more random", the
  earlier 0.6 of pieces in a forward cone ±`coneW` 0.7 rad looked lopsided). Drawn slimmer since then. **Shrapnel is queued in `this.fragQ` and added
  after the projectile loop** (`updateProjectiles()` → `moveProjectiles()`, then the queue): adding
  inside the loop could grow `this.P` while the loop held the old arrays, which ran away and used 6+ GB in
  the 3,758-ship Elenris battle. Viewer: `drawShrapnel()` (hot streaks, impact sparks, fade at the end of
  their life); `drawFlakBurst()` only draws its own streaks for older replays without shot kind 6.
  **Targeting** (`fireFlak()`, owner: "prioritising lightly armoured ships, a high weapon to armour and
  frame ratio"; "battles could have hundreds of these so you would want them not to target the same
  place"): every armed enemy ship in range, score = `e.light` (credits of guns per armour/heavy/frame
  block + 10, set in `refit()`) ÷ (1 + 1.5 × `e.flakIn`, flak shells already on their way to it) × random
  0.75–1.25; with no ship, the nearest enemy fighter. Replays: shot kind 5 (`meta.shotSpeed[5]`), explosion
  size 6; viewer `drawFlak()` (amber shell, muzzle flash) and `drawFlakBurst()` (flash, fireball, smoke, 16
  shrapnel streaks from a hash of the explosion index), shader type 13 (gunmetal battery, four barrels in
  an armoured ring, ammunition feeds, amber lights). Designer: key **K**, whole-unit stamp, `flakUnit()`,
  weapon table "40 × 60 / 5 s"; designer firepower counts the whole burst. Tests in `tools/test-designer.mjs`.
  Tuned on the owner's Draisgon Major replay (Nate's 16 "Dreadnought Mk.2", 438k, vs Cupcake's 226k swarm
  with 23 plasma destroyers), rebuilt from the replay, 3–4 seeds: today 1–7 dreadnoughts survive (56–94%
  of Nate lost). Nate's plasma → flak, Cupcake keeps plasma: first version (40 dmg, all-round, stopped by
  wrecks) 2–5; through wrecks + cone 0.6 + 60 dmg **11–13** (19–31% lost). Even money (8 dreadnoughts) Cupcake
  still wins (0–1 left, 16–25% of his lost). Both sides' plasma → flak (the owner's test) 15/16. Elenris
  Minor (3,758 ships) with every plasma → flak: 147 s compute vs 148 s. Bench 1,000 vs 1,000 identical.
  **With 5-shell salvos** (current): Nate-only flak 14–15 of 16 left (6–13% lost, battles ~85 s); even money
  (8 dreadnoughts) Nate wins 3 of 4 (5–6 of 8 left) and the 4th is mutual destruction (Cupcake 91% lost);
  both sides flak 15–16. Elenris with every plasma → flak 129 s compute (plasma 148 s). The owner was told
  even-money flak dreadnoughts now beat the plasma swarm; levers: `salvo`, `damage`, `cooldown`.
  **With real shrapnel** (current, 3 seeds each): Nate-only flak 15–16 of 16 left (0–6% lost), the swarm
  breaks in ~50 s; even money (8 dreadnoughts) Nate wins all 3 (5, 7, 8 of 8 left; Cupcake 82–84% lost);
  both sides flak 16/16. Elenris with every plasma (472 units) → flak: 95 s compute, ~650 MB like the
  plasma version (143 s), 20.5 MB replay (plasma 25.5 MB). Bench 1,000 vs 1,000 identical.
  **20 random pieces** (current), on the real Draisgon replay b29415 (388 Cupcake ships vs 16
  dreadnoughts), 3 seeds: as fought with plasma Nate keeps 2–7 (battles ~4 min); Nate's plasma → flak:
  14–15 of 16 left, Cupcake routs in 65–72 s with 95–106 ships left.
  **Pass-through shells + 200 hp** (current), owner's Zephorka replay b3751 (3 sides: Cupcake 824 +
  ally flamesoldier 130 vs Nate 158 incl. 18 "My titan" with 3 plasma each), 3 seeds: as fought Nate keeps
  8–10 and loses; Nate's plasma → flak (54 units): Nate wins all 3 (39–53 of 158 left; Cupcake 39–50 of
  824, flamesoldier 4–6 of 130), 140–153 s. Bench 1,000 vs 1,000 identical.
  **Reload 10 s** (current): Zephorka, Nate flak, 3 seeds: Cupcake still routs, but narrowly (Nate 11–18
  of 158 left, Cupcake 27–53, flamesoldier 4–6; 284–322 s). Owner's spam test: 10 flak "My titan"
  (14,527 cr, standoff) vs 76 "flak boats" (hub + flak unit + 19 thrusters, 1,920 cr), 4 seeds: boats on
  Front line or Charge lose every time (titans keep 7–10); boats on Artillery win 2 of 4 (titans keep
  2, 8, 6, 1): at 420 out they're beyond the titans' cannons and lasers, so it's flak against 2.5× the
  flak.
  **Unit blows up after N lost blocks, 750 hp** (spam test, 6 seeds per stance, titan wins; Zephorka 3 seeds,
  Nate wins): N = 1 (owner's idea): line 1/6, artillery 0/6, charge 1/6, Zephorka 1/3 (titans lose all 30
  flak units within 60 s, then their other guns); N = 10: line 5/6, artillery 0/6; **N = 25 (chosen
  pending the owner): line 6/6, artillery 6/6, charge 6/6, Zephorka 3/3** (Nate 10–24 of 158 left);
  never (old half-intact rule only, 750 hp): 18/18 and Zephorka 3/3. Owner: "way too tanky".
  **200 hp, blow-up at 25, shrapnel weaker against plating** (`WEAPON[BT.FLAK].vs`, `FRAG_VS` in battle.js:
  share of damage to frame / armour / heavy; tried 0.75 / 0.5 / 0.3, **now back to 1 / 1 / 1**). Same tests (spam line / artillery /
  charge wins of 6; Zephorka Nate wins of 3): full damage 5 / 0 / 5, Zephorka 3/3 (7–15 of 158 left);
  0.75/0.5/0.3: 6 / 0 / 5, Zephorka 1 win, 1 loss, 1 both wiped out (7–15 min battles); 0.5/0.35/0.2: 6 / 0 /
  6, Zephorka 0/3 (Cupcake keeps 141–209 of 824; with plasma 439–499). Artillery flak boats always win at
  200 hp: from 420 out only flak and missiles reach, and their 76 flak strip the titans' 70 surface guns
  each (679 → 372 in 15 s) while the titans' frame survives.
- **Shield generator** (`BT.SHIELD` = 14; owner, 15 Nov 2026: "shields keep ships alive, ships then get to
  fire for longer, making big ships good again"; to go with flak, which still lost to pure flak boats on
  Artillery): a **10×10 unit, 1,500 cr** (plasma's price), **45 hp a block**, not a weapon (`e.gens`, not in
  `e.weapons`; `analyzeDesign` returns `shield`, `shieldRegen`, `gens`). Each working generator adds
  `SHIELD.capacity` **5,000** (owner: "enough to block a single plasma hit") to the ship's pool
  (`e.shield`/`e.shieldMax`), refilled at `SHIELD.regen` **100/s** each, all the time (owner wanted it
  to regenerate so players defend generators; 100 is my pick, see below). **Every hit on the ship drains
  the pool first** (`shieldAbsorb()` in `damageCell()`, and in the laser and plasma budget loops so a
  shield soaks the beam or bolt); damage it can't take goes through. Own cook-offs and blasts too.
  **Flak shrapnel drains shields at `WEAPON[BT.FLAK].shieldMult` 0.3.** **If any generator block dies the
  whole unit explodes** (`flakPops` queue → `resolvePops()` → `popShield()`; `killCells()` so the ship's
  own remaining shield doesn't stop it; explosion size 7; blast `SHIELD.radius` 20 / peak `damage` 200
  from its centre, anyone; less than plasma's per-block cook-off) and its share of pool and regen is
  gone. A blast kills 45 hp blocks out to ~10.5 from the centre, so generators within ~6 blocks of each
  other chain (designer warns), and one near the hub can break the ship (the 3-generator titan test
  below put one by the hub and did worse than 2). A generator cut off from the ship is lost quietly
  (`refit`). `resolveCookoffs()` now runs pops, then plasma cook-offs, then pops again. Replays: `shT/shEnt/shV`
  (shield fraction ×255 when it moves ≥ 4 steps, ≥ 0.3 s apart, or hits 0/full); viewer `shieldAt()` in
  `model.js`, `drawShield()` (glow shape 5: bubble with bright rim, brighter when struck, a popping ring when
  it collapses; drawn at every zoom), shader type 14 (teal emitter dish in a ring of 8 coils). Designer:
  key **E**, `shieldUnit()`, Shield stat row. Tests in `tools/test-designer.mjs`.
  Measured (spam test as for flak: 10 "My titan" with flak vs equal-cost flak boats, 6 seeds, titan wins;
  2 generators at columns 8 and 54, rows 10–19, replacing frame, so titans cost 17,527 and face 90 boats):
  no shields line 5 / artillery 0 / charge 5; **2 gens, regen 50: 6 / 3 / 6; regen 100: 6 / 5 / 6**; regen
  200: 6 / 6 / 6; 3 gens (one by the hub, 98 boats), regen 50: 6 / 1 / 6. Zephorka (Nate flak + 2 gens on
  each titan, regen 100, 3 seeds): Nate wins 3/3 (11–17 of 158 left; without shields also 3/3). Flak
  shrapnel back to full damage against plating (`vs` all 1, owner: "he wins at Zephorka with the full
  damage"). Bench 1,000 vs 1,000 identical.
- **Flak and shield fixes, 15 Nov 2026 (owner)**. Where the numbers above disagree, these win:
  - **Shrapnel 30 a piece** (`WEAPON[BT.FLAK].damage`, was 60).
  - **Flak never bursts inside a hull**: shells fly through ships and wrecks, so ~3% of bursts went off
    inside a wreck, an ally or another enemy (never the target: the fuse stops that) and all 20 pieces
    hit one spot. At burst, if the point is on a live block (`blockAt()`), `flakOpen()` moves it along
    the shell's path to the nearest open space (back first, never behind the gun; ahead never inside the
    target's box), and the shot's flight time follows. Harness (300 v 300 generated, team 0 plasma →
    flak, team 1 plasma → shields, 4× the big ships, 2 seeds): 74/2,050 and 55/2,319 inside → 0. Test in
    `tools/test-designer.mjs` (3 of 15 inside without the fix).
  - **Blasts drain shields by what they'd really do**: `blast()` and `splash()` pass
    `min(damage, block hp)` to `damageCell` (identical for unshielded hulls). Before, overkill on weak
    blocks counted in full (and plasma cook-offs' `LANCE_COOK_SCALE` 6.25× on plasma blocks): a missile on
    a frame-cored test ship drained 6,349, now 4,797, exactly what it destroys unshielded. A generator
    going off still empties the pool, but a generator only dies once the pool is already ~0.
  - **Cut-off generators are recorded** (`recShield(e, true)` in `refit`): with no generator left nothing
    recorded the shield, so the replay bubble stayed up.
  - **Viewer: the bubble is a rounded box round the live blocks** (`liveBox()` in `model.js`, cached 0.3 s;
    `drawShield()`; glow shape `5 + corner radius / 1000`, fragment shader gets `vSize` and draws a
    rounded-rect distance field with a rim of even width, `fwidth` for anti-aliasing). The old ellipse
    round the design grid cut through the corners of big square ships (corner at 1.14× its radius),
    gave long thin ships huge glowing ends, and stayed full size round lost hull.
  - Designer flak tooltip rewritten from the live numbers (pieces per block kind, shield share, never
    bursts inside a hull, `FLAK_POP` numbers).
- **Shield refilling stacks less, 15 Nov 2026 (owner: "20 shield generators on an Aegis citadel makes it
  basically unkillable"; his rule: each extra generator adds 80% of the one before)**. `shieldRegen(n)` in
  `blocks.js` = `SHIELD.regen × (1 − stack^n) / (1 − stack)`, `SHIELD.stack` 0.8: 100, 180, 244, 295, …, never
  above 500/s. Capacity still 5,000 each, in full. Used by `refit`/`popShield`/start in the sim and by
  `analyzeDesign` (test checks they agree). Not a bug: a shield is all-or-nothing, so once total refill beat
  the attackers' damage per second nothing ever got through. Measured (`/tmp`-style harness: generators
  added inside an Aegis fortress, buried, ≥ 14 apart, ≥ 30 from the hub; designer-test layout vs an
  equal-value mixed fleet, 15-min limit, 2 seeds): Citadel III with 80 generators, old rule: shield never
  went down, 0% hull lost (the fleet did ~10,000/s, refill was 8,000/s); new rule: shield down at 48 s, 39–43%
  hull lost, still routs them. III with 40: old 12–29% hull lost, new 39–57%; III with 20: old 31–98%, new
  34–100%; II with 20 is destroyed either way (as with none). Tried too: n^0.75 (80 gens: 10–30% lost) and 90%
  per generator (cap 1,000/s; 48–98%). Ships with 2 generators: 200 → 180/s.
- **Shield pool and refill both taper, 21 Nov 2026 (owner: "balance recharge rates of shields to be cost effective and
  balanced from 1 to 100+ shields on one ship"; chose option B: "start with a bigger shield amount and recharge and each
  additional shield adds less")**, live 21 Nov 2026. Where the shield lines above disagree, this wins:
  `shieldCap(n)` = `SHIELD.capacity` 7,500 × n^`capExp` 0.65 and `shieldRegen(n)` = `SHIELD.regen` 150 × n^`regenExp`
  0.6 (both rounded; `SHIELD.stack` is gone): pool 7,500 / 11,769 / 33,501 (10) / 149,645 (100) / ~235k (200), refill
  150 / 227 / 597 / 2,377 / 3,603 a second. The sim counts working generators (`shieldLost()` in `battle.js`, used by
  `refit` and `popShield`) instead of dividing the pool by 5,000. Finding first shown to the owner: under the old rule
  (5,000 each in full, refill capped at 500/s) **big stacks were the best value, not the worst**: the full-stacking pool
  made a leviathan with 25, a colossus with 60–100 or an Aegis with 200 lose nothing to an equal-value fleet, whatever
  the refill, while 1–2 generators on a battleship/titan barely helped (focus fire drains 5,000 in ~15 s). Measured
  (`/tmp`-style `sh.mjs`: n generators buried in generated battleship/titan/dreadnought/leviathan/colossus (`makeDesign(cls,
  11)`, 6/4/3/2/1 copies) and Aegis I (as a defence), ≥ 14 apart, vs `makeTestScenario`'s equal-value mixed fleet, 15-min
  limit, 4 seeds; score gain over the same ship with no generators, enemy paid for them): old → new: battleship 1 gen +0.12
  → +0.51, titan 2 −0.06 → −0.04, dreadnought 4 +0.27 → +0.36, dreadnought 7 +0.38 → +0.58, leviathan 10 +0.52 → +0.35,
  leviathan 18 +0.55 → +0.55, leviathan 25 +1.27 (untouchable) → +1.12 (12% lost), colossus 30 +0.68 → +0.94, colossus 60
  +0.94 (untouchable) → +0.65, colossus 100 +0.93 (untouchable) → +0.40, Aegis 100 +1.03 → +0.18, Aegis 200 +1.62
  (untouchable) → +0.65. Also tried (pool, refill): linear refill and n^0.85/0.75/0.65/0.5 refill alone (stronger big
  stacks), both n^0.7 or n^0.75, 5,000·n^0.8 + 100·n^0.65, 7,500·n^0.7 + 150·n^0.6 (colossus 60/100 still untouchable),
  10,000·n^0.65 + 200·n^0.55 (battleship +0.90, too strong), 7,500·n^0.6 + 150·n^0.55. Single battles swing a lot
  (outcomes are near all-or-nothing), so ±0.3 is noise. Bench 1,000 vs 1,000 identical (no shields). Designer tooltip
  lists 1/2/10/100. Tests in `tools/test-designer.mjs`. Replay sent: "New shields: colossus with 60 generators". **Live 21 Nov 2026.**
- **Shields restart at 25%, 21 Nov 2026 (owner: "it looks a little weird with the shield continually popping on and
  off what if it needs to regen 25% of the shield pool before it reactivates")**: a hit that empties the pool sets
  `e.shDown` (`shieldAbsorb`); while down the refill goes into `e.shCharge` and the shield stays 0 (absorbs nothing, the
  replay keeps the bubble off), until `SHIELD.restart` (0.25) × `shieldMax`, then it comes back with that much. Entity
  fields declared in `makeEntity`. Same colossus-60 battle: shield off/on 306 → 3 times. Measured (same harness, 4 seeds,
  gain vs no generators, before → after): battleship 1 +0.51 → +0.46, titan 2 −0.04 → +0.11, dreadnought 7 +0.58 → +0.26,
  leviathan 10 +0.35 → +0.38, leviathan 25 +1.12 → +1.13, colossus 60 +0.65 → +0.95 and 100 +0.40 → +0.94 (untouchable in
  all 4 again: it sits on the edge, earlier runs were split), Aegis 100 +0.18 → +0.11, Aegis 200 +0.65 → +0.26. Designer
  tooltip says it. Test in `tools/test-designer.mjs`. **Live 21 Nov 2026 together with the taper below** (owner: "if your
  happy with it make it live"; no patch notes).
- **No bubble while a shield is down (owner, 22 Nov 2026: "make it so the shield disappears when it's not active")**:
  `shieldAt()` in `model.js` smoothed between records, so from the 0 record to the 25% one it drew the bubble
  growing back in while the shield was really off. It no longer interpolates up from 0 (popping ring, then
  nothing, then the bubble at 25%). Viewer only, so old replays get it too. Test in `tools/test-designer.mjs`
  (fails with the old line). **Live 22 Nov 2026**, no patch notes.
- **Shield bubbles hug the hull; shrapnel drawn right; big ships keep their shape zoomed out (15 Nov 2026,
  owner)**:
  - **Bubble = distance map** (replaces the rounded box below): `ReplayModel.shieldMap(e, t)` builds a grid
    over the live blocks plus a margin (cells `s` blocks wide, ≤ ~160 a side), each cell's Euclidean
    distance to the nearest live block (two dead-reckoning sweeps), as bytes over 0..`maxD`; rebuilt only
    when the live-block count changes, checked every 0.3 s of replay time. Margin `m` = min(12, 3 + 5% of
    the shorter half side). Renderer: its own program (`SVS`/`SFS`), one quad per shielded ship drawn
    after the glow pass (`drawShieldPass`), an R8 texture per ship (`shTex`, freed when the model changes);
    the edge is where distance = `m` (× growth for the popping ring), rim of even width, `fwidth` AA. Holes
    in hollow fortresses get their own inner rim. The old glow shape 5 and `liveBox` are gone.
  - **Shrapnel speed is in the replay** (`shotSpd`, Uint8 per shot: speed × 200 / `shotSpeed`, 0 =
    nominal). The sim picks each piece's speed in 0.5% steps (170–230 → 85–115%) so it's exact. The viewer
    drew every piece at the nominal 90, so a slow piece that hit was drawn up to 50 blocks past the hull
    (mean 6.3 blocks off); now mean 0.24, worst 0.65 (test in `tools/test-designer.mjs`). In the sim
    shrapnel really did stop (153 of ~850k piece-ticks ended inside a block). Old replays keep the error.
  - **Fewer pieces measured, not changed**: 324 flak units both sides (600 v 600 generated ×6 big ships),
    20 pieces × 30 vs 7 × 90: 12.1 → 11.4 s compute (−6%), 5.6 → 4.8 MB replay, peak projectiles 9.4k →
    5.1k; 300 v 300: no measurable compute change. Owner told it isn't worth the gameplay change.
  - **Fleet view draws big ships' blocks**: past ~60 px across on screen a ship isn't drawn as one quad
    (Aegis was a plain box); blocks at least ~1 px (`bs`). **Replaced 21 Nov 2026** (owner: "when I zoom
    out the ships are replaced with coloured squares, this looks ugly"; **live 21 Nov 2026**, no patch notes): in fleet
    view (zoom < 0.9 px a block) every ship and wreck is its own shape shrunk down. `lodCells(e, k)` in
    `renderer.js` merges its blocks into k × k cells (k = 2^floor(log2(px per block)), so a cell is under
    ~1 px, drawn at least 1.2 px so they join up), each at the mean of its blocks and alive until its last
    block dies (pure function of time; cached per entity and k); `lodColours()` = average of the blocks'
    palette colours mixed 45% toward the side's colour (wrecks: none). Quads drawn ≈ screen pixels the
    ships cover, whatever the battle size. No sim, replay or server change.
- **Flak rework: bursts, no shell, no shrapnel (live 21 Nov 2026; owner, 21 Nov 2026: "fire once every 2-3 seconds and at random
  space between heavy concentrations of enemy ships with no primary projectile just fire then flak burst… random
  bursts going throughout the battlefield for looks and for practical purposes its meant to take out large
  quantities of weak back line (thrusters and a weapon) ships that just don't die because other weapons can't reach
  them"; and earlier "you can't really see the flak projectiles only the explosions")**, on `v2-dev`, not live. Where
  the flak lines above disagree, this wins. `WEAPON[BT.FLAK]`: range 700, `cooldown` 2.5 (×0.8–1.2), `damage` **40**
  peak, `radius` 16, `scatter` 4, `shieldMult` 0.3 (`fragSpeed` kept only for old replays' `meta.shotSpeed[6]`).
  `fireFlak()`: looks at up to `FLAK_PICKS` (16) random armed enemy ships in range it bears on, score = (`light` +
  0.05) × (1 + `crowd`) × random 0.6–1.4, ×0.4 if a burst went for it in the last `FLAK_RECENT` (30) ticks
  (`e.flakIn` is now that tick); `countCrowd()` (cached `FLAK_CROWD_EVERY` 10 ticks; entity fields `crowd`,
  `crowdT`, `crowdN`) counts its side's ships within `FLAK_CROWD_R` (40) of its hull and its nearest one. The burst
  lands at a random 30–70% point between it and that neighbour (alone: just off its hull toward the gun), moved out
  of any hull (6 random tries, then toward the gun). Records explosion **10** (muzzle flash at the gun) and **6**
  (the burst). `flakBurst(x, y, team, owner, W)`: an area blast, every enemy block within `radius` takes `damage` ×
  (1 − d/R) × `FRAG_VS` (min block hp, so shields soak what it does), enemy fighters too; friends never, wrecks yes.
  `flakBurstValue(W)` (blocks.js, damage × radius × 0.7 ≈ measured 460 a burst) is flak's firepower for `e.face`
  and the designer. K_FLAK shells / K_FRAG code paths stay only so nothing breaks; no new replay has shot kinds 5/6.
  Viewer: `drawFlakBurst` (new replays: flash, shockwave ring to ~R (glow shape **5**), fireball, 14 streaks,
  embers, smoke 4 s, `FLAK_LIFE` 40), size 10 flash; replays with shot kind 6 keep the old look (`_hasFrag` =
  `m.frag.n > 0`); size 9 (hull spark, `drawFlakHit`) is only in never-live v2-dev replays.
  Why a blast: with instant shrapnel rays (an intermediate version) 98% of bursts went to the right ships but 58% of
  pieces hit nothing and each 325-cr back-line boat took ~1,400 damage to kill; recording a spark per hit was 780k
  records, nearly what the shrapnel shots had cost. Measured (`/tmp`-style `backline.mjs`: 6 flak battleships + 47
  destroyers vs 38 destroyers + 222 back-line missile boats (hub, 6 thrusters, 2 launchers, frame, artillery), 120k
  cr a side, 3 seeds): live flak 50–115 boats killed, flak side loses; instant shrapnel ~85; blast peak 80: ~165,
  peak 60: ~157, **peak 40: ~150 killed (half gone at 82–100 s), flak side wins keeping 4–5 of 6 battleships**,
  peak 30: ~130. Same flak side vs 19 generated battleships (equal value): flak doing no damage 10 left (= live
  flak: the old flak did almost nothing to them), peak 40 3–7 left. 4 × 1,000 generated with 40% new-block
  ships, 5-min limit, live → now: raw replay 71 → 52 MB, gzip 24 → 17 MB, compute 71 → 68 s. Compute is ships, not
  flak (cpu profile: step 14%, grid build 12%, collide 8%, sweep 7%, refit 6%, fire 5%; flak not in the top 18).
  Bench 1,000 vs 1,000 identical. Tests in `tools/test-designer.mjs` (lightly armoured target, every 2–3 s, never
  inside a hull, no shot kinds 5/6, a flash per burst, a crowd of four beats a loner and the bursts land among them,
  allies untouched, spread over 4 targets). Replay sent: "Flak vs back-line swarm".
- **Flak, second round (owner, 21 Nov 2026: "change the flak explosion to not have a shockwave… change the fire rate
  to be every 1 second… the damage on the enemy ships from each explosion seemed to be a perfect amount… if a ship had
  an outside layer of heavy armor I would want that to protect the blocks inside… still much less damage to
  shields")**, on `v2-dev`, not live. Where the flak lines above disagree, these win: `cooldown` **1** (×0.8–1.2); no
  shockwave ring in `drawFlakBurst` (glow shape 5 is left in the shader, unused); **armour shields what's behind it**:
  `flakReach(e, gx, gy, i, j, d)` walks the line from the block back to the burst every half block and multiplies
  by `FLAK_SHADE` for each live block crossed (heavy armour 0, armour 0.5, anything else 1). Hiding behind *any* block
  was tried first: damage per burst 470 → 147 and back-line boats killed fell to ~60 even at 1 s (frame skins shielded
  everything). Shields still take 30% (`shieldMult`). Measured: damage per burst ~435 (was 470, the amount the owner
  liked); backline test ~178 of 222 boats killed, half gone at ~40 s, flak side keeps 6/6 battleships; vs 19 generated
  battleships 2–9 left; a 24×12 frame-filled hull hit by 300 bursts just off it, damage reaching the inside per burst:
  frame skin 1,581, armour skin 641, **heavy armour skin 38**. Generated battleships' surfaces are half armour already
  and half exposed guns/thrusters/plasma, so a skin can't cover those. 4 × 1,000 mixed, 5 min: 49 s compute (live 71),
  50 MB raw / 17 MB gzip. Test in `tools/test-designer.mjs` (heavy skin takes the burst, nothing inside touched; bursts
  about every second). Replay sent: "Flak every second".
- **Flak, third round (owner, 21 Nov 2026: "explosions then shrapnel that we cant see hits ships… does 40 damage to the
  first block in its explosion radius so all blocks block all damage but no damage drop-off… less damage to shields
  but if a shielded ship is hit heaps of times… may have to reduce it to 10%")**, on `v2-dev`, not live. Where the
  flak lines above disagree, these win: `flakBurst` gives **a flat `damage` (40) to every enemy block within `radius`
  (16) that the burst can see**: `flakHidden(e, gx, gy, i, j, d)` (half-block steps from the block back to the burst)
  skips any block with **any** live block of that ship between it and the burst; no drop-off; fighters in the radius
  take 40 flat. `FLAK_SHADE`/`flakReach` are gone. **`shieldMult` 0.1** (was 0.3). `flakBurstValue` = damage × radius
  × 0.5 (≈ measured 320 a burst). Measured: backline test ~173 of 222 boats killed (half gone at ~56 s), flak side
  keeps 6/6 battleships; vs 19 generated battleships 2–3 left; repeated bursts 4 blocks off one side of a 24×12 hull,
  first damage inside after 2 bursts (frame skin), 3 (armour, 110 hp), 10 (heavy armour, 240 hp); shield drain per
  burst on a one-generator ship (5,000, refills 100/s) 121 at 30% → **40 at 10%**: at 30% 4 flak guns broke it in 13 s,
  at 10% 1–3 guns never do, 4 take 82 s, 10 take 16 s. Bench identical. Tests unchanged (the heavy-skin test still
  holds: skin takes the burst, nothing inside touched). Replay sent: "Flak: 40 to every block it can see".
- **Flak firing animation, and the whole flak rework live 21 Nov 2026** (owner: "there is no projectile for the flak
  weapons it doesn't look like they're firing… give them a better firing animation and then make it live"; no patch
  notes, as asked). Viewer only: `drawFlakFire()` for explosion size 10 (recorded at the gun right before its burst,
  size 6, same tick; it looks ahead up to 40 records at that tick for the size 6 to aim at): glow at the gun, a
  white-hot flash 6 blocks out toward the burst (the barrels' end), a cone of 5 fire jets (middle 12 blocks), 8 sparks
  flung ahead, a smoke puff drifting forward; ~1 s. All three flak rounds above went live with it.
- **Turning turrets, a new flak firing look, red cannon muzzles (owner, 22 Nov 2026: "big weapons (flak and plasma)
  sometimes look all jumbled up… shots come from very different places than the turrets are pointing. The animation when
  a flak is firing looks cheap. Cannon turrets sometimes don't have red on the end of their barrel and blend into the
  ship")**, on `v2-dev`, not live. Viewer only (no sim, replay or server change; old replays get it too):
  - **Flak and plasma turrets turn to aim.** `ReplayModel.matchAims()` (model.js) finds which turret fired each shot: a
    plasma bolt (shot kind 2) starts at its gun's centre and a flak muzzle record (explosion 10) is at its gun's centre
    with its burst (6) in the same tick, so each is matched to the turret whose centre is there then (per 20-tick window
    every turret goes into a 24-block grid as a circle covering its path; tolerance 2.5 + 2% of its distance from the
    ship's centre). **Live 22 Nov 2026** (owner: "make it all live"; no patch notes). `unitPos()` also fills `d._guns` (`{ type, lx, ly, rest }`, rest = the old out-of-the-hull direction)
    and `d._gunOf`; entities get `e.gun` (turret per block) and `e.aims[g] = { t, a }` (ship-local). `aimAt(e, g, t)`:
    pure function of time; turns onto the next shot just before it (`AIM_RATE` 0.25 rad/tick, or faster if shots come
    quicker), holds, back to rest after `AIM_IDLE` 40 ticks (`AIM_RETURN` 15). Wrecks keep the aim they had when they
    broke off. Measured: every shot matched (751/751, 10,587/10,587, 30,478/30,478); load +~0.2 s for a 3,200-ship battle
    with 2,800 turrets (1.0 → 1.2 s in Node), ~1 µs per turret per second of battle, so a 20,000-ship flak-heavy giant
    would add a few seconds.
  - Shader: detailed blocks (shape > 9.5) are always 0.5 a side, so the VS uses 0.5 and the size slot carries the
    turret's aim (`vSize.x`) and ticks since it fired (`vSize.y`), both `highp`. Flak: the barrels and mantlet turn, the
    four barrels fire in a ripple (barrel order 1, 3, 0, 2, 0.7 ticks apart, `FLAK_RIPPLE` in renderer.js), each kicks
    back 0.6 blocks and glows hot for 1 s. Plasma: the coiled barrel turns and kicks back; the muzzle flash is at the
    barrel's end (4.6 blocks out), the charge glow still on the orb.
  - **Flak firing, second look** (`drawFlakFire`): per barrel, from its own muzzle: white-hot flash, a short tongue of
    flame, two side jets from the muzzle brake, a glow, two smoke puffs drifting on (~2 s); a spent casing tumbles out
    of each side. The big glow over the whole turret and the fan of five jets are gone.
  - **Cannons**: the outline drawn along open edges was painting over glows, and guns point out of the hull, so the
    cannon's red ember sat right under it and vanished (it only showed on cannons pointing at a neighbour). Glows now go
    on after the outline (every block type), and the cannon has a bigger red-hot bore, a red rim on the muzzle brake's
    end and a soft red halo, shown from 60% strength even before full detail zoom.
  - The fragment shader declares `precision highp int` and `highp uTime`: shape codes reach ~1.25 M, past mediump
    ints' guaranteed 2^15, and on GPUs that really use 16-bit mediump (some phones) 10×10 units not pointing at the nose
    would decode as garbage. Not seen on a computer; a possible cause of "jumbled" big weapons on a phone.
  - Test in `tools/test-designer.mjs` (every flak and plasma shot traced to its turret, the turret points along each
    shot as it fires and rests before the first). Replay sent: "Turning turrets".
  - **Plasma barrel redrawn (owner, same day: "make the plasma barrel look a bit more professional, currently it's just
    a few white blocks")**: gunmetal whatever the side's colour (`col` mixed to grey on the barrel parts): a bevelled
    breech block at the orb's collar with a seam and two blue status lamps, a tapering accelerator of two shaded
    half-cylinder rails wound with raised coil bands (blue seams between them) round an open dark channel with blue
    energy pulsing out along it, a muzzle collar and two tapering focusing prongs with the glow between them. It
    **charges up**: for the 0.6 s before a shot `vSize.y` is minus the ticks left (`aimAt` now also gives `out.next`;
    plasma only, so flak's ripple is untouched) and the channel brightens, and it stays bright ~1 s after firing.
    Replay sent: "Plasma barrel".
- **Flak bursts walk to the hull, radius 20 (owner, 22 Nov 2026: "flak shots doing nothing… the ships were out of the
  range of the flak explosions… increase the damage range… really big ships might break flak?")**, **live 22 Nov 2026**
  with the turning turrets and plasma barrel (owner: "make it all live"; no patch notes). Where the flak lines above
  disagree, this wins. He was right: the burst was put a share of the target's size from its centre (alone: `radius ×
  0.8 + fuse` toward the gun; crowded: 30–70% between two ships' centres), so next to big, long or far-apart ships it
  went off in empty space. Measured (8 gunships with 2 flak + 2 plasma vs equal-value fleets, 2 seeds; bursts that hurt
  nothing): mixed 3%, battleships 17%, titans 37%, frigates 2%. Now `fireFlak()` takes that spot only as a start,
  walks from it a block at a time toward a random live block of the target (`aimPoint`; from at most 400 blocks out) and
  bursts `FLAK_STAND` 2–6 blocks short of the first hull it meets (any hull; inside-a-hull handling unchanged). Empty
  bursts → 0% for all four, 1% (10 of 854) against a generated colossus; fireFlak ~0.3 ms a burst there. **`radius` 16 →
  20**: damage per burst 435 / 437 / 430 / 444 (old) → 480 / 638 / 551 / 418 (mixed / battleships / titans / frigates).
  At radius 16 with the walk small-ship damage fell to ~370 (crowd bursts used to land between two small ships).
  Designer tooltip: "a few blocks off an enemy hull". Test in `tools/test-designer.mjs` (flak vs titans and
  dreadnoughts: < 5% empty; old code 15 of 59). Bench identical. Replay sent: "Flak bursts next to the hull".
- **Flak bursts in the open round ships (owner, 28 Nov 2026, with screenshots: "flak cannons aren't hitting in empty spaces
  between ships (i want flak to look like its randomly exploding around ships like in the movies) they are hitting exactly
  next to ships… make sure any fix works from something huge like an aegis citadel to tiny ships. once its fixed make it
  live")**, **live 28 Nov 2026**, patch notes `2026-11-28-flak-bursts`. Where the flak lines above disagree, this wins.
  `FLAK_STAND` 2–6 → **4–16** blocks off the first hull met (the burst may now be behind the start spot, further out);
  a lone target is approached **from a random side** (start = its centre + `radius` + 20 in a random direction; a ship not
  wholly in range, `whole` = centre distance + radius + 16 > range, e.g. a giant: from the gun's half, walking toward the
  in-range block `aimInRange` found); crowded targets as before (spot between it and its neighbour, then the walk). Distances
  are to the hull, so the same for every size. Bursts further out see more of a hull (fewer blocks hidden behind others), so
  damage per burst rose ~45% (`/tmp`-style `flk/run.mjs`: 6 of the "flakker" test gunships, 4 seeds, real battles; per burst
  live → 40 a block: mixed 324 → 474, frigates 288 → 333, titans 662 → 893): **`damage` 40 → 30** (mixed 378, frigates 284,
  titans 685; owner had called the old amount right); **`fighterDamage` 40** (new field, fighters unchanged);
  `flakBurstValue` factor 0.5 → 0.67 (still ~400). Gap from burst to nearest enemy hull block p10/50/90: live 1.6/3.2/5.1
  → 3.8/8.2/13.4 (mixed), titans 1.6/2.9/4.8 → 2.7/6.7/12.8, Aegis Star Citadel 1.3/2.9/5.4 → 3.8/8.3/14.6; empty bursts
  unchanged (≈0 against ships; against an Aegis ~75% both ways, nearly all at its fighters, as before). Bench identical.
  Test in `tools/test-designer.mjs` ("flak round a frigate / titan": median ≥ 6 off the hull, ≤ 20% under 3, ≤ 18, all four
  sides; fails on the old code). Replays sent: "Flak BEFORE / AFTER" vs a mixed fleet, vs dreadnoughts, vs an Aegis.
- **Flak range 900, fighter bays 45 hp (owner, 22 Nov 2026**, after asking whether flak goes for "hundreds" of back-line
  boats made of thrusters + a bay or plasma: "900 range would be fine it's meant to be a long range weapon… fighter
  bays can have their health nerfed as that should be built inside ships… 45 health per block same as frame… make a
  note for players in its tooltip that it's very fragile. Plasma is already weak so I'll leave that"), **live 22 Nov
  2026**, no patch notes. `WEAPON[BT.FLAK].range` 700 → **900** (flak ships on Artillery now stand at 540, 60% of
  it); `BLOCKS[BT.BAY].hp` 150 → **45**; designer bay tooltips start "VERY FRAGILE… build it deep inside the ship".
  Targeting was already right: `e.light` (gun credits ÷ (armour/heavy/frame blocks + 10)) makes an unarmoured boat
  score far above any warship, × crowd. Measured (`/tmp`-style `boats.mjs`: 6 of my 56×40 gunships (2 flak, 2 plasma)
  + 30 destroyers, ~93k cr, vs 20 destroyers in front + 75 bay boats (hub, 2 thruster columns, frame, bay; 510 cr) +
  25 plasma boats (1,949 cr) on Artillery behind, ~110k cr, 3 seeds): ~80% of the enemy ships flak hurt were boats;
  ~30% of bursts went at fighters (flak's fallback when no ship is in range). Boats killed, before → now: bay 19 → 42
  of 75, plasma 10 → 16 of 25; same gunships with flak swapped for heavy armour: bay 11 → 12, plasma 9 → 10. The boat
  side still won every run of that (my gunship is a rough design). Bench identical.
- **Replay downloads are a playable web page (owner, 22 Nov 2026: "when players download a replay for it to be a
  standalone playable in a browser file")**, **live 22 Nov 2026**. The combat log's Download now saves
  `battle-<world>-<id>.html` instead of `.lsbreplay`: `src/galaxy/replayFile.js` `replayPageParts(viewerDoc, meta)` gives
  the page before and after the replay (built in the browser as `Blob([head, base64, tail])`, base64 via FileReader
  data URL, so no giant JS string). The page holds `<script id="lsb-meta" type="application/json">` (id, title, sides,
  teams, computeMs, planet, t, log text, sideColors), `<script id="lsb-viewer">` (the viewer page, JSON, `<` escaped)
  and `<script id="lsb-replay" type="text/plain">` (the packed replay gzipped, base64; to read one for a bug report:
  take that text, base64-decode, gunzip, `unpackReplay()`). It loads the viewer into an iframe from a blob URL and posts
  `lsb-replay` like the game page; errors show in the page. Checked: a page built from a test battle opens from
  `file://` in headless Chrome with the right title (one containing `</script>`), side names and colours and no
  errors; the browser's gzip + base64 + fetch(data:) round trip is byte-identical. ~340 KB for a small battle (viewer
  ~170 KB + the replay gzip × 1.33).
- **Cannon rework and auto gun (owner, 20 Nov 2026: "more like a cannon and less like a machine gun")**. Where
  the numbers above disagree, these win:
  - **Cannon**: one explosive shell every **10 s** doing **500** (was 100 every 2 s; same damage per second).
    `budget: true` on `WEAPON[BT.CANNON]`: `budgetBlast()` in `battle.js` spends the 500 on the hit ship's
    live blocks nearest the impact first (out to `splash` 8 blocks), each taking what it has left: 2 heavy
    armour (240) or 11 frame (45), as the owner put it. Shields soak it like any hit. Explosion size **8**
    (viewer `LIFE/BASE/GROW[8]`, between a shell hit and a missile blast). Price unchanged (120).
  - **Auto gun** (`BT.AUTO` = 15, the last type the viewer's shape code can hold; the rift engine, 16, is drawn as type 0): a **2×2 unit**, **250 cr**
    (62.5 a block), **300 hp a block**, keeps firing while 2 of 4 survive (`MULTIBLOCK`), range **150**,
    **55** damage every **0.3 s**, bullets at **150 blocks/s**, `spread` 0.07 rad, **life 3 s** (not 30: at
    3+ shots a second long-lived misses would swamp battles). `kind: 'shell', auto: true` → projectile kind
    `K_AUTO` (7), replay shot kind **7** (`meta.shotSpeed[7]`); a bullet damages only the block it hits
    (`damageCell(hitE, hitCell)`; a 0.6 splash radius missed the block on ~70% of hits, found by measuring);
    no explosion is recorded per bullet: the viewer's `drawTracers()` draws yellow tracers and a spark where
    each ends. Idle auto guns shoot fighters like cannons. Shader type 15 (twin barrels, ammo drum),
    designer key **U** (WASD pans), `autoUnit()`, tooltip, weapon table, "must be whole 2×2 units" error.
  - **Second round (owner, 20 Nov 2026: "the fire rate was not as fast as I expected")**: **500 cr** a unit
    (125 a block), **every 0.1 s** (one bullet a tick; auto guns reload with no jitter, `w.cd = max(0, cd) +
    cooldown`, else a 0.1 s gun skipped ticks), **bullets live 10 s**. Where this disagrees with the line
    above, this wins. Measured: ~8–10 bullets a gun a second; same harness (now 1,863 cr vs 1,317 cr boats,
    60k a side, 4 seeds): charge vs cannon line −0.08, line vs line −0.13, line vs standoff −0.27; 54 auto vs
    46 cannon boats starting 600 / 120 apart: auto keeps 37 / 42 of 54, cannons 2 / 3 of 46 (90% of bullets
    hit). Load: 500 auto boats (1,500 guns) vs 707 cannon boats: 80 s battle, 3.6 s compute (4.5 ms a tick),
    343k bullets, peak 3,022 projectiles, 3.2 MB gzip replay, 64 MB heap. Bench (no auto guns) unchanged.
    **Cannon rework and auto gun live 20 Nov 2026.** Fixed 21 Nov 2026 (owner: "random blue and orange glows next to ships"):
    the viewer drew explosion size 8 blue (an old `sz >= 4` = plasma rule); now only 4, 5 (plasma) and 7 (shield pop) are blue. Live 21 Nov 2026.
  - **Third round (owner, 20 Nov 2026: "make the blocks look better, make sure it works from whatever side
    they are attached, bullets visually more impactful, maybe a 0.2 fire rate and 200 range")**, on `v2-dev`,
    not live. Where this disagrees with the lines above, this wins:
    - **Every 0.2 s, range 200** (damage 55, speed 150, life 10 s unchanged; so half the damage per second).
    - **Guns off the nose hardly fired** (an auto gun on the back of a ship: 0–17 bullets in 20 s against a
      target anywhere round it). Not the gun: `holdFacing()` took the least turn among equally good directions,
      which for a gun not facing forward is the very edge of its arc, so the target sat on the border and the
      gun (a few blocks off the ship's centre) mostly didn't bear. Now `refit()` also builds `e.faceIn` /
      `e.faceInMax`: each direction counts the least firepower within `FACE_MARGIN` (4) slices either side, the
      widest margin (4…0) that still keeps 90% of the best firepower; `holdFacing` picks from that. Applies to
      every ship holding range (broadside ships too); nose guns facing the target are unchanged. Back gun now
      75–97 bullets in 20 s from every direction. Test in `tools/test-designer.mjs` (back/top/bottom gun fires;
      fails with `FACE_MARGIN` 0). Bench 1,000 vs 1,000: 189.0 → 182.8 s, 7.00 → 6.89 ms a tick, survivors
      206:79 → 211:83.
    - **New look**: a rotary cannon on an armoured mount (bolted chamfered rim, lit dome in a collar, three
      barrels with a clamp band and glowing muzzles, hazard-striped ammunition box behind). **Barrels point out
      of the hull**: the middle of the gun's widest open run of arc slices (`arcCentre()` in `arcs.js`), in 45°
      steps; the viewer stores it in the unit code (`unitPos()` in `model.js`: 1 + position + 4 × dir, shader
      `var & 3` / `var >> 2`), the designer's `autoUnit()` rotates the same way.
    - **Bullets** (`drawTracers`): muzzle flash at the gun for 0.15 s, longer tracer (≤ 4.5) in an orange glow
      with a hot head, and on a hit a flash plus 5 sparks kicked back off the hull for 0.5 s. Viewer only.
    - Measured (`/tmp`-style harness: 18×10 hulls, 3 nose auto units 1,845 cr ×33 vs 8 cannons 1,305 cr ×46,
      60k a side, 4 seeds; live → now): line vs line −0.01 → −0.21, auto guns on the hull side +0.13 → +0.20,
      charge vs line −0.12 → −0.15, line vs cannon standoff −0.27 → −0.18. Damage 110 (same dps as live) was
      tried: −0.15 / +0.09 / −0.16 / −0.15, not clearly better; left at 55 pending the owner.
    - **Every weapon block redrawn the same way (owner, 20 Nov 2026, after seeing the auto gun: "do the same
      with the other weapons, the blocks not the projectiles")**. This reverses the older "guns are fixed mounts,
      barrels were tried and removed" look below: barrels now point **out of the hull**, which the owner asked for.
      `src/shared/weaponLook.js` (viewer and designer): single-block weapons point away from their open
      neighbours (`openDir`, the 8 cells round it, outside the grid counts as open; buried or evenly open: the
      nose); multi-block units along the middle of their widest open arc (`unitDir`; a tunnelled fighter bay down
      its tunnel's first stretch; shields don't point). 45° steps. Looks: **laser** round housing, crystal core,
      tapered focusing barrel with rings and a glowing lens; **cannon** armoured turret, one thick barrel with a
      slotted muzzle brake, ember bore; **point defence** the red dish and eye plus twin barrels; **missile /
      guided** a pod of two missiles, warheads out (orange / green seekers), hazard stripes at the back;
      **plasma** the old machine plus a coiled emitter barrel from the orb to the hull edge with blue energy
      running along it; **flak** four long barrels with muzzle brakes out of a mantlet; **fighter bay** the
      parked fighter (wings, cockpit, engine glow) and running launch chevrons face the way fighters leave.
      Shader: `unitPos()` in `model.js` now also codes single weapons (1 + dir) and unit direction (1 + place +
      n² × dir), `e.unit` is Uint16; the shape code's var field is 12 bits (`(code >> 8) & 4095`) and the
      debris flag moved to 2^20 (`DEAD_BIT`); helper `rotd()`. Designer: `gunGlyph()`, and `plasmaUnit` /
      `flakUnit` / `bayUnit` take the weapon. Old replays get the new look too (it's worked out from the
      designs). No sim, replay or server change.
      **Second pass (owner, same evening: "make laser and cannons look more different", and he didn't like the
      bay; he confirmed barrels on guns are wanted now despite the earlier no):** **laser** = a long glowing
      faceted crystal between two slim rails, a pulsing energy line to a bright tip, no round turret (so it
      never reads as a cannon); **cannon** = a squat dark octagonal gunmetal turret (`col *= 0.78`), short fat
      barrel, big vented muzzle brake, ember in the bore, no other glow; **fighter bay** = dark steel hangar
      deck with panel seams (colour overridden from the bay's gold, which made the old deck and fighter look
      yellow), thin hazard rim, a runway with running amber lamps to dark open doors on the exit side, a small
      grey fighter (fins, cockpit, engine glow) nose to the doors. Designer `gunGlyph` / `bayUnit` match.
    - **Third round and the new weapon looks live 20 Nov 2026** (owner: "make it live"; no patch notes, as asked).
  - **Fourth round (owner, 21 Nov 2026: "half the fire rate double the damage but make the bullets look like
    they're firing faster")**, on `v2-dev`, not live: **every 0.4 s, 110 damage** (same damage per second). The
    viewer draws every recorded bullet twice, the second `AUTO_GHOST` (2) ticks behind on the same line with its
    own muzzle flash and hit sparks (`drawTracers`), so it still looks like a bullet every 0.2 s; `LIVE_POST`
    6 → 10 in `model.js` so the late copy's sparks aren't cut off. Measured (`/tmp`-style duel: the auto-gun
    brawler vs the generated mixed fleet, 60k cr, 4 seeds): bullets halved (≈ 8–13k → 4–6k a battle), the brawlers
    a little weaker (5/6/4/6 of 18 left vs 7/7/8/5; 110 overkills 45-hp frame); 712-ship mixed battle replay 8 →
    7 MB raw. Side-gun test now uses a heavy-armour target (a small armour one died in ~10 s) and checks bullets
    per second. Bench unchanged. Replay sent: "Auto gun: every 0.4 s, 110 damage, drawn as two tracers".
  - **Bullets twice as fast (owner, 24 Nov 2026: "Auto guns don't look quite right to me what if the projectiles went
    twice as fast?")**, on `v2-dev`, **not live**: `WEAPON[BT.AUTO].speed` 150 → **300** (life still 10 s, so misses fly
    twice as far). Viewer `drawTracers`: the streak's longest length grows with speed (max(4.5, 0.3 × blocks a tick),
    core max(3.2, 0.213 ×)), so old replays (speed 150 in their `meta.shotSpeed[7]`) look exactly as before. NB the code
    has **55 every 0.2 s** with no `AUTO_GHOST`: the "fourth round" above (0.4 s / 110, ghost tracers) isn't in the live
    code. Measured (`/tmp`-style `auto/run.mjs`: 60 gunboats from the auto gun test (2 units, 1 auto unit pair) vs the
    equal-cost mixed fleet, Charge and Front line, 4 seeds): bullets hitting ~84% at both speeds, outcomes and compute the
    same within noise. Bench unchanged (no auto guns in it). Replays sent: "Auto guns: BEFORE / AFTER".
    **Owner, same day: the 21 Nov "fourth round" was him hunting for why auto guns looked wrong; it was the speed ("2 times looks
    a lot better… how much faster can we go… bullets are very fast").** Measured (`/tmp`-style `auto/speed.mjs`: 150 line vs
    150 charge gunboats, and 60 vs the mixed fleet; speeds 150 → 3,000, life 10 s): **compute flat at every speed** (~1.0 s
    for a 48 s 300-ship battle; sweeps test the whole segment, so no tunnelling), hits 88% throughout, replay size flat, peak
    bullets in flight 2,191 → 1,404. The limits were drawing: (1) **flight times rounded to 0.01 s** put a hit's end point up to
    speed × 0.005 off the hull (300: 1.4, 1,000: 4.9, 3,000: 14.9 blocks, measured on a still heavy wall); now **auto bullets
    (shot kind 7) store flight in 0.001 s** (`shotEnd` ×100, Uint16 so ≤ 65 s), `meta.autoFlightMs` 1 tells the viewer
    (`straight()` divides by 100; replays without it keep /10): worst 0.25 / 0.49 / 1.37 blocks. (2) the streak is **capped at
    14 blocks** (core 10) so very fast bullets don't read as beams. (3) Can't be fixed: a faster bullet is on screen for fewer
    frames (range 200 at 1× and 60 fps: 300 → 40 frames, 1,000 → 12, 2,000 → 6), so fewer tracers are in flight at once.
    **Owner chose 225** (same day, after the 300 / 600 / 1000 / 2000 replays: "it does look better but it's hard to tell what's
    going on… 300 is better than 150 for sure but I think the sweet spot is actually between them"); streak at 225 = 6.75 blocks.
    Patch notes entry `2026-11-24-autogun` written. **Live 24 Nov 2026** (owner: "make it live as long as the spark fix doesn't use
    too much more compute or memory": it uses none, same Uint16 column, one meta flag) together with the 0.001 s flight times
    and the streak cap. Test in `tools/test-designer.mjs` (bullets at 2,000 end within 2 blocks of the wall's
    face in the replay; 9 blocks with the old rounding). Bench identical. Replays sent: "Auto gun bullets at 300 / 600 / 1000 /
    2000".
  - Measured (16×10 hull, 3 auto gun units 1,113 cr vs 8 cannons 1,317 cr, 60k cr a side, 4 seeds; score =
    enemy ships lost share − own): auto charge vs cannon line −0.06, line vs line −0.03, line vs cannon
    standoff −0.16; starting at 120 apart auto guns win (27/54 left vs 9/46). A third of bullets hit allied
    hulls in a crowd (allied hulls block shots, owner's rule). Bench 1,000 vs 1,000: 11.6 → 11.8 s compute,
    cannon shells 95k → 26k, replay 3.42 → 2.69 MB gzip, survivors 200:75 → 206:79. Tests in
    `tools/test-designer.mjs` (2 heavy / 11 frame, whole units, bullets fired).
- **Cannons every 9 s, range 360 (owner, 25 Nov 2026: "I've accidentally made auto guns way op… damage to 45 and range to
  130… cannons… fire rate to 7 seconds and… range to 360"; after pure-fleet tests he tried 50/170 & 8 s, then the cannon
  change alone, then chose "9 s / 360 range for cannons")**, **live 25 Nov 2026** (owner: "go live"; patch notes
  `2026-11-25-gun-balance`). Cannon `cooldown` **9** (was 10, +11% damage per second), `range` **360** (was 340), 500 a shell.
  **Auto guns unchanged** (55, range 200). Measured (`/tmp`-style `pairs.mjs`: pure fleets of one 18×10 frigate hull, 60k cr a
  side, 4 seeds; "armoured" = heavy skin + armour core: 25 auto boats (3 auto units, Charge) / 32 cannon boats (8 cannons,
  Front line) / 32 laser boats (8 lasers, Front line); "thin" = armour rows + frame core). Armoured, wins of 4 (auto vs cannon
  / cannon vs laser): live 10 s/340 autos 4 / lasers 4; 10 s/360 autos 3 / cannons 2; 9 s/340 autos 3 / cannons 2; **9 s/360
  cannons 3 / cannons 3**; 8 s/340 cannons 4 / cannons 3; 8 s/360 cannons 4 / cannons 3; 7 s/360 with auto 45/130 cannons 4 /
  cannons 4. Fire rate decides it more than range. Auto vs laser: lasers win 4 of 4 at every setting. Thin hulls: lasers win
  everything at every setting (one 400 laser shot burns a frame core to the hub). Pure-fleet results are knife-edge, so small
  changes swing them a lot. Test fix kept: the flanker test's battleship is unkillable too (with faster cannons it died
  before the flanker reached it). Replays sent: pure-fleet BEFORE / AFTER pages for each tried version.
- **Doomsday Interdimensional Rift Engine** (`BT.RIFT` = 16, weapon kind `'rift'`; owner, 22 Nov 2026, inspired by his
  Elenris Minor replay b28350, where 1,440 guided missiles circled a hollow fortress's courtyard, the bug fixed 14 Nov:
  "a 100*100 sized weapon fragile and explosive but can be put inside ships… doesn't need line of sight… 30 seconds to
  start firing… green… 150,000 credits… summon this effect at an empty space in the middle of enemy ships slowly adding
  more and more green projectiles that start swirling over another 30 seconds and then for them all to be released").
  **Live 22 Nov 2026** (fifth round below). Owner's answers: **fires again and again** (charge 30 s, swirl 30 s, release, charge again:
  ~1 rift a minute); released projectiles **fly straight and explode**; **point defence can't shoot them down**;
  strength: **"focus on it looking good first, we will balance it later"** (every number is a first guess).
  - `blocks.js`: 100×100 unit (`MULTIBLOCK` size 100), **15 cr a block = 150,000**, **20 hp**, mass 1. `WEAPON[BT.RIFT]` =
    `{ charge 30, swirl 30, count 200, damage 150, splash 8, speed 50, life 10, radius 45, orbit 25, cooldown 60, range 0 }`.
    `RIFT_POP` `{ after 50, radius 70, damage 900 }`: once 50 of its 10,000 blocks are destroyed the whole engine
    detonates (killCells, explosion **12**, `blast(..., anyone)` hurting its own ship). A plasma bolt that reaches it
    (5,000 budget, ~250 of its blocks) always sets it off: the demo ship needed a 16-block heavy belt to live long
    enough (an 8-block mixed skin lost both engines at ~19 s to 430k of generated ships). `isWeapon` includes it.
  - `src/shared/rift.js` (sim and viewer): `riftParticle(k, n, seed, age, out)` = where projectile k is `age` s after its
    rift opened (appears at `riftSpawnAt` = 92% of the swirl × k/n, spirals out from the eye over 1.6 s to its orbit
    0.22–1.0 × radius, every one the same way round, the vortex speeding up to 2.5× by release; `vx/vy` = its release
    direction, the orbit bent 0.75 rad outward), `riftSpeedStep` (85–115%, in `shotSpd` steps), `riftHash`. **The swirl
    is never simulated or recorded**: nothing exists until release, then the sim makes real projectiles from these
    positions and the viewer draws the swirl from the same function (test: shots start < 0.3 blocks from it).
  - Sim (`battle.js`): one weapon per unit with `omni: true`, skipped by `facing`/`updateLineOfFire`, `e.face`, stance
    ranges and flak's `gunCost` (so a rift ship isn't flak's favourite target and doesn't stand at range 0). `fire()` →
    `fireRift()`: charged (`w.sq` 0) → `riftSpot()` (of up to `RIFT_PICKS` 24 armed enemies, the most enemy value within
    `RIFT_NEAR` 200 × random, ×0.15 near an open rift so engines spread out; centre = value-weighted middle of those
    enemies, moved out in rings of 8 to the nearest point with no hull box within `RIFT_CLEAR` 20), snapped to the
    replay grid, recorded, `w.sq` 1, `w.cd` = swirl; then `releaseRift()`: `K_RIFT` (8) projectiles, owner -1, fly over
    friendly ships (`sweep(..., team)`), `blast()` on the first enemy ship or wreck (explosion **11**), not in the missile
    grid (PD can't see them). `updateRifts()` (after resolveDamage): a rift whose engine popped, broke off or died
    collapses; an open rift sets `lastClosing` so a quiet swirl doesn't end the battle as stalled. Pops queue through
    `flakPops` → `popRift()`.
  - Replay: columns `rfT0 rfT1 rfX rfY rfN rfSeed rfTeam rfEnd rfSrc rfLX rfLY` (end 0 released, 1 collapsed, 2 open
    at the battle's end), shot kind **8** (`meta.shotSpeed[8]`), explosions 11 and 12. Old replays have none.
  - Viewer: **shape code type 0 = the rift engine** (the type field is 4 bits and empty cells are never drawn), the var
    field is now **14 bits** (`& 16383`, a 100×100 place needs 9,999) and `DEAD_BIT` **2^22** (codes stay < 2^24, exact in a
    float). Shader: gunmetal housing, chamfered rim, four corner pylons, a coiled outer ring and a counter-turning inner
    ring of emitter plates with glowing slots, a green spiral vortex with a white eye; size slot = charge (0..1) and 1 +
    rift fill while open (`ReplayModel.riftEngines(e, t)` from `e.rfEng`: engine centres, `blk` engine per block, each
    engine's [open, end] ticks, matched by `rfSrc` + `rfLX/LY`). `drawRiftEngine` glow over the ship at any zoom;
    `drawRifts` (opening flash and ring, deep-green well, rims, 3 turning spiral arms, every projectile with a 3-step
    curved trail, crackling arcs re-picked every 0.3 s, release burst and shock ring, or a collapse sucking them into the
    eye), `drawRiftShots` (green orbs with trails), `drawRiftBoom` (11 green blast; 12 detonation fireball, ring,
    streaks, `RIFT_BOOM` 60 ticks). All pure functions of time; ring = glow shape 5 again.
  - Designer: key **V**, palette colour, `riftUnit()` drawing, tooltip and weapon-table hint, "count × damage / ~60 s",
    range "any"; `analyzeDesign` treats it as omni (never buried, no arc), damage/s = count × damage / 60, left out of
    min/max range, error "must be whole 100×100 units", warning "EXPLOSIVE…". Galaxy thumbnail colour.
  - Measured (`/tmp`-style: 2 hand-built 162×148 "Rift Dreadnoughts" (engine in a 16-block heavy belt, cannons/lasers/PD
    on the skin, 255,571 cr, Artillery, Back) + 102 generated escorts vs an equal-value mixed fleet, 3 seeds): 5–7 rifts a
    battle, 54–90% of projectiles hit (in a 40-frigate test only 10%), 1–2 engines detonate; seed 3 the rift side won by
    rout. Bench 1,000 vs 1,000 identical shot for shot. Test in `tools/test-designer.mjs`. Replay sent: "Doomsday
    Interdimensional Rift Engine" (seed 3: 5 rifts, two collapse).
  - **Second round (owner, 22 Nov 2026: "I like the green projectile, the rift, lighting and see the block design but I
    don't like the green circles around the attack. The projectiles should hit enemy ships as they circle around as
    well and can you get the circling to look more similar to how the rockets circled in the replay")**, on `v2-dev`,
    not live. Where the rift lines above disagree, these win:
    - **Swirl shaped like the replay's missiles.** Measured in b28350 (607 missiles looping 3+ times between 100 and
      160 s round one point): **285 clockwise, 322 anticlockwise**, each on its own loop (fitted radius 45–90) whose
      centre sat 16–54 blocks off the middle, so the loops overlap in a rosette with a bright knot at the centre and
      long thin trails. `riftParticle` now: loop radius `rho` = radius × (0.28–0.5), its centre `rho` × (0.75–1.25)
      from the eye (so the loop passes back near it), half each way round, starting at the eye, loop centres turning
      round the eye at `PREC` 0.09 rad/s, speed `orbit` (28) × (1 + `ACCEL` 0.6 × age / swirl); release along its
      loop. `radius` 45 → **60** (the swirl reaches ~60 from the eye), `RIFT_CLEAR` 20 → **30**.
    - **Swirling projectiles hit enemy ships**: `stepRifts()` (after `fire`, before cook-offs) sweeps each live
      projectile from last tick's swirl point to this tick's (`sweep(..., team, shipsOnly)`: friends and wrecks are
      flown through), a hit = the same blast + explosion 11, the projectile is gone (`r.alive`) and recorded in
      **`rkRift` / `rkK` / `rkT`**; only survivors are released. Demo battles (same harness, 3 seeds): ~40% of
      projectiles hit ships while swirling (seed 1: ~555 of 1,400), the rest released.
    - **No rings**: every glow-shape-5 ring is gone (opening, rim, inner, release, collapse, blast 11, detonation 12)
      and so are the spiral arms; a faint haze, the bright eye, the projectiles with 7-step (0.7 s) thin trails and
      the arcs stay. Viewer `rift.dieAt[i][k]` = tick a swirling projectile hit (from `rk*`), not drawn after it.
    - Test in `tools/test-designer.mjs` (swirl hits on a still enemy, survivors released from the swirl, a green
      blast for every hit). Bench identical. Replay sent: "Doomsday Interdimensional Rift Engine" (seed 1, 7 rifts).
  - **Third round (owner, 22 Nov 2026: "the projectiles need to also hit debris and the targeting needs to be a little
    more in the middle of enemy ships, 2/4 of the rifts mostly missed the enemy fleet… make more projectiles, 500
    instead of 200 maybe")**, on `v2-dev`, not live. Where the lines above disagree, these win:
    - **Why rifts missed**: they opened among the enemy (16 / 26 enemy ships within 100 of the centre) but the fleet flew
      on during the 30 s swirl (1 / 1 left at release). **Rifts now drift with the enemy**: `driftRift()` every
      `RIFT_TRACK` (5) ticks heads for the value-weighted middle of the enemy ships within `RIFT_FOLLOW` (150) of the
      centre (velocity half old, half (target − centre) / 1.5 s, capped `RIFT_DRIFT` 15 blocks/s), straight lines
      between, points recorded as **`rpRift / rpT / rpX / rpY`** on the replay grid (viewer `rift.path[i]`,
      `rift.at(i, t, out)` joins them exactly). `releaseRift` brings the centre up to the tick first (fire runs before
      stepRifts). Spot: `RIFT_NEAR` 200 → **150**, `RIFT_CLEAR` 30 → **15**. Same battle (seed 1): enemies within 100 at
      release 1 / 1 / 4 / 28 / 1 / 4 → 9 / 5 / 12 / 19 / 6 / 4 (fewer than at open because the swirl kills them).
    - **Swirling projectiles hit debris** (and enemy ships; they still fly through friendly ships): `sweep(..., team)`
      without shipsOnly. Debris takes most of them: 1,611 of 2,624 swirl hits in seed 1 were on wrecks, each blast
      leaving more wreckage for the next.
    - **`count` 200 → 1,000** (owner said 500): at 500, ~94% were used up before release (~40 released per rift); at
      1,000 the swirl grinds a hole through the wreckage and ~400 per rift get released (1,500: ~960, and the rift side
      routs the enemy before the third rift). Seed 1 at 1,000: 5 rifts, 4,172 green blasts, 1,660 released. Viewer: the
      trail's centre points are worked out once per rift per frame; ~20 ms frame JS with two full rifts (software GL).
    - Test now 120 frigates (40 died during the first swirl at 1,000), checks the release against the drifted centre,
      counts swirl + released hits. Bench identical. Replay sent: "Doomsday Interdimensional Rift Engine" (seed 1).
  - **Fourth round (owner, 22 Nov 2026: "the rift moving is to strong with proper targeting it should become balanced…
    one rift has probably 15 nearby ships which is perfect, the other rift has maybe 2")**, on `v2-dev`, not live. Where
    the lines above disagree, these win: **rifts no longer drift** (`driftRift` gone; the `rp*` columns stay in the
    format, always empty, the viewer still reads them). **New aim** (`riftSpot`): the old one scored a ship's
    surroundings by *value* and opened at their value-weighted middle, so one big ship pulled the spot into empty space
    (v2's 1:30 rift: 3 enemies within 100). Now up to `RIFT_PICKS` 40 armed enemy ships are candidate centres, each
    scored by `riftCrowd()` (enemy ships within `RIFT_REACH` 70 count 1, out to `RIFT_OUTER` 110 count ½; ×0.15 within 160
    of an open rift; × random 0.9–1.1); the best moves to the middle of the ships round it (3 mean-shift steps), then to
    the nearest clear spot (`RIFT_CLEAR` 15) within `RIFT_SHIFT` 40, else opens right there. Same demo battles (3 seeds,
    13 rifts): enemies within 100 at open 15–44 (one late rift 7, when few were left); of those ~60% are destroyed before
    release, the rest fly out of reach. Test checks no drift points and ≥ 12 enemies within 100 at open. Bench identical.
    Replay sent: "Doomsday Rift Engine v4" (seed 1).
  - **Friendly ships stop rift projectiles (owner, 22 Nov 2026: "make projectiles hit friendly ships but do no damage
    and then make it live")**: swirling and released projectiles explode on the first ship of any side or wreck they
    meet (`sweep(..., -1)` with no team skipped); the blast is the usual `blast(..., team)`, so friends take nothing
    (enemies within the splash still do). Test: an unarmed friendly cruiser moved into the swirl gets green blasts and
    loses no hp to them. **The whole rift engine is live 22 Nov 2026** (no patch notes, as asked).
  - **Twice the size (owner, 28 Nov 2026: "complaints the doomsday attack was not big enough… projectiles circle in an area about
    twice the size it may need more projectiles too")**, **live 28 Nov 2026** (owner: "yes great change make it live"): `radius` 60 → **120**, `orbit`
    28 → **56** (loops turn as fast as before), `count` 1,000 → **2,000**. `riftSpot` numbers scale with the radius (`RIFT_SCALE`
    = radius / 60: `RIFT_REACH` 140, `RIFT_OUTER` 220, `RIFT_SHIFT` 80, `RIFT_APART` 320; `RIFT_CLEAR` 15 kept). **The swirl's
    shape is in the replay** (`meta.rift = { radius, orbit, swirl }`; viewer `model.rift.W`, passed to `riftParticle` in
    `drawRifts`), replays without it draw radius 60 / orbit 28, so old replays still line up with their recorded hits. Measured
    (`/tmp`-style `rift/run.mjs`: 2 of the test's 132×124 rift ships, made unhittable, vs `makeTestScenario`'s equal-value mixed
    fleet, 200 s, 3 seeds): old 6 rifts, enemy routs at 187–204 s; new (2,000) 4–6 rifts, swirl hits 3.6–6.8k (was 1.3–2.9k), rout
    at 132–188 s; 3,000 tried: rout ~100 s, viewer frame 3.3 → 11.8 ms (software GL, one full rift; 2,000: 3.3), so 2,000 chosen.
    Compute and replay size unchanged. Bench identical. Test in `tools/test-designer.mjs` (the viewer uses the recorded shape;
    an old replay without it draws radius 60). Replays sent: "Doomsday rift: BEFORE / AFTER". Patch notes `2026-11-28-bigger-rifts`.
  - **Rift ships hang back (owner, 3 Dec 2026: "designs with weapons that have no range sit back as far as they would if they
    had a 900 range weapon (for stances that sit back based on weapon range) and make it live")**, **live 3 Dec 2026**, patch notes
    `2026-12-03-rift-range`. The rift engine (range 0) was skipped when `refit()` works out stance ranges, so a rift ship stood by
    its other guns (the test ship's cannons: Artillery 216) or, with none, at 60 × 0.6. Now `WEAPON[BT.RIFT].stand` **900** goes into
    `far` only, the range Artillery and Skirmisher use (×0.6 = **540**); Front line (`direct`), Charge, Flanker, Raider and `e.reach`
    unchanged, as for flak (900, also only in `far`). Fighter bays keep their 600 (they have a range in the code). Designer stance
    hints say "a Doomsday Rift Engine counts as 900". Bench identical (no rifts). Test in `tools/test-designer.mjs`. Replays sent:
    "Rift ship on Artillery: BEFORE / AFTER" (2 of the test's rift ships vs the equal-value mixed fleet).
  - **Rifts never open inside ships (owner, 4 Dec 2026: "players are making doomsday engine ships but the rifts are opening up
    inside ships killing other rift ships instantly; rifts should never open up inside ships even those with closed up holes inside
    the ship… make it live")**, **live 4 Dec 2026**, patch notes `2026-12-04-rift-spots`. Cause: `riftSpot` looked for a spot
    `RIFT_CLEAR` (15) clear of every hull's box (`riftClear` → `boxGap`, the box round live blocks, so holes inside a hull already
    count as hull) only within `RIFT_SHIFT` (80) of the crowd's middle, and otherwise "opened in the middle anyway", i.e. inside a
    ship of a packed fleet of 132×124 rift ships. Now the rings carry on outward (8 apart to `RIFT_SHIFT` exactly as before, so
    every rift that found a spot opens in the same place; then 16 apart) to `RIFT_FAR` 1,500, and if nothing is clear `riftSpot`
    returns false and `fireRift` looks again in a second. Worst case (nothing clear) ~20 ms per engine per second. Measured
    (`/tmp`-style `rift2/run.mjs`: a fixed 5×5 pack of the test's rift ships 6/12/20 blocks apart vs a lone rift ship, 3 seeds):
    3 of 126 rifts inside a hull → 0 of 124, closest hull 15 blocks. Normal rift battle identical byte for byte, bench identical.
    Test in `tools/test-designer.mjs` (fails on the old code). Replays sent: "Rifts in a packed fleet: BEFORE / AFTER" (6 rift
    ships vs the pack: 4 rifts inside and 6 detonations → none inside, 3).
- **Mega thruster** (`BT.MEGA` = 17; owner, 22 Nov 2026: "it's difficult to fit so many thrusters on a big ship… same size,
  10 times as powerful, 10 times as expensive, 5 times the HP"; "no need to send me replays… make it live"), **live 22 Nov
  2026**, no patch notes: one block, thrust **100**, **200 cr**, **300 hp**, mass **15** (owner, same night: "should weigh 10
  times more too"; it was 1.5 at first, so it now only saves space, not weight). `isThruster(t)` in `blocks.js` (thruster or mega) is used wherever thrust is counted or thrusters are banned: sim
  `refit` (and kept out of flak's `gunCost`), `analyzeDesign`, `defenseProblem`, bot forts, the designer (palette key **T**,
  tooltip, purple ringed glyph, defence mode greys it out and strips it, `ed.removeType` takes a list, sim screen's
  ship/defence split). Top speed is still capped at 22. Viewer: shape code type field is 4 bits, so it's drawn as shader type 5
  (thruster) with var 8+ (`type == 5 && var >= 8`: heavier housing, two rings, blue-white core); `e.thrMega` makes its flame
  2.2× longer and 1.5× wider. Test in `tools/test-designer.mjs` (numbers, designer = sim, flak, save/load, viewer). Bench
  identical. A generated titan with its thrusters swapped: 4.6 → 22 top speed (at mass 1.5).
- **Block tooltips shortened (owner, 22 Nov 2026: "reduce them all to a very short summary of need to know information")**,
  **live 22 Nov 2026**, no patch notes: each palette tooltip is the stats line + one short line (`BLOCK_HINT` in
  `designer/app.js`, functions of the block's `WEAPON` entry so numbers follow `blocks.js`). Owner's wording: "protect" not
  "bury"; heavy armour isn't special against flak (no block lets flak through). Block names **Armour** / **Heavy armour** (were
  "Armor"). Reviewed in the doc "Block tooltips: current and suggested". The weapon-table hover texts (`SHOT_HINT`) are unchanged.
- Future weapons the owner wants: bigger cannons, a medium laser.

Combat rules:
- **Friendly fire off**: allied hulls still block shots but take no damage (except the plasma cannon, which carves through allies too, and cook-offs).
- **Firing arcs = line of fire, for every weapon** (missile launchers and heavy lasers too): a
  weapon can fire in any direction where the shot wouldn't pass through its own ship (no fixed
  cone, never 360°). Worked out by `src/shared/arcs.js` (64 direction slices, ray walk through
  the ship's grid), used by both the sim and the designer, and recomputed as blocks are lost, so
  shooting away armour opens arcs. The heavy laser casts its rays from the centre of its 10×10
  unit, through its own blocks. A weapon with no clear direction is buried and can't fire. Flat
  hull-mounted guns get about 90°; guns that stick out get more.
- **Giant ships**: the owner wants ships as big as possible, "even to ridiculous levels". Hull
  classes go past titan to dreadnought, leviathan, colossus and worldbreaker (400,000 blocks,
  grid up to 1024 × 640). Weapons aim at the near side of a big target's hull (range is not
  measured to its centre), big ships track up to 24 targets, and stance distances are measured
  roughly hull to hull, so giants actually fight.
- **Stances** chosen per design in the designer (`STANCES` in `battle.js`, `STANCE_INFO` in
  `shipStats.js`). Owner's roles (Nov 2026):
  - **Holding range (owner, Nov 2026, live since 10 Nov; all stances except Skirmisher, Flanker and Raider)**: the
    owner saw a few small ships beat many capital ships because the big ones turned and ran to open
    the range and then none of their guns faced the enemy ("people assume ships move forward to
    that range then fight"). Now a ship closes to its distance, then **holds**: it turns so the most
    firepower bears on its target (`holdFacing()`: `e.face[64]` = damage/s bearing in each
    direction, rebuilt in `refit()`; picks the least turn among directions within 90% of the best,
    so nose guns face it and broadside ships go side on), brakes, and **drifts slowly sideways**
    round the target (`HOLD_DRIFT`, 30% speed, so lines keep moving; without it battles dragged:
    600 vs 600 took 466 s instead of 183). Pressed under 60% of its distance it **backs off slowly,
    still facing the enemy**. Velocity is no longer tied to heading while holding.
    Measured (generated designs, equal credits 40,000, 5 seeds; old → new): artillery battleships vs
    destroyers (line) −0.08 → +0.36, vs destroyers (flank) −0.05 → +0.37, vs frigates (charge)
    +0.35 → +0.56; cruisers artillery vs cruisers line −0.22 → +0.37 (artillery now clearly beats
    front line of the same hull); line battleships vs destroyers −0.11 → +0.06. 600 vs 600: 183 →
    207 s. Bench 1,000 vs 1,000: 187.5 → 191.6 s, 167:68 → 170:75 survivors, same ms a tick.
  - **Artillery** (`standoff`): hangs back at **60% of its longest weapon range** (heavy lasers
    and missiles included; owner: not further, or battles become boring long-range duels),
    then holds there as above.
  - **Skirmisher** (`skirmish`, new Nov 2026, owner): the **old artillery rule on purpose**: 60% of
    its longest range, and when pressed (under 70%) it turns away and opens the range, orbits at
    70–80%, angles in at 80–110%. Its forward guns stop bearing while it runs, so it suits ships
    with guns on the back or sides. Measured with generated (nose-gunned) designs: −0.16 / −0.05 /
    +0.08 / −0.09 in the tests above, i.e. what the old artillery scored.
  - **Front line** (`line`): 45% of its main gun range (cannon, else laser), then holds as above.
  - **Flanker** (`flank`): charges through the enemy line to the biggest enemy within reach
    and circles it close in at full speed (`pickGoal`/`steerGoal`, goal = `e.goal`).
  - **Raider** (`raid`): attack runs: straight in skimming a big ship, out the far side
    (`runPhase`), turn, new target, again.
  - **Getting into the enemy formation (owner, 22 Nov 2026: "2 stance types that are supposed to fly through enemy
    lines… fleets are packed so tight that it's impossible… I want them to have the opportunity to fly into enemy
    formations", plus "ship movement also takes compute")**, on `v2-dev`, **not live**. Measured first (`/tmp`-style
    `pen.mjs`/`why.mjs`/`eval.mjs`, scenarios: flank/raid attackers vs a line+artillery defence, big-ship knives, a wall
    of cruisers/battleships, an even fight, the bench mix): knives were **not** jammed on enemy hulls (~95% of top speed
    on the way in, touching an enemy ~1% of the time); what kept them out: (1) goals were the nearest big-ish ship, i.e.
    the enemy's front row (70% of goals were Front line ships); (2) raiders turned back 6 s / 80 blocks after a pass;
    (3) they start behind their own line and most of their bumping (4–8 per 100 ticks) was against friends; (4) most
    then die crossing open space under fire (that part is design/balance, not movement; told the owner). Changes (flank
    and raid only, `e.knife`): **goals deeper** (`pickGoal`: `log(mass) − d/200 + depth/GOAL_DEPTH(100)` clamped −2…+3,
    depth = how far behind the enemy's middle along our middle → theirs (`ownCx/ownCy` added in `teamStats`), reach
    `GOAL_REACH` 900 (was 600), every enemy looked at when ≤ `GOAL_SAMPLE` 24, else 24 random (was 12 draws: with 12
    enemies the best was missed 35% of the time)); **raiders run out** `RAID_OUT` 150 past the target or `RAID_OUT_T`
    10 s (was 80 / 6 s); **threading** (`threadGap`, every `THREAD_EVERY` 10 ticks while on the way in: 13 headings
    `THREAD_STEP` 0.16 rad apart round the wanted one, cost = hulls (friend, foe, wrecks ≥ 3 radius, not its goal)
    across the path over `THREAD_LOOK` 2.5 s, nearer counts more, + small-turn and keep-the-same-gap terms; heading
    offset `e.thrA`; spacing still slides it sideways but doesn't bend its heading); **friends make room** (threadGap
    adds a sideways push `wayX/wayY` to friendly non-knife, non-fixed ships on its path, used ×1.5 in their next
    `spacing`); **slide, don't bounce** (`collide`: a knife touching a *ship* keeps its speed along the hull, head-on
    goes round its `orbit` side; wrecks are ploughed as before; a first version scaled speed ×0.9 per touching tick and
    left big knives crawling against wrecks 7% of the time). Result with knives made unkillable (movement only, 3 seeds
    each; before → after): flankers past the enemy's middle 31/45/54% → 60/82/90% (front/big/wall), inside the formation
    12–24% → 19–30% of the time, raiders past the middle 68/26/91% → 87/46/100% (fewer passes, 5.6 → 3.4, as each runs
    further). In normal battles they still mostly die on the way in (life ~same), raiders make ~2× the passes (0.3 →
    0.6), outcomes unchanged (value lost shares within ±0.05). Test in `tools/test-designer.mjs` (fails on the old code:
    the flanker went for the front row 96% of the time). Replays sent: "Flankers and raiders: BEFORE / AFTER".
  - **Second round (owner, 22 Nov 2026: "in movies I see ships move past each other broadsiding each other… the armies go
    straight into one another and then break out into a chaotic melee. Would it help if enemy ships also help move out
    of the way… number one priority is that battles look good… enemy ships can cooperate… number 2 is that ships try to
    win")**, on `v2-dev`, not live. Asked who charges in; **owner chose: only close-in stances** (Front line keeps holding
    at 45%). Changes: `e.knife` now also covers **Charge** (and the old Brawler): it threads (`thread` while `d > pr ×
    1.5`, its target counts as its goal in `threadGap`), slides along hulls and gets room made; **ships of both sides make
    way** (threadGap's sideways push goes to any non-close-in, non-fixed ship on the path except what it's going for);
    **strafing passes**: a flanker or raider whose goal's hull is within 0.9 × `e.reach` (main gun range, set in `refit`)
    turns its hull to `holdFacing` on the goal while still travelling along its run / circle (`face` in `move()`: the turn
    goes to `face`, thrust along `desired`; the crowd only slides it). Measured (same `eval.mjs` scenarios, 3 seeds): ships
    within 40 of an enemy hull (both sides, all stances) ~5% of the time before and after, close-in ships ~15% before and
    after: still not a melee, because the close-in ships die crossing the gap and Front line holds at range. Tried (not
    kept, offered to the owner as option B): close-in ships fly in at 1.6× speed while on the way in + Auto start at the
    front for close-in designs: close-in ships in contact 15% → 34% in the even test, inside the enemy formation 26% of
    their time (was 5%), but they die sooner (life 61 → 32 s). Replays sent: "Even fight: live / A (enemies make way,
    broadside passes) / B (A + charge speed + start at the front)". Test in `tools/test-designer.mjs` (an enemy cruiser
    in a charging corvette's path gets a make-way push; its target doesn't).
  - **Third round (owner, 22 Nov 2026: broadside passes are what he wanted; "the extra speed for charging isn't needed
    players will design their front line ships with a lot of speed anyway"; "make both fleets entirely out of close-in
    designs… hopefully we should get a complete mix of both sides")**, on `v2-dev`, not live. Option B (charge speed,
    front start) dropped. Test: `/tmp`-style `page3.mjs`, both sides 80 corvette Charge, 80 frigate Raid, 70 destroyer
    Flank, 40 cruiser Charge, 20 cruiser Flank, 10 battleship Raid, mix = share of enemies among each armed ship's 6
    nearest armed ships (0.5 = fully mixed), at 60–90 s: live ~0.26–0.33, A ~0.23–0.36. What doesn't help: close-in ships
    making way for each other too (~0.27), a keep-right passing rule in `threadGap` and head-on slides (~0.33). **What
    helped: Charge ships pick their goal like flankers** (`pickGoal` in `think()` for `charge` too, so the deep goal is
    `targets[0]` and they dive for big ships deep in the formation, still holding point blank when they get there):
    ~0.33–0.38 (two seeds). Picture: the fleets close into two or three mixed blobs by ~60 s rather than a clean line;
    each blob still leans to its side. Normal mixes without Charge ships unchanged; bench 1,000 vs 1,000 199 s / 12.3 s
    compute. Replays sent: "All close-in fleets: LIVE / NEW".
  - **Fourth round (owner, 22 Nov 2026: "the front lines are still way too congested most ships are just running into
    each other… in a totally close-in on both sides scenario… ships should be going at full speed all the time unless
    slowing down turning")**, on `v2-dev`, not live. Measured (`/tmp`-style `speed.mjs`, same all-close-in battle, from
    first contact, speed as a share of top speed): Charge 77% mean / 23% of the time under half speed, Raider 80% / 19%,
    Flanker 79% / 20%; of the slow moments ~1/3 touching a hull (2/3 of those by a wreck), ~1/2 turning, ~1/3–1/2 the
    crowd-spacing slide pushing it backwards (close-in ships on the way in skipped the "never backwards" rule other ships
    get, since that sat inside the heading bend they don't use). Changes: **spacing never slides a threading or strafing
    close-in ship backwards** against its way; **Charge ships with a goal circle it point blank at full speed** like
    flankers (`steerGoal`, so they strafe it with `face` too) instead of braking to hold beside it. After: Charge 89–90% /
    13–14%, Raider 92–97% / 7–13%, Flanker 88–93% / 10–15% (seeds 2 and 3); mix at 40 s 0.18 → 0.23–0.30, 60–120 s
    0.31–0.43. Tried and dropped: close-in ships sliding along wrecks too (Charge 89% → 77%: they ground along debris).
    Bench 1,000 vs 1,000: 188 s / 11.0 s compute. Replay sent: "All close-in fleets: full speed".
  - **Fifth round: room to see the fight (owner, 22 Nov 2026, phone screenshot of the full-speed replay: "the congestion is
    the real enemy… 2 sides mashed together there is no space to see their weapons fire or miss or cool maneuvers… we might
    need to do another full rework of how all ships move")**, on `v2-dev`, not live. Measured (same all-close-in battle,
    gap = each armed ship's distance hull to hull to its nearest armed ship, rough hull circles): median gap 10 → 2 blocks
    from 30 to 60 s, 80% of ships under 10 blocks; fleets were already packed before they met (20 s: median 14, 30% under
    10). Causes: in an all-close-in battle there was **no spacing between sides at all** (close-in ships ignored enemies and
    nobody moved from an enemy close-in ship); fleets start 20 blocks apart; everyone piled onto the same deep goals.
    Changes: **`START_GAP` 20 → 50** in `battleSetup.js` (fleets start spread out; the biggest single gain: median gap at
    60–80 s 2–5 → 17–22); **`spacing()`: every ship keeps clear of every other, friend and foe**, gap **`SPACING_GAP` 25 →
    40**, its own goal/target only `SPACING_GOAL` 0.4 of that, and it **looks `SPACING_LOOK` 1.2 s ahead** (closest approach
    on current velocities, blended 60/40 with now); `NEAR_MARGIN` 20 → 50 so the neighbour lists reach that far; close-in ships
    on their way in **turn** round others again (only strafing ones just slide); **goals spread** (`pickGoal` subtracts
    `HUNT_SPREAD` 1 × friends already going for it ÷ (radius / 10); `e.hunters` counted in `teamStats`); **Charge ships with
    a goal make point-blank strafing passes** like raiders (`CHARGE_SIDE` 20 off the hull, `CHARGE_OUT` 80 out the far side)
    instead of circling on top of it. Tried and dropped: long runs out 200–400 blocks for every close-in stance (no gain:
    test ships do ~8 blocks/s, so they never got far), Flanker passes / wider circles. After (seeds 2 / 3): median gap at
    40 / 60 / 80 / 100 s 34 / 30 / 20 / 16 and 33 / 31 / 29 / 30 (was 7 / 2 / 2 / 5 and 9 / 5 / 5 / 6), ships under 10 blocks
    4–28% (was 64–85%), speed ~110% of top (shoves), mix 0.37–0.39 at 100 s; compute per battle second 35 → 32 ms (fewer
    collisions). Mixed fights (flank/raid/line/artillery both sides) about the same length and losses. Bench 1,000 vs 1,000:
    169 s / 11.8 s compute / 226:88 (bench uses its own start layout). Tests: the flanker test now passes at 75% on the
    battleship (the raider goes for it too), the start-position test compares Auto with the flank distance. Replays sent:
    "All close-in fleets: spaced out", "Mixed fight: live / spaced out".
  - **All five rounds above (getting into the formation through room to see the fight) and the movement compute work went
    live together on 22 Nov 2026** (owner: "That's a lot more spaced out nice, make it live"; no patch notes).
  - An **Interceptor** (`guard`, defend the artillery) was tried and **removed** (owner: it just
    made big clumps of ships sitting at the back). Saved designs with an unknown stance load as
    `line`.
  - Older ones: charge kept. **Escort and Brawler removed** from the designer (owner, Nov 2026):
    designs saved with them, including ships already in play, load as Front line
    (`decodeDesign`); the sim's `STANCES` still has both. Generated fleets no longer use them.
  Measured (`npm run balance -- 6 40000 --cls destroyer --share 300 --only cannon@line,cannon@standoff,...`):
  every stance within about ±0.1 average; artillery beats PD flankers/raiders (+0.6), PD
  flankers beat front-line, flanking and raiding cannon ships (+0.3). Small corvettes die to lasers (one 400 shot) before reaching a
  goal, so flankers/raiders work from destroyer size up; generated fleets give flank to
  destroyers.
- **Owner's priorities (Nov 2026): battles that look cool, chaotic, huge, lots of destruction
  first; ships killing efficiently second.** After significant combat changes, send him a
  replay: `npm run build:viewer && node tools/replay-page.mjs 600 7 dist/replay.html "Title"`
  writes one self-contained HTML page that plays it (open in any browser).
- **Spacing** (owner, Nov 2026: "the front lines are crowded which is good but too crowded,
  ships should be able to move past each other and there needs to be space to see the
  projectiles"): `Battle.spacing()` every `SPACING_EVERY` (5) ticks; each ship steers and slides
  away from ships whose hulls are within `SPACING_GAP` (25) of its own, **friends and enemies**,
  only sideways or forwards (never backwards), lighter ships giving way more. Exceptions:
  close-in stances (flank, raid, charge, brawl; `e.closeIn`) ignore enemies, nobody dodges an
  enemy close-in ship, and a ship's own goal never pushes it away. Measured at 400 vs 400:
  ships touching another 31% → 9%, median hull gap 7 → 18 blocks. **Since 22 Nov 2026 (v2-dev) gap 40, enemies too, 1.2 s look-ahead: see "Fifth round" under Stances.** 1,000 vs 1,000 ~4.2 ms a
  tick (fewer collisions pays for the queries). Spread fleets take fewer ships per missile
  blast, so missiles 90 → 75.
- **Debris** must stay clearly visible (wrecks keep most of their colour).
- **Ships are drawn in their player's colour** in replays (owner, Nov 2026), militia in
  `NEUTRAL_COLOR`. **Fixed 11 Nov 2026** (owner: fighters and the name labels showed the other
  player's colour): the galaxy log's `sideColors` are [attacker, defender], but since free-for-all
  battles the world's side is team 0, so `applyColors()` now ignores `sideColors` whenever the
  replay has `meta.colors` and takes each side's colour from its own ships (fixes old replays too). `planEvent` puts `color` on each group, the worker / hot-seat page write
  `meta.colors` = `[start, n, colour]` per group (`shipColors()` in `battleSetup.js`), and the
  viewer's `applyColors()` (`renderer.js`) builds a palette per colour; debris keeps its ship's.
  Beams, missiles and the strength graph use each side's leading colour. Older replays get side
  colours from the combat log entry (`sideColors` in the `lsb-replay` message); designer test
  battles keep azure/ember.

**Free-for-all battles** (owner, Nov 2026: "so much fun"): a battle has any number of sides
(`teams`, up to `MAX_TEAMS` = 16) and a who-fights-whom table (`hostile(a, b)`; `fr[(a << 4) | b]`
is 1 for friends). In the galaxy every player is their own side and shoots only the players they
are at war with, so any mixture of pairwise alliances works. Default is two sides at war, so the
designer, bench and old code paths behave as before (same speed; 1,000 vs 1,000 results within
noise). Targets, the enemy centre ships head for, missiles flying over friends, point defence,
heavy-laser holds and escorts (who may guard an ally's ship) all go through `fr`.

Battle end:
- No two sides still in the fight are enemies (a side with no armed ships, or that routed, is out).
- Rout: a side under 20% of its starting **value** still armed and outgunned 2:1 **by value** by its
  enemies, counted against it **plus its allies**. Value = credit cost of each ship's design (`e.worth`,
  `teamStartWorth`, `armedWorth` in `battle.js`); owner, Nov 2026: it used to count ships, so 80 cheap
  ships dying fast made a side run with its 20 big ships still fighting (measured: 80 corvettes + 20
  battleships vs an equal-value mixed fleet, 6 seeds: the old rule ran in 3 of them at ~35 s with
  66–71% of the side's value still armed and 18–19 of 20 battleships; the new rule never ran early
  and won all 6). Defences count at their full block value.
  Counted against it **plus its allies** (so a small allied contingent doesn't run while its
  friends are winning). A routed side breaks and runs (its ships flee like disarmed hulks and no
  longer hold the field; `battle.routedTeams`); the others fight on if any are still enemies.
  **The routed side loses** (`battle.routed`, read by `readBattle()`): routed defenders lose the world and their
  surviving ships flee home (`capture()` → `sendHome`). Fixed Nov 2026: a rout used to count as a
  defender win, so 300 attackers that cut 100 defenders down to 13 were "beaten off" in ~60 s.
  Stalemate and time limit still leave the world with its holder.
- Disengagement: 20 s with no damage dealt anywhere, after the first 30 s. **Ships still flying in count as engaging** (owner, 19 Nov 2026: a 2.0 battle whose fleets started far apart "ended" at 34 s with no damage, because the 20 s were counted from the start): `this.lastClosing` = last tick an armed ship's distance to its target was over 1.1× its stance distance (`move()`); stalled = no damage *and* nobody closing for 20 s. Test in `tools/test-designer.mjs`; bench unchanged.
- Time limit: **15 minutes** (owner, 13 Nov 2026; was 8, before that 4) for world battles, the designer's test battle and
  the Battle simulator (`BATTLE_MAX_TIME` in `rules.js`; the sim's own default is still 240 for bench and tools).
- The owner explicitly does not want a "mutual exhaustion" rule.

## Engineering rules learned the hard way

- Declare every entity field in `makeEntity()` in `battle.js`. Adding fields to some objects
  later changes V8 hidden classes and made the sim about 40% slower.
- The viewer is stateless: everything drawn is a pure function of time (that's what makes
  scrubbing free). Anything new in the replay should follow that pattern.
- Projectile samples must stay contiguous per projectile (an earlier bug interleaved them).
- A shot's flight time is written when it ends, so `toReplay()` first gives every shot still flying
  the rest of its life. Before Nov 2026 those had flight 0 and were never drawn: every plasma
  bolt fired in a battle's last 30 s was invisible (owner noticed in a colossus test). Replays
  recorded before the fix keep the gap.
- Always benchmark after sim changes (`npm run bench -- 1000`); 1,000 vs 1,000 takes about 7 s.
- **Movement compute (22 Nov 2026, with the flanker/raider work)**: (1) **neighbour lists**: `refreshNear(e)` every
  `SPACING_EVERY` (5) ticks keeps everything within `e.radius + NEAR_MARGIN` (20) + its radius in `e.nbr`; `spacing`
  and the every-tick `collide` read it instead of each querying the grid (`collide` refreshes early if the ship moved
  `NEAR_MOVE` 8 from where the list was made, e.g. shoved or teleported by a test). Wrecks made last tick aren't in the
  grid yet, so `this.newChunks` covers them and `makeChunk` also pushes a new piece into nearby ships' lists. Missed
  touching neighbours vs a full query: 0.05–0.07% (all wrecks). (2) **per-side ship grids** (`buildTeamGrids`,
  `TEAM_CELL` 64): `think()` searches only its enemies' grids ring by ring (`SpatialGrid.queryRingsMulti`, ring limits
  converted from the old 32-block rings) instead of every ship and wreck round it (250 entities a search → enemies
  only). (3) **`SpatialGrid.build` only clears and sums the box of cells its entities cover** (and last build's box),
  not all 147,000 cells: exactly the same query results (same battle shot for shot), main grid build 1.55 → 0.69 s in
  the bench. **The "already visited" counter is shared by every grid** (module `QID`; `grid.qid` is a getter/setter
  for `sweep`/`lanceCount`-style callers): grids holding the same entities must not reuse each other's marks (a
  per-grid counter broke dedupe and tripled raycasts during this work). Movement + target picking per ship-tick
  4.35 → 2.58 µs (−41%); whole battles −15–18% compute at equal length (600 v 600, 3 seeds, 240 s each). Bench 1,000 vs
  1,000: 244 s / 14.4 s compute / 162:61 → 186 s / 11.2 s / 212:84 (bench battles swing; raycasts 1.72M → 1.57M).
- Line of fire is incremental: each weapon stores the cell blocking each of its 64 rays
  (`blk`), and `refit()` only re-casts rays whose blocker died (`updateLineOfFire`). A full
  re-cast per hit was fine for 50 guns but not for a giant with 1,000.
- **Arcs are 64 slices (5.6°), too coarse for giants**: across a 1,000-block hull a slice edge is
  50+ blocks wide, so shots left through a gap and flew through the hull's own far arms (shots never
  hurt their own ship, so they passed through; owner saw it with Aegis plasma, 13 Nov 2026). Hulls of
  `BIG_HULL_CELLS` or more now check the real shot line through their own grid before firing
  (`ownHullInWay()`: cannons, lasers, plasma, guns shooting fighters, and point defence bursts at
  ships; missiles fly over ships so are exempt, and **point defence still shoots through its own hull
  at missiles and fighters**, owner: "that's needed"); a blocked shot waits 0.3 s and tries again. Aegis II at 400,000 cr: shots
  through its own hull 243 → 16; IV at 750,000: 114 → 4. Small ships skip it (bench identical).
- Replay block indexes (`bdCell`, `chCells`) are 32-bit, because giant ships have more than
  65,535 cells.
- **Never spread a big list into a call** (`a.push(...b)`, `Math.max(...b)`) in the viewer or sim:
  past ~100k items it throws "Maximum call stack size exceeded". `withGuided()` did this with
  guided-missile pieces, so a few-thousand-ship battle with guided missiles stuck on "Loading the
  replay" for everyone (11 Nov 2026; fixed in the viewer, so old replays open too). Collect big
  results in typed arrays sized up front (sparks are now one `Float32Array`), and the viewer now
  shows "This replay couldn't be opened" with the error instead of hanging.
- **Giant battles (owner, 21 Nov 2026: "the most epic and massive battles imaginable"; **live 21 Nov 2026**, no patch notes; memory is no
  worry, Railway allows 8 GB and the biggest battle so far used ~800 MB).** Stress tests (`/tmp`-style
  `giant.mjs`: generated fleets through `makeBattleScenario` with camps round the world, all at war,
  like the worker): 4,000 ships 14 s compute / 330 MB; **20,000 ships (4 × 5,000) 187 s / 1.6 GB peak,
  full 15 min, 130 MB raw / 38 MB gzip replay**, opens in the viewer in ~14 s with ~700 MB heap; 36,000
  ships (6 camps) start within ±3,000 blocks. No crash anywhere. Fixed on the way:
  - **Event positions per battle** (`evQFor()` in `battle.js`, `this.evQ` → `meta.evQ`, which the viewer
    already read): shots, explosions, beams, shoved debris and guided points are Int16, so at the fixed
    1/4 block anything past ±8,191 was pinned to the edge. Battles whose ships start within ~5,190
    blocks keep 1/4 (bench identical shot for shot); further out 1/2, 1 or 2 blocks (`EV_SPARE` 3,000 for
    shots flying on). Only matters past ~150,000 ships. Test in `tools/test-designer.mjs`.
  - **Start spots 9× faster, identical**: `fleetSpots()` took 23 s for 20,000 ships in one camp and 158 s
    for 50,000 (most first spots are taken, each ship tried thousands of candidates). A `taken` cell map
    (cells wholly inside a placed box grown by the smallest ship's half size + gap) rejects candidates
    the full test would reject, and ring directions are cached (`ringDirs`): 20,000 → 2.5 s, positions
    checked identical to the old code for 50–20,000 ships.
  - **Viewer skips what can't be on screen**: the draw loop placed every ship and wreck every frame
    (~100,000 at 20,000 ships). `renderer.lastPos` keeps each one's last centre and time; with
    `model.speeds()` (per entity: track steps, wreck drift, shove blends; one wild shove used to make a
    global limit useless) anything that couldn't have reached the screen is skipped. Pixel-identical
    screenshots against the old viewer. 20,000-ship replay, frame JS (software GL): zoomed in 25 → 11 ms,
    mid zoom 31 → 20, whole battle unchanged (everything is on screen then).
  - **Per-slice shot lists** (`liveIndex()` in `model.js`, `S.live(t)` / `S.liveIdx`, slices of 16 ticks):
    every frame looked at all shots fired within the longest flight of the kind (shells 30 s, missiles
    90 s), ~20 for each still flying in a 4,000-ship battle. Test in `tools/test-designer.mjs`.
  - `Math.min(...ranges)` in `analyzeDesign` (a giant ship with >100k guns), `rowDepth` in
    `layoutDefences` and `ships.push(...mine)` in the designer test battle no longer spread lists into calls.
  - Viewer debug hook: `window.battleViewer.renderer` and `.drawMs` (time to prepare the last frame).
  - Not fixed: the hot-seat page's `ReplayStore.put` reads every stored replay (`getAll`) to prune to
    80; with giant replays that's GBs (online play fetches replays from the server, so unaffected).
  - **With the newer blocks (owner, 21 Nov 2026: "the new blocks weren't in the test"; `makeDesign` uses
    none of flak, shields, auto guns or bays)**: `/tmp`-style `newdesigns.mjs` hand-builds an auto-gun
    brawler (20×11, 5 auto units, charge), a carrier (30×22, 4 bays on the hull edges, cannons, standoff)
    and a flak battleship (44×31, 2 flak, 1 shield, auto guns, lasers, line), all valid with no
    warnings; `giant2.mjs` makes 40% of each army those (50/30/20). **4 × 5,000: 11 min compute, 3.3 GB
    peak, full 15 min, 508 MB raw / 175 MB gzip replay** (shots 15.6M: 8.3M shrapnel pieces = 35 MB gzip,
    6.6M auto bullets = 42 MB; block deaths 7.5M; 291k wrecks). ReplayModel builds it in Node in ~31 s at
    ~3.4 GB rss (12 s of it GC). 4 × 2,500: 4.4 min, 1.7 GB, 82 MB gzip, opens in headless Chrome in 37 s;
    4 × 1,000: 26 MB, 12 s, frames 150–300 ms on software GL zoomed out (auto tracers ~32 ms of it). The
    20,000 one couldn't be checked as a 232 MB replay page. Ideas offered, not done: shrapnel as one record
    per burst (20 pieces share t0/x/y/team), compact auto bullets, leaner viewer memory (drop raw columns
    after decoding, per-block arrays for 291k wrecks). `straight()` in `model.js` now lists shots in typed
    arrays (no measurable change). 6 of 43M event coords clamped in the 15-minute 20,000-ship battle
    (stragglers far out; `EV_SPARE` could grow).
- **Wrecks fall apart when shot through (live 21 Nov 2026, no patch notes; owner, 21 Nov 2026: "some debris acted like it was together
  when no blocks connected it")**: `resolveDamage` only looked for loose pieces on ships; a wreck that
  lost blocks just refit its box. `splitChunk(e)` floods it; the biggest connected piece stays the wreck,
  every other one leaves through `makeChunk(e, cells, 0.5)`. Replays describe every wreck in the grid of
  the ship it first broke off (the viewer looks blocks up in `parent.design`), so a piece of a wreck is
  recorded against that ship: entity fields `org` (ship id), `oi`/`oj` (its grid's place in the ship's
  grid), `ow` (ship grid width); `chParent` = `org`, `chMinI/J` and `chCells` converted to ship-grid
  terms. No viewer or format change, old replays unchanged. Bench 1,000 vs 1,000: battle 183 → 244 s
  (wreck pieces spread and block more shots), survivors 211:83 → 162:61, debris pieces 6.5k → 11.9k,
  6.8 ms a tick (was 7.4), replay 2.66 → 3.28 MB gzip. Test in `tools/test-designer.mjs` (fails with it off).
- The demo page re-runs the sim in the browser, so results differ slightly from Node
  (`Math.sin`/`cos` aren't identical across engines). The real game records replays on the
  server, so that's fine.

## Economy rules the owner has set (for the world/economy phase)

All money numbers are in `src/shared/economy.js` (placeholders until balanced in play).

- Each world gives a fixed credit income into the player's **global** credit pool. Home worlds
  1,500 cr/h; every other world rolls a fixed 400–1,000 cr/h when the map is made.
- Ships aren't bought one at a time. A player buys a **shipyard** on one of their worlds for one
  design; it builds that ship **for free every 30 minutes**, forever.
- The **shipyard's price is set by the price of the ship it makes** (`src/shared/economy.js`:
  currently 10× the ship cost, so a shipyard pays for itself in 5 hours). Not yet confirmed by the owner.
- A world can have any number of shipyards. **All of them are destroyed if an enemy takes the world.**
- **Shipyards get dearer the more shipyards a world already has** (owner's rule, to make players
  build on every world instead of stacking their home world): since Nov 2026 the next yard costs
  its list price × (1 + list value of the yards already on that world / `SHIPYARD_CROWDING_VALUE`
  750,000), i.e. +100% per 750,000 cr of yards there (`crowdingMult`, `crowdingSurcharge(list,
  existing)` in `economy.js`). Owner's reason: the previous rule (each yard there added a flat 1% of
  its list price, so the 100th same-cost yard was ~2× the first) let one huge yard pay the
  surcharge once where 100 small ones paid it 100 times. Now the surcharge is a share of the new
  yard's own price, so it's the same share whatever sizes the yards are. List prices, not what was
  paid, so it doesn't compound. (Before that: list × (1 + value / 25,000), far too steep.) Old and
  new surcharges are equal for a 7,500 cr yard; dearer yards now pay more, cheaper ones less.
- **Shipyards can be sold**: **95%** of what was actually paid comes back (owner, Nov 2026; was 50%).
- **Selling a shipyard and building defences take 5 hours** (owner, Nov 2026: so neither can be
  done in reaction to an attack, which gives only 30 minutes' warning; `SELL_HOURS`,
  `DEFENSE_BUILD_HOURS` in `economy.js`). Both are **jobs** in `world.jobs` (`{ id, kind: 'sell' |
  'defence', planet, owner, done, ... }`, added by `upgradeWorld`), finished by a `'job'` event in
  `dueEvent` (at the same moment jobs go before fleets and sieges, so defences finished on time
  fight). A yard being sold has `sellAt`, **stops building at once** and pays out at the end;
  **Keep it** (`cancelSale`, server action `unsell`) calls it off and it builds again a full
  interval later (my choice, offered to the owner). Defences are **paid up front** and join the
  garrison when done. If the world falls first, `capture()` drops its jobs: no payout, unfinished
  defences lost ("N unfinished defences lost" in the log).
- **Defences** (owner, Nov 2026: a friend lost his home world and wanted static defences): the
  world panel has **Build** for Defences next to Shipyards. A defence is any valid design with
  **no thrusters**, bought at **1/5 of its block price** (`DEFENSE_PRICE_SHARE`,
  `defensePrice()` in `economy.js`), any number per order (`MAX_DEFENSE_ORDER` 1,000), built
  into the garrison 5 hours after ordering (see above; `buildDefense()` in `world.js`, server action
  `{ type: 'defend', planet, design, count }`). Stored as its own world design with
  `fixed: true`, `speed: 0` and `cost` = the defence price. Defences can't be sent
  (`previewFleet` refuses), count as defenders (a world held only by defences still stops and
  fights fleets), and when destroyed they're gone. **When a world falls, every defence not on the
  new owner's side is destroyed** (`capture()`, "N defences destroyed" in the log), never sent home.
  In battle (`fixed` on scenario ships → `e.fixed` in `battle.js`) they never move or turn and
  nothing shoves them (collisions push the other ship or the debris); `makeBattleScenario` puts
  them in **rows** at the world (owner asked for rows instead of the first version's rings), facing the
  attackers: one block of rows per attacking camp (defences shared out round-robin, each block set
  out from the world far enough to clear its neighbours), biggest in the back row by the world,
  rows about 3× as wide as the block is deep. **Spread out** (owner: back rows couldn't fire
  through): each defence gets its width plus ~0.9× that again as a gap, rows 26 apart, every other
  row shifted half a slot. **The front of a defence (nose, right-hand side in the designer)
  always faces the enemy** (owner's rule: players design for it, e.g. armour in front and guns on
  the sides for ships flying past; the designer's checks and the defence dialog say so). A tried
  auto-turn (`bestFacing`, most guns toward the enemy) was removed at the owner's request. Wider rows (6×, 10×) clear more lines but
  stretch out of reach and kill fewer; every fleet starts outside them (no extra random draws, so battles without defences start
  as before). The designer opened with Design a new defence… (`mode: 'defense'` in the embed
  message) is titled **Defence Designer** (page title, header, "Your defences" in the test dialog), shows the defence price, errors on thrusters, hides the stance, and its test battle
  holds your copies still **in the same staggered rows as a real world** (`layoutDefences()` in
  `battleSetup.js`, shared with `makeBattleScenario`; `makeTestScenario(..., fixed)`): before
  Nov 2026 they were scattered at random and, unable to move, sat inside each other. Owner (Nov
  2026): the **Thruster block is greyed out** in the defence designer (button disabled, key 4
  refused), and **thrusters are removed automatically** (`ed.removeType()`, one undo step, with a
  toast) when it opens and whenever a design is loaded from Start from, the library or Import.
  The defence designer remembers its last design under its own key
  (`lsb.designer.defence.current.v1`) so stripping thrusters never changes the ship the Ship
  Designer reopens with. None of this applies in ship mode. Its "Start from" menu lists **Your defences** first (your own `fixed` world designs, `defence: true`
  in the embed message's `designs`), then Your shipyards; the ship designer doesn't list defences. Measured: 400 attackers (480k cr) beat 86 defences + 90 ships
  (137k cr counting defences at 1/5) in 95 s (`/tmp`-style script; replay sent to the owner).
- **Arranged defences (owner, 20 Nov 2026, "highly requested": players place every defence at a world
  and turn it, to build their own fortress)**, **live 21 Nov 2026** (with blueprints, Build missing and the click fix; no patch notes, as asked). Owner's answers: attackers keep
  **today's rule** (one attacker from the left, several spread evenly round the world: camps at
  2πc/n); **any angle, 15° snaps**; **new defences refill placed spots of their design first**, extras
  go in the usual rows; **touching allowed, not overlapping**.
  - **Stored at the top level**, `world.layouts[planetId] = { owner, spots }` (not on the planet: worldSync
    re-sends a planet whenever anything there changes, and a big layout is ~80 KB); `layoutAt(world, id)`
    returns it only while its owner holds the world. **`LAYOUT_RADIUS` 3,000** (owner asked whether
    1,000 was enough: an Aegis IV alone reaches ~590 from its centre, so two side by side didn't fit).
  - **Blueprints** (owner, same evening: "a way to save designs to quickly remake them at other
    worlds"): `world.blueprints[pid] = [{ id, name, spots }]` (top level for the same reason; ≤
    `MAX_BLUEPRINTS` 20, names 1–40 chars, saving under an existing name, any case, replaces it; spots
    checked by `cleanLayout` against the player's own defence designs). `saveBlueprint` /
    `deleteBlueprint` in `world.js`, server actions `blueprint { name, spots }` / `unblueprint { id }`.
    Arranger: **Blueprints…** panel (name + Save as blueprint; Load / Delete per blueprint). Loading lays
    the blueprint out with this world's defences filling its spots and the rest as empty spots; the
    arranger gets every defence design of the player's (`openArranger`), so missing ones can be drawn.
    **Build missing (N · cost)** appears whenever there are empty spots: saves the arrangement, then
    orders `buildDefense` for each design's empty spots (usual price and build time; they fill their
    spots when done). The world panel shows **Arrange defences…** at worlds with no defences too when
    the player has a blueprint. Tests: blueprint save / replace / not your design / no name / delete in
    `tools/test-world.mjs`, refusals in `tools/test-server.mjs`; browser-checked (save at home, load at a
    second world with no defences, Build missing ordered all 21 and saved the layout).
  - `src/world/defenceLayout.js` (pure, shared): layout `{ owner, spots: [{ d, x, y, a }] }` (world
    design id, grid centre in battle blocks with the world at 0,0, nose angle; battle frame x right, y
    down). `shapeOf`, `piecesOverlap` (box SAT prefilter, then block-exact: two blocks overlap when
    their centres are < 0.9 apart, so side-by-side blocks touch at any angle), `overlapping`,
    `pieceReach`, `cleanLayout` (validates and rounds: own fixed designs only, within `LAYOUT_RADIUS`, ≤ `MAX_SPOTS` 2,000, no overlaps), `assignSpots` (the k-th defence of a design takes
    the k-th spot of that design; owner must be the layout's owner).
  - World: `setLayout(world, pid, planet, spots)` (owner of the world only; [] = back to automatic rows;
    no log entry), server action `{ type: 'layout', planet, spots }`; `capture()` deletes the world's layout;
    `planEvent` passes `layoutAt(world, P.id)` to `makeBattleScenario`, which
    keeps a fixed ship → `{ wid, owner }` map, places arranged ones with `assignSpots`, and lays the
    rest with `layoutDefences(..., around = placed)`: each block of rows starts beyond the arranged
    ones in its direction (`defenceReach(around, phi) + 40`). Fleets already start clear via
    `defenceReach` of all defences. No layout = identical to before (tests and bench unchanged).
  - Page: `src/galaxy/arrange.js` (`openArrange`, `arrangeOpen`), opened by **Arrange defences…** in
    the world panel's Defences section (`openArranger()` in `galaxy/app.js`), with a line saying how
    many stand where the player put them, how many are in rows, and empty spots. Full-screen canvas:
    defences drawn from their blocks (`BLOCK_COLOR` sprites), the world, the 1,000-block limit ring,
    a red **ATTACKERS** arrow and dashed arrows for two attackers; **the view is the battle frame turned half round** (owner, 21 Nov 2026: the designer says enemies come from the right, the arranger said left): `toScreen`/`toWorld` negate, `S.cam` is in view coordinates, sprites drawn at `p.a + π`, so attackers come from the right and noses face right as in the Defence Designer; stored spots and battles unchanged (replays still show one attacker coming from the left); **live 21 Nov 2026** with the zoomed-out ships change; drag to
    move (snaps blocks to whole-block lines when turned a multiple of 90°), round handle to turn
    (Shift snaps 15°; on touch it snaps near each 15° step), ⟲/⟳ 15° (Q/E, turns a group round its
    centre), Shift+click / Shift+drag box to select several, Select all (A), Remove empty spots
    (Delete), Re-lay automatically, Fit (F), Save (the canvas size is re-read on every draw and pointer event, `syncSize()` + a ResizeObserver: owner, 20 Nov 2026, clicks often missed because the hint line wrapping after opening changed the canvas height and stretched the picture away from the hit test; hit margin 6 px, 12 on touch); wheel / pinch zoom, drag empty space to pan; Esc
    deselects then leaves (asks if unsaved). Unplaced defences start where one-attacker rows would put
    them (amber dashed outline) and are saved where shown; empty spots (lost defences) are faint and
    saved after the filled ones so new defences refill them; overlaps and out-of-range pieces turn
    red and block Save. Keys are captured while it's open (the galaxy keydown returns early). Phones:
    swipeable bar with Back and Save first.
    **Clicks pick real blocks (owner, 23 Nov 2026: "clicking on the gaps selects the citadel")**, **live 23 Nov 2026** (no patch notes):
    `pieceAt()` keeps its box test as a quick check, then `nearBlock()` needs one of the piece's own blocks within the hit
    margin (6 px, 12 on touch, at most 40 blocks), so the gaps and courtyards of hollow fortresses select what's in them.
    Checked on Aegis II–IV shapes (4,000 random clicks each: every click on a block hits, every click with no block
    within 3 cells misses).
  - Tests: `tools/test-world.mjs` "arranged defences" (touching OK, overlap / too far / not owner / not
    your design refused, battle stands the first 4 of 6 walls exactly as placed, extras in rows beyond
    them toward the attacker, survivors take the first spots, [] resets, capture drops it);
    `tools/test-server.mjs` (Ben can't arrange Ann's world, broken layouts refused). Checked in a
    headless browser on `dist/galaxy.html` (drag, overlap turns red and Save refuses, save stores
    `P.layout`, phone layout). Replay sent: 21 arranged defences (a crescent of walls, bastions behind,
    pickets on the flanks) vs 120 attackers.
- **Aegis fortresses** (owner, 12 Nov 2026: a friend said you couldn't build giant fortresses):
  four ready-made defences in the **Defence Designer's Start from menu** (group "Aegis fortresses",
  `addFortressTemplates()` in `designer/app.js`, defence mode only), each exactly 750,000 cr of blocks
  = a 150,000 cr defence, no thrusters. `src/shared/fortresses.js` holds them (cells gzip + base64,
  ~100 KB for all four; `loadFortress(k)` unpacks with DecompressionStream). Made by generator
  scripts in `tools/fortress-gen/` (README there has the exact commands; they reproduce the packed
  designs exactly); `tools/test-designer.mjs` checks they stay valid (cost, no buried weapons or
  sealed bays). I: Vauban star fort, 8 bastions + ravelins, solid core. II: hollow, 6 arms, keep +
  courtyard + middle wall + bastions, guns in three rings firing down 6 open lanes, hangars deep
  inside with tunnels. III: 5 arms fanned forward (0, ±40, ±80°) + rear shield carrier deck (201
  bays). IV: the owner's pick of "no wasted back": harpoon 999 × 626, 44 plasma (closest pair 13
  blocks apart, past cook-off reach), only forward-bearing guns, PD thinned, 46 bays, thick spear
  neck (a thin one was cut and the front half broke off). Measured (fortress vs a generated mixed
  fleet, designer test layout, 8-min limit; enemy value lost): at 750,000 cr (508 ships) I is
  disarmed (105k), II holds 8 min (395–440k), III routs them (~605k), IV routs them (607k, 235–320 s);
  at 150,000 cr all rout the attackers in 1–2 min. Facing backwards (enemy behind), 400k: II routs,
  III holds (232k), IV holds (116k). Defences at 1/5 of block value make a good giant defence beat ~5×
  its price in ships; the owner was told the lever is `DEFENSE_PRICE_SHARE`.
- **Bounty** (**replaced on `v2-dev` 29 Nov 2026 by bounty for what each player destroys, `payKillBounties`: see Version 2.0**; owner, Nov 2026, `BOUNTY_SHARE` 0.2 in `economy.js`, `payBounties()` in `world.js`,
  called from `siegeEnds`): after every battle the players who fought are put in groups of mutual
  allies; each group is paid 20% of everything lost there by the players and militia at war with
  it, split **evenly** between the group's players whatever each brought (owner turned down an
  underdog multiplier as favouritism). **Since 25 Nov 2026 (owner: "split bounty by the credit value of ships sent into battle… not based on survivors"; live 25 Nov 2026, patch notes `2026-11-25-bounty`): split within the group by each player's `q.value` (ships and defences at the start of the battle, at worth); evenly only if none is known; tutorial line updated; test in `tools/test-world.mjs`.** Nobody tracks who killed whom: in a free-for-all every
  enemy group is paid for the same losses, and losers are paid too. Militia kills pay (owner:
  "keeps the rule consistent"); militia is never paid. Defences razed when the world falls count
  as lost. Log entry text ends "Bounty (20% of enemy losses): A +n cr, …"; `battle.bounty` =
  `{ playerId: credits }`. Owner's worked example is a test in `tools/test-world.mjs`.
- **A design's worth is its full block price** (owner, Nov 2026: "I might have paid 2,000 for
  defences but it is equal to 10,000 of ships"): `world.designs[id].worth` (`worthOf()`), set in
  `registerDesign` and refreshed by `upgradeWorld`; `cost` stays the purchase price (a defence's
  1/5). Battle `value`/`lost`, `fleetValue`, a world's "cr of hulls" and bounties use worth.
- **Credit gifts** (owner, Nov 2026): Send credits in the Diplomacy window, to any player, ally or
  enemy, whole credits up to what you have, instant, logged (`giveCredits()`, server action
  `{ type: 'gift', player, amount }`).
- Ships a shipyard builds garrison its world and defend it.
- Every ship part has a credit cost (`cost` in `blocks.js`); a ship's price is the sum of its blocks.
  Owner's direction: **weapons and thrusters are expensive, armour and frame cheap**, to push
  players towards armoured designs. Current: frame 1, armour 3, heavy 7, thruster 20,
  hub 40, cannon 50, missile 75, laser 80, point defence 60, plasma cannon 1,500 a unit (15 a block; was 3,500). **Balance pass Nov 2026**
  (`npm run balance`, `tools/balance.mjs`: equal-credit fleets of the same hull with one weapon
  each): at the old prices lasers beat every other weapon (+0.6 average score, most ships died
  to lasers burning into their hub), so laser 45 → 80, cannon 60 → 50, missile 120 → 90 (75 after ship spacing), and
  point defence's damage to missiles 10 → 25 (one PD couldn't stop one missile). Now cannons
  beat lasers, missiles beat cannons, lasers ≈ missiles, and ships with a quarter of their gun
  money on PD beat missile fleets but lose to the rest. `upgradeWorld()` refreshes the stored
  `cost` of every design in a running game. Heavy lasers aren't in the harness yet.
  **Point defence 30 → 60** (owner, Nov 2026, to make missiles better). A counter check by
  target size (`npm run balance -- … --vs <class> --vs-stance line --time 900`) showed lasers
  best against small ships and worst against big ones, as intended, but cannons beating
  missiles against big ships and missiles doing well against corvette swarms. A fix (cannon 60,
  missile 60, missiles holding fire at far corvettes) was offered and **turned down by the
  owner**: missiles firing at small ships is fine, they hit whatever is behind them.
  **Plasma cannon priced at 1,500 a unit** (was 3,500; owner thought it too dear). Measured
  (`/tmp`-style test: the same generated battleship with its plasma cannon vs with it swapped
  for heavy armour, equal-credit fleets, 4–6 seeds, 15-minute battles): it's an **anti-capital
  weapon**. Even at 3,500 plasma battleships beat 75% more plain ones (+0.38); against titans
  at 1,500 they score +0.81 where plain ones score −0.08. Against small ships it's a liability:
  at 3,500, −0.79 vs frigates and −0.53 vs destroyers (plain: −0.06 / +0.04); at 1,200 still
  −0.60 / −0.12. At 1,500 it's about break-even against cruisers (−0.05 vs −0.14 plain).

## Status: ship designer

`npm run build` writes `dist/designer.html` (and `dist/viewer.html`); `npm test` checks the
designer's numbers against the sim.

- `src/shared/shipStats.js`: price, mass, speed, turn rate, firepower, weapon facing/arcs,
  validation, crop and JSON save format. It mirrors `Battle.refit()` and shares `arcs.js` with
  `Battle.facing()`;
  `tools/test-designer.mjs` fails if they drift apart, so change both together.
- `src/shared/economy.js`: shipyard price and build interval.
- `src/designer/editor.js`: grid editing (no DOM): mirror across the hub row, whole 10×10 heavy
  laser units, one movable hub, rectangle and fill tools, undo/redo, crop on save.
- `src/designer/app.js`: the page. Live cost, shipyard price, hull class, stats, weapon table,
  arcs overlay, validation list, stance picker, local library (localStorage), JSON export/import,
  and a test battle (N copies vs an equal-cost mixed fleet or a saved design). The build embeds
  the viewer page in `designer.html`, so the replay plays in an in-page overlay (iframe +
  postMessage): the designer works as a single file, with no pop-ups.
- Hull class comes from block count (`HULL_CLASSES` in `blocks.js`): corvette ≤ 40, frigate ≤ 85,
  destroyer ≤ 200, cruiser ≤ 500, battleship ≤ 1,200, titan ≤ 3,000, dreadnought ≤ 10,000,
  leviathan ≤ 30,000, colossus ≤ 120,000, worldbreaker ≤ 400,000. Grid limit 1024 × 640.
- Built for huge grids: undo stores changed cells only; drawing culls to the visible cells and
  switches to a one-pixel-per-cell bitmap when zoomed out (also used by the minimap); analysis
  of a slow-to-analyse design waits for the end of a stroke. Owner's controls: **mouse wheel
  zooms** (towards the cursor), **WASD / arrow keys pan** smoothly while held (Shift faster),
  plus a Hand tool (H), Space+drag, +/− buttons and a clickable minimap. Q toggles all arcs.
  **Right-click an empty cell picks the Hand tool** and dragging moves the view (owner, Nov 2026;
  it used to deselect the block); picking a block from the palette, or right-clicking the ship
  while the Hand tool is on, goes back to building (no erase). Esc
  still deselects (`block === null`). Right-click/drag on blocks still erases. Opened from the galaxy, the designer sits
  under a top bar with a prominent "← Back to galaxy" button (`.overlay-bar`; the old button
  overlapped the help text and was easy to miss).
- Validation errors block test battles (and should block shipyards): one hub, everything
  connected to it, block limit, heavy lasers as whole separate 10×10 units. Warnings: no weapons,
  buried weapons, guns with under 45° of arc, heavy-laser cook-off, no thrusters, big escorts.
- Designs are saved cropped, in the format above; JSON export stores `cells` as base64.
- Nov 2026 (owner's friends): the designer canvas draws blocks like the replay viewer (`glyph()`,
  `plasmaUnit()` in `designer/app.js`: crystal lasers, gun-port cannons, red PD dishes, missile
  tubes, the plasma machine with its orb). The weapon table shows damage per shot / reload and
  range (hover a row for what the weapon does); damage/s counts point defence too. Opened from
  the galaxy, the test battle's enemy list includes **every design in play in that galaxy**
  (yours and other players', sent once in the first `lsb-designer-embed` message as
  `designs`). Template designs are named "My <class>" by default. The "Start from" menu also
  gets a **"Your shipyards"** group: the designs your own shipyards build (`yard: true` in that
  message), loaded under their own names.
- **Your credits in the designers (owner, 25 Nov 2026: "it would be really handy if the ship designer and defence designer had your
  available credits too")**, **live 25 Nov 2026**, patch notes `2026-11-25-designer-credits`. The galaxy already re-sends
  `lsb-designer-embed` (with `credits`) every 2 s; `showCredits(price)` in `designer/app.js` (called from `syncEmbed`) fills a
  **Credits** chip in the top bar (`#credits-chip`, before Test battle; first in the phone row; red when short) and a full-width
  **Your credits** box under Ship cost / Shipyard (`#have-box`: "N left after building" or "N short" in red). Battle simulator
  mode: chip only. Checked in headless Chrome (ship and defence designer, 1400×880 and a 412×915 phone; the number rises with income).
- **Test with your other designs** (owner, Nov 2026: a friend wanted to test a new design together
  with the rest of his fleet): the test dialog's "Also on your side" list adds any number of rows
  (design + count, default count by hull class) from your designs in this game (yours only;
  defences marked and kept `fixed`), your saved library and the samples. `makeTestScenario(...,
  extras)` puts them on team 0 (defences join the rows, ships start behind them), and the enemy
  budget is your whole side. The result table adds a line per design. Rows stay when the dialog
  is reopened. With no extras a test is identical to before (same random draws).
- **Battle simulator** (owner, Nov 2026: new players might never find the designer's Test battle):
  a top-bar button on the galaxy page opens the designer with `mode: 'sim'` (`openDesigner(-1,
  'sim')`, no world): no Build button, `lsb-design-chosen` ignored, and it opens straight into the
  test dialog (titled Battle simulator), starting from a sample destroyer if the remembered design
  can't fight. Everything else is the normal test battle (your side + extras vs any enemy).
  **Replaced 22 Nov 2026 (owner: "the combat simulator button should lead to a screen where i can select what ships i
  want to fight… several designs against… several designs… every ship currently in the game selectable… a search
  function like typing gob to find the ship called goblin")**, live 22 Nov 2026: in `mode: 'sim'` the designer opens
  `#sim` (full-screen section in `designer/index.html`, code under "battle simulator" in `designer/app.js`) instead of the
  test dialog. Two sides, each a search box (name starts-with first, then contains, then owner or hull class; Enter adds
  the top match; up to 80 shown, grouped In this game / On the designer screen / Saved in this browser / Samples when
  empty) and a fleet list (rows of design + count 0–1,000, default `DEFAULT_COPIES`, ✕, Clear, totals). Choices: every
  design in `world.designs` (all players' and militia; the galaxy now sends `fixed` for every design), the design on the
  designer screen, the browser library, samples, and **on side 2 only (owner, same day: "defences should be listed at
  least for the defending side… test how their fleet would go against a fortress") defences**: groups Defences in this
  game (any `fixed` or thruster-less design), Saved defences, Aegis fortresses (`loadFortresses()`, unpacked once when the
  screen opens). Side 2 is headed "defends"; its defences stand in rows round the origin facing side 1
  (`layoutDefences(..., [π], 2)`), side 2's ships start behind them and side 1 clear of them (`defenceReach`); Swap sides
  keeps defences on side 2; a defence over 3,000 blocks defaults to 1 copy; prices show "defence, N cr to build (M cr of
  blocks)", results count block value. Fleets
  are remembered per browser (`lsb.sim.fleets.v1`, keys `group|owner|name|hash`). Fight / Stop, seed, Swap sides;
  `makeVersusScenario(sides, seed)` in `testBattle.js` (both sides placed with `fleetSpots` like the test battle's
  flying ships); result dialog `#sim-res` (winner, per side and per design: ships, survived, value, lost) and Watch
  replay (`playReplay(back)`, Back returns to the result). Ship designer button hides the screen; the designer's
  top-right button reads Battle simulator in this mode and brings it back. Keys are ignored while it's open. Phones:
  sides stack. Checked in headless Chrome on `dist/galaxy.html` (search, add, fight, replay and back, phone, defences
  only on side 2, a defence row in the replay). **Live 22 Nov 2026** with the combat log change (owner: "make it live"; no
  patch notes). **Fixed 22 Nov 2026 (owner: "I added 1500 of a type of ship but it didn't add value to the total credits
  after 1000 ships")**, **live 22 Nov 2026** (with the mega thruster): each fleet row was cut to 1,000 silently (the box still showed 1,500,
  totals and the fight used 1,000). Now `SIM_MAX` 20,000 per row (the biggest battles tested), `simCount()`; leaving a
  box puts the number really used back in it, with a toast if it was cut. Checked in headless Chrome (1,500 counts
  1,500; 25,000 → 20,000 shown). A huge fight runs in the player's own browser, so it can take minutes (Stop works).
  **Thrusterless ships are ships (owner, 2 Dec 2026: a friend's shipyard ship had no thrusters "to save money" and couldn't be
  found in the simulator; "make a fix so it shows up as a ship… then make it live")**, **live 2 Dec 2026**, patch notes
  `2026-12-02-sim-thrusterless`: `buildSimChoices` put any in-game design with no thruster block under "Defences in this game"
  (side 2 only); now an in-game design is a defence only if `fixed`/`defence` (built as one). Library designs with no
  thrusters still count as saved defences (no other way to tell). Checked in headless Chrome (a thrusterless Bot 1 design
  found on both sides as a destroyer, no errors).
  The owner thought the log card's text line was "the battle number and the ships, redundant": that was the
  made-up text in the preview's fake battles; real entries carry the battle's story there, unchanged.
- **Start positions** (owner, Nov 2026: "giving the player more strategy is always better"): a
  **Start** picker next to Stance in the ship and defence designers (also explained under "Start
  position" in the side panel): Auto, Front, Middle, Back, Top flank, Bottom flank. Saved with the
  design as `place` (`PLACE_INFO`/`placeOf` in `shipStats.js`); `encodeDesign` writes it only when
  it isn't Auto, so every design saved before (and the live save) loads as Auto with no
  `upgradeWorld` change. The same ship with another position is its own world design
  (`registerDesign` compares it). **Auto started exactly as before** (until fleets were spread out on 11 Nov, below): `startSpot()` in
  `battleSetup.js` takes the same two random draws per ship, so a battle with every design on Auto
  is identical (checked against the old code on 80 scenarios). Ships: Front starts at the very front
  of its fleet, Middle in the middle, Back well behind (+60 blocks plus the back of the spread),
  Top/Bottom flank out beyond the edge of the fleet's main body on that wing. "Top" is the top of
  the ship as drawn in the designer with the nose toward the enemy, so two facing fleets' top wings
  are on opposite sides of the screen. Defences (`layoutDefences`): Back ones fill the rows by the
  world first, Front ones last (Auto/Middle between, biggest first as before); Top/Bottom flank
  defences stand in their own block of rows beside the main block (40 apart), on that wing.
  **Each camp starts clear of the defences on its own side only** (`defenceReach(fixed, designs,
  phi)`, owner, 11 Nov 2026: behind a colossus defence the owner's fleet started ~700 blocks too
  far back because every camp cleared the defences' furthest corner in any direction); same in
  the designer test battle. Small defences: identical starts. Used
  by world battles and the designer's test battle (`makeTestScenario`). **Fleets start spread out** (owner, 11 Nov
  2026: ships started in a blob and spread out once the battle began; measured 62–100% of ships
  overlapping another at the start, now none): `fleetSpots()` in `battleSetup.js` sizes each camp's
  area from its ships' real footprints (Σ (w+20)(h+20) × 1.25, about 3:1 wide), takes each ship's
  `startSpot()` as before, then, biggest ships first, moves any ship overlapping one already
  placed to the nearest spot with **`START_GAP` (20) blocks clear** all round (never more than its
  own length forward). Used by world battles and the designer test battle; the bench and
  `designs.js` scenarios keep their old layout. 2,342 ships placed in ~0.35 s. Battles start a
  little further apart (300 v 300 mixed: 115 → 150 s). Stance still decides what
  a ship does once the battle starts. One measured battle (182 attackers vs 115 ships + 32
  defences, seed 7): on Auto the attackers lost (33 vs 109 left); with flank wings, a front line
  and artillery at the back they won (26 vs 12).
- **Renaming worlds** (owner, 14 Nov 2026: only a world you hold): Rename button by the world's name
  in its panel (same dialog as designs, `openRename(null, planetId)`); `renamePlanet()` in `world.js`
  (1–24 chars, control characters stripped, spaces collapsed, no clash with another world's name
  ignoring case; logged), server action `{ type: 'renamePlanet', planet, name }`. Old log text keeps
  the old name; nothing looks worlds up by name.
- **Renaming designs** (owner, Nov 2026): a Rename button on your own shipyards in the world
  panel opens a small dialog; `renameDesign()` in `world.js` (owner only, 1–40 chars, control
  characters stripped) renames the design everywhere and logs it; server action
  `{ type: 'rename', design, name }`.
- **Shipyard shortlist** (owner, Nov 2026): in the New shipyard dialog each design can be starred
  (☆/★, goes to the top) or removed (✕); removed ones sit under "Removed from the list" with a
  Put back button. Kept per browser, per game and player (`lsb.yardlist.v1.<online|local>.<seed>.<player>`
  in localStorage: `{ fav, hidden }` lists of `name|cells` keys); nothing on the server changes.
  New designs get onto the list by being built or saved to the designer library.
- **Line tool (owner, 25 Nov 2026, a friend's request: "a line tool… drag from point A to point B"; owner: "once you finished it
  make it live")**, **live 25 Nov 2026**, patch notes `2026-11-25-line-tool`. Tool button **Line** (key **L**) between Pencil and
  Rect: press, drag, release draws a 1-block line of the selected block (right drag = erase), previewed while dragging, mirrored,
  one undo step. `ShipEditor.linePoints()` makes it **4-connected** (a diagonal is a staircase; blocks only join edge to edge, so
  a Bresenham diagonal would fall off the ship), `snapLine()` = **Shift** snaps to straight or exactly 45°, `line()` refuses
  multi-block units and the hub (like Rect). Controls hint mentions it. Test in `tools/test-designer.mjs`. Checked in headless
  Chrome (1300×850 and a 412×915 phone).
- **Top-bar buttons stay put (owner, 27 Nov 2026: a friend's "Start from, credits, build shipyard etc kept moving around when
  he placed blocks")**, **live 27 Nov 2026** (owner: "If you've fixed it make it live"), patch notes `2026-11-27-designer-buttons`. Cause: "Build shipyard · N cr" (and
  the Credits chip, the phone Stats button) changed width with every price change; on phones `#test-btn, #use-design,
  #credits-chip` are `order: -1` at the front of the scrolling row, so everything after them slid (13 layouts in 40 clicks); on
  very wide screens the right group sits right-aligned on row 1, so it all slid there too (5). Now each number is in a
  `.num-slot` (mono, tabular, letter-spacing 0) written by `numSlot(el, text, min)` in `designer/app.js`: `min-width` in `ch`,
  starting at 7 (6 for the Stats button) and **only ever widening**; the button is `#use-label` + `#use-price`. Measured after: 1
  layout in 40 clicks at 2600, 1920, 1100 and 412 px wide (price 540 → 5,440, credits 9,990 → 10,050). Also fixed: **Start from →
  Sample frigate did nothing** (`v.startsWith('f')` took it for an Aegis fortress `f<k>`; now `/^f\d+$/`).
- The **Thruster** palette tooltip (and the Top speed stat's hover text) says thrusters also set
  galaxy map speed: a fleet travels at its slowest ship's top speed (owner, Nov 2026).
- Plasma cannon tooltips (palette and weapon table) end with a capitals warning about friendly
  fire and exploding blocks (`PLASMA_WARNING`), and the designer's check list starts its plasma
  warning with "FRIENDLY FIRE".

The test-fleet generator (`designs.js`) puts missile launchers on the skin and heavy lasers on
the nose or hull edge, where they have a line of fire. It also makes dreadnought, leviathan and
colossus samples for the designer's templates (not used in the generated test fleets).

- **Detailed ship look** (owner, Nov 2026, viewer only: no server, sim or replay cost): from 2.5
  screen pixels per block, hull blocks use shape code `10 + type + 16 × open-sides mask + 256 ×
  var + 32768 if debris` (`hullBlock()` in the fragment shader; var = 0..7 variety, or for
  plasma cannon blocks `u × 10 + v`, the place in its 10×10 unit, from `unitPos()` in `model.js`
  → `e.unit`). Edges facing open space get a bevel lit from the upper left and a dark outline,
  so hulls read as solid plating. **Guns are fixed mounts** (owner: turrets that can't swivel
  looked cheap; barrels were tried and removed): laser = glowing faceted crystal, cannon = gun
  port with a big dark bore and bright rim, point defence = sensor dish with rings, crosshair and
  a red eye, in one fixed red for every side (owner: it blended into the ship colour; `PD_COLOR`),
  missile launcher = four tubes inside hazard stripes. **The plasma cannon is drawn as
  one 10×10 machine**: dark housing with panel lines, machinery in the corners, pipes with blue
  energy flowing inward to a glowing blue orb in a collar; its 1.5 s charge-up glow before each
  shot swells over the orb (the bolt launches from the unit's centre). Armour has rivets, heavy
  armour a raised plate, frame a light truss, thrusters a hot nozzle, the hub a pulsing core.
  Neighbour table `e.nb` (4 ints per block) is built in `ReplayModel` before `e.map` is dropped.
  `uDet` fades the detail in between 2.5 and 7.5 px per block. Software rendering measured ~25%
  slower per frame at mid zoom (headless SwiftShader); a real GPU shouldn't notice.
- **Engine flames are per thruster** (owner, Nov 2026): the viewer draws a flickering flame
  behind each working thruster block with open space behind it (`e.thr`/`e.thrBehind` in
  `ReplayModel`), instead of one glow behind the whole ship.
- **Hubs are fragile** (60 hp, was 450; owner, Nov 2026): bare hubs with everything shot off
  were floating around the battlefield. A hit hub breaks the whole ship apart.

## Ship collisions (on)

`Battle.collide()`: each ship's hull rectangle is pushed out of any other ship's or **wreck's**
rectangle it overlaps (either team; separating-axis test; the lighter one moves more). The
rectangle is the box round the blocks **still there** (`setBox`, refreshed in `refit()` and for
wrecks when they lose blocks), so nothing bumps into the empty space where half a ship was. Replaced the old
"push apart from allies in the same grid cell once half-overlapped" nudge, which let hulls pass
through each other. Cost: about +7% at 1,000 vs 1,000 (+26% measured at 3,000 vs 3,000 in the
prototype); pairs overlapping by more than 3 blocks went from ~300 to ~6. Rectangles, not exact
blocks, on purpose: block-exact would cost far more.

**Big hollow hulls collide by their blocks, not their box** (owner, 13 Nov 2026: ships couldn't get
inside an Aegis fortress's outline though it's open space there): hulls of at least
`BIG_HULL_CELLS` (6,400 = 80 × 80) cells keep a tile map (`e.tiles`, one bit per `TILE` 4 × 4
cells holding a live block; `buildTiles()` from `refit`, `fitChunkBox` and chunk creation).
`collide()` keeps the box test as the broad check, then `tileOverlap()` runs the same 4-axis test
against each solid tile of the big one (pushes summed, deepest overlap used), and `solidAt()`
(fighters' hull avoidance) checks the tiles too, so fighters fly into courtyards. Smaller hulls
are untouched: `npm run bench -- 1000` is identical shot for shot. Measured on Aegis IV at
750,000 cr: enemy ships inside its outline at once 7 → 27.
With every attacker on Charge (500,000 cr): up to 95 inside Aegis II at once (was 6), and II is
then destroyed from the inside (IV still routs them). `aimInRange()` on a big target now picks
squares near the gun from the tile map: random picks over the whole 1,000-block hull were nearly
always out of a short-range gun's reach, and with ships inside, that was 64% of the compute (the
charge battle took 88 s, now 32 s; the old code 30 s).
**Distance to a big hollow target is to its real blocks** (owner, 13 Nov 2026: charging ships
crept in and none reached the middle): stance distances used centre distance − 0.8 × radius, which
for a fortress is its outline, so ships stopped there. Now `gapTo(e, tg)` walks tg's tile map from
e toward tg's centre and returns the distance to the first square holding a block (cached 5 ticks,
`e.gapTo/gapT/gap`); used by `move()` and flankers' `steerGoal()`. `spacing()` keeps ships clear of
a big hull's real blocks (`nearTile()`), not a circle round it. All-charge, 500,000 cr: closest
attacker to the hub, Aegis II 160 → 8 blocks, IV 694 → 383; most inside at once 112 / 108.
The tile map is filled in `refit()`'s own pass over the hull (`prepTiles`), not a second one.
**Holding ships use the nearest real block, not the way in** (owner, 14 Nov 2026: ships and rockets
"dance in a circle right in front of" an Aegis fortress). Three causes, all fixed: (1) `gapTo` along
the line to the centre jumped between a wall (~85) and an open lane (~165) as a ship moved a few
blocks, so Front line / Artillery / Skirmisher ships flipped between closing in and holding. Every
stance except Charge now uses `nearGap()`: a chamfer distance map over the tile map (`e.tdist`,
rebuilt at most once a second after `tdirty`), smooth as the ship moves. Charge keeps `gapTo` so it
still flies down lanes. (2) A holding ship took the crowd-spacing bend as a turn, and `holdFacing`
(least turn among good headings) then kept it, so it rotated on the spot: holding ships now only
slide away from a crowd, never turn for it (this applies to every battle). (3) Guided missiles
can't turn tighter than speed/turn (~38 blocks) and orbited targets that ended up beside them: a
target at distance D and bearing θ with D < 2r·sin|θ| is unreachable, so the missile gives up
(`P.target` = −2) and flies straight. Measured (Aegis II/IV vs the mixed fleet, 2 seeds each):
Front line ships turning >2π in 30 s while staying within 120 blocks 30/6/7/1 → 0/1/0/0; guided
missiles turning >2π 17/3/11/1 → 2/0/0/0. Outcomes (4 fortresses × 3 seeds, 8-min limit): 9 of 12
the same; fortress battles last longer and lean slightly to the fortress (A3: 516/634/510k attacker
value lost → 424/559/613k). Bench 1,000 vs 1,000: 197 → 182 s, ~6.4 ms a tick.
**Guided missiles steer for the block they were launched at** (owner's replay, 14 Nov 2026: a 3,758-ship
3-way battle at Elenris Minor against "SpaceFortress_A", an Aegis II-like hollow fortress). They steered
for the target's centre, which in a hollow fortress is open courtyard (its hub sits 188 blocks off
centre), so they flew in and orbited it at their turning radius (38) until their 90 s ran out: 1,551 of
Nate's 14,961 missiles looped 3+ times. Now the aimed point is kept in the target's frame (`P.ax/P.ay`,
`setMissileAim()` at launch); on a big hull `missileAimLive()` (every 5 ticks) moves it to a nearby
square still holding a block if that one was shot away; a missile that re-seeks a big hull aims at its
nearest block (`nearTile`). The D < 2r·sin|θ| give-up stays as the backstop. Rebuilt from the replay
(designs, teams, start positions; `/tmp`-style script, seed 1): missiles looping 3+ times 881 → 0, 1+
times 2,054 → 710 (mostly one turn to a new target); ships spinning in place 366 → 195 (Front line
103 → 19, Artillery 128 → 43). Skirmishers unchanged (108 → 114): in a crowded fight their target
flips between the fortress (~400 away, "angle in") and nearby enemies (~150, "turn away"), so they
keep turning; that's the Skirmisher rule itself and was raised with the owner, not changed.

**Ships find their way round their own side's defences (owner, 23 Nov 2026: "sometime ships will get stuck in defences…
ships need to weave through small gaps"; then, after a first try that let any ship slide along a defence it touched (his
screenshot of the replay: "if anything its worse now"): "what about if defences generate no fly zones but only for allies but i
still want ships to be able to weave through defences… make 1 immobile invincible enemy ship and see if you can get all your
friendly ships through a maze of defences")**, **live 23 Nov 2026** (owner: "make it live"; no patch notes; the slide was dropped). Cause: ships of the
fortress's side outside their range steered straight at their target, into their own wall, and sat in its pockets (a slide
can't get out of a concave pocket). Now: `navGrid(team)` = a map of that side's own and allied defences (enemy defences
aren't in it: ships attack those): squares of `C` blocks (4, or more so it stays under `NAV_CELLS` 400,000) over them plus
`NAV_MARGIN` 80, `occ` where a live defence block is, `d2` = chamfer distance (2 straight, 3 diagonal) to the nearest; built
when first wanted, rebuilt at most every `NAV_REBUILD` 50 ticks after a defence loses blocks (`navDirty` from `refit`). A ship
on the map checks every `NAV_CHECK` 10 ticks whether the straight line to its target (a knife's goal) has room for it
(`navLine`, room `need` from its narrower half side + 1.5); if not (`e.navOn`), `navHeading` steers it down a distance map to
that place (`navField`: Dijkstra with Dial's 4-bucket queue (`navPush`/`navReach`), grown only as far as the ship asking needs
and carried on later; goal = its `NAV_GOAL` (24-square) block, or for a target off the map the stretch of edge facing it
(`NAV_SECTORS` 16); shared by every ship of the same size class going there; `NAV_FIELDS` 32 kept per map, oldest dropped;
kept across rebuilds since defences only lose blocks), toward the furthest square along the way it can see (every 5 ticks;
near the ship a square counts only if it isn't tighter than the ship's own, so it can leave a wall but not cut a corner). Gaps
are used when the ship fits (that's `need`). A ship **holding its distance** does the same while its own defences block its
shot (thin line check), then holds again. `NAV.on` (exported) switches it off for tests. Measured: maze (`/tmp`-style
`maze/run.mjs`: corridor, 4 friendly walls with gaps at alternate ends and two dead-end pockets facing the ships, 46 ships from
destroyer to titan, one invincible enemy beyond, nobody can be hurt): live 0 of 46 through, now 46 of 46 (4 seeds; slow
battleships take up to ~460 s, some going round the corridor), 1.4 s compute. Stuck runs (`stuck/run.mjs`, 6 seeds each,
ships stuck 10 s+ / longest): Aegis I 24 / 51.5 s → 2 / 11 s, Aegis II 26 / 37 s → 0 / 4.5 s, bot rows 4 / 40.5 s → 1 / 20 s;
survivors about the same. Compute: battles with no defences identical (bench shot for shot); route finding ~0.9 s of an
~11 s Aegis battle (~8%; was 3× at first, before shared growing maps, edge goals, bigger goal blocks, keeping maps across
rebuilds and the bucket queue); those battles run ~20% more per battle second overall, because ships that used to sit
behind walls now fight. Test in `tools/test-designer.mjs` (a small maze: 8/8 through, 0/8 without). Replays sent: "Maze
of defences: BEFORE / AFTER", "Fleet behind an Aegis fortress: BEFORE / AFTER".

**Debris collides with ships too** (owner, Nov 2026: "debris should be part of the battle"): a
ship and a wreck push each other apart by the same rule, so ships plough through light debris
and bounce off big wreck halves. A wreck collides with the ship it broke off from too (owner
didn't like them passing through): only while a piece still overlaps that ship's box right after
breaking off is it let through, until the two are clear (`chunk.parent`, cleared in `collide()`);
measured at 600 vs 600, median 0.2 s, 90% within 2.6 s. **Since Nov 2026 it is pushed out of its
ship while it overlaps** (owner: debris sitting over its ship looked gross): the piece alone drifts
out along the shortest way at up to `OWN_CLEAR_SPEED` (6) + depth/2 blocks/s faster than the ship.
At 400 vs 400: 99% clear within 1.2 s (was 8.3 s), longest 2.6 s (was 64 s). Debris doesn't collide with other debris
(pieces of one break-up start overlapping). **Debris stays solid and hittable for the whole
battle** (owner, Nov 2026; `CHUNK_RETIRE_TICKS = Infinity`, was 25 s then 60 s). Battles end on
their own long before the limit (1,000 vs 1,000: 183 s, at most ~1,400 pieces of debris, ~6 ms a
tick), so this costs little. Pushed debris is re-recorded in the replay
(`sv*` columns, at most every `SHOVE_EVERY` = 3 ticks per piece, Int16 positions/velocities), and
the viewer drifts from the last record and blends into the next one (`ReplayModel.transform`):
mean error 0.01 blocks against the sim. Replays from before this have no `sv*` columns and play
as before.

## Beams stay on what they hit

Lasers and point-defence beams fade over 0.4 s / 0.15 s while ships keep moving, so drawn as
fixed world lines they ended up pointing at empty space where the block had been. Each beam now
records the ship that fired it and the entity its end sits on (`lasSrc`/`lasDst` plus local
offsets `lasSX/SY/DX/DY`; ids are 16-bit when the battle has under 65,535 entities). The viewer
draws both ends attached (`ReplayModel.beamAt`). World coordinates are only stored for unattached
ends, so replays grew only ~2%. A beam that ends in empty space (a miss, or a laser that burned
through everything) has its far end fixed in the world (`dst` none). It used to be pinned to the
shooter, so the end swung round as the shooter turned and lasers looked as if they retargeted
wildly (13% of laser shots, fixed Nov 2026). `aimPoint()` never returns a destroyed block (it used to fall back
to the target's centre, often a hole), and point defence aims at a block actually within its
30 range.

## Status: galaxy map (world, economy, fleets)

`npm run build` writes `dist/galaxy.html`, which has the designer and the viewer built in (it's
the main game page now). `npm test` also runs `tools/test-world.mjs` (map generation, routes,
economy, fleets, captures, with real battles).

- `src/world/` is the game state and every rule, as **pure functions on one JSON object** plus a
  game clock (no DOM, no wall clock) so the server can run the same code: `world.js` (players,
  credits, shipyards, garrisons, fleets, arrivals, capture), `galaxyGen.js` (map), `routes.js`
  (route planner, fleet position as a pure function of time), `battleSetup.js` (garrisons →
  Battle scenario → survivor counts), `rules.js` (map, travel and battle-length numbers).
- `src/galaxy/`: the page, built twice: `dist/play.html` is the online game (see the server
  section); `dist/galaxy.html` is a **hot-seat game** saved in localStorage, still handy for quick
  offline tests: a "Playing as" selector picks the player. Speed buttons (pause, 1×, 60×,
  600×, 3,600×; 60× by default) are for testing; time with the page closed counts at 1×, like a
  server. The clock stops while a battle is resolved (in the page, with a progress card).
  Layout: map with a small collapsible **Battles** window in its top-left corner (owner, 11 Nov 2026: only
  fought battles, entries with `e.battle`, so players can scan and watch them; its **All** button,
  `ui.allEvents`, brings back every log entry, since fleets, yards and diplomacy appear nowhere else); the right-hand
  panel is all for the selected world or fleet. In the world panel the ships and move controls
  come first and the **Shipyards** section sits below them, collapsible (owner's request: yards
  were pushing the move controls down; `ui.yardsOpen` is remembered, Build stays in the header).
- **Replay download** (owner, 14 Nov 2026, for bug reports; **since 22 Nov 2026 a playable .html page**, see "Replay downloads are a playable web page"): a Download button next to Watch in the
  combat log (`downloadReplay()` in `galaxy/app.js`) saves `battle-<world>-<id>.lsbreplay`:
  `LSBREPLAY1\n<json: id, title, sides, teams, planet, t, log text>\n` then the packed replay gzipped.
  To read one: split off the two header lines, gunzip the rest, `unpackReplay()`.
- **Combat log** (top-bar button, with a badge for new ones): every battle and every world that
  changed hands, and every siege (Under attack / Attack begins / Joined attack), from the current
  player's side (World taken / World lost / Defended / Repelled / Ambushed / Blocked a fleet). **Since 22 Nov 2026
  (owner: "i only want battles in combat log… colour coded for how big the battles are compared to other battles";
  **live 22 Nov 2026**) only entries with a battle** (`isCombat`; sieges and fight-free captures are gone from it and its
  badge, still in the Battles window's All), **each coloured by size**: `battleSize()` in `galaxy/app.js` ranks the
  battle's total ships (all sides) against every battle in the log (not the filtered list): Epic ≥ 95% of the others
  (and always the biggest), Huge ≥ 80%, Large ≥ 50%, Medium ≥ 20%, Small below; card border tint, a chip "Huge · 2,400
  ships" (tooltip: "the 3rd biggest of 41 battles"), a key at the top. The Battles window's battle lines get the same
  colour on their left edge. Before:
  ships and credits lost on each side, a Watch button and a Map button. Filter: Mine (you and allies) or Everyone. Replays are saved in IndexedDB
  (`src/galaxy/replayStore.js`, newest 80) so old battles can be watched after a reload; on the
  server they'll be replay files. The world log trims routine entries before battles/captures.
- Map: 2–10 players, one **spawn point** (home world) each, spread evenly round a ring so starts
  are fair; ~7 worlds per player scattered between. Same seed and player count = same map.
- **Hyperlanes**: minimum spanning tree (every world reachable) plus some non-crossing links
  between near neighbours. Every home world also gets at least one lane **inward** (`linkHomesInward()` in
  `galaxyGen.js`; owner, Nov 2026: about 1 home world in 3 only had lanes along the rim). It also
  runs in `upgradeWorld()`, so running games got the missing lanes, logged as "New hyperlane". **Moving along a lane is 10× faster** than normal space. Fleets can fly
  straight to any world through normal space too; the planner (Dijkstra) picks the fastest mix
  and the player can turn lanes off. Fleets can't be recalled, **but a multi-world trip can be
  called off** (owner, 11 Nov 2026; friends agreed, for the late-game fight): `stopFleet()` in
  `world.js` (server action `{ type: 'stop', fleet }`, "Stop at <next world>" button in the fleet
  panel, two clicks) cuts `legs` after the leg in flight and sets `to`/`arrive` to that stop, so the
  fleet still arrives there on time (and fights if it isn't its side's) but goes no further. A fleet
  holding in a siege on the way stays for it, then stops there. Not for retreating fleets.
- **Rally points** (owner, 12 Nov 2026: "late game with so many ships being built it's hard to gather
  them"): `P.rally = { to, owner }` (optional, no `upgradeWorld` change), set with `setRally()` /
  `rallyAll()` in `world.js` (server actions `{ type: 'rally', planet, to | null }`, `{ type:
  'rallyAll', to, on }`); must be the owner's or an ally's world, not itself. `advanceTo()` collects
  ships its yards build at worlds with a rally point and `sendToRally()` launches them as one fleet
  per world (`fleet.rally = true`), routed with lanes and **avoid on** (never fights on the way).
  Only new ships move. Stay home while the world has a siege. A rally point that isn't friendly
  any more is cancelled (logged) at the next build; `capture()` drops the fallen world's own.
  `advanceTo` returns the number of fleets launched: the server's `catchUp()` saves and tells
  clients; the **online page calls `advanceTo(..., { rally: false })`** so only the server launches
  them. UI: "Rally point" section in the world panel (picker; on friendly worlds "Send new ships
  from all my shipyards here" / "Stop sending them here"), dashed arrow on the map for the
  selected world. Tests in `tools/test-world.mjs` and `tools/test-server.mjs`.
- **Fleets stop at every world on their route** (owner's rule, so enemies can block or ambush
  them). Passing a friendly world they fly straight on. **At any world they don't hold** (owner, 11
  Nov 2026: empty enemy worlds used to be flown past; now a siege, taken at the end of the hold, then
  fly on: `planEvent` returns `siege` for every non-allied stop) they fight any defenders (`battle.passing`): **win and they take
  that world** (owner's rule) and fly on with the survivors, leaving it empty; lose and the
  survivors fall back.
- **Battles wait 30 minutes** (`BATTLE_HOLD_MIN`, owner's rule) so reinforcements can join. A
  fleet reaching a world it attacks (its destination, or a stop with defenders) starts a **siege**
  (`world.sieges`, **at most one per world**): it holds there (`fleet.wait`), drawn round the world
  with a "Battle in N min" ring. **Every** later fleet whose destination it is joins that siege,
  whoever it's allied with (owner's rule: even if everyone there is currently allied, in case an
  enemy turns up); a fleet only passing stops for it only if someone there is its enemy. The
  owner's and allies' fleets join the garrison, and shipyards keep building. When the hold ends,
  **everyone there fights one free-for-all battle** (`planEvent` → `siegeParties()`): one side per
  player, and **players with no enemy there sit it out**, untouched and not simulated. Starting
  positions: the owner's side holds the world, attackers come in from round it, each group of
  mutual allies together (`camps` in `makeBattleScenario`; two camps = the old left/right layout).
  **Who gets the world** (owner's rule): the owner keeps it if the owner or an ally that fought
  still has armed ships that didn't rout; otherwise the player who started the siege, if they still
  hold the field; otherwise the surviving attacker with the most ships left. The winner's allies
  stay as guests; everyone who fought against the winner falls back. If no one is left holding,
  the owner keeps it. Win: every fleet on the winner's side "re-arrives" (garrisons or flies on,
  delayed by the wait). A world nobody defends is still only taken when the hold ends, so the
  owner can rush ships in. Old saves with several sieges at one world are merged into the first
  (`upgradeWorld`). Battle log entries carry `players` (per side: ships, survived, lost, routed),
  `winner` and `camps` ("N-way" in the text counts groups of allies, not players); the summary
  `ships/survived/lost` [0, 1] are attackers vs the world's side, as before.
- The move panel's **"Avoid worlds you don't hold"** (**off by default** since Nov 2026, owner; was on) plans
  round every world not held by you or an ally (a straight flight always exists); with it off the
  route is fastest and the panel lists the hostile stops (marked on the map) and their ships.
  Saves from before this rule (`upgradeWorld`) let fleets already in flight fly straight on.
  Early on almost every hyperlane route passes militia worlds, so with "Avoid" on fleets fly
  through normal space (measured: 4 of 30 destinations from a home world use a lane, 30 of 30
  with Avoid off). The owner thought hyperlanes had broken, so when Avoid is what stops them
  the move panel says so, shows the lane route's time and has a **"Use hyperlanes anyway"**
  button (turns Avoid off).
- Fleet speed = slowest ship's battle top speed (blocks/s) × `TRAVEL_SCALE` (1) galaxy units per
  hour: a destroyer takes ~10 h between neighbours through space, ~1 h along a lane. Ships under
  `MIN_FLEET_SPEED` can't leave (fixed defences; hub thrusters alone give ~2.5, so rare).
- **Arrivals**: own or allied world → the ships join the garrison (allies' ships station there
  as guests and defend it). Otherwise a siege and a free-for-all battle (above). Taking a world:
  yards destroyed, income and world change hands to the winner by the rule above. Beaten fleets
  fall back to where they came from (or the nearest friendly world).
- A ship survives a battle if it keeps its hub and a working weapon, and comes back at full
  strength (no damage carried between battles yet).
- **Diplomacy** (owner's rule: alliances change during the game; **since 7 Dec 2026 (3.0 trade) four levels, Allied / Trading / Neutral / At war, only war fights: see Version 3.0**): every pair of players is
  allied or enemies (`world.relations`, not transitive). Starting team letters only set who begins
  allied. An alliance needs both sides (propose → accept; proposing back counts as accepting);
  either side can break it alone, which sends each side's ships on the other's worlds home. Diplomacy window in the top bar
  (badge for proposals waiting for you, and a who-is-allied-with-whom grid). Allies station ships
  on each other's worlds, defend together and join
  each other's sieges. **A player with no enemy at a battle sits it out** (owner's rule; replaced
  "allied with both sides sits out" with free-for-all battles): their ships stay at the world idle
  and untouched. If the world then falls to someone they aren't allied with, their ships fly home
  unharmed. Alliance changes during a hold need no special handling: who fights whom is worked out
  when the battle starts. A player with no worlds, ships or fleets is knocked out. **Victory** (owner, 16 Nov
  2026): as soon as every world is held by players who are all allied with each other (no militia world
  left), they win, plus any player still in who is allied with all of them; enemies left with only
  fleets or guest ships don't stop it (`checkPlayers`, also run by `upgradeWorld`, exported as `checkWin`).
  Before: someone knocked out and everyone left allied, whatever the worlds.
- Unclaimed worlds are held by **militia** (generated corvettes/frigates/destroyers worth 4 hours
  of the world's income, `NEUTRAL_GARRISON_HOURS`), so taking one is a real battle.
- Designs used in the world are stored in `world.designs` (owner, cost, speed, encoded cells),
  deduplicated per player. The shipyard dialog lists the player's designs in play plus the
  designer library; "Design a new ship…" opens the designer in shipyard mode (its "Build
  shipyard" button shows the crowding-adjusted price and posts the design back).
- Map art is cosmetic and lives only in the page (`src/galaxy/planetArt.js`): each world gets a
  type (rocky, desert, ice, ocean, lava, gas giant, toxic; home worlds Earth-like) from the seed
  and its id, textured with 3D noise on a lit sphere and cached as sprites at three sizes. The
  starfield is a fixed backdrop that doesn't move when you pan or zoom (owner's request).

- **End-of-game screens** (owner, 16 Nov 2026: the old one-line victory banner was too understated
  for a game that runs for weeks): `src/world/stats.js` keeps `world.stats` (per player: ships built,
  defences built, ships lost and their value, enemy value lost in their battles, income earned,
  bounty, battles fought/won, worlds taken, most worlds at once, biggest battle; galaxy: battles,
  ships destroyed, biggest and longest battle), updated from `advanceTo`, `finishJob`, `siegeEnds`
  and `capture`. Games from before rebuild it once in `upgradeWorld` (`backfillStats`: battles and
  captures from the log, income from who held each world when by walking captures back from today's
  owners, ships built ≈ ships left + ships lost; `backfilled: true`; owner chose not to show a note about it). When the
  galaxy is won `checkPlayers` calls `finalize()`: `world.final` freezes the standings, so the card
  shows the moment of victory while play carries on. Throne = the winner with the most worlds then
  (ties: income, credits earned). Page: `src/galaxy/endCard.js` (full-screen `#endcard`: Victory /
  Defeat / Knocked out, Your war tiles, war records, standings table, honours, Save the picture as
  PNG) and `src/galaxy/throneArt.js` (original SVG: the "Emperor of the galaxy" on the throne in their colour, other
  winners kneeling with swords, fallen players' torn banners). Opens by itself once per browser
  (`lsb.endcard.v1.<online|local>.<seed>.<player>.<win|out>`), the banner's Final results / Your
  results button reopens it, Esc closes. Tests in `tools/test-world.mjs`.

## Status: server and accounts (`server/`, `docs/SERVER.md`)

The live game. Plain Node, no dependencies (esbuild is a regular dependency so hosts can build).
`npm run build && npm start` serves `dist/play.html` (the galaxy page built with `__ONLINE__`).
The game is made either on the **admin page** (`/admin`, unlocked by the `LSB_ADMIN_PASSWORD`
variable; the owner isn't a command-line user, so this is how he runs it) or with
`npm run admin -- new-game --players "A,B,C"`; both show each player's password once (only scrypt
hashes are kept). The server runs with no game too (players are told it isn't set up yet).
**Hosting: Railway** (owner's choice, step-by-step in `docs/SERVER.md`): deploys from GitHub main,
`railway.json` sets build/start/health check, a volume holds the data (found via
`RAILWAY_VOLUME_MOUNT_PATH`), proxy trust is automatic there.

- **Owner's decision: the password is the player.** No usernames: a friend types the password
  they were given and plays as that player. Keeps random people out and stops players acting as
  each other. Passwords are generated (`xxxx-xxxx-xxxx`, ~59 bits), unique per player, reset
  with `npm run admin -- reset-password <name>` (logs that player out everywhere).
- **Open seats** (owner's request): the admin sets a number of seats and may name some; unnamed
  seats are `claimed: false` ("Player 3") and their player picks name + colour once on first login
  (`claimPlayer` in `world.js`, `claim` action, dialog in the page). Named seats can't rename.
- **Game speed is the admin's** (owner wanted his test speeds back online): admin page sets pause
  / 1× / 60× / 600× / 3600× for the whole galaxy (`Game.setSpeed`, re-anchors the clock) and can
  jump ahead (`Game.jump`). Saved in `game.json` with the clock anchor (`{ world, anchor, speed }`);
  `LSB_SPEED` is only the default for a new game. Players see the speed next to the clock.
- Sessions: random token in an HttpOnly, SameSite=Strict cookie, 30 days, stored hashed in
  `data/sessions.json`. **Every action takes the player from the session, never from the
  request**; keep it that way. Logins rate limited (8 wrong per 15 min per address).
- `server/game.mjs`: the world runs at the admin's speed (real time by default), one lock for everything that
  changes it (tick every second + player actions, each action first catches the world up), battles
  in `server/battleWorker.mjs`, replays in `data/replays/`. Time while the server is down counts.
- The page (`ONLINE` in `src/galaxy/app.js`, `src/galaxy/net.js`): login screen, long poll for
  updates (world sent only when changed), income ticks locally between updates, actions go to
  `POST /api/act`, replays from `GET /api/replay/<id>`. No speed buttons, "Playing as" or new game.
- `npm test` includes `tools/test-server.mjs` (real server on a temp folder: impersonation
  attempts, rate limit, a battle and its replay, password reset, restart).
- Must run behind HTTPS on the internet. Railway provides it; for a self-hosted VPS,
  `docs/SERVER.md` has Caddy with `LSB_TRUST_PROXY=1`.
- Not yet: fog of war (every browser gets the whole world), designer library on the server.

Open with the owner (placeholders now): incomes and starting credits, the crowding share,
militia strength, travel scale, the 30-minute hold, fog of war, recalling fleets,
damage carried between battles, and the battle size cap (a big late-game garrison can mean thousands of ships; the plan is waves).

Still open with the owner: the exact block prices and the shipyard multiplier (placeholders
until there's an income number to balance against), and whether hull class should matter beyond
the block limit.

## Phones (owner, 11 Nov 2026: "make it so I can do everything on my phone, but don't change how it plays on computer")

Every phone change is behind one condition, so computers never see it: CSS
`@media (max-width: 640px), (pointer: coarse) and (max-height: 500px)` (portrait phones, and
touch screens on their side), JS `PHONE` in `galaxy/app.js` with the same query. Phone-only extras:
`(pointer: coarse) and (max-height: 500px) and (min-width: 641px)` (landscape). Checked by
screenshotting the old and new build at 1440×900, 1100×800 and 800×900 against the same saved
game: identical apart from animation. **Keep new phone styling inside these queries.**
- Galaxy: slim top bar, buttons in one swipeable row (`.topbtns`, `display: contents` on computers);
  "Tap" instead of "Click" in hints when there's no mouse (`CLICK`, `(hover: none) and (pointer: coarse)`);
  after picking a move target the Launch button scrolls into view; inputs 16 px (stops iPhone
  zoom-on-focus); landscape puts map and panel side by side. Replay overlays (galaxy and designer)
  get their Back button as a bar along the top instead of floating over the viewer's controls.
- Designer: header is one swipeable row with Test battle / Build shipyard first; grid fills the
  screen; blocks are a two-row swipeable strip and tools a one-row strip (`.tools`,
  `display: contents` on computers); the phone-only **Stats** button (shows the price, red when the
  design isn't valid) opens `#stats` over the grid (`#app.show-stats`). Touch: one finger draws, two
  fingers pan/zoom (already there), Erase is in the palette; with the Hand tool **a tap shows the
  cell's readout and gun arc** until the next touch (`touchInspect`, never set by a mouse). A
  one-time toast explains the touch controls (`lsb.designer.touchhint.v1`). Landscape: palette down the left.
- Viewer: under 760 px wide, or a touch screen on its side, a replay opens on the whole battle
  (the 2.2 px/block minimum zoom left phones looking at empty space between fleets).
- **Galaxy pinch fixed** (owner: "zoomed in and the map disappeared"; an older bug, not from the phone
  work): during a pinch the one-finger drag measured from the other finger's position, so each step
  jumped the map by the fingers' spread. Now two fingers zoom with their spread and pan with their
  midpoint; the one-finger drag is off while two touches are down and restarts from its own finger.
- **Full-screen map button** (owner, 11 Nov 2026, phones and computers; the one deliberate computer
  change): `#full` in `.nav` after Fit. `setMapOnly()` toggles `#app.map-only` (top bar and side panel
  hidden, map fills the window) and asks for browser full screen where allowed (iPhones refuse for
  pages; map-only still works there). Leaving browser full screen (Esc) leaves map-only; Esc also
  leaves it (after cancelling a move, before deselecting).
- The admin page already worked on phones.

## Working on the live game

- **Patch notes (owner, Nov 2026): every update that goes live adds an entry** to
  `src/shared/patchNotes.js` (newest first, written for players, new unique `id`; or add lines to
  today's entry). The galaxy page's **Patch notes** button (next to Battle simulator and
  Diplomacy) shows them, with a "new" badge until the browser has opened the newest one
  (`lsb.patchnotes.seen.v1`). History was written back from the commit log from launch (4 Nov).

The game is **live on Railway** and the owner and friends play it. Railway redeploys
automatically on every push to `main` (about 2–3 minutes, roughly a minute of downtime); the
game in progress carries on because it lives on the volume (`/data`: `game.json`,
`accounts.json`, `sessions.json`, `replays/`, `balance-<seed>.jsonl`).

**Railway plan: Pro since 13 Dec 2026** (owner: "i'm now on the pro rail way plan"; was Hobby; he confirmed `/admin` shows 24 CPUs). What he pasted: $20 a month minimum with $20 of usage credits, then usage only; up to 1,000 vCPU / 1 TB RAM per service; up to 42 replicas at **24 vCPU / 24 GB RAM per replica**; up to 1 TB storage; 30-day log history; Railway support. The game runs as one replica, so it can now use up to 24 vCPU and 24 GB: the server finds both by itself (`cpuQuota()`, `memoryLimit()` in `server/game.mjs`: extra battle workers = CPUs − 1, memory budget ~19.6 GB for battles at 24 GB) and `/admin`'s game line shows what it found ("N extra workers (C CPUs, M GB memory found…)"). If that line still shows 8 CPUs / 8 GB, the service's own limit needs raising: Railway → the service → Settings → Resource limits. One battle still runs on one CPU; more CPUs speed up the queue. The volume can grow past the old 5 GB, and the replay limit follows its size (about 60% of the disk, never under 2 GB: `replayCapFor`). Older notes that say "Hobby" are history.

- **The owner isn't a programmer and doesn't use a command line.** Give him exact click-by-click
  steps (Railway dashboard, the `/admin` page, the game), never terminal commands. He is in
  Australia (Sydney time). When something breaks, ask him for the Railway logs: service →
  *Deployments* → newest → *View logs*, pasted or as a screenshot. The server logs logins, failed
  logins, every event and battle, admin actions, and errors with stack traces.
- **Pushing to `main` changes the live game.** Run `npm test` (and `npm run bench -- 1000` after sim
  changes) before pushing. Keep `dist/` built and committed (`npm run build`); Railway also builds.
- **Out-of-date pages are told to refresh** (owner, 12 Nov 2026, a friend's idea: old pages could
  send outdated or invalid orders). `tools/build-viewer.mjs` stamps `dist/play.html` with
  `<meta name="lsb-build" content="<sha256 of the page, 12 hex>">`; the server reads it from the page
  it serves (`currentBuild()` in `server.mjs`, re-read when the file changes) and adds `build` to
  every `/api/state` and `/api/act` answer. The page sends its own as the `X-LSB-Build` header
  (`BUILD` in `net.js`). `/api/act` with another or no build id → **409 `{ outdated: true }`, not
  carried out**; the page then shows the `#update` bar ("Refresh now", `location.reload()`), and also
  as soon as a state answer carries another build. Server-only changes don't change the page hash, so
  they don't prompt. Tests: `tools/test-server.mjs` sends the header and checks refusals.
- **Only what changed is sent (owner, 15 Nov 2026: Railway bills egress, $0.05/GB; ~58 GB in the first 11
  days).** The server used to send every open tab the whole world (designs and log included) on every
  change, the whole world again in every `/api/act` answer, and the replay id list on every 25 s poll.
  Now: `server/worldSync.mjs` cuts the world into pieces (each element of a top-level array, each entry of
  a top-level object with > 8 entries, every other top-level value whole), named by a 12-char sha1 of
  their JSON, kept as JSON text taken at layout time (the live world drifts between versions: clock,
  credits, yards' ships). Every distinct layout gets an id (`sid`, starting at `Date.now()` so ids keep
  rising across restarts); the page sends the id it holds as `wv` (query param on `/api/state`, header
  `X-LSB-WV` on `/api/act`) and gets `wdelta` = `{ from, sid, keys, drop, vals }`: layouts of changed keys
  (arrays as `[start, count]` runs of its old layout plus new hashes) and only the pieces it lacks; an
  unknown or -1 `from` gets everything. The world still goes only when `worldVersion` moved on since the
  page's layout (as before; the page runs the clock forward itself). `src/galaxy/worldDelta.js`
  (`WorldCopy`, used by `net.js`) remembers the last 6 layouts (so an answer that crossed a newer one still
  applies; an older one is ignored), rebuilds a fresh world by joining JSON text and parsing it (no shared
  objects; the page mutates its copy), and on any mismatch asks for everything again. Replay ids go only
  when the count changed (`rc` param / `X-LSB-RC`). The game page has an `ETag` (304 when unchanged; was
  ~330 KB every load). `/admin` shows **Data sent to players** since the server started, by kind
  (`TRAFFIC` in `server.mjs`, +400 bytes a response for headers). Tests: `tools/test-sync.mjs` (300 random
  world changes, a page 7 versions behind, a late answer; 3% of the bytes) and `tools/test-server.mjs`
  (deltas in act answers, replay list, 304); the test client rebuilds worlds with `WorldCopy`.
- **Disk full (owner, 15 Nov 2026)**: the Railway volume (500 MB, made on the trial; Hobby allows 5 GB, grown
  live in the volume's Settings) filled with replays after a massive battle; every `save()` threw ENOSPC, so
  every order answered "Server error." though it had happened in memory. Now `save()` never throws: on
  failure it deletes the half-written `game.json.tmp`, on ENOSPC prunes replays and retries, else records
  `saveError` (shown on `/admin`, logged "SAVE FAILED" at most once a minute). `pruneReplays(need)` deletes
  the oldest replays (by battle number) whenever free space (`statfsSync`) drops under min(300 MB, a fifth of
  the disk) + need, keeping the newest 10; run before every save and every replay write (`storeReplay`
  never throws: a replay that can't be written is dropped, not the battle). The replay list's version is
  `replayVer` (the page's `rc`), bumped on add and delete. `/admin` has a **Storage** section (disk size,
  free, replays). Test: `tools/test-storage.mjs`.
  **Replays kept to 2 GB in all (owner, 23 Nov 2026: "I'm worried your cutting the line to close if players really want to
  save a replay they can download it maybe only keep 2 gig instead of 4.6")**, **live 23 Nov 2026** (owner: "make it live"): `REPLAY_CAP` 2e9 in
  `game.mjs` (`LSB_REPLAY_CAP` bytes overrides; `game.replayCap`), checked by the same `pruneReplays` (oldest first, newest 10
  always kept; log "Replays over 2.0 GB: deleted…"); the disk-nearly-full rule stays as a backstop. `/admin` Storage shows
  "Replays X of 2.00 GB" and says players can download replays they want to keep. Test in `tools/test-storage.mjs`.
- **Never break the live save.** `game.json` is `{ world, anchor, speed }` (older: `{ world, wall }`).
  Any change to the world format must load an existing world: add defaults in `upgradeWorld()`
  (`src/world/world.js`) the way `sieges`, `proposals`, `relations` and `fleet.leg` were added.
  Changing a rule number (economy, ranges) applies to the running game immediately, which is fine
  for balance; changing map generation only affects new games.
- **How the owner tests:** on `/admin` he sets the game speed (pause … 3600×) and jumps ahead
  (+30 min … +1 day), and plays other seats from a private/incognito window. Remind him to set
  1× before real play. A fresh test galaxy: "Replace the current game" on `/admin` (new passwords).
- Locally: `npm run build && LSB_ADMIN_PASSWORD=some-long-pass LSB_SPEED=600 npm start`, then
  http://localhost:8080/admin. `npm test` runs designer, world and server tests (~25 s).

## Bug fixing and balance (next phase)

Where the numbers live: block costs, hit points and every weapon number in
`src/shared/blocks.js`; incomes, starting credits, shipyard multiplier, crowding share, resale,
build interval, militia strength in `src/shared/economy.js`; map size, travel scale, hyperlane
speed-up, battle length and the 30-minute hold in `src/world/rules.js`. The open questions listed
above under the galaxy and designer sections are the owner's balance agenda; ask him before
changing a decision listed under "Decisions the owner has made".

Known issues and loose ends (not yet fixed):
- `tools/test-server.mjs` "the bot buys a shipyard by itself" failed once in 5 runs on 25 Nov 2026 (passed on rerun, also without the change being tested): timing-sensitive, not looked into.
- **Late players** (26 Nov 2026): their world counts for victory like any other, so an isolated late player at war with everyone stops anyone winning until linked in. Battles with 11–18 players are untested with real battles (rule tests use stand-in battles).
- **Open seats nobody takes** still have a home world with income and no defenders, so they are
  free worlds for whoever reaches them first. Possible fix: an admin button that turns unclaimed
  seats into militia worlds. The owner was told to size games to the real group for now.
- Log entries written before a player chose their name keep the old "Player N" text.
- Battle size cap / waves for huge late-game garrisons: open. (A battle that keeps crashing: done 26 Dec 2026, the game pauses.)
- After the admin lowers the speed, a client's local clock can sit a little ahead of the server's
  until the next world update (cosmetic).
- No fog of war: every browser receives the whole world. The designer library is per browser
  (localStorage); designs in play are on the server.
- `npm run admin -- new-game` checks `data/server.pid` to refuse while the server runs; after an
  unclean restart a stale pid file could block it (not used on Railway, where `/admin` is used).
- Battle time limit is 15 minutes (`BATTLE_MAX_TIME` in `rules.js`, owner, 13 Nov 2026; was 8). Battles
  that reach the limit take up to ~2× the compute and replay size of the 8-minute limit; watch Railway
  memory on huge ones.

