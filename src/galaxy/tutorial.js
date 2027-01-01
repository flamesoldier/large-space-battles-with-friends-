// The Tutorial window (owner, 23 Nov 2026: "my friends want a tutorial… a button to click that
// takes them to the tutorial"; he chose a step-by-step guide that only opens from its button).
// Written for players, no code names. Every number comes from the rule files, so the guide stays
// right when a price or a timing changes. `click` is 'Click' or 'Tap' (phones).

import {
  SHIPYARD_INTERVAL_MIN, SHIPS_PER_BUILD, SHIPYARD_PRICE_MULT, DEFENSE_PRICE_SHARE,
  EDIT_HOURS, DEFENSE_BUILD_HOURS, defenceReadyText, PLANET_INCOME_BASE,
  PLANET_INCOME_PER_LANE, STARTING_CREDITS, NEUTRAL_GARRISON_BASE, NEUTRAL_GARRISON_HOURS,
  HOME_CITIZENS, CITIZEN_TAX, CITIZEN_ROYALTY, DOME_CAPACITY, DOME_PRICE, VAT_PRICE, VAT_RATE, AUTO_DOME_HOURS, POP_GROWTH,
  BUILDING_PAYBACK_HOURS, BOUNTY_MIN, BOUNTY_EVEN, BOUNTY_MAX, BOUNTY_SPAN,
  MERCHANT_SHIPS, MERCHANT_INTERVAL_MIN, TOLL_SHARE, CLONES_PER_VAT, MERCHANT_YARD_MULT, VATS_PER_FREE_VAT,
  COMMONWEALTH_SPECIES_BONUS, COMMONWEALTH_REFUGEES, PURIST_ROYALTY_MULT, REBEL_HOURS,
} from '../shared/economy.js';
import { BATTLE_HOLD_MIN, BATTLE_MAX_TIME, LOCK_HOURS, PLAN_NOTICE_HOURS } from '../world/rules.js';
import { ADMIRAL_SHIP_VALUE, ADMIRAL_FIRST_LEVEL, ADMIRAL_LEVEL_BONUS, BOONS } from '../shared/flagship.js';
const pc = (x) => `${Math.round(x * 100)}%`;
import { TECH, RESEARCH_HOURS } from '../world/research.js';
import { TRAITS } from '../world/traits.js';
import { BT, BLOCKS, ANGEL, DRAGON, WITCH, SUPPORT, SUMMON_BREAK } from '../shared/blocks.js';

const n = (v) => Math.round(v).toLocaleString('en-AU');
const pct = (v) => `${Math.round(v * 100)}%`;
const mins = (h) => { const m = Math.round(h * 60); return m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : `${n(m / 60)} hours`; };
const holdText = BATTLE_HOLD_MIN % 60 ? `${BATTLE_HOLD_MIN} minutes` : `${BATTLE_HOLD_MIN / 60} hours`;
const buildText = SHIPYARD_INTERVAL_MIN % 60 ? `${SHIPYARD_INTERVAL_MIN} minutes` : `${SHIPYARD_INTERVAL_MIN / 60} hours`;
const lanes = (k) => n(PLANET_INCOME_BASE + PLANET_INCOME_PER_LANE * k);

// Small original pictures, drawn in the page's own colours.
const W = (body) => `<svg class="tut-art" viewBox="0 0 320 110" role="img" aria-hidden="true">${body}</svg>`;
const world = (x, y, r, c, ring = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="0.9"/>${ring}`;
const lane = (x1, y1, x2, y2, c = 'rgba(140,170,210,0.55)', w = 2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}"/>`;
const label = (x, y, t, c = 'var(--dim)', a = 'middle') => `<text x="${x}" y="${y}" fill="${c}" font-size="10" text-anchor="${a}" font-family="var(--mono)">${t}</text>`;
const arrow = (x1, y1, x2, y2, c, dash = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="2.5" ${dash ? `stroke-dasharray="${dash}"` : ''} marker-end="url(#tut-head-${c === 'var(--signal)' ? 'w' : 'a'})"/>`;
const heads = `<defs><marker id="tut-head-a" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--azure)"/></marker><marker id="tut-head-w" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--signal)"/></marker></defs>`;
const MINE = 'var(--azure)', THEM = 'var(--ember)', MILITIA = '#6e7a8c';

const ART = {
  welcome: W(`${heads}${lane(40, 60, 110, 30)}${lane(110, 30, 190, 55)}${lane(190, 55, 270, 35)}${lane(110, 30, 130, 90)}${lane(190, 55, 230, 92)}
    ${world(40, 60, 13, MINE)}${world(110, 30, 8, MINE)}${world(130, 90, 7, MILITIA)}${world(190, 55, 9, MILITIA)}${world(230, 92, 7, MILITIA)}${world(270, 35, 13, THEM)}
    ${arrow(118, 34, 165, 50, MINE)}${label(40, 88, 'you', MINE)}${label(270, 63, 'an enemy', THEM)}${label(190, 80, 'militia')}`),
  income: W(`${lane(70, 55, 160, 55)}${lane(160, 55, 250, 25)}${lane(160, 55, 250, 85)}${lane(160, 55, 160, 100)}${lane(160, 55, 160, 10)}
    ${world(70, 55, 15, MINE)}${world(160, 55, 11, MINE)}${world(250, 25, 6, MILITIA)}${world(250, 85, 6, MILITIA)}
    ${label(70, 88, `home ${n(HOME_CITIZENS * (CITIZEN_TAX + CITIZEN_ROYALTY))}/h`, MINE)}${label(205, 52, `4 lanes: ${lanes(4)}/h`, 'var(--ink)', 'start')}`),
  yards: W(`<rect x="30" y="25" width="70" height="60" rx="4" fill="none" stroke="var(--azure)" stroke-width="2"/>${label(65, 50, 'shipyard', MINE)}${label(65, 66, '×3', 'var(--ink)')}
    <circle cx="160" cy="55" r="26" fill="none" stroke="var(--line)" stroke-width="5"/><path d="M160 29 A26 26 0 1 1 134 55" fill="none" stroke="var(--azure)" stroke-width="5"/>${label(160, 59, buildText.replace(' minutes', ' min'), 'var(--ink)')}
    ${[0, 1, 2].map((r) => [0, 1, 2, 3, 4].map((c) => `<rect x="${215 + c * 15}" y="${30 + r * 18}" width="10" height="7" fill="var(--azure)" opacity="0.85"/>`).join('')).join('')}${label(250, 100, `${SHIPS_PER_BUILD * 3} ships, one fleet`, 'var(--ink)')}`),
  design: W(`${(() => { // a little ship on a grid: armour skin, hub, guns at the nose (right), thrusters at the back
    const cell = { A: '#5c7ea3', H: '#86e8ff', F: '#90a6c0', T: '#3d434f', C: '#9aa1ab', L: '#d8f4ff' };
    const rows = ['..AAAAAAA..', '.AFFFFFFCA.', 'TAFFHFFFFLA', 'TAFFFFFFFCA', 'TAFFFFFFFLA', '.AFFFFFFCA.', '..AAAAAAA..'];
    let s = '';
    rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') s += `<rect x="${78 + i * 12}" y="${12 + j * 12}" width="11" height="11" fill="${cell[ch]}"/>`; }));
    return s;
  })()}${label(222, 52, 'nose →', 'var(--ink)', 'start')}${label(222, 66, 'faces the enemy', 'var(--dim)', 'start')}${label(40, 52, 'thrusters', 'var(--dim)')}`),
  fleets: W(`${heads}${lane(30, 60, 110, 60)}${lane(110, 60, 190, 60, 'var(--bad)', 3)}${lane(190, 60, 290, 60)}${lane(110, 60, 150, 100)}
    ${world(30, 60, 10, MINE)}${world(110, 60, 10, MINE)}${world(150, 100, 6, MINE)}${world(190, 60, 10, THEM)}${world(290, 60, 10, THEM)}
    ${arrow(118, 52, 160, 52, MINE)}${label(150, 40, 'front line', 'var(--bad)')}${label(70, 85, 'one hop at a time', 'var(--ink)')}`),
  dest: W(`${heads}${lane(40, 70, 120, 40)}${lane(120, 40, 200, 70)}${lane(200, 70, 280, 40)}${lane(40, 70, 70, 100)}
    ${world(40, 70, 11, MINE)}${world(70, 100, 6, MINE)}${world(120, 40, 8, MILITIA)}${world(200, 70, 8, THEM)}${world(280, 40, 12, THEM, '<circle cx="280" cy="40" r="18" fill="none" stroke="var(--signal)" stroke-width="1.5"/>')}
    <path d="M50 64 Q160 -10 266 38" fill="none" stroke="var(--signal)" stroke-width="2" stroke-dasharray="6 5" marker-end="url(#tut-head-w)"/>${label(280, 75, 'destination', 'var(--signal)')}`),
  siege: W(`${world(160, 55, 14, THEM)}<circle cx="160" cy="55" r="30" fill="none" stroke="var(--warn)" stroke-width="2" stroke-dasharray="4 4"/>
    ${[[100, 30], [95, 60], [105, 88]].map(([x, y]) => `<path d="M${x} ${y} l-12 -5 l0 10 z" fill="var(--azure)"/>`).join('')}${[[220, 40], [225, 72]].map(([x, y]) => `<path d="M${x} ${y} l12 -5 l0 10 z" fill="var(--ember)"/>`).join('')}
    ${label(160, 104, `battle in ${holdText}`, 'var(--warn)')}`),
  defence: W(`${world(270, 55, 14, MINE)}${[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => `<rect x="${215 - r * 26}" y="${14 + c * 24 + (r % 2) * 12}" width="14" height="10" fill="${r === 0 ? '#41597a' : '#5c7ea3'}" stroke="var(--azure)" stroke-width="1"/>`).join('')).join('')}
    ${[[54, 35], [44, 65], [59, 90]].map(([x, y]) => `<path d="M${x} ${y} l-14 -5 l0 10 z" fill="var(--ember)"/>`).join('')}${label(80, 104, defenceReadyText(mins), 'var(--ink)')}`),
  allies: W(`${lane(70, 55, 160, 55)}${lane(160, 55, 250, 55)}${world(70, 55, 14, MINE)}${world(250, 55, 14, '#8fe04a')}${world(160, 55, 9, MILITIA)}
    ${label(70, 90, 'you', MINE)}${label(250, 90, 'your ally', '#8fe04a')}${label(160, 25, 'attack together', 'var(--ink)')}`),
  replays: W(`${[['#ffd35c', 'Legendary'], ['#e879f9', 'Epic'], ['#ff7a45', 'Huge'], ['#5aaeff', 'Large'], ['#5fd39a', 'Medium'], ['#8b98ad', 'Small']].map(([c, t], i) => `<rect x="${20 + (i % 3) * 100}" y="${22 + Math.floor(i / 3) * 40}" width="88" height="26" rx="4" fill="none" stroke="${c}" stroke-width="${i ? 1.5 : 3}"/>${label(64 + (i % 3) * 100, 39 + Math.floor(i / 3) * 40, t, c)}`).join('')}`),
};

/** The guide's pages, in order: { title, art, html }. */
export function tutorialPages(click = 'Click') {
  return [
    { title: 'Welcome to the galaxy', art: ART.welcome, html: `
      <p>Large Space Battles with Friends is a space strategy game that <b>plays itself while you're away</b>. You never steer fleets or fight battles by hand. Your part is the big decisions:</p>
      <ul><li><b>Designing ships</b>, block by block.</li><li><b>Where you build shipyards</b>, the factories that make those ships.</li><li><b>Which way you push</b>, by giving your <b>admirals</b> orders.</li><li><b>Diplomacy</b>: who you ally with, and who you turn on.</li></ul>
      <p>Your ships fly off and fight by themselves, day and night, and every battle is saved as a replay you can watch. Use <b>Next</b> to step through this guide; the <b>Tutorial</b> button at the top brings it back any time. It also has four short glowing tours, for defences, research, trade and pirates, that light up what to press on your own screen.</p>` },

    { title: 'Worlds and credits', art: ART.income, html: `
      <p>The map is a galaxy of worlds joined by <b>hyperlanes</b> (the bright lines). Each world you hold pays credits every hour into one shared pot. Your <b>Credits</b> and <b>Income</b> are at the top of the screen.</p>
      <ul><li>A world's income comes from its <b>citizens</b> (next page). Your <b>home world</b> starts with ${n(HOME_CITIZENS)} of your own species, paying you ${n(HOME_CITIZENS * (CITIZEN_TAX + CITIZEN_ROYALTY))} cr an hour.</li>
      <li>Every other world starts with ${n(PLANET_INCOME_BASE)} citizens, plus ${n(PLANET_INCOME_PER_LANE)} for each hyperlane it has, so it pays whoever holds it ${lanes(1)} cr/h with 1 lane, ${lanes(3)} with 3, ${lanes(5)} with 5. Crossroads are worth more, but they're harder to hold because enemies can come from more directions.</li>
      <li>You start with ${n(STARTING_CREDITS)} cr.</li>
      <li>Before you build anything you can <b>move to another starting world</b> nobody has settled on yet: the game offers it when you first log in.</li></ul>
      <p>${click} any world to see its panel on the right: who holds it, its income, its ships and its shipyards. ${click} empty space to go back to your overview.</p>` },

    { title: 'Citizens and species', art: ART.income, html: `
      <p>Every player is their own <b>species</b>. You get a random species name and a blank portrait: press <b>Species and population</b> at the top to rename them and upload a picture of what they look like. Everyone can see it.</p>
      <p>When you start you also choose what your species is good at, for good: <b>Warlords</b> get ${Math.round(TRAITS.warlords.bounty * 100)}% more bounty, <b>Peaceful</b> species ${Math.round(TRAITS.peaceful.income * 100)}% more tax and royalty income, on top of every other bonus.</p>
      <ul><li>Every citizen pays <b>${n(CITIZEN_TAX)} cr/h tax</b> to whoever holds its world, and <b>${n(CITIZEN_ROYALTY)} cr/h royalties</b> to the player whose species it is, <b>wherever it lives</b>. So your own citizens on your own worlds pay you double, and if someone takes a world full of your citizens, they get the tax but you keep the royalties.</li>
      <li>Only your home world starts with your species. Every militia world has its own native species, who pay no royalties to anyone.</li>
      <li>Citizens live in <b>biosphere domes</b>, each making the air, water and food for ${n(DOME_CAPACITY)} of them. Every world gets a new dome by itself every ${AUTO_DOME_HOURS} hours, and ${pct(POP_GROWTH)} of the empty housing fills each hour, in the same mix of species already there.</li>
      <li>On your world's panel, under <b>Citizens</b>, type how many more <b>biosphere domes</b> (${n(DOME_PRICE)} cr each) or <b>cloning vats</b> (${n(VAT_PRICE)} cr each) you want and press <b>Build</b>. A vat makes ${n(VAT_RATE)} of <b>your own</b> species an hour while there's room: it's how you bring your species to a world you took. Both pay for themselves in about ${BUILDING_PAYBACK_HOURS} hours. If the world is taken, its vats are destroyed but its domes and citizens stay.</li></ul>` },

    { title: 'Shipyards: where ships come from', art: ART.yards, html: `
      <p>You don't buy ships one at a time. You buy a <b>shipyard</b> for one design, and it builds that ship <b>for free, forever</b>.</p>
      <ul><li>Select one of your worlds, open <b>Shipyards</b> and press <b>Build</b>. Pick a design (or make a new one), type <b>How many</b> and buy them in one go.</li>
      <li>Every ${buildText}, <b>all the shipyards on a world build at the same moment, ${SHIPS_PER_BUILD} ships each</b>. The ships fly with that world's <b>admiral</b> (next page).</li>
      <li>A shipyard costs ${SHIPYARD_PRICE_MULT}× the price of its ship, however many a world already has.</li>
      <li><b>The first shipyard on a world brings it an admiral</b>, so more worlds with shipyards means more admirals and more fleets.</li>
      <li><b>Edit</b> changes a shipyard to another design, as often as you like: you pay the difference if the new one is dearer and get nothing back if it's cheaper. It takes ${mins(EDIT_HOURS)}.</li>
      <li>If an enemy takes the world, <b>its shipyards are destroyed</b>.</li></ul>` },

    { title: 'Designing ships', art: ART.design, html: `
      <p>In the shipyard window choose <b>Design a new ship…</b> to open the <b>Ship Designer</b>. You paint the ship block by block, and its price is the price of its blocks.</p>
      <ul><li>Every ship needs exactly <b>one hub</b>, and every block must connect to it. The hub is fragile: protect it, because if it goes, the ship falls apart.</li>
      <li><b>Thrusters</b> move it: out the back pushes it forward, out the nose backwards, out the top or bottom sideways, and thrusters far from the middle turn it faster; <b>weapons</b> fight; <b>armour</b> and frame hold it together. Hover over (or ${click.toLowerCase()}) a block in the palette to see what it does.</li>
      <li>The <b>nose</b> is the right-hand side of the grid. A gun can fire in any direction where its shot wouldn't pass through its own ship, so guns on the edge cover more.</li>
      <li>Pick a <b>stance</b>: how the ship behaves in battle (Front line, Artillery, Flanker, Raider, Charge, Skirmisher).</li>
      <li>Changed your mind later? <b>Fleet and admirals</b> at the top of the screen changes the stance and start position of every ship of a design you already have in play, at once, and of each admiral's ship; it also lists every admiral with their orders, which you can change there.</li>
      <li>Press <b>Test battle</b> to try the design before you pay. The <b>Battle simulator</b> button at the top pits any designs against each other, for free.</li></ul>` },

    { title: 'Research', art: ART.design, html: `
      <p>You start with <b>lasers, rockets (missile launchers), thrusters and armour</b>. Everything else has to be researched first: press <b>Research</b> at the top to see the tree.</p>
      <ul><li>First <b>point defence</b> (${TECH.pd.hours} hours): the answer to rocket fleets.</li>
      <li>Then two branches. <b>Weapons</b>: cannons, auto guns, guided missiles and fighter bays (${TECH.cannon.hours} hours each), then plasma, flak, shields and horror pods (${TECH.plasma.hours} each), then the <b>Doomsday engine</b> (${TECH.doomsday.hours}). Each step opens when everything before it is done. <b>Economy</b>: biosphere domes (${TECH.dome.hours}), cloning vats (${TECH.vats.hours}), merchant shipyards (${TECH.merchant.hours}), pirates (${TECH.pirates.hours}), government (${TECH.gov.hours}).</li>
      <li>Research never stops and picks for you (weapons first). To choose yourself, press <b>Research now</b> (what you leave keeps its progress) or <b>Next</b> on <b>any</b> item: if it needs others first, research does those first by itself, then it (pick Trade's merchant shipyards on day one and it researches the way there). The whole tree takes about ${Math.round(RESEARCH_HOURS / 24)} days.</li>
      <li>Blocks you haven't researched are <b>greyed out</b> in the designers, and a design using one can't be built (as a ship, defence or merchant ship; hired pirates can be any design once Pirates is researched). Ships you already have keep their weapons.</li></ul>` },

    { title: 'Admirals lead your fleets', art: ART.fleets, html: `
      <p>Every world with a shipyard has an <b>admiral</b>, who commands a special ship of their own and leads <b>every ship built on that world</b> as one fleet, <b>along the hyperlanes, one world at a time</b>, deciding again at every world reached. Ships built while the admiral is away wait at home: they can't leave without their admiral.</p>
      <ul><li>With no orders, admirals <b>choose their own targets</b> like commanders who know the war. They learn from every battle how well each ship design really fights (a new design is sized up within a battle or two), so they judge a fleet by the ships that are in it, not by its price. They go after enemy fleets they can take on, cut off enemy fleets raiding your worlds, capture worlds nobody can defend, and don't throw their fleet away on a fight they can't win: then they build up at home first. They come home by themselves for the ships built while they were away. Your admirals work together: when one target needs more than one of them, others join in. <b>So you don't need to be online to fight well</b>: orders only say where you want an admiral, not how well they do.</li>
      <li><b>Your shipyards come first.</b> An admiral never goes further from their shipyard world than they can get back from before an enemy fleet could attack it, and when one of your worlds with shipyards is attacked your admirals drop everything to defend it. Wars are fought over the outer worlds first: admirals take a player's other worlds before the worlds where most of that player's shipyards are, and an attack on such a world is prepared first (the fleet sets off within ${PLAN_NOTICE_HOURS} hours).</li>
      <li><b>Admirals never die.</b> Just before an admiral's ship would be destroyed in a battle, it teleports out. If the fleet loses, it falls back home with whatever survived, collects the ships waiting there and sets off again. If the admiral's home world falls and the fleet is then beaten, the fleet is gone; retake the world and build a shipyard there to bring the admiral back.</li>
      <li><b>Admirals go up in level</b> as their fleet destroys enemy ships: ${n(ADMIRAL_FIRST_LEVEL)} cr for level 2, then twice as much again for each level after. An admiral's ship starts at ${n(ADMIRAL_SHIP_VALUE)} cr and each level doubles what it can be worth. <b>Redesign the admiral's ship…</b> on their world's panel lets you build your own (it's free), and <b>Admiral designs</b> at the top of the screen sets the ship for each level, even before an admiral gets there.</li>
      <li><b>Every level after the first adds ${pc(ADMIRAL_LEVEL_BONUS)}</b> to the damage and the health of the ships in the admiral's fleet and to their world's income (level 4: +${pc(3 * ADMIRAL_LEVEL_BONUS)} of each). Only the admiral's own fleet gets it, and only in their battles: ships waiting at home while the admiral is away don't, and in a battle with several admirals each one's bonus goes to their own ships.</li>
      <li><b>Strategic worlds</b> (a coloured ◆ on the map) give the admiral raised there a bonus of their own for good: ${Object.values(BOONS).map((B) => `${B.name} +${pc(B.add)} ${B.what}`).join(', ')}. Take one and build a shipyard on it.</li>
      <li>A small arrow on the map shows where each of your admirals waiting at a world goes next.</li>
      <li>Fleets on the map are arrows in their owner's colour. <b>The bigger the arrow, the more valuable the fleet</b>, compared with the most valuable fleet on the map right now, so the really big armies stand out at any stage of the game.</li>
      <li>Lanes between players at war glow <b style="color:var(--bad)">red</b>: that's the front line.</li>
      <li>If an enemy fleet is heading for one of your worlds, <b>your ships there stay to defend it</b>.</li>
      <li>A fleet won't set off for a battle it would arrive too late for. It picks one it can make, or moves up and waits.</li></ul>` },

    { title: 'Giving your admirals orders', art: ART.dest, html: `
      <p>Want to push in one direction? Select one of your worlds and find its <b>Admiral</b>, or select the admiral's fleet on the map, or the world it's waiting at: the orders are there too.</p>
      <ul><li><b>Attack…</b>: ${click.toLowerCase()} an enemy or militia world on the map. The admiral fights anything in the way, and once it's taken goes back to independent command. Admirals still use their heads: they collect the ships waiting at home first if they need them, defend your shipyards first if they come under attack, and if the world is held too strongly they fight elsewhere until they have the strength (the orders say so). Your admirals without orders nearby come to help when one would be too weak alone.</li>
      <li><b>Defend…</b>: ${click.toLowerCase()} one of your or your allies' worlds. The admiral protects it: fights and captures nearby, but never goes further than the fleet can get back from before an enemy fleet could attack it.</li>
      <li><b>Fight a player</b>: the admiral goes for that player's worlds, choosing among them, whatever is in the way.</li>
      <li><b>Come home</b>: the admiral comes back to collect the ships built while the fleet was away, then carries on.</li>
      <li><b>Independent command</b>: the admiral picks the targets again. <b>Rename</b> gives your admiral a name of your choosing.</li></ul>` },

    { title: 'Sieges and battles', art: ART.siege, html: `
      <p>When a fleet reaches a world it attacks, it starts a <b>siege</b>. The battle waits <b>${holdText}</b>, so both sides can send more ships. A ring round the world counts down.</p>
      <ul><li>When it starts, <b>everyone there fights everyone they're at war with</b>, in one battle that lasts up to ${n(BATTLE_MAX_TIME / 60)} minutes. The server fights it out by itself.</li>
      <li>If the attackers win, they take the world. Its shipyards and defences are destroyed and its income goes to the winner. Beaten fleets fall back.</li>
      <li>You earn a <b>bounty</b> on the value of the enemy ships and defences <b>you</b> destroy: ${pct(BOUNTY_EVEN)} against a player with as many worlds as you, up to ${pct(BOUNTY_MAX)} against one with ${BOUNTY_SPAN}× as many, down to ${pct(BOUNTY_MIN)} against one with ${BOUNTY_SPAN}× fewer. Militia and pirates always pay ${pct(BOUNTY_MAX)}. Picking on smaller players pays less. A ship several players shot at is shared out by how much damage each did to it, so allies each earn their own.</li>
      <li><b>Taking turns:</b> once a world beats off an attack, the world that attacked can't attack it again until it gets attacked back from there, or for <b>${LOCK_HOURS} hours</b> at most, so no world stays safe for good by never striking back. The world panel shows this as <b>Can't attack</b> and <b>Safe from</b>, with how long is left.</li>
      <li><b>Militia</b> worlds are how everyone grows at the start. They're well defended (${n(NEUTRAL_GARRISON_BASE)} cr of ships plus ${NEUTRAL_GARRISON_HOURS} hours of the world's income), so the first attack often needs a second wave.</li></ul>` },

    { title: 'Defences', art: ART.defence, html: `
      <p>See a big fleet coming? Build <b>defences</b>: guns that stay at the world and fight every battle there.</p>
      <ul><li>On your world's panel, press <b>Build</b> next to Defences, then <b>Design a new defence…</b> (a defence is a design with <b>no thrusters</b>).</li>
      <li>They cost only ${pct(DEFENSE_PRICE_SHARE)} of their block price and are <b>${defenceReadyText(mins)}</b>, so you can react to an attack.</li>
      <li>They line up in rows in front of the world. A defence's nose (the right-hand side in the designer) always faces the attackers, so put your armour there.</li>
      <li>If the world falls, its defences are destroyed.</li></ul>` },

    { title: 'Allies, trading partners and enemies', art: ART.allies, html: `
      <p>Open <b>Diplomacy</b> at the top of the screen. You and every other player are <b>Allied</b>, <b>Trading</b>, <b>Neutral</b> or <b>At war</b>, and that can change during the game. Everyone starts at war.</p>
      <ul><li><b>Only players at war fight.</b> Trading and Neutral are peace: fleets never attack a peaceful player's worlds or fly through them.</li>
      <li><b>Trading</b> also lets your merchants call at each other's worlds (the world's owner earns a toll).</li>
      <li>Moving to a friendlier level needs both players: one proposes, the other accepts. Either one can drop to a lower level alone, declaring war included.</li>
      <li>Allies' ships defend each other's worlds and join each other's attacks. A world taken together goes to whoever got there first. If allies arrive at the same moment, it goes by lot, weighted by the value of the ships each brought: 70,000 cr against 30,000 cr is a 70% chance.</li>
      <li>When an alliance ends, each side's ships on the other's worlds fly home.</li>
      <li>You can also gift credits to another player.</li>
      <li><b>Vassals:</b> instead of conquering a player, ask them to become your <b>vassal</b>, or offer to become theirs. The other has to accept, and the vassal can't undo it. A vassal is their lord's ally, follows their diplomacy, and every world they take goes to the lord, but they keep what they have and share the lord's win. They're free if their lord is knocked out or declares war on them.</li>
      <li><b>How to win:</b> the galaxy is won the moment one alliance holds every world, militia worlds included. Worlds held by horrors don't count: you can leave them alone. Everyone in that alliance wins.</li></ul>` },

    { title: 'Trade', art: ART.allies, html: `
      <p>Every world <b>makes</b> one resource and <b>wants</b> three (see its Trade section): one common, one uncommon and one rare, usually ones that aren't made nearby. Rare resources are worth the most. On the Trade screen a mark beside each world shows what kind of resource it makes (a hollow grey ring for common, a blue triangle for uncommon, a gold star for rare), and when you ${click.toLowerCase()} any world, every world that wants what it makes glows orange. While you create a route, the worlds you can add next have a green ring and <b>Add</b>, and the last stop has a red ring and <b>Remove</b> (${click.toLowerCase()} it to take it off). Every resource on the route that finds a match (a world on it making something another world on it wants) is ticked in green in the list, so you can see what still needs matching.</p>
      <ul><li>Once a world has a <b>trade route</b> (next point), build a <b>merchant shipyard</b> there (until then the button is greyed out; it costs ${n(MERCHANT_YARD_MULT)}× its ship) and design a merchant ship for it: <b>Cargo holds</b> earn credits each trip, <b>Cloning vats</b> make ${CLONES_PER_VAT === 1 ? 'one' : n(CLONES_PER_VAT)} of your citizens at every world on the route each trip. It needs thrusters, and guns if you want it to fight off pirates.</li>
      <li><b>Trade</b> at the top shows all your routes, what each trip brings and the trips still out. Create a world's <b>trade route</b> from its Trade section (or click it on the Trade screen): worlds joined by hyperlanes, as many as you like (a longer route takes longer to come home), through your own worlds and those of your allies and trading partners. One route per world; more merchant shipyards there make a bigger fleet.</li>
      <li>Every ${n(MERCHANT_INTERVAL_MIN)} minutes each merchant shipyard sends ${MERCHANT_SHIPS === 1 ? 'its ship' : `${n(MERCHANT_SHIPS)} ships`} along the route and back (all of a world's merchant ships sail together). When they get home you're paid. A route with a world making a resource another world on it wants pays far more.</li>
      <li>Each world on the route held by another player earns its owner a toll: ${pct(TOLL_SHARE)} of the trip's profit, paid on top. It costs you nothing, and other players' merchants earn you money too.</li>
      <li>Losing the world destroys its merchant shipyards. Trips already out still come home and are paid.</li></ul>` },

    { title: 'Pirates', art: ART.allies, html: `
      <p>Press <b>Pirates</b> at the top to hire pirate ships: any ship design in play, yours or anyone else's, at exactly the ship's price. They join a pirate fleet at once. Pirates don't travel: they appear in the battle you send them to and vanish after. <b>Nobody is shown who hired them</b>: battles and replays just say Pirates.</p>
      <ul><li><b>Intercept</b>: send a pirate fleet after another player's merchants (allies too). Every time that world's merchants set off, the pirates attack them. Pirate fleets waiting for the same merchants fight each other as well.</li>
      <li>If the pirates are still fighting when no armed merchant ship is left (destroyed, got away, or only unarmed ones still running), they win: everything the trip would have earned you, and ${VATS_PER_FREE_VAT === 1 ? 'one free cloning vat for every cloning vat unit they rob' : `one free cloning vat for every ${n(VATS_PER_FREE_VAT)} cloning vat units they rob (counted over all their raids)`}. The trip is off, even for ships that escaped. If the pirates are beaten or run while merchants are still there, every surviving merchant ship sails, earning less for every cargo hold and vat lost.</li>
      <li>A pirate fleet keeps robbing until you <b>Recall</b> it or it's beaten (after each battle it rests 2 hours 50 minutes, so it catches every second departure of a route); beaten pirates come back to your Pirates screen with the ships that survived.</li>
      <li><b>Join battle</b>: send pirates into an upcoming battle on any player's side, even an enemy's or your own. They fight with that player's allies and enemies, and come back afterwards.</li>
      <li>Pirates earn no bounty for what they destroy, and whoever destroys pirate ships always gets the full ${pct(BOUNTY_MAX)}.</li>
      <li>Merchants already on their way can't be attacked. Arm your merchant ships so they can fight pirates off: running away saves the ships, not the cargo. An unarmed merchant fleet loses to any armed pirate ship; pirates usually need more than the value of your merchants' weapons to win.</li></ul>` },

    { title: 'Governments and rebellions', art: ART.siege, html: `
      <p>Once you research <b>Government</b> (after Pirates), pick one in the <b>Research</b> window. <b>The choice is for good</b>: it can never be changed. Each government also unlocks its own summoning block for your designs.</p>
      <ul><li><b>Commonwealth</b>: each of your admirals gets +${Math.round(COMMONWEALTH_SPECIES_BONUS * 100)}% ship damage, ship health and income for every species living on their home world. Your worlds are also a <b>safe haven</b>: when you lose a world, ${Math.round(COMMONWEALTH_REFUGEES * 100)}% of every species there flees to your nearest world, even if its housing is full, so new species can make your admirals there stronger. Its unit: the <b>Dimension Aurora Horror's summoning circle</b> (20×20, ${n(BLOCKS[BT.ANGEL].cost * 400)} cr). At the start of every battle each circle summons a Dimension Aurora Horror from another dimension, glowing white and gold, who strikes with a sword of light (${n(ANGEL.hp)} health) and every ${ANGEL.grace} seconds gives the friendly ship near her that's being hit hardest a <b>white shield</b> of ${n(ANGEL.shield)} (one shield generator's worth) that never refills.</li>
      <li><b>Purist Regime</b>: your own species pays you ${PURIST_ROYALTY_MULT}× the royalties, wherever it lives. And you can purge any species that isn't yours from any world you hold (world panel, Citizens), as often as you like. Each purge drives that species off that world, and they rise up as a rebel fleet worth ${REBEL_HOURS} hours of what they paid (tax and royalties) and fight you for the world. Natives rebel as militia; another player's species rebels as that player's ships. Its unit: the <b>Dimension Umbra Horror's summoning mirror</b> (20×20, ${n(BLOCKS[BT.WITCH].cost * 400)} cr). At the start of every battle each mirror summons a Dimension Umbra Horror from another dimension (${n(WITCH.hp)} health, fast) who crawls up to ships, leaps onto their hulls and holds on while she tears at them with a quick burst of ${WITCH.burst} claw strikes, ${n(WITCH.damage)} each on one block, and every ${SUPPORT.witch.grace} seconds <b>curses</b> the enemy ship near her that hits hardest: −${Math.round((1 - SUPPORT.witch.mult) * 100)}% damage for the rest of the battle.</li>
      <li><b>Liberation Front</b>: your species is born twice as fast wherever it lives (natural growth, cloning vats and your merchants' cloning vats). And wherever it lives, they can <b>take up arms</b> as a fleet of yours worth ${REBEL_HOURS} hours of what they paid. On your own worlds and your allies' the ships join the garrison at once and guard that world for good. On a world you're at war with (militia worlds too) they rise up and fight for it. They can rise up on the same world once every 12 hours. Taking up arms on an ally's world doesn't start a war with them. You can still declare war on anyone from the Diplomacy window, like every other government. On the worlds of players you're trading with or neutral to, the button stays greyed out until you're allied or at war. Its unit: the <b>Dimension Inferno Horror's summoning gate</b> (20×20, ${n(BLOCKS[BT.DRAGON].cost * 400)} cr). At the start of every battle each gate summons a Dimension Inferno Horror from another dimension (${n(DRAGON.hp)} health) that breathes cones of fireballs at enemies within ${DRAGON.range} blocks, and every ${SUPPORT.dragon.grace} seconds gives the friendly ship near it that hits hardest <b>fury</b>: +${Math.round((SUPPORT.dragon.mult - 1) * 100)}% damage for the rest of the battle.</li>
      <li>These three are <b>horrors from another dimension</b>, and each lives only while its unit holds: once ${SUMMON_BREAK} of its blocks are shot away it is torn back where it came from. The units are as fragile as frame, so build them deep inside a well-armoured ship.</li>
      <li>All three are <b>support units</b>: a ship can hold only one creature's gift at a time (a white shield, fury or a curse), so each creature picks a ship that has none. A ship whose white shield is used up can be given another.</li>
      <li>A rebellion is a siege: the battle comes after the usual ${Math.round(BATTLE_HOLD_MIN / 60)}-hour wait, and anyone can still send ships. Rebels who win take the world and <b>stay there for good</b>; rebels who lose are gone. A purge declares war on the purged species' player if you aren't at war already. Rebels are their player's own designs; money those can't use (every design dearer than its share, or the change left over) buys militia ships.</li></ul>` },

    { title: 'Watching the battles', art: ART.replays, html: `
      <p>Every battle is recorded so you can watch it like a film.</p>
      <ul><li>The <b>Combat log</b> at the top lists your battles. Each is coloured by how much was destroyed compared with every other battle so far, from Small up to Legendary. <b>Mine</b> shows only your battles, <b>Allies</b> yours and your allies', <b>Everyone</b> all of them.</li>
      <li><b>Leaderboards</b> at the top ranks every player: worlds, income, ships, kills, deaths, credits destroyed and lost, battles won, bounty, trade, admirals, horrors and more, with an honour for whoever leads each. ${click} a column to rank by it.</li>
      <li><b>Economy</b> at the top shows where your own credits came from and what you spent them on.</li>
      <li><b>Watch</b> plays the replay. <b>Share</b> gives you a link to send to friends: it opens in any browser, phones too, with no login. <b>Download</b> saves it as a web page to keep on a computer.</li>
      <li>The small <b>Battles</b> window on the map shows the latest fights. ${click} one to jump to its world.</li>
      <li><b>Patch notes</b> at the top lists what's changed in each update.</li></ul>
      <p>That's everything you need to know. Build a shipyard, aim your worlds, and enjoy the fireworks. Good luck, commander.</p>` },
  ];
}
