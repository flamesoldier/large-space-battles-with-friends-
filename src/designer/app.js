// Ship designer page: grid editor, live stats and price, validation, save/load and test battles.
// All game numbers come from src/shared (blocks.js, shipStats.js, economy.js), the same code the
// battle sim and server use.

import { BT, BLOCKS, WEAPON, MULTIBLOCK, HULL_CLASSES, COOKOFF, SHIELD, FLAK_POP, RIFT_POP, HORROR, HORROR_POD, ANGEL, DRAGON, WITCH, SUPPORT, SUMMON_BREAK, shieldRegen, shieldCap, isThruster, THRUSTERS, isMerchantBlock, BATTLE_SPEED_MULT } from '../shared/blocks.js';
import { ARC_BINS, binAngle, binOpen, arcCentre } from '../shared/arcs.js';
import { openDir, unitDir, lookAngle } from '../shared/weaponLook.js';
import { routeLength } from '../shared/bayRoute.js';
import { analyzeDesign, encodeDesign, decodeDesign, designCost, countBlocks, hullClassFor, STANCE_INFO, PLACE_INFO, merchantProblem } from '../shared/shipStats.js';
import { shipyardPrice, shipyardPriceAt, crowdingSurcharge, SHIPYARD_INTERVAL_MIN, SHIPS_PER_BUILD, SHIPYARD_PRICE_MULT, defensePrice, DEFENSE_PRICE_SHARE, DEFENSE_BUILD_HOURS, MERCHANT_SHIPS, MERCHANT_INTERVAL_MIN, CLONES_PER_VAT, MERCHANT_YARD_MULT, merchantYardPrice } from '../shared/economy.js';
import { makeDesign, CLASSES } from '../shared/designs.js';
import { FORTRESSES, loadFortress } from '../shared/fortresses.js';
import { Battle, DT, armedShip } from '../sim/battle.js';
import { packReplay } from '../shared/replayFormat.js';
import { ShipEditor } from './editor.js';
import { problemSpots } from './problems.js';
import { makeGuide, rectOf } from '../galaxy/guide.js';
import { TUT_W, TUT_H, TUT_HUB, TUT_LASERS, TUT_THRUSTERS, tutorialHull, tutorialDefence } from './tutorialShip.js';
import { makeTestScenario, makeVersusScenario, summarise, DEFAULT_COPIES } from './testBattle.js';
import { BATTLE_MAX_TIME } from '../world/rules.js';
import { installHoldTip } from '../shared/holdTip.js';
import { library, saveLibrary, libraryReady, syncOnce, onLibraryChange } from '../shared/designLibrary.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString();
/**
 * Writes a number into a fixed-width slot (`.num-slot`, monospaced digits) that only ever widens, so the buttons next to a
 * price or credit total don't shift as blocks are placed or credits come in (owner, 26 Nov 2026: a friend's top-bar
 * buttons kept moving while he built). `min` = characters kept free from the start ("999,999" = 7).
 */
function numSlot(el, text, min = 7) {
  el.textContent = text;
  const need = Math.max(min, text.length, Number(el.dataset.ch) || 0);
  if (String(need) !== el.dataset.ch) { el.dataset.ch = need; el.style.minWidth = `${need}ch`; }
}

// Same colours as the replay viewer's Azure side, so a design looks like it will in battle.
const COLOR = {
  [BT.HUB]: '#86e8ff', [BT.ARMOR]: '#5c7ea3', [BT.HEAVY]: '#41597a', [BT.FRAME]: '#90a6c0', [BT.THRUSTER]: '#3d434f', [BT.MEGA]: '#4a3f5c', [BT.GIGA]: '#5a3a4a', [BT.TERA]: '#3a4a5a',
  [BT.LASER]: '#d8f4ff', [BT.CANNON]: '#9aa1ab', [BT.MISSILE]: '#b9b16c', [BT.PD]: '#c2413f', [BT.LANCE]: '#2c3150', [BT.GUIDED]: '#8fb79e', [BT.BAY]: '#c9a23c', [BT.FLAK]: '#5d574b', [BT.SHIELD]: '#2b6f7a', [BT.AUTO]: '#a7a08e', [BT.RIFT]: '#24382d', [BT.CARGO]: '#8a6a3c', [BT.CLONE]: '#3c8a5c', [BT.HORROR]: '#34503d', [BT.ANGEL]: '#d9c79a', [BT.DRAGON]: '#5a1a16', [BT.WITCH]: '#3a2448',
};
// Palette order and number keys.
const PALETTE = [
  [BT.FRAME, '1'], [BT.ARMOR, '2'], [BT.HEAVY, '3'], [BT.THRUSTER, '4'], [BT.MEGA, 't'], [BT.GIGA, 'z'], [BT.TERA, '.'], [BT.LASER, '5'],
  [BT.CANNON, '6'], [BT.AUTO, 'u'], [BT.PD, '7'], [BT.MISSILE, '8'], [BT.GUIDED, 'g'], [BT.BAY, 'c'], [BT.LANCE, '9'], [BT.FLAK, 'k'], [BT.SHIELD, 'e'], [BT.HORROR, 'p'], [BT.ANGEL, 'i'], [BT.DRAGON, 'j'], [BT.WITCH, 'y'], [BT.RIFT, 'v'], [BT.CARGO, 'o'], [BT.CLONE, 'n'], [BT.HUB, '0'], [0, 'x'],
];
const WEAPON_ORDER = [BT.LASER, BT.CANNON, BT.AUTO, BT.PD, BT.MISSILE, BT.GUIDED, BT.BAY, BT.LANCE, BT.FLAK, BT.RIFT];

const ed = new ShipEditor();
// block: the selected palette block (0 = eraser), or null when nothing is selected (Esc).
// Right-clicking an empty cell picks the Hand tool and drags the view (owner, Nov 2026).
let block = BT.ARMOR, tool = 'pencil', showArcs = false;
let design = null, info = null, seenVersion = -1;
const canvas = $('grid'), g = canvas.getContext('2d');
const cam = { x: ed.w / 2, y: ed.h / 2, zoom: 12 };
let dirty = true, hover = null, touchInspect = false; // touchInspect: a Hand-tool tap is showing a cell's readout (touch screens)

// ------------------------------------------------------------ storage (never fatal)
const store = {
  get(k, fallback) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
// The design you were last working on. The defence designer keeps its own, so taking the
// thrusters off a defence never changes the ship you come back to in the ship designer.
const SHIP_CUR_KEY = 'lsb.designer.current.v1', DEF_CUR_KEY = 'lsb.designer.defence.current.v1';
let CUR_KEY = SHIP_CUR_KEY;
// What a block is for, in its palette tooltip (owner, Nov 2026: a friend didn't know point defence
// shoots missiles down).
// Palette tooltips (owner, 22 Nov 2026: "a very short summary of need to know information"): the stats
// line, then one short line. Every number comes from blocks.js, so they stay right after rebalancing.
const nf = (n) => n.toLocaleString('en');
const every = (W) => `Range ${W.range}, every ${W.cooldown} s.`;
const witchDps = () => (WITCH.burst * WITCH.damage) / (WITCH.windup + (WITCH.burst - 1) * WITCH.gap + WITCH.rest + 0.1); // a burst, then her rest
// A unit thruster's tooltip (15 Dec 2026): its unit's thrust and price, 10× the size below.
const unitThrHint = (t, below, belowHp) => {
  const B = BLOCKS[t], n = MULTIBLOCK[t].size, cells = n * n, L = BLOCKS[below], lc = MULTIBLOCK[below] ? MULTIBLOCK[below].size ** 2 : 1;
  return `A ${n}×${n} unit: ${nf(Math.round(B.thrust * cells))} thrust for ${nf(Math.round(B.cost * cells))} cr (${Math.round((B.thrust * cells) / (L.thrust * lc))}× ${L.name.toLowerCase()}), each block as tough as a gun block (${B.hp} hp). Must be on the outside like a thruster; its own blocks don't block each other.`;
};
const BLOCK_HINT = {
  [BT.FRAME]: () => 'Cheap filler for inside the ship; dies fast.',
  [BT.ARMOR]: () => 'Everyday hull plating, over twice as tough as frame.',
  [BT.HEAVY]: () => 'The toughest outer skin.',
  [BT.HUB]: () => 'One per ship. Lose it and the ship breaks apart, so protect it.',
  [BT.THRUSTER]: () => `Pushes away from each side it's open to: out the back = forward (top speed, the same in battle and on the galaxy map: ${BATTLE_SPEED_MULT * 30} × thrust ÷ mass, max ${22 * BATTLE_SPEED_MULT}), out the nose = backwards, out the top or bottom = sideways. Far from the middle it turns the ship faster. Must be on the outside: a straight line out of the ship through empty space only. Anything in the way blocks it, other thrusters too, so don't stack them.`,
  [BT.MEGA]: () => unitThrHint(BT.MEGA, BT.THRUSTER, "a thruster's"),
  [BT.GIGA]: () => unitThrHint(BT.GIGA, BT.MEGA, "a mega thruster block's"),
  [BT.TERA]: () => unitThrHint(BT.TERA, BT.GIGA, "a gigathruster block's"),
  [BT.LASER]: (W) => `${every(W)} Never misses: one huge ${nf(W.damage)}-damage beam that burns through about ${Math.floor(W.damage / BLOCKS[BT.ARMOR].hp)} armour blocks, but a long wait between shots. Best against: small, fast ships (it weakens a fleet before it can fire back) and fighters. Beaten by: big ships (its damage over time is low, and other weapons don't miss them either) and shields.`,
  [BT.CANNON]: (W) => `${every(W)} A slow shell that blasts ${W.damage} damage into the blocks it hits. Best against: big, slow, heavily armoured ships. Beaten by: small, fast ships that dodge its shells; outranged by missiles.`,
  [BT.AUTO]: (W) => `Range ${W.range}, ${W.damage} damage every ${W.cooldown} s. Rapid fire with some of the best damage for its price. Best against: anything in range, heavy armour too. Beaten by: long-range ships that keep their distance.`,
  [BT.PD]: (W) => `Range ${W.range}, ${W.damage} damage every ${W.cooldown} s. Shoots down missiles, then fighters, then nearby ships. Best against: missiles and fighters; a hard-hitting gun up close. Beaten by: guns that fire from further away than ${W.range} blocks.`,
  [BT.MISSILE]: (W) => `${every(W)} A slow missile at the biggest enemy; its blast hits every block within ${W.splash}. Best against: big, slow ships, tight groups and shields. Beaten by: point defence, which shoots missiles down.`,
  [BT.GUIDED]: (W) => `${every(W)} The same missile, but it steers after its target. Best against: everything, fast ships too, and shields. Beaten by: point defence.`,
  [BT.BAY]: (W) => `Launches ${W.waves[0]} fighters, then 1 ${W.cooldown === 60 ? 'a minute' : `every ${W.cooldown} s`}. Very fragile: build it inside, with a tunnel out. Best against: an enemy your fleet outvalues, and long battles where the fighters overrun them. Beaten by: point defence, flak and lasers.`,
  [BT.LANCE]: (W) => `${every(W)} Its bolt burns through ship after ship. Best against: big ships, especially in a line. Beaten by: spread-out small ships. WARNING: it hits your own ships too, and its blocks explode.`,
  [BT.FLAK]: (W) => `Range ${W.range}, a burst every ${W.cooldown === 1 ? 'second' : `${W.cooldown} s`} hitting everything within ${W.radius} blocks. Goes for fighter swarms first, then lightly armoured ships. Great against fighters and small ships, decent against everything. Its fragments are too light to get through a shield: a ship whose shield is up takes no flak damage at all.`,
  [BT.SHIELD]: () => `A ${nf(shieldCap(1))} shield refilling ${nf(shieldRegen(1))}/s; each extra generator adds less. Explodes if a block dies, so protect it. Flak can't hurt a ship while its shield is up (its fragments are too light). Best against: flak and steady small hits. Beaten by: missiles.`,
  [BT.CARGO]: () => `Merchant ships only. Every hold on a merchant fleet earns credits each trade trip; routes that link a world making a resource with one wanting it earn far more.`,
  [BT.CLONE]: () => `Merchant ships only. Each unit makes ${CLONES_PER_VAT === 1 ? '1 citizen' : `${CLONES_PER_VAT} citizens`} of your species at every world on the trade route, each trip.`,
  [BT.HORROR]: () => `No attack, but it counts as a weapon. When it's destroyed (or the hub is) it bursts in ${HORROR_POD.count} interdimensional projectiles that hurt every ship nearby, yours too, and lets out a horror (about ${nf(HORROR.worth)} cr of fighting strength) that attacks every fleet. Best when the enemy outvalues you. Bad when you outvalue them: you pay for it, and the horrors hit you too.`,
  [BT.ANGEL]: () => `Commonwealth only. VERY FRAGILE: protect it deep inside the ship; she dies once ${SUMMON_BREAK} of its blocks are gone. It counts as a weapon: a ship with no guns hangs back while the unit is whole. No attack of its own: when the battle starts it summons a Dimension Aurora Horror from another dimension (${nf(ANGEL.hp)} health, a sword of light: ${ANGEL.combo} strokes of ${nf(ANGEL.damage)} every ${ANGEL.combo * ANGEL.cooldown} s) who fights for you, and every ${ANGEL.grace} s gives the friendly ship near her that's being hit hardest a white shield of ${nf(ANGEL.shield)} (one shield generator's worth; it never refills). Support: a ship holds one creature's gift at a time, so she always picks a ship without one. A support unit: weak on its own, strong with a fleet.`,
  [BT.WITCH]: () => `Purist Regime only. VERY FRAGILE: protect it deep inside the ship; she dies once ${SUMMON_BREAK} of its blocks are gone. It counts as a weapon: a ship with no guns hangs back while the unit is whole. No attack of its own: when the battle starts it summons a Dimension Umbra Horror from another dimension (${nf(WITCH.hp)} health, fast) who crawls up to an enemy ship, leaps onto its hull and holds on with two bony appendages while she tears at it with a quick burst of ${WITCH.burst} claw strikes, ${nf(WITCH.damage)} each on one block, then crawls on (about ${nf(witchDps())} damage a second). Support: every ${SUPPORT.witch.grace} s she curses the enemy ship near her that hits hardest, −${Math.round((1 - SUPPORT.witch.mult) * 100)}% damage for the rest of the battle (one creature's gift a ship). A support unit: weak on its own, strong with a fleet.`,
  [BT.DRAGON]: () => `Liberation Front only. VERY FRAGILE: protect it deep inside the ship; it dies once ${SUMMON_BREAK} of its blocks are gone. It counts as a weapon: a ship with no guns hangs back while the unit is whole. No attack of its own: when the battle starts it summons a Dimension Inferno Horror from another dimension (${nf(DRAGON.hp)} health) that fights for you, turning on enemies within ${DRAGON.range} blocks every ${DRAGON.cooldown} s to sweep a stream of ${DRAGON.count} fireballs across them (about ${nf((DRAGON.count * DRAGON.damage) / DRAGON.cooldown)} damage a second). Support: every ${SUPPORT.dragon.grace} s it gives the friendly ship near it that hits hardest +${Math.round((SUPPORT.dragon.mult - 1) * 100)}% damage for the rest of the battle (one creature's gift a ship). A support unit: weak on its own, strong with a fleet.`,
  [BT.RIFT]: (W) => `Every minute it opens a rift of ${nf(W.count)} projectiles among the enemy, at any range. Detonates after ${RIFT_POP.after} lost blocks, so protect it. Strong against everything, but not worth its price, and its blasts and the horrors it lets through hurt your own fleet too. Beaten by: spreading out, and destroying it before it fires.`,
};
const PLASMA_WARNING = "WARNING: HUGE FRIENDLY FIRE. ITS BOLT CARVES THROUGH YOUR OWN SHIPS AS WELL AS THE ENEMY'S, AND ITS BLOCKS EXPLODE WHEN DESTROYED, WRECKING YOUR SHIP AND ANY ALLY NEARBY.";

// ------------------------------------------------------------ UI setup
function blockTitle(t) {
  if (!t) return 'Erase blocks (right drag also erases)';
  const B = BLOCKS[t], n = MULTIBLOCK[t]?.size;
  let s = n ? `${B.name}: ${n}×${n} unit, ${nf(B.cost * n * n)} cr, ${B.hp} hp per block.`
    : `${B.name}: ${B.cost} cr, ${B.hp} hp, mass ${+B.mass.toFixed(2)}${isThruster(t) ? `, thrust ${+B.thrust.toFixed(1)}` : ''}.`;
  if (BLOCK_HINT[t]) s += ` ${BLOCK_HINT[t](WEAPON[t])}`;
  return s;
}
for (const [t, key] of PALETTE) {
  const b = document.createElement('button');
  if (isMerchantBlock(t)) b.hidden = true; // shown only in the merchant designer (enterMerchantMode)
  b.className = 'blk'; b.dataset.block = t; b.title = `${blockTitle(t)} (${key.toUpperCase()})`;
  const n = MULTIBLOCK[t] ? MULTIBLOCK[t].size : 1, cost = !t ? '' : `${Math.round(BLOCKS[t].cost * n * n)}`;
  b.innerHTML = `<i style="background:${t ? COLOR[t] : 'transparent'};${t ? '' : 'box-shadow:inset 0 0 0 1px var(--bad)'}"></i><span>${t ? BLOCKS[t].name + (n > 1 ? ` ${n}×${n}` : '') : 'Erase'}</span><em>${cost ? cost + ' cr' : ''}</em>`;
  b.addEventListener('click', () => setBlock(t));
  $('blocks').append(b);
}
function setBlock(t) {
  if (isThruster(t) && defenseMode()) { toast("Defences can't have thrusters: they never move."); return; }
  if (researchLocked.has(t)) { toast(lockText(t)); return; }
  if (isMerchantBlock(t) && !merchantMode()) { toast('Cargo holds and cloning vats are for merchant ships: build them from Merchant shipyards on your world.'); return; }
  block = t;
  if ((MULTIBLOCK[t] || t === BT.HUB || tool === 'pan' || tool === 'select') && tool !== 'pencil') setTool('pencil'); // picking a block leaves the Hand and Select tools
  if ($('app').classList.contains('pal-open')) setPalOpen(false);
  document.querySelectorAll('.blk').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.block) === t)));
  dirty = true;
}
function setTool(t) {
  if (tool === 'select' && t !== 'select') deselect();
  tool = t;
  canvas.style.cursor = t === 'pan' ? 'grab' : '';
  document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
  syncSel();
  if (t === 'select') $('palette').scrollTop = PHONE.matches ? 0 : $('palette').scrollTop; // a phone on its side: its buttons are at the top
  if ((t === 'line' || t === 'rect' || t === 'fill') && (MULTIBLOCK[block] || block === BT.HUB)) setBlock(BT.ARMOR);
}
document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));

for (const [id, s] of Object.entries(STANCE_INFO)) $('stance').add(new Option(s.label, id));
$('stance').addEventListener('change', () => { ed.stance = $('stance').value; ed.changed(); });
for (const [id, p] of Object.entries(PLACE_INFO)) $('place').add(new Option(p.label, id));
$('place').addEventListener('change', () => { ed.place = $('place').value; ed.changed(); });
$('name').addEventListener('input', () => { ed.name = $('name').value; ed.changed(); });

const tpl = $('template');
tpl.add(new Option('Start from…', ''));
tpl.add(new Option('Blank (hub only)', 'blank'));
for (const cls of Object.keys(CLASSES)) tpl.add(new Option(`Sample ${cls}${['dreadnought', 'leviathan', 'colossus'].includes(cls) ? ' (huge)' : ''}`, cls));
tpl.addEventListener('change', () => {
  const v = tpl.value;
  tpl.value = '';
  if (!v) return;
  if (/^f\d+$/.test(v)) { // a ready-made Aegis fortress (defence designer only); was startsWith('f'), which caught "frigate"
    const f = FORTRESSES[Number(v.slice(1))];
    toast(`Loading ${f.name}…`);
    loadFortress(Number(v.slice(1))).then((d) => { ed.load(d); dropThrusters(); syncFields(); fit(); toast(`Loaded ${f.name}. Undo to go back.`); })
      .catch((err) => toast(`Couldn't load ${f.name}: ${err.message}`));
    return;
  }
  if (v === 'blank') { ed.clear(); ed.name = 'New design'; ed.stance = 'line'; ed.place = 'auto'; toast('Cleared. Undo to get your design back.'); }
  else if (v.startsWith('y')) { // one of your shipyards' designs or defences (opened from the galaxy)
    const o = embed.designs[Number(v.slice(1))], d = decodeDesign(o.data);
    ed.load({ ...d, name: o.name }); toast(`Loaded ${o.name}. Undo to go back.`);
  } else { const d = makeDesign(v, 7 + Math.floor(Math.random() * 1000)); ed.load({ ...d, name: defenseMode() ? `My ${v} defence` : `My ${v}` }); toast(`Loaded a sample ${v}. Undo to go back.`); }
  if (v !== 'blank') dropThrusters();
  syncFields(); fit();
});

// Opened from the galaxy: "Start from" also lists the designs your shipyards build, and in the
// defence designer the defences you've already built come first.
function addYardTemplates(list, defence = false, merchant = false) {
  const group = (label, pick) => {
    const mine = list.map((o, k) => [o, k]).filter(([o]) => pick(o));
    if (!mine.length) return null;
    const grp = document.createElement('optgroup');
    grp.label = label;
    for (const [o, k] of mine) grp.append(new Option(o.name, `y${k}`));
    return grp;
  };
  const blank = [...tpl.options].find((o) => o.value === 'blank');
  const defs = defence && group('Your defences', (o) => o.defence);
  if (defs) tpl.insertBefore(defs, blank);
  // 18 Dec 2026 (owner): ship and merchant designers both list your shipyards' and your merchant shipyards' ships,
  // so a warship can become a merchant ship (and back); this designer's own kind first.
  const war = !defence && group('Your shipyards', (o) => o.yard && !o.merchant), mer = !defence && group('Your merchant shipyards', (o) => o.yard && o.merchant);
  for (const g of merchant ? [mer, war] : [war, mer]) if (g) tpl.insertBefore(g, blank);
  if (defence) { const yards = group('Your shipyards', (o) => o.yard); if (yards) tpl.insertBefore(yards, blank); }
}

// Defence designer: the ready-made Aegis fortresses (owner, 12 Nov 2026), after your own defences.
let fortressesShown = false;
function addFortressTemplates() {
  if (fortressesShown) return;
  fortressesShown = true;
  const grp = document.createElement('optgroup');
  // Owner, 26 Nov 2026: their price simply follows block prices (no longer held at 150,000), so
  // each option shows what it costs as a defence today, filled in once the designs are unpacked.
  grp.label = 'Aegis fortresses';
  FORTRESSES.forEach((f, k) => {
    const o = new Option(`${f.name}: ${f.blurb}`, `f${k}`); grp.append(o);
    loadFortress(k).then((d) => { o.text = `${f.name} (${fmt(defensePrice(d))} cr): ${f.blurb}`; }).catch(() => {});
  });
  const yards = [...tpl.querySelectorAll('optgroup')].find((g) => g.label === 'Your shipyards');
  tpl.insertBefore(grp, yards || [...tpl.options].find((o) => o.value === 'blank'));
}

const toggle = (id, get, set) => {
  const b = $(id);
  const sync = () => b.setAttribute('aria-pressed', String(get()));
  b.addEventListener('click', () => { set(!get()); sync(); dirty = true; });
  sync();
  return sync;
};
const syncMirror = toggle('mirror', () => ed.mirror, (v) => { ed.mirror = v; });
const syncMirrorX = toggle('mirror-x', () => ed.mirrorX, (v) => { ed.mirrorX = v; });
const syncArcs = toggle('arcs', () => showArcs, (v) => { showArcs = v; });
$('undo').addEventListener('click', () => { if (!giveUpMove()) ed.undo() && syncFields(); });
$('redo').addEventListener('click', () => { if (!giveUpMove()) ed.redo() && syncFields(); });
$('fitbtn').addEventListener('click', fit);
// Phones (14 Dec 2026): Undo / Redo sit on the grid, and All blocks opens the whole list with what each block does.
const PHONE = matchMedia('(max-width: 640px), (pointer: coarse) and (max-height: 500px)');
$('undo2').addEventListener('click', () => $('undo').click());
$('redo2').addEventListener('click', () => $('redo').click());
function setPalOpen(open) {
  $('app').classList.toggle('pal-open', open);
  $('pal-more').setAttribute('aria-expanded', String(open));
  $('pal-more').textContent = open ? 'Back to the ship' : 'All blocks';
  if (open) { $('palette').scrollTop = 0; $('app').classList.remove('show-stats'); $('stats-btn').setAttribute('aria-pressed', 'false'); }
}
$('pal-more').addEventListener('click', () => setPalOpen(!$('app').classList.contains('pal-open')));
// Phones (15 Dec 2026, owner): toggles for the magnifier, and for "empty space moves": a finger that starts on
// empty space away from the ship moves the view (like the Hand tool); starting on or next to the ship builds.
let loupeOn = store.get('lsb.designer.loupe', true), emptyPan = store.get('lsb.designer.emptypan', true);
toggle('loupe-opt', () => loupeOn, (v) => { loupeOn = v; store.set('lsb.designer.loupe', v); });
toggle('emptypan-opt', () => emptyPan, (v) => { emptyPan = v; store.set('lsb.designer.emptypan', v); });
installHoldTip(document, (el) => !!el.closest('#app.pal-open #blocks'));

function syncFields() { $('name').value = ed.name; $('stance').value = ed.stance; $('place').value = ed.place; dirty = true; }

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

// ------------------------------------------------------------ analysis -> stats panel
// Analysis of a huge design can take tens of milliseconds, so while painting one it waits for
// the end of the stroke (or a pause) instead of running every frame.
let analysisMs = 0, analysedAt = 0;
function refresh(force = false) {
  if (ed.version === seenVersion) return;
  const now = performance.now();
  if (!force && analysisMs > 20 && (drag || now - analysedAt < Math.min(1500, analysisMs * 8))) return;
  seenVersion = ed.version;
  design = ed.toDesign();
  info = analyzeDesign(design);
  analysisMs = performance.now() - now; analysedAt = performance.now();
  dirty = true;
  const a = info;
  $('cost').textContent = fmt(a.cost);
  numSlot($('stats-cost-n'), fmt(a.cost), 6); // phone Stats button (hidden on computers)
  $('stats-btn').classList.toggle('bad', !a.ok);
  $('yard').textContent = fmt(shipyardPrice(design));
  $('yard-hint').textContent = `A shipyard costs ${SHIPYARD_PRICE_MULT}× the ship and builds ${SHIPS_PER_BUILD} free every ${SHIPYARD_INTERVAL_MIN} min until the world falls. It pays for itself in ${(SHIPYARD_PRICE_MULT / SHIPS_PER_BUILD * SHIPYARD_INTERVAL_MIN / 60).toFixed(0)} h.`;
  const cls = a.hullClass || HULL_CLASSES[HULL_CLASSES.length - 1];
  $('cls').textContent = a.hullClass ? cls.name : 'Too big';
  $('cls').style.color = a.hullClass ? '' : 'var(--bad)';
  $('blocks-count').textContent = `${fmt(a.blocks)} / ${fmt(cls.maxBlocks)} blocks`;
  const prev = HULL_CLASSES[HULL_CLASSES.indexOf(cls) - 1]?.maxBlocks ?? 0;
  $('cls-meter').style.width = `${Math.min(100, ((a.blocks - prev) / (cls.maxBlocks - prev)) * 100)}%`;
  $('s-size').textContent = `${design.w} × ${design.h}`;
  $('s-mass').textContent = fmt(a.mass);
  $('s-speed').textContent = `${a.maxSpeed.toFixed(1)}${a.maxSpeed >= 22 * BATTLE_SPEED_MULT - 1e-9 ? ' (max)' : ''} · battle and map`; // 11 Dec 2026: one speed everywhere
  const mv = a.move;
  $('s-dirs').textContent = mv ? `${mv.backSpeed.toFixed(1)} · ${Math.min(mv.upSpeed, mv.downSpeed).toFixed(1)}${mv.upSpeed !== mv.downSpeed ? `–${Math.max(mv.upSpeed, mv.downSpeed).toFixed(1)}` : ''} /s in battle` : '';
  $('s-turn').textContent = `${a.turnDeg.toFixed(0)}°/s`;
  $('s-qturn').textContent = `${a.quarterTurn.toFixed(1)} s`;
  $('s-hp').textContent = fmt(a.hp);
  $('s-shield').textContent = a.shield ? `${fmt(a.shield)} (+${fmt(a.shieldRegen)}/s)` : '—';
  $('s-dps').textContent = a.dps ? `${a.dps.toFixed(0)} (${fmt(a.alpha)} volley)` : '—';
  $('s-range').textContent = a.maxRange ? (a.minRange === a.maxRange ? `${a.maxRange}` : `${a.minRange}–${a.maxRange}`) : '—';
  $('weapons').innerHTML = WEAPON_ORDER.filter((t) => a.fire[t]).map((t) => {
    const f = a.fire[t];
    const W = WEAPON[t];
    const shot = t === BT.BAY ? `${W.waves[0]} fighters, then 1 / ${W.cooldown} s` : t === BT.FLAK ? `${W.damage} a block in ${W.radius} / ~${W.cooldown} s` : t === BT.RIFT ? `${W.count} × ${W.damage} / ~${W.cooldown} s` : `${fmt(W.damage)} / ${W.cooldown} s`;
    return `<tr title="${SHOT_HINT[t] || ''}"><td>${BLOCKS[t].name}</td><td>${f.count}${f.buried ? ` <small title="${t === BT.BAY ? 'no way out' : 'buried'}">(${f.buried} ${t === BT.BAY ? 'sealed' : 'buried'})</small>` : ''}</td><td>${shot}</td><td>${t === BT.BAY || t === BT.RIFT ? 'any' : f.range}</td></tr>`;
  }).join('') || '<tr><td colspan="4" style="color:var(--dim)">No weapons yet</td></tr>';
  $('stance-hint').textContent = STANCE_INFO[ed.stance].hint;
  $('place-hint').textContent = PLACE_INFO[ed.place][defenseMode() ? 'defHint' : 'hint'];
  const errs = [...a.errors], warns = [...a.warnings];
  if (merchantMode()) {
    const why = a.ok ? merchantProblem(design) : null;
    if (why) errs.unshift(why);
    for (let k = warns.length - 1; k >= 0; k--) if (/^No weapons|^Only/.test(warns[k])) warns.splice(k, 1);
  } else if ((a.byType[BT.CARGO] || 0) + (a.byType[BT.CLONE] || 0)) errs.unshift('Cargo holds and cloning vats are for merchant ships only (Merchant shipyards on your world).');
  if (defenseMode()) {
    const n = THRUSTERS.reduce((n, t) => n + (a.byType[t] || 0), 0);
    if (n) errs.unshift(`Defences can't have thrusters: remove ${n === 1 ? 'the' : `all ${n}`} thruster${n > 1 ? 's' : ''}.`);
    for (let k = warns.length - 1; k >= 0; k--) if (warns[k].startsWith('No thrusters') || warns[k].includes('buried and won')) warns.splice(k, 1);
    warns.push('A defence never moves or turns: its front (the right-hand side here) always faces the enemy. Put the guns where you want them to fire, e.g. all facing front, or armour in front and guns on the sides to hit ships flying past.');
  }
  const items = [...errs.map((s) => `<li class="err">${s}</li>`), ...warns.map((s) => `<li class="warn">${s}</li>`)];
  $('issues').innerHTML = items.join('') || `<li class="ok">${merchantMode() ? 'Ready to trade.' : 'Ready for battle.'}</li>`;
  designErrs = errs.length;
  syncProblems();
  $('test-btn').disabled = !a.ok;
  $('test-btn').title = a.ok ? '' : 'Fix the red issues first';
  syncEmbed();
  saveCurrent();
}

// Finding what stops a ship being built (owner, 25 Dec 2026: a player "couldn't find" a red block that wasn't connected):
// a bar over the grid says what's wrong, Show me flies the view to each spot in turn, Remove takes the unconnected blocks
// off (Undo brings them back). draw() rings the spots, points to the nearest one off screen; the overview has red dots.
let problems = { spots: [], hubCut: false }, showAt = -1, flashUntil = 0;
function syncProblems() {
  problems = problemSpots(design, info);
  const n = info.loose.length, units = problems.spots.filter((s) => s.kind === 'unit').length, on = problems.spots.length > 0;
  $('fixbar').hidden = !on;
  $('app').classList.toggle('has-fix', on);
  if (!on) { showAt = -1; return; }
  $('fix-text').textContent = problems.hubCut ? "The hub isn't joined to the ship"
    : n ? `${fmt(n)} block${n > 1 ? 's' : ''} not joined to the ship` : `${fmt(units)} broken or touching unit${units > 1 ? 's' : ''}`;
  $('fix-remove').hidden = problems.hubCut || !n;
  $('fix-remove').textContent = `Remove ${n > 1 ? `all ${fmt(n)}` : 'it'}`;
}
$('fix-show').addEventListener('click', () => {
  refresh(true);
  const S = problems.spots;
  if (!S.length) return;
  showAt = (showAt + 1) % S.length;
  const s = S[showAt], w = s.x1 - s.x0 + 1, h = s.y1 - s.y0 + 1, r = canvas.getBoundingClientRect();
  $('app').classList.remove('show-stats'); $('stats-btn').setAttribute('aria-pressed', 'false'); // phones: the stats cover the grid
  cam.x = design.x0 + s.x0 + w / 2; cam.y = design.y0 + s.y0 + h / 2;
  cam.zoom = Math.max(MIN_ZOOM, Math.min(22, (r.width * 0.5) / w, (r.height * 0.4) / h));
  clampCam();
  flashUntil = performance.now() + 3000; dirty = true;
  const what = s.kind === 'hub' ? 'This is the hub. Every block must be joined to it edge to edge.'
    : s.kind === 'unit' ? 'This unit is broken, or touching another of its kind.' : `${s.n === 1 ? 'This block is' : `These ${fmt(s.n)} blocks are`} not joined to the ship. Corners don't count: blocks join edge to edge.`;
  toast(`${S.length > 1 ? `${showAt + 1} of ${S.length}: ` : ''}${what}`, 4500);
});
$('fix-remove').addEventListener('click', () => {
  refresh(true);
  if (problems.hubCut || !info.loose.length) return;
  const n = ed.removeCells(info.loose.map((c) => (((c / design.w) | 0) + design.y0) * ed.w + (c % design.w) + design.x0));
  refresh(true);
  toast(`Removed ${fmt(n)} block${n > 1 ? 's' : ''} that ${n > 1 ? "weren't" : "wasn't"} joined to the ship. Undo brings ${n > 1 ? 'them' : 'it'} back.`, 5000);
});
/** Rings round the problem spots that are small on screen (or just shown), and an arrow at the edge to the nearest when none is in view. */
function drawProblems(z) {
  const S = problems.spots;
  if (!S.length) return;
  const k = dpr(), W = canvas.width, H = canvas.height, flash = performance.now() < flashUntil, pulse = flash ? (Math.sin(performance.now() / 120) + 1) / 2 : 0;
  let seen = false, near = null, nd = Infinity, rings = 0;
  S.forEach((s, i) => {
    const cx = sx(design.x0 + (s.x0 + s.x1 + 1) / 2), cy = sy(design.y0 + (s.y0 + s.y1 + 1) / 2), hw = ((s.x1 - s.x0 + 1) * z) / 2, hh = ((s.y1 - s.y0 + 1) * z) / 2;
    if (cx + hw < 0 || cy + hh < 0 || cx - hw > W || cy - hh > H) {
      const d = Math.hypot(cx - W / 2, cy - H / 2);
      if (d < nd) { nd = d; near = [cx, cy]; }
      return;
    }
    seen = true;
    const mine = flash && i === showAt, R = Math.max(14 * k, Math.hypot(hw, hh) + 6 * k) + (mine ? pulse * 10 * k : 0);
    if (!mine && (Math.max(hw, hh) > 40 * k || rings++ > 200)) return; // big enough to see by its red tint
    g.lineWidth = 5 * k; g.strokeStyle = 'rgba(5,8,13,0.8)'; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 2.5 * k; g.strokeStyle = '#ff6b6b'; g.stroke();
  });
  if (seen || !near) return;
  const a = Math.atan2(near[1] - H / 2, near[0] - W / 2), mx = W / 2 - 34 * k, my = H / 2 - 110 * k; // clear of the bar and the overview
  const t = Math.min(mx / Math.max(1e-6, Math.abs(Math.cos(a))), my / Math.max(1e-6, Math.abs(Math.sin(a))));
  g.save(); g.translate(W / 2 + Math.cos(a) * t, H / 2 + Math.sin(a) * t); g.rotate(a);
  g.beginPath(); g.moveTo(20 * k, 0); g.lineTo(-10 * k, -14 * k); g.lineTo(-3 * k, 0); g.lineTo(-10 * k, 14 * k); g.closePath();
  g.fillStyle = '#ff6b6b'; g.strokeStyle = 'rgba(5,8,13,0.9)'; g.lineWidth = 3 * k; g.stroke(); g.fill();
  g.restore();
}

let saveTimer = 0;
function saveCurrent() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => store.set(CUR_KEY, encodeDesign(design)), 1000);
}

// What each weapon does, shown when hovering its row in the weapon table.
const SHOT_HINT = {
  [BT.LASER]: 'Always hits. One big beam that burns through blocks until its damage is spent, often into a second ship.',
  [BT.CANNON]: `A slow explosive shell aimed ahead of the target: ${WEAPON[BT.CANNON].damage} damage blown into the blocks nearest the hit.`,
  [BT.AUTO]: `Fast, fairly inaccurate bullets at close range, ${WEAPON[BT.AUTO].damage} damage to the block each one hits. Shoots fighters when no ship is in reach.`,
  [BT.MISSILE]: 'Huge slow missile, flies over your own ships. Blast 9 blocks wide, strongest in the middle. Point defence can shoot it down.',
  [BT.GUIDED]: 'Like the missile launcher, but the missile steers after its target in flight. Point defence can shoot it down.',
  [BT.PD]: `Anti-missile: shoots down enemy missiles within ${WEAPON[BT.PD].range} blocks first (${WEAPON[BT.PD].missileDamage} a burst, a missile has ${WEAPON[BT.MISSILE].hp} hp), then enemy fighters (the best answer to carriers), then enemy hulls, ${WEAPON[BT.PD].damage} a burst, all within ${WEAPON[BT.PD].range}.`,
  [BT.LANCE]: `A blue plasma bolt that carves through ship after ship until its damage is spent.\n\n${PLASMA_WARNING}`,
  [BT.FLAK]: `A burst every second, no shell: in the middle of a swarm of enemy fighters if there is one in range, else in open space between crowded, lightly armoured enemy ships, doing ${WEAPON[BT.FLAK].damage} damage to every enemy block facing it within ${WEAPON[BT.FLAK].radius} blocks (none at all to a ship whose shield is up; every fighter in it takes ${WEAPON[BT.FLAK].fighterDamage}). Deadly to small ships and fighters; blocks behind other blocks are safe, so a tough skin protects what's inside. Flak cannons spread their fire over many targets.`,
  [BT.RIFT]: `Charges ${WEAPON[BT.RIFT].charge} s, then opens a rift among the enemy anywhere on the battlefield (no line of sight needed): ${WEAPON[BT.RIFT].count} green projectiles gather and swirl for ${WEAPON[BT.RIFT].swirl} s, then fly out in every direction, each a ${WEAPON[BT.RIFT].damage}-damage blast. Point defence can't stop them. About one rift a minute.`,
  [BT.BAY]: `${WEAPON[BT.BAY].waves[0]} fighters as the battle opens, then one every minute. Fighters circle enemy ships shooting them (${WEAPON[BT.BAY].fighter.damage} damage every ${WEAPON[BT.BAY].fighter.cooldown} s, range ${WEAPON[BT.BAY].fighter.range}), dogfight enemy fighters, and fly until shot down (${WEAPON[BT.BAY].fighter.hp} hp). Point defence shoots them first.`,
};

// ------------------------------------------------------------ drawing
function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1), r = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, r.width * dpr); canvas.height = Math.max(1, r.height * dpr);
  dirty = true;
}
const sx = (x) => (x - cam.x) * cam.zoom * dpr() + canvas.width / 2;
const sy = (y) => (y - cam.y) * cam.zoom * dpr() + canvas.height / 2;
const dpr = () => canvas.width / Math.max(1, canvas.clientWidth);
const toCell = (clientX, clientY) => {
  const r = canvas.getBoundingClientRect();
  return [Math.floor(cam.x + (clientX - r.left - r.width / 2) / cam.zoom), Math.floor(cam.y + (clientY - r.top - r.height / 2) / cam.zoom)];
};

// Whole-grid bitmap, one pixel per cell: used when zoomed far out and for the minimap.
const bmp = document.createElement('canvas');
bmp.width = ed.w; bmp.height = ed.h;
const bg = bmp.getContext('2d');
const bimg = bg.createImageData(ed.w, ed.h), bpx = new Uint32Array(bimg.data.buffer);
const RGBA = new Uint32Array(32);
for (const [t, hex] of Object.entries(COLOR)) {
  const v = parseInt(hex.slice(1), 16);
  RGBA[t] = (255 << 24) | ((v & 255) << 16) | (((v >> 8) & 255) << 8) | (v >> 16); // little-endian ABGR
}
let bmpVersion = -1;
function updateBitmap() {
  if (bmpVersion === ed.version) return;
  bmpVersion = ed.version;
  const cells = ed.cells;
  for (let i = 0; i < cells.length; i++) bpx[i] = cells[i] ? RGBA[cells[i]] : 0;
  bg.putImageData(bimg, 0, 0);
}

const paths = {};
function draw() {
  const W = canvas.width, H = canvas.height, z = cam.zoom * dpr();
  g.clearRect(0, 0, W, H);
  // Visible cell range: only what's on screen is drawn, however big the grid is.
  const vx0 = Math.max(0, Math.floor(cam.x - W / 2 / z)), vx1 = Math.min(ed.w - 1, Math.ceil(cam.x + W / 2 / z));
  const vy0 = Math.max(0, Math.floor(cam.y - H / 2 / z)), vy1 = Math.min(ed.h - 1, Math.ceil(cam.y + H / 2 / z));
  // Build area and grid lines.
  g.fillStyle = 'rgba(134,170,220,0.035)';
  g.fillRect(sx(0), sy(0), ed.w * z, ed.h * z);
  if (z >= 6 && vx1 >= vx0 && vy1 >= vy0) {
    g.beginPath();
    for (let x = vx0; x <= vx1 + 1; x++) { g.moveTo(sx(x) + 0.5, sy(vy0)); g.lineTo(sx(x) + 0.5, sy(vy1 + 1)); }
    for (let y = vy0; y <= vy1 + 1; y++) { g.moveTo(sx(vx0), sy(y) + 0.5); g.lineTo(sx(vx1 + 1), sy(y) + 0.5); }
    g.strokeStyle = 'rgba(140,170,210,0.07)'; g.lineWidth = 1; g.stroke();
  }
  g.strokeStyle = 'rgba(140,170,210,0.3)'; g.lineWidth = 1;
  g.strokeRect(sx(0) + 0.5, sy(0) + 0.5, ed.w * z, ed.h * z);
  // Forward marker.
  const ay = sy(ed.h / 2), axx = sx(ed.w) + 14 * dpr();
  g.fillStyle = 'rgba(134,232,255,0.6)';
  g.beginPath(); g.moveTo(axx + 14 * dpr(), ay); g.lineTo(axx, ay - 8 * dpr()); g.lineTo(axx, ay + 8 * dpr()); g.fill();
  g.font = `${11 * dpr()}px "Chakra Petch", sans-serif`; g.textAlign = 'center';
  g.fillText('FORWARD', axx + 7 * dpr(), ay + 22 * dpr());
  // Mirror axis.
  if (ed.mirror) {
    const y = sy(ed.axis() + 0.5);
    g.setLineDash([6 * dpr(), 6 * dpr()]);
    g.strokeStyle = 'rgba(134,232,255,0.35)';
    g.beginPath(); g.moveTo(sx(0), y); g.lineTo(sx(ed.w), y); g.stroke();
    g.setLineDash([]);
  }
  if (ed.mirrorX) {
    const x = sx(ed.axisX() + 0.5);
    g.setLineDash([6 * dpr(), 6 * dpr()]);
    g.strokeStyle = 'rgba(134,232,255,0.35)';
    g.beginPath(); g.moveTo(x, sy(0)); g.lineTo(x, sy(ed.h)); g.stroke();
    g.setLineDash([]);
  }

  // Blocks: far out, the whole grid is one scaled bitmap; closer in, one path per block type.
  const cells = ed.cells;
  if (z < 5) {
    updateBitmap();
    g.imageSmoothingEnabled = false;
    if (vx1 >= vx0 && vy1 >= vy0) g.drawImage(bmp, vx0, vy0, vx1 - vx0 + 1, vy1 - vy0 + 1, sx(vx0), sy(vy0), (vx1 - vx0 + 1) * z, (vy1 - vy0 + 1) * z);
  } else {
    const gap = z >= 8 ? Math.max(1, z * 0.06) : 0;
    for (const t in COLOR) paths[t] = new Path2D();
    for (let y = vy0; y <= vy1; y++)
      for (let x = vx0, i = y * ed.w + vx0; x <= vx1; x++, i++) {
        const t = cells[i];
        if (!t) continue;
        if (MULTIBLOCK[t]) paths[t].rect(sx(x) - 0.5, sy(y) - 0.5, z + 1, z + 1);
        else paths[t].rect(sx(x) + gap, sy(y) + gap, z - gap * 2, z - gap * 2);
      }
    for (const t in COLOR) { g.fillStyle = COLOR[t]; g.fill(paths[t]); }
    if (z >= 7)
      for (let y = vy0; y <= vy1; y++)
        for (let x = vx0, i = y * ed.w + vx0; x <= vx1; x++, i++) if (cells[i] && !MULTIBLOCK[cells[i]]) glyph(cells[i], sx(x), sy(y), z, i);
  }
  // Plasma cannons and fighter bays: one machine per unit (from the last analysis).
  if (info) {
    const ox = design.x0, oy = design.y0;
    const visible = (x0, y0, x1, y1) => x1 + ox >= vx0 && x0 + ox <= vx1 && y1 + oy >= vy0 && y0 + oy <= vy1;
    for (const w of [...info.weapons, ...info.unitGroups.map((gr) => ({ group: gr }))]) {
      if (!w.group) continue;
      const gr = w.group;
      if (!visible(gr.x0, gr.y0, gr.x1, gr.y1)) continue;
      const x = sx(gr.x0 + ox), y = sy(gr.y0 + oy), ww = (gr.x1 - gr.x0 + 1) * z, hh = (gr.y1 - gr.y0 + 1) * z;
      if (gr.ok && ww > 12) UNIT_ART[gr.type]?.(x, y, ww, hh, z, w);
      g.strokeStyle = gr.ok ? 'rgba(200,205,255,0.4)' : '#ff6b6b'; g.lineWidth = Math.max(1, dpr());
      g.strokeRect(x + 0.5, y + 0.5, ww - 1, hh - 1);
    }
    // Problems: loose blocks and buried weapons.
    g.fillStyle = 'rgba(255,80,80,0.45)';
    for (const c of info.loose) g.fillRect(sx((c % design.w) + ox), sy(((c / design.w) | 0) + oy), Math.max(z, 1), Math.max(z, 1));
    g.strokeStyle = '#ff6b6b'; g.lineWidth = Math.max(1.5, z * 0.12);
    for (const w of info.weapons) {
      if (!w.buried) continue;
      const x = sx(w.x - 0.5 + ox), y = sy(w.y - 0.5 + oy), m = z * 0.22, zz = Math.max(z, 6);
      g.beginPath(); g.moveTo(x + m, y + m); g.lineTo(x + zz - m, y + zz - m); g.moveTo(x + zz - m, y + m); g.lineTo(x + m, y + zz - m); g.stroke();
    }
    // Thrusters inside the hull do nothing (8 Dec 2026): a red X like a buried gun.
    if (info.thrIn) for (let c = 0; c < design.cells.length; c++) {
      if (!isThruster(design.cells[c]) || info.thrOut[c]) continue;
      const x = sx((c % design.w) + ox), y = sy(((c / design.w) | 0) + oy), m = z * 0.22, zz = Math.max(z, 6);
      g.beginPath(); g.moveTo(x + m, y + m); g.lineTo(x + zz - m, y + zz - m); g.moveTo(x + zz - m, y + m); g.lineTo(x + m, y + zz - m); g.stroke();
    }
    // Firing arcs: all of them, or just the weapon under the cursor.
    const hoverCell = hover ? ed.idx(hover[0], hover[1]) : -1;
    for (const w of info.weapons) {
      const at = ((w.y - 0.5 + oy) | 0) * ed.w + ((w.x - 0.5 + ox) | 0);
      const mine = w.group ? hover && hover[0] >= w.group.x0 + ox && hover[0] <= w.group.x1 + ox && hover[1] >= w.group.y0 + oy && hover[1] <= w.group.y1 + oy : at === hoverCell;
      if (!showArcs && !mine) continue;
      const wx = w.x + ox, wy = w.y + oy;
      if (!mine && (wx < vx0 - 20 || wx > vx1 + 20 || wy < vy0 - 20 || wy > vy1 + 20)) continue;
      if (w.route && !w.m0 && !w.m1) drawRoute(w.route, ox, oy, z, mine);
      else drawArc(w, sx(wx), sy(wy), z, mine);
    }
  }

  // Cursor preview (none when no block is selected, unless erasing a rectangle with a right drag).
  if (hover && !panning && !touchInspect && tool !== 'select' && (block !== null || drag)) {
    const [hx, hy] = hover;
    if (drag && tool === 'line') {
      const [ex, ey] = lineEnd(hx, hy);
      for (const [px, py] of ShipEditor.linePoints(drag.x, drag.y, ex, ey)) {
        if (ed.idx(px, py) < 0) continue;
        previewImages(px, py, 1, 1, drag.type);
      }
    } else if (drag && tool === 'rect') {
      const x0 = Math.min(drag.x, hx), y0 = Math.min(drag.y, hy), x1 = Math.max(drag.x, hx), y1 = Math.max(drag.y, hy);
      previewImages(x0, y0, x1 - x0 + 1, y1 - y0 + 1, drag.type, false);
    } else if (block === null) {
      // right drag with nothing selected: nothing to preview until the rectangle starts
    } else if (MULTIBLOCK[block]) {
      const n = MULTIBLOCK[block].size, [x0, y0] = ShipEditor.stampOrigin(hx, hy, block);
      previewImages(x0, y0, n, n, block);
    } else {
      if (block === BT.HUB) previewRect(hx, hy, 1, 1, block); else previewImages(hx, hy, 1, 1, block);
    }
  }
  drawSelection(z);
  if (info) drawProblems(z);
  drawGuideCells();
  if (loupe) drawLoupe();
}

// Phones (14 Dec 2026): a fingertip hides the squares it draws on, so while one finger is drawing a magnifier
// above it (beside it near the top edge) shows what's under the finger, 2.4x. Never set by a mouse.
let loupe = null; // { x, y } in client pixels
function drawLoupe() {
  const k = dpr(), r = canvas.getBoundingClientRect();
  const fx = (loupe.x - r.left) * k, fy = (loupe.y - r.top) * k, R = 62 * k, src = R / 2.4;
  let cx = fx, cy = fy - 104 * k;
  if (cy - R < 4 * k) { cy = fy; cx = fx + (fx > canvas.width / 2 ? -1 : 1) * 118 * k; }
  cx = Math.max(R + 4 * k, Math.min(canvas.width - R - 4 * k, cx)); cy = Math.max(R + 4 * k, Math.min(canvas.height - R - 4 * k, cy));
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
  g.fillStyle = '#05080d'; g.fillRect(cx - R, cy - R, 2 * R, 2 * R);
  g.imageSmoothingEnabled = false;
  g.drawImage(canvas, fx - src, fy - src, 2 * src, 2 * src, cx - R, cy - R, 2 * R, 2 * R);
  g.restore();
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.lineWidth = 2 * k; g.strokeStyle = '#86e8ff'; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 1 * k; g.strokeStyle = 'rgba(255,255,255,0.75)'; g.beginPath(); g.moveTo(cx - 7 * k, cy); g.lineTo(cx + 7 * k, cy); g.moveTo(cx, cy - 7 * k); g.lineTo(cx, cy + 7 * k); g.stroke();
  g.restore();
}

// Minimap: the whole build area with the visible part outlined. Click or drag to jump.
const mm = $('minimap'), mg = mm.getContext('2d');
function mmLayout() {
  const W = mm.width, H = mm.height, s = Math.min(W / ed.w, H / ed.h);
  return { s, ox: (W - ed.w * s) / 2, oy: (H - ed.h * s) / 2 };
}
function drawMinimap() {
  const d = Math.min(2, devicePixelRatio || 1);
  if (mm.width !== Math.round(mm.clientWidth * d)) { mm.width = Math.round(mm.clientWidth * d); mm.height = Math.round(mm.clientHeight * d); }
  updateBitmap();
  const { s, ox, oy } = mmLayout();
  mg.clearRect(0, 0, mm.width, mm.height);
  mg.fillStyle = 'rgba(134,170,220,0.06)'; mg.fillRect(ox, oy, ed.w * s, ed.h * s);
  mg.imageSmoothingEnabled = true; // averaging keeps thin hulls visible when shrunk
  mg.drawImage(bmp, ox, oy, ed.w * s, ed.h * s);
  if (info) for (const p of problems.spots.slice(0, 500)) { // what stops the ship being built: a red dot, however small it is
    mg.beginPath(); mg.arc(ox + (design.x0 + (p.x0 + p.x1 + 1) / 2) * s, oy + (design.y0 + (p.y0 + p.y1 + 1) / 2) * s, 3.5 * d, 0, Math.PI * 2);
    mg.fillStyle = '#ff6b6b'; mg.fill(); mg.strokeStyle = '#05080d'; mg.lineWidth = d; mg.stroke();
  }
  const r = canvas.getBoundingClientRect(), vw = r.width / cam.zoom, vh = r.height / cam.zoom;
  mg.strokeStyle = 'rgba(230,238,255,0.9)'; mg.lineWidth = d;
  mg.strokeRect(ox + (cam.x - vw / 2) * s, oy + (cam.y - vh / 2) * s, vw * s, vh * s);
}
function minimapJump(e) {
  const r = mm.getBoundingClientRect(), d = mm.width / r.width, { s, ox, oy } = mmLayout();
  cam.x = ((e.clientX - r.left) * d - ox) / s; cam.y = ((e.clientY - r.top) * d - oy) / s;
  clampCam(); dirty = true;
}
mm.addEventListener('pointerdown', (e) => { mm.setPointerCapture(e.pointerId); minimapJump(e); });
mm.addEventListener('pointermove', (e) => { if (e.buttons) minimapJump(e); });

/** Where a line being dragged ends: the cell under the pointer, snapped straight or to 45° while Shift is held. */
function lineEnd(hx, hy) { return drag && drag.snap ? ShipEditor.snapLine(drag.x, drag.y, hx, hy) : [hx, hy]; }

/** The preview of a block, unit or box, and faintly where the mirrors that are on will put it too. */
function previewImages(x, y, w, h, t, apart = true) { ed.images(x, y, w, h, apart).forEach((m, k) => previewRect(m.x, m.y, w, h, t, k > 0)); }
function previewRect(x, y, w, h, t, faint) {
  const z = cam.zoom * dpr();
  g.globalAlpha = faint ? 0.18 : 0.35;
  g.fillStyle = t ? COLOR[t] : '#ff6b6b';
  g.fillRect(sx(x), sy(y), w * z, h * z);
  g.globalAlpha = faint ? 0.4 : 0.9;
  g.strokeStyle = t ? '#e6eeff' : '#ff6b6b'; g.lineWidth = Math.max(1, dpr());
  g.strokeRect(sx(x) + 0.5, sy(y) + 0.5, w * z - 1, h * z - 1);
  g.globalAlpha = 1;
}

// Block details, drawn to match the replay viewer's look (fixed gun mounts, see renderer.js).
function glyph(t, x, y, z, i) {
  const c = z / 2, cx = x + c, cy = y + c;
  const circle = (r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); };
  const ring = (r, w, stroke) => { g.strokeStyle = stroke; g.lineWidth = w; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); };
  if (t === BT.HUB) { circle(z * 0.34, 'rgba(255,255,255,0.35)'); circle(z * 0.18, '#ffffff'); }
  else if (t === BT.ARMOR) { // rivets in the corners
    g.fillStyle = 'rgba(255,255,255,0.22)';
    for (const [dx, dy] of [[0.17, 0.17], [0.83, 0.17], [0.17, 0.83], [0.83, 0.83]]) { g.beginPath(); g.arc(x + z * dx, y + z * dy, z * 0.055, 0, Math.PI * 2); g.fill(); }
  } else if (t === BT.HEAVY) { // raised inner plate in a groove
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + z * 0.18, y + z * 0.18, z * 0.64, z * 0.64);
    g.fillStyle = 'rgba(255,255,255,0.09)'; g.fillRect(x + z * 0.24, y + z * 0.24, z * 0.52, z * 0.52);
  } else if (t === BT.FRAME) { // open truss
    g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = Math.max(1, z * 0.08);
    g.beginPath(); g.moveTo(x + z * 0.1, y + z * 0.1); g.lineTo(x + z * 0.9, y + z * 0.9); g.moveTo(x + z * 0.9, y + z * 0.1); g.lineTo(x + z * 0.1, y + z * 0.9); g.stroke();
  } else if (t === BT.THRUSTER) { ring(z * 0.3, Math.max(1, z * 0.1), 'rgba(200,210,225,0.55)'); circle(z * 0.2, '#ff8c3a'); circle(z * 0.09, '#ffe2b0'); }
  else if (t === BT.LASER || t === BT.CANNON || t === BT.PD || t === BT.MISSILE || t === BT.GUIDED) gunGlyph(t, cx, cy, z, i);
}

/**
 * Single-block weapons (second look, 20 Nov 2026, like the replay viewer): each points away from its
 * open neighbours (openDir in weaponLook.js), so a gun on the top edge points up. Drawn in the gun's
 * own frame: centre at the origin, barrel along +x, the block from -h to +h.
 */
function gunGlyph(t, cx, cy, z, i) {
  const h = z / 2, dir = i === undefined ? 0 : openDir(ed.cells, ed.w, ed.h, i);
  const disc = (x, y, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  g.save(); g.translate(cx, cy); g.rotate(lookAngle(dir));
  if (t === BT.LASER) { // a glowing crystal between two slim rails, energy line to a bright tip
    g.fillStyle = 'rgba(5,7,12,0.55)'; g.fillRect(-h * 0.9, -h * 0.9, h * 1.8, h * 1.8);
    g.fillStyle = '#c8d3dc'; for (const ry of [-0.22, 0.22]) g.fillRect(-h * 0.1, (ry - 0.06) * h, h * 1.07, h * 0.12);
    g.fillStyle = 'rgba(150,225,255,0.9)'; g.fillRect(h * 0.15, -h * 0.045, h * 0.75, h * 0.09);
    disc(h * 0.88, 0, h * 0.12, '#ffffff');
    g.fillStyle = '#e6f7ff'; g.beginPath(); g.moveTo(h * 0.33, 0); g.lineTo(-h * 0.22, -h * 0.31); g.lineTo(-h * 0.77, 0); g.lineTo(-h * 0.22, h * 0.31); g.fill();
    g.fillStyle = 'rgba(120,200,255,0.55)'; g.beginPath(); g.moveTo(h * 0.33, 0); g.lineTo(-h * 0.22, h * 0.31); g.lineTo(-h * 0.77, 0); g.fill();
  } else if (t === BT.CANNON) { // squat octagonal gunmetal turret, short fat barrel, vented muzzle brake
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(-h, -h, z, z);
    g.fillStyle = '#5b6068'; g.beginPath();
    for (let k = 0; k < 8; k++) { const a = (k + 0.5) * Math.PI / 4, rr = h * 0.6 / Math.cos(Math.PI / 8); g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    g.fill();
    g.fillStyle = '#8a9099'; g.fillRect(h * 0.3, -h * 0.25, h * 0.7, h * 0.5);
    g.fillStyle = '#a7adb5'; g.fillRect(h * 0.66, -h * 0.36, h * 0.31, h * 0.72);
    g.fillStyle = '#1b1d21'; for (const vx of [0.72, 0.87]) { g.fillRect(h * vx, -h * 0.36, h * 0.045, h * 0.09); g.fillRect(h * vx, h * 0.27, h * 0.045, h * 0.09); }
    g.fillStyle = '#07090d'; g.fillRect(h * 0.9, -h * 0.15, h * 0.1, h * 0.3);
  } else if (t === BT.PD) { // sensor dish with rings and a red eye, twin barrels
    g.strokeStyle = 'rgba(255,220,220,0.6)'; g.lineWidth = Math.max(1, z * 0.05);
    g.beginPath(); g.arc(0, 0, h * 0.5, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, 0, h * 0.3, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,225,225,0.85)';
    for (const by of [-0.17, 0.17]) g.fillRect(h * 0.22, (by - 0.065) * h, h * 0.75, h * 0.13);
    disc(0, 0, h * 0.16, '#ff3b30');
  } else { // missile pod: two missiles, warheads out, hazard stripes at the back (guided: green seekers)
    g.fillStyle = 'rgba(5,7,12,0.45)'; g.fillRect(-h * 0.85, -h * 0.85, h * 1.7, h * 1.7);
    g.save(); g.beginPath(); g.rect(-h, -h, h * 0.4, z); g.clip();
    g.strokeStyle = 'rgba(10,10,10,0.6)'; g.lineWidth = Math.max(1, z * 0.1);
    for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(-h + k * z * 0.3, h); g.lineTo(-h + k * z * 0.3 + z, -h); g.stroke(); }
    g.restore();
    for (const sy of [-0.36, 0.36]) {
      g.fillStyle = '#d9d2a6'; g.fillRect(-h * 0.52, (sy - 0.19) * h, h * 0.82, h * 0.38);
      g.fillStyle = t === BT.GUIDED ? '#7dffb0' : '#ff8a4a';
      g.beginPath(); g.moveTo(h * 0.3, (sy - 0.19) * h); g.lineTo(h * 0.86, sy * h); g.lineTo(h * 0.3, (sy + 0.19) * h); g.fill();
    }
  }
  g.restore();
}

/**
 * The picture of every multi-block unit, by block type. A NEW UNIT (anything in MULTIBLOCK) NEEDS A LINE HERE, and a new
 * single block a branch in glyph(): without one it shows as a plain square. tools/test-designer.mjs fails if one is missing.
 */
const UNIT_ART = {
  [BT.LANCE]: plasmaUnit, [BT.BAY]: bayUnit, [BT.AUTO]: autoUnit, [BT.FLAK]: flakUnit, [BT.SHIELD]: shieldUnit, [BT.RIFT]: riftUnit,
  [BT.HORROR]: horrorUnit, [BT.ANGEL]: angelUnit, [BT.DRAGON]: dragonUnit, [BT.WITCH]: witchUnit,
  [BT.CARGO]: merchantUnit, [BT.CLONE]: merchantUnit, [BT.MEGA]: thrusterUnit, [BT.GIGA]: thrusterUnit, [BT.TERA]: thrusterUnit,
};

/** A mega (2x2), giga (3x3) or terathruster (4x4), drawn like the viewer's: one big nozzle across the unit, with a ring
 * more for each size and a hot core (blue, violet, cyan). */
function thrusterUnit(x, y, ww, hh, z, { group: { type } }) {
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh) / 2, TAU = Math.PI * 2;
  const [metal, hot, rings] = type === BT.TERA ? ['#8fb0c8', '127,242,255', [0.875, 0.675, 0.475, 0.31]]
    : type === BT.GIGA ? ['#c48aa4', '217,140,255', [0.875, 0.675, 0.475]] : ['#a996cc', '140,178,255', [0.875, 0.675]];
  g.fillStyle = COLOR[type]; g.fillRect(x, y, ww, hh);
  g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(x, y, ww, R * 0.06); g.fillRect(x, y, R * 0.06, hh); // lit edges
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x, y + hh - R * 0.06, ww, R * 0.06); g.fillRect(x + ww - R * 0.06, y, R * 0.06, hh);
  g.fillStyle = metal; // a bolt in each corner
  for (const [px, py] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.beginPath(); g.arc(cx + px * R * 0.82, cy + py * R * 0.82, R * 0.06, 0, TAU); g.fill(); }
  g.fillStyle = '#14161d'; g.beginPath(); g.arc(cx, cy, R * 0.93, 0, TAU); g.fill(); // the bell
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.62);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.22, `rgba(${hot},1)`); gr.addColorStop(1, `rgba(${hot},0)`);
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R * 0.62, 0, TAU); g.fill();
  g.strokeStyle = metal;
  rings.forEach((r, k) => { g.lineWidth = Math.max(1, R * (k === 3 ? 0.05 : 0.08)); g.beginPath(); g.arc(cx, cy, R * r, 0, TAU); g.stroke(); });
}

/** A fighter bay: a dark hangar deck in a hazard-striped frame, a small fighter on its pad, landing lights. */
function bayUnit(x, y, ww, hh, z, wp) { // second look (20 Nov 2026): steel hangar, thin hazard rim, lit runway to open doors, small grey fighter
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh), f = R * 0.05;
  g.fillStyle = '#d2a93a'; g.fillRect(x, y, ww, hh);
  g.save(); g.beginPath(); g.rect(x, y, ww, hh); g.clip();
  g.strokeStyle = '#1d2026'; g.lineWidth = R * 0.035;
  for (let k = -5; k <= 5; k++) { g.beginPath(); g.moveTo(x + ww * (k / 5), y + hh); g.lineTo(x + ww * (k / 5 + 1), y); g.stroke(); }
  g.restore();
  g.fillStyle = '#3f444c'; g.fillRect(x + f, y + f, ww - 2 * f, hh - 2 * f);
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;
  for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(x + f, y + (hh * k) / 5); g.lineTo(x + ww - f, y + (hh * k) / 5); g.moveTo(x + (ww * k) / 5, y + f); g.lineTo(x + (ww * k) / 5, y + hh - f); g.stroke(); }
  g.save(); g.translate(cx, cy); g.rotate(lookAngle(unitDir(wp || {})));
  g.fillStyle = '#4b5159'; g.fillRect(-R * 0.36, -R * 0.11, R * 0.74, R * 0.22);
  g.fillStyle = '#ffb347'; for (let k = 0; k < 9; k++) for (const ey of [-0.095, 0.095]) g.fillRect(R * (-0.34 + k * 0.08), R * (ey - 0.008), R * 0.025, R * 0.016);
  g.fillStyle = '#16181c'; g.fillRect(R * 0.38, -R * 0.16, R * 0.065, R * 0.32);
  g.fillStyle = '#cfd5dd';
  g.beginPath(); g.moveTo(R * 0.08, 0); g.lineTo(R * -0.04, -R * 0.02); g.lineTo(R * -0.17, -R * 0.15); g.lineTo(R * -0.21, -R * 0.05); g.lineTo(R * -0.21, R * 0.05); g.lineTo(R * -0.17, R * 0.15); g.lineTo(R * -0.04, R * 0.02); g.closePath(); g.fill();
  g.fillStyle = '#7fd0ff'; g.beginPath(); g.ellipse(R * 0.0, 0, R * 0.02, R * 0.01, 0, 0, Math.PI * 2); g.fill();
  g.restore();
  g.fillStyle = '#ffb347';
  for (const [dx, dy] of [[0.09, 0.09], [0.91, 0.09], [0.09, 0.91], [0.91, 0.91]]) { g.beginPath(); g.arc(x + ww * dx, y + hh * dy, R * 0.02, 0, Math.PI * 2); g.fill(); }
}

/**
 * An auto gun unit (second look, 20 Nov 2026): a rotary cannon on an armoured mount, hazard-striped
 * ammunition box behind, three barrels pointing out of the hull (the middle of its line of fire, in
 * 45° steps, like the replay viewer).
 */
function autoUnit(x, y, ww, hh, z, wp) {
  const R = Math.min(ww, hh), cx = x + ww / 2, cy = y + hh / 2;
  const dir = wp && !wp.buried ? Math.round(arcCentre(wp.m0, wp.m1) / (Math.PI / 4)) * (Math.PI / 4) : 0;
  g.fillStyle = '#5a564b'; g.fillRect(x, y, ww, hh);
  g.fillStyle = '#8f8a7a'; g.fillRect(x, y, ww, R * 0.06); g.fillRect(x, y, R * 0.06, hh);
  g.fillStyle = '#3c3a33'; g.fillRect(x, y + hh - R * 0.06, ww, R * 0.06); g.fillRect(x + ww - R * 0.06, y, R * 0.06, hh);
  g.fillStyle = '#b9b3a0';
  for (const [dx, dy] of [[0.14, 0.14], [0.86, 0.14], [0.14, 0.86], [0.86, 0.86]]) { g.beginPath(); g.arc(x + ww * dx, y + hh * dy, R * 0.035, 0, Math.PI * 2); g.fill(); }
  g.save(); g.translate(cx, cy); g.rotate(dir);
  // ammunition box with hazard stripes
  g.fillStyle = '#6b6555'; g.fillRect(-R * 0.46, -R * 0.15, R * 0.26, R * 0.3);
  g.fillStyle = '#e0b23a'; g.fillRect(-R * 0.46, -R * 0.15, R * 0.07, R * 0.3);
  g.fillStyle = '#ffb347'; g.beginPath(); g.arc(-R * 0.3, 0, R * 0.025, 0, Math.PI * 2); g.fill();
  // barrels
  for (const by of [-0.085, 0, 0.085]) {
    g.fillStyle = '#cfc8b2'; g.fillRect(R * 0.06, (by - 0.033) * R, R * 0.435, R * 0.066);
    g.fillStyle = '#1a1b1e'; g.fillRect(R * 0.455, (by - 0.016) * R, R * 0.04, R * 0.032);
  }
  g.fillStyle = '#e8e2cc'; g.fillRect(R * 0.302, -R * 0.13, R * 0.056, R * 0.26);
  g.restore();
  // turret dome in its collar (lit from the upper left whichever way it points)
  g.fillStyle = '#2f2d28'; g.beginPath(); g.arc(cx, cy, R * 0.25, 0, Math.PI * 2); g.fill();
  const grd = g.createRadialGradient(cx - R * 0.08, cy - R * 0.08, R * 0.02, cx, cy, R * 0.21);
  grd.addColorStop(0, '#e9e3cf'); grd.addColorStop(1, '#6e6959');
  g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, R * 0.21, 0, Math.PI * 2); g.fill();
}

/** A flak cannon unit: gunmetal deck in an armoured rim, a turret ring with four big barrels, ammunition feeds, amber lights. */
function flakUnit(x, y, ww, hh, z, wp) {
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh);
  g.fillStyle = '#4a463d'; g.fillRect(x, y, ww, hh);
  g.fillStyle = '#5d584c'; g.fillRect(x + R * 0.06, y + R * 0.06, ww - R * 0.12, hh - R * 0.12);
  g.strokeStyle = '#3a372f'; g.lineWidth = R * 0.05; g.lineCap = 'round';
  for (const [ex, ey] of [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) { g.beginPath(); g.moveTo(x + ww * ex, y + hh * ey); g.lineTo(cx, cy); g.stroke(); }
  g.lineCap = 'butt';
  g.fillStyle = '#7a7466'; g.beginPath(); g.arc(cx, cy, R * 0.32, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#b8b09c'; g.lineWidth = R * 0.025; g.beginPath(); g.arc(cx, cy, R * 0.32, 0, Math.PI * 2); g.stroke();
  // four long barrels out of a mantlet, pointing out of the hull (20 Nov 2026)
  g.save(); g.translate(cx, cy); g.rotate(lookAngle(unitDir(wp || {})));
  for (const by of [-0.135, -0.045, 0.045, 0.135]) {
    g.fillStyle = '#c9c1ab'; g.fillRect(R * 0.12, (by - 0.028) * R, R * 0.365, R * 0.056);
    g.fillStyle = '#e2dac4'; g.fillRect(R * 0.41, (by - 0.04) * R, R * 0.06, R * 0.08);
    g.fillStyle = '#17181b'; g.fillRect(R * 0.47, (by - 0.013) * R, R * 0.015, R * 0.026);
  }
  g.fillStyle = '#9a937f'; g.beginPath(); g.ellipse(0, 0, R * 0.2, R * 0.2, 0, -Math.PI / 2, Math.PI / 2); g.lineTo(-R * 0.17, R * 0.2); g.lineTo(-R * 0.17, -R * 0.2); g.fill();
  g.restore();
  g.fillStyle = '#ffa646';
  for (const [dx, dy] of [[0.11, 0.11], [0.89, 0.11], [0.11, 0.89], [0.89, 0.89]]) { g.beginPath(); g.arc(x + ww * dx, y + hh * dy, R * 0.025, 0, Math.PI * 2); g.fill(); }
}

/** A cargo hold (crates under a hatch) or cloning vats (rows of green-lit tanks): merchant units (trade, 7 Dec 2026). */
function merchantUnit(x, y, ww, hh, z, { group: { type } }) {
  const R = Math.min(ww, hh);
  if (type === BT.CARGO) {
    g.fillStyle = '#3a2e1e'; g.fillRect(x, y, ww, hh);
    g.fillStyle = '#5b4528'; g.fillRect(x + R * 0.05, y + R * 0.05, ww - R * 0.1, hh - R * 0.1);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const cx = x + R * (0.12 + i * 0.27), cy = y + R * (0.12 + j * 0.27);
      g.fillStyle = (i + j) % 2 ? '#a07a3f' : '#8a6a3c'; g.fillRect(cx, cy, R * 0.22, R * 0.22);
      g.strokeStyle = '#3a2e1e'; g.lineWidth = R * 0.012; g.strokeRect(cx, cy, R * 0.22, R * 0.22);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + R * 0.22, cy + R * 0.22); g.stroke();
    }
  } else {
    g.fillStyle = '#16302a'; g.fillRect(x, y, ww, hh);
    g.fillStyle = '#21463b'; g.fillRect(x + R * 0.05, y + R * 0.05, ww - R * 0.1, hh - R * 0.1);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) {
      const cx = x + R * (0.22 + i * 0.28), cy = y + R * (0.3 + j * 0.4), gr = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.12);
      gr.addColorStop(0, '#d9ffe8'); gr.addColorStop(0.5, '#5be39a'); gr.addColorStop(1, '#1e5a40');
      g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, R * 0.1, R * 0.15, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#9fc9b4'; g.lineWidth = R * 0.012; g.stroke();
    }
  }
}

/** A shield generator unit: a teal emitter dish in a ring of coils, glowing cyan. */
function shieldUnit(x, y, ww, hh, z) {
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh);
  g.fillStyle = '#1d3a40'; g.fillRect(x, y, ww, hh);
  g.fillStyle = '#25505a'; g.fillRect(x + R * 0.05, y + R * 0.05, ww - R * 0.1, hh - R * 0.1);
  g.fillStyle = '#3c7d88';
  for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; g.beginPath(); g.arc(cx + Math.cos(a) * R * 0.34, cy + Math.sin(a) * R * 0.34, R * 0.07, 0, Math.PI * 2); g.fill(); }
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.26);
  gr.addColorStop(0, '#e8ffff'); gr.addColorStop(0.45, '#5fe6ff'); gr.addColorStop(1, '#1f6f80');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R * 0.26, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(140,240,255,0.6)'; g.lineWidth = R * 0.02; g.beginPath(); g.arc(cx, cy, R * 0.44, 0, Math.PI * 2); g.stroke();
}

/** An interdimensional horror pod (8 Dec 2026), drawn like the viewer's: a riveted cradle, four clamps, a green vat with a dark shape and yellow-green eyes. */
function horrorUnit(x, y, ww, hh) {
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh);
  g.fillStyle = '#252b27'; g.fillRect(x, y, ww, hh);
  g.fillStyle = '#323c35'; g.fillRect(x + R * 0.05, y + R * 0.05, ww - R * 0.1, hh - R * 0.1);
  g.strokeStyle = '#5f7466'; g.lineWidth = R * 0.06;
  for (const [px, py] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.beginPath(); g.moveTo(cx + px * R * 0.42, cy + py * R * 0.42); g.lineTo(cx + px * R * 0.22, cy + py * R * 0.22); g.stroke(); }
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.3);
  gr.addColorStop(0, '#05180b'); gr.addColorStop(0.45, '#0c3a1c'); gr.addColorStop(0.8, '#2cff6a'); gr.addColorStop(1, '#1a5e33');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R * 0.3, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(150,255,190,0.8)'; g.lineWidth = R * 0.025; g.beginPath(); g.arc(cx, cy, R * 0.3, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(93,255,143,0.7)'; g.lineWidth = R * 0.018; g.setLineDash([R * 0.05, R * 0.05]); g.beginPath(); g.arc(cx, cy, R * 0.37, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#f4ff5a';
  for (const py of [-1, 1]) { g.beginPath(); g.arc(cx + R * 0.045, cy + py * R * 0.03, R * 0.018, 0, Math.PI * 2); g.fill(); }
}

/** Dimension Aurora Horror's summoning circle (redrawn 14 Dec 2026), drawn like the viewer's: white marble slabs, a raised rim with a
 * gold line and gold corner stars, a gold ring of runes round a dark channel of aurora light, an eight-pointed star of inlay, and her
 * emblem: a sword with a curved guard and a gem in its pommel, two feathered wings spread from its hilt. */
function angelUnit(x, y, ww, hh) {
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh), TAU = Math.PI * 2;
  g.fillStyle = '#c9c2b2'; g.fillRect(x, y, ww, hh);
  g.fillStyle = '#ebe6da'; g.fillRect(x + R * 0.04, y + R * 0.04, ww - R * 0.08, hh - R * 0.08);
  g.strokeStyle = 'rgba(150,140,120,0.35)'; g.lineWidth = Math.max(1, R * 0.006); // slab joints
  for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x + ww * k / 4, y + R * 0.04); g.lineTo(x + ww * k / 4, y + hh - R * 0.04); g.moveTo(x + R * 0.04, y + hh * k / 4); g.lineTo(x + ww - R * 0.04, y + hh * k / 4); g.stroke(); }
  g.strokeStyle = '#d9a640'; g.lineWidth = R * 0.008; g.strokeRect(x + R * 0.062, y + R * 0.062, ww - R * 0.124, hh - R * 0.124);
  g.fillStyle = '#e8b54a';
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { // a four-pointed star in each corner
    const px = cx + sx * R * 0.395, py = cy + sy * R * 0.395, s = R * 0.05, n = R * 0.008;
    g.beginPath(); g.moveTo(px, py - s); g.lineTo(px + n, py - n); g.lineTo(px + s, py); g.lineTo(px + n, py + n); g.lineTo(px, py + s); g.lineTo(px - n, py + n); g.lineTo(px - s, py); g.lineTo(px - n, py - n); g.closePath(); g.fill();
  }
  g.save(); g.beginPath(); g.arc(cx, cy, R * 0.425, 0, TAU); g.arc(cx, cy, R * 0.372, 0, TAU, true); g.fillStyle = '#e2b24a'; g.fill('evenodd'); g.restore(); // the rune ring
  g.fillStyle = '#7a5520';
  for (let k = 0; k < 36; k++) { const a = (k / 36) * TAU; g.save(); g.translate(cx + Math.cos(a) * R * 0.4, cy + Math.sin(a) * R * 0.4); g.rotate(a); g.fillRect(-R * 0.012, -R * 0.0035 - (k % 3) * R * 0.004, R * 0.024, R * 0.007); if (k % 2) g.fillRect(-R * 0.003, -R * 0.012, R * 0.006, R * 0.024); g.restore(); }
  const ch = g.createConicGradient ? g.createConicGradient(0, cx, cy) : null; // the aurora channel
  if (ch) { ch.addColorStop(0, '#ffd27a'); ch.addColorStop(0.25, '#7fffd4'); ch.addColorStop(0.5, '#ff9ad6'); ch.addColorStop(0.75, '#9fe8ff'); ch.addColorStop(1, '#ffd27a'); }
  g.lineWidth = R * 0.055; g.strokeStyle = '#2a2c3c'; g.beginPath(); g.arc(cx, cy, R * 0.342, 0, TAU); g.stroke();
  g.globalAlpha = 0.55; g.lineWidth = R * 0.03; g.strokeStyle = ch || '#ffd27a'; g.beginPath(); g.arc(cx, cy, R * 0.342, 0, TAU); g.stroke(); g.globalAlpha = 1;
  g.strokeStyle = '#e2b24a'; g.lineWidth = R * 0.01; g.beginPath(); g.arc(cx, cy, R * 0.307, 0, TAU); g.stroke();
  g.fillStyle = '#e8b54a';
  for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU, L = k % 2 ? 0.235 : 0.295, w = 0.028; g.beginPath(); g.moveTo(cx + Math.cos(a) * R * L, cy + Math.sin(a) * R * L); g.lineTo(cx + Math.cos(a + 1.57) * R * w, cy + Math.sin(a + 1.57) * R * w); g.lineTo(cx + Math.cos(a - 1.57) * R * w, cy + Math.sin(a - 1.57) * R * w); g.fill(); }
  for (const s of [-1, 1]) { // wings: seven long feathers, five coverts over them
    for (const [n, a0, a1, l0, l1, wd] of [[7, 1.9, 2.85, 0.14, 0.22, 0.024], [5, 1.85, 2.7, 0.085, 0.11, 0.03]]) for (let k = 0; k < n; k++) {
      const t = k / (n - 1), a = a0 + (a1 - a0) * t, len = l0 + (l1 - l0) * Math.sin(t * 2.6 + 0.3) * (n === 5 ? 0.6 : 1);
      g.save(); g.translate(cx - R * 0.085, cy + s * R * 0.028); g.rotate(s * a);
      g.fillStyle = '#fffaf0'; g.strokeStyle = '#b9ab8a'; g.lineWidth = Math.max(1, R * 0.005);
      g.beginPath(); g.ellipse(R * len * 0.5, 0, R * len * 0.5, R * wd, 0, 0, TAU); g.fill(); g.stroke();
      g.strokeStyle = '#d9a640'; g.beginPath(); g.moveTo(0, 0); g.lineTo(R * len * 0.85, 0); g.stroke();
      g.restore();
    }
  }
  g.fillStyle = '#eef0f8'; g.beginPath(); g.moveTo(cx - R * 0.07, cy - R * 0.024); g.lineTo(cx + R * 0.195, cy - R * 0.024); g.lineTo(cx + R * 0.275, cy); g.lineTo(cx + R * 0.195, cy + R * 0.024); g.lineTo(cx - R * 0.07, cy + R * 0.024); g.fill(); // the blade
  g.strokeStyle = '#9da3b4'; g.lineWidth = Math.max(1, R * 0.006); g.beginPath(); g.moveTo(cx - R * 0.07, cy); g.lineTo(cx + R * 0.17, cy); g.stroke();
  g.strokeStyle = '#e2b24a'; g.lineWidth = R * 0.024; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx - R * 0.072, cy - R * 0.105); g.quadraticCurveTo(cx - R * 0.09, cy, cx - R * 0.072, cy + R * 0.105); g.stroke(); // the guard
  g.lineWidth = R * 0.02; g.strokeStyle = '#c08a30'; g.beginPath(); g.moveTo(cx - R * 0.083, cy); g.lineTo(cx - R * 0.15, cy); g.stroke(); g.lineCap = 'butt'; // the grip
  g.fillStyle = '#e2b24a'; g.beginPath(); g.arc(cx - R * 0.168, cy, R * 0.025, 0, TAU); g.fill();
  g.fillStyle = '#9fe8ff'; g.beginPath(); g.arc(cx - R * 0.168, cy, R * 0.013, 0, TAU); g.fill();
}

/** Dimension Inferno Horror's summoning gate (redrawn 14 Dec 2026), drawn like the viewer's: basalt split by lava cracks, an iron rim with
 * horns at the corners, an iron ring round a band of burning runes, a pit of dark red scales with three molten claw gashes, and a great
 * slit dragon's eye with a burning iris. */
function dragonUnit(x, y, ww, hh) {
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh), TAU = Math.PI * 2;
  g.fillStyle = '#4a4040'; g.fillRect(x, y, ww, hh);
  g.fillStyle = '#2a1f1f'; g.fillRect(x + R * 0.05, y + R * 0.05, ww - R * 0.1, hh - R * 0.1);
  g.strokeStyle = '#ff6a1a'; g.lineWidth = Math.max(1, R * 0.008); // lava cracks (the same pattern every time)
  let sd = 7; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 16; k++) { // from the edges inwards (the ring covers their ends)
    const e = rnd() * 4 | 0, t = 0.08 + rnd() * 0.84;
    let px = x + ww * (e < 2 ? t : e === 2 ? 0.06 : 0.94), py = y + hh * (e >= 2 ? t : e === 0 ? 0.06 : 0.94);
    g.beginPath(); g.moveTo(px, py);
    for (let j = 0; j < 4; j++) { px += (cx - px) * 0.14 + (rnd() - 0.5) * R * 0.07; py += (cy - py) * 0.14 + (rnd() - 0.5) * R * 0.07; g.lineTo(px, py); }
    g.stroke();
  }
  g.fillStyle = '#8a7f7a';
  for (let k = 0; k < 8; k++) for (const [px, py] of [[x + ww * (k + 0.5) / 8, y + R * 0.025], [x + ww * (k + 0.5) / 8, y + hh - R * 0.025], [x + R * 0.025, y + hh * (k + 0.5) / 8], [x + ww - R * 0.025, y + hh * (k + 0.5) / 8]]) { g.beginPath(); g.arc(px, py, R * 0.01, 0, TAU); g.fill(); }
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (const sw of [0, 1]) { // a pair of horns at each corner, bone pale at the tip
    const P = (ax, ay) => sw ? [cx + sx * ay * R, cy + sy * ax * R] : [cx + sx * ax * R, cy + sy * ay * R];
    const [ax, ay] = P(0.468, 0.25), [kx, ky] = P(0.478, 0.452), [bx, by] = P(0.35, 0.44);
    const gr = g.createLinearGradient(ax, ay, bx, by); gr.addColorStop(0, '#52402e'); gr.addColorStop(1, '#e6d6b4');
    g.strokeStyle = gr; g.lineCap = 'round';
    for (let k = 0; k < 6; k++) { const h0 = k / 6, h1 = (k + 1) / 6, q = (h) => [(1 - h) * (1 - h) * ax + 2 * (1 - h) * h * kx + h * h * bx, (1 - h) * (1 - h) * ay + 2 * (1 - h) * h * ky + h * h * by]; const [p0x, p0y] = q(h0), [p1x, p1y] = q(h1); g.lineWidth = R * 0.06 * (1 - h0 * 0.9); g.beginPath(); g.moveTo(p0x, p0y); g.lineTo(p1x, p1y); g.stroke(); }
    g.lineCap = 'butt';
  }
  g.strokeStyle = '#5a504e'; g.lineWidth = R * 0.04; g.beginPath(); g.arc(cx, cy, R * 0.411, 0, TAU); g.stroke();
  g.fillStyle = '#120808'; g.beginPath(); g.arc(cx, cy, R * 0.392, 0, TAU); g.fill();
  g.fillStyle = '#ff7a22';
  for (let k = 0; k < 30; k++) { const a = (k / 30) * TAU; g.save(); g.translate(cx + Math.cos(a) * R * 0.37, cy + Math.sin(a) * R * 0.37); g.rotate(a); g.fillRect(-R * 0.012, -R * 0.003, R * 0.024, R * 0.006); g.fillRect((k % 3 - 1) * R * 0.007, -R * 0.011, R * 0.005, R * 0.022); g.restore(); }
  g.strokeStyle = '#5a504e'; g.lineWidth = R * 0.014; g.beginPath(); g.arc(cx, cy, R * 0.34, 0, TAU); g.stroke();
  g.save(); g.beginPath(); g.arc(cx, cy, R * 0.333, 0, TAU); g.clip();
  g.fillStyle = '#3a0c08'; g.fillRect(cx - R * 0.34, cy - R * 0.34, R * 0.68, R * 0.68);
  const s = R / 15; // rows of scales
  for (let j = -6; j <= 5; j++) for (let i = -6; i <= 6; i++) {
    const px = cx + (i + ((j & 1) ? 0.5 : 0)) * s, py = cy + j * s, gr = g.createRadialGradient(px, py + s * 0.2, 0, px, py, s * 0.6);
    gr.addColorStop(0, '#8a2414'); gr.addColorStop(1, '#3a0a06'); g.fillStyle = gr;
    g.beginPath(); g.arc(px, py, s * 0.56, 0, Math.PI); g.fill();
  }
  g.strokeStyle = '#ffa040'; g.lineCap = 'round'; // three molten claw gashes
  for (let k = 0; k < 3; k++) { const ax = cx + (-0.3 + k * 0.035) * R, ay = cy + (0.05 + k * 0.055) * R; g.lineWidth = R * 0.018; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + R * 0.13, ay + R * 0.11); g.stroke(); }
  g.lineCap = 'butt'; g.restore();
  g.fillStyle = '#1a0806'; g.beginPath(); g.moveTo(cx - R * 0.23, cy); g.quadraticCurveTo(cx, cy - R * 0.26, cx + R * 0.23, cy); g.quadraticCurveTo(cx, cy + R * 0.26, cx - R * 0.23, cy); g.fill(); // the lids
  g.save(); g.beginPath(); g.moveTo(cx - R * 0.2, cy); g.quadraticCurveTo(cx, cy - R * 0.21, cx + R * 0.2, cy); g.quadraticCurveTo(cx, cy + R * 0.21, cx - R * 0.2, cy); g.clip();
  g.fillStyle = '#4a0a04'; g.fillRect(cx - R * 0.2, cy - R * 0.11, R * 0.4, R * 0.22);
  const ir = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.09);
  ir.addColorStop(0, '#ffe08a'); ir.addColorStop(0.45, '#ff7a14'); ir.addColorStop(0.85, '#b0200a'); ir.addColorStop(1, '#4a0804');
  g.fillStyle = ir; g.beginPath(); g.arc(cx, cy, R * 0.09, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(90,10,0,0.45)'; g.lineWidth = Math.max(1, R * 0.004);
  for (let k = 0; k < 24; k++) { const a = (k / 24) * TAU; g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 0.025, cy + Math.sin(a) * R * 0.025); g.lineTo(cx + Math.cos(a) * R * 0.085, cy + Math.sin(a) * R * 0.085); g.stroke(); }
  g.fillStyle = '#080202'; g.beginPath(); g.ellipse(cx, cy, R * 0.017, R * 0.08, 0, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,245,220,0.8)'; g.beginPath(); g.arc(cx - R * 0.03, cy - R * 0.03, R * 0.01, 0, TAU); g.fill();
  g.restore();
}

/** Dimension Umbra Horror's summoning mirror (redrawn 14 Dec 2026), drawn like the viewer's: an oval of dark violet glass in a beaded
 * silver frame edged with thorns, a crown on its crest, gems at its sides and a teardrop below; in the glass violet mist, her sigil
 * (a stem through a diamond under a crescent bowl; no pentagram, 15 Dec 2026) in a ring of runes, and a crescent moon. */
function witchUnit(x, y, ww, hh) {
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh), TAU = Math.PI * 2, rx = R * 0.33, ry = R * 0.385;
  g.fillStyle = '#7d7590'; g.fillRect(x, y, ww, hh);
  g.fillStyle = '#251a2e'; g.fillRect(x + R * 0.04, y + R * 0.04, ww - R * 0.08, hh - R * 0.08);
  g.strokeStyle = 'rgba(120,80,150,0.25)'; g.lineWidth = Math.max(1, R * 0.006); // damask
  for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) { const px = x + ww * (i + 0.5 + (j & 1) * 0.5) / 9, py = y + hh * (j + 0.5) / 9, s = R * 0.033; g.beginPath(); g.moveTo(px, py - s); g.lineTo(px + s, py); g.lineTo(px, py + s); g.lineTo(px - s, py); g.closePath(); g.stroke(); }
  g.fillStyle = '#6c6680'; g.beginPath(); // thorns round the frame (none under the crown)
  for (let k = 0; k <= 60; k++) { const a = (k / 60) * TAU, t = k % 2 ? 1.2 : 1.14; if (Math.abs(Math.cos(a)) < 0.27 && Math.sin(a) < 0) { g.lineTo(cx + Math.cos(a) * rx * 1.14, cy + Math.sin(a) * ry * 1.14); continue; } g.lineTo(cx + Math.cos(a) * rx * t, cy + Math.sin(a) * ry * t); }
  g.fill();
  const fr = g.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry); fr.addColorStop(0, '#f2eefa'); fr.addColorStop(1, '#8b85a0');
  g.fillStyle = fr; g.beginPath(); g.ellipse(cx, cy, rx * 1.14, ry * 1.14, 0, 0, TAU); g.fill();
  g.fillStyle = '#ffffff';
  for (let k = 0; k < 44; k++) { const a = (k / 44) * TAU; g.beginPath(); g.arc(cx + Math.cos(a) * rx * 1.075, cy + Math.sin(a) * ry * 1.075, R * 0.011, 0, TAU); g.fill(); }
  const gl = g.createRadialGradient(cx - rx * 0.3, cy - ry * 0.3, 0, cx, cy, ry);
  gl.addColorStop(0, '#5a2a88'); gl.addColorStop(0.6, '#2a1340'); gl.addColorStop(1, '#140a20');
  g.fillStyle = gl; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fill();
  g.strokeStyle = '#e8e4f2'; g.lineWidth = R * 0.008; g.stroke();
  g.save(); g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.clip(); // violet mist
  g.globalAlpha = 0.35; g.strokeStyle = '#a45cff'; g.lineWidth = R * 0.05;
  for (const [a0, r0] of [[0.4, 0.28], [2.6, 0.2], [4.4, 0.3]]) { g.beginPath(); g.arc(cx, cy, R * r0, a0, a0 + 1.6); g.stroke(); }
  g.globalAlpha = 1; g.restore();
  g.strokeStyle = '#d58cff'; g.lineWidth = Math.max(1, R * 0.008); g.beginPath(); // her sigil (15 Dec 2026, not a pentagram): a stem with bars at its ends through a diamond, under a crescent bowl, three dots
  g.moveTo(cx, cy - R * 0.17); g.lineTo(cx, cy + R * 0.17);
  for (const e of [-1, 1]) { g.moveTo(cx - R * 0.035, cy + e * R * 0.17); g.lineTo(cx + R * 0.035, cy + e * R * 0.17); }
  g.moveTo(cx, cy - R * 0.1); g.lineTo(cx + R * 0.06, cy); g.lineTo(cx, cy + R * 0.1); g.lineTo(cx - R * 0.06, cy); g.closePath();
  g.stroke(); g.beginPath(); g.arc(cx, cy - R * 0.2, R * 0.15, Math.PI * 0.18, Math.PI * 0.82); g.stroke();
  g.fillStyle = '#d58cff';
  for (const a of [Math.PI * 0.5, Math.PI * 0.5 + 2.1, Math.PI * 0.5 - 2.1]) { g.beginPath(); g.arc(cx + Math.cos(a) * R * 0.15, cy + Math.sin(a) * R * 0.15, R * 0.012, 0, Math.PI * 2); g.fill(); }
  g.beginPath(); g.arc(cx, cy, R * 0.212, 0, TAU); g.stroke();
  g.lineWidth = Math.max(1, R * 0.005); g.beginPath(); g.arc(cx, cy, R * 0.252, 0, TAU); g.stroke();
  g.fillStyle = '#d58cff';
  for (let k = 0; k < 26; k++) { const a = (k / 26) * TAU; g.save(); g.translate(cx + Math.cos(a) * R * 0.232, cy + Math.sin(a) * R * 0.232); g.rotate(a); g.fillRect(-R * 0.009, -R * 0.0025, R * 0.018, R * 0.005); if (k % 2) g.fillRect(-R * 0.0025, -R * 0.007, R * 0.005, R * 0.014); g.restore(); }
  g.fillStyle = '#ff9af0'; g.beginPath(); g.arc(cx, cy - R * 0.305, R * 0.032, 0, TAU); g.fill(); // crescent
  g.fillStyle = '#3a1f52'; g.beginPath(); g.arc(cx + R * 0.014, cy - R * 0.313, R * 0.027, 0, TAU); g.fill();
  g.fillStyle = '#ece8f6'; g.beginPath(); g.moveTo(cx - R * 0.085, cy - R * 0.4); // the crown
  for (const [px, py] of [[-0.085, -0.44], [-0.055, -0.475], [-0.027, -0.44], [0, -0.48], [0.027, -0.44], [0.055, -0.475], [0.085, -0.44], [0.085, -0.4]]) g.lineTo(cx + px * R, cy + py * R);
  g.fill();
  g.fillStyle = '#ff9af0';
  for (const [px, py, r] of [[-0.055, -0.455, 0.011], [0, -0.462, 0.012], [0.055, -0.455, 0.011], [-0.375, 0, 0.014], [0.375, 0, 0.014], [0, 0.455, 0.016]]) { g.beginPath(); g.arc(cx + px * R, cy + py * R, R * r, 0, TAU); g.fill(); }
}

/** A rift engine (22 Nov 2026), drawn like the viewer's: armoured housing, two rings, a green vortex. */
function riftUnit(x, y, ww, hh) {
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh);
  g.fillStyle = '#20282b'; g.fillRect(x, y, ww, hh);
  g.fillStyle = '#2c3639'; g.fillRect(x + R * 0.03, y + R * 0.03, ww - R * 0.06, hh - R * 0.06);
  g.fillStyle = '#3a474a';
  for (const [px, py] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.beginPath(); g.arc(cx + px * R * 0.39, cy + py * R * 0.39, R * 0.05, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#5dff8f';
  for (const [px, py] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.beginPath(); g.arc(cx + px * R * 0.39, cy + py * R * 0.39, R * 0.02, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = '#59666a'; g.lineWidth = R * 0.07; g.beginPath(); g.arc(cx, cy, R * 0.415, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#3dff86'; g.lineWidth = R * 0.015; g.beginPath(); g.arc(cx, cy, R * 0.36, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#46524f'; g.lineWidth = R * 0.07; g.beginPath(); g.arc(cx, cy, R * 0.3, 0, Math.PI * 2); g.stroke();
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.26);
  gr.addColorStop(0, '#effff4'); gr.addColorStop(0.2, '#5dff8f'); gr.addColorStop(0.7, '#12542b'); gr.addColorStop(1, '#0b2a18');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R * 0.26, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(93,255,143,0.55)'; g.lineWidth = R * 0.012;
  for (let k = 0; k < 3; k++) { g.beginPath(); for (let j = 0; j <= 30; j++) { const r = (j / 30) * R * 0.25, a = k * 2.094 + j * 0.2; j ? g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r) : g.moveTo(cx, cy); } g.stroke(); }
}

/** A plasma cannon unit, drawn as one machine: housing, corner machinery, pipes into a blue orb. */
function plasmaUnit(x, y, ww, hh, z, wp) {
  const cx = x + ww / 2, cy = y + hh / 2, R = Math.min(ww, hh);
  g.fillStyle = '#23283f'; g.fillRect(x, y, ww, hh);
  g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1;
  for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(x + (ww * k) / 5, y); g.lineTo(x + (ww * k) / 5, y + hh); g.moveTo(x, y + (hh * k) / 5); g.lineTo(x + ww, y + (hh * k) / 5); g.stroke(); }
  g.fillStyle = '#3a4160';
  for (const [dx, dy] of [[0.04, 0.04], [0.8, 0.04], [0.04, 0.8], [0.8, 0.8]]) g.fillRect(x + ww * dx, y + hh * dy, ww * 0.16, hh * 0.16);
  g.lineCap = 'round';
  for (const [ex, ey] of [[0, 0.5], [1, 0.5], [0.5, 0], [0.5, 1], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) {
    g.strokeStyle = '#8f98b8'; g.lineWidth = R * 0.05;
    g.beginPath(); g.moveTo(x + ww * ex, y + hh * ey); g.lineTo(cx, cy); g.stroke();
    g.strokeStyle = '#4f9dff'; g.lineWidth = R * 0.018;
    g.beginPath(); g.moveTo(x + ww * ex, y + hh * ey); g.lineTo(cx, cy); g.stroke();
  }
  g.lineCap = 'butt';
  // the emitter barrel from the orb out of the hull, wound with glowing coils (20 Nov 2026)
  g.save(); g.translate(cx, cy); g.rotate(lookAngle(unitDir(wp || {})));
  g.fillStyle = '#5d6684'; g.fillRect(R * 0.17, -R * 0.085, R * 0.32, R * 0.17);
  g.fillStyle = '#4f9dff'; for (let k = 0; k < 5; k++) g.fillRect(R * (0.245 + k * 0.034), -R * 0.085, R * 0.014, R * 0.17);
  g.fillStyle = '#9fd0ff'; g.fillRect(R * 0.17, -R * 0.012, R * 0.3, R * 0.024);
  g.fillStyle = '#c3cbe6'; g.fillRect(R * 0.415, -R * 0.115, R * 0.07, R * 0.23);
  g.restore();
  g.strokeStyle = '#a9b2d0'; g.lineWidth = R * 0.03; g.beginPath(); g.arc(cx, cy, R * 0.215, 0, Math.PI * 2); g.stroke();
  const grad = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.17);
  grad.addColorStop(0, '#f4fbff'); grad.addColorStop(0.45, '#7fc8ff'); grad.addColorStop(1, '#2a5fd8');
  g.fillStyle = grad; g.beginPath(); g.arc(cx, cy, R * 0.17, 0, Math.PI * 2); g.fill();
}

// A fighter bay's way out along a tunnel with corners: a dashed line with an arrow at the exit.
function drawRoute(pts, ox, oy, z, strong) {
  g.lineWidth = Math.max(2, z * 0.25);
  g.strokeStyle = strong ? 'rgba(255,179,92,0.95)' : 'rgba(255,179,92,0.45)';
  g.setLineDash([Math.max(4, z * 0.6), Math.max(3, z * 0.4)]);
  g.beginPath();
  for (let k = 0; k < pts.length; k += 2) { const x = sx(pts[k] + ox), y = sy(pts[k + 1] + oy); if (k) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
  g.setLineDash([]);
  const n = pts.length, x1 = sx(pts[n - 2] + ox), y1 = sy(pts[n - 1] + oy), a = Math.atan2(pts[n - 1] - pts[n - 3], pts[n - 2] - pts[n - 4]), L = Math.max(8, z * 1.2);
  g.fillStyle = g.strokeStyle;
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x1 - Math.cos(a - 0.45) * L, y1 - Math.sin(a - 0.45) * L); g.lineTo(x1 - Math.cos(a + 0.45) * L, y1 - Math.sin(a + 0.45) * L); g.closePath(); g.fill();
}

function drawArc(w, x, y, z, strong) {
  // Direction only: real ranges (30 to 700 blocks) dwarf the ship, so arcs are drawn short.
  // A heavy laser's arc starts at the edge of its 10x10 unit, so draw it well past that.
  const R = w.group ? (w.group.x1 - w.group.x0 + 1) * z * (strong ? 1.6 : 1.2)
    : Math.min(110 * dpr(), Math.max(28 * dpr(), (strong ? 4 : 2.5) * z));
  g.lineWidth = Math.max(1, dpr());
  if (w.buried) return;
  if (w.omni) {
    g.setLineDash([4 * dpr(), 4 * dpr()]);
    g.strokeStyle = strong ? 'rgba(255,179,92,0.9)' : 'rgba(255,179,92,0.35)';
    g.beginPath(); g.arc(x, y, R * (w.group ? 1.6 : 0.8), 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    return;
  }
  // Draw each run of open directions as one wedge.
  const half = Math.PI / ARC_BINS;
  g.fillStyle = strong ? 'rgba(134,232,255,0.16)' : 'rgba(134,232,255,0.06)';
  g.strokeStyle = strong ? 'rgba(134,232,255,0.8)' : 'rgba(134,232,255,0.22)';
  for (const [k0, k1] of openRuns(w)) {
    g.beginPath(); g.moveTo(x, y); g.arc(x, y, R, binAngle(k0) - half, binAngle(k1) + half); g.closePath();
    g.fill(); g.stroke();
  }
}

/** Runs of consecutive open slices [first, last] (last may exceed ARC_BINS when a run wraps). */
function openRuns(w) {
  const open = (k) => binOpen(w.m0, w.m1, ((k % ARC_BINS) + ARC_BINS) % ARC_BINS);
  let start = 0;
  while (start < ARC_BINS && open(start)) start++; // begin just after a closed slice
  const runs = [];
  for (let i = 1; i <= ARC_BINS; i++) {
    const k = start + i;
    if (!open(k)) continue;
    let e = k;
    while (e + 1 <= start + ARC_BINS && open(e + 1)) e++;
    runs.push([k, e]); i = e - start;
  }
  return runs;
}

/** Middle direction of the widest open run, as a compass word. */
function mainSide(w) {
  let best = null;
  for (const r of openRuns(w)) if (!best || r[1] - r[0] > best[1] - best[0]) best = r;
  if (!best) return '';
  const a = (binAngle(best[0]) + binAngle(best[1])) / 2;
  return SIDES[(Math.round(Math.atan2(Math.sin(a), Math.cos(a)) / (Math.PI / 4)) + 8) % 8];
}

// ------------------------------------------------------------ hover readout
const SIDES = ['forward', 'forward-starboard', 'starboard', 'aft-starboard', 'aft', 'aft-port', 'port', 'forward-port'];
function describe(x, y) {
  const i = ed.idx(x, y), t = i < 0 ? 0 : ed.cells[i];
  if (!t) return `${x}, ${y}`;
  let s = `${BLOCKS[t].name} · ${BLOCKS[t].hp} hp · ${MULTIBLOCK[t] ? Math.round(BLOCKS[t].cost * MULTIBLOCK[t].size ** 2) + ' cr (unit)' : BLOCKS[t].cost + ' cr'}`;
  if (info && design) {
    const ox = design.x0, oy = design.y0;
    const w = info.weapons.find((v) => v.group ? v.group.cells.some((c) => (c % design.w) + ox === x && ((c / design.w) | 0) + oy === y) : (v.x - 0.5 + ox) === x && (v.y - 0.5 + oy) === y);
    if (w) {
      if (w.buried) s += w.type === BT.BAY ? ' · sealed in: no way out for its fighters' : ' · buried: every shot would hit your own hull';
      else if (w.omni) s += ' · fires in any direction';
      else if (w.route && !w.m0 && !w.m1) s += ` · fighters taxi out along a ${Math.round(routeLength(w.route))}-block tunnel`;
      else s += w.type === BT.BAY ? ` · fighters launch through ${Math.round(w.arcDeg)}°, mainly ${mainSide(w)}` : ` · ${Math.round(w.arcDeg)}° arc, mainly ${mainSide(w)}`;
    }
    const ci = (y - oy) * design.w + (x - ox);
    if (isThruster(t) && info.thrOut && !info.thrOut[ci]) s += ' · inside the hull: no clear line out, so it gives no thrust';
    if (info.loose.includes(ci)) s += ' · not connected to the hub';
  }
  return s;
}

// ------------------------------------------------------------ input
let drag = null, panning = false, spaceDown = false, last = null;
const pointers = new Map();

function zoomAt(clientX, clientY, k) {
  const r = canvas.getBoundingClientRect();
  const px = clientX - r.left - r.width / 2, py = clientY - r.top - r.height / 2;
  const wx = cam.x + px / cam.zoom, wy = cam.y + py / cam.zoom;
  cam.zoom = Math.max(MIN_ZOOM, Math.min(48, cam.zoom * k));
  cam.x = wx - px / cam.zoom; cam.y = wy - py / cam.zoom;
  clampCam(); dirty = true;
}
const MIN_ZOOM = 0.15;
/** Keep the view over the build area: its centre never leaves the grid, so you can't get lost. */
function clampCam() {
  cam.x = Math.min(ed.w, Math.max(0, cam.x));
  cam.y = Math.min(ed.h, Math.max(0, cam.y));
}
function panBy(dxPx, dyPx) { cam.x += dxPx / cam.zoom; cam.y += dyPx / cam.zoom; clampCam(); dirty = true; }

function fit() {
  refresh(true);
  const r = canvas.getBoundingClientRect();
  const has = info && info.blocks > 1;
  const w = has ? design.w : 24, h = has ? design.h : 16;
  cam.x = (has ? design.x0 : ed.w / 2 - 12) + w / 2;
  cam.y = (has ? design.y0 : ed.h / 2 - 8) + h / 2;
  const [padW, padH] = PHONE.matches ? [20, 150] : [90, 60]; // phones: little to spare at the sides; zoom, overview and Undo along the bottom
  cam.zoom = Math.max(MIN_ZOOM, Math.min(40, Math.min((r.width - padW) / w, (r.height - padH) / h) * 0.9));
  clampCam(); dirty = true;
}

// Paint along a line between two cells so fast strokes don't leave gaps.
function strokeTo(x, y, type) {
  if (!last) { ed.paint(x, y, type); last = [x, y]; return; }
  let [x0, y0] = last;
  const dx = Math.abs(x - x0), dy = -Math.abs(y - y0), stx = x0 < x ? 1 : -1, sty = y0 < y ? 1 : -1;
  let err = dx + dy;
  for (let n = 0; n < 8192; n++) {
    ed.paint(x0, y0, type);
    if (x0 === x && y0 === y) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += stx; }
    if (e2 <= dx) { err += dx; y0 += sty; }
  }
  last = [x, y];
}

/** Would a block (or unit) put down at (x, y) be on or next to the ship? An empty grid counts as yes, so the first block goes down. */
function touchesShip(x, y, type) {
  if (!info || info.blocks < 1) return true;
  const n = MULTIBLOCK[type] ? MULTIBLOCK[type].size : 1;
  const [x0, y0] = n > 1 ? ShipEditor.stampOrigin(x, y, type) : [x, y];
  const near = (ax, ay) => {
    for (let cy = ay - 1; cy <= ay + n; cy++) for (let cx = ax - 1; cx <= ax + n; cx++) {
      const corner = (cx < ax || cx >= ax + n) && (cy < ay || cy >= ay + n);
      if (!corner && cx >= 0 && cy >= 0 && cx < ed.w && cy < ed.h && ed.get(cx, cy)) return true;
    }
    return false;
  };
  return ed.images(x0, y0, n, n, false).some((m) => near(m.x, m.y));
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    // Second finger: this is a pan/zoom gesture, so undo any stroke the first finger started.
    if (drag && drag.started) ed.cancelStep();
    if (drag && drag.move) ed.movePiece(sel, drag.px, drag.py);
    drag = null; panning = true; loupe = null;
    return;
  }
  if (e.button === 1 || spaceDown || (tool === 'pan' && e.button === 0)) { panning = true; canvas.style.cursor = 'grabbing'; return; }
  const [x, y] = toCell(e.clientX, e.clientY);
  if (tool === 'select') {
    if (e.button === 2) { panning = true; canvas.style.cursor = 'grabbing'; return; } // right drag moves the view
    selectDown(x, y);
    if (e.pointerType === 'touch' && loupeOn && !drag.move) loupe = { x: e.clientX, y: e.clientY };
    return;
  }
  if (e.pointerType === 'touch' && emptyPan && tool === 'pencil' && !touchesShip(x, y, block)) {
    panning = true; loupe = null;
    if (!store.get('lsb.designer.emptypanhint', false)) { store.set('lsb.designer.emptypanhint', true); toast('Empty space moves the view: start on or next to the ship to build. Turn it off under the tools.', 6000); }
    return;
  }
  if (e.button === 2 && tool === 'pan' && ed.get(x, y)) {
    // With the Hand tool, right-clicking the ship goes back to building (it doesn't erase).
    setTool('pencil'); if (block === null) setBlock(BT.ARMOR);
    toast('Back to building.');
    return;
  }
  if (e.button === 2 && !ed.get(x, y)) {
    // Right-click on an empty cell picks the Hand tool, and dragging moves the view. Picking a
    // block from the palette (or B / L / R / F) goes back to building.
    if (tool !== 'pan') { setTool('pan'); toast('Hand tool: drag to move around. Pick a block (or press B) to build again.'); }
    panning = true; canvas.style.cursor = 'grabbing';
    return;
  }
  if (e.button !== 2 && block === null) { toast('No block selected: pick one from the palette (or press 1–0).'); return; }
  const type = e.button === 2 ? 0 : block;
  drag = { x, y, type, started: false, snap: e.shiftKey };
  last = null;
  if (tool === 'pencil' || MULTIBLOCK[type] || type === BT.HUB) {
    ed.checkpoint(); drag.started = true;
    if (MULTIBLOCK[type]) { if (!ed.stamp(x, y, type)) toast(type === BT.BAY ? `A fighter bay needs a clear ${MULTIBLOCK[type].size}×${MULTIBLOCK[type].size} space inside the grid, away from the hub.` : `${type === BT.AUTO ? 'An' : 'A'} ${type === BT.CARGO ? 'cargo hold' : type === BT.CLONE ? 'cloning vat unit' : type === BT.AUTO ? 'auto gun' : type === BT.FLAK ? 'flak cannon' : type === BT.SHIELD ? 'shield generator' : type === BT.HORROR ? 'horror pod' : type === BT.ANGEL ? "Dimension Aurora Horror's summoning circle" : type === BT.DRAGON ? "Dimension Inferno Horror's summoning gate" : type === BT.WITCH ? "Dimension Umbra Horror's summoning mirror" : type === BT.RIFT ? 'rift engine' : type === BT.MEGA ? 'mega thruster' : type === BT.GIGA ? 'gigathruster' : type === BT.TERA ? 'terathruster' : 'plasma cannon'} needs a clear ${MULTIBLOCK[type].size}×${MULTIBLOCK[type].size} space inside the grid, away from the hub.`); drag.once = true; }
    else if (type === BT.HUB) { ed.setCell(x, y, BT.HUB); drag.once = true; }
    else strokeTo(x, y, type);
  } else if (tool === 'fill') {
    ed.checkpoint();
    if (!ed.fill(x, y, type)) { ed.cancelStep(); toast(ed.get(x, y) ? 'Nothing to fill there.' : 'Fill only works inside a closed outline.'); }
    drag = null;
  }
  if (e.pointerType === 'touch' && drag && loupeOn) loupe = { x: e.clientX, y: e.clientY };
  dirty = true;
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (loupe && !panning && e.pointerType === 'touch') { loupe.x = e.clientX; loupe.y = e.clientY; dirty = true; }
  if (panning && p) {
    if (pointers.size === 2) {
      // Two fingers: pan with the midpoint, zoom with the spread.
      const [a, b] = [...pointers.values()];
      const m0x = (a.x + b.x) / 2, m0y = (a.y + b.y) / 2, d0 = Math.hypot(a.x - b.x, a.y - b.y);
      p.x = e.clientX; p.y = e.clientY;
      const m1x = (a.x + b.x) / 2, m1y = (a.y + b.y) / 2, d1 = Math.hypot(a.x - b.x, a.y - b.y);
      panBy(-(m1x - m0x), -(m1y - m0y));
      if (d0 > 0) zoomAt(m1x, m1y, d1 / d0);
    } else {
      panBy(-(e.clientX - p.x), -(e.clientY - p.y));
      p.x = e.clientX; p.y = e.clientY;
    }
    dirty = true;
    return;
  }
  if (p) { p.x = e.clientX; p.y = e.clientY; }
  const [x, y] = toCell(e.clientX, e.clientY);
  if (drag && drag.snap !== e.shiftKey) { drag.snap = e.shiftKey; dirty = true; }
  if (!hover || hover[0] !== x || hover[1] !== y) {
    hover = [x, y]; dirty = true;
    const el = $('hover');
    el.hidden = x < 0 || y < 0 || x >= ed.w || y >= ed.h;
    if (!el.hidden) el.textContent = describe(x, y);
    if (drag && drag.started && !drag.once && tool === 'pencil') strokeTo(x, y, drag.type);
    if (tool === 'select') { if (drag && drag.move && sel) ed.movePiece(sel, drag.px + x - drag.x, drag.py + y - drag.y); syncSel(); }
  }
});
const endPointer = (e) => {
  pointers.delete(e.pointerId);
  if (loupe) { loupe = null; dirty = true; }
  if (panning) { if (!pointers.size) { panning = false; canvas.style.cursor = tool === 'pan' || spaceDown ? 'grab' : ''; } return; }
  if (drag && tool === 'select') { if (e.type === 'pointercancel') drag = null; else selectUp(); }
  if (drag && tool === 'line' && !drag.started && hover) {
    drag.snap = e.shiftKey;
    const [ex, ey] = lineEnd(hover[0], hover[1]);
    ed.checkpoint();
    ed.line(drag.x, drag.y, ex, ey, drag.type);
  }
  if (drag && tool === 'rect' && !drag.started && hover) {
    ed.checkpoint();
    ed.rect(drag.x, drag.y, hover[0], hover[1], drag.type);
  }
  drag = null; last = null; dirty = true;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { if (!drag && !touchInspect) { hover = null; $('hover').hidden = true; dirty = true; } });

// Touch screens have no hover, so with the Hand tool a tap on a cell shows what the mouse
// would show there (the readout and, for a gun, its firing arc) until the next touch.
let tapStart = null;
canvas.addEventListener('pointerdown', (e) => {
  touchInspect = false;
  tapStart = e.pointerType === 'touch' && tool === 'pan' && pointers.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
});
canvas.addEventListener('pointerup', (e) => {
  if (!tapStart || tapStart.id !== e.pointerId) return;
  const moved = Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 8;
  tapStart = null;
  if (moved) return;
  const [x, y] = toCell(e.clientX, e.clientY), el = $('hover');
  if (x < 0 || y < 0 || x >= ed.w || y >= ed.h) return;
  hover = [x, y]; touchInspect = true; dirty = true;
  el.textContent = describe(x, y); el.hidden = false;
});

// Phones: the stats sit behind the Stats button and open over the grid.
$('stats-btn').addEventListener('click', () => {
  const on = $('app').classList.toggle('show-stats');
  $('stats-btn').setAttribute('aria-pressed', String(on));
});
if (matchMedia('(pointer: coarse)').matches && !store.get('lsb.designer.touchhint.v2', false)) {
  store.set('lsb.designer.touchhint.v2', true);
  setTimeout(() => toast('One finger draws (a magnifier shows the squares under it). Two fingers move and zoom. All blocks lists every block and what it does.', 9000), 600);
}
// The mouse wheel (and a trackpad pinch) zooms towards the cursor. Moving around is WASD /
// arrow keys, the Hand tool, Space + drag, middle drag or the minimap.
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
  const pinch = e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 50; // trackpad pinch: small, precise steps
  zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * unit * (pinch ? 0.01 : 0.0015)));
}, { passive: false });

// WASD and the arrow keys move the view smoothly while held (Shift for faster).
const held = new Set();
const PAN_KEYS = { w: [0, -1], a: [-1, 0], s: [0, 1], d: [1, 0], arrowup: [0, -1], arrowleft: [-1, 0], arrowdown: [0, 1], arrowright: [1, 0] };
let panT = 0, fast = false;
function keyPan(now) {
  const dt = panT ? Math.min(0.05, (now - panT) / 1000) : 0;
  panT = held.size ? now : 0;
  if (!held.size || !dt) return;
  let vx = 0, vy = 0;
  for (const k of held) { vx += PAN_KEYS[k][0]; vy += PAN_KEYS[k][1]; }
  const speed = (fast ? 2400 : 900) * dt; // screen pixels per second
  if (vx || vy) panBy(vx * speed, vy * speed);
}
addEventListener('blur', () => held.clear());
const zoomCentre = (k) => { const r = canvas.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, k); };
$('zoom-in').addEventListener('click', () => zoomCentre(1.5));
$('zoom-out').addEventListener('click', () => zoomCentre(1 / 1.5));
$('zoom-fit').addEventListener('click', fit);

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || document.querySelector('dialog[open]') || !$('sim').hidden) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); (e.shiftKey ? $('redo') : $('undo')).click(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); $('redo').click(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); putDown(); saveToLibrary(); return; }
  if (selectKey(e, k)) { e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space') { spaceDown = true; canvas.style.cursor = 'grab'; e.preventDefault(); return; }
  if (PAN_KEYS[k]) { e.preventDefault(); held.add(k); fast = e.shiftKey; return; }
  if (e.key === '+' || e.key === '=') return zoomCentre(1.4);
  if (e.key === '-' || e.key === '_') return zoomCentre(1 / 1.4);
  if (k === 'h') return setTool('pan');
  const p = PALETTE.find(([, key]) => key === k);
  if (p) return setBlock(p[0]);
  if (k === 'b') setTool('pencil');
  if (k === 'r') setTool('rect');
  if (k === 'l') setTool('line');
  if (k === 'f') setTool('fill');
  if (k === ',' || k === '<') setTool('select');
  if (k === 'm' && e.shiftKey) { ed.mirrorX = !ed.mirrorX; syncMirrorX(); dirty = true; }
  else if (k === 'm') { ed.mirror = !ed.mirror; syncMirror(); dirty = true; }
  if (k === 'q') { showArcs = !showArcs; syncArcs(); dirty = true; }
  if (e.key === 'Escape' && block !== null) setBlock(null);
});
addEventListener('keyup', (e) => {
  held.delete(e.key.toLowerCase()); fast = e.shiftKey;
  if (e.code === 'Space') { spaceDown = false; canvas.style.cursor = tool === 'pan' ? 'grab' : ''; }
});

// ------------------------------------------------------------ the Select tool (26 Dec 2026)
// A box picks blocks up as a piece (editor.js): drag it, turn it, flip it, copy it. While it is somewhere new it floats
// over the ship and the design is untouched; Place, a click outside it, another tool, Save, Test or Build puts it down
// (one undo step), Esc or Undo gives the move up. The copied piece is kept on the page around the designer, so it is
// still there when the next design is opened.
let sel = null, selVersion = -1, selArt = null, dupStep = null; // dupStep: how far Duplicate moved the last copy
const keeper = (() => { try { return window.parent !== window && window.parent.document ? window.parent : window; } catch { return window; } })();
const clip = () => keeper.lsbCopiedPiece || null;
/** Any change to the design that isn't the selection's own (Undo, a template, a load) ends the selection. */
function liveSel() { if (sel && selVersion !== ed.version) { sel = null; dupStep = null; } return sel; }
const floating = () => !!liveSel() && ShipEditor.floating(sel);
function setSel(p) { sel = p; selVersion = ed.version; selArt = null; syncSel(); dirty = true; }

function putDown() {
  if (!floating()) return;
  const { piece, skipped } = ed.placePiece(sel);
  setSel(piece);
  if (skipped) toast(`${fmt(skipped)} block${skipped > 1 ? 's' : ''} left out: they would have covered the hub or gone off the grid. Undo to go back.`, 5000);
}
/** Put down whatever floats and select nothing. */
function deselect() { putDown(); dupStep = null; if (sel) setSel(null); }
/** Back to where the piece was picked up (a copy just goes). True if there was a move to give up. */
function giveUpMove() {
  if (!floating()) return false;
  dupStep = null;
  setSel(ed.pieceOf([...sel.src]));
  return true;
}
function selectDown(x, y) {
  liveSel();
  const inside = sel && x >= sel.x && y >= sel.y && x < sel.x + sel.w && y < sel.y + sel.h;
  if (!inside) deselect();
  drag = inside ? { x, y, move: true, px: sel.x, py: sel.y } : { x, y, box: true };
  hover = [x, y]; dirty = true;
}
function selectUp() {
  if (drag.box && hover) { dupStep = null; setSel(ed.selectBox(drag.x, drag.y, hover[0], hover[1])); }
  drag = null; syncSel();
}
function copySel(quiet) {
  if (!liveSel()) return false;
  const p = ShipEditor.copyPiece(sel);
  if (!p) { toast("The hub can't be copied: a ship has one."); return false; }
  keeper.lsbCopiedPiece = p;
  if (!quiet) toast(`Copied ${fmt(p.data.reduce((n, t) => n + (t ? 1 : 0), 0))} blocks. Paste puts them in this design or the next one you open.`, 3500);
  syncSel();
  return true;
}
function paste() {
  const from = clip();
  if (!from) return toast('Nothing copied yet: select some blocks and press Copy.');
  const p = { ...from, data: Uint8Array.from(from.data), src: new Int32Array(0), home: null };
  // What this designer doesn't build is left out: thrusters on a defence, cargo on a warship.
  let gone = 0, left = 0;
  p.data.forEach((t, i) => { if (!t) return; if ((isThruster(t) && defenseMode()) || (isMerchantBlock(t) && !merchantMode())) { p.data[i] = 0; gone++; } else left++; });
  if (!left) return toast(defenseMode() ? "Defences can't have thrusters: nothing to paste." : 'Cargo holds and cloning vats are for merchant ships only: nothing to paste.');
  setTool('select'); putDown(); dupStep = null;
  const at = hover && !PHONE.matches && hover[0] >= 0 && hover[1] >= 0 && hover[0] < ed.w && hover[1] < ed.h ? hover : [cam.x, cam.y];
  ed.movePiece(p, at[0] - p.w / 2, at[1] - p.h / 2);
  setSel(p);
  toast(gone ? `${fmt(gone)} block${gone > 1 ? 's' : ''} this design can't have were left out. Drag it into place, then Place.` : 'Drag it into place, then press Place.');
}
/** A copy next to the selection. Pressed again after moving the copy, the next one is as far on again: a row of anything. */
function duplicate() {
  if (!liveSel()) return;
  const p = ShipEditor.copyPiece(sel);
  if (!p) return toast("The hub can't be copied: a ship has one.");
  const step = dupStep ? [sel.x - dupStep.x, sel.y - dupStep.y] : null;
  putDown();
  const from = { x: p.x, y: p.y };
  if (step && (step[0] || step[1])) ed.movePiece(p, p.x + step[0], p.y + step[1]);
  else ed.movePiece(p, p.x + 2 * p.w <= ed.w ? p.x + p.w : p.x - p.w, p.y);
  setSel(p); dupStep = from;
  if (step && p.x === from.x && p.y === from.y) toast("That's the edge of the grid.");
}
function turnSel(how) {
  if (!liveSel()) return;
  dupStep = null;
  if (how !== 'r') ed.flipPiece(sel, how);
  else if (!ed.rotatePiece(sel)) return toast(`Too long to turn: the grid is ${ed.w} × ${ed.h}.`);
  setSel(sel);
}
function deleteSel() {
  if (!liveSel()) return;
  if (!sel.src.length) return setSel(null); // a copy that was never put down
  const n = ed.deletePiece(sel);
  setSel(null);
  toast(n ? `Deleted ${fmt(n)} block${n > 1 ? 's' : ''}. Undo brings them back.` : "The hub can't be deleted, only moved.");
}
function selectAll() { setTool('select'); deselect(); setSel(ed.selectBox(0, 0, ed.w - 1, ed.h - 1)); }
const SEL_DO = {
  place: putDown, copy: () => copySel(), cut: () => { if (copySel(true)) deleteSel(); }, paste, dup: duplicate, rot: () => turnSel('r'),
  flipx: () => turnSel('x'), flipy: () => turnSel('y'), del: deleteSel, all: selectAll, none: () => { if (!giveUpMove()) deselect(); },
};
document.querySelectorAll('[data-sel]').forEach((b) => b.addEventListener('click', () => { SEL_DO[b.dataset.sel](); syncSel(); }));
/** The Select tool's keys. True if this key was one. */
function selectKey(e, k) {
  if (e.altKey) return false;
  liveSel();
  if (e.ctrlKey || e.metaKey) {
    if (k === 'a') { selectAll(); return true; }
    if (k === 'v' && clip()) { paste(); return true; }
    const act = sel && { c: 'copy', x: 'cut', d: 'dup' }[k];
    if (act) SEL_DO[act]();
    return !!act;
  }
  if (!sel) return false;
  if (k === 'escape') { if (!giveUpMove()) deselect(); return true; }
  if (k === 'enter' && e.target.tagName !== 'BUTTON') { putDown(); return true; }
  if (k === 'delete' || k === 'backspace') { deleteSel(); return true; }
  if (k.startsWith('arrow') && !drag) { // nudge (Shift: 10 at a time); W A S D still move the view
    const d = PAN_KEYS[k], n = e.shiftKey ? 10 : 1;
    ed.movePiece(sel, sel.x + d[0] * n, sel.y + d[1] * n); syncSel(); dirty = true;
    return true;
  }
  if (e.shiftKey && (k === 'r' || k === 'h' || k === 'v')) { turnSel({ r: 'r', h: 'x', v: 'y' }[k]); return true; }
  return false;
}
let selBar = '';
function syncSel() {
  const on = tool === 'select', p = on && liveSel(), up = !!p && ShipEditor.floating(p);
  if (on && !panning) canvas.style.cursor = hover && p && hover[0] >= p.x && hover[1] >= p.y && hover[0] < p.x + p.w && hover[1] < p.y + p.h ? 'move' : '';
  const sig = `${on}|${!!p}|${up}|${!!clip()}|${p ? `${p.w} × ${p.h}` : ''}`;
  if (sig === selBar) return;
  selBar = sig;
  $('app').classList.toggle('selecting', on);
  $('selbar').hidden = !on;
  $('sel-text').textContent = !p ? 'Drag a box around blocks' : `${p.w} × ${p.h}${up ? (p.src.length ? ': moving' : ': a copy') : ' selected'}`;
  for (const b of document.querySelectorAll('[data-sel]')) {
    const a = b.dataset.sel;
    b.disabled = a === 'all' ? false : a === 'paste' ? !clip() : a === 'place' ? !up : !p;
  }
  $('sel-place').classList.toggle('go', up);
  $('sel-none').textContent = up ? 'Cancel' : 'Deselect';
}
// On a phone the buttons take the block list's place under the grid; on a computer they sit over the grid's foot.
const seatSelBar = () => { if (PHONE.matches) $('palette').prepend($('selbar')); else document.querySelector('main').append($('selbar')); };
PHONE.addEventListener('change', seatSelBar); seatSelBar();
// Save, Test battle, Build and the rest of the top row work on the design as it looks: whatever floats goes down first.
document.querySelector('.top').addEventListener('pointerdown', () => { putDown(); refresh(true); }, true);
document.querySelector('.top').addEventListener('click', () => { if (floating()) { putDown(); refresh(true); } }, true);

/** The piece as a small picture, a pixel a cell, and the cells it left (to dim them). */
function pieceArt() {
  if (selArt) return selArt;
  const paint = (w, h, put) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'), im = x.createImageData(w, h);
    put(new Uint32Array(im.data.buffer)); x.putImageData(im, 0, 0);
    return c;
  };
  const art = paint(sel.w, sel.h, (px) => sel.data.forEach((t, i) => { if (t) px[i] = RGBA[t]; }));
  const tint = paint(sel.w, sel.h, (px) => sel.data.forEach((t, i) => { if (t) px[i] = 0x66ffe886; })); // #86e8ff, 40%
  let left = null;
  if (sel.src.length) {
    const o = ed.pieceOf([...sel.src]);
    left = { x: o.x, y: o.y, w: o.w, h: o.h, c: paint(o.w, o.h, (px) => o.data.forEach((t, i) => { if (t) px[i] = 0xc80c0705; })) };
  }
  selArt = { art, tint, left };
  return selArt;
}
function drawSelection(z) {
  if (tool !== 'select') return;
  liveSel();
  const k = dpr();
  const box = (x, y, w, h, faint) => {
    g.setLineDash([]); g.lineWidth = 3 * k; g.strokeStyle = `rgba(5,8,13,${faint ? 0.3 : 0.7})`; g.strokeRect(sx(x), sy(y), w * z, h * z);
    g.setLineDash([5 * k, 4 * k]); g.lineWidth = 1.5 * k; g.strokeStyle = `rgba(134,232,255,${faint ? 0.4 : 1})`; g.strokeRect(sx(x), sy(y), w * z, h * z);
    g.setLineDash([]);
  };
  if (drag && drag.box && hover) {
    const x0 = Math.min(drag.x, hover[0]), y0 = Math.min(drag.y, hover[1]), w = Math.abs(drag.x - hover[0]) + 1, h = Math.abs(drag.y - hover[1]) + 1;
    g.fillStyle = 'rgba(134,232,255,0.1)'; g.fillRect(sx(x0), sy(y0), w * z, h * z);
    box(x0, y0, w, h);
  }
  if (!sel) return;
  const { art, tint, left } = pieceArt(), up = ShipEditor.floating(sel);
  g.imageSmoothingEnabled = false;
  if (up && left) g.drawImage(left.c, sx(left.x), sy(left.y), left.w * z, left.h * z);
  ed.pieceImages(sel).forEach((m, i) => {
    if (i && !up) return;
    g.save();
    g.translate(sx(m.x + (m.fx ? sel.w : 0)), sy(m.y + (m.fy ? sel.h : 0))); g.scale(m.fx ? -1 : 1, m.fy ? -1 : 1);
    if (up) { g.globalAlpha = i ? 0.45 : 0.9; g.drawImage(art, 0, 0, sel.w * z, sel.h * z); }
    g.globalAlpha = i ? 0.3 : up ? 0.6 : 1; g.drawImage(tint, 0, 0, sel.w * z, sel.h * z);
    g.restore();
    box(m.x, m.y, sel.w, sel.h, i > 0);
  });
}

// ------------------------------------------------------------ library, export, import
function thumbnail(d) {
  const c = document.createElement('canvas'), s = Math.max(1, Math.min(4, Math.floor(96 / d.w)));
  c.width = d.w * s; c.height = d.h * s;
  const x = c.getContext('2d');
  for (let i = 0; i < d.cells.length; i++) if (d.cells[i]) { x.fillStyle = COLOR[d.cells[i]]; x.fillRect((i % d.w) * s, ((i / d.w) | 0) * s, s, s); }
  return c.toDataURL();
}
// Saved designs are kept on the game server and in this browser (shared/designLibrary.js; 26 Dec 2026: localStorage filled up
// after a few giant hulls). The toast says where it went: the owner wants a player told when it is the server that has it.
async function saveToLibrary() {
  refresh();
  const name = (ed.name || '').trim() || 'Unnamed';
  ed.name = name; syncFields();
  const entry = { ...encodeDesign({ ...design, name }), savedAt: Date.now() }, good = info.ok;
  await libraryReady;
  const lib = library().slice();
  const k = lib.findIndex((o) => o.name === name);
  if (k >= 0) lib[k] = entry; else lib.unshift(entry);
  const r = await saveLibrary(lib);
  if (!r.ok) {
    return toast(r.server === null
      ? 'Couldn\'t save: this browser has no room left or won\'t store it (private window?). Use Export to keep it as a file.'
      : `Couldn't save: this browser has no room for it (or won't store it) and ${r.error}. Use Export to keep it as a file, or try again.`, 8000);
  }
  const what = good ? `Saved “${name}”` : `Saved “${name}” as a draft`, tail = good ? '' : ' Fix the red issues before building it.';
  if (r.server === true && !r.local) return toast(`${what} on the game server. This browser has no room to keep its own copy (or won't store one), so the server's is the only one: it's there whenever you log in.${tail}`, 8000);
  if (r.server === true) return toast(`${what} on the game server.${tail}`);
  if (r.server === false) return toast(`${what} in this browser only for now: ${r.error}. It goes to the game server by itself when it can.${tail}`, 7000);
  return toast(`${what}.${tail}`);
}
$('save').addEventListener('click', saveToLibrary);

async function openLibrary() {
  await libraryReady;
  const lib = library(), list = $('lib-list');
  list.innerHTML = lib.length ? '' : '<p class="empty">No saved designs yet. Use Save to keep one here.</p>';
  lib.forEach((o, k) => {
    let d;
    try { d = decodeDesign(o); } catch { return; }
    const a = analyzeDesign(d);
    const item = document.createElement('div');
    item.className = 'item';
    item.innerHTML = `<img alt=""><div class="meta"><b></b><span>${a.hullClass?.name ?? 'Too big'} · ${fmt(a.cost)} cr · ${a.blocks} blocks${a.ok ? '' : ' · draft'}</span></div><div class="row"><button data-act="load">Load</button><button data-act="del" title="Delete">✕</button></div>`;
    item.querySelector('img').src = thumbnail(d);
    item.querySelector('b').textContent = d.name;
    item.querySelector('[data-act=load]').addEventListener('click', () => { ed.load(d); syncFields(); fit(); $('library').close(); toast(`Loaded “${d.name}”.`); dropThrusters(); });
    item.querySelector('[data-act=del]').addEventListener('click', () => {
      if (!confirm(`Delete “${d.name}”?`)) return;
      const l = library().filter((x) => !(x === o || (x.name === o.name && x.savedAt === o.savedAt)));
      saveLibrary(l).then((r) => {
        if (!r.ok) toast('Couldn\'t delete it: the browser wouldn\'t store the change.');
        else if (r.server === false) toast(`Deleted here. Not yet on the game server (${r.error}): that follows by itself.`, 6000);
        openLibrary();
      });
    });
    list.append(item);
  });
  if (!$('library').open) $('library').showModal();
}
$('library-btn').addEventListener('click', openLibrary);
// Designs saved on another device (or held only by the server) arrive a moment after the designer opens.
onLibraryChange(() => { if ($('library').open) openLibrary(); });
libraryReady.then(() => syncOnce());
$('lib-close').addEventListener('click', () => $('library').close());

$('export').addEventListener('click', () => {
  refresh();
  const blob = new Blob([JSON.stringify(encodeDesign(design), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(design.name || 'ship').replace(/[^\w-]+/g, '_')}.ship.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try { const d = decodeDesign(JSON.parse(await f.text())); ed.load(d); syncFields(); fit(); toast(`Imported “${d.name}”.`); dropThrusters(); }
  catch (err) { toast(`Couldn't import: ${err.message}`); }
});

// ------------------------------------------------------------ test battle
let lastReplay = null;
// Designs you can add to your own side (owner, Nov 2026): yours in this game, your saved library,
// and the samples. Each is { label, get() -> design, fixed }. Built when the dialog opens.
let sideChoices = [];
function buildSideChoices() {
  sideChoices = [];
  (embed?.designs || []).forEach((o) => {
    if (!o.mine || o.startOnly) return;
    try { const d = { ...decodeDesign(o.data), name: o.name }; if (analyzeDesign(d).ok) sideChoices.push({ label: `${o.defence ? 'Your defence' : 'Your ship'}: ${o.name} (${fmt(designCost(d))} cr)`, get: () => d, fixed: !!o.defence }); } catch { /* skip */ }
  });
  library().forEach((o) => { try { const d = decodeDesign(o); if (analyzeDesign(d).ok) sideChoices.push({ label: `Saved: ${d.name} (${fmt(designCost(d))} cr)`, get: () => d, fixed: false }); } catch { /* skip */ } });
  for (const cls of Object.keys(CLASSES)) { let d = null; sideChoices.push({ label: `Sample ${cls}`, get: () => (d ||= { ...makeDesign(cls, 7), name: `Sample ${cls}` }), fixed: false }); }
}
const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const classOf = (d) => analyzeDesign(d).hullClass?.id || d.cls;
// Search box over a test-battle list (owner, 19 Dec 2026: "a searchable box for when i do a test battle with a
// design I've made"). Typing narrows the list and picks the best match, like the Battle simulator's search: a word
// starting with what you typed first, then anywhere in the line (names, owner, "Sample frigate"). Clear the box
// to see the whole list again. Call after the select's options are filled.
function makeSearchable(sel, q) {
  const all = [...sel.options];
  q.value = ''; q.classList.remove('none');
  q.oninput = () => {
    const t = q.value.trim().toLowerCase();
    const keep = sel.value;
    let list = all;
    if (t) {
      list = all.map((o, k) => {
        const l = o.text.toLowerCase();
        const s = l.split(/[^a-z0-9]+/).some((w) => w.startsWith(t)) ? 0 : l.includes(t) ? 1 : -1;
        return { o, k, s };
      }).filter((x) => x.s >= 0).sort((a, b) => a.s - b.s || a.k - b.k).map((x) => x.o);
    }
    q.classList.toggle('none', !list.length);
    if (!list.length) return; // nothing matches: leave the list as it was
    sel.replaceChildren(...list);
    sel.value = t ? list[0].value : keep;
    if (sel.value !== keep) sel.dispatchEvent(new Event('change'));
  };
  q.onkeydown = (e) => { if (e.key === 'Enter') e.preventDefault(); }; // Enter just keeps the top match
}
function addSideRow(pick = 0) {
  const row = document.createElement('div');
  row.className = 't-extra';
  const sel = document.createElement('select');
  sideChoices.forEach((c, k) => sel.add(new Option(c.label, String(k))));
  sel.value = String(pick);
  const q = document.createElement('input');
  q.type = 'search'; q.className = 'pick-q'; q.placeholder = 'Search'; q.autocomplete = 'off';
  makeSearchable(sel, q);
  const pickBox = document.createElement('div');
  pickBox.className = 'pick';
  pickBox.append(q, sel);
  const n = document.createElement('input');
  n.type = 'number'; n.min = '0'; n.max = '400'; n.title = 'How many';
  const setDefault = () => { n.value = DEFAULT_COPIES[classOf(sideChoices[Number(sel.value)].get())] ?? 10; };
  setDefault();
  sel.addEventListener('change', setDefault);
  const del = document.createElement('button');
  del.type = 'button'; del.textContent = '✕'; del.title = 'Remove';
  del.addEventListener('click', () => row.remove());
  row.append(pickBox, n, del);
  $('t-extras').append(row);
}
$('t-add').addEventListener('click', () => addSideRow());
function sideExtras() {
  return [...$('t-extras').children].map((row) => {
    const c = sideChoices[Number(row.querySelector('select').value)];
    const count = Math.max(0, Math.min(400, Math.floor(Number(row.querySelector('input[type=number]').value) || 0)));
    return c && count ? { design: { ...c.get() }, count, fixed: c.fixed } : null;
  }).filter(Boolean);
}
// Several enemies (owner, 19 Dec 2026: "the ability to have multiple different enemies too"): the Enemy box plus
// any rows added with "+ Add an enemy"; each one gets an equal share of the enemy fleet's value (testBattle.js).
let oppChoices = [];
function fillOpp(sel) {
  sel.innerHTML = '';
  for (const c of oppChoices) sel.add(new Option(c.label, c.value));
}
function addOppRow(value = '') {
  const row = document.createElement('div');
  row.className = 't-extra t-opp-row';
  const sel = document.createElement('select');
  fillOpp(sel);
  sel.value = value;
  const q = document.createElement('input');
  q.type = 'search'; q.className = 'pick-q'; q.placeholder = 'Search'; q.autocomplete = 'off';
  makeSearchable(sel, q);
  const pickBox = document.createElement('div');
  pickBox.className = 'pick';
  pickBox.append(q, sel);
  const del = document.createElement('button');
  del.type = 'button'; del.textContent = '✕'; del.title = 'Remove';
  del.addEventListener('click', () => { row.remove(); oppHint(); });
  row.append(pickBox, del);
  $('t-opps').append(row);
  oppHint();
}
const oppHint = () => { $('t-opp-hint').hidden = !$('t-opps').children.length; };
$('t-opp-add').addEventListener('click', () => addOppRow());
function oppDesign(v, mine) {
  if (v === 'self') return { ...mine };
  if (v.startsWith('g')) { const o = embed.designs[Number(v.slice(1))]; return { ...decodeDesign(o.data), name: o.name }; }
  return v ? decodeDesign(library()[Number(v)]) : null;
}
function openTest() {
  refresh();
  if (!info.ok) return;
  $('t-copies').value = DEFAULT_COPIES[design.cls] ?? 10;
  // The enemy choices (one list, used by the Enemy box and every extra enemy row).
  oppChoices = [{ label: 'Mixed fleet (generated sample ships)', value: '' }, { label: 'A copy of this design', value: 'self' }];
  // Opened from the galaxy: the ships really in play there, yours and everyone else's.
  (embed?.designs || []).forEach((o, k) => {
    if (o.startOnly) return; // the other kind of shipyard's ships: only for Start from
    try { const d = decodeDesign(o.data); if (analyzeDesign(d).ok) oppChoices.push({ label: `In this game: ${o.name} (${o.mine ? 'yours' : o.owner}, ${fmt(designCost(d))} cr)`, value: `g${k}` }); } catch { /* skip */ }
  });
  library().forEach((o, k) => { try { const d = decodeDesign(o); if (analyzeDesign(d).ok) oppChoices.push({ label: `Saved: ${d.name} (${fmt(designCost(d))} cr)`, value: String(k) }); } catch { /* skip */ } });
  const opp = $('t-opp');
  const keepOpp = opp.selectedOptions[0]?.text;
  fillOpp(opp);
  { const c = oppChoices.find((x) => x.label === keepOpp); if (c) opp.value = c.value; }
  // Extra enemies you added last time stay (matched by their line), as with your side's rows.
  const keepOpps = [...$('t-opps').children].map((row) => row.querySelector('select').selectedOptions[0]?.text);
  $('t-opps').innerHTML = '';
  for (const label of keepOpps) { const c = oppChoices.find((x) => x.label === label); if (c) addOppRow(c.value); }
  makeSearchable(opp, $('t-opp-q'));
  // Keep the rows you added last time (same choices list), but refresh it in case designs changed.
  const keep = [...$('t-extras').children].map((row) => [sideChoices[Number(row.querySelector('select').value)]?.label, row.querySelector('input[type=number]').value]);
  buildSideChoices();
  $('t-extras').innerHTML = '';
  for (const [label, count] of keep) { const k = sideChoices.findIndex((c) => c.label === label); if (k >= 0) { addSideRow(k); $('t-extras').lastChild.querySelector('input[type=number]').value = count; } }
  $('test-result').hidden = true; $('test-progress').hidden = true; $('t-watch').hidden = true;
  $('t-run').disabled = false;
  $('test').showModal();
}
$('test-btn').addEventListener('click', () => (simMode() ? openSim() : openTest()));
$('t-close').addEventListener('click', () => $('test').close());

let running = false;
$('t-run').addEventListener('click', async () => {
  if (running) return;
  refresh();
  running = true;
  $('t-run').disabled = true; $('t-watch').hidden = true; $('test-result').hidden = true; $('test-progress').hidden = false;
  const copies = Math.max(1, Math.min(400, Number($('t-copies').value) || 1));
  const seed = Math.max(1, Number($('t-seed').value) || 1);
  const mine = { ...design, name: design.name || 'Your design' };
  const oppValues = [$('t-opp').value, ...[...$('t-opps').children].map((row) => row.querySelector('select').value)];
  const opponents = oppValues.map((v) => oppDesign(v, mine));
  const opponent = opponents.length > 1 ? opponents : opponents[0]; // one enemy: exactly the old test
  const extras = sideExtras();
  const scen = makeTestScenario(mine, copies, opponent, seed, defenseMode(), extras); // defences stand in rows and hold still, front to the enemy
  const b = new Battle({ designs: scen.designs, ships: scen.ships, seed, maxTime: BATTLE_MAX_TIME }); // same limit as real battles
  const t0 = performance.now();
  while (!b.done) {
    const end = performance.now() + 30;
    while (!b.done && performance.now() < end) b.step();
    $('t-status').textContent = `${(b.tick * DT).toFixed(0)} s · ${b.teamAlive[0]} vs ${b.teamAlive[1]} ships`;
    $('t-bar').style.width = `${Math.min(100, (b.tick / b.maxTicks) * 100)}%`;
    await new Promise((r) => requestAnimationFrame(r));
    if (!$('test').open) break;
  }
  const computeMs = performance.now() - t0;
  running = false;
  $('t-run').disabled = false;
  if (!b.done) { $('test-progress').hidden = true; return; }
  const s = summarise(b, scen);
  const rep = b.toReplay();
  b.R = null; // the recorder's columns: toReplay copied them (frees memory before packing a big replay)
  lastReplay = { blob: new Blob([packReplay(rep.meta, rep.cols)]), computeMs, sides: [extras.length ? 'Your fleet' : mine.name, opponents.length > 1 ? 'Enemy fleet' : opponent ? opponent.name : 'Mixed fleet'] };
  // With extras on your side, a line per design: how many started, survived and were lost.
  let perDesign = '';
  if (extras.length) {
    const rows = Array.from({ length: scen.mineDesigns }, () => ({ n: 0, alive: 0, value: 0, lost: 0 }));
    scen.ships.forEach((sh, k) => {
      if (sh.team !== 0) return;
      const e = b.byId[k], c = designCost(scen.designs[sh.design]), out = e.dead || e.hubDead || !armedShip(e), r = rows[sh.design];
      r.n++; r.value += c; if (out) r.lost += c; else r.alive++;
    });
    perDesign = rows.map((r, k) => r.n ? `<tr><td class="sub">${escapeHtml(scen.designs[k].name || 'Your design')}</td><td>${r.n}</td><td>${r.alive}</td><td>${fmt(r.value)}</td><td>${fmt(r.lost)} (${Math.round((r.lost / r.value) * 100)}%)</td></tr>` : '').join('');
  }
  // With several enemies, a line per enemy too (a mixed fleet counts as one line).
  let perEnemy = '';
  if (opponents.length > 1) {
    const groupOf = new Map();
    scen.enemyGroups.forEach((g, j) => { for (let di = g.from; di < g.to; di++) groupOf.set(di, j); });
    const rows = scen.enemyGroups.map(() => ({ n: 0, alive: 0, value: 0, lost: 0 }));
    scen.ships.forEach((sh, k) => {
      if (sh.team !== 1) return;
      const e = b.byId[k], c = designCost(scen.designs[sh.design]), out = e.dead || e.hubDead || !armedShip(e), r = rows[groupOf.get(sh.design)];
      r.n++; r.value += c; if (out) r.lost += c; else r.alive++;
    });
    perEnemy = rows.map((r, j) => r.n ? `<tr><td class="sub">${escapeHtml(scen.enemyGroups[j].name)}</td><td>${r.n}</td><td>${r.alive}</td><td>${fmt(r.value)}</td><td>${fmt(r.lost)} (${Math.round((r.lost / r.value) * 100)}%)</td></tr>` : '').join('');
  }
  const verdict = s.winner === 0 ? ['win', 'Victory'] : s.winner === 1 ? ['loss', 'Defeat'] : ['', 'Draw'];
  const pct = (k) => `${Math.round((s.lost[k] / s.start[k]) * 100)}%`;
  $('test-result').innerHTML = `
    <div class="verdict ${verdict[0]}">${verdict[1]}</div>
    <table>
      <thead><tr><th></th><th>Ships</th><th>Survived</th><th>Fleet value</th><th>Lost</th></tr></thead>
      <tbody>
        <tr><td>You</td><td>${s.startCount[0]}</td><td>${s.alive[0]}</td><td>${fmt(s.start[0])}</td><td>${fmt(s.lost[0])} (${pct(0)})</td></tr>${perDesign}
        <tr><td>Enemy</td><td>${s.startCount[1]}</td><td>${s.alive[1]}</td><td>${fmt(s.start[1])}</td><td>${fmt(s.lost[1])} (${pct(1)})</td></tr>${perEnemy}
      </tbody>
    </table>
    <p class="hint">Battle lasted ${s.seconds.toFixed(0)} s. Try a few seeds: one battle can be luck.</p>`;
  $('test-result').hidden = false; $('test-progress').hidden = true; $('t-watch').hidden = false;
});

// The replay viewer page is built into this page (tools/build-viewer.mjs injects it), so the
// test battle plays in an overlay: no second file, no pop-up window.
/* global __VIEWER_PAGE__ */
const VIEWER_PAGE = typeof __VIEWER_PAGE__ === 'string' ? __VIEWER_PAGE__ : '';
let replayBack = 'test'; // where Back goes after watching: the test dialog or the simulator's result
function playReplay(back) {
  if (!lastReplay) return;
  if (!VIEWER_PAGE) return toast('This build has no replay viewer. Run npm run build.');
  const frame = $('replay-frame');
  const send = (e) => {
    if (e.source !== frame.contentWindow || e.data?.type !== 'lsb-viewer-ready') return;
    removeEventListener('message', send);
    // Kept as a Blob (30 Nov 2026): the browser holds it outside the page's memory, and the viewer reads its own
    // copy from it, so a huge replay (4,000 carriers: ~300 MB) isn't held twice more by this page.
    frame.contentWindow.postMessage({ type: 'lsb-replay', blob: lastReplay.blob, computeMs: lastReplay.computeMs, sides: lastReplay.sides }, '*');
  };
  addEventListener('message', send);
  replayBack = back;
  $('test').close(); $('sim-res').close();
  $('replay-close').textContent = back === 'sim' ? 'Back to the simulator' : 'Back to designer';
  $('replay').hidden = false;
  frame.srcdoc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0">${VIEWER_PAGE}</body></html>`;
}
$('t-watch').addEventListener('click', () => playReplay('test'));
$('replay-close').addEventListener('click', () => {
  $('replay').hidden = true;
  $('replay-frame').srcdoc = ''; // stop rendering and free the replay
  $(replayBack === 'sim' ? 'sim-res' : 'test').showModal();
});

// ------------------------------------------------------------ battle simulator
// Owner, 22 Nov 2026: the galaxy's Battle simulator button opens a screen where you pick the ships
// for both sides, several designs each, from every ship in the game, with a search box ("gob"
// finds Goblin). Defences (players' own, saved ones and the Aegis fortresses) can be put on side 2
// only, the defending side (owner, same day: "test how their fleet would go against a fortress"):
// they stand in rows facing side 1, exactly like the test battle's defences.
let simChoices = [], simDrafts = []; // simDrafts: saved designs with red issues, [{ name, fixed }]: named under the list, can't be picked
const simKind = ['all', 'all']; // per side: 'all' | 'ship' | 'def' (the buttons on side 2)
const simFleets = [[], []]; // per side: [{ key, count }]
const SIM_KEY = 'lsb.sim.fleets.v1';
const thumbCache = new Map();
function smallThumb(d) {
  const key = d.w + 'x' + d.h + ':' + d.cells.length + ':' + (d.name || '');
  if (thumbCache.has(key)) return thumbCache.get(key);
  const W = 64, H = 32, s = Math.min(W / d.w, H / d.h, 4);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(d.w * s)); c.height = Math.max(1, Math.ceil(d.h * s));
  const x = c.getContext('2d'), px = Math.max(1, s);
  for (let i = 0; i < d.cells.length; i++) if (d.cells[i]) { x.fillStyle = COLOR[d.cells[i]] || '#888'; x.fillRect((i % d.w) * s, ((i / d.w) | 0) * s, px, px); }
  const url = c.toDataURL();
  thumbCache.set(key, url);
  return url;
}
const strHash = (t) => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
function simChoice(group, name, owner, d, keyPart, fixed = false) {
  const n = countBlocks(d);
  return { key: `${group}|${owner}|${name}|${keyPart}`, group, name, owner, design: d, cost: designCost(d), cls: hullClassFor(n)?.id || d.cls || '', blocks: n, fixed };
}
let fortressDesigns = null; // the four Aegis fortresses, unpacked once
async function loadFortresses() {
  if (!fortressDesigns) fortressDesigns = await Promise.all(FORTRESSES.map((f, k) => loadFortress(k)));
  return fortressDesigns;
}
function buildSimChoices() {
  simChoices = []; simDrafts = [];
  // Every ship in this galaxy, yours and everyone else's (designs in play are valid already).
  // Newest first and yours before the others' (27 Dec 2026: a player's new defences were past the end of the list).
  const defs = [], all = (embed?.designs || []).slice().reverse();
  [...all.filter((o) => o.mine), ...all.filter((o) => !o.mine)].forEach((o) => {
    if (o.startOnly) return;
    try {
      const d = { ...decodeDesign(o.data), name: o.name };
      // A design in play is a defence only if it was built as one (owner, 2 Dec 2026: a friend's shipyard ship with no
      // thrusters, to save money, was listed as a defence and couldn't be found on side 1).
      if (o.fixed || o.defence) defs.push(simChoice('Defences in this game', o.name, o.mine ? 'yours' : o.owner, d, strHash(String(o.data.cells ?? '')), true));
      else simChoices.push(simChoice('In this game', o.name, o.mine ? 'yours' : o.owner, d, strHash(String(o.data.cells ?? ''))));
    } catch { /* skip */ }
  });
  if (design && info?.ok && info.armed && !defenseMode()) simChoices.push(simChoice('On the designer screen', design.name || 'Your design', 'designer', { ...design, name: design.name || 'Your design' }, 'now'));
  library().forEach((o) => {
    try {
      const d = decodeDesign(o);
      const a = analyzeDesign(d), fixed = !d.cells.some(isThruster);
      if (!a.ok) { simDrafts.push({ name: d.name || 'Unnamed', fixed }); return; }
      if (!fixed && !a.armed) return; // a defence needs no guns (a wall, a shield), 27 Dec 2026
      if (!fixed) simChoices.push(simChoice('Saved in this browser', d.name || 'Unnamed', 'saved', d, strHash(String(o.cells ?? ''))));
      else defs.push(simChoice('Saved defences', d.name || 'Unnamed', 'saved', d, strHash(String(o.cells ?? '')), true));
    } catch { /* skip */ }
  });
  for (const cls of Object.keys(CLASSES)) simChoices.push(simChoice('Samples', `Sample ${cls}`, 'sample', { ...makeDesign(cls, 7), name: `Sample ${cls}` }, cls));
  // Defences go last (side 2 only), then the four ready-made fortresses.
  simChoices.push(...defs);
  if (fortressDesigns) fortressDesigns.forEach((d, k) => simChoices.push(simChoice('Aegis fortresses', FORTRESSES[k].name, 'fortress', d, `f${k}`, true)));
}
const simLabel = (c) => c.owner === 'yours' ? 'Yours' : (c.group === 'In this game' || c.group === 'Defences in this game') ? c.owner : c.group;
const simPrice = (c) => c.fixed ? `defence, ${fmt(defensePrice(c.design))} cr to build (${fmt(c.cost)} cr of blocks)` : `${fmt(c.cost)} cr`;
const simByKey = (k) => simChoices.find((c) => c.key === k);
function saveSim() { store.set(SIM_KEY, simFleets.map((f) => f.map(({ key, count }) => ({ key, count })))); }
function loadSim() {
  const saved = store.get(SIM_KEY, null);
  if (!Array.isArray(saved)) return;
  saved.slice(0, 2).forEach((f, side) => { simFleets[side] = (Array.isArray(f) ? f : []).filter((x) => simByKey(x.key) && (side === 1 || !simByKey(x.key).fixed)).map((x) => ({ key: x.key, count: simCount(x.count) })); });
}
const hl = (text, q) => {
  const t = escapeHtml(text);
  if (!q) return t;
  const i = text.toLowerCase().indexOf(q);
  return i < 0 ? t : escapeHtml(text.slice(0, i)) + '<mark>' + escapeHtml(text.slice(i, i + q.length)) + '</mark>' + escapeHtml(text.slice(i + q.length));
};
const SIM_SHOW = 40; // of each group (27 Dec 2026: was 80 in all, so in a big game the defences, listed last, never showed)
/** Most ships one fleet row can hold (the biggest battles tested are 20,000 ships). Was 1,000, cut silently. */
const SIM_MAX = 20000;
const simCount = (v) => Math.max(0, Math.min(SIM_MAX, Math.floor(Number(v)) || 0));
function renderSimResults(side) {
  const box = document.querySelector(`.sim-side[data-side="${side}"]`);
  const q = box.querySelector('.sim-search').value.trim().toLowerCase();
  const kind = simKind[side];
  const fits = (c) => (c.fixed ? side === 1 && kind !== 'ship' : kind !== 'def'); // defences only on the defending side
  // Name matches first (starting with what you typed, then containing it), then owner or class.
  const scored = [];
  simChoices.forEach((c, k) => {
    if (!fits(c)) return;
    const nm = c.name.toLowerCase();
    const s = !q ? 2 : nm.startsWith(q) ? 0 : nm.includes(q) ? 1 : (c.owner.toLowerCase().includes(q) || c.cls.includes(q)) ? 2 : -1;
    if (s >= 0) scored.push([s, k]);
  });
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const size = {}, seen = {};
  for (const [, k] of scored) { const g = simChoices[k].group; size[g] = (size[g] || 0) + 1; }
  let html = '', grp = null, shown = 0;
  for (const [, k] of scored) {
    const c = simChoices[k];
    if ((seen[c.group] = (seen[c.group] || 0) + 1) > SIM_SHOW) continue;
    if (q === '' && c.group !== grp) { grp = c.group; html += `<div class="grp">${escapeHtml(grp)}${size[grp] > SIM_SHOW ? ` · newest ${SIM_SHOW} of ${fmt(size[grp])}, type a name for the rest` : ''}</div>`; }
    html += `<button type="button" class="sim-pick" data-add="${k}"><img alt="" data-thumb="${k}"><span><b>${hl(c.name, q)}</b><small>${escapeHtml(simLabel(c))} · ${escapeHtml(c.cls)} · ${simPrice(c)}</small></span><span class="add">+ Add</span></button>`;
    shown++;
  }
  const what = kind === 'def' ? 'defence' : kind === 'ship' || side === 0 ? 'ship' : 'ship or defence';
  if (q && scored.length > shown) html += `<div class="more">${fmt(scored.length - shown)} more: type to narrow the list.</div>`;
  if (!scored.length) html = `<div class="more">No ${what} matches “${escapeHtml(q)}”.</div>`;
  const drafts = simDrafts.filter((d) => fits(d) && d.name.toLowerCase().includes(q));
  if (drafts.length) html += `<div class="more">Saved but not finished, so they can't fight yet: ${drafts.slice(0, 5).map((d) => `“${escapeHtml(d.name)}”`).join(', ')}${drafts.length > 5 ? ` and ${fmt(drafts.length - 5)} more` : ''}. Load them in the designer and fix the red issues.</div>`;
  const list = box.querySelector('.sim-results');
  list.innerHTML = html;
  list.querySelectorAll('img[data-thumb]').forEach((img) => { img.src = smallThumb(simChoices[Number(img.dataset.thumb)].design); });
}
function renderSimFleet(side) {
  const box = document.querySelector(`.sim-side[data-side="${side}"]`);
  const f = simFleets[side];
  const el = box.querySelector('.sim-fleet');
  el.innerHTML = f.length ? f.map((x, i) => {
    const c = simByKey(x.key);
    return `<div class="sim-row"><img alt="" src="${smallThumb(c.design)}"><span><b>${escapeHtml(c.name)}</b><small>${escapeHtml(simLabel(c))} · ${escapeHtml(c.cls)} · ${simPrice(c)}${c.fixed ? '' : ' each'}</small></span><input type="number" min="0" max="${SIM_MAX}" value="${x.count}" data-count="${i}" title="How many" aria-label="How many ${escapeHtml(c.name)}"><button type="button" class="small" data-del="${i}" title="Remove">✕</button></div>`;
  }).join('') : '<div class="empty">No ships yet: search above and press + Add.</div>';
  syncSimTotals(side);
}
function syncSimTotals(side) {
  let ships = 0, cr = 0;
  for (const x of simFleets[side]) { const c = simByKey(x.key); ships += x.count; cr += x.count * c.cost; }
  const box = document.querySelector(`.sim-side[data-side="${side}"]`);
  box.querySelector('h3 span').textContent = ships ? `${fmt(ships)} ships · ${fmt(cr)} cr` : '';
  $('sim-run').disabled = simRunning ? false : !(simFleets[0].some((x) => x.count > 0) && simFleets[1].some((x) => x.count > 0));
  $('sim-run').title = $('sim-run').disabled ? 'Add ships to both sides first' : '';
}
function setupSim() {
  if ($('sim-sides').children.length) return;
  $('sim-sides').innerHTML = [0, 1].map((side) => `<div class="sim-side" data-side="${side}">
    <h3>Side ${side + 1}${side ? ' · defends' : ' · attacks'} <span></span></h3>
    <p class="hint sim-note">${side ? 'Ships, plus defences and Aegis fortresses: defences stand in rows facing side 1, like at a real world.' : 'Ships only (defences can go on side 2, the defending side).'}</p>
    <input type="search" class="sim-search" placeholder="Search ${side ? 'ships and defences' : 'ships'}, e.g. “gob” for Goblin" aria-label="Search ships for side ${side + 1}" autocomplete="off">
    ${side ? '<div class="sim-kinds" role="group" aria-label="What to list">' + [['all', 'All'], ['ship', 'Ships'], ['def', 'Defences']].map(([k, t]) => `<button type="button" class="small" data-kind="${k}" aria-pressed="${k === 'all'}">${t}</button>`).join('') + '</div>' : ''}
    <div class="sim-results"></div>
    <div class="sim-fleet-head"><span>In this fleet</span><button type="button" class="small" data-clear>Clear</button></div>
    <div class="sim-fleet"></div>
  </div>`).join('');
  document.querySelectorAll('.sim-side').forEach((box) => {
    const side = Number(box.dataset.side);
    box.querySelector('.sim-search').addEventListener('input', () => renderSimResults(side));
    box.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
      simKind[side] = b.dataset.kind;
      box.querySelectorAll('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      renderSimResults(side); box.querySelector('.sim-results').scrollTop = 0;
    }));
    box.querySelector('.sim-search').addEventListener('keydown', (e) => {
      // Enter adds the top match.
      if (e.key === 'Enter') { const b = box.querySelector('[data-add]'); if (b) b.click(); }
    });
    box.querySelector('.sim-results').addEventListener('click', (e) => {
      const b = e.target.closest('[data-add]');
      if (!b) return;
      const c = simChoices[Number(b.dataset.add)], f = simFleets[side];
      const have = f.findIndex((x) => x.key === c.key);
      if (have < 0) f.push({ key: c.key, count: c.fixed && c.blocks > 3000 ? 1 : DEFAULT_COPIES[c.cls] ?? 10 });
      renderSimFleet(side); saveSim();
      const k = have < 0 ? f.length - 1 : have;
      const input = box.querySelector(`[data-count="${k}"]`);
      input?.scrollIntoView({ block: 'nearest' });
      if (have >= 0) { input?.focus(); input?.select(); }
      else toast(`Added ${c.name} to side ${side + 1}.`);
    });
    box.querySelector('.sim-fleet').addEventListener('input', (e) => {
      const i = e.target.dataset.count;
      if (i === undefined) return;
      simFleets[side][Number(i)].count = simCount(e.target.value);
      syncSimTotals(side); saveSim();
    });
    // When the box is left, show the number really used (so a cut is never silent).
    box.querySelector('.sim-fleet').addEventListener('change', (e) => {
      const i = e.target.dataset.count;
      if (i === undefined) return;
      const n = simFleets[side][Number(i)].count;
      if (Number(e.target.value) > SIM_MAX) toast(`At most ${fmt(SIM_MAX)} of one ship per row: set to ${fmt(SIM_MAX)}.`);
      if (String(n) !== e.target.value) e.target.value = n;
    });
    box.querySelector('.sim-fleet').addEventListener('click', (e) => {
      const d = e.target.closest('[data-del]');
      if (!d) return;
      simFleets[side].splice(Number(d.dataset.del), 1);
      renderSimFleet(side); saveSim();
    });
    box.querySelector('[data-clear]').addEventListener('click', () => { simFleets[side].length = 0; renderSimFleet(side); saveSim(); });
  });
}
function openSim() {
  refresh(true);
  setupSim();
  if (!fortressDesigns) loadFortresses().then(() => { if (!$('sim').hidden) openSim(); }).catch(() => { /* no fortresses, then */ });
  buildSimChoices();
  loadSim();
  // First time: a sample fight to start from, your newest ship against a sample destroyer.
  if (!simFleets[0].length && !simFleets[1].length) {
    const first = simChoices.find((c) => c.owner === 'yours' && !c.fixed) || simChoices.find((c) => c.group === 'Samples' && c.cls === 'destroyer');
    const other = simChoices.find((c) => c.group === 'Samples' && c.cls === 'cruiser');
    if (first) simFleets[0].push({ key: first.key, count: DEFAULT_COPIES[first.cls] ?? 10 });
    if (other) simFleets[1].push({ key: other.key, count: DEFAULT_COPIES[other.cls] ?? 10 });
  }
  for (const side of [0, 1]) { renderSimResults(side); renderSimFleet(side); }
  if (!simRunning) $('sim-status').textContent = `${fmt(simChoices.filter((c) => c.group === 'In this game').length)} ships in this game to choose from.`;
  $('sim').hidden = false;
}
// Saved designs are read a moment after the page opens, and can come from the server or another page later: list them then
// too. Only the lists are drawn again, so a number being typed in a fleet is left alone.
function simLibraryChanged() {
  if ($('sim').hidden || !simMode()) return;
  const picked = simFleets.flat().map((x) => simByKey(x.key)).filter(Boolean);
  buildSimChoices();
  for (const c of picked) if (!simByKey(c.key)) simChoices.push(c); // picked, then deleted or saved anew: that row keeps its design
  for (const side of [0, 1]) renderSimResults(side);
}
onLibraryChange(simLibraryChanged);
$('sim-designer').addEventListener('click', () => { $('sim').hidden = true; toast('Press Battle simulator (top right) to go back to the simulator.'); });
$('sim-swap').addEventListener('click', () => {
  // Defences can't attack, so they stay on side 2; the ships change sides.
  const a = simFleets[0].splice(0), b = simFleets[1].splice(0);
  const stay = b.filter((x) => simByKey(x.key)?.fixed);
  simFleets[0].push(...b.filter((x) => !simByKey(x.key)?.fixed)); simFleets[1].push(...a, ...stay);
  renderSimFleet(0); renderSimFleet(1); saveSim();
  if (stay.length) toast('Ships swapped sides. Defences stay on side 2: they can\'t attack.');
});
$('sim-res-close').addEventListener('click', () => $('sim-res').close());
$('sim-watch').addEventListener('click', () => playReplay('sim'));
let simRunning = false, simStop = false;
$('sim-run').addEventListener('click', async () => {
  if (simRunning) { simStop = true; return; }
  const sides = simFleets.map((f, i) => f.filter((x) => x.count > 0).map((x) => { const c = simByKey(x.key); return { design: { ...c.design }, count: x.count, label: c.name, owner: c.owner, group: c.group, fixed: c.fixed && i === 1 }; }));
  if (!sides[0].length || !sides[1].length) return toast('Add ships to both sides first.');
  const seed = Math.max(1, Number($('sim-seed').value) || 1);
  const scen = makeVersusScenario(sides, seed);
  simRunning = true; simStop = false;
  $('sim-run').textContent = 'Stop'; $('sim-run').classList.remove('go');
  $('sim-status').innerHTML = '<span id="sim-st"></span><div class="bar"><i id="sim-bar"></i></div>';
  const b = new Battle({ designs: scen.designs, ships: scen.ships, seed, maxTime: BATTLE_MAX_TIME }); // same limit as real battles
  const t0 = performance.now();
  while (!b.done && !simStop) {
    const end = performance.now() + 30;
    while (!b.done && performance.now() < end) b.step();
    $('sim-st').textContent = `${(b.tick * DT).toFixed(0)} s · ${fmt(b.teamAlive[0])} vs ${fmt(b.teamAlive[1])} ships`;
    $('sim-bar').style.width = `${Math.min(100, (b.tick / b.maxTicks) * 100)}%`;
    await new Promise((r) => requestAnimationFrame(r));
  }
  const computeMs = performance.now() - t0;
  simRunning = false;
  $('sim-run').textContent = 'Fight'; $('sim-run').classList.add('go');
  syncSimTotals(0);
  if (!b.done) { $('sim-status').textContent = 'Stopped.'; return; }
  $('sim-status').textContent = 'Done. Press Fight again for another go (change the seed for a different battle).';
  const s = summarise(b, scen);
  const rep = b.toReplay();
  b.R = null; // the recorder's columns: toReplay copied them (frees memory before packing a big replay)
  lastReplay = { blob: new Blob([packReplay(rep.meta, rep.cols)]), computeMs, sides: ['Side 1', 'Side 2'] };
  const per = scen.designs.map(() => ({ n: 0, alive: 0, value: 0, lost: 0 }));
  scen.ships.forEach((sh, k) => {
    const e = b.byId[k], c = designCost(scen.designs[sh.design]), out = e.dead || e.hubDead || !armedShip(e), r = per[sh.design];
    r.n++; r.value += c; if (out) r.lost += c; else r.alive++;
  });
  const pct = (a, t) => `${t ? Math.round((a / t) * 100) : 0}%`;
  const sideRows = (team) => {
    const sub = scen.rows[team].map((di, j) => {
      const r = per[di], x = sides[team][j];
      return `<tr><td class="sub">${escapeHtml(x.label)}</td><td>${fmt(r.n)}</td><td>${fmt(r.alive)}</td><td>${fmt(r.value)}</td><td>${fmt(r.lost)} (${pct(r.lost, r.value)})</td></tr>`;
    }).join('');
    return `<tr><td>Side ${team + 1}</td><td>${fmt(s.startCount[team])}</td><td>${fmt(s.alive[team])}</td><td>${fmt(s.start[team])}</td><td>${fmt(s.lost[team])} (${pct(s.lost[team], s.start[team])})</td></tr>${sub}`;
  };
  const verdict = s.winner === 0 ? ['s0', 'Side 1 wins'] : s.winner === 1 ? ['s1', 'Side 2 wins'] : ['', 'Draw'];
  $('sim-res-body').innerHTML = `
    <div class="verdict ${verdict[0]}">${verdict[1]}</div>
    <table>
      <thead><tr><th></th><th>Ships</th><th>Survived</th><th>Fleet value</th><th>Lost</th></tr></thead>
      <tbody>${sideRows(0)}${sideRows(1)}</tbody>
    </table>
    <p class="hint">Battle lasted ${s.seconds.toFixed(0)} s (seed ${seed}). Try a few seeds: one battle can be luck.</p>`;
  $('sim-res').showModal();
});

// ------------------------------------------------------------ shipyard mode
// The galaxy map opens this page in an overlay to design the ship a new shipyard will build.
// It sends { type: 'lsb-designer-embed', planet, existing, credits, yards } (existing is the list
// value of the shipyards already on that world, which sets the crowding surcharge); "Build shipyard" posts the design back as { type: 'lsb-design-chosen' }.
let embed = null;
let startShown = false;
/** Opened from the galaxy to design a defence (no thrusters, never moves) rather than a shipyard's ship. */
const defenseMode = () => embed?.mode === 'defense';
let defenseShown = false;
/** In the defence designer, take every thruster off the design (after loading or importing one). */
function dropThrusters() {
  if (!defenseMode()) return 0;
  const n = ed.removeType(THRUSTERS);
  if (n) toast(`Removed ${n} thruster${n === 1 ? '' : 's'}: defences never move. Undo puts them back.`);
  return n;
}
/** Opened from the galaxy as the defence designer: rename the page, grey out thrusters, own memory. */
function enterDefenseMode() {
  document.title = 'Defence Designer';
  $('brand-name').textContent = 'Defence Designer';
  $('brand-sub').textContent = 'Build it block by block. Defences never move, so no thrusters.';
  $('cost-label').textContent = 'Block price';
  $('t-copies-label').textContent = 'Your defences';
  $('t-hint').textContent = 'Your defences stand in staggered rows, fronts toward the enemy, exactly as at a real world, against an enemy fleet worth the same number of credits (at full block price). Real battle sim.';
  for (const t of THRUSTERS) {
    const tb = document.querySelector(`.blk[data-block="${t}"]`);
    if (tb) { tb.disabled = true; tb.title = `${BLOCKS[t].name}s: not allowed on defences. A defence never moves.`; }
  }
  if (isThruster(block)) setBlock(BT.ARMOR);
  // Your last defence if you have one, otherwise the design on screen with its thrusters taken off.
  clearTimeout(saveTimer);
  CUR_KEY = DEF_CUR_KEY;
  const saved = store.get(DEF_CUR_KEY, null);
  let loaded = false;
  if (saved) { try { const d = decodeDesign(saved); if (d.cells.some((c) => c && c !== BT.HUB)) { ed.load(d); ed.resetHistory(); loaded = true; } } catch { /* use the one on screen */ } }
  if (loaded) { syncFields(); fit(); dropThrusters(); } else { ed.removeType(THRUSTERS); ed.resetHistory(); }
}
// 3.0 trade (owner, 7 Dec 2026): the merchant designer, opened from a world's Merchant shipyards. Cargo holds and
// cloning vats show in the palette only here; no stance, no test battle (merchant ships never fight, yet).
const merchantMode = () => embed?.mode === 'merchant';
let merchantShown = false, designErrs = 0;
const MER_CUR_KEY = 'lsb.designer.merchant.current.v1';
function enterMerchantMode() {
  document.title = 'Merchant Designer';
  $('brand-name').textContent = 'Merchant Designer';
  $('brand-sub').textContent = 'A merchant ship: cargo holds earn credits, cloning vats spread your species. It needs thrusters.';
  for (const t of [BT.CARGO, BT.CLONE]) { const b = document.querySelector(`.blk[data-block="${t}"]`); if (b) b.hidden = false; }
  $('test-btn').hidden = true;
  $('stance-row').hidden = true; $('stance-hint').hidden = true; $('stance-head').hidden = true;
  clearTimeout(saveTimer);
  CUR_KEY = MER_CUR_KEY;
  const saved = store.get(MER_CUR_KEY, null);
  let loaded = false;
  if (saved) { try { const d = decodeDesign(saved); if (d.cells.some((c) => c && c !== BT.HUB)) { ed.load(d); ed.resetHistory(); loaded = true; } } catch { /* start fresh */ } }
  if (!loaded) { ed.load(sampleMerchant()); ed.resetHistory(); }
  syncFields(); fit(); setBlock(BT.CARGO);
}
/** A ready-made merchant: one cargo hold behind a frame bridge with the hub, thrusters at the back. */
function sampleMerchant() {
  const W = 14, H = 12, cells = new Uint8Array(W * H);
  for (let y = 0; y < 10; y++) for (let x = 2; x < 12; x++) cells[y * W + x] = BT.CARGO;
  for (let y = 0; y < H; y++) { cells[y * W] = BT.THRUSTER; cells[y * W + 1] = BT.FRAME; cells[y * W + 12] = BT.ARMOR; cells[y * W + 13] = BT.ARMOR; }
  for (let x = 1; x < 13; x++) { cells[10 * W + x] = BT.FRAME; cells[11 * W + x] = BT.ARMOR; }
  cells[10 * W + 7] = BT.HUB;
  return { name: 'My merchant', cls: 'cruiser', w: W, h: H, cells, hub: 10 * W + 7, stance: 'line' };
}
const simMode = () => embed?.mode === 'sim';
let simShown = false;
/** Opened from the galaxy's Battle simulator button: no shipyard to build, straight into a test battle. */
function enterSimMode() {
  refresh(true);
  $('test-btn').textContent = 'Battle simulator';
  $('test-btn').title = 'Back to the battle simulator';
  libraryReady.then(openSim); // with your saved designs read, or a saved one picked last time would be dropped
}
/**
 * Your credits (owner, 25 Nov 2026: "it would be really handy if the ship designer and defence designer had your
 * available credits"): a chip in the top bar and, when building something, what's left after it (red if short).
 * The galaxy re-sends the embed message every 2 s, so this keeps up as credits come in.
 */
function showCredits(price) {
  const c = Math.floor(embed.credits ?? 0), short = price != null && price > c;
  $('credits-chip').hidden = false;
  numSlot($('credits'), fmt(c));
  $('credits-chip').classList.toggle('short', short);
  $('have-box').hidden = price == null;
  if (price == null) return;
  $('have').textContent = fmt(c);
  $('have-box').classList.toggle('short', short);
  $('have-after').textContent = short ? `${fmt(price - c)} short` : `${fmt(c - price)} left after building`;
}
// 3.0 research (owner, 7 Dec 2026: "if something is not researched it should be greyed out and not clickable, you can't build a
// design that already has a weapon that's not researched"): the galaxy sends { block: research name } for every block this player
// hasn't researched. Those palette buttons are greyed out, and a design using one can be drawn but not built. The Battle simulator
// is for trying things, so it gets no list and everything stays open there.
let researchLocked = new Map(), lockSig = '';
function applyResearch(locked) {
  const sig = JSON.stringify(locked || {});
  if (sig === lockSig) return;
  lockSig = sig;
  const old = researchLocked;
  researchLocked = new Map(Object.entries(locked || {}).map(([b, n]) => [Number(b), n]));
  for (const t of new Set([...old.keys(), ...researchLocked.keys()])) {
    const b = document.querySelector(`.blk[data-block="${t}"]`);
    if (!b) continue;
    if (researchLocked.has(t)) { b.dataset.title ??= b.title; b.disabled = true; b.classList.add('locked'); b.title = lockText(t); }
    else if (b.classList.contains('locked')) { b.classList.remove('locked'); b.disabled = false; if (b.dataset.title != null) b.title = b.dataset.title; }
  }
  if (researchLocked.has(block)) setBlock(BT.ARMOR);
  // A new player's first visit opens on the sample destroyer, which carries cannons and point defence: nobody has
  // those at the start, so its Build button was greyed out (found 11 Dec 2026). While it's untouched, swap its
  // unresearched guns for lasers (other unresearched blocks for armour) so it can be built as it is.
  if (researchLocked.size && defaultVer === ed.version && !guideStarted) {
    const d = makeDesign('destroyer', 21), cells = d.cells.slice();
    let n = 0;
    for (let i = 0; i < cells.length; i++) if (researchLocked.has(cells[i])) { cells[i] = WEAPON[cells[i]] && !MULTIBLOCK[cells[i]] ? BT.LASER : BT.ARMOR; n++; }
    if (n) { ed.load({ ...d, cells, name: 'My destroyer' }); ed.resetHistory(); defaultVer = ed.version; syncFields(); fit(); seenVersion = -1; refresh(true); }
  }
}
/** Why palette block t is greyed out: not researched yet, or another government's unit (value "gov:<government>", 11 Dec 2026). */
function lockText(t) {
  const v = researchLocked.get(t) || '';
  return v.startsWith('gov:') ? `${BLOCKS[t].name}: only players with the ${v.slice(4)} government can build it (Research window on the galaxy map).` : `${BLOCKS[t].name}: not researched yet. Research ${v} first (Research button on the galaxy map).`;
}
/** Research names this design still needs (from the blocks on it), or []. */
function lockedIn(d) {
  if (!researchLocked.size || !d) return [];
  const need = new Set();
  for (const c of d.cells) if (researchLocked.has(c)) { const v = researchLocked.get(c); need.add(v.startsWith('gov:') ? `the ${v.slice(4)} government` : v); }
  return [...need];
}
/** After the mode's own rules: a design with unresearched blocks can't be built. */
function researchGate() {
  const need = lockedIn(design), b = $('use-design');
  if (!need.length || b.hidden) return;
  b.disabled = true;
  b.title = need.some((n) => n.endsWith(' government')) ? `Not open to you: ${need.join(', ')}. Take those blocks off to build it.` : `Not researched yet: ${need.join(', ')}. Research ${need.length > 1 ? 'them' : 'it'} first, or take those blocks off.`;
  $('yard-hint').textContent = `${b.title} ${$('yard-hint').textContent}`;
}
function syncEmbed() {
  if (!embed || !design) return;
  if (simMode()) { $('use-design').hidden = true; showCredits(null); return; }
  syncEmbedMode();
  researchGate();
}
function syncEmbedMode() {
  if (defenseMode()) {
    const price = defensePrice(design), thr = THRUSTERS.reduce((n, t) => n + (info.byType[t] || 0), 0);
    const b = $('use-design');
    b.hidden = false;
    $('use-label').textContent = 'Build defence';
    numSlot($('use-price'), fmt(price));
    b.disabled = !info.ok || thr > 0 || price > embed.credits;
    b.title = !info.ok || thr ? 'Fix the red issues first' : price > embed.credits ? `You have ${fmt(embed.credits)} credits` : `Build one of these defences at ${embed.planet} (build more from the Build defences list)`;
    $('yard-label').textContent = 'Defence';
    $('yard').textContent = fmt(price);
    $('yard-hint').textContent = `At ${embed.planet}: ${DEFENSE_BUILD_HOURS <= 0 ? 'built at once,' : `takes ${DEFENSE_BUILD_HOURS < 1 ? `${Math.round(DEFENSE_BUILD_HOURS * 60)} minutes` : `${DEFENSE_BUILD_HOURS} hours`} to build and`} costs ${Math.round(DEFENSE_PRICE_SHARE * 100)}% of the blocks' price. It never moves, and when it's destroyed it's gone.`;
    $('stance-row').hidden = true; $('stance-hint').hidden = true; $('stance-head').hidden = true;
    showCredits(price);
    return;
  }
  if (merchantMode() && embed.editFrom != null) { // 10 Dec 2026: change a merchant shipyard to this design (pay the difference if dearer)
    const n = embed.editCount || 1; // editCount: Edit all (20 Dec 2026)
    const to = merchantYardPrice(design), price = Math.max(0, to - embed.editFrom) * n, b = $('use-design');
    b.hidden = false;
    $('use-label').textContent = n > 1 ? 'Change merchant shipyards' : 'Change merchant shipyard';
    numSlot($('use-price'), fmt(price));
    b.disabled = designErrs > 0 || price > embed.credits;
    b.title = designErrs ? 'Fix the red issues first' : price > embed.credits ? `You have ${fmt(embed.credits)} credits` : `${n > 1 ? `All ${fmt(n)} merchant shipyards` : 'The merchant shipyard'} at ${embed.planet} make${n > 1 ? '' : 's'} this ship instead, from the next departure`;
    $('yard-label').textContent = 'Merchant shipyard';
    $('yard').textContent = fmt(price);
    $('yard-hint').textContent = n > 1 ? `At ${embed.planet}: all ${fmt(n)} of its merchant shipyards for ${embed.editName} (${fmt(embed.editFrom)} cr each) make this one instead (${fmt(to)} cr each). You pay the difference for each if it's dearer, nothing comes back if it's cheaper. The next merchants to set off are the new ship.`
      : `At ${embed.planet}: its merchant shipyard for ${embed.editName} (${fmt(embed.editFrom)} cr) makes this one instead (${fmt(to)} cr). You pay the difference if it's dearer, nothing comes back if it's cheaper. The next merchants to set off are the new ship.`;
    showCredits(price);
    return;
  }
  if (merchantMode()) { // 3.0 trade: a merchant shipyard for this design
    const price = merchantYardPrice(design), b = $('use-design');
    b.hidden = false;
    $('use-label').textContent = 'Build merchant shipyard';
    numSlot($('use-price'), fmt(price));
    b.disabled = designErrs > 0 || price > embed.credits;
    b.title = designErrs ? 'Fix the red issues first' : price > embed.credits ? `You have ${fmt(embed.credits)} credits` : `Build a merchant shipyard for this design at ${embed.planet}`;
    $('yard-label').textContent = 'Merchant shipyard';
    $('yard').textContent = fmt(price);
    $('yard-hint').textContent = `At ${embed.planet}: costs ${MERCHANT_YARD_MULT}× the ship and makes ${MERCHANT_SHIPS === 1 ? 'one' : MERCHANT_SHIPS} of these every ${MERCHANT_INTERVAL_MIN} min, which sail its trade route and come back with credits (${info.cargo} cargo hold${info.cargo === 1 ? '' : 's'}${info.clones ? `, ${info.clones} cloning vat unit${info.clones === 1 ? '' : 's'}` : ''} a ship).`;
    showCredits(price);
    return;
  }
  if (embed.mode === 'flagship') { // 3.0: an admiral's ship, free, worth up to his level's budget
    const cost = info.cost, over = cost > embed.budget, slow = info.ok && !THRUSTERS.some((t) => info.byType[t]);
    const b = $('use-design');
    b.hidden = false;
    const lv = embed.forLevel; // Admiral designs (25 Dec 2026): the default ship for a level, not one admiral's
    $('use-label').textContent = lv ? `Use for level ${lv}` : 'Use as admiral\'s ship';
    numSlot($('use-price'), fmt(cost));
    b.disabled = !info.ok || over || slow;
    b.title = !info.ok ? 'Fix the red issues first' : over ? `At level ${embed.level} ${lv ? 'an admiral' : `Admiral ${embed.admiral}`}'s ship can be worth up to ${fmt(embed.budget)} cr` : slow ? 'It needs thrusters: it flies with the fleet' : lv ? `Your ship for level ${lv} admirals` : `Admiral ${embed.admiral} commands this ship from the next battle`;
    $('yard-label').textContent = 'Allowed';
    $('yard').textContent = fmt(embed.budget);
    $('yard-hint').textContent = `${lv ? 'An admiral' : `Admiral ${embed.admiral}`}'s ship is free, worth up to ${fmt(embed.budget)} cr at level ${embed.level} (twice as much each level). It flies with the admiral's fleet, so a slow one slows them all. If it's destroyed in battle it teleports out.`;
    showCredits(null);
    return;
  }
  if (embed.mode === 'edit') { // 3.0: change a shipyard to this design: pay the difference if dearer
    const n = embed.editCount || 1, price = Math.max(0, shipyardPrice(design) - (embed.editFrom || 0)) * n; // editCount: Edit all (14 Dec 2026)
    const b = $('use-design');
    b.hidden = false;
    $('use-label').textContent = n > 1 ? `Change ${fmt(n)} shipyards` : 'Change shipyard';
    numSlot($('use-price'), fmt(price));
    b.disabled = !info.ok || price > embed.credits;
    b.title = !info.ok ? 'Fix the red issues first' : price > embed.credits ? `You have ${fmt(embed.credits)} credits` : `The shipyard at ${embed.planet} builds this design instead, ready in 5 minutes`;
    $('yard').textContent = fmt(price);
    if (n > 1) $('yard-hint').textContent = `At ${embed.planet}: all ${fmt(n)} of its shipyards for ${embed.editName} (${fmt(embed.editFrom)} cr each) build this one instead (${fmt(shipyardPrice(design))} cr each). You pay the difference for each if it's dearer, nothing comes back if it's cheaper. They stop building for 5 minutes while they're changed.`;
    else $('yard-hint').textContent = `At ${embed.planet}: its shipyard for ${embed.editName} (${fmt(embed.editFrom)} cr) builds this one instead (${fmt(shipyardPrice(design))} cr). You pay the difference if it's dearer, nothing comes back if it's cheaper. It stops building for 5 minutes while it's changed.`;
    showCredits(price);
    return;
  }
  const price = shipyardPriceAt(design, embed.existing || 0), extra = crowdingSurcharge(shipyardPrice(design), embed.existing || 0);
  const b = $('use-design');
  b.hidden = false;
  $('use-label').textContent = 'Build shipyard';
  numSlot($('use-price'), fmt(price));
  b.disabled = !info.ok || price > embed.credits;
  showCredits(price);
  b.title = !info.ok ? 'Fix the red issues first' : price > embed.credits ? `You have ${fmt(embed.credits)} credits` : `Build a shipyard for this design at ${embed.planet}`;
  $('yard').textContent = fmt(price);
  $('yard-hint').textContent = extra
    ? `At ${embed.planet}: list price ${fmt(shipyardPrice(design))} cr + ${fmt(extra)} cr (+${Math.round((extra / shipyardPrice(design)) * 100)}%) for the ${fmt(embed.existing)} cr of shipyards already there. Builds ${SHIPS_PER_BUILD} ships free every ${SHIPYARD_INTERVAL_MIN} min.`
    : `At ${embed.planet}: builds ${SHIPS_PER_BUILD} ships free every ${SHIPYARD_INTERVAL_MIN} min until the world falls. Its ships fly with ${embed.planet}'s admiral.`;
}
if (window.parent !== window) {
  addEventListener('message', (e) => {
    if (e.source !== window.parent || e.data?.type !== 'lsb-designer-embed') return;
    if (e.data.designs && !embed?.designs?.length) addYardTemplates(e.data.designs, e.data.mode === 'defense', e.data.mode === 'merchant');
    embed = { ...e.data, designs: e.data.designs || embed?.designs || [] }; // designs come with the first message only
    if (e.data.mode !== 'sim') applyResearch(e.data.locked); // 3.0 research
    if (e.data.guide === 'basic' && e.data.mode === 'yard' && !guideStarted) startGuide(); // the guided tutorial (11 Dec 2026)
    else if (!e.data.guide && dGuide) stopGuide();
    if (e.data.tour && !tGuide) tTour = e.data.tour; // a feature tour's part here (12 Dec 2026), started once its mode is set up below
    // 3.0: redesigning an admiral's ship starts from the ship he has now (sent with the first message).
    if (e.data.start && !startShown) {
      startShown = true;
      try { const d = decodeDesign(e.data.start); ed.load(d); ed.resetHistory(); syncFields(); fit(); seenVersion = -1; refresh(true); } catch { /* keep the design on screen */ }
    }
    $('test-btn').classList.remove('go');
    if (defenseMode()) addFortressTemplates();
    if (defenseMode() && !defenseShown) { defenseShown = true; enterDefenseMode(); seenVersion = -1; refresh(true); } // re-check the issues list for defences
    syncEmbed();
    if (simMode() && !simShown) { simShown = true; enterSimMode(); }
    if (merchantMode() && !merchantShown) { merchantShown = true; enterMerchantMode(); seenVersion = -1; refresh(true); }
    if (tTour && !tGuide) {
      tGuide = makeGuide(); tStage = 0;
      // The Defences tour starts on a tiny defence anyone can afford (14 Dec 2026); Undo brings back what was there.
      // Every tour starts on its own design, not the last one you drew (14 Dec 2026, owner: "it loads in your design for all tutorials").
      const start = tTour === 'defences' && defenseMode() ? tutorialDefence() : tTour === 'trade' && merchantMode() ? sampleMerchant() : null;
      if (start) { ed.load(start); syncFields(); fit(); seenVersion = -1; refresh(true); syncEmbed(); }
    }
    else if (!e.data.tour && tGuide) stopTour();
  });
  $('use-design').addEventListener('click', () => {
    refresh(true);
    if (!info.ok || (merchantMode() && designErrs)) return;
    if (lockedIn(design).length) return toast($('use-design').title);
    window.parent.postMessage({ type: 'lsb-design-chosen', design: encodeDesign({ ...design, name: design.name || 'Unnamed' }) }, '*');
  });
}


// ------------------------------------------------------------ the guided Basic tutorial: designing the first ship
// Owner, 11 Dec 2026: the Basic tutorial "should explain weapon and thruster positioning". The galaxy page sends
// guide: 'basic' while its tour is on; then this page loads a plain armoured hull and walks the player through putting
// 2 lasers on its edges and 5 thrusters along its back (glowing squares on the grid), each with why it goes there,
// then Build shipyard. The step is worked out every frame from the grid, so undoing or erasing just goes back a step.
let dGuide = null, guideStarted = false, guideIntro = true, guideTested = false, guideOx = 0, guideOy = 0, guideArcsWas = null;
function startGuide() {
  guideStarted = true;
  dGuide = makeGuide();
  ed.load(tutorialHull()); ed.resetHistory();
  const h = ed.hub(); guideOx = (h % ed.w) - TUT_HUB[0]; guideOy = ((h / ed.w) | 0) - TUT_HUB[1];
  syncFields(); setTool('pencil'); setBlock(null); fit(); seenVersion = -1; refresh(true);
}
function stopGuide() {
  dGuide?.hide(); dGuide?.el.remove(); dGuide = null;
  if (guideArcsWas !== null) { showArcs = guideArcsWas; guideArcsWas = null; syncArcs(); }
  dirty = true;
}
const guideLeft = (list, t) => list.filter(([x, y]) => ed.get(x + guideOx, y + guideOy) !== t);
let guideCells = [], guideSeenTest = false;
const guideHull = () => cellsRect([[0, 0], [TUT_W - 1, TUT_H - 1]]);
/** The squares still to fill, as one box on screen (client coordinates). */
function cellsRect(list) {
  if (!list.length) return null;
  const r = canvas.getBoundingClientRect(), d = dpr(), z = cam.zoom;
  let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity;
  for (const [x, y] of list) {
    const X = r.left + sx(x + guideOx) / d, Y = r.top + sy(y + guideOy) / d;
    L = Math.min(L, X); T = Math.min(T, Y); R = Math.max(R, X + z); B = Math.max(B, Y + z);
  }
  return { left: L, top: T, right: R, bottom: B, width: R - L, height: B - T };
}
function drawGuideCells() {
  if (!dGuide || !guideCells.length) return;
  const z = cam.zoom * dpr(), p = 0.55 + 0.45 * Math.sin(performance.now() / 220);
  g.lineWidth = Math.max(2, z * 0.12);
  for (const [x, y] of guideCells) {
    const X = sx(x + guideOx), Y = sy(y + guideOy);
    g.fillStyle = `rgba(255, 210, 63, ${0.18 + 0.22 * p})`; g.fillRect(X, Y, z, z);
    g.strokeStyle = `rgba(255, 210, 63, ${0.6 + 0.4 * p})`; g.strokeRect(X + 1, Y + 1, z - 2, z - 2);
  }
}
function guideTick() {
  if (!dGuide) return;
  const skip = () => { window.parent.postMessage({ type: 'lsb-guide-skip' }, '*'); stopGuide(); };
  const CL = matchMedia('(hover: none) and (pointer: coarse)').matches ? 'Tap' : 'Click';
  const pick = (t) => () => rectOf(document.querySelector(`.blk[data-block="${t}"]`));
  const pickEl = (t) => () => document.querySelector(`.blk[data-block="${t}"]`);
  const las = guideLeft(TUT_LASERS, BT.LASER), thr = guideLeft(TUT_THRUSTERS, BT.THRUSTER);
  const n = (k) => `Basic tutorial · step 3 of 4 · ${k}`;
  guideCells = [];
  const wantArcs = !guideIntro && las.length < TUT_LASERS.length && thr.length === TUT_THRUSTERS.length;
  if (wantArcs && guideArcsWas === null) { guideArcsWas = showArcs; showArcs = true; syncArcs(); }
  if (guideIntro) {
    dGuide.set({ key: 'd-intro', rect: () => cellsRect([[0, 1], [TUT_W - 1, TUT_H - 2]]), count: n('the ship designer'), title: 'The ship designer',
      html: `<p>Ships are built block by block on this grid. The ship's <b>nose points right</b>, toward the enemy (FORWARD).</p><p>Here's a plain armoured hull to start with. The bright block in the middle is the <b>hub</b>, its control core: if it's destroyed the ship breaks apart, so keep it deep inside the armour.</p><p>It has no guns and no engines yet. Let's add them.</p>`,
      buttons: [{ label: 'Next', primary: true, go: () => { guideIntro = false; } }], skip });
  } else if (las.length) {
    if (block !== BT.LASER) dGuide.set({ key: 'd-laser-pick', rect: pick(BT.LASER), el: pickEl(BT.LASER), count: n('weapons'), title: 'Pick a weapon',
      html: `<p>Every warship needs weapons. <b>Lasers</b> have a long reach (${WEAPON[BT.LASER].range} blocks) and never miss.</p><p>${CL} <b>Laser</b> in the list of blocks.</p>`, skip });
    else {
      guideCells = las;
      dGuide.set({ key: 'd-laser-place', rect: () => cellsRect(las), light: true, avoid: guideHull, count: n('weapons'), title: 'Put weapons on the edge',
        html: `<p>Where a weapon goes matters. A gun can fire in any direction <b>where its shot doesn't pass through your own ship</b>, so put weapons on the <b>edge of the hull</b>. A gun buried inside the armour can't fire at all (it gets a red X).</p><p>The shaded fans show where each gun can fire: on the top and bottom edges these lasers cover above, below and ahead.</p><p>${CL} the <b>${las.length} glowing square${las.length === 1 ? '' : 's'}</b>${las.length < TUT_LASERS.length ? ' <span class="g-done">· 1 placed</span>' : ''}.</p>`, skip });
    }
  } else if (thr.length) {
    if (block !== BT.THRUSTER) dGuide.set({ key: 'd-thr-pick', rect: pick(BT.THRUSTER), el: pickEl(BT.THRUSTER), count: n('engines'), title: 'Pick an engine',
      html: `<p><span class="g-done">Weapons done.</span> Now engines: without them a ship only crawls along on its hub's little jets.</p><p>${CL} <b>Thruster</b> in the list of blocks.</p>`, skip });
    else {
      guideCells = thr;
      dGuide.set({ key: 'd-thr-place', rect: () => cellsRect(thr), light: true, avoid: guideHull, count: n('engines'), title: 'Thrusters go on the outside',
        html: `<p>A thruster only works on the <b>outside of the ship</b>, with a clear line out into empty space (a buried one gets a red X). <b>Other thrusters block it too</b>, so don't stack them: spread them along the outside.</p><p>Its direction matters too: thrusters at the <b>back push the ship forward</b>, ones on the nose let it back away, and ones on the top or bottom move it sideways. Spreading them out helps it turn.</p><p><b>More thrusters also make your ships faster on the galaxy map</b>, so its fleets reach the fighting (and get home to defend) sooner.</p><p>${CL} the <b>${thr.length} glowing square${thr.length === 1 ? '' : 's'}</b> along the back.</p>`, skip });
    }
  } else if (!guideTested && !$('test-btn').disabled) {
    // Owner, 13 Dec 2026: the Basic tutorial should "show how to test your design". The tour waits while the test
    // battle window or its replay is open, then carries on; Next skips it.
    if (guideArcsWas !== null) { showArcs = guideArcsWas; guideArcsWas = null; syncArcs(); }
    if ($('test').open || !$('replay').hidden) { guideSeenTest = true; dGuide.hide(); return; }
    if (guideSeenTest) guideTested = true;
    const b = $('test-btn');
    dGuide.set({ key: 'd-test', rect: () => rectOf(b), el: () => b, count: n('test it'), title: 'Test it before you pay',
      html: `<p><span class="g-done">Engines done.</span> Want to see your ship fight before you spend anything? <b>Test battle</b> pits it against other ships, <b>for free</b>, and lets you watch the replay.</p><p>${CL} <b>Test battle</b>, then <b>Fight</b>, or press Next to skip.</p>`,
      buttons: [{ label: 'Next', primary: true, go: () => { guideTested = true; } }], skip });
  } else {
    if (guideArcsWas !== null) { showArcs = guideArcsWas; guideArcsWas = null; syncArcs(); }
    const b = $('use-design'), ok = !b.disabled;
    dGuide.set({ key: 'd-build', rect: () => rectOf(b), el: () => b, count: 'Basic tutorial · step 4 of 4', title: ok ? 'Build the shipyard' : 'Almost there',
      html: ok ? `<p><span class="g-done">Your ship is ready.</span> It costs <b>${fmt(info.cost)} cr</b> to make; a shipyard costs ${SHIPYARD_PRICE_MULT}× its ship, <b>${fmt(shipyardPriceAt(design, embed?.existing || 0))} cr</b>, and then builds <b>${SHIPS_PER_BUILD} of them every ${SHIPYARD_INTERVAL_MIN} minutes, for free, forever</b>.</p><p>${CL} <b>Build shipyard</b>.</p>`
        : buildBlockedWhy(CL, 'Build shipyard'), skip });
  }
  if (guideCells.length) dirty = true; // the glowing squares pulse
  dGuide.tick();
}

/**
 * Why the build button is greyed out, for the tutorials' "Almost there" step (14 Dec 2026: the Defences tour sent players to
 * an Aegis fortress they couldn't afford, then told them to fix red issues that weren't there, and they were stuck).
 */
function buildBlockedWhy(CL, label, redHint = '') {
  const price = Number(String($('use-price').textContent).replace(/[^0-9]/g, '')), c = Math.floor(embed?.credits ?? 0);
  const need = lockedIn(design);
  if (need.length) return `<p>This design uses blocks you can't build yet (${escapeHtml(need.join(', '))}). Take those blocks off, or research them first.</p>`;
  if ($('use-design').title === 'Fix the red issues first')
    return `<p>Something isn't right yet: check the red issues on the right${redHint} (Undo puts things back), then ${CL.toLowerCase()} <b>${escapeHtml(label)}</b>.</p>`;
  if (embed && price > c && $('use-design').title.startsWith('You have')) return `<p>This costs <b>${fmt(price)} cr</b> and you have <b>${fmt(c)} cr</b>, ${fmt(price - c)} short.</p><p>Make it smaller (take blocks off, or pick a smaller design from <b>Start from</b>) until the price on the button is no more than your credits, then ${CL.toLowerCase()} <b>${escapeHtml(label)}</b>. Or come back once you've earned more.</p>`;
  return `<p>${escapeHtml($('use-design').title || 'It can\'t be built yet.')}</p>`;
}

// ------------------------------------------------------------ the feature tours' part here (12 Dec 2026)
// The galaxy page's Defences and Trade tours (src/galaxy/app.js, "feature tours") send tour: 'defences' or 'trade' when
// they open the Defence Designer or the Merchant Designer; this shows two glowing steps: what to put on it, then build.
let tGuide = null, tTour = null, tStage = 0;
/** The blocks on screen as one box (client coordinates), for the Defences tour's first step. */
function shownDesignRect() {
  let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity;
  for (let y = 0; y < ed.h; y++) for (let x = 0; x < ed.w; x++) if (ed.get(x, y)) { L = Math.min(L, x); R = Math.max(R, x); T = Math.min(T, y); B = Math.max(B, y); }
  if (L > R) return null;
  const r = canvas.getBoundingClientRect(), d = dpr(), z = cam.zoom, X0 = r.left + sx(L) / d, Y0 = r.top + sy(T) / d, X1 = r.left + sx(R) / d + z, Y1 = r.top + sy(B) / d + z;
  return { left: X0, top: Y0, right: X1, bottom: Y1, width: X1 - X0, height: Y1 - Y0 };
}
function stopTour() { tGuide?.hide(); tGuide?.el.remove(); tGuide = null; tTour = null; }
function tourTick() {
  if (!tGuide) return;
  const skip = () => { window.parent.postMessage({ type: 'lsb-guide-skip' }, '*'); stopTour(); };
  const CL = matchMedia('(hover: none) and (pointer: coarse)').matches ? 'Tap' : 'Click';
  const def = tTour === 'defences', name = def ? 'Defences tour' : 'Trade tour';
  const b = $('use-design'), label = $('use-label').textContent;
  if (tStage === 0 && def) {
    tGuide.set({ key: 't-def', rect: shownDesignRect, count: `${name} · the Defence Designer`, title: 'A small starter defence',
      html: `<p>A defence is built block by block like a ship, but it <b>never moves</b>, so thrusters are greyed out. Its <b>front, the right-hand side here, always faces the enemy</b>.</p><p>Here's a small one to start: a few blocks of armour round the hub and <b>one laser on the front edge</b>, where it can fire. It costs only <b>${fmt(defensePrice(design))} cr</b>. Early on your credits are better spent on shipyards; you can build bigger defences later (<b>Start from</b> has huge ready-made Aegis fortresses).</p>`,
      buttons: [{ label: 'Next', primary: true, go: () => { tStage = 1; } }], skip });
  } else if (tStage === 0) {
    const cargo = () => document.querySelector(`.blk[data-block="${BT.CARGO}"]`);
    tGuide.set({ key: 't-mer', rect: () => rectOf(cargo()), el: cargo, count: `${name} · the Merchant Designer`, title: 'Design a merchant ship',
      html: `<p>Merchant ships carry <b>Cargo holds</b>: each one earns credits on every trip. <b>Cloning vats</b> (next to it) bring your citizens to every world on the route instead. Both are whole 10×10 units.</p><p>It needs <b>thrusters</b> on the outside, and faster ships come home sooner. Guns help it fight off pirates, but cost more.</p><p>The sample here already works.</p>`,
      buttons: [{ label: 'Next', primary: true, go: () => { tStage = 1; } }], skip });
  } else {
    const ok = !b.disabled && !b.hidden;
    tGuide.set({ key: `t-build-${ok}`, rect: () => rectOf(b), el: () => b, count: name, title: ok ? 'Build it' : 'Almost there',
      html: ok ? `<p>The price is on the button, and your credits are next to it.${def ? ' This builds one; once it\'s yours, order as many more as you like from the world\'s defence list.' : ''}</p><p>${CL} <b>${escapeHtml(label)}</b>.</p>`
        : buildBlockedWhy(CL, label, def ? '' : ' (a merchant ship needs a whole cargo hold or cloning vats unit and thrusters)'), skip });
  }
  tGuide.tick();
}

// ------------------------------------------------------------ start
function loop(now) {
  keyPan(now);
  refresh();
  guideTick();
  tourTick();
  if (flashUntil) { dirty = true; if (now > flashUntil) flashUntil = 0; } // the ring round a spot just shown
  if (dirty) { dirty = false; draw(); drawMinimap(); }
  requestAnimationFrame(loop);
}
addEventListener('resize', resize);
new ResizeObserver(resize).observe(canvas);
resize();
const saved = store.get(CUR_KEY, null);
let restored = false;
if (saved) { try { const d = decodeDesign(saved); if (d.cells.some((c) => c && c !== BT.HUB)) { ed.load(d); ed.resetHistory(); restored = true; } } catch { /* start fresh */ } }
if (!restored) { ed.load({ ...makeDesign('destroyer', 21), name: 'My destroyer' }); ed.resetHistory(); }
let defaultVer = restored ? -1 : ed.version; // the untouched sample destroyer (see applyResearch)
setBlock(BT.ARMOR); setTool('pencil'); syncFields();
requestAnimationFrame((now) => { resize(); fit(); loop(now); });

// Small hook for debugging and automated checks.
if (window.parent !== window) window.parent.postMessage({ type: 'lsb-designer-ready' }, '*');
window.shipDesigner = { editor: ed, get design() { return design; }, get info() { return info; }, cam, fit,
  guideCells: () => guideCells.map((c) => { const r = cellsRect([c]); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; }) };
