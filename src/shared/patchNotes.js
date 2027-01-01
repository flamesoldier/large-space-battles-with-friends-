// Patch notes shown in the game's Patch notes window (owner, Nov 2026). Newest first.
//
// EVERY UPDATE THAT GOES LIVE ADDS AN ENTRY HERE (or adds lines to today's entry), written for
// players: what changed and what it means for them, no code names. `id` must be unique and new
// for each entry; the button shows a "new" badge until a player has opened the newest one.
// History before this file was written back from the commit log, starting when the game went
// live on Railway (4 Nov 2026).

export const PATCH_NOTES = [
  {
    id: '2027-01-02-win-pause', date: '2 Jan 2027', title: 'The game pauses when it\'s won',
    items: [
      "NEW: when the galaxy is won, the game pauses by itself at that moment, so the galaxy stays just as it was when the war ended. You can still look around, see the final results and watch the replays.",
    ],
  },
  {
    id: '2027-01-02-horror-count', date: '2 Jan 2027', title: 'The real number of horrors',
    items: [
      "FIXED: in very big battles, the Horrors number at the top of the replay only counted the horrors being drawn, a few thousand at most. It now shows how many are really left in the battle, with the number drawn beside it.",
      "Replays of very big battles saved before this update show how many are drawn and the total that fought, because the number left at each moment wasn't recorded.",
    ],
  },
  {
    id: '2027-01-01-horror-worlds', date: '1 Jan 2027', title: 'Winning without the horror worlds',
    items: [
      "Worlds held by horrors no longer have to be taken to win. The galaxy is won as soon as one alliance holds every other world, militia worlds included.",
      "You can still attack horror worlds and take them, as before. If the horrors on a world are destroyed but nobody takes it, it's a militia world again and counts.",
    ],
  },
  {
    id: '2026-12-31-horrors-seen', date: '31 Dec 2026', title: 'Aurora Horrors can be seen again',
    items: [
      "FIXED: in the biggest battles, Dimension Aurora Horrors were fighting but often weren't shown in the replay. Only so many fighters and horrors can be drawn at once, and Inferno Horrors could take every place. Now every kind on every side gets a fair share.",
      "In battles with a huge number of horrors you still see only some of them, but all of them fight, as before.",
      "Replays saved before this update can't be fixed: the missing horrors were never recorded in them.",
    ],
  },
  {
    id: '2026-12-30-wings', date: '30 Dec 2026', title: 'Battles of millions of ships',
    items: [
      "The battle of 3.4 million ships that stopped the game now works. It used to take about 10 hours to work out; now it should take minutes.",
      "NEW: in battles of more than 150,000 ships, small ships of the same design fly and fight together as wings. Every ship is still there: each one shoots, can be destroyed on its own, and is in the replay.",
      "In these battles only the bigger ships show exact damage. Small ships in a wing are fine until the last few seconds before they are destroyed.",
      "Replays this big are a large download and need a computer with plenty of memory. They are too heavy for most phones.",
      "If a replay ever can't be saved, the battle's result still counts, so the battle no longer has to be fought again.",
      "Battles of 150,000 ships or fewer are unchanged.",
      "FIXED: if you were knocked out, everything on your Knocked out screen was crossed out. It now shows normally.",
    ],
  },
  {
    id: '2026-12-29-whole-battles', date: '29 Dec 2026', title: 'You can see the full battles: every ship fights',
    items: [
      "Battles are no longer fought smaller. However big it is, every ship you sent is there, fights, and is in the replay. (\"Fought at 1/49 size\" is gone: the same battle now has all 92,842 ships.)",
      "In these very big battles damage is worked out by sections of the hull instead of block by block, and guns fire in volleys, so they won't look or play out exactly like smaller ones. Wrecks drift but no longer block shots. Results are close to the old way, but not identical.",
      "Fleets far from the enemy fly in much faster, so a huge fleet reaches the fight in time.",
      "Replays of very big battles open just before the shooting starts, where it starts. Press Fit to see everything. Not every single shot is drawn when thousands of ships fire at once, but all of them count.",
      "Very big battles are also worked out much faster, so the game should fall behind less. Battles of normal size, and battles already fought, are unchanged.",
    ],
  },
  {
    id: '2026-12-28-fighters-spread', date: '28 Dec 2026', title: 'Fighters spread out, and flak is quicker to work out',
    items: [
      "Fighters no longer fly stacked on top of each other. They steer away from crowded spots, so a swarm looks like a swarm. Their speed, guns and health are unchanged.",
      "Battles with lots of flak against big ships are worked out faster. Flak hits exactly the same blocks for exactly the same damage as before.",
      "Both came from an idea by Alex. Thanks, Alex! Battles already fought are unchanged.",
    ],
  },
  {
    id: '2026-12-28-nearest-war', date: '28 Dec 2026', title: 'Admirals fight closer to home',
    items: [
      "Admirals no longer cross half the galaxy for a fight. Left to decide for themselves, they look for battles within about 8 hours' flight, and only go further when every enemy is far away.",
      "An admiral you've ordered to attack a world no longer drops that order to defend an ally's world further away than the one you sent them to.",
      "They still help allies nearby, and still come back from any distance to defend your own shipyard worlds.",
      "Fleets already in flight finish the lane they're on, then decide again.",
    ],
  },
  {
    id: '2026-12-28-auto-all-worlds', date: '28 Dec 2026', title: 'Auto build on all your worlds, and the old Commonwealth is back',
    items: [
      "NEW: auto build can keep a design on every world you hold: \"2 of this shipyard on all my worlds\", say. Press Auto build, then Shipyards on all worlds (merchant shipyards and defences work too), type how many each world should have, and press Auto next to the design. Leave the number blank for no limit.",
      "Worlds you take later are included by themselves. The world with the fewest gets the next one. If a world has its own auto-build of the same design, it follows that one instead.",
      "You can also tick On all my worlds in any Build window with Auto build ticked.",
      "The Commonwealth is back to how it was before this morning, as you all asked: each admiral gets +5% ship damage, ship health and income for every species living on their home world. This replaces the +60% tax for each species.",
    ],
  },
  {
    id: '2026-12-28-round-up', date: '28 Dec 2026', title: 'Battles fought smaller: fewer one-off defences and giants left out',
    items: [
      "When a battle is too big and is fought smaller (\"fought at 1/3 size\"), a design you only had one or two of could be left out completely. Now one of it is sent whenever the rest of that side can make room for it, defences first.",
      "To keep the fight fair, that side sends a few less of its other ships, so each side's fleet is still worth the right share of its real credits.",
      "In the very biggest battles (1/50 size, say) a giant defence can be worth more than the whole side is allowed to send. Those can still be left out, and share the fate of the rest of their side.",
      "Battles fought at full size are unchanged, and so are battles already fought.",
    ],
  },
  {
    id: '2026-12-28-horrors-and-worlds', date: '28 Dec 2026', title: 'Leftover horrors no longer stop you taking a world',
    items: [
      "If your fleet beats the defenders and still holds the field when the battle ends, you take the world, even if some of the horrors let loose in that battle are still alive. They fade back where they came from. Before, a single horror left meant nobody could take the world.",
      "The battle still goes on until every horror is destroyed or the 15-minute limit is reached, and horrors that destroy every fleet still take the world for themselves.",
      "Worlds already held by horrors work as before: destroy every one of them to take the world.",
      "Fixed: a Doomsday Rift Engine or horror pod that burst in the last few seconds of a battle already won could still let horrors through. Once a battle is decided, no more come through.",
    ],
  },
  {
    id: '2026-12-28-commonwealth-income', date: '28 Dec 2026', title: 'Commonwealth: income instead of stronger fleets, and fleet values in battle reports',
    items: [
      "Governments no longer make fleets stronger. The Commonwealth's admirals lose their bonus to ship damage and ship health for each species. Bonuses from admiral levels and strategic worlds are unchanged.",
      "Instead, the Commonwealth's income bonus is twelve times bigger: each admiral's home world pays +60% tax for every species living there (was +5%). Two species: +120%. Three: +180%.",
      "Battle reports in the Combat log now show what each side's fleet was worth in credits at the start, next to what it lost. Battles already fought show it too. Battles with three or more players also show the credits each one lost.",
    ],
  },
  {
    id: '2026-12-28-sim-defences', date: '28 Dec 2026', title: 'Battle simulator: your new defences show up',
    items: [
      "Fixed: in a game with lots of ship designs, defences fell off the end of the Battle simulator's list and only showed if you typed their name. They are now always listed, on side 2 (the defending side).",
      "NEW: All / Ships / Defences buttons above side 2's list. Press Defences to see only defences.",
      "Your own designs come first in the list, newest at the top.",
      "Saved defences with no guns (a wall, a shield) can now be picked too. Saved designs that aren't finished are named under the list, so you know why they can't be picked.",
    ],
  },
  {
    id: '2026-12-27-take-up-arms', date: '27 Dec 2026', title: 'Liberation Front: one rising a world every 12 hours',
    items: [
      "Liberation Front: after your species rises up against a world's owner, it can't rise up on that same world again for 12 hours. The button there is greyed out and shows how long is left. Other worlds are not affected.",
      "Taking up arms on your own worlds and your allies' (the ships join the garrison) is unchanged: as often as you like.",
    ],
  },
  {
    id: '2026-12-27-faster-giants', date: '27 Dec 2026', title: 'The biggest battles are worked out about twice as fast',
    items: [
      "The server now works out battles full of giant ships, Doomsday Rift Engines, horrors and swarms of fighters about twice as fast, so the game falls behind far less after one. Nothing was cut to do it: the same ships, the same numbers of everything, the same rules.",
      "Battles look and play as before (fighters on their way somewhere now pick their heading three times a second instead of ten, turning just as fast: you should not be able to tell). Ordinary battles are worked out as fast as they were.",
      "A battle with thousands of giant ships no longer runs the server out of memory: ships share what they have in common until they are damaged. The battle itself is the same.",
      "A battle too big for the server to work out is now fought smaller: every side sends the same share of its ships (1 in 2, say), and what happens to them is multiplied back up to the real fleets. Only the very biggest battles, and by as little as it takes. The battle list and the replay say so: \"fought at 1/2 size\".",
      "A battle too big to record whole (far bigger than any so far) is still fought to the end and counts as usual, but its replay stops part way and says so at the top: \"the replay stops at 2:10. The battle went on to 15:00.\"",
    ],
  },
  {
    id: '2026-12-26-rifts-stop', date: '26 Dec 2026', title: 'Rift engines stop once the enemy has run',
    items: [
      "Fixed: Doomsday Rift Engines kept opening rifts on the last fleeing ships of a beaten fleet, and every rift let more horrors through. One battle got over 12,000 horrors this way and held the game up for a long time. Rifts now only open on enemies that are still fighting.",
      "The server works out battles with giant ships and lots of wreckage much faster. Results are the same.",
    ],
  },
  {
    id: '2026-12-26-fight-on', date: '26 Dec 2026', title: 'Ships fight until they are destroyed',
    items: [
      "A ship that loses all its guns no longer runs away. It stays in the battle, flies in close and draws fire until it's destroyed.",
      "A ship without guns that is still flying when the battle ends is no longer counted as lost. It also still counts for holding the world.",
      "Ships aim at enemies that can still shoot first, and finish off the ones without guns after that.",
      "An admiral's ship stays too when its guns are gone, and teleports out just before it would be destroyed.",
      "A fleet that is badly beaten (under a fifth of its value left, and outgunned two to one) still breaks and runs, as before. Merchant ships without guns still run from pirates, and pirates break off once none of them has a gun left.",
    ],
  },
  {
    id: '2026-12-26-horror-ships', date: '26 Dec 2026', title: 'Ships with only horrors no longer run away',
    items: [
      "Dimension Aurora, Inferno and Umbra Horror units now count as weapons. A ship with no guns but one of these units used to count as disarmed: it ran from the enemy, and was written off after the battle even without a scratch.",
      "These ships now hang back about 540 blocks from the enemy while their horrors fight, as if they had a very long-ranged gun. That goes for Front line, Artillery and Skirmisher. On Charge, Flanker or Raider they still fly in.",
      "A ship stays in the fight as long as one of its units is whole, even if the horror itself has been destroyed. Break the unit and the ship is disarmed, so keep it well armoured.",
      "The enemy now treats these ships as real targets too, so keep some warships in front of them.",
      "Ships with only horror units can now be picked in the Battle simulator.",
    ],
  },
  {
    id: '2026-12-26-battle-pause', date: '26 Dec 2026', title: 'If a battle crashes the server, the game pauses',
    items: [
      "If a battle ever crashes the server twice, the game now pauses just before that battle instead of getting stuck. A message on the map says which battle it is and that a fix is being worked on.",
      "Time stops for everyone while it's paused, so nobody loses anything. The game carries on from the same moment once it's fixed, and the battle is then fought as normal.",
      "You can still look around and give orders while it's paused, as long as they don't change that battle.",
    ],
  },
  {
    id: '2026-12-26-select-tool', date: '26 Dec 2026', title: 'Designers: select, copy, paste, rotate, flip, and a second mirror',
    items: [
      "New Select tool in the ship, defence and merchant ship designers: drag a box around blocks to pick them up, then drag them where you want them. Guns and other units bigger than one block are always picked up whole.",
      "Duplicate makes a copy beside the original. Move it and press Duplicate again, and the next copy lands the same distance further on: a quick way to make a row of guns or a long hull.",
      "Rotate turns the blocks a quarter turn; the two Flip buttons turn them over front to back or top to bottom. There are also Cut, Delete and Select all.",
      "Copy keeps the blocks when you open another design, so you can Paste an engine block or a gun battery from one ship into the next.",
      "Nothing on your ship changes until you press Place (or click outside the blocks). Cancel puts everything back, and one Undo takes back a whole move.",
      "Mirror now has a second button, Mirror ↔, which copies what you build from front to back. Mirror ↕ is the one you know. Turn on both and everything is built four times.",
      "On a computer: Ctrl+C, X, V and D, Shift+R to rotate, Shift+H and Shift+V to flip, arrow keys to nudge, Enter to place, Esc to cancel. On a phone the buttons appear under the grid.",
      "Fixed: choosing the Hand tool while a big unit such as a plasma cannon was picked jumped straight back to the Pencil.",
    ],
  },
  {
    id: '2026-12-26-saved-designs', date: '26 Dec 2026', title: 'Your saved designs are kept on the server',
    items: [
      "Saving a design could fail once you had a few giant hulls saved: the browser's small storage was full. That limit is gone.",
      "Your saved designs are now kept on the game server as well as in your browser, so your Library is the same on every device you log in from. The designs already in this browser are handed in by themselves the next time you open the game.",
      "Saving now tells you where the design went. If your browser can't keep a copy (a private window, or a device with no room left), it is saved on the game server anyway and is there whenever you log in.",
      "Deleting a saved design deletes it everywhere. Only you can see your saved designs.",
    ],
  },
  {
    id: '2026-12-26-huge-replays', date: '26 Dec 2026', title: 'Replays of enormous battles open again',
    items: [
      "The replay of a battle with tens of thousands of ships (28,597 at Hesennar) wouldn't open: the page ran out of memory and closed. It now opens in a few seconds.",
      "Replays look exactly as before. Every other replay opens a little faster and uses less memory too.",
    ],
  },
  {
    id: '2026-12-26-faster-battles', date: '26 Dec 2026', title: 'Big battles work out much faster',
    items: [
      "Battles fought among a side's own defences were taking far too long to work out, and the galaxy fell more than an hour behind. A real one from this game (5,492 ships among 30 giant defences) now works out about four times faster in its opening, and far more than that once the fighting starts.",
      "Nothing about how battles play has changed: the same battle gives exactly the same result, shot for shot.",
      "Very large fleets also take their starting places much faster, so the galaxy no longer stops for a minute at a time while a huge battle is being set up.",
    ],
  },
  {
    id: '2026-12-25-vassals', date: '25 Dec 2026', title: 'New: vassals, a way to win a war without knocking a friend out',
    items: [
      "In Diplomacy you can now ask another player to become your vassal, or offer to become theirs. The other player has to accept. Whoever becomes the vassal first reads what will happen and types \"understood\", because a vassal can't undo it.",
      "A vassal keeps the worlds, ships, admirals and credits they have. A vassal is only free again if their lord is knocked out of the game or declares war on them.",
      "Lord and vassal are allies, and if the lord's side wins the galaxy, the vassal shares the win.",
      "A vassal follows their lord's diplomacy. The lord's allies, trading partners and enemies become theirs straight away, without anyone else having to agree, and change whenever the lord's do. To make peace with a vassal, talk to their lord.",
      "Every world a vassal takes belongs to their lord, even one of the vassal's own old worlds won back. The vassal's ships can stay there as an ally's.",
      "A vassal can't send pirates against their lord or their lord's allies (fleets already sent are called off), can't send credits to their lord's enemies, and can't purge a species if that would start a war.",
      "A lord can have as many vassals as will accept. If a lord becomes someone's vassal, their own vassals go to the new lord too. Bots can't be vassals.",
    ],
  },
  {
    id: '2026-12-25-liberation-wording', date: '25 Dec 2026', title: 'Liberation Front: clearer explanation',
    items: [
      "The Liberation Front's description ended with \"Never declares war\", which sounded like its players couldn't go to war. They can, like everyone else, from the Diplomacy window.",
      "What it meant: when your species takes up arms on an ally's world, that doesn't start a war with your ally. The government card and the tutorial now say so. Only the words changed, not the rules.",
    ],
  },
  {
    id: '2026-12-25-find-loose-blocks', date: '25 Dec 2026', title: "Designers: find the block that isn't joined to your ship",
    items: [
      "If blocks aren't joined to your ship, or a unit is broken or touching another of its kind, a red bar now shows at the top of the grid. Show me moves the view straight to the problem; press it again for the next one.",
      "Remove takes off every block that isn't joined to the ship in one go. Undo brings them back.",
      "Red rings mark these blocks when you're zoomed out, the overview in the corner shows them as red dots, and a red arrow points to the nearest one when none is in view.",
      "Works in every designer: ships, defences, merchant ships and admirals' ships, on computers and phones. The rules haven't changed: blocks still have to join edge to edge, not just at a corner.",
    ],
  },
  {
    id: '2026-12-25-admiral-designs', date: '25 Dec 2026', title: 'New: Admiral designs, a ship ready for every level',
    items: [
      "A new Admiral designs button at the top of the screen (in the Menu on a phone) shows the ship your admirals get at each level, from level 1 up to two levels past your best admiral. Change any of them there. It's free.",
      "Design ahead: when an admiral reaches a level that has a design, they switch to it by themselves, so they no longer fly an old, smaller ship until you log in and redesign it.",
      "Setting a design for a level also changes your admirals already at that level, from their next battle. A ship you redesigned by hand for one admiral stays until that admiral reaches a level with a design.",
      "A design for a level still to come stays private: other players don't see it in their designer or battle simulator until one of your admirals flies it.",
    ],
  },
  {
    id: '2026-12-25-build-limits', date: '25 Dec 2026', title: 'Auto build: up to 1,000,000 at a time',
    items: [
      "Auto build used to stop at 100 of each thing every 10 minutes (shipyards, merchant shipyards, cloning vats, and domes on one world). It can now build up to 1,000,000 every 10 minutes, so your credits are the real limit.",
      "Orders you place by hand go up to 1,000,000 too: shipyards, merchant shipyards, defences, domes, cloning vats and pirate ships. So do auto build targets and empty places to keep.",
      "Shipyards and merchant shipyards of the same design on one world are now kept as one stack, so thousands of them no longer make the game slower to load. They cost, build and earn exactly the same. Open a stack to change just one of them with Edit one; Edit all still changes the lot.",
      "Careful: an auto build with no limit can now spend everything you have in one go. To hold some back, type an amount in \"Never spend my last\" in the Auto build window.",
    ],
  },
  {
    id: '2026-12-25-horrors-carried-off', date: '25 Dec 2026', title: 'Fix: horrors no longer get carried off the map by wrecks',
    items: [
      "Fixed: a horror caught in a hollow of a big flying wreck could be carried right off the map, faster than any ship can fly. Nobody could catch it, so the battle ran to its 15-minute limit and a winning attacker was beaten off. This happened to Leigh at World Forge.",
      "A horror that a wreck has carried along for 10 seconds now tears its way out just behind the wreck, with the same flash as when it arrives, and goes back to the fight. This goes for every kind of horror.",
      "The rule itself hasn't changed: an attacker still has to destroy every horror to take a world.",
    ],
  },
  {
    id: '2026-12-24-slowest-ship', date: '24 Dec 2026', title: "Fleets: ship speeds, and which ship is the slowest",
    items: [
      "A fleet flies at the speed of its slowest ship, the admiral's ship included. Select a fleet on the map: its list of ships now shows every design's speed and marks the slowest, and a new Slowest ship line says how fast the fleet would fly without it.",
      "The Slowest ship line is also on an admiral at a world, and on each of your admirals in Fleet and admirals.",
      "Fixed: a fleet's Speed was shown on a different scale from its ships' speeds (a fleet of ships with speed 33 said 11). It now uses the same numbers. Only what's shown has changed: fleets fly exactly as fast as before.",
    ],
  },
  {
    id: '2026-12-24-pirates-not-sailing', date: '24 Dec 2026', title: 'Pirates: see when no merchants are sailing',
    items: [
      "Fixed: a pirate fleet waiting at a world with no trade route, or a blocked one, still said the merchants would set off soon, but nothing ever came. The Pirates window now says that no merchants are sailing from there, and why.",
      "The list of merchants to rob marks those worlds 'not sailing now'. You can still send a fleet there: it waits, and attacks if the merchants start sailing again.",
    ],
  },
  {
    id: '2026-12-24-pirates-armed-first', date: '24 Dec 2026', title: 'Fix: pirates go for armed merchant ships first',
    items: [
      "Fixed: pirates could leave an armed merchant ship alone for a whole battle. Every pirate chased an unarmed merchant ship it could never catch (they were all at the same top speed), the 15 minutes ran out, and the one armed ship still there saved the whole cargo.",
      "Pirates now fight the armed merchant ships first. Unarmed merchant ships are only shot at when they're close. Once no armed merchant ship is left, pirates hunt the unarmed ones as before.",
      "Who gets the cargo hasn't changed: pirates holding the field take it unless an armed merchant ship is still fighting. So armed escorts still protect a trip, but they now have to win the fight.",
    ],
  },
  {
    id: '2026-12-23-pirates-go-back', date: '23 Dec 2026', title: 'Pirates: attack the same trade route again',
    items: [
      "New option for pirate fleets with Auto replenish on: tick 'If merchants beat it, attack the same trade route again once it's back at full strength' in the Pirates window. A beaten fleet is rebuilt and then sent after the same merchants by itself, also while you're away.",
      "It's off unless you tick it: a beaten fleet otherwise waits for your orders, as before. With it on, the fleet keeps going back and keeps spending your credits on new ships until you untick it or press Recall.",
      "It still rests 2 h 50 min after each battle, and it won't go back if the merchant shipyards are gone or the world has a new owner.",
    ],
  },
  {
    id: '2026-12-23-smaller-horror-bursts', date: '23 Dec 2026', title: 'Horror pods: smaller bursts',
    items: [
      "Horror pods did too much in big battles. A pod now bursts in 160 projectiles (was 240), and a horror that dies bursts in 80 (was 120). That is still more than before the bursts were doubled on 19 December.",
      "The horrors themselves haven't changed, and nor has the pod's price. Pods are still at their best when the enemy outvalues you.",
    ],
  },
  {
    id: '2026-12-23-won-elsewhere', date: '23 Dec 2026', title: 'Fix: winning fleets sent home as if beaten',
    items: [
      "Fixed: when two players who aren't allied beat the same enemy, only one of them gets the world. The other's fleet was treated as beaten and sent all the way home, even though it had won. It now flies to the nearest friendly world, and the admiral decides from there what to do next. Any orders you gave still stand.",
      "The admiral's Status says so too: Battle won, and who the world went to. The battle report says those ships won too and flew on.",
      "Who gets the world hasn't changed, and fleets that really lose still fall back home.",
    ],
  },
  {
    id: '2026-12-22-solid-walls', date: '22 Dec 2026', title: 'Solid fortress walls; fighters fly round their own fortress',
    items: [
      "Fixed: a crowd of ships packed against an Aegis fortress could squeeze one of them right through a wall, and it ended up shut inside the fortress. Walls are solid now: a ship pushed against a fortress or a giant ship slides along the wall and never comes out on the far side.",
      "Fixed: fighters launched from a big fortress circled at its corners instead of attacking. A fighter with its own side's fortress in the way now goes round it corner by corner and straight on to its target, and it finds the way in to enemies that have flown in between the fortress's arms.",
    ],
  },
  {
    id: '2026-12-22-horrors-left', date: '22 Dec 2026', title: 'Long-range ships keep their distance from horrors',
    items: [
      "Fixed: once only horrors were left to fight, long-range ships stopped fighting the way their stance says and flew straight into the middle of the horrors. Artillery, Skirmisher and Front line ships now go for the horror nearest to them and keep their stance's distance from it, just as they do against ships: Artillery holds there with its guns on it and backs off when pressed, Skirmishers turn and open the range.",
      "Charge ships, Flankers and Raiders fight horrors as before.",
    ],
  },
  {
    id: '2026-12-22-auto-replenish', date: '22 Dec 2026', title: 'Auto build: replenish pirate fleets',
    items: [
      "New: Auto build can keep a pirate fleet at full strength. In the Pirates window press Auto replenish on a fleet: the ships it has at that moment are its full strength, and the ships it loses are hired again whenever you have the credits, also while you're away.",
      "It takes turns with your other auto-builds, one ship a turn, and respects the credits you keep back. Hiring more ships into the fleet by hand raises its full strength; Set to what it has now lowers it; Stop replenishing ends it. As always, nobody is shown who hires pirates.",
      "A fleet that was beaten still comes back with no orders: the new ships wait until you send the fleet out again.",
    ],
  },
  {
    id: '2026-12-22-world-links', date: '22 Dec 2026', title: "Admirals' orders: click a world's name to go there",
    items: [
      "World names in an admiral's Orders, Status, Heading for and Doing now lines are now highlighted. Click (or tap) one, for example the world in 'Defend …', and the map goes straight to that world and selects it. It works on a world's Admiral section, on a fleet, and in the Fleet and admirals window.",
    ],
  },
  {
    id: '2026-12-22-auto-build', date: '22 Dec 2026', title: 'Auto build',
    items: [
      "New: Auto build. The game can now buy shipyards, merchant shipyards, defences, cloning vats and biosphere domes for you whenever you have the credits, also while you're away. Open it with the new Auto build button at the top (on a phone: Menu), or with Set up under Auto build on any of your worlds. It is off until you switch something on.",
      "Shipyards, merchant shipyards and defences: on one of your worlds press Build as usual and tick Auto build, type how many that world should have (blank for no limit) and pick the design. Defences that get destroyed are built again up to that number.",
      "Biosphere domes: choose how many places to keep empty on every world (0 builds a dome when a world is full). Citizens fill 1% of the empty places an hour, so more empty places means faster growth. Cloning vats: up to a number on every world; each goes to the world with the fewest vats that has empty housing. Any single world can have its own dome and vat setting, or none.",
      "How your credits are shared: domes come first. Everything else takes turns, one each, and your credits are saved up for whoever's turn it is, so a dear shipyard still gets built. Something that can't build for another reason (not researched yet, at its number) is passed over.",
      "You can set an amount of credits Auto build never touches. The Auto build window shows what it is saving for and what it bought last, and each auto-build has a Stop button. It looks every 10 minutes of game time, and at once when you change a setting.",
    ],
  },
  {
    id: '2026-12-22-cannon-flak-aim', date: '22 Dec 2026', title: 'Cannons and flak aim better',
    items: [
      "Fixed: cannons aimed far too far ahead of ships flying away from them or straight at them. They now work out where the ship will really be when the shell gets there, so more shells land on the ship they were fired at.",
      "Fixed: flak cannons firing at an Aegis fortress or another giant hull often burst in the empty space in its middle and hurt nothing. Flak now bursts beside a real part of the hull.",
    ],
  },
  {
    id: '2026-12-22-purist-send-away', date: '22 Dec 2026', title: 'Purist Regime: send a species away',
    items: [
      "The Purist Regime has a second way to get rid of citizens: send a species away in peace. On one of your worlds, open Citizens and choose 'Send the … away…', then pick a world of another player you're not at war with, from the list or with 'Choose on map'. All of that species on your world go.",
      "You can offer them to several worlds at once: the first player to accept gets them, and the other offers are cancelled.",
      "The other player has to accept: the offer shows in their Diplomacy window, and lapses after 24 hours if they don't answer. Once accepted the citizens arrive at once, even past the housing there. No rebels and no war.",
      "Militia worlds can't take them (nobody there could accept), and you can't send your own species away.",
    ],
  },
  {
    id: '2026-12-22-ordered-attacks-go-in', date: '22 Dec 2026', title: 'Attack orders: your admirals go in together',
    items: [
      "Order several admirals to attack the same world and every one of them now comes, including any that were flying home for new ships. They gather at the last friendly worlds on the way and attack together.",
      "Fixed: admirals ordered to attack a strongly held world could gather near it, wait there for hours and then fly home without attacking.",
      "Admirals still will not attack a world held too strongly for all of them together, and the status says so.",
    ],
  },
  {
    id: '2026-12-21-ships-turn-on-horrors', date: '21 Dec 2026', title: 'Ships turn on the horrors once the enemy runs',
    items: [
      "Fixed: when the enemy fleet broke and ran during a battle with horrors in it, your ships chased the last fleeing enemy ships right across the battlefield and left the horrors alone, so the horrors could take the world. Your ships now turn and fight the horrors instead (fleeing ships close by still get shot).",
    ],
  },
  {
    id: '2026-12-21-admirals-join-forces', date: '21 Dec 2026', title: 'Admirals join forces instead of flying home',
    items: [
      "An admiral too weak for a fight on its own now looks to your other admirals before it flies home for new ships. If enough of them with the same order could be there sooner than home and back would take, it moves up to the last friendly world on the way, waits for them, and they attack together. Admirals with no order do the same with each other.",
      "Its status says so: 'Following orders: getting ready', waiting for your other admirals.",
      "It waits no longer than home and back would have taken (a day at most when no ships are waiting at home), then collects its ships as before. An admiral ordered to Defend stays by its world instead.",
      "Attack orders: an admiral now counts your fleets already flying their last lane to the target. Before, once the first of a group set off the others stopped counting it and turned for home.",
      "On the way to a world you ordered attacked, a fleet now goes round a world it would lose at when there is another way, instead of flying into it.",
    ],
  },
  {
    id: '2026-12-21-horrors-shut-in', date: '21 Dec 2026', title: 'Horrors no longer get stuck inside fortresses',
    items: [
      "Fixed: a Dimension Aurora, Inferno or Umbra Horror whose unit was buried deep inside a giant ship or fortress (such as an Aegis) could come through into a sealed space inside it and stay stuck there all battle. It now comes through at the nearest open spot it can fly out from.",
      "Any horror that ends up shut inside a giant hull (for example, shoved in by a crowd of ships) tears back through to the nearest open space after 3 seconds, with its arrival flash.",
    ],
  },
  {
    id: '2026-12-21-defend-order-stays-close', date: '21 Dec 2026', title: 'Defend orders: admirals really stay close now',
    items: [
      "Fixed: an admiral ordered to Defend a world could still fly off to attack worlds a long way away, while its status said it was close enough to get back.",
      "An admiral's own Defend order now comes first. Before, an Attack order you gave any other admiral let every admiral of yours join that attack, even one told to defend.",
      "Enemy fleets now count together. Several smaller enemy fleets that could reach the defended world keep the admiral close, where before only one big fleet did.",
      "A siege at the defended world counts too: the admiral heads back for it, and only strikes elsewhere if it can be back before the battle starts.",
      "Defend still isn't 'sit there': with no enemy near, the admiral fights and captures close by, as before.",
    ],
  },
  {
    id: '2026-12-21-guns-inside-defences', date: '21 Dec 2026', title: 'Defences shoot enemies that get inside them',
    items: [
      "Fixed: a gun on a defence (or a ship) wouldn't shoot an enemy that had come in among its own blocks, such as one that came through a gap in a defence's wall or into a U-shaped hull, if one of its own blocks lay further on in that direction, even with nothing between the gun and the enemy.",
      "Now it fires whenever its line to the enemy is clear. Rockets and guns behind a barrier now shoot at enemies that come through the gap.",
      "Guns still never fire through their own blocks, and nothing else about aiming has changed.",
    ],
  },
  {
    id: '2026-12-21-gifts-in-chat', date: '21 Dec 2026', title: 'Credit gifts show in your private chat',
    items: [
      "When a player sends you credits, it now shows in your private chat with them (\"Sent you 5,000 cr\", in gold), and you get a pop-up saying who sent how much.",
      "Credits you send show there too, so you both have a record of them. Only the two of you can see it. Sending credits works just as before (Diplomacy → Send credits).",
    ],
  },
  {
    id: '2026-12-21-defend-order-sets-off', date: '21 Dec 2026', title: 'Defend orders: admirals no longer sit far from their post',
    items: [
      "Fixed: an admiral ordered to Defend a world could sit still a long way from it when the only way there ran through another of your worlds that an enemy fleet was heading for. Its status wrongly said it was building up its fleet.",
      "It now sets off for the world it was told to defend straight away, and its status says it is moving back within reach of that world.",
      "Nothing else about orders has changed: a fleet already in flight still finishes its lane first, and a fleet that would arrive after a battle has started still waits next door.",
    ],
  },
  {
    id: '2026-12-21-thruster-health', date: '21 Dec 2026', title: 'Thrusters are tougher',
    items: [
      "Every thruster block now has the same health as a gun block (300). Plain thrusters were 60, so ships stay on the move for much longer before they're left drifting.",
      "This goes for every size: mega thruster 300 a block (was 120), gigathruster 300 (was 360), terathruster 300 (was 1,080). Big thrusters are now easier to knock out than before, so they no longer soak up plasma shots.",
      "Prices, thrust and weight haven't changed. Ships you've already built get the new health straight away.",
    ],
  },
  {
    id: '2026-12-20-pirate-rest', date: '20 Dec 2026', title: 'Pirates rest 2 hours 50 minutes after each battle',
    items: [
      "After every battle a pirate fleet fights (robbing merchants or joining a battle), it now rests for 2 hours 50 minutes before it can fight again. Its card on the Pirates screen shows when it's ready.",
      "Merchants leave each world every 1.5 hours, so a fleet lying in wait on one trade route now robs every second departure there; the merchants in between get away. A battle that starts while it rests isn't offered, and anything else it was sent to while resting goes ahead without it.",
    ],
  },
  {
    id: '2026-12-20-pirates-militia-removed', date: '20 Dec 2026', title: 'Pirates can no longer fight for the militia',
    items: [
      "Pirates can no longer join a battle on the militia's side: Join battle only offers players again. Any pirate fleet that was waiting to fight for the militia has been sent back to your Pirates screen with no orders, with all its ships.",
    ],
  },
  {
    id: '2026-12-20-merchant-edit-all', date: '20 Dec 2026', title: 'Merchant shipyards: grouped, with Edit all; leaderboard shipyards by value',
    items: [
      "Leaderboards: the Shipyards column now shows (and sorts by) what each player's shipyards cost, with how many they have in brackets after it. It used to be the other way round.",
      "Merchant shipyards that make the same ship are now grouped into one folding box in a world's Trade section, just like shipyards. Folded it's one line with how many there are; press the name to open it and see each one with its own Edit.",
      "Edit all on the group changes every one of those merchant shipyards to another merchant ship at once. You pay the difference for each if the new ship is dearer and get nothing back if it's cheaper, and the next merchants to set off are the new ship.",
    ],
  },
  {
    id: '2026-12-20-pirates-militia', date: '20 Dec 2026', title: 'Pirates can fight for the militia',
    items: [
      "On the Pirates screen, Join battle can now send a pirate fleet to fight for the militia: pick an upcoming battle at a militia world and choose \"fight for the militia\". Your pirates fight beside the militia against every player attacking it, and come back afterwards with whatever survives.",
      "As always, pirates never take or keep a world themselves and earn nothing for what they destroy: if they beat the attackers, the world stays with the militia. Nobody is shown who sent them.",
    ],
  },
  {
    id: '2026-12-19-long-routes', date: '19 Dec 2026', title: 'Fix: long trade routes would not save',
    items: [
      "Trade routes with more than 50 stops can now be saved. Save route used to refuse them with \"No such route.\" A route can now go through every world in the galaxy you're allowed to trade at.",
    ],
  },
  {
    id: '2026-12-19-merchant-jump', date: '19 Dec 2026', title: 'Fix: merchant ships jumping away after the pirates were beaten',
    items: [
      "An unarmed merchant ship no longer jumps away (with the teleport flash) once every pirate in the battle is destroyed or has lost its guns. With nothing left to run from, it now just stays. Battle results don't change: your merchants keep their cargo either way.",
    ],
  },
  {
    id: '2026-12-19-economy-rates', date: '19 Dec 2026', title: 'Economy: tax and royalties an hour',
    items: [
      "The Economy screen now shows your tax and your royalties an hour as boxes of their own, next to Income now.",
      "Leaderboards: the Income column's tip now says what it counts: credits per hour from income and royalties.",
    ],
  },
  {
    id: '2026-12-19-test-battle-search', date: '19 Dec 2026', title: 'Designer test battles: search boxes and several enemies',
    items: [
      "Test battle can now fight several different enemies at once: press + Add an enemy under the Enemy box and pick another design (or a mixed fleet). Each enemy gets an equal share of the enemy fleet's value, and the result shows how each one did.",
      "Test battle in the Ship and Defence Designers now has a search box above the Enemy list and above each design you add to your side. Type part of a name (like \"gob\" for Goblin), a player's name or a hull class and the list narrows to the matches, with the best one picked for you. Clear the box to see the whole list again.",
    ],
  },
  {
    id: '2026-12-19-admiral-status', date: '19 Dec 2026', title: 'Admirals: see whether your order is being followed, and why not',
    items: [
      "Every admiral now has a Status line under its order, with the reason in a sentence. You'll find it on the admiral's world, on its fleet, and in Fleet and admirals.",
      "Admirals on Independent command have it too: Deciding for itself, with where the admiral is heading and why (for example \"Heading for Rhoavex II to engage the enemy there\"), or what is holding it (In a siege, Falling back, Waiting for ships). It takes the place of the old Heading for line, and a fleet's own panel now shows it as well.",
      "Following orders (green), or Following orders: getting ready (blue) when the admiral is collecting ships at home or building up the fleet first because the world you sent it to is held too strongly.",
      "Not following orders for now (amber) is only shown when the admiral has chosen to do something else first: defending shipyards under attack, staying to fight an enemy fleet heading its way, or fighting somewhere else until the fleet is strong enough for your target.",
      "When the admiral has no choice, the Status names what is holding it instead: In a siege (nobody leaves a world under siege), Already in flight (a fleet can't turn round between worlds, so an order starts at its next stop), Falling back (it lost a battle and needs new ships), Enemy arriving, No ships left.",
      "The Admiral section of a world (which starts folded) and the Your admirals list now show the same in a few words next to an admiral that isn't simply doing as told.",
      "When you give an order, the message that pops up says straight away if the admiral can't act on it yet, and why. Long messages now stay on screen long enough to read.",
      "Come home shows as its own order, with the order the admiral goes back to afterwards. \"Where\" is now called \"Doing now\".",
    ],
  },
  {
    id: '2026-12-19-pod-bursts-hit-fighters', date: '19 Dec 2026', title: 'Horror pods: twice the burst; pod and Rift Engine bursts now hit fighters',
    items: [
      "Horror pods: their bursts were underwhelming for something meant to be a destructive suicide unit that wrecks your own ships as well as the enemy's. A pod now bursts in twice as many projectiles (240, was 120), and a horror bursts in 120 when it dies (was 60). Each projectile does the same damage as before, the same as a Rift Engine's (Rift Engines are unchanged).",
      "Fixed: the green projectiles from a horror pod's burst, a horror's death and a Doomsday Interdimensional Rift Engine flew straight through fighters without harming them. Each one now explodes on the first fighter in its way, whoever it belongs to (your own included), hurting every fighter and ship close by. Horrors are still immune.",
    ],
  },
  {
    id: '2026-12-19-purist-wording', date: '19 Dec 2026', title: 'Purist Regime: clearer description of purging',
    items: [
      "Purist Regime: the Government screen, the tutorial and the world panel now say it plainly: you can purge any species but your own from any of your worlds, as often as you like. Nothing about the rules changed; the old text just made it sound like a one-time choice.",
    ],
  },
  {
    id: '2026-12-18-admirals-back-and-forth', date: '18 Dec 2026', title: 'Admirals: fleets heading home stop to defend, and no more flying back and forth',
    items: [
      "Galaxy map: a fleet that is retreating (or has been called home) now flies a small white flag, so you can tell at a glance which fleets are falling back. The map key shows it too.",
      "Fixed: a fleet on its way home (beaten in a battle, or called with Come home) flew straight on through one of its own worlds even while an enemy was besieging it. It now lands there and fights: nobody leaves a world under siege. After the battle the admiral carries on home. The events list says when a fleet stops like this.",
      "Admirals now reckon with enemy fleets that are flying home: such a fleet will be at its home world when it lands, and will stop to fight at any of its own worlds that is attacked on its way.",
      "Fixed: admirals flying back and forth between two worlds without doing anything. An admiral who has just arrived from a world no longer turns straight back to it, unless shipyards need defending there, a battle there is already certain, or there is nothing else to do.",
      "Fixed: an admiral ordered to Fight a player who was too weak for anything of theirs waited where they stood, sometimes for more than a day, while the ships built at home piled up. They now go home and collect those ships, as with every other order.",
      "An admiral with an Attack order who has turned for home to collect ships now finishes the trip instead of turning round again halfway.",
    ],
  },
  {
    id: '2026-12-18-trade-highlight', date: '18 Dec 2026', title: 'Trade: light up one route; merchant ships in Start from',
    items: [
      "Trade screen: click a route in the list (or its home world on the map) and that route glows bright red on the map, drawn on top of the others, so you can tell your routes apart. Click it again to switch it off.",
      "Ship and merchant ship designers: Start from now lists the ships your shipyards build (Your shipyards) and the ships your merchant shipyards make (Your merchant shipyards), so you can turn a warship into a merchant ship, or the other way round.",
    ],
  },
  {
    id: '2026-12-18-siege-hold', date: '18 Dec 2026', title: 'Fixed: admirals slipping away from a siege',
    items: [
      "Fixed: an admiral could slip away from a world under siege, for example when called home with Come home, or when heading home after losing their ships. Once a siege starts at a world, any admiral or ship there with an enemy in that siege now stays until its battle is over. Ships with no enemy there are still free to go.",
      "A Come home order given during a siege isn't lost: the admiral sets off for home as soon as the battle is over.",
      "The world panel and Fleet and admirals now say when your ships are held by a siege.",
    ],
  },
  {
    id: '2026-12-18-population', date: '18 Dec 2026', title: 'Species and population: every world\'s housing in one list',
    items: [
      "The Species button is now Species and population. Its window lists every world you hold: citizens, housing, how fast it's growing, and how many domes and cloning vats it has.",
      "Full worlds are shown first in red, nearly full ones in amber, so you can see at a glance where more housing is needed.",
      "Build biosphere domes and cloning vats right from the list: set how many each button builds, then press +dome or +vat on any world. Tap a world's name to jump to it on the map.",
    ],
  },
  {
    id: '2026-12-18-running-merchants', date: '18 Dec 2026', title: 'Pirates: running away no longer saves the cargo; stalled battles last longer',
    items: [
      "Fixed: an unarmed merchant ship that outran the pirates until the battle ended kept its cargo and sailed on. Now, if the pirates still hold the field and none of your armed merchant ships are left fighting, the pirates win and take the trip's loot, even from ships that got away.",
      "Running still helps: if your armed merchant ships beat the pirates, or are still fighting when time runs out, the ships that ran sail on with their cargo.",
      "All battles: a battle where nobody is doing damage or closing in now ends after 60 seconds instead of 20, so a chase has longer to play out.",
    ],
  },
  {
    id: '2026-12-18-empty-merchants', date: '18 Dec 2026', title: 'Merchant ships no longer need cargo',
    items: [
      "Merchant ships can now be built with no cargo holds or cloning vats at all. Any of your ship designs can go in a merchant shipyard, guns and all.",
      "An empty merchant fleet earns nothing on its trips, but it sails like any other, so pirates who ambush a well-armed one may find they've sprung a trap.",
    ],
  },
  {
    id: '2026-12-18-space-snake', date: '18 Dec 2026', title: 'Chat: the space snake emoji',
    items: [
      "New in chat: the space snake, a snake in a space helmet. Tap the snake button next to Send to add it to your message, or type :spacesnake:.",
      "Send it on its own and it shows big.",
    ],
  },
  {
    id: '2026-12-18-admiral-stances', date: '18 Dec 2026', title: 'Fleet and admirals: command every admiral from one list',
    items: [
      "Every admiral's ship can now have its own stance (Front line, Artillery, Skirmisher, Charge, Flanker or Raider) and start position (Front, Middle, Back or a flank). Set them in Fleet and admirals at the top of the screen, under your designs, or on the admiral's own panel.",
      "Fleet stances is now called Fleet and admirals. It lists every admiral with where they are, their orders and where they're heading, and you can give orders there: Independent command, Attack, Defend, Come home or Fight a player. Attack and Defend close the list so you can pick the world on the map, then it opens again where you were.",
      "All admirals' ships, in Fleet and admirals, sets the stance of every one at once.",
      "It works for ready-made ships too, and stays with the admiral when they level up. Redesigning an admiral's ship uses the stance and start position you pick in the designer.",
      "A change counts from the admiral's next battle. Nothing changes until you pick something.",
    ],
  },
  {
    id: '2026-12-17-swing', date: '17 Dec 2026', title: 'Turning now has acceleration',
    items: [
      "Added acceleration to turning: a ship now builds up to its turn rate instead of turning at full rate the instant it starts, and slows its turn the same way.",
      "Turn rate matters more now. The slower a ship's turn rate, the longer it takes to get going: a 300°/s ship still does a quarter turn in half a second, a 40°/s ship takes about 6 seconds and a 20°/s ship about 13. Nimble ships clearly out-turn heavy ones, which are easier to get behind and slower to bring their guns round.",
      "The ship designer shows a new number, Quarter turn, under Turn rate. To make a ship handle better, raise its turn rate: thrusters further from the middle, or a lighter, more compact hull.",
      "Unchanged: turn rates themselves, and a ship that gets shot up still gets lighter and turns faster.",
    ],
  },
  {
    id: '2026-12-17-chat-keyboard', date: '17 Dec 2026', title: 'Chat fits above the phone keyboard',
    items: [
      "Fixed: on some phones the keyboard covered part of the box you type in, and on others the chat stopped short of the keyboard.",
    ],
  },
  {
    id: '2026-12-17-chat', date: '17 Dec 2026', title: 'Chat',
    items: [
      "New Chat button: talk to everyone at once, or privately to any one player. Only the two of you can read a private chat.",
      "A number on the Chat button shows how many messages you haven't read, and new ones pop up on screen while you play. Messages wait for you until you log in.",
      "On a computer the chat sits over the map, so you can keep playing with it open. On a phone it's in the Menu and fills the screen.",
      "Links in messages can be clicked: paste one from a battle's Share button to show everyone the replay.",
    ],
  },
  {
    id: '2026-12-17-designer-messages', date: '17 Dec 2026', title: 'Messages show in the ship designer',
    items: [
      "Fixed: messages were hidden behind the ship designer, so pressing Use as admiral's ship (or Build shipyard) could seem to do nothing. You now see why on top of the designer, for example when the admiral's battle is being worked out right now: try again when it's over.",
      "The bar that asks you to refresh after an update now shows on top of the designer too. Press Save first to keep your design.",
    ],
  },
  {
    id: '2026-12-17-tolls-on-top', date: '17 Dec 2026', title: 'Tolls no longer cost you anything',
    items: [
      "Tolls no longer come out of your trade income. A trip through another player's worlds now pays you its full amount, and that player still earns their 5% toll for each of their worlds on the route, as extra money on top. Trips already out are paid in full too. Calling at your allies' and trading partners' worlds is now pure gain for both of you.",
      "The trade route planner no longer shows an hourly rate: it shows what each trip pays you, and what tolls the other players earn.",
    ],
  },
  {
    id: '2026-12-17-lighter-frame-armour', date: '17 Dec 2026', title: 'Lighter frame and armour',
    items: [
      "Frame and armour weigh less. Heavy armour is the same. Frame: 0.44 (was 1). Armour: 1.33 (was 2). Heavy armour: 4.",
    ],
  },
  {
    id: '2026-12-16-admiral-ship-credits', date: '16 Dec 2026', title: 'Fleet credits include the admiral\'s ship',
    items: [
      "Fixed: the credits and ship count shown for a fleet left out the admiral's own ship (worth up to 10,000 cr at level 1). It is now counted everywhere a fleet's strength is shown: the Battle here box, fleets and worlds on the map, the admiral panel (new Whole fleet line), and Force value on the leaderboard. Only the numbers shown change: the admiral's ship was always in the battle.",
    ],
  },
  {
    id: '2026-12-16-attack-order-waits', date: '16 Dec 2026', title: 'Attack orders: the admiral waits for the strength',
    items: [
      "Fixed: an admiral ordered to attack a world that was held too strongly for the fleet set off at once anyway, into a battle it could not win. Now the order stands and the admiral goes as soon as the fleet has the strength, as the admiral panel has always said (\"it is held too strongly for this fleet for now\"). Fleets already on their way are not called back.",
    ],
  },
  {
    id: '2026-12-16-choose-domes-vats', date: '16 Dec 2026', title: 'Choose how many domes and vats to build',
    items: [
      "Biosphere domes and cloning vats each have a number box now: open Citizens on one of your worlds, type how many you want (up to 100 at a time) and press Build. The button shows the total price before you buy, and counts any free cloning vats your pirates robbed. Prices haven't changed.",
    ],
  },
  {
    id: '2026-12-16-safe-haven', date: '16 Dec 2026', title: 'The Commonwealth: a safe haven',
    items: [
      "Commonwealth admirals now get +5% ship damage, ship health and income for every species living on their home world. The first one used to give nothing.",
      "New Commonwealth ability, safe haven: when you lose a world, 10% of every species there flees to your nearest world, even if its housing is full. New species make an admiral based there stronger, so an enemy taking your worlds faces tougher fleets. The Citizens section of each of your worlds shows where its people would go.",
    ],
  },
  {
    // Version 3.0: one entry for everything up to the friends' game starting. Finished (owner, 15 Dec 2026: 3.0 is live
    // with players): later changes get their own dated entries above this one.
    id: '2026-v3', date: '6 Dec 2026', title: 'Version 3.0',
    items: [
      "Galaxy: bigger games: up to 18 players, and new galaxies have about 15 worlds per player (was 7). Strategic worlds (coloured ◆ on the map) lie between the home worlds; the admiral raised on one keeps its bonus for good: Precursor forge +10% ship damage, Ancient drydock +10% ship health, Imperial mint +20% income.",
      "Galaxy: new galaxies give everyone an even start. Each player has their own region with the same number of worlds, the same income and 3 hyperlanes from the home world, and every home world is at least 6 hyperlanes from any other (it used to be 2 or 3). The middle of the galaxy is a shared core that belongs to nobody and is 4 hyperlanes from every home world.",
      "Galaxy: ships move one and a half times as fast as in version 2, in battle and on the map.",
      "Galaxy: the server fights battles at different worlds at the same time and saves big replays in the background, so the galaxy no longer stalls or freezes after a huge battle, and orders go through while a battle is being worked out (except ones that would change that battle). When the galaxy is behind, a yellow \"Catching up\" note says by how much.",
      "Admirals: every world with a shipyard has an admiral, who leads every ship built there as one fleet (ships built while they're away wait at home) and commands a special ship of their own: free, worth up to 10,000 cr, and yours to redesign. Fewer, bigger fleets on the map. Give orders at the admiral's world, the world the fleet waits at, or on the fleet, and select any of them to see where it's heading and why. You can rename your admiral.",
      "Admirals: they think for themselves. They learn from every battle how well each design really fights, go after fleets they can beat, cut off raiders, capture undefended worlds, team up on big targets, and build up at home rather than throw a fleet away. They never stray further than they can get back from to defend their shipyards, and drop everything when a shipyard world is attacked. Outer worlds fall first; an attack on a world with most of a player's shipyards is prepared first (the fleet sets off within 12 hours). You don't need to be online to fight well.",
      "Admirals: orders. Attack a world (still defends your shipyards first, and fights elsewhere with help from nearby admirals until strong enough), Defend a world (fights nearby but always gets back in time), Fight a player and Come home. With no orders they're on Independent command.",
      "Admirals: an admiral never dies: their ship teleports out of the battle just before it would be destroyed, and a beaten fleet falls back home, collects new ships and sets off again. A fleet is gone only if its home world falls and it's then beaten; retake the world and build a shipyard to bring the admiral back.",
      "Admirals: they level up as their fleet destroys ships (200,000 cr for level 2, then 400,000 more for level 3, and so on). Each level doubles what their ship can be worth and gives +5% ship damage and health to their own fleet in their battles, and +5% income to their world (level 4: +15%). Use this ship as the default design for level N makes one of your designs the ship for admirals of that level; ships you redesigned by hand stay as they are.",
      "Battles: fleets no longer stand in two walls. Front line ships (and short-ranged Artillery) fight on the move: they fly past an enemy with guns on it, through the enemy fleet, come about in a wide arc and go through again; long-ranged Artillery hangs back. Flankers, Raiders and Charge ships wait just ahead of your fleet until it opens fire, then go in together in columns: Raiders fly right through and back, Flankers on the ends sweep round the enemy's wing to hit their back row, Charge ships dogfight the enemy's Flankers, Raiders and Charge ships first.",
      "Battles: every block has three times the health (missiles and fighters unchanged), so battles last longer. Very large battles are worked out about twice as fast.",
      "Battles: fighters hunt enemy fighters within about 400 blocks before going for ships, and fighters launched from a fortress or giant ship turn for the enemy once clear of the hull and go round their own side's big hulls.",
      "Ships: thrusters only work on the outside of a ship, with a straight line out through empty space: anything in the way blocks them, other thrusters too, so they no longer stack (buried ones get a red X in the designer, and shot-away armour can uncover them). A thruster pushes twice as hard and costs twice as much (40 cr). Bigger thrusters for bigger ships, each size ten times the thrust and price of the one below: the mega thruster is now a 2×2 block (200 thrust, 400 cr), the new 3×3 gigathruster gives 2,000 thrust for 4,000 cr and the new 4×4 terathruster 20,000 thrust for 40,000 cr (designer keys T, Z and the full stop); a block shot out of one doesn't stop the rest of it pushing. Truly massive ships can still struggle for speed. Where they sit decides how a ship moves: out the back pushes forward, out the nose backs off and brakes, top or bottom push sideways, and thrusters far from the middle turn it faster. Turning has a higher top rate (301°/s, was 215°/s), but each extra turning thruster helps less the closer a ship gets to it. The designer shows every speed, and the big thrusters now look there as they do in battle. Ships already built with buried thrusters are slower now.",
      "Ships: heavy armour costs 9 (was 7) with 810 health. Shield generators give 75% more shield and refill 75% faster. Mirror starts off in the designers (press Mirror or M).",
      "Weapons: every weapon has a job and a counter, shown in its tooltip (Best against / Beaten by).",
      "Weapons: lasers fire one huge shot (1,000 damage every 35 s; was 400 every 15 s) and never miss fighters. Cannons fire every 3 s (was 9) and cost 300 (was 120). Plasma fires every 5 s (was 10). Point defence does 45 a burst (was 30) and costs 135 (was 90). Missiles fly at 66, twice the fastest ship, but have 90 health (was 150).",
      "Weapons: flak blasts reach 35 blocks (was 20) and go for swarms of 3+ fighters first. Flak can't hurt a ship whose shield is up, and doesn't waste bursts on one.",
      "Weapons: the Doomsday Rift Engine costs 300,000 (was 150,000); its green projectiles now hurt every ship they burst next to, yours and your allies' included, and each release lets 5 horrors through.",
      "Weapons: new Interdimensional horror pod (10×10, 1,500 cr). No attack: when it's destroyed (or its ship's hub is) it bursts in green projectiles that hurt every ship nearby and a horror crawls out, worth about 5,000 cr of warships, that attacks the nearest ship of any side with its three mouths. Best when you're outnumbered. A pod counts as a weapon, so its ship fights on until it bursts.",
      "Horrors: hostile to everyone and immune to interdimensional damage (pod and rift projectiles). Nobody wins while a horror lives; if they beat every side they hold the world like militia (green on the map). Each bursts when it dies, hurting every ship nearby. Laser beams and plasma bolts stop at the first horror they hit and do full damage to it.",
      "Horrors from another dimension (government units, 20×20): each summons its horror at the start of every battle, which lives until 40 of the unit's blocks are shot away. The units are as fragile as frame, so bury them in armour. Every 30 s each horror gives one ship within 800 blocks its gift (one gift per ship). Their strikes stop at the first block they meet.",
      "Commonwealth: Dimension Aurora Horror (circle, 8,000 cr; 44,000 health): hangs facing an enemy ship and strikes three times (1,000 each, every 3 s); her gift is a white shield as strong as a shield generator's, which never refills.",
      "Liberation Front: Dimension Inferno Horror (gate, 11,500 cr; 66,000 health): a great red beast that sweeps twelve fireballs across an enemy within 80 blocks every 3 s; its gift is fury, +30% damage for the rest of the battle.",
      "Purist Regime: Dimension Umbra Horror (mirror, 6,500 cr; 30,000 health): fast, leaps onto enemy hulls and claws five blocks (900 each); her curse gives the enemy ship hitting hardest −30% damage for the rest of the battle.",
      "Research: press Research at the top. You start with lasers, rockets, thrusters and armour; point defence comes first, then a weapons branch and an economy branch (domes, vats, merchant shipyards, pirates, government). The whole tree takes about 5 days. Research never stops (it picks for you if you don't), you can switch or queue anything and it researches the way there first. Unresearched blocks and buildings are greyed out; ships you already have keep their weapons. Militia, admirals' ready-made ships and hired pirates aren't limited.",
      "Citizens: income now comes from the people on a world: each pays 1 cr an hour tax to the world's holder and 1 cr an hour royalties to the player whose species it is. Your home world starts with 2,000 of your species; other worlds have natives. Every world gets a free biosphere dome every 18 hours and fills 1% of its empty housing an hour. Buy domes (1,410 cr, room for 100) and cloning vats (6,930 cr, 5 of your species an hour), both paying back in about 40 hours. Vats are destroyed when a world is taken; domes and citizens stay. An empty world stays empty until a vat or merchant brings people.",
      "Species: you're an alien species: name it, upload a portrait in Species at the top, and choose a trait for good: Warlords (+10% bounty) or Peaceful (+10% tax and royalties).",
      "Bounty: 10% of what you destroy against a player with as many worlds as you, from 5% (a quarter as many) to 15% (four times as many, and always for pirates). Militia counts as one world.",
      "Economy: press Economy at the top to see where your credits came from and went.",
      "Shipyards: build 3 ships every 90 minutes (was 5); no extra cost for several on one world; type how many to build at once. Sell is now Edit: change a shipyard to any design (pay the difference if dearer, 5 minutes). Shipyards of one design share a box with Edit all.",
      "Defences: built the moment you order them.",
      "Trade: each world makes one resource and wants three (common, uncommon, rare). Create a trade route on the Trade screen through as many worlds as you like, then build merchant shipyards on its world (3× the ship's price) and design a merchant ship with cargo holds and/or cloning vats. Every 90 minutes each sends its ship along the route, earning 100 a hold plus 100 / 200 / 400 for every common / uncommon / rare match. Routes can pass allies' and trading partners' worlds for a 5% toll. Merchant vats (2,500 a unit) make 5 citizens at every world on the route each trip.",
      "Piracy: press Pirates at the top to hire pirates from any design in play at the ship's price. Send them to ambush a player's merchants every trip, or into an upcoming battle on anyone's side. Nobody sees who hired them. Pirates who beat the merchants take the trip's earnings (plus a free cloning vat for each vat unit robbed) and keep at it until recalled or beaten. Pirates earn no bounty.",
      "Diplomacy: Allied, Trading, Neutral and At war; only players at war fight. Moving friendlier needs both players, dropping needs one. Everyone starts at war.",
      "Governments: research Government and pick one for good. Commonwealth: admirals get +5% damage, health and income per extra species on their home world. Purist Regime: double royalties from your species, and can purge another species off your worlds. Liberation Front: your species is born twice as fast, and can take up arms as guard ships or rise up on enemy worlds.",
      "Rebellions: purged or incited citizens rise up as a fleet worth 72 hours of their payments and fight for the world after 3 hours; winners keep it. Purging another player's species declares war; taking up arms doesn't.",
      "Starting out: pick from all 18 colours when you join; colours already picked show who has them, and a home world has no colour until its player picks one. 20,000 credits, and your home world starts with 1,000 citizens paying 2,000 cr an hour (was 2,000 citizens and 4,000 cr). You can move to any unsettled starting world before building. A Basic tutorial starts on your first login, and Tutorial at the top has short glowing tours for defences, research, trade and pirates. The starter ship can now be built straight away.",
      "Screens: 15 new honours on the Leaderboards and the end of game screen: for admirals, trade, tolls, citizens, pirate hunting, beating off attacks, winning against the odds, horrors, rift engines, rebellions and more. The Leaderboards table has a column for each, and the end of game screen shows the honours you won, or the ones you came closest to. Who hired pirates stays secret until the galaxy is won: only then does the victory screen unmask the Pirate king.",
      "Screens: a world's panel starts with its shipyards, and each part is its own coloured box that folds (closed at first; the game remembers which you open).",
      "Phones: every screen sits behind one Menu button, the panel under the map folds away, buttons are thumb-sized, and holding a finger shows the help a mouse gets by hovering. The designers have an All blocks list, a magnifier, and Undo/Redo on the grid; under the tools you can turn the magnifier off, and with Empty space moves on a finger that starts away from the ship moves the view instead of building. Nothing changes on a computer.",
    ],
  },
  {
    id: '2026-12-05-diplomacy', date: '5 Dec 2026', title: 'Diplomacy window easier to read',
    items: [
      "The grid of dots and crosses in the Diplomacy window is gone. Instead each player still in the game has a row listing their allies and their enemies by name, in their colours, so you can see at a glance who is still at war with whom. Your own row is outlined.",
      "Players who have been knocked out are no longer shown in the Diplomacy window.",
    ],
  },
  {
    id: '2026-12-05-fast-retreats', date: '5 Dec 2026', title: 'Faster retreats through normal space',
    items: [
      "A beaten fleet with no friendly world to fall back to along the hyperlanes flies straight home through normal space. It used to go at half its hyperlane speed; now it goes just as fast as it would on a hyperlane, so it gets home (and stops tying up the world it's heading for) twice as quickly.",
    ],
  },
  {
    id: '2026-12-04-lot-counts-all', date: '4 Dec 2026', title: 'Allies sharing a world: the lot counts your whole fleet',
    items: [
      "When allies arrive at a world together, it goes to one of them by lot, weighted by fleet value. Until now only the ships that arrived in the first minute counted, so a player whose small fleet got there first and whose main fleet came later in the wait had almost no chance. Now every fleet you bring before the battle starts counts toward your odds. Arriving in the first minute still decides who is in the draw.",
    ],
  },
  {
    id: '2026-12-04-rift-spots', date: '4 Dec 2026', title: 'Rifts never open inside ships',
    items: [
      "A Doomsday Rift Engine aimed at a tightly packed fleet could open its rift inside an enemy ship, where the first green projectiles set off that ship's own rift engine at once. Rifts now only open in open space, at least 15 blocks clear of every hull. Space enclosed inside a ship's outline counts as part of the ship, so a rift never opens there either. If nowhere near the enemy is open, the engine waits a second and looks again.",
    ],
  },
  {
    id: '2026-12-03-rift-range', date: '3 Dec 2026', title: 'Doomsday Rift Engine ships hang back',
    items: [
      "The Doomsday Interdimensional Rift Engine has no range: its rifts open among the enemy wherever they are. Ships on Artillery or Skirmisher used to set their distance from their other guns only, so a rift ship with short guns, or none, flew right up to the enemy. Now the rift engine counts as a 900-range weapon for those two stances, so these ships sit back at 540, out of reach of most guns. Other stances are unchanged.",
    ],
  },
  {
    id: '2026-12-03-replay-loading', date: '3 Dec 2026', title: 'See big replays loading, step by step',
    items: [
      "Big battles can take a while to open after you press Watch. The replay window now opens straight away and shows each step with its own progress bar: downloading the battle (with how many MB have arrived), unpacking it, building the ships, wrecks and damage, shots and explosions, aiming the turrets, and drawing the first frame. If it's still moving, it's still loading.",
      "Share links show the same steps when a friend opens one.",
      "Behind the scenes, the game now keeps statistics on every battle (which ship designs and weapons are used, and how well each does) so the next game can be balanced better. Nothing changes in how battles play.",
    ],
  },
  {
    id: '2026-12-02-sim-thrusterless', date: '2 Dec 2026', title: 'Battle simulator: ships with no thrusters',
    items: [
      "Ships built in a shipyard with no thrusters (to save credits) now show up as ships in the Battle simulator, on either side. Before, they were listed as defences, only on the defending side.",
    ],
  },
  {
    id: '2026-12-02-turns-run-out', date: '2 Dec 2026', title: 'Taking turns no longer makes a world safe for good',
    items: [
      "After a world beats off an attack, the world that attacked still can't attack it again until it's attacked back from there. But that now lasts 12 hours at most. Before, a world that never struck back stayed safe from that neighbour for the rest of the game.",
      "The world panel's Can't attack and Safe from lines now show how long is left at most. As soon as the time runs out, ships that were held back set off.",
    ],
  },
  {
    id: '2026-12-02-fleet-arrows', date: '2 Dec 2026', title: 'Big fleets stand out on the map',
    items: [
      "Fleet arrows on the galaxy map are now sized by how much the fleet is worth, not how many ships it has. The size is compared with the most valuable fleet on the map right now, so the biggest armies always stand out, whether it's day one and fleets are worth 20k or late in the game and they're worth millions.",
      "Fleets flying together on top of each other count as one: every arrow in the pile is sized by their total.",
      "Hover over a fleet to see what it's worth and how it compares with the most valuable fleet on the map. Big arrows are easier to click, and small fleets are drawn on top of big ones so they don't disappear.",
    ],
  },
  {
    id: '2026-12-02-fighters-fortress', date: '2 Dec 2026', title: 'Fighters no longer fly through fortresses; battles start head on',
    items: [
      "Fixed: since yesterday's fix, fighters circle close to big targets so they can shoot them, and some of them then flew straight through the armour of fortresses such as the Aegis. They now steer along the walls instead of into them, and any fighter that does end up inside takes the shortest way out.",
      "Fighters can no longer clip into a fortress's armour at all, even at tight corners: when a turn would take one into the wall, it slides along the wall instead.",
      "Battles with three or more players now start like a one-on-one: the world's owner and the biggest attacker (by the value of their ships) face each other head on, so attackers come at the defences from the front, the way defences are built and arranged to be attacked. Before, every player had a spot round the world, so an ally's reinforcements could push the main attacker round to the side.",
      "The owner's allies start beside the owner's fleet and the attackers' allies beside theirs. Other attackers start round the world on the main attacker's wings, turned to face the world. Two players on the same side who are at war with each other start on opposite wings, and a player at war with everyone comes in further out on a wing: they'll often clash with the other attackers first, which gives defenders a little edge.",
    ],
  },
  {
    id: '2026-12-01-fighters-defences', date: '1 Dec 2026', title: 'Fighters can hit big targets; ships no longer get inside solid defences',
    items: [
      "Fixed: fighters circled very big ships and defences (an Aegis fortress, for example) too far out to shoot them. They circled at a set distance from the target's middle, which round a huge or oddly shaped hull is far from its armour. Now they circle close to the hull itself, all the way round, so they can attack. They also do much better against long ships such as leviathans and dreadnoughts.",
      "Fixed: small ships could get pushed into a big solid defence or giant ship and then fly straight through its armour, shooting it from the inside. That's how the Doomsday engines in the middle of one defence were blown up. Ships that end up in the hull are now pushed back out the short way.",
      "In battles with three or more players, the world owner's defences now start just in front of the owner's own fleet, between it and the middle of the battle, facing the attackers. Before, each defence was sent out to face one of the attackers and could end up thousands of blocks from its own fleet, right beside an enemy swarm.",
      "If you've arranged your defences, they still stand exactly where you put them, and in battles with three or more players your fleet now starts right behind them instead of out with the attackers.",
    ],
  },
  {
    id: '2026-11-30-fighter-replays', date: '30 Nov 2026', title: 'Replays with huge numbers of fighters open again',
    items: [
      'Fixed: replays of battles with huge carrier fleets could crash the browser tab instead of playing. With 4,000 four-bay carriers there can be close to 100,000 fighters in the air, and the replay viewer used up all the memory a browser tab is allowed while loading them.',
      'The viewer now loads fighters using a small fraction of the memory and far faster (a battle with 4,000 carriers: about 3 seconds instead of half a minute or more). Fighters look and fly exactly as before.',
      'This works for battle replays in the game, shared replay links, and the Battle simulator, including replays of battles fought before this update.',
    ],
  },
  {
    id: '2026-11-29-bounty-kills', date: '29 Nov 2026', title: 'Leaderboards; bounty for what you destroy; big fleets start closer',
    items: [
      "New Leaderboards button at the top: every player ranked by worlds, income, credits, shipyards, ships, defences, force value, kills, deaths, credits destroyed and lost, K/D, battles won, win rate, worlds taken, biggest battle, credits earned, bounty and ships built. Click any column to rank by it, and see who leads each category and the galaxy's records. It updates live.",
      "Kills are counted from this update on: a ship several players hit is shared between them by how much damage each did.",
      "Bounty now goes to whoever destroys the ships: after a battle you get 10% of the value of the enemy ships and defences you destroyed. A ship several players hit is shared out by how much damage each of them did to it.",
      "Allies no longer pool their bounty, and in a free-for-all only the players who did the destroying are paid (before, everyone at war with the loser was paid for the same losses). Defences destroyed when a world falls go to the winning side by what each of them destroyed there.",
      "Battle reports now say \"Bounty (10% of what each destroyed)\".",
      "Fixed: in battles with three or more players, a big fleet started far further out than the small ones (at one battle 481 ships started about four times as far away), so it spent the first minutes flying in. Now every player's fleet starts the same distance from the world, with each side's space round the world sized to its fleet, and enemies still start well apart.",
    ],
  },
  {
    id: '2026-11-28-bigger-rifts', date: '28 Nov 2026', title: 'Bigger Doomsday rifts',
    items: [
      'The Doomsday Interdimensional Rift Engine now opens a rift twice the size: the green projectiles swirl over twice the distance, twice as fast, and there are 2,000 of them instead of 1,000.',
      'Rifts aim for crowds over the bigger area too. Replays of older battles still show their rifts at the size they were fought at.',
    ],
  },
  {
    id: '2026-11-28-allies-hold', date: '28 Nov 2026', title: "An owner's ally only holds a world against its own enemies",
    items: [
      "Fixed: when the owner of a world was beaten in a battle, an ally of theirs who was there fighting someone else could keep the world for them, even against an attacker the ally wasn't at war with and could never have stopped.",
      "Now the owner only keeps the world if one of their side still in the fight is at war with an attacker still in the fight. Otherwise the winning attacker takes it, and the owner's allies' ships fly home unharmed.",
    ],
  },
  {
    id: '2026-11-28-flak-bursts', date: '28 Nov 2026', title: 'Flak bursts in the open round ships',
    items: [
      'Flak cannons now burst in the empty space round and between enemy ships, a few blocks to about 16 blocks off their hulls and on every side, instead of right against the hull. Battles look more like flak in the movies.',
      'It works the same way against anything from a frigate to an Aegis citadel: the distance is measured from the hull, not the middle of the ship.',
      'Damage is about the same as before: a burst further out reaches more of a hull, so each block it reaches now takes 30 instead of 40. Fighters still take 40.',
    ],
  },
  {
    id: '2026-11-27-neutral-ground', date: '27 Nov 2026', title: "A shared ally's world is neutral ground",
    items: [
      "If two players at war with each other are both allied with a third, that third player's worlds are neutral ground: their fleets can both stop there without fighting.",
      "Fixed: one of them flying in to such a world used to make the other's ships wait there to defend it, and draw the other's fleets in to defend it too, though nobody was going to attack. Now ships only stay to defend a world when a fleet is really coming to attack it.",
    ],
  },
  {
id: '2026-11-27-designer-buttons', date: '27 Nov 2026', title: 'Ship designer buttons stay put',
    items: [
      'The buttons along the top of the ship and defence designers (Start from, Credits, Build shipyard and the rest) no longer shuffle sideways while you place blocks. This was worst on phones.',
      'Start from → Sample frigate works again (it used to do nothing).',
    ],
  },
  {
    id: '2026-11-26-colours', date: '26 Nov 2026', title: 'Player colours easier to tell apart',
    items: [
      'Some player colours were almost the same (two purples, two oranges, two greens). All 18 colours have been spread out so no two look alike.',
      'Your colour changed a little to the new one in its place: oranges stay orange, purples stay purple, and so on. Old replays are shown in the new colours too.',
      'Later the same evening a few colours were swapped round between players so everyone has the colour they wanted.',
    ],
  },
  {
    id: '2026-11-26-share-replays', date: '26 Nov 2026', title: 'Share replays with a link',
    items: [
      'New Share button next to Watch in the combat log: it gives you a link to that battle. Paste it in a group chat and anyone can watch the replay in their browser, phones included, without logging in.',
      'On a phone, Share opens your phone\'s share menu so you can send it straight to Messenger, WhatsApp or anywhere else. On a computer the link is copied, ready to paste.',
      'Downloaded replay files still work on computers, but phones and chat apps can\'t open them, so use Share for those.',
    ],
  },
  {
    id: '2026-11-26-late-join', date: '26 Nov 2026', title: 'Friends can join a game already under way',
    items: [
      'A new player can now join a running galaxy. They get a new home world of their own, in a gap somewhere on the map.',
      'At first no hyperlane reaches a newcomer\'s world: nobody can attack it, and its ships can\'t leave yet. Once a hyperlane joins it to the rest of the galaxy (you\'ll see "New hyperlane" in the log), their fleets set off like everyone else\'s, and the world can be attacked like any other.',
      'If you set a world\'s Destination to a world that no hyperlane reaches, your fleets now go for the nearest enemy instead of waiting.',
    ],
  },
  {
    id: '2026-11-26-combat-search',
    date: '26 Nov 2026',
    title: 'Search the combat log',
    items: [
      'The combat log has a search box: type a player, a world, or a word like "legendary", "huge" or "taken". Every word you type must match, and the start of a word is enough ("bo" finds Bo). It works together with Mine / Allies / Everyone.',
      'Aegis fortresses: their price now follows block prices, so they no longer all cost exactly 150,000. The Defence Designer\'s Start from menu shows each one\'s real price.',
    ],
  },
  {
    id: '2026-11-26-start-spots', date: '26 Nov 2026', title: 'Every player starts a battle in their own spot',
    items: [
      'In battles with three or more players, everyone now starts in a spot of their own round the world: the world\'s owner at the world, everyone else spread evenly round it, allies included.',
      'Before, all the owner\'s allies started together at the world, even two allies who were at war with each other, so they started mixed together and tore into each other straight away. That can\'t happen any more.',
      'Each player\'s spot also starts far enough out that neighbouring fleets don\'t touch at the start.',
      'Start positions (Front, Middle, Back, Top and Bottom flank) work the same in every spot.',
      'Allies still never shoot each other and head for the same enemies, they just come in from different directions.',
    ],
  },
  {
    id: '2026-11-25-line-tool', date: '25 Nov 2026', title: 'Line tool in the ship and defence designers',
    items: [
      'New Line tool next to Pencil (shortcut L): press on one block, drag to another and let go, and it draws a straight line of the selected block between them. You see where it will go while you drag.',
      'Hold Shift while dragging to keep the line perfectly straight or at exactly 45°.',
      'Diagonal lines are drawn as a staircase, so every block touches the next one side to side and stays attached to your ship.',
      'Mirror works with it, a right-button drag draws a line of empty space (erasing), and one Undo removes the whole line.',
    ],
  },
  {
    id: '2026-11-25-gun-balance', date: '25 Nov 2026', title: 'Cannons fire faster and reach further',
    items: [
      'Cannons still miss a lot (that\'s their weakness), so to make up for it they now fire every 9 seconds (was 10) and reach 360 (was 340).',
      'Auto guns are unchanged, but cannons now hold their own against them.',
      'This changes ships already in play from their next battle.',
    ],
  },
  {
    id: '2026-11-25-filters-totals', date: '25 Nov 2026', title: 'Mine / Allies filters, shorter battle reports, fleet values',
    items: [
      'The Combat log and the Battles window now have separate filters: Mine shows only battles you fought in, Allies shows yours and your allies\', and Everyone shows them all. (Mine used to include your allies.) In the Battles window, click Mine or Allies again to go back to everyone\'s.',
      'Battle reports no longer list every beaten fleet and where it fell back to. They just say how many of each player\'s ships fell back.',
      'Where several fleets fly together on one lane, and at worlds under attack, you now see the credit value as well as the number of ships: for each fleet, each player, each alliance and everyone there in all.',
    ],
  },
  {
    id: '2026-11-25-fleet-stances', date: '25 Nov 2026', title: 'Fleet stances: change orders for ships already in play',
    items: [
      'New Fleet stances button at the top of the screen. It lists every design you have in play (ships, shipyards and defences) with its stance and start position.',
      'Change either one and every ship of that design switches at once: in your shipyards, at your worlds and in fleets already flying. It counts from the next battle that starts; a battle already being fought keeps the old orders.',
      'Defences never move, so they have no stance, but you can change which rows they stand in (front, back, a flank…).',
      'Your stance changes are private: nothing is posted in the log.',
    ],
  },
  {
    id: '2026-11-25-arrive-together', date: '25 Nov 2026', title: 'Allies arriving together: the world goes by lot',
    items: [
      'When allies take a world together, it normally goes to whoever got there first. But allied fleets often arrive at exactly the same moment (same speed, leaving the same battle together), and then it was down to chance in the code which of you got it.',
      'Now, if allies arrive together (within a minute of the attack starting), the world goes by lot, weighted by the value of the ships each of you arrived with. If your fleet is worth 70,000 cr and your ally\'s 30,000 cr, you have a 70% chance and they have 30%. Only players who still have ships there at the end can win it.',
      'The world panel shows the odds while the attack is waiting to start, and the battle log says how it went.',
    ],
  },
  {
    id: '2026-11-25-designer-credits', date: '25 Nov 2026', title: 'Your credits in the designers',
    items: [
      'The Ship Designer and Defence Designer now show your credits at the top, kept up to date while you design.',
      'Under the price you can also see how many credits you\'ll have left after building, or how many you\'re short (in red).',
    ],
  },
  {
    id: '2026-11-25-stack-list', date: '25 Nov 2026', title: 'Fleet list under an arrow fixed',
    items: [
      'Clicking a fleet in the "fleets here" list seemed to do nothing: the panel did switch to that fleet, but the list moved it to the top, so everything looked the same. The list now stays in the same order, the fleet you are looking at is clearly highlighted, and the panel says which one it is ("Fleet 2 of 3").',
      'Works for every fleet, yours or anyone else\'s.',
    ],
  },
  {
    id: '2026-11-25-guided', date: '25 Nov 2026', title: 'Guided missiles keep steering',
    items: [
      'Guided missiles sometimes stopped steering and flew straight on. That happened when their target was too close beside them to turn onto, often right after they picked a new target. Now they fly past, turn round and come back for another pass.',
      'When a guided missile\'s target is destroyed, it now looks twice as far for a new one, and picks the enemy it can reach soonest rather than simply the nearest.',
    ],
  },
  {
    id: '2026-11-25-selling', date: '25 Nov 2026', title: 'Selling shipyards: full price, one at a time',
    items: [
      'Selling a shipyard now gives back everything you paid for it (it was 65%), so swapping a design that didn\'t work out no longer costs you a third of it.',
      'But you can only sell one shipyard every 12 hours, counted across all your worlds (shipyards for the same design are sold one at a time too). Selling still takes 5 minutes, so you can no longer sell off a whole world\'s shipyards when an attack is coming.',
      'The world panel shows when your next sale can start. If you call a sale off with Keep it, or the world falls before the sale finishes, you get your sale back straight away.',
    ],
  },
  {
    id: '2026-11-25-stacked-fleets', date: '25 Nov 2026', title: 'See every fleet under an arrow',
    items: [
      'Ships that leave a world together often fly as several fleets along the same lane, drawn on top of each other, so clicking the arrow only showed one of them. Now hovering or clicking a fleet shows how many fleets are there and how many ships they have in all, and the fleet panel lists each one so you can click through them.',
      'Nothing about how fleets move has changed: no ships were going missing.',
    ],
  },
  {
    id: '2026-11-25-bounty', date: '25 Nov 2026', title: 'Fairer bounty between allies',
    items: [
      'When allies fight a battle together, their bounty is now shared by the value of the ships (and defences) each of them brought into the battle, instead of evenly. Bring 100,000 cr of ships alongside an ally who brings 50,000 and you get two thirds.',
      'It counts what went into the battle, not what survived, so losing your ships doesn\'t cost you your share.',
    ],
  },
  {
    id: '2026-11-24-hyperlane', date: '24 Nov 2026', title: 'A new hyperlane',
    items: [
      'Two outer worlds in the bottom-right of the map that sat side by side with no hyperlane between them are now joined. Fleets start using the new lane straight away.',
      'Worlds earn income for each hyperlane they have, so both of those worlds now earn 100 cr/h more.',
    ],
  },
  {
    id: '2026-11-24-autogun', date: '24 Nov 2026', title: 'Faster auto gun bullets',
    items: [
      'Auto gun bullets now fly half as fast again (225 instead of 150), with longer tracer streaks, so they look and feel like real bullets. Damage, range and fire rate are unchanged.',
      'In replays, auto gun bullets now spark exactly where they hit the hull.',
    ],
  },
  {
    id: '2026-11-23-tutorial', date: '23 Nov 2026', title: 'A tutorial',
    items: [
      'New Tutorial button at the top of the screen: a short step-by-step guide to how the game works, from worlds and shipyards to designing ships, how fleets move by themselves, sieges, defences, diplomacy and watching replays. Use Next and Back (or the arrow keys) to step through it, and open it again whenever you like.',
    ],
  },
  {
    id: '2026-11-v2', date: '18 Nov 2026', title: 'Version 2.0: the galaxy plays itself',
    items: [
      'Fleets now move by themselves, so you no longer need to be online to defend or attack. What matters is your ship designs, where you build shipyards, which way you push and your diplomacy.',
      'Every 90 minutes all the shipyards on a world build at the same moment, 5 ships each, and everything built there leaves together as one fleet. Each world has its own build clock: the world panel shows when its next fleet leaves and where it will go, and a small arrow on the map points the way.',
      'Fleets fly along the hyperlanes one world at a time and decide again at every world. With no orders they go for the nearest enemy: an enemy or militia world, or one of your or your allies\' worlds that an enemy fleet is heading for. They never set off for a battle that would start before they got there; they pick the nearest one they can make instead, or wait.',
      'Give a world a Destination and its fleets head there instead, fighting any enemy world on the way, then go for the nearest enemy once they arrive. "Send fleets from all my worlds here" points all your worlds at one world. Move ships, Stop and rally points are gone.',
      'If an enemy fleet is heading for one of your worlds, your ships there stay to defend it, and keep their own orders. Fleets already on their way to a world when a siege starts there turn back if they would arrive after its battle starts. After a battle, whoever holds the world moves first, so a successful defence can strike straight back.',
      'Two enemy fleets setting off at each other\'s worlds along the same hyperlane at the same moment: the one that would arrive later turns back to defend. Lanes between players at war glow red on the map: that\'s the front line.',
      'Everything is about 3× slower: home worlds 500 cr/h, other worlds 130 to 330, fleets fly a third as fast, battles wait 3 hours after the first attackers arrive, and selling a shipyard or building defences takes 15 hours. Speed matters less on hyperlanes: a ship twice as fast is 40% faster there.',
      'New prices: cannons and lasers 120 cr, point defence 90. A world\'s shipyards make the next one there +100% dearer for every 325,000 cr of them. Bounty is 10% of enemy losses.',
    ],
  },
  {
    id: '2026-11-16b', date: '16 Nov 2026', title: 'How the galaxy is won',
    items: [
      'The galaxy is won as soon as one alliance holds every world in it, militia worlds included. Every player in that alliance wins.',
      'Enemies who still have fleets or ships parked on someone else\'s world no longer hold up the win. Players are still knocked out one by one when they have no worlds, ships or fleets left.',
    ],
  },
  {
    id: '2026-11-16a', date: '16 Nov 2026', title: 'Victory and defeat screens',
    items: [
      'When the galaxy is won, everyone gets a full-screen Victory or Defeat card: a picture of the player holding the most worlds on the throne as Emperor of the galaxy, their allies kneeling before it and the fallen players\' torn banners in the hall, plus the final standings and the war\'s records.',
      'Final standings for every player: worlds held (and the most held at once), income, credits earned (income plus bounties), ships built and lost, enemy hulls destroyed in their battles, battles won and fought, worlds taken and their biggest battle. Plus the biggest and longest battles of the war, and honours: Warlord, Tycoon, Shipwright, Conqueror, Veteran and Martyr.',
      'The card is frozen at the moment of victory. You can close it and carry on playing and watching replays as before; the Final results button on the map brings it back. "Save the picture" downloads the throne picture.',
      'Knocked out before the end? You get a card with your own war and the standings so far.',
      'The game now keeps these statistics as it goes. Everything from before today was rebuilt from the game\'s history.',
    ],
  },
  {
    id: '2026-11-15d', date: '15 Nov 2026', title: 'Faster updates, less data',
    items: [
      'Behind the scenes: the game now downloads only what changed in the galaxy instead of the whole galaxy every time anything happens, and doesn\'t download the game page again when it hasn\'t changed. Nothing changes in how it plays; it just uses far less data (handy on phones).',
      'Fixed: "Server error." on every order. The server\'s disk had filled up with battle replays, so the game couldn\'t save. The oldest replays are now cleared automatically when the disk gets nearly full (the newest are always kept), so the game can always save.',
    ],
  },
  {
    id: '2026-11-15c', date: '15 Nov 2026', title: 'Shields: refilling adds up less, bubbles follow the hull',
    items: [
      'Shields still add up in full (5,000 for each generator), but refilling now adds up less and less: one generator refills 100 a second, two 180, three 244, four 295, and no ship ever refills faster than 500 a second. Before, every generator added another 100, so a fortress covered in generators refilled faster than a whole fleet could hurt it and never took any damage.',
      'Ordinary ships with one or two generators barely change. Big defences still get huge shields, but a big enough fleet can now wear them down.',
      'Shield bubbles now follow the real outline of ships and defences, round every arm and through every gap, instead of a box round the whole thing.',
      'Big ships and fortresses now keep their real shape when you zoom out in replays, instead of turning into a plain box.',
      'Fixed: in replays, flak shrapnel sometimes looked as if it flew straight through ships. It always stopped at the hull; replays just drew some pieces at the wrong speed. Now each piece is drawn stopping where it really hit (battles recorded from now on).',
    ],
  },
  {
    id: '2026-11-15b', date: '15 Nov 2026', title: 'Flak and shield fixes',
    items: [
      'Flak shrapnel now does 30 damage a piece (was 60). A whole salvo is still 100 pieces, so it still shreds small, lightly armoured ships and fighters, but big armoured hulls shrug it off far better.',
      'Fixed: flak shells sometimes burst inside a ship or wreck they were flying through, so all their shrapnel hit one spot at once. They now always burst in open space beside their target.',
      'The flak cannon\'s tooltip in the designer now matches how it really works (30 damage a piece, the same to every kind of block, 30% against shields, never bursts inside a hull).',
      'Fixed: explosions (missiles, plasma cook-offs, generators and flak cannons going off) drained a shield by far more than they could actually destroy, because every weak block in the blast counted the blast\'s full damage. A shield now soaks exactly what the explosion would have done to the hull.',
      'Fixed: a ship whose shield generator was cut off from the hub kept showing its shield bubble in replays after the shield was gone.',
      'Shield bubbles now hug the ship\'s real shape: a rounded box round the blocks still there, instead of an oval round the whole design. Long thin ships no longer get huge glowing ends, the corners of big square ships no longer poke out of their shield, and a ship that has lost half its hull no longer has a bubble round the empty space.',
    ],
  },
  {
    id: '2026-11-15a', date: '15 Nov 2026', title: 'New: flak cannons and shield generators',
    items: [
      'New 10×10 weapon in the designer: the Flak cannon (key K, 1,500 cr a unit, the same size and price as the plasma cannon). Every 10 seconds it fires a salvo of 5 shells up to 700 blocks at one enemy ship; each bursts right beside it in a spray of 20 pieces of shrapnel flying every way, and every piece flies on until it hits something: deadly to small, lightly armoured ships and fighters.',
      'Flak goes for the most lightly armoured ship in range first (lots of guns, little armour or frame) and spreads its fire, so a fleet full of flak cannons doesn\'t all shoot the same ship. Its shells fly straight through ships and wrecks to burst in the open beside their target, so they reach the back lines. Its blocks have 200 hp, and once a quarter of them are destroyed the whole cannon blows up (the blast barely hurts the rest of the ship). Shrapnel is stopped by wrecks and allied ships, but never hurts your side. It\'s the answer big ships have been missing against swarms of small ships.',
      'New 10×10 block in the designer: the Shield generator (key E, 1,500 cr a unit). Each one gives its ship a 5,000 shield that soaks up every hit before a single block is damaged, and refills by 100 a second all the time. Generators stack. Flak shrapnel only does 30% damage to shields.',
      'Its blocks are very weak (45 hp): once the shield is down, losing any one of them makes the whole generator explode, hurting your own ship, and its shield is gone. Bury generators deep in armour and keep them well apart (and away from your hub), so big armoured ships get the most out of them.',
    ],
  },
  {
    id: '2026-11-14c', date: '14 Nov 2026', title: 'No more circling in front of fortresses',
    items: [
      'Guided missiles now steer for the part of the ship they were fired at, instead of its centre. Against hollow fortresses (like the Aegis ones) the centre is an open courtyard, so missiles flew in and circled it until they ran out. If that part gets shot away, they head for the nearest part still standing.',
      'Guided missiles that end up too close to their target to turn onto it now fly straight on (and can still hit whatever is ahead) instead of looping round it.',
      'Ships no longer spin on the spot in front of giant fortresses. They now judge their distance from the fortress\'s nearest wall, so they settle at their range and keep their guns on it instead of flip-flopping between flying in and holding back. Ships set to Charge still fly into the courtyards.',
      'Ships holding their distance in a crowd now slide aside to make room instead of turning, so they stay facing the enemy.',
    ],
  },
  {
    id: '2026-11-14b', date: '14 Nov 2026', title: 'Rename your worlds; download battle replays',
    items: [
      'You can now rename any world you hold: select it and click Rename next to its name. Everyone sees the new name on the map. Names are up to 24 characters and can\'t match another world\'s name. If the world is taken, the new owner can rename it again.',
      'Every battle in the Combat log now has a Download button next to Watch. It saves the replay as a file, handy for sending a battle to someone when reporting a bug.',
    ],
  },
  {
    id: '2026-11-13c', date: '13 Nov 2026', title: 'Fighters toned down; stronger point defence and plasma',
    items: [
      'Fighter bays still open every battle with 3 fighters, but then launch 1 every minute (was 1 every 30 seconds). Fighters are as tough and hit as hard as before; there are just fewer of them in long battles.',
      'Lasers now hit fighters 65% of the time (was 30%).',
      'Anti-missile point defence now does 30 damage a burst (was 25), to missiles, fighters and ships alike.',
      'Plasma cannons now fire every 10 seconds (was 15).',
      'This applies to every ship and defence already in play, from the next battle on.',
    ],
  },
  {
    id: '2026-11-13b', date: '13 Nov 2026', title: 'Battles can last up to 15 minutes',
    items: [
      'The battle time limit is now 15 minutes (was 8), for world battles, the designer\'s test battle and the Battle simulator. Big sieges get time to play out instead of stopping at the limit (a battle that hits the limit still leaves the world with whoever holds it).',
    ],
  },
  {
    id: '2026-11-13a', date: '13 Nov 2026', title: 'Giant fortresses fixed; point defence fires through allies',
    items: [
      'Ships and fighters can now fly into the open spaces inside giant hollow defences and ships (like the Aegis fortresses\' courtyards and lanes). Before, the whole outline counted as solid, so attackers piled up at its edge.',
      'Giant hulls no longer fire through their own walls: before, plasma bolts and shells could leave through a gap and fly harmlessly through the hull\'s own arms. Guns on giants now only fire along lines that really are clear of their own blocks.',
      'Ships now judge their distance to a giant hollow defence or ship by its real walls, not its outline, so attackers fly right into its lanes and courtyards to fight (charging ships go all the way in to the core).',
      'Point defence now also fires through your own and allied ships at missiles, as it already did at fighters. Before, an allied ship in the way blocked it. Expect more missiles to be shot down.',
    ],
  },
  {
    id: '2026-11-12d', date: '12 Nov 2026', title: 'Stronger point defence, cannons and plasma',
    items: [
      'Anti-missile point defence now does 25 damage a burst (was 15), to missiles, fighters and ships alike. It shoots down more missiles and kills fighters faster.',
      'Cannon shells now do 100 damage (was 75).',
      'Plasma cannons now fire every 15 seconds (was 17).',
      'Weapons are tougher: lasers, cannons, point defence, missile launchers and guided missile launchers all have 300 hit points now (were 80 to 200). Plasma cannons and fighter bays are unchanged.',
      'This applies to every ship and defence already in play, from the next battle on.',
    ],
  },
  {
    id: '2026-11-12c', date: '12 Nov 2026', title: 'Ready-made Aegis fortresses',
    items: [
      'Four giant ready-made defences are now in the Defence Designer: open a world\'s Defences, press Build, then "Design a new defence…", and pick one from "Start from" under "Aegis fortresses". Each costs 150,000 credits and takes 5 hours to build, like any defence.',
      'Aegis Star Citadel: a classic star fort with eight armoured bastions. Aegis Star Citadel II: hollow, with three rings of guns that fire out down six open lanes, and hangars deep inside. Aegis Star Citadel III: five arms fanned forward with a carrier deck in the back. Aegis Star Citadel IV: a giant harpoon nearly 1,000 blocks long, 44 plasma cannons, every gun facing the front.',
      'Remember a defence\'s front (the right-hand side in the designer) always faces the enemy. III and IV put almost everything at the front, so they are weaker if a second enemy comes from behind; I and II are good all round.',
      'You can change them like any design before building: load one, edit it, then build.',
    ],
  },
  {
    id: '2026-11-12b', date: '12 Nov 2026', title: 'Rally points',
    items: [
      'Each of your worlds can now have a rally point: one of your worlds or an ally\'s. Ships its shipyards build then fly straight there as soon as they\'re finished, so your new ships gather in one place by themselves. Ships already at the world don\'t move.',
      'Set it at the bottom of a world\'s panel under "Rally point". On any friendly world, "Send new ships from all my shipyards here" points every world with a shipyard at it in one go, and "Stop sending them here" undoes that. Select a world to see its rally point as a dashed arrow on the map.',
      'New ships on their way to a rally point go round worlds your side doesn\'t hold, so they never get into a fight on the way. While a world is under attack, its new ships stay to defend it.',
      'If the rally point is taken by an enemy (or an alliance ends), it\'s cancelled when the next ship is built and new ships stay at home.',
    ],
  },
  {
    id: '2026-11-12a', date: '12 Nov 2026', title: 'Refresh when the game is updated',
    items: [
      'When the game is updated while you have it open, a bar at the top asks you to refresh. Press "Refresh now" and you\'re on the new version.',
      'Until you refresh, orders from the old page aren\'t accepted, so nothing you send can go wrong because of the update. Nothing is lost: just refresh and give the order again.',
    ],
  },
  {
    id: '2026-11-11i', date: '11 Nov 2026', title: 'Huge battle replays open again',
    items: [
      'Fixed: replays of very big battles with lots of guided missiles got stuck on "Loading the replay". They open now, including battles that were already fought: just press Watch again.',
      'If a replay ever can\'t be opened, the viewer now says so (with a message to send to the game\'s owner) instead of loading for ever.',
    ],
  },
  {
    id: '2026-11-11h', date: '11 Nov 2026', title: 'Trips through several worlds can be called off',
    items: [
      'A fleet on its way through several worlds can now be stopped. Select the fleet and press "Stop at …" (press twice to confirm). It still flies on to the world it is heading for right now, and fights there if that world isn\'t yours or an ally\'s, but it won\'t leave for the worlds after it. Example: a fleet going A → B → C → D, stopped on its way to B, ends its trip at B.',
      'A fleet waiting in a battle on the way stays for that battle, then stays at that world.',
      'Fleets still can\'t be turned back, and a retreating fleet can\'t be stopped.',
    ],
  },
  {
    id: '2026-11-11g', date: '11 Nov 2026', title: 'Ships and defences valued separately',
    items: [
      'A world\'s panel now shows how many credits are in ships and how many are in defences for each player there, plus the total. Defences count at their full block price.',
    ],
  },
  {
    id: '2026-11-11f', date: '11 Nov 2026', title: 'Fleets take empty worlds on the way, plasma fires faster',
    items: [
      'Fleets now take every enemy world on their route, not just the ones with defenders. At an empty enemy world (or an empty unclaimed one) the fleet stops for the usual 30 minutes, takes it (destroying its shipyards) and flies on. The owner gets the same 30 minutes\' warning to rush ships in. Plan for 30 minutes per world on the way.',
      'Plasma cannons now fire every 17 seconds (was 20).',
    ],
  },
  {
    id: '2026-11-11e', date: '11 Nov 2026', title: 'Plasma rebalanced, fleets start closer behind big defences',
    items: [
      'Plasma cannon bolts now carry 5,000 damage (was 25,000). They still cut big ships and defences into pieces, but a giant defence now lasts minutes instead of about 20 seconds. Plasma is still the best answer to titans and battleships.',
      'Tip for big defences: plasma slices through frame (only 45 hp) far more easily than heavy armour (240 hp), and anything cut off from the hub breaks away. Use heavy armour for the core, keep the hub deep inside, and don\'t put your own plasma cannons where they take the first hits: they explode.',
      'Fixed: behind a very big defence (like a colossus) the world\'s own ships started far too far back, so they took ages to join the fight. They now start the same distance behind the defences as they do behind small ones. Same fix in the designer\'s test battle.',
    ],
  },
  {
    id: '2026-11-11d', date: '11 Nov 2026', title: 'Bounties and credit gifts',
    items: [
      'NEW: bounties. After every battle, each group of allies that fought earns 20% of the value of everything its enemies lost there (ships, defences and militia), shared evenly between the allies. You get paid even if you lose the battle, so fighting a bigger player is never a total loss. The battle\'s log entry shows who earned what.',
      'Free-for-alls pay every side: each group is paid for its own enemies\' losses.',
      'Defences now count at their full block price everywhere: in a world\'s "cr of hulls", in battle results and in bounties. A defence bought for 2,000 cr that is 10,000 cr of blocks counts as 10,000. Hover a defence in a world panel to see what it cost to build.',
      'NEW: Send credits. In the Diplomacy window, press Send credits next to any player, type an amount and press Send. It arrives at once and shows in the log.',
    ],
  },
  {
    id: '2026-11-11c', date: '11 Nov 2026', title: 'Battles box',
    items: [
      'The Events box on the galaxy map is now the Battles box: it lists only battles, newest first, each with its Watch button, so one look when you log in shows what\'s been fought. Tap a battle to jump to that world. Mine shows only battles you or your allies were in.',
      'Want everything back (fleets sent, shipyards, alliances, worlds taken without a fight)? Press All in the box. Press it again for battles only. Your choice is remembered.',
    ],
  },
  {
    id: '2026-11-11b', date: '11 Nov 2026', title: 'Play on your phone',
    items: [
      'The whole game now works on a phone. Nothing changes on a computer.',
      'Ship designer on a phone: the grid takes most of the screen, with the blocks and tools in two rows underneath that you swipe sideways. One finger draws; two fingers move around and zoom. Pick Erase to remove blocks. With the Hand tool, tap a block to see what it does and, for a gun, where it can fire. The Stats button (it shows the ship\'s price, in red while the design has a problem) opens the stats and checks over the grid; tap it again to close them.',
      'Galaxy on a phone: a smaller top bar, so the map gets more room; swipe the row of buttons sideways to reach them all. After you tap a world to send a fleet to, the Launch button scrolls into view.',
      'Battle replays on a phone open on the whole battle, and the Back button is a bar along the top, so it no longer covers the play controls.',
      'Fixed: pinching to zoom the galaxy map on a phone or tablet made the map fly off the screen. Pinching now zooms in on the spot between your fingers, and you can move the map with two fingers as you zoom.',
      'NEW: a full-screen button next to − + Fit on the galaxy map (phones and computers). It hides the top bar and side panel so the map fills the screen; tap it again (or press Esc on a computer) to bring them back. You can still tap worlds while full screen: their details are in the panel when you come back.',
      'Turn your phone on its side for more room: the galaxy puts the map and the panel side by side, and the designer puts the blocks down the left.',
    ],
  },
  {
    id: '2026-11-11', date: '11 Nov 2026', title: 'Replay colours fixed, fleets start spread out',
    items: [
      'Fixed: in battle replays, each player\'s fighters, missiles, laser beams and the colour by their name were shown in the OTHER player\'s colour. Everything now matches the player\'s own ships. This fixes old replays too.',
      'Fleets now start a battle already spread out, instead of starting in a blob and spreading out once the battle begins. Every ship starts at least 20 blocks from its neighbours, and fleets of big ships get more room. Start positions (Front, Back, flanks) work as before.',
    ],
  },
  {
    id: '2026-11-10b', date: '10 Nov 2026', title: 'Slower selling and building, patch notes',
    items: [
      'NEW: this Patch notes window. Every update to the game will be listed here.',
      'Selling a shipyard now takes 5 hours. It stops building ships straight away and pays out its 95% at the end. You can change your mind with "Keep it". If the world falls first, the shipyard is destroyed and you get nothing.',
      'Building defences now takes 5 hours. You pay when you order them, and they join the world\'s defenders when finished. If the world falls first, the unfinished defences are lost.',
      'Why: an attack only gives 30 minutes\' warning, so selling up or throwing up defences the moment an enemy fleet arrived was too easy. Plan ahead.',
      'The Thruster tooltip in the designer now explains that thrusters also set speed on the galaxy map: a fleet travels at the top speed of its slowest ship.',
    ],
  },
  {
    id: '2026-11-10a', date: '10 Nov 2026', title: 'Carriers, fighters and holding the line',
    items: [
      'NEW BLOCK: Fighter bay (6×6, key C). Opens each battle with a squadron of 3 fighters, then launches one every 30 s for as long as the battle lasts, at any range. Fighters circle the nearest enemy ship and shoot it, dogfight enemy fighters, and fly until shot down (600 hp, 45 damage a second).',
      'Fighter bays need a way out: on the hull edge, or a tunnel of empty cells to space. Tunnels can now turn corners; hover a bay in the designer to see its way out.',
      'Point defence reworked: range 80 against missiles, fighters and ships, 15 damage every 0.2 s. It goes for missiles first, then fighters. Lasers hit fighters only 30% of the time.',
      'Cannon range 260 → 340. Missiles have 150 hp.',
      'Ships no longer turn and run to open the range. Once at their distance they hold, turn so the most guns face the enemy, and drift slowly sideways. Pressed too close, they back off still facing the enemy.',
      'NEW STANCE: Skirmisher keeps the old kiting behaviour (turns away and opens the range when pressed). Good for ships with guns on the back or sides.',
    ],
  },
  {
    id: '2026-11-09', date: '9 Nov 2026', title: 'Guided missiles, Battle simulator, start positions',
    items: [
      'NEW BLOCK: Guided missile launcher (135 cr, key G). The same huge missile, but it steers after its target and finds a new one if its target dies.',
      'Missiles fly 15% faster. Point defence is now called Anti-missile point defence, and its tooltip says what it does.',
      'NEW: Battle simulator button in the top bar: test any designs against each other. Nothing is spent.',
      'NEW: Start positions. Pick where each design starts in battle (Front, Middle, Back, Top flank, Bottom flank, or Auto), next to Stance in the designer. Works for defences too.',
      'Designer test battles: add your other designs to your side, to test a new ship together with your fleet.',
      'Routing is now decided by the value of ships left, not their number, so losing lots of cheap ships no longer makes a side flee with its big ships still fighting.',
      'Battles now last up to 8 minutes (was 4).',
      'Shipyard crowding: each new shipyard on a world costs +100% for every 750,000 cr of shipyards already there.',
      'Plasma cannon blocks have 750 hp (was 120), so plasma ships don\'t lose their guns at once.',
      'Plasma bolts no longer fire through friendly defences or friends flying into the line as often.',
      'Fixed: plasma bolts fired in the last 30 s of a battle were invisible in replays.',
    ],
  },
  {
    id: '2026-11-08', date: '8 Nov 2026', title: 'Defences',
    items: [
      'NEW: Defences. Build fixed defences (any design with no thrusters) at your worlds for a fifth of their block price, from the Defences section of the world panel. They never move, always face the enemy with their front, and stand in rows at the world. All are lost if the world falls.',
      'NEW: Defence Designer, with its own test battles where your defences stand in rows as they would at a world.',
      'Shipyards sell for 95% of what you paid (was 50%).',
      'Plasma cannon price 1,500 a unit (was 3,500). Point defence costs 60 (was 30).',
      'Every home world now has a hyperlane leading inward.',
      '"Avoid worlds you don\'t hold" is now off by default, and the move panel explains when it stops your fleet using hyperlanes, with a one-click fix.',
      'The Escort and Brawler stances were removed; ships that used them now fight as Front line.',
      'Designer: new block looks, a clearer weapon table, test against any design in the game, and rename your designs from the world panel.',
      'New shipyard list: star your favourite designs or hide ones you don\'t use.',
      'Designer: right-click an empty cell to pick the Hand tool and drag the view.',
    ],
  },
  {
    id: '2026-11-07', date: '7 Nov 2026', title: 'The plasma cannon',
    items: [
      'The heavy laser became the Plasma cannon: a big blue bolt that carves through every ship in its path, FRIEND AND FOE ALIKE, and its blocks explode when destroyed.',
      'Cannon shells fly for 30 s and missiles for 90 s, so misses fly on and can still hit something.',
      'Debris that breaks off a ship is pushed clear of it instead of sitting on top.',
      'Ships look far more detailed up close: lit plating, gun ports, laser crystals, missile tubes and point-defence dishes in red.',
    ],
  },
  {
    id: '2026-11-06', date: '6 Nov 2026', title: 'Stances and weapon balance',
    items: [
      'NEW STANCES: Artillery, Front line, Flanker and Raider, chosen per design in the designer.',
      'Ships keep some space between them, so they can move past each other and you can see the shots.',
      'Weapon prices rebalanced: lasers cost more, cannons less. Point defence is stronger against missiles.',
      'Missile launchers aim at the biggest ship in range.',
    ],
  },
  {
    id: '2026-11-05', date: '5 Nov 2026', title: 'Free-for-all battles and tougher debris',
    items: [
      'NEW: Free-for-all battles. Everyone at a world fights one battle together, each player fighting only the players they are at war with. One siege per world.',
      'Lasers burn through several blocks, often into a second ship.',
      'Debris collides with ships and stays solid for the whole battle.',
      'Hubs are fragile (60 hp): a hit hub breaks the whole ship apart.',
      'Ships are drawn in their player\'s colour in replays, with a flame behind each thruster.',
      'The world panel shows ships and move controls first, with shipyards below (you can fold them away).',
    ],
  },
  {
    id: '2026-11-04', date: '4 Nov 2026', title: 'The game goes live',
    items: [
      'The game is online: log in with the password you were given.',
      'Open seats: if your seat had no name, you pick your own name and colour the first time you log in.',
      'Fixed: a side that routs now loses the battle (routed defenders used to keep their world).',
    ],
  },
];
