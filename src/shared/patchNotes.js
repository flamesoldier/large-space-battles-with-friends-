// Patch notes shown in the game's Patch notes window (owner, Nov 2026). Newest first.
//
// EVERY UPDATE THAT GOES LIVE ADDS AN ENTRY HERE (or adds lines to today's entry), written for
// players: what changed and what it means for them, no code names. `id` must be unique and new
// for each entry; the button shows a "new" badge until a player has opened the newest one.
// History before this file was written back from the commit log, starting when the game went
// live on Railway (4 Nov 2026).

export const PATCH_NOTES = [
  {
    // Version 3.0 (owner, 5 Dec 2026): ONE entry for everything in 3.0. Add or reword lines here for each change;
    // don't add separate dated entries. Set the date when 3.0 goes live.
    id: '2026-v3', date: '6 Dec 2026', title: 'Version 3.0',
    items: [
      "Research: press Research at the top. You start with lasers, rockets (missile launchers), thrusters and armour; everything else is researched. Point defence comes first (2¼ hours), then two branches: weapons (cannons, auto guns, guided missiles and fighter bays, then plasma, flak, shields and horror pods, then the Doomsday engine) and economy (biosphere domes, then cloning vats, then merchant shipyards, then pirates, then government). The whole tree takes about 5 days, later items longer.",
      "Research: it never stops and picks for you (weapons first, in a random order), or choose yourself: Research now switches (what you leave keeps its progress), Next queues one. You can pick anything, even something far down the tree: research does what it needs first, by itself, then it. Blocks, designs and buildings you haven't researched are greyed out and can't be built; ships you already have keep their weapons. Militia, your admiral's ready-made ship and hired pirates (once Pirates is researched, any design) aren't limited by research.",
      "Admirals: every world with a shipyard now has an admiral, who arrives with the first shipyard you build there. The admiral leads every ship built on that world as one fleet (ships built while the admiral is away wait at home), and commands a special ship of their own: free, worth up to 10,000 cr, and you can redesign it whenever you like. There are far fewer, bigger fleets on the map. You can give orders at the admiral's home world, at the world the fleet is waiting at, or on the fleet.",
      "Admirals: they choose where to go by themselves, like a commander who knows the war. They learn from every battle how well each ship design really fights (a new design is sized up within a battle or two), so they judge a fleet by the ships that are in it, not by its price. They go after enemy fleets they can take on, cut off enemy fleets raiding your worlds, capture worlds nobody can defend, and work together when a target needs more than one of them. They don't throw a fleet away on a fight it can't win: then they build up at home first, and they come home by themselves for the ships built while they were away. You don't need to be online to fight well.",
      "Admirals: your shipyards come first. An admiral never goes further from their shipyard world than they can get back from before an enemy fleet could attack it, and when a world with shipyards is attacked your admirals drop everything to defend it. Wars are fought over the outer worlds first: admirals take a player's other worlds before going for the worlds where most of that player's shipyards are, and an attack on such a world is prepared first (the fleet sets off within 12 hours), so those battles are the big ones.",
      "Admirals: orders. Attack a world: the admiral goes for it and takes what's in the way, but still thinks: collects the ships waiting at home first if they're needed, defends your shipyards first if they're attacked, and if the world is held too strongly fights elsewhere until the fleet has the strength (your other admirals nearby come to help). Defend a world: the admiral protects it, fighting and capturing nearby but never further away than the fleet can get back from in time. Fight a player and Come home work as before. With no orders, admirals are on Independent command and pick their own targets. Select the admiral's world, the world the fleet is at or the fleet itself to see where it's heading and why; you can rename your admiral too.",
      "Admirals: an admiral never dies. If an admiral's ship is destroyed it teleports out of the battle. If the fleet loses, it falls back home with what's left, collects the new ships there and sets off again. If the admiral's home world falls and the fleet is then beaten, the fleet is gone, and retaking the world and building a shipyard there brings the admiral back.",
      "Admirals: they level up as their fleet destroys enemy ships (200,000 cr for level 2, then 400,000 more for level 3, and so on). Each level doubles what the admiral's ship can be worth and adds 5% to their fleet's ship damage and health and to their world's income (level 1 nothing, level 4 +15%). Only the admiral's own fleet gets it, in their battles: ships waiting at home while the admiral is away don't. The ready-made ship of a very high level admiral (level 7 and up) now keeps up with the fleet, and getting it no longer makes the game pause.",
      "Admirals: Use this ship as the default design for level N (on the admiral's world panel) makes a ship you designed the default for that level: your admirals of that level on the ready-made ship or the old default change to it, and so does every admiral reaching that level later (a level 1 default goes to new admirals). Ships you redesigned by hand stay as they are. Stop turns it off.",
      "Galaxy: bigger galaxies. A game can now have up to 18 players, and new galaxies have about 15 worlds per player (was 7).",
      "Battles: fleets no longer stop and stand in two walls. Front line ships now fight on the move: each flies past an enemy with its guns on it, carries on through the enemy fleet, comes about in a wide arc and goes through again (defences it still fights from a distance). Short-ranged ships on Artillery do the same; long-ranged Artillery still hangs back.",
      "Battles: Flankers, Raiders and Charge ships fight differently too. They wait just ahead of your main fleet until it is about to open fire, then go in together in columns. Raiders fly right through the whole enemy formation, out the far side, and come back through. Flankers out on the ends of your line sweep round the enemy's wing and hit their back row from behind. Charge ships dogfight: they go for the enemy's own Flankers, Raiders and Charge ships first and get on their tails. All of them fly in wide arcs instead of turning on the spot, so you can follow their passes and loops.",
      "Battles: very large battles (tens of thousands of ships) are worked out about twice as fast.",
      "Galaxy: the server now fights battles at different worlds at the same time, so the rest of the galaxy no longer waits while one huge battle is fought, using every processor the server has. Results are exactly the same as before. Big replays are saved in the background, so the game no longer freezes for a moment after a huge battle.",
      "Galaxy: you can keep playing while a battle is being worked out: orders go through straight away instead of waiting for the battle to finish. Only orders that would change that battle (say, building defences at the world being fought over) have to wait until it's over.",
      "Galaxy: while a long battle is worked out the rest of the galaxy waits for it, then catches up in a burst. A yellow \"Catching up\" note at the top now says how far behind the galaxy is, and goes away once everything due has happened. The game page also no longer hangs for a second or two at a time while late-game battles are worked out, and big battles are worked out a little faster (results are exactly the same).",
      "Galaxy: strategic worlds, marked with a coloured ◆ on the map. The admiral raised on one keeps its bonus for good: a Precursor forge gives their fleet +10% ship damage, an Ancient drydock +10% ship health, an Imperial mint +20% income. They lie between the players' home worlds: worth fighting over.",
      "Citizens: a world's income now comes from the people living on it. Every citizen pays 1 cr an hour tax to whoever holds its world, plus 1 cr an hour royalties to the player whose species it is, wherever it lives. Take a world full of someone else's citizens and you get the tax, but they keep the royalties.",
      "Citizens: your home world starts with 2,000 of your own species (4,000 cr an hour). Every other world has its own native species and pays its holder what it used to. Citizens live in biosphere domes: every world gets a new dome every 18 hours, and 1% of the empty housing fills each hour, in the same mix of species already there.",
      "Citizens: on your worlds you can buy biosphere domes (1,410 cr, each making everything 100 citizens need to survive; housing domes are renamed) and cloning vats (6,930 cr, 5 of your own species an hour while there's room). Both pay for themselves in about 40 hours. Vats are how you bring your own species to a world you took; they're destroyed if the world is taken, but domes and citizens stay. A world with nobody living on it (say, after a purge) grows nobody until a cloning vat or a merchant ship brings a species there.",
      "Economy: press Economy at the top to see where your credits came from (tax, royalties, trade, tolls, bounty, pirate loot, gifts) and what you spent them on (shipyards, changing shipyards, merchant shipyards, defences, biosphere domes, cloning vats, pirates, gifts), each with its share of the total. Galaxies started before this count from the moment the update arrived.",
      "Species: you're now an alien species with a random name and a blank portrait. Press Species at the top to rename them and upload a picture of what they look like, which everyone can see. Pictures are shrunk to 256×256 before they're sent, and the organiser can take one down.",
      "Species: when you start, after your name and home world, you name your species and choose what they're good at, for good. Warlords: every bounty you're paid is 10% bigger (100,000 becomes 110,000). Peaceful: your tax and royalty income is 10% bigger, on top of every other bonus (1,000 cr an hour becomes 1,100). Players already in a game choose the next time they play. Everyone's trait shows in the Species window.",
      "Bounty: it now depends on who you destroy. Against a player with as many worlds as you it's 10% of what you destroy, rising to 15% against a player with four times as many worlds (and always 15% for pirates) and falling to 5% against one with a quarter as many. Militia counts as one world. Picking on smaller players pays less.",
      "Starting out: a new guided Basic tutorial starts the first time you log in: it walks you through building your first shipyard and designing its ship, with what to press glowing yellow, explains where weapons and thrusters go and how to test your ship for free, and ends with how to play well: spend all your credits on shipyards straight away, swap a design you don't like with Edit, and build defences if you start losing. Tutorial at the top offers it again any time, or the Advanced tutorial for everything else.",
      "Starting out: four short glowing tours, one each for defences, research, trade and pirates. Pick one under Tutorial at the top and it lights up what to press, step by step, on your own screen. If a design can't be built yet, the last step now says why (not enough credits, unresearched blocks or red issues) instead of always pointing at red issues. The Defences tour now starts you on a small, cheap defence (a few blocks of armour and a laser), then shows you how to arrange it and what blueprints are for. The Defences and Trade tours open the designer on their own ready-made design instead of the last one you drew.",
      "Defences: built the moment you order them (they took 5 minutes).",
      "Starting out: the sample ship the designer opens with for new players now has lasers instead of cannons and point defence (which nobody has researched at the start), so it can be built straight away.",
      "Starting out: everyone starts with 40,000 credits (was 20,000), and before you build anything you can move to any starting world nobody has settled on yet.",
      "Worlds: a world's panel now starts with its shipyards, right under its facts, and each part (shipyards, battle, ships, admirals, defences, citizens, trade) is its own coloured box, so you can tell them apart at a glance. Every part now folds: they all start closed (with their Build buttons and counts still showing), so press a heading to open it; the game remembers which ones you keep open.",
      "Shipyards: no more extra cost for building several shipyards on one world.",
      "Shipyards: Sell is now Edit: change a shipyard to any other design, as often as you like. You pay the difference if the new design is dearer and get nothing back if it's cheaper. It takes 5 minutes. Merchant shipyards have Edit too (the change is at once). Shipyards of the same design on a world now sit in one box: closed, Edit all changes every one of them at once; open it to edit them one by one.",
      "Shipyards: type how many shipyards (or merchant shipyards) you want and build them all in one go.",
      "Shipyards: a shipyard now builds 3 ships every 90 minutes (was 5), and bounty is 5–15% (was 10–20%), so armies grow more slowly and battles stay big without becoming too big for the server to fight.",
      "Ships: every block has three times the health it had (missiles and fighters are unchanged), so battles last longer and there is more time to see the fighting.",
      "Ships: heavy armour costs 9 (was 7) and has 810 health (three times 270; it was 240), so plain armour is worth using again.",
      "Ships: ships fly one and a half times as fast as in version 2 and turn faster, in battle and on the galaxy map alike: a ship has one top speed (up to 33), and every fleet and merchant ship crosses the galaxy one and a half times as fast as before.",
      "Ships: Mirror starts off when you open the ship and defence designers; press Mirror (or M) to turn it on.",
      "Ships: thrusters only work on the outside of a ship: each needs a straight line out (up, down, left or right) through empty space or other thrusters, so you can still stack them. Buried thrusters get a red X in the designer. Armour shot away can uncover one and get it working. Ships already built with hidden thrusters are slower now, on the galaxy map too.",
      "Ships: where thrusters sit now decides how a ship moves. Thrusters out the back push it forward (its top speed and galaxy map speed), out the nose push it backwards (backing off and braking), out the top or bottom push it sideways. Thrusters far from the middle (side thrusters at the nose and tail, or back thrusters spread wide) turn it faster; a block of engines in the middle of the stern turns it slowly. Ships with no nose thrusters back off slowly. The designer shows reverse and sideways speeds, and replays light only the thrusters doing the pushing.",
      "Shields: shield generators give 75% more shield and refill 75% faster.",
      "Weapons: every weapon now has a clear job and a counter, shown in its tooltip in the designer (Best against / Beaten by).",
      "Weapons: lasers fire one huge shot (1,000 damage every 35 s; was 400 every 15 s) that weakens an enemy fleet before it can fire back; their damage over time is still low, so they struggle against big ships.",
      "Weapons: plasma cannons fire every 5 seconds (was 10): the weapon for taking down big ships.",
      "Weapons: point defence costs 135 cr (was 90). Still the answer to missiles and fighters, but no longer the best gun for everything.",
      "Weapons: flak blasts now reach 35 blocks (was 20), against ships and fighters alike, and flak goes for swarms of fighters first: if three or more enemy fighters are bunched together in range, the blast goes off in the middle of them. With no swarm about it goes for lightly armoured ships as before.",
      "Weapons: flak can't hurt a ship whose shield is up (its fragments are too light to get through), and flak cannons stop wasting bursts on them, so shields are the answer to enemy flak.",
      "Weapons: point defence does 45 damage a burst (was 30) to missiles, fighters and ships.",
      "Weapons: lasers never miss fighters any more (they used to miss a third of the time).",
      "Weapons: laser beams and plasma bolts now stop at the first horror they hit (pod horrors and the Aurora, Inferno and Umbra horrors) and do their full damage to it. They used to go straight through, and plasma did only 2,500 to a horror.",
      "Battles: fighters launched from a fortress or a giant ship no longer fly straight out the back through everything behind it: they turn for the enemy as soon as they're clear of the hull, and they go round a big hull of their own side in their way instead of sliding along it or getting stuck between its arms.",
      "Weapons: missiles and guided missiles fly at 66, twice the battle speed of the fastest ships, so nothing can outrun them, but they have 90 health instead of 150, so point defence shoots more of them down.",
      "Weapons: cannons fire every 3 seconds instead of every 9, and cost 300 instead of 120.",
      "Weapons: the Doomsday Interdimensional Rift Engine costs 300,000 instead of 150,000.",
      "Weapons: the Doomsday Interdimensional Rift Engine's green projectiles now hurt every ship they blow up next to, yours and your allies' included, like a horror pod's burst (before, your own ships stopped them but took no damage). Horrors still feel nothing.",
      "Weapons: new Interdimensional horror pod (10×10, 1,500 cr, researched with plasma, flak and shields). It has no attack. When it's destroyed, or its ship's hub is, it bursts in a spray of green projectiles that hurt every ship nearby, yours included, and an interdimensional horror crawls out: a slow, heaving green mass of tentacles and gnashing mouths, about as strong as 5,000 cr of warships, that circles the nearest ship of any fleet, friend or foe, and shoots green bolts from its three big mouths, each covering its own third of the space round it: a ship on one side takes fire from one mouth, but a horror surrounded by enemies fires from all three at once. Best when you're outnumbered. A pod counts as a weapon: a ship that has lost its guns but still has a whole pod stays in the fight until it's destroyed and its pod bursts (before, it gave up as a disarmed wreck and the pod usually never burst).",
      "Horrors: nothing interdimensional can hurt them (pod and rift projectiles, rift engines exploding), but every other weapon can. A Doomsday rift lets 5 horrors through every time it releases its projectiles. Nobody wins a battle while a horror is left alive; if the horrors beat every side, they take the world and sit there with however many are left, like militia, until someone kills them all. Horrors steer round ships and wreckage and never pass through them. When one dies it bloats and bursts, spraying 60 green projectiles that hurt every ship nearby, whichever side. Worlds held by horrors are green on the map.",
      "Diplomacy: four levels instead of two: Allied, Trading, Neutral and At war. Only players at war fight; fleets never attack or fly through the worlds of a player you're at peace with. Moving to a friendlier level needs both players to agree, and either one can drop to a lower level alone. Everyone starts at war.",
      "Trade: every world makes one resource and wants three, one common, one uncommon and one rare (8 common, 4 uncommon and 2 rare resources: Helium-3 and Antimatter), and every resource is wanted by about as many worlds as the others of its kind. On the Trade screen a mark beside each world shows how rare what it makes is (hollow grey ring common, blue triangle uncommon, gold star rare); click any world and every world that wants what it makes glows orange, with the nearest listed. While you create a route, the worlds you can add next have a green ring and the word Add, the last stop a red ring and Remove, and every resource on it that finds a match is ticked in green, so you can see what still needs matching. The Trade button at the top now shows all your routes, what each trip brings and the trips still out. Build a merchant shipyard on a world (3× the price of its ship), design a merchant ship with Cargo holds and/or Cloning vats, then create the world's trade route on the new Trade screen, through as many worlds as you like (a longer route takes longer to come home). Every 90 minutes each merchant shipyard sends its ship along it (a world's merchant ships sail together) and it comes back with credits: 100 a cargo hold, plus 100 / 200 / 400 for each common / uncommon / rare resource one world on the route makes and another wants. A one-hold hauler pays for itself in about 10 hours on a good route.",
      "Trade: routes can pass through your own worlds and those of your allies and trading partners. Each world on a route held by another player takes a 5% toll of the trip's profit. Cloning vats on merchant ships cost 2,500 a unit and make 5 of your citizens at every world on the route each trip. Build merchant shipyard is greyed out until the world has a trade route (hover it to see why), so create the route first.",
      "Piracy: press Pirates at the top to hire pirate ships from any ship design in play, anyone's, at exactly the ship's price. Pirates don't travel: send a pirate fleet to lie in wait for another player's merchants and every time they set off it attacks them, or send it into an upcoming battle to fight for any player you choose. Nobody is shown who hired them: battles and replays just say Pirates. The Hire button shows the total for the number you type.",
      "Piracy: pirates still fighting when no merchant ship is left (destroyed or escaped) take everything the trip would have earned, tolls included, plus one free cloning vat for every cloning vat unit they rob (the route's citizens are never made, and escaped ships don't sail). Unarmed merchants lose to any armed pirate; to beat armed ones pirates usually need more than the value of the merchants' weapons. If the pirates are beaten or run, every surviving merchant ship sails on, earning less for every cargo hold and vat they lost. Pirates keep robbing a world's merchants until you recall them or they're beaten; beaten pirates come back to your Pirates screen. Pirates earn no bounty, and whoever destroys pirate ships always gets the full 20%.",
      "Governments: research Government (after Pirates) and pick one in the Research window. Commonwealth: your admirals get +5% ship damage, ship health and income for every species past the first living on their home world. Purist Regime: double royalties from your own species, and drive a species that isn't yours off one of your worlds. Liberation Front: your species is born twice as fast everywhere (growth, cloning vats and merchants' vats), and it can take up arms, as ships guarding your or your allies' worlds for good, or rising up on a world you're at war with. Your choice is for good: it can't be changed later.",
      "Horrors from another dimension (the governments' units): the Aurora, Inferno and Umbra horrors are creatures from other dimensions. Each lives only while its summoning unit holds: once 40 of the unit's blocks are shot away (or its ship is destroyed) it is torn back where it came from. The units are as fragile as frame, so build them deep inside a well-armoured ship. Each has its own death: the Aurora horror's halo shatters, her body burns away into light, her wings shed every feather from the shoulders out to the tips, each burning away as it drifts, and her sword falls from her hand and bursts into splinters; the Inferno horror blows apart in a fireball, its wings burning down to the bones and its skull flung away; the Umbra horror breaks like the mirror she came through, into slivers of glass, the petals of her gown drifting away and burning out, her talons snapping shut, her crown turning slowly off and her burning eyes left hanging in the dark, blinking once before they go out.",
      "Commonwealth unit: the Dimension Aurora Horror's summoning circle (20×20, 8,000 cr, Commonwealth players only). At the start of every battle each circle summons a Dimension Aurora Horror, glowing white and gold with great feathered wings, a trailing robe and a sword of light (44,000 health). She flies to an enemy ship, pulls up and hangs in the air facing it, and strikes three times: a cut, a backhand cut, then a two-handed thrust (1,000 damage each, a combo every 3 seconds). Each stroke flies straight from her blade like a laser and lands on the first block in its way. Every 30 seconds she spreads her wings, holds out her free hand and gives the friendly ship within 800 blocks that's being hit hardest a white shield as strong as one shield generator's. It never refills; once it's used up that ship can be given another.",
      "Liberation Front unit: the Dimension Inferno Horror's summoning gate (20×20, 11,500 cr, Liberation Front players only). At the start of every battle each gate summons a Dimension Inferno Horror: a great red-scaled beast, bigger than the other horrors, with bat wings, a horned head and a long bladed tail that snakes after it. It has 1.5× the Aurora horror's strength (66,000 health). Every 3 seconds it turns on an enemy within 80 blocks, hangs in the air, draws breath (the fire rises up its throat) and sweeps a stream of twelve fireballs across it from its jaws. The fireballs only burn enemies, and burst on the first hull they reach (a ship right in front of it no longer looks as if they fly through it). Killed, it burns down to its glowing bones, its heart the last light to go out. Every 30 seconds it gives the friendly ship within 800 blocks that hits hardest fury: +30% damage for the rest of the battle (the ship glows red and gold).",
      "Purist Regime unit: the Dimension Umbra Horror's summoning mirror (20×20, 6,500 cr, Purist Regime players only). At the start of every battle each mirror summons a Dimension Umbra Horror, from a dimension of pride, beauty and deadliness: a pale crowned figure in a gown like a dark flower, a long tail of black hair behind her, who drags herself along on arms too long for her, each ending in four talons, with two long bony appendages folded along her gown. She has fewer hit points than the Aurora horror (30,000) but is faster: when she reaches an enemy ship she leaps onto its hull, hooks her two bony appendages into it to hold on (the ship carries her along) and tears at it with a quick burst of five claw strikes, left and right in turn, each at a different block and doing 900 to it, then lets go and crawls on. She has no ranged attack. Her look and every one of her movements were redrawn: she turns head first with her gown and hair swinging out behind, and her hands stay where she plants them as she hauls herself past. Every 30 seconds she curses the enemy ship within 800 blocks that hits hardest: −30% damage for the rest of the battle (the ship glows violet).",
      "Screens: the horrors' summoning units were redrawn with far more detail, in battle and in the designer. The Aurora horror's circle is white marble with gold corner stars, a ring of engraved gold runes that light up in turn, a channel where aurora light (gold, sea green, rose) ripples round with motes of light, and her emblem of a sword and two feathered wings. The Inferno horror's gate is basalt split by breathing lava cracks, with bone horns at its corners, a ring of burning runes and a pit of red scales with three molten claw gashes round a great slit eye that looks about and blinks; embers drift out of it. The Umbra horror's mirror has a beaded silver frame edged with thorns, a crown on its crest and pink gems, violet mist turning in its glass round her rune in a ring of smaller runes, and a sheen of light sliding across it; once destroyed its glass is shattered.",
      "Support units: the Aurora, Inferno and Umbra horrors are support units. A ship can hold only one creature's gift at a time (an Aurora horror's white shield, an Inferno horror's fury or an Umbra horror's curse), so each creature picks a ship that has none.",
      "Battles: the Aurora and Umbra horrors' strikes stop on the first block they meet, so they never reach a block behind armour until the armour in front is gone.",
      "Rebellions: purged or incited citizens rise up as a fleet worth 72 hours of what they paid (natives as militia, a player's species as that player's ships) and fight for the world after the usual 3-hour wait; anyone can still send ships. Rebels who win take the world and stay there for good. Purging another player's species declares war on them; taking up arms never declares war. Rebel fleets are their player's designs, topped up with militia ships when those can't use all the money.",
      "Phones: every screen is now behind one Menu button at the top right, as a list that says what each one does. The panel under the map folds away (tap Hide, or any empty space) so the map gets the screen, and tapping a world brings it back; Taller makes it bigger. Buttons are thumb-sized. Hold a finger on almost anything to read the help a mouse gets by hovering. In the designers: All blocks lists every block with what it does, a magnifier shows the squares under your finger while you draw, Undo and Redo sit on the grid, and the tools no longer need swiping. Nothing changes on a computer.",
      "Fighters: fighters now hunt enemy fighters. Any enemy fighter within about 400 blocks gets chased down (with a burst of speed until it's in gun range) and dogfought; with none about, fighters go for ships as before.",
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
