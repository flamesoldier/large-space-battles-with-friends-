// Galaxy map page: the world, economy and fleets, played as a hot-seat game in one browser until
// there is a server. Every rule lives in src/world (world.js, routes.js, galaxyGen.js) and
// src/shared/economy.js; this file only draws the map, takes clicks and runs battles.
//
// Time: the world has its own clock. While the page is open it runs at the chosen speed (60× by
// default, so a 30-minute shipyard cycle takes 30 s); time spent with the page closed counts at
// 1×, as it will on the server. The clock stops while a battle is being resolved.
//
// Online (dist/play.html, built with __ONLINE__): the game server (server/) owns the world and
// its clock. You log in with your password, the page keeps a copy of the world up to date
// (net.js), shows time passing between updates, and sends your actions to the server, which
// applies them as the logged-in player. No speed buttons, no "Playing as", no new game.

import { replayPageParts } from './replayFile.js';
import { BT, HORROR } from '../shared/blocks.js';
import { decodeDesign, encodeDesign, analyzeDesign, designCost, STANCE_INFO, PLACE_INFO } from '../shared/shipStats.js';
import { SHIPYARD_INTERVAL_MIN, SHIPS_PER_BUILD, SHIPYARD_PRICE_MULT, SHIPYARD_CROWDING_VALUE, SHIPYARD_SELL_REFUND, crowdingMult, defensePrice, defenceReadyText, DEFENSE_PRICE_SHARE, MAX_DEFENSE_ORDER, MAX_SHIPYARD_ORDER, crowdingSurcharge, SELL_HOURS, SELL_GAP_HOURS, DEFENSE_BUILD_HOURS, EDIT_HOURS,
  DOME_PRICE, VAT_PRICE, VAT_RATE, DOME_CAPACITY, AUTO_DOME_HOURS, POP_GROWTH, CITIZEN_TAX, CITIZEN_ROYALTY, BUILDING_PAYBACK_HOURS, MAX_BUILDING_ORDER, REBEL_AGAIN_HOURS, REBEL_HOURS as GOV_REBEL_HOURS, EXILE_OFFER_HOURS, COMMONWEALTH_SPECIES_BONUS } from '../shared/economy.js';
import { speciesAt, popOf, housingOf, refugeesFrom, playerSpecies, citizenRateParts } from '../world/citizens.js';
import { portraitHTML, shrinkPicture } from './species.js';
import { flagshipBudget, makeFlagship, levelFor, BOONS, ADMIRAL_LEVEL_BONUS } from '../shared/flagship.js';
import { DT } from '../sim/battle.js';
import { packReplay } from '../shared/replayFormat.js';
import { mulberry32 } from '../shared/rng.js';
import {
  createWorld, advanceTo, dueEvent, planEvent, applyEvent, siegeAt, siegeParties, hostile, defendersAt, countYards, yardN, buildShipyard, editShipyard, editShipyards, quoteEditAll, editableYards, quoteEdit, quoteShipyard,
  sendFleet, stopFleet, setRally, rallyAll, setDestination, destinationAll, nextHop, pinned, holdReason, previewFleet, shipsAt, incomeOf, allied, playerName, designOf, fleetValue, fleetWorth, fleetCount, worthOf, countShips, fmtHours,
  sellValue, nextSaleAt, yardListValue, YARD_MS, HOLD_MS, upgradeWorld, yardIdle,
  admiralOf, admiralsOf, admiralBonus, setAdmiralOrder, setAdmiralStance, admiralStance, renameAdmiral, setFlagship, setFlagshipDefault, setLevelDesign, topDesignLevel, defaultShip, admiralWaits, admiralReport, admiralShips, waitingFor, admiralNextMove, attackOnHold,
  proposeAlliance, acceptAlliance, declineAlliance, breakAlliance, proposalsFor, hasProposed, giveCredits,
  isOpenSeat, colorChoices, renameDesign, setDesignOrders, renamePlanet, setLayout, layoutAt, saveBlueprint, deleteBlueprint, buildDefense, defenseProblem, cancelSale, jobsAt,
  worldIncome, buyBuildings, renameSpecies, setSpeciesPortrait, homeChoices, mayChooseHome, chooseHome, TRAITS, TRAIT_KEYS, traitOf, mayChooseTrait, chooseTrait,
  relationOf, RELATIONS, RELATION_NAME, proposalOf, proposalLevel, dropRelation, atPeace,
  lordOf, vassalsOf, vassalAsk, vassalAsksFor, askVassal, acceptVassal, declineVassal, vassalPreview,
  tradeOn, goodsAt, resourcesIn, RESOURCE, resourceValue, mayTradeAt, routeProblem, setRoute, quoteTrip, buildMerchantYard, editMerchantYard, editMerchantYards, quoteMerchantEdit, quoteMerchantEditAll, merchantYardsOf, merchantProblem, tripsOf, worldLanes, MERCHANT_MS,
  researchOn, researchView, chooseResearch, techOpen, lockedBlocks, lockName, govProblem, missingTechs, hasTech, TECH, TECHS, BLOCK_TECH, RESEARCH_HOURS,
  GOVS, GOV, govOn, govOf, govSwitch, growthOf, birthMult, royaltyMult, commonwealthBonus, chooseGovernment, purgeSpecies, inciteRebellion, purgeProblem, inciteProblem, inciteWait, rebellionQuote, exilesFor, exileProblem, offerExile, acceptExile, declineExile,
  PIRATE, PIRATE_COLOR, MAX_PIRATE_HIRE, restingAt, goingBack, notSailing, piratesOn, pirateFleetsOf, hireableDesigns, pirateCost, hirePirates, setPirateTarget, mergePirates, renamePirates, disbandPirates, merchantTargets, battleTargets, pirateSummary,
  autoOf, autoPlan, autoDomeAt, autoVatAt, setAutoBuild, setAutoWorld, addAutoRule, setAutoRule, removeAutoRule, setAutoPirate, setAutoPirateAgain, AUTO_EVERY_MIN,
} from '../world/world.js';
import { MERCHANT_SHIPS, MERCHANT_INTERVAL_MIN, PIRATE_REST_MIN, TRADE_BASE, RESOURCE_VALUE, TOLL_SHARE, CLONES_PER_VAT, shipyardPrice, MERCHANT_YARD_MULT, merchantYardPrice, VATS_PER_FREE_VAT, BOT_INCOME_MULT } from '../shared/economy.js';
import { readBattle, stampReplay } from '../world/battleSetup.js';
import { battleFor } from '../sim/fight.js';
import { fleetPosition } from '../world/routes.js';
import { PlanetSprites, planetLook } from './planetArt.js';
import { openArrange, arrangeOpen, arrangeInfo, arrangeFocus } from './arrange.js';
import { ReplayStore } from './replayStore.js';
import { Net } from './net.js';
import { library, refreshLibrary, syncWithServer } from '../shared/designLibrary.js';
import { PATCH_NOTES } from '../shared/patchNotes.js';
import { tutorialPages } from './tutorial.js';
import { makeGuide, rectOf } from './guide.js';
import { installHoldTip } from '../shared/holdTip.js';
import { makeChat } from './chat.js';
import { endReport } from '../world/stats.js';
import { endCardHTML, reportArt, savePicture, END_CARD_CSS } from './endCard.js';
import { leaderboardHTML } from './leaderboard.js';
import { economyHTML } from './economy.js';
import { HOUR_MS, PLAYER_COLORS, CHOOSABLE_COLORS, NEUTRAL_COLOR, MIN_PLAYERS, MAX_PLAYERS, HYPERLANE_SPEEDUP, TRAVEL_SCALE, MIN_FLEET_SPEED, LOCK_HOURS, PLAN_NOTICE_HOURS } from '../world/rules.js';

/* global __ONLINE__ */
const ONLINE = typeof __ONLINE__ !== 'undefined' && __ONLINE__;
const net = ONLINE ? new Net() : null;
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.floor(n).toLocaleString();
// Phones: touch screens with no mouse say "Tap"; PHONE matches the phone layout in index.html.
const TOUCH = matchMedia('(hover: none) and (pointer: coarse)').matches;
const CLICK = TOUCH ? 'Tap' : 'Click';
const PHONE = matchMedia('(max-width: 640px), (pointer: coarse) and (max-height: 500px)');
const TOP = PHONE.matches ? 'in the Menu (top right)' : 'at the top'; // where the screens' buttons are, in tutorial text
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Same block colours as the designer, for design thumbnails.
const BLOCK_COLOR = {
  [BT.HUB]: '#86e8ff', [BT.ARMOR]: '#5c7ea3', [BT.HEAVY]: '#41597a', [BT.FRAME]: '#90a6c0', [BT.THRUSTER]: '#3d434f', [BT.MEGA]: '#4a3f5c', [BT.GIGA]: '#5a3a4a', [BT.TERA]: '#3a4a5a', [BT.CARGO]: '#8a6a3c', [BT.CLONE]: '#3c8a5c', [BT.HORROR]: '#34503d',
  [BT.LASER]: '#d8f4ff', [BT.CANNON]: '#9aa1ab', [BT.MISSILE]: '#b9b16c', [BT.PD]: '#7fc4e0', [BT.LANCE]: '#5b5f9c', [BT.GUIDED]: '#8fb79e', [BT.BAY]: '#c9a23c', [BT.FLAK]: '#6e6656', [BT.AUTO]: '#a7a08e', [BT.SHIELD]: '#2b6f7a', [BT.RIFT]: '#24382d',
};
const SPEEDS = [[0, 'Pause'], [1, '1×'], [60, '60×'], [600, '600×'], [3600, '3600×']];

// ------------------------------------------------------------ storage (never fatal)
const store = {
  get(k, fallback) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const WORLD_KEY = 'lsb.world.v1', UI_KEY = 'lsb.galaxy.ui.v1';

let world = null;
let ui = { me: 0, speed: 60, saved: Date.now(), mine: false, evOpen: innerWidth > 640, seen: {} };
let sel = null; // { kind: 'planet' | 'fleet', id }
let move = null; // { from, ships: { designId: n }, to, lanes, picking }
// 2.0: choosing a world's destination on the map (owner, 19 Nov 2026: "click select target then click
// the planet on the map", not a list). The world whose destination is being chosen, or null.
let destPick = null;
let exilePick = null; // 22 Dec 2026: { src, key } while choosing on the map the world a Purist sends a species to
let exileDst = null; // the world chosen on the map, shown picked in the list
const pickFrom = () => (destPick !== null ? destPick : exilePick ? exilePick.src : null); // where the pick arrow starts
let admPick = null; // 3.0: { aid, kind } while choosing a world on the map for an admiral's order (destPick = where the arrow starts)
let busy = false; // a battle is being resolved
let gameTarget = 0; // game time we're catching up to
const replays = new ReplayStore(); // battle id → { bytes, sides, title, computeMs }, kept in IndexedDB (hot-seat)
const hasReplay = (id) => (ONLINE ? !!net.state?.replays.includes(id) : replays.has(id));

function save() {
  if (!world) return;
  if (ONLINE) { store.set(UI_KEY, ui); return; } // the server keeps the world
  ui.saved = Date.now();
  if (!store.set(WORLD_KEY, world)) toast('Couldn\'t save the game: browser storage is full or unavailable.', true);
  store.set(UI_KEY, ui);
}

// ------------------------------------------------------------ toast
let toastTimer = 0;
function toast(msg, bad = false) {
  const t = $('toast');
  t.textContent = msg; t.classList.toggle('bad', bad); t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), Math.min(12000, Math.max(bad ? 4500 : 3000, 1500 + String(msg).length * 55))); // (19 Dec 2026: long enough to read a long one)
}

// ------------------------------------------------------------ helpers
const colorOf = (pid) => (pid === null || pid === undefined ? NEUTRAL_COLOR : pid === PIRATE ? PIRATE_COLOR : world.players[pid]?.color ?? NEUTRAL_COLOR);
// 8 Dec 2026: a world interdimensional horrors hold (nobody's, P.horrors of them guard it) is drawn green (interdimensional energy).
const HORROR_WORLD = '#3dff8f';
const worldColor = (P) => (P.owner === null && P.horrors > 0 ? HORROR_WORLD : colorOf(P.owner));
const pctOf = (x) => `${Math.round(x * 100)}%`;
/** 3.0 admiral bonuses: "+15% ship damage · +15% ship health · +15% income" (only the ones he has), or ''. */
const bonusText = (b) => [b.dmg > 0 ? `+${pctOf(b.dmg)} ship damage` : '', b.hp > 0 ? `+${pctOf(b.hp)} ship health` : '', b.income > 0 ? `+${pctOf(b.income)} income` : ''].filter(Boolean).join(' · ');
/** A strategic world's boon, as a coloured line: "Precursor forge: admirals raised here give their fleet +10% ship damage". */
const boonLine = (P) => { const B = BOONS[P.boon]; return B ? `<span style="color:${B.color}">◆ ${B.name}</span>` : ''; };
const boonWhat = (B) => (B.stat === 'income' ? `+${pctOf(B.add)} income here` : `+${pctOf(B.add)} ${B.what} for the admiral's fleet`);
const horrorLine = (P) => (P.horrors > 0 ? `${fmt(P.horrors)} interdimensional horror${P.horrors === 1 ? '' : 's'}` : '');
const who = (pid) => `<span class="who"><span class="swatch" style="background:${colorOf(pid)}"></span>${esc(playerName(world, pid))}</span>`;
const me = () => world.players[ui.me];
const shipTotal = (P) => P.garrison.reduce((s, g) => s + g.n, 0);
const planetR = (P) => (P.home >= 0 ? 13 : 6 + P.size * 6);
/** Screen radius just outside a world's atmosphere (owner ring), from its body radius in pixels. */
const outerR = (r) => r * 1.22 + 3;

function clockText(t) {
  const h = t / HOUR_MS, day = Math.floor(h / 24) + 1, hh = Math.floor(h % 24), mm = Math.floor((h * 60) % 60);
  return `Day ${day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
const inText = (ms) => fmtHours(Math.max(0, ms) / HOUR_MS);

// ------------------------------------------------------------ map camera
const canvas = $('map'), g = canvas.getContext('2d');
const cam = { x: 0, y: 0, zoom: 1 };
let W = 0, H = 0, dpr = 1;
function resize() {
  const r = canvas.getBoundingClientRect();
  dpr = Math.min(2, devicePixelRatio || 1);
  W = r.width; H = r.height;
  canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
}
const toScreen = (x, y) => [(x - cam.x) * cam.zoom + W / 2, (y - cam.y) * cam.zoom + H / 2];
const toWorld = (sx, sy) => [(sx - W / 2) / cam.zoom + cam.x, (sy - H / 2) / cam.zoom + cam.y];
function fit() {
  if (!world || !W) return;
  cam.x = 0; cam.y = 0;
  cam.zoom = Math.min(W, H) / (world.radius * 2 * 1.12);
}
function zoomAt(f, sx = W / 2, sy = H / 2) {
  const [wx, wy] = toWorld(sx, sy);
  cam.zoom = Math.max(0.15, Math.min(14, cam.zoom * f));
  const [nx, ny] = toWorld(sx, sy);
  cam.x += wx - nx; cam.y += wy - ny;
}

// Background: a fixed starfield and faint nebulae, painted once per screen size. It stays put
// while you pan and zoom (only the galaxy moves), like a distant sky.
let sky = null, skyKey = '';
function paintSky() {
  const key = `${world.seed}:${Math.round(W)}x${Math.round(H)}@${dpr}`;
  if (key === skyKey && sky) return;
  skyKey = key;
  sky = document.createElement('canvas');
  sky.width = Math.max(1, Math.round(W * dpr)); sky.height = Math.max(1, Math.round(H * dpr));
  const x = sky.getContext('2d'), r = mulberry32(world.seed * 3 + 1);
  x.fillStyle = '#04060b'; x.fillRect(0, 0, sky.width, sky.height);
  for (const [hue, a] of [[220, 0.07], [265, 0.05], [195, 0.045]]) {
    const cx = r() * sky.width, cy = r() * sky.height, rad = (0.35 + r() * 0.4) * Math.max(sky.width, sky.height);
    const gr = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    gr.addColorStop(0, `hsla(${hue},60%,45%,${a})`); gr.addColorStop(1, `hsla(${hue},60%,45%,0)`);
    x.fillStyle = gr; x.fillRect(0, 0, sky.width, sky.height);
  }
  const n = Math.round((W * H) / 900);
  for (let k = 0; k < n; k++) {
    const b = r(), sz = (b > 0.985 ? 1.8 : b > 0.9 ? 1.2 : 0.8) * dpr;
    const tint = r() < 0.15 ? '255,225,190' : r() < 0.2 ? '190,210,255' : '225,232,255';
    x.fillStyle = `rgba(${tint},${0.18 + b * b * 0.7})`;
    x.fillRect(r() * sky.width, r() * sky.height, sz, sz);
  }
}

// Planet art (cosmetic): a type and texture per world, rendered once and cached.
const sprites = new PlanetSprites();
const looks = new Map();
function lookOf(P) {
  let l = looks.get(P.id);
  if (!l) looks.set(P.id, (l = planetLook(world.seed, P)));
  return l;
}
function makeStars() { sprites.reset(); looks.clear(); skyKey = ''; }

// 2.0: each of your worlds' next fleet (the ships its shipyards build next): when, how many, and the
// first world it would head for right now. Worked out a few times a second, not every frame.
function nextFleetOf(P) {
  if (world.admirals) return nextAdmiralMove(P);
  const yards = P.yards.filter((y) => !yardIdle(y));
  if (!yards.length || P.owner === null) return null;
  const at = Math.min(...yards.map((y) => y.next));
  const ships = {};
  for (const y of yards) ships[y.design] = (ships[y.design] || 0) + SHIPS_PER_BUILD * yardN(y);
  const goal = P.dest && P.dest.to !== P.id ? P.dest.to : null;
  const next = nextHop(world, P.id, P.owner, goal, ships);
  return { from: P.id, at, n: countYards(yards) * SHIPS_PER_BUILD, hop: next?.hop ?? null, target: next?.target ?? null, goal };
}
// 3.0: where a parked admiral of yours at P goes next (for the map's arrows): his next hop, or null (the war planner's choice).
function nextAdmiralMove(P) {
  const A = Object.values(world.admirals).find((x) => x.active && x.at === P.id && x.owner === ui.me);
  const next = A ? admiralNextMove(world, A) : null;
  if (!next) return null;
  const o = A.order || {};
  return { from: P.id, at: world.clock, n: countShips(admiralShips(world, A)), hop: next.hop, target: next.target, goal: next.home ? A.planet : o.kind === 'attack' || o.kind === 'defend' ? o.to : null };
}
let nfCache = { t: -1, list: [] };
function nextFleets() {
  const now = performance.now();
  if (now - nfCache.t < 300) return nfCache.list;
  nfCache = { t: now, list: world.planets.filter((P) => P.owner === ui.me).map(nextFleetOf).filter((x) => x && x.hop !== null) };
  return nfCache.list;
}

// Where to draw a fleet: on its route, or (waiting in a siege) in a ring round the world.
function fleetWorldPos(f) {
  const pos = fleetPosition(world.planets, f, world.clock);
  if (f.wait == null) return pos;
  const P = world.planets[f.legs[f.leg].to];
  const s = world.sieges.find((x) => x.id === f.wait), k = s ? s.fleets.indexOf(f.id) : 0;
  const a = Math.PI + 0.5 * (k - ((s?.fleets.length ?? 1) - 1) / 2); // a fan on the world's left, clear of its name and counts
  const r = (outerR(Math.max(3.5, planetR(P) * cam.zoom)) + 16) / cam.zoom;
  return { x: P.x + Math.cos(a) * r, y: P.y + Math.sin(a) * r, angle: a + Math.PI, leg: f.leg, holding: true };
}

// Fleets drawn on top of each other (owner, 25 Nov 2026: survivors that leave a world together fly as
// several fleets along the same lane, and clicking the arrow showed only the top one). Everything within
// STACK_PX of this fleet's arrow on screen, this fleet included. Display only: fleets still move as before.
// In a fixed order (oldest fleet first), not "this fleet first" (owner, 25 Nov 2026: the list's buttons
// "don't work": the fleet you clicked jumped to the top of the list, so the list looked unchanged).
const STACK_PX = 8;
function fleetsStackedWith(f) {
  const p = fleetWorldPos(f), [x, y] = toScreen(p.x, p.y);
  return world.fleets.filter((o) => {
    if (o === f) return true;
    const q = fleetWorldPos(o), [a, b] = toScreen(q.x, q.y);
    return Math.hypot(a - x, b - y) < STACK_PX;
  }).sort((a, b) => a.id - b.id);
}
// Owner, 25 Nov 2026 (a friend's request): with several fleets together (stacked on one lane, or at a
// siege), show the credit value as well as the ships, per player and per alliance.
/** items: [{ owner, n, v }] → { n, v, players: [{ owner, n, v }], alliances: [{ owners, n, v }] (2+ allied players only) }. */
function forceSummary(items) {
  const by = new Map();
  for (const it of items) {
    if (!by.has(it.owner)) by.set(it.owner, { owner: it.owner, n: 0, v: 0 });
    const r = by.get(it.owner); r.n += it.n; r.v += it.v;
  }
  const players = [...by.values()].sort((a, b) => b.v - a.v);
  // Alliances: players linked by alliances (militia is never allied with anyone).
  const groups = [];
  for (const p of players) {
    if (p.owner === null) continue;
    const g = groups.find((x) => x.owners.some((o) => allied(world, o, p.owner)));
    if (g) { g.owners.push(p.owner); g.n += p.n; g.v += p.v; } else groups.push({ owners: [p.owner], n: p.n, v: p.v });
  }
  return { n: players.reduce((a, p) => a + p.n, 0), v: players.reduce((a, p) => a + p.v, 0), players, alliances: groups.filter((g) => g.owners.length > 1) };
}
const nameOf = (o) => (o === null ? 'Militia' : esc(playerName(world, o)));
const forceText = (n, v) => `${fmt(n)} ship${n === 1 ? '' : 's'} · ${fmtCr(v)}`;
/** HTML lines for a summary: per player (if several) and per alliance (if any). */
function forceLines(S, sep = '<br>') {
  const out = [];
  if (S.players.length > 1) out.push(`By player: ${S.players.map((p) => `${nameOf(p.owner)} ${forceText(p.n, p.v)}`).join(', ')}`);
  for (const g of S.alliances) out.push(`Alliance ${g.owners.map(nameOf).join(' + ')}: ${forceText(g.n, g.v)}`);
  return out.join(sep);
}
function stackSummary(stack) {
  const S = forceSummary(stack.map((o) => ({ owner: o.owner, n: fleetCount(world, o), v: fleetWorth(world, o) })));
  return { ...S, total: S.n, each: forceLines(S, '; ') };
}
/** Everyone at a siege: ships and value per player (garrison stacks and siege fleets). */
function siegeSummary(sg) {
  return forceSummary(siegeParties(world, sg).map((q) => ({
    owner: q.owner, n: q.ships,
    v: q.stacks.reduce((a, g) => a + g.n * worthOf(world, g.design), 0) + q.fleets.reduce((a, f) => a + fleetWorth(world, f), 0)
      + q.flags.reduce((a, A) => a + worthOf(world, A.ship), 0), // admirals' own ships count too (owner, 16 Dec 2026)
  })));
}

// Fleet arrow size by credit value (owner, 2 Dec 2026: "hard to spot the really big fleets… the arrow size
// represent fleet value… relative fleet value so an expensive fleet at the start of the game looks as big as an
// expensive fleet at the end"). Each arrow is measured against the most valuable fleet on the map right now,
// so the scale follows the game: the arrow's area grows with value (size ∝ √(value ÷ biggest)), from ARROW_MIN
// to ARROW_MAX px. Fleets drawn on top of each other (STACK_PX, as in the tooltip) count as one: every arrow in
// a stack is sized by the stack's total, so an army that left a world as several fleets still looks big.
// Display only. Worked out once per frame: positions bucketed by screen cell, so it stays O(fleets).
const ARROW_MIN = 6, ARROW_MAX = 19;
let fsLast = { sizes: new Map(), ref: 0 };
function fleetSizes() {
  const items = world.fleets.map((f) => {
    const pos = fleetWorldPos(f), [x, y] = toScreen(pos.x, pos.y);
    return { f, pos, x, y, v: fleetWorth(world, f), cx: Math.floor(x / STACK_PX), cy: Math.floor(y / STACK_PX) };
  });
  const cells = new Map();
  for (const it of items) { const k = `${it.cx},${it.cy}`; (cells.get(k) || cells.set(k, []).get(k)).push(it); }
  let ref = 0;
  for (const it of items) {
    let sum = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const o of cells.get(`${it.cx + i},${it.cy + j}`) || []) if (Math.hypot(o.x - it.x, o.y - it.y) < STACK_PX) sum += o.v;
    }
    it.sv = sum; if (sum > ref) ref = sum;
  }
  const sizes = new Map();
  for (const it of items) {
    const share = ref > 0 ? Math.min(1, it.sv / ref) : 1;
    sizes.set(it.f.id, { x: it.x, y: it.y, pos: it.pos, s: ARROW_MIN + (ARROW_MAX - ARROW_MIN) * Math.sqrt(share), share, v: it.sv });
  }
  fsLast = { sizes, ref };
  return sizes;
}

// ------------------------------------------------------------ drawing
function draw(now) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#04060b'; g.fillRect(0, 0, canvas.width, canvas.height);
  if (!world) return;
  paintSky();
  g.drawImage(sky, 0, 0);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const R = world.radius, z = cam.zoom;
  sprites.budget(12);
  // Galactic glow.
  const [cx, cy] = toScreen(0, 0);
  const glow = g.createRadialGradient(cx, cy, 0, cx, cy, R * 1.15 * z);
  glow.addColorStop(0, 'rgba(70,95,170,0.16)'); glow.addColorStop(0.6, 'rgba(50,70,130,0.06)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);

  // Territory: a soft disc of each owner's colour round their worlds.
  for (const P of world.planets) {
    if (P.owner === null) continue;
    const [x, y] = toScreen(P.x, P.y), r = 46 * z;
    const t = g.createRadialGradient(x, y, 0, x, y, r);
    t.addColorStop(0, hexA(worldColor(P), 0.16)); t.addColorStop(1, hexA(worldColor(P), 0));
    g.fillStyle = t; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  // Hyperlanes.
  g.lineCap = 'round';
  for (const [a, b] of world.lanes) {
    const A = world.planets[a], B = world.planets[b];
    let [x1, y1] = toScreen(A.x, A.y), [x2, y2] = toScreen(B.x, B.y);
    // Stop each lane at the worlds' owner rings instead of running into their atmospheres.
    const len = Math.hypot(x2 - x1, y2 - y1), ra = outerR(Math.max(3.5, planetR(A) * z)), rb = outerR(Math.max(3.5, planetR(B) * z));
    if (len <= ra + rb + 2) continue;
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    x1 += ux * ra; y1 += uy * ra; x2 -= ux * rb; y2 -= uy * rb;
    // 2.0 front lines: a lane between two players at war glows red.
    const front = world.auto && A.owner !== null && B.owner !== null && hostile(world, A.owner, B.owner);
    g.strokeStyle = front ? 'rgba(255,90,70,0.22)' : 'rgba(134,232,255,0.10)'; g.lineWidth = front ? 8 : 5; line(x1, y1, x2, y2);
    g.strokeStyle = front ? 'rgba(255,120,95,0.85)' : 'rgba(134,232,255,0.42)'; g.lineWidth = front ? 1.8 : 1.3; line(x1, y1, x2, y2);
  }

  // 2.0: where each of your worlds' next fleet will go (an arrow part-way along its first lane).
  if (world.auto && !me().eliminated) {
    for (const nf of nextFleets()) {
      const A = world.planets[nf.from], B = world.planets[nf.hop];
      const [x0, y0] = toScreen(A.x, A.y), [x1, y1] = toScreen(B.x, B.y);
      const len = Math.hypot(x1 - x0, y1 - y0), ra = outerR(Math.max(3.5, planetR(A) * z)) + 4;
      if (len < ra * 2 + 10) continue;
      const ux = (x1 - x0) / len, uy = (y1 - y0) / len, sx = x0 + ux * ra, sy = y0 + uy * ra;
      const ex = x0 + ux * Math.min(len * 0.45, ra + 46), ey = y0 + uy * Math.min(len * 0.45, ra + 46);
      g.strokeStyle = g.fillStyle = hexA(colorOf(ui.me), 0.95); g.lineWidth = 2.2;
      line(sx, sy, ex, ey);
      const a = Math.atan2(uy, ux);
      g.beginPath(); g.moveTo(ex + ux * 5, ey + uy * 5); g.lineTo(ex - Math.cos(a - 0.5) * 8, ey - Math.sin(a - 0.5) * 8); g.lineTo(ex - Math.cos(a + 0.5) * 8, ey - Math.sin(a + 0.5) * 8); g.closePath(); g.fill();
    }
  }

  // Fleet routes (remaining part), then the move preview.
  for (const f of world.fleets) {
    const pos = fleetPosition(world.planets, f, world.clock);
    const mine = allied(world, f.owner, ui.me), selected = sel?.kind === 'fleet' && sel.id === f.id;
    if (!mine && !selected) continue;
    drawRoute(f.legs, pos, hexA(colorOf(f.owner), selected ? 0.9 : 0.4), selected ? 2 : 1.2);
  }
  if (move && move.to !== null && move.preview?.ok) {
    drawRoute(move.preview.legs, null, 'rgba(230,238,255,0.95)', 2.2);
    for (const id of move.preview.stops) {
      const S = world.planets[id], [sx, sy] = toScreen(S.x, S.y), rr = outerR(Math.max(3.5, planetR(S) * z)) + 7;
      g.strokeStyle = '#ffcf5c'; g.lineWidth = 2; g.setLineDash([4, 3]);
      g.beginPath(); g.arc(sx, sy, rr, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    }
    const T = world.planets[move.to], [x, y] = toScreen(T.x, T.y);
    g.font = '600 12px "JetBrains Mono", monospace'; g.textAlign = 'center';
    label(`ETA ${fmtHours(move.preview.hours)}`, x, y - outerR(planetR(T) * z) - 22, '#e6eeff');
  }

  // Rally points touching the selected world (yours): a dashed line from each world to where its
  // new ships go, with a small arrowhead at the rally point.
  if (sel?.kind === 'planet') {
    g.save(); g.setLineDash([6, 5]); g.lineWidth = 1.5; g.strokeStyle = g.fillStyle = hexA(colorOf(ui.me), 0.85);
    for (const P of world.planets) {
      const R = world.auto ? P.dest : P.rally;
      if (P.owner !== ui.me || !R || (P.id !== sel.id && R.to !== sel.id)) continue;
      const T = world.planets[R.to], [x0, y0] = toScreen(P.x, P.y), [x1, y1] = toScreen(T.x, T.y);
      const a = Math.atan2(y1 - y0, x1 - x0), r1 = outerR(Math.max(3.5, planetR(T) * z)) + 6;
      const ex = x1 - Math.cos(a) * r1, ey = y1 - Math.sin(a) * r1;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(ex, ey); g.stroke();
      g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex - Math.cos(a - 0.45) * 9, ey - Math.sin(a - 0.45) * 9); g.lineTo(ex - Math.cos(a + 0.45) * 9, ey - Math.sin(a + 0.45) * 9); g.closePath(); g.fill();
    }
    g.restore();
  }
  // Choosing a destination on the map: a bright arrow from the world to the world under the pointer.
  if (pickFrom() !== null && hover?.kind === 'planet' && hover.id !== pickFrom()) {
    const P = world.planets[pickFrom()], T = world.planets[hover.id], [x0, y0] = toScreen(P.x, P.y), [x1, y1] = toScreen(T.x, T.y);
    const a = Math.atan2(y1 - y0, x1 - x0), r1 = outerR(Math.max(3.5, planetR(T) * z)) + 6;
    const ex = x1 - Math.cos(a) * r1, ey = y1 - Math.sin(a) * r1;
    g.save(); g.setLineDash([6, 5]); g.lineWidth = 2.5; g.strokeStyle = g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(ex, ey); g.stroke();
    g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex - Math.cos(a - 0.45) * 11, ey - Math.sin(a - 0.45) * 11); g.lineTo(ex - Math.cos(a + 0.45) * 11, ey - Math.sin(a + 0.45) * 11); g.closePath(); g.fill();
    g.restore();
  }

  // Planets.
  const showNames = z > 0.75;
  for (const P of world.planets) {
    const [x, y] = toScreen(P.x, P.y);
    const r = Math.max(3.5, planetR(P) * z);
    if (x < -60 || y < -60 || x > W + 60 || y > H + 60) continue;
    const col = worldColor(P), ro = outerR(r); // ro: just outside the atmosphere, where the owner ring sits
    // Body: the world's own procedural sprite (with its halo and rings).
    const sp = sprites.get(P.id, lookOf(P), r * 2 * dpr, now);
    if (sp) {
      const k = r / (sp.bodyPx / 2), C = sp.canvas.width * k;
      g.drawImage(sp.canvas, x - C / 2, y - C / 2, C, C);
    }
    // Owner: a thin ring in their colour, clear of the atmosphere.
    if (P.owner !== null && col !== NEUTRAL_COLOR) { // none until its player has picked a colour
      g.strokeStyle = col; g.lineWidth = 1.6;
      g.beginPath(); g.arc(x, y, ro, 0, Math.PI * 2); g.stroke();
    }
    // Spawn point: an extra dashed ring.
    if (P.home >= 0) {
      g.setLineDash([3, 3]); g.strokeStyle = hexA(colorOf(P.home), 0.8); g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, ro + 5, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    }
    // Strategic world (3.0): a small diamond in its boon's colour, up and to the left of the world.
    const B = BOONS[P.boon];
    if (B) {
      const dx = x - ro * 0.75 - 6, dy = y - ro * 0.75 - 6, k = 5.5;
      g.save(); g.shadowColor = B.color; g.shadowBlur = 8;
      g.fillStyle = B.color; g.strokeStyle = 'rgba(5,7,11,0.9)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(dx, dy - k); g.lineTo(dx + k, dy); g.lineTo(dx, dy + k); g.lineTo(dx - k, dy); g.closePath(); g.stroke(); g.fill();
      g.restore();
    }
    // Selection and hover.
    if ((sel?.kind === 'planet' && sel.id === P.id) || (move && move.from === P.id)) {
      g.strokeStyle = '#e6eeff'; g.lineWidth = 1.5;
      const k = 12 + Math.sin(now / 300) * 1.5;
      bracket(x, y, ro + k - 3);
    }
    if (hover?.kind === 'planet' && hover.id === P.id) { g.strokeStyle = 'rgba(230,238,255,0.5)'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, ro + 9, 0, Math.PI * 2); g.stroke(); }
    if (((move?.picking && P.id !== move.from) || (pickFrom() !== null && P.id !== pickFrom())) && hover?.kind === 'planet' && hover.id === P.id) { g.strokeStyle = '#e6eeff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, ro + 11, 0, Math.PI * 2); g.stroke(); }
    // Shipyards: one pip each above the world.
    const ny = countYards(P.yards);
    if (ny) {
      const shown = Math.min(ny, 8), w = 5, gap = 2, x0 = x - (shown * (w + gap) - gap) / 2, yy = y - ro - 10;
      g.fillStyle = '#ffb35c';
      for (let k = 0; k < shown; k++) g.fillRect(x0 + k * (w + gap), yy, w, w);
      if (ny > shown) { g.font = '500 10px "JetBrains Mono", monospace'; g.textAlign = 'left'; g.fillText(`+${ny - shown}`, x0 + shown * (w + gap) + 1, yy + 5); }
    }
    // Ship count.
    const n = shipTotal(P);
    if (n) {
      g.font = '600 11px "JetBrains Mono", monospace'; g.textAlign = 'left';
      label(n >= 10000 ? `${Math.round(n / 1000)}k` : String(n), x + ro + 5, y + 4, P.garrison.some((s) => s.owner !== P.owner) && P.owner !== null ? '#ffcf5c' : '#dbe4f2');
    } else if (P.horrors > 0) { // 8 Dec 2026: horrors holding it, counted in green
      g.font = '600 11px "JetBrains Mono", monospace'; g.textAlign = 'left';
      label(String(P.horrors), x + ro + 5, y + 4, HORROR_WORLD);
    }
    // Name.
    if (showNames || P.owner === ui.me || (sel?.kind === 'planet' && sel.id === P.id)) {
      g.font = `600 ${P.home >= 0 ? 12.5 : 11.5}px "Chakra Petch", sans-serif`; g.textAlign = 'center';
      label(P.name, x, y + ro + (P.home >= 0 ? 20 : 14), P.owner === null ? '#7d8ba1' : '#dbe4f2');
    }
  }

  // Sieges: a pulsing dashed ring and a countdown to the battle.
  for (const sg of world.sieges) {
    const P = world.planets[sg.planet], [x, y] = toScreen(P.x, P.y), ro = outerR(Math.max(3.5, planetR(P) * z));
    const pulse = 0.55 + 0.45 * Math.sin(now / 260);
    g.strokeStyle = hexA('#ffb35c', 0.5 + 0.4 * pulse); g.lineWidth = 2; g.setLineDash([6, 4]);
    g.lineDashOffset = -now / 60;
    g.beginPath(); g.arc(x, y, ro + 22, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
    g.font = '600 11.5px "JetBrains Mono", monospace'; g.textAlign = 'center';
    label(`Battle in ${inText(sg.startsAt - world.clock)}`, x, y - ro - 30, '#ffb35c');
  }

  // Fleets: a chevron in the owner's colour (in flight, or holding round a world), sized by value.
  const FS = fleetSizes();
  // Biggest first, so a small fleet passing a big one is drawn on top and stays visible.
  for (const f of [...world.fleets].sort((a, b) => FS.get(b.id).s - FS.get(a.id).s)) {
    const { x, y, pos, s } = FS.get(f.id);
    g.save(); g.translate(x, y); g.rotate(pos.angle);
    g.fillStyle = colorOf(f.owner); g.strokeStyle = '#05070c'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(s, 0); g.lineTo(-s * 0.7, s * 0.6); g.lineTo(-s * 0.35, 0); g.lineTo(-s * 0.7, -s * 0.6); g.closePath(); g.stroke(); g.fill();
    g.restore();
    if (f.retreat) retreatFlag(x + s * 0.5 + 3, y - s * 0.5 - 1); // 18 Dec 2026 (owner): a small white flag beside a fleet that is retreating (or called home)
    if ((sel?.kind === 'fleet' && sel.id === f.id) || (hover?.kind === 'fleet' && hover.id === f.id)) { g.strokeStyle = '#e6eeff'; g.lineWidth = 1.2; bracket(x, y, s + 6); }
  }
}

/** A small white flag on a pole, its foot at (x, y): drawn upright whichever way the fleet is flying. */
function retreatFlag(x, y) {
  g.save();
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.strokeStyle = '#05070c'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 11); g.stroke(); // the pole's dark edge
  g.fillStyle = '#ffffff'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(x, y - 11.5); g.lineTo(x + 8.5, y - 10.5); g.lineTo(x + 8.5, y - 5); g.lineTo(x, y - 6); g.closePath(); g.stroke(); g.fill(); // the cloth
  g.strokeStyle = '#ffffff'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 11); g.stroke();
  g.restore();
}

function line(x1, y1, x2, y2) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
function bracket(x, y, r) {
  const k = r * 0.45;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    g.beginPath(); g.moveTo(x + sx * r, y + sy * (r - k)); g.lineTo(x + sx * r, y + sy * r); g.lineTo(x + sx * (r - k), y + sy * r); g.stroke();
  }
}
function label(text, x, y, color) {
  g.lineWidth = 3; g.strokeStyle = 'rgba(5,7,12,0.85)'; g.strokeText(text, x, y);
  g.fillStyle = color; g.fillText(text, x, y);
}
/** Route legs: hyperlane legs solid, normal-space legs dashed. `from` (a position) starts mid-leg. */
function drawRoute(legs, pos, color, width) {
  g.strokeStyle = color; g.lineWidth = width;
  const start = pos ? pos.leg : 0;
  for (let k = start; k < legs.length; k++) {
    const L = legs[k], A = world.planets[L.from], B = world.planets[L.to];
    const [x1, y1] = k === start && pos ? toScreen(pos.x, pos.y) : toScreen(A.x, A.y), [x2, y2] = toScreen(B.x, B.y);
    g.setLineDash(L.lane ? [] : [5, 5]);
    line(x1, y1, x2, y2);
  }
  g.setLineDash([]);
}
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ------------------------------------------------------------ picking and input
let hover = null;
function pick(sx, sy) {
  let best = null, bd = Infinity;
  for (const f of world.fleets) {
    const p = fleetWorldPos(f), [x, y] = toScreen(p.x, p.y), d = Math.hypot(x - sx, y - sy);
    const reach = Math.max(11, (fsLast.sizes.get(f.id)?.s ?? 0) * 0.9); // big arrows are easier to hit
    if (d < reach && d < bd) { bd = d; best = { kind: 'fleet', id: f.id }; }
  }
  if (best) return best;
  for (const P of world.planets) {
    const [x, y] = toScreen(P.x, P.y), d = Math.hypot(x - sx, y - sy);
    if (d < Math.max(14, planetR(P) * cam.zoom + 6) && d < bd) { bd = d; best = { kind: 'planet', id: P.id }; }
  }
  return best;
}

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false, id: e.pointerId };
});
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
  if (drag && drag.id === e.pointerId) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > 5) drag.moved = true;
    // With two fingers down the pinch handler below moves the map instead.
    if (drag.moved && touches.size < 2) { cam.x = drag.cx - dx / cam.zoom; cam.y = drag.cy - dy / cam.zoom; canvas.style.cursor = 'grabbing'; }
  }
  if (!world) return;
  hover = drag?.moved ? null : pick(sx, sy);
  if (move?.picking) {
    const to = hover?.kind === 'planet' && hover.id !== move.from ? hover.id : null;
    if (to !== move.hoverTo) { move.hoverTo = to; if (move.to === null || move.picking) setMoveTarget(to, false); }
  }
  showTip(sx, sy);
  if (!drag?.moved) canvas.style.cursor = pickFrom() !== null ? 'crosshair' : hover ? 'pointer' : move?.picking ? 'crosshair' : 'default';
});
canvas.addEventListener('pointerleave', () => { hover = null; $('tip').hidden = true; });
canvas.addEventListener('pointerup', (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const wasDrag = drag.moved;
  drag = null; canvas.style.cursor = 'default';
  if (wasDrag || !world) return;
  const r = canvas.getBoundingClientRect(), hit = pick(e.clientX - r.left, e.clientY - r.top);
  if (exilePick) { exileMapPick(hit); return; }
  if (destPick !== null) {
    const from = destPick;
    // 3.0: picking a world for an admiral's Attack / Defend order (the world he's at counts too).
    if (admPick && hit?.kind === 'planet') { const o = admPick; destPick = null; admPick = null; setAdmOrder(o.aid, { kind: o.kind, to: hit.id }).then(ordersReturn); renderPanel(true); return; }
    if (!hit && admPick) { destPick = null; admPick = null; renderPanel(true); ordersReturn(); return; }
    if (hit?.kind === 'planet' && hit.id !== from) { destPick = null; setDest(from, hit.id); renderPanel(true); return; }
    if (!hit || (hit.kind === 'planet' && hit.id === from)) { destPick = null; renderPanel(true); } // empty space or the world itself: cancel
    return;
  }
  if (move?.picking) {
    if (hit?.kind === 'planet' && hit.id !== move.from) { setMoveTarget(hit.id, true); return; }
    if (!hit) { move.picking = false; setMoveTarget(null, false); renderPanel(true); return; }
  }
  select(hit);
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
// Pinch zoom: two fingers zoom with their spread and move the map with their midpoint. Fixed
// 11 Nov 2026 (owner: zooming made the map disappear): the one-finger drag measured from the
// other finger's position during a pinch, so every step jumped the map by the fingers' spread.
const touches = new Map();
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touches.set(e.pointerId, [e.clientX, e.clientY]); });
canvas.addEventListener('pointermove', (e) => {
  if (!touches.has(e.pointerId)) return;
  const before = [...touches.values()];
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) {
    const after = [...touches.values()];
    const d0 = Math.hypot(before[0][0] - before[1][0], before[0][1] - before[1][1]), d1 = Math.hypot(after[0][0] - after[1][0], after[0][1] - after[1][1]);
    const r = canvas.getBoundingClientRect();
    const m0x = (before[0][0] + before[1][0]) / 2, m0y = (before[0][1] + before[1][1]) / 2;
    const m1x = (after[0][0] + after[1][0]) / 2, m1y = (after[0][1] + after[1][1]) / 2;
    cam.x -= (m1x - m0x) / cam.zoom; cam.y -= (m1y - m0y) / cam.zoom;
    if (d0 > 0) zoomAt(d1 / d0, m1x - r.left, m1y - r.top);
    // Restart the one-finger drag from where its own finger is now, so lifting the other
    // finger carries on smoothly.
    const own = drag && touches.get(drag.id);
    if (own) { drag.moved = true; drag.x = own[0]; drag.y = own[1]; drag.cx = cam.x; drag.cy = cam.y; }
    else if (drag) drag.moved = true;
  }
});
for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, (e) => touches.delete(e.pointerId));

// WASD / arrows pan while held, like the designer.
const keys = new Set();
addEventListener('keydown', (e) => {
  if (arrangeOpen()) return; // the defence arranger has the keys while it's open
  if (e.key === 'Escape' && !$('endcard').hidden) { closeEndCard(); return; }
  if (!$('endcard').hidden) return; // the end card covers the map
  if (e.target.closest?.('input, select, textarea, dialog') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { keys.add(k); if (k.startsWith('arrow')) e.preventDefault(); }
  if (k === 'escape' && exilePick) exileMapPick(null);
  else if (k === 'escape' && destPick !== null) { destPick = null; admPick = null; renderPanel(true); ordersReturn(); }
  else if (k === 'escape' && move) { cancelMove(); }
  else if (k === 'escape' && mapOnly) setMapOnly(false);
  else if (k === 'escape' && sel) select(null);
  if (k === '+' || k === '=') zoomAt(1.25);
  if (k === '-') zoomAt(0.8);
  if (k === 'f') fit();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
let lastKey = 0;
function keyPan(now) {
  const dt = Math.min(0.05, (now - lastKey) / 1000); lastKey = now;
  let dx = 0, dy = 0;
  if (keys.has('a') || keys.has('arrowleft')) dx--;
  if (keys.has('d') || keys.has('arrowright')) dx++;
  if (keys.has('w') || keys.has('arrowup')) dy--;
  if (keys.has('s') || keys.has('arrowdown')) dy++;
  if (!dx && !dy) return;
  const v = (keys.has('shift') ? 1400 : 600) / cam.zoom;
  cam.x += dx * v * dt; cam.y += dy * v * dt;
}
$('zoom-in').addEventListener('click', () => zoomAt(1.4));
$('zoom-out').addEventListener('click', () => zoomAt(1 / 1.4));
$('fit').addEventListener('click', fit);

// Full-screen map (owner, 11 Nov 2026): hides the top bar and side panel so the map fills the
// window, and asks the browser for real full screen where it allows it (computers, Android;
// iPhones don't allow it for pages, so there the map just fills the browser window). Leaving the
// browser's full screen (Esc on a computer) leaves map-only too. The map keeps working: tapping a
// world selects it, and its details are in the panel when you come back.
let mapOnly = false;
function setMapOnly(on) {
  if (on === mapOnly) return;
  mapOnly = on;
  $('app').classList.toggle('map-only', on);
  $('full').setAttribute('aria-pressed', String(on));
  $('full').title = on ? 'Leave full screen (Esc)' : 'Full screen: just the map (Esc to leave)';
  $('full').setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen map');
  const doc = document, el = doc.documentElement;
  const fsNow = doc.fullscreenElement || doc.webkitFullscreenElement;
  try {
    if (on && !fsNow) {
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      const p = req && req.call(el, { navigationUI: 'hide' });
      if (p && p.catch) p.catch(() => {}); // refused (iPhone, some embedded pages): map-only still works
    } else if (!on && fsNow) {
      const p = (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc);
      if (p && p.catch) p.catch(() => {});
    }
  } catch { /* not allowed here: map-only still works */ }
}
$('full').addEventListener('click', () => setMapOnly(!mapOnly));
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(ev, () => { if (!(document.fullscreenElement || document.webkitFullscreenElement)) setMapOnly(false); });
}

function showTip(sx, sy) {
  const tip = $('tip');
  if (!hover || drag?.moved) { tip.hidden = true; return; }
  let html = '';
  if (hover.kind === 'planet') {
    const P = world.planets[hover.id];
    html = `<b>${esc(P.name)}</b>${P.home >= 0 ? ' <span class="tag">spawn</span>' : ''}${P.boon ? `<br>${boonLine(P)} <span class="m">${boonWhat(BOONS[P.boon])}</span>` : ''}<br>${P.owner === null && P.horrors > 0 ? `<span style="color:${HORROR_WORLD}">Held by ${horrorLine(P)}</span>` : who(P.owner)}<br><span class="m">${fmt(worldIncome(world, P))} cr/h${world.citizens ? ` · ${fmt(popOf(world.citizens[P.id]))} citizens` : ''} · ${shipTotal(P)} ships · ${fmt(countYards(P.yards))} shipyard${countYards(P.yards) === 1 ? '' : 's'}</span>`;
    for (const sg of siegeAt(world, P.id)) {
      html += `<br><span class="m" style="color:var(--ember)">Under attack by ${esc(playerName(world, sg.leader))}: battle in ${inText(sg.startsAt - world.clock)}</span>`;
      const SS = siegeSummary(sg);
      html += `<br><span class="m">Here now: ${forceText(SS.n, SS.v)}${SS.players.length > 1 ? `<br>${forceLines(SS)}` : ''}</span>`;
      // Allies who arrived together share the odds of taking it (owner, 25 Nov 2026).
      const tog = (sg.together || []).filter(([, v]) => v > 0);
      if (tog.length > 1) {
        const tot = tog.reduce((a, [, v]) => a + v, 0);
        html += `<br><span class="m">Arrived together: if they win, the world goes by lot (${tog.sort((a, b) => b[1] - a[1]).map(([o, v]) => `${esc(playerName(world, o))} ${Math.round((v / tot) * 100)}%`).join(', ')})</span>`;
      }
    }
    if (move?.picking && move.preview?.ok && move.to === P.id) html += `<br><span class="m">Arrives in ${fmtHours(move.preview.hours)}</span>`;
  } else {
    const f = world.fleets.find((x) => x.id === hover.id);
    if (!f) { tip.hidden = true; return; }
    const holdAt = f.wait != null ? world.planets[f.legs[f.leg].to] : null, sg = holdAt && world.sieges.find((x) => x.id === f.wait);
    const FA = f.adm ? world.admirals?.[f.adm] : null;
    html = `<b>${FA ? `Admiral ${esc(FA.name)}` : 'Fleet'}</b>${FA ? ` <span class="tag">L${FA.level}</span>` : ''} ${f.retreat ? '<span class="tag">retreating</span>' : ''}${holdAt ? '<span class="tag">in a siege</span>' : ''}<br>${who(f.owner)}<br><span class="m">${fleetCount(world, f)} ship${fleetCount(world, f) === 1 ? '' : 's'}${holdAt ? ` at ${esc(holdAt.name)}, battle in ${inText(sg.startsAt - world.clock)}` : ` → ${esc(world.planets[f.to].name)} in ${inText(f.arrive - world.clock)}`}</span>`;
    const stack = fleetsStackedWith(f);
    if (stack.length > 1) { const S = stackSummary(stack); html += `<br><span class="m" style="color:var(--azure)">${stack.length} fleets here · ${forceText(S.n, S.v)} in all</span>${S.each ? `<br><span class="m">${forceLines(S)}</span>` : ''}`; }
    else html += `<br><span class="m">Worth ${fmtCr(fleetWorth(world, f))}</span>`;
    const fs = fsLast.sizes.get(f.id);
    if (fs && world.fleets.length > 1) html += `<br><span class="m">${fs.share >= 0.999 ? 'The most valuable fleet on the map' : `Arrow size: ${Math.max(1, Math.round(fs.share * 100))}% of the most valuable fleet on the map (${fmtCr(fsLast.ref)})`}</span>`;
  }
  tip.innerHTML = html; tip.hidden = false;
  const r = tip.getBoundingClientRect(), mr = canvas.getBoundingClientRect();
  tip.style.left = `${Math.min(mr.width - r.width - 8, sx + 16)}px`;
  tip.style.top = `${Math.min(mr.height - r.height - 8, sy + 16)}px`;
}

// ------------------------------------------------------------ selection and the side panel
function select(hit) {
  sel = hit;
  exilePick = null;
  destPick = null;
  if (move && !(hit?.kind === 'planet' && hit.id === move.from)) move = null;
  if (PHONE.matches) setSheet(!!hit); // phones: a world or fleet brings its panel up, empty space folds it away
  renderPanel(true);
}

// ------------------------------------------------------------ phones (14 Dec 2026)
// Owner: "a lot of my players use mobile to play the game which is possible but its very hard". All of it sits
// behind PHONE / the phone media queries in index.html; a computer never sees any of it.
// 1. The panel under the map folds away: its bar, or a tap on empty space, hides it (the map gets the room);
//    tapping a world or fleet brings it back; Taller gives it three quarters of the screen.
function setSheet(open) {
  const app = $('app');
  if (app.classList.contains('sheet-min') !== open) return sheetLabel();
  app.classList.toggle('sheet-min', !open);
  sheetLabel();
}
function sheetLabel() {
  const open = !$('app').classList.contains('sheet-min');
  $('sheet-toggle').setAttribute('aria-expanded', String(open));
  $('sheet-arrow').textContent = open ? '▼' : '▲';
  let name = 'Your empire and the players';
  if (world && sel?.kind === 'planet' && world.planets[sel.id]) name = world.planets[sel.id].name;
  else if (world && sel?.kind === 'fleet') name = 'Fleet';
  $('sheet-label').textContent = open ? 'Hide' : name;
}
$('sheet-toggle').addEventListener('click', () => setSheet($('app').classList.contains('sheet-min')));
$('sheet-size').addEventListener('click', () => {
  const tall = $('app').classList.toggle('sheet-tall');
  $('sheet-size').textContent = tall ? 'Shorter' : 'Taller';
  $('sheet-size').setAttribute('aria-pressed', String(tall));
});
// 2. Every screen is behind one Menu button: a list of them all, each with what it does (its tooltip).
function setMenu(open) {
  if ($('app').classList.contains('menu-open') === open) return;
  $('app').classList.toggle('menu-open', open);
  $('menu-btn').setAttribute('aria-expanded', String(open));
  $('menu-btn').firstChild.nodeValue = open ? 'Close' : 'Menu';
  if (open) $('topbtns').scrollTop = 0;
}
$('menu-btn').addEventListener('click', () => setMenu(!$('app').classList.contains('menu-open')));
$('topbtns').addEventListener('click', (e) => { if (e.target.closest('button')) setMenu(false); });
addEventListener('pointerdown', (e) => { if ($('app').classList.contains('menu-open') && !e.target.closest('.top')) setMenu(false); }, true);
// The Menu button carries a dot while any screen inside has news, and the connection notes show beside it.
{
  const sync = () => {
    $('menu-badge').hidden = !['notes-badge', 'dip-badge', 'chat-badge', 'combat-badge'].some((id) => !$(id).hidden);
    const st = ['net', 'behind'].map((id) => $(id)).find((e) => !e.hidden);
    $('phone-status').hidden = !st; $('phone-status').textContent = st ? st.textContent : '';
  };
  const mo = new MutationObserver(sync);
  for (const id of ['notes-badge', 'dip-badge', 'chat-badge', 'combat-badge', 'net', 'behind']) mo.observe($(id), { attributes: true, childList: true, characterData: true, subtree: true });
  sync();
}
// 3. A phone can't hover: holding a finger on anything that has a tooltip shows it (shared/holdTip.js).
installHoldTip(document, (el) => !!el.closest('#app.menu-open #topbtns'));

let panelSig = '', panelPress = false; // panelPress: a pointer is down on the panel (see its pointerdown listener)
function renderPanel(force = false) {
  if (!world) return;
  const panel = $('panel');
  // Don't rebuild under the player's fingers while they're typing a number.
  if (!force && panel.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  if (!force && panelPress) return; // a mouse button or finger is down on the panel: a rebuild now would swallow the click
  const sig = panelSignature();
  if (!force && sig === panelSig) return updateLive();
  panelSig = sig;
  if (sel?.kind === 'planet') panel.innerHTML = planetPanel(world.planets[sel.id]);
  else if (sel?.kind === 'fleet' && world.fleets.some((f) => f.id === sel.id)) panel.innerHTML = fleetPanel(world.fleets.find((f) => f.id === sel.id));
  else { sel = null; panel.innerHTML = overviewPanel(); }
  sheetLabel();
  updateLive();
}
// What the panel shows, coarsely: rebuild only when it changes (timers update in place).
function panelSignature() {
  const s = [ui.me, sel?.kind, sel?.id, destPick, move ? `${move.from}>${move.to}:${move.picking}:${move.lanes}:${move.avoid}:${JSON.stringify(move.ships)}` : '', busy];
  s.push(Object.keys(world.research?.p?.[ui.me]?.done || {}).length); // 3.0 research: buttons open as research finishes
  s.push(govOf(world, ui.me), rebelArm, exileArm, exileDst, exilePick?.key, JSON.stringify(world.exiles || [])); // 3.0 governments: purge / incite buttons
  if (sel?.kind === 'planet') {
    const P = world.planets[sel.id];
    const PC = world.citizens?.[P.id];
    s.push(PC ? `${PC.d}:${PC.v}:${Math.floor(popOf(PC))}:${JSON.stringify(world.species)}` : '');
    s.push(P.owner, JSON.stringify(P.garrison), P.yards.map((y) => `${y.id}:${yardN(y)}:${y.sellAt ?? ''}:${y.editAt ?? ''}:${y.design}`).join(), JSON.stringify(Object.values(world.admirals || {}).filter((A) => A.planet === P.id || A.at === P.id)), admPick?.kind, jobsAt(world, P.id).map((j) => j.id).join(), Math.floor(me().credits / 500), nextSaleAt(world, ui.me) > world.clock ? nextSaleAt(world, ui.me) : 0, JSON.stringify(siegeAt(world, P.id).map((x) => x.fleets)), JSON.stringify(world.relations), JSON.stringify(P.myards || []), JSON.stringify(world.routes?.[P.id] || null), (world.trips || []).filter((T) => T.from === P.id).length);
  } else if (sel?.kind === 'fleet') { const f = world.fleets.find((x) => x.id === sel.id), FA = f?.adm ? world.admirals?.[f.adm] : null; s.push(world.fleets.length, f?.wait, f?.leg, admPick?.aid, admPick?.kind, FA ? JSON.stringify([FA.order, FA.recall, FA.why, FA.aim, FA.back, admiralReport(world, FA)?.reason]) : '', f ? fleetsStackedWith(f).map((o) => `${o.id}:${countShips(o.ships)}`).join() : ''); }
  else s.push(world.log.length, Object.keys(world.relations).join(), world.planets.map((p) => p.owner).join(), world.fleets.length, world.planets.reduce((a, p) => a + shipTotal(p), 0));
  return s.join('|');
}
function updateLive() {
  for (const el of document.querySelectorAll('[data-next]')) el.textContent = inText(Number(el.dataset.next) - world.clock);
  for (const el of document.querySelectorAll('[data-arrive]')) el.textContent = inText(Number(el.dataset.arrive) - world.clock);
}

/** An admiral's own ship in a list of ships: its name, marked as the admiral's (the ready-made one's name says so already). */
const flagName = (id) => { const n = world.designs[id]?.name ?? '?'; return `${esc(n)}${/admiral/i.test(n) ? '' : ' <span class="hint">(admiral\'s ship)</span>'}`; };
/**
 * What holds a fleet back (owner, 24 Dec 2026: a player was "confused as to which ship is slowing down his fleet"): a fleet flies at its
 * slowest ship's speed, the admiral's ship (flag) included. { min, ids: the slowest designs, next: the speed without them, or null }.
 */
function slowestOf(ships, flag = null) {
  const ids = [...new Set([...(flag ? [flag] : []), ...Object.keys(ships).filter((d) => ships[d] > 0)])].filter((d) => world.designs[d]);
  if (!ids.length) return null;
  const sp = (d) => world.designs[d].speed ?? 0, min = Math.min(...ids.map(sp)), same = (d) => sp(d) < min + 0.05; // (0.05: the same as shown, to one decimal)
  const rest = ids.filter((d) => !same(d));
  return { min, ids: ids.filter(same), next: rest.length ? Math.min(...rest.map(sp)) : null };
}
/**
 * A fleet's speed on the ships' own scale (f.speed is ships' speed × TRAVEL_SCALE). A retreat through normal space keeps a boosted number in
 * f.speed (retreatPlan): the ships' speed is shown. An admiral who levelled up in the battle it just left may have a new ship since it set off.
 */
function fleetSpeedText(f, slow) {
  const now = f.speed / TRAVEL_SCALE;
  if (!slow) return now.toFixed(1);
  if (f.legs.some((l) => !l.lane) || Math.abs(now - slow.min) < 0.05) return slow.min.toFixed(1);
  return `${now.toFixed(1)} <span class="hint">(until it arrives: it set off before its ships changed; then ${slow.min.toFixed(1)})</span>`;
}
/** The "Slowest ship" line of a fleet's details, or '' for a fleet of one design. */
function slowestRow(ships, flag = null) {
  const S = slowestOf(ships, flag);
  if (!S || (S.next === null && S.ids.length < 2)) return '';
  if (S.next === null) return `<dt>Slowest ship</dt><dd>none: every ship flies at ${S.min.toFixed(1)}</dd>`;
  const names = S.ids.map((d) => (d === flag ? flagName(d) : esc(world.designs[d].name)));
  const shown = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  return `<dt>Slowest ship${names.length > 1 ? 's' : ''}</dt><dd>${shown}: <b>${S.min.toFixed(1)}</b> <span class="hint">(the whole fleet flies at this speed; without ${names.length > 1 ? 'them' : 'it'}: ${S.next.toFixed(1)})</span></dd>`;
}
const admiralsAt = (P) => Object.values(world.admirals || {}).filter((A) => A.active && A.at === P.id);
function garrisonTable(P) {
  const byOwner = new Map();
  for (const s of P.garrison) {
    if (!byOwner.has(s.owner)) byOwner.set(s.owner, []);
    // 2.0: one row per design, even when groups of it have different orders.
    const list = byOwner.get(s.owner), same = list.find((x) => x.design === s.design);
    if (same) same.n += s.n; else list.push({ ...s });
  }
  // Admirals parked here: their own ships fight for the world too (owner, 16 Dec 2026).
  for (const A of admiralsAt(P)) { if (!byOwner.has(A.owner)) byOwner.set(A.owner, []); byOwner.get(A.owner).unshift({ owner: A.owner, design: A.ship, n: 1, flag: true }); }
  if (!byOwner.size) return '<p class="hint">No ships here.</p>';
  let html = '';
  for (const [owner, list] of byOwner) {
    // Ships and defences counted separately (owner, Nov 2026), each at its full block price.
    const sum = (fixed, f) => list.reduce((a, s) => a + (!!world.designs[s.design].fixed === fixed ? f(s) : 0), 0);
    const nShip = sum(false, (s) => s.n), nDef = sum(true, (s) => s.n);
    const vShip = sum(false, (s) => s.n * worthOf(world, s.design)), vDef = sum(true, (s) => s.n * worthOf(world, s.design));
    const parts = [];
    if (nShip) parts.push(`${fmt(nShip)} ship${nShip === 1 ? '' : 's'}: <b>${fmt(vShip)} cr</b>`);
    if (nDef) parts.push(`<span title="Defences count at their full block price, not the 1/5 they cost to build">${fmt(nDef)} defence${nDef === 1 ? '' : 's'}: <b>${fmt(vDef)} cr</b></span>`);
    if (nShip && nDef) parts.push(`total ${fmt(vShip + vDef)} cr`);
    html += `<table><thead><tr><th>${who(owner)}${owner !== P.owner && P.owner !== null ? ' <span class="tag">guest</span>' : ''}</th><th>Ships</th><th>Speed</th></tr></thead><tbody>`;
    html += list.map((s) => { const d = world.designs[s.design]; return `<tr><td title="${esc(d.cls)} · worth ${fmt(worthOf(world, s.design))} cr each${d.fixed ? ` (built for ${fmt(d.cost)} cr)` : ''}">${s.flag ? flagName(s.design) : esc(d.name)}</td><td>${fmt(s.n)}</td><td>${d.fixed ? '<span title="A defence: never moves or leaves this world">defence</span>' : d.speed < MIN_FLEET_SPEED ? 'fixed' : d.speed.toFixed(1)}</td></tr>`; }).join('');
    html += `</tbody></table><p class="hint" style="margin:2px 0 10px">${parts.join(' · ')}</p>`;
  }
  return html;
}

/** Defences at a world (all of them, or one player's). */
const defenseCount = (P, owner) => P.garrison.reduce((s, g) => s + (world.designs[g.design]?.fixed && (owner === undefined || g.owner === owner) ? g.n : 0), 0);

// World panel sections (owner, 12 Dec 2026: "there is a lot of information on planets now, can each part be better
// separated so i can tell shipyards from defences and from citizens and trade etc"): each part is its own box with its own
// colour (index.html .psec), shipyards still first.
// Every heading in the planet panel folds, closed until opened (owner, 13 Dec 2026: "make all the planet menu's collapsible
// and start collapsed, like shipyards, defences, admiral, ships here etc"). Each <h2> in a section becomes a fold button
// (any buttons after its title, e.g. Build, stay in the header); what's open is remembered in ui.folds by heading.
function psec(kind, inner) {
  if (!inner) return '';
  const parts = inner.split(/(?=<h2[ >])/);
  const out = parts.map((chunk) => {
    const m = /^<h2([^>]*)>([\s\S]*?)<\/h2>/.exec(chunk);
    if (!m) return chunk;
    const cut = m[2].search(/<button[ >]/), title = cut < 0 ? m[2] : m[2].slice(0, cut), rest = cut < 0 ? '' : m[2].slice(cut);
    const key = `${kind}:${title.replace(/<[^>]*>/g, '').split(/[(·]/)[0].toLowerCase().replace(/[^a-z ]/g, '').split(' ').map((w) => w.replace(/s$/, '')).join('')}`; // 'Admirals here (2)' = 'Admiral here'
    const open = !!ui.folds?.[key];
    return `<h2${m[1]}${open ? '' : ' class="shut"'}><button class="fold" data-act="fold" data-key="${key}" aria-expanded="${open}">${open ? '▾' : '▸'} ${title.trim()}</button>${rest}</h2>${open ? chunk.slice(m[0].length) : ''}`;
  });
  return `<section class="psec ps-${kind}">${out.join('')}</section>`;
}

function planetPanel(P) {
  const mine = P.owner === ui.me, friendly = allied(world, P.owner, ui.me);
  const myShips = shipsAt(P, ui.me), haveShips = Object.keys(myShips).some((d) => !world.designs[d].fixed); // defences can't move
  const lanes = world.lanes.filter(([a, b]) => a === P.id || b === P.id).length;
  let html = `<h1><span class="swatch" style="background:${worldColor(P)}"></span>${esc(P.name)}${mine ? ` <button class="small" data-act="rename-planet" title="Rename this world (only worlds you hold)" style="vertical-align:middle">Rename</button>` : ''}</h1>
    <div class="sub">${P.owner === null && P.horrors > 0 ? `<span style="color:${HORROR_WORLD}">Interdimensional horrors</span>` : who(P.owner)}${P.home >= 0 ? ` <span class="tag" title="Spawn point">${esc(playerName(world, P.home))}'s home</span>` : ''}${friendly && !mine ? ' <span class="tag">ally</span>' : ''}</div>
    <dl class="kv">
      <dt>Income</dt><dd${world.citizens ? ' title="What its citizens pay whoever holds it. Each player\'s own citizens also pay that player royalties, wherever they live."' : ''}>${fmt(worldIncome(world, P))} cr/h${world.citizens ? ' tax' : ''}</dd>
      <dt>Hyperlanes</dt><dd>${lanes}</dd>
      ${BOONS[P.boon] ? `<dt>Strategic</dt><dd title="${esc(BOONS[P.boon].blurb)}">${boonLine(P)}<br><span class="hint">An admiral raised here (with the first shipyard) gets ${boonWhat(BOONS[P.boon])}, for good, on top of their level.</span></dd>` : ''}
      ${defenseCount(P) ? `<dt>Defences</dt><dd>${fmt(defenseCount(P))}</dd>` : ''}
      ${(() => { // 2.0: when the next fleet leaves and where it would go now
        const nf = world.auto && friendly && !world.admirals ? nextFleetOf(P) : null;
        if (!nf) return '';
        const where = nf.hop === null ? 'nowhere to go yet' : `→ ${esc(world.planets[nf.hop].name)}${nf.target !== nf.hop ? ` (for ${esc(world.planets[nf.target].name)})` : ''}`;
        return `<dt>Next fleet</dt><dd>${fmt(nf.n)} ships in <span data-arrive="${nf.at}"></span> ${where}</dd>`;
      })()}
      ${(() => { // 2.0 turn-taking: who can't attack whom from here until attacked back
        if (!world.auto || !world.locks?.length || P.owner === null) return '';
        const name = (id) => esc(world.planets[id].name);
        // Each with a countdown: a lock runs out after LOCK_HOURS (2 Dec 2026) if nobody strikes back first.
        const on = world.locks.filter((l) => !(l.until <= world.clock));
        const item = (id, l) => `${name(id)}${l.until != null ? ` <span class="hint">(up to <span data-arrive="${l.until}"></span> more)</span>` : ''}`;
        const out = on.filter((l) => l.from === P.id && l.by === P.owner).map((l) => item(l.to, l));
        const safe = on.filter((l) => l.to === P.id && l.def === P.owner).map((l) => item(l.from, l));
        let h = '';
        if (out.length) h += `<dt>Can't attack</dt><dd title="It was beaten off there. It can attack again once that world attacks it, when either world changes hands, or after ${LOCK_HOURS} hours, whichever comes first.">${out.join(', ')} <span class="hint">· sooner if attacked from there</span></dd>`;
        if (safe.length) h += `<dt>Safe from</dt><dd title="It beat off an attack from there. That world can't attack it again until this world attacks it, either world changes hands, or ${LOCK_HOURS} hours pass, whichever comes first.">${safe.join(', ')} <span class="hint">· less if it attacks there</span></dd>`;
        return h;
      })()}
    </dl>`;
  // Shipyards first (owner, 11 Dec 2026: "the game was designed to be played by someone with zero time who could log in
  // once a day and build some shipyards the planets menu is cluttered and shipyards being the most important should be at
  // the top"): right under the world's facts; then any battle here, ships, admirals, defences, citizens and trade.
  // Folds like every section (psec); the Build button stays in the header either way.
  let part = '';
  if (mine || P.yards.length) {
    part += `<h2>Shipyards (${fmt(countYards(P.yards))}${P.yards.length ? ` · ${fmtCr(yardListValue(P))}` : ''})${mine ? `<button class="small go" data-act="yard" ${busy || me().eliminated ? 'disabled' : ''}>Build</button>` : ''}</h2>`;
    {
      if (!P.yards.length) part += `<p class="hint">None yet. A shipyard builds ${SHIPS_PER_BUILD} ships of its design every ${SHIPYARD_INTERVAL_MIN} min, for free, forever. All the shipyards on a world build at the same moment.${world.admirals ? ' Your first shipyard here brings this world an admiral to lead its ships.' : ''}</p>`;
      if (mine && P.yards.length) part += `<p class="hint"><b>Edit</b> changes a shipyard to any other design, as often as you like (<b>Edit all</b> changes every one of a design at once): you pay the difference if the new one is dearer, and get nothing back if it's cheaper. It stops building for ${fmtHours(EDIT_HOURS)} while it's changed.</p>`;
      // Shipyards of one design share a box that folds (owner, 14 Dec 2026: "sometimes I've built like 80 of one
      // shipyard can you make shipyards of the same design a collapsible box too and add an edit all button"):
      // folded it's one line with Edit all; opened it lists each one with its own Edit. Starts folded (remembered).
      const yardRow = (y) => {
        const d = world.designs[y.design], selling = y.sellAt != null, editing = y.editAt != null;
        const job = editing ? jobsAt(world, P.id, 'edit').find((j) => j.yard === y.id) : null;
        const sellBtn = !mine ? ''
          : selling ? `<button class="small" data-act="unsell" data-yard="${y.id}" ${busy ? 'disabled' : ''} title="Call off the sale (started before version 3): the shipyard starts building again">Keep it</button>`
          : `<button class="small" data-act="edit-yard" data-yard="${y.id}" ${busy || editing ? 'disabled' : ''} title="Change ${yardN(y) > 1 ? 'one of these shipyards' : 'this shipyard'} to another design: pay the difference if it's dearer, nothing back if it's cheaper. Takes ${fmtHours(EDIT_HOURS)}.">Edit${yardN(y) > 1 ? ' one' : ''}</button>`;
        const status = selling ? `<span class="selling">selling: +${fmt(sellValue(y))} cr in <span data-arrive="${y.sellAt}"></span></span>`
          : editing ? `<span class="selling">changing to ${esc(world.designs[job?.design]?.name ?? '?')}: ready in <span data-arrive="${y.editAt}"></span></span>`
          : `next in <span data-next="${y.next}"></span>`;
        return `<div class="yard${selling || editing ? ' sold' : ''}"><b>${esc(d.name)}${yardN(y) > 1 ? ` ×${fmt(yardN(y))}` : ''}</b>${mine && d.owner === ui.me ? `<button class="small" data-act="rename" data-design="${esc(y.design)}" ${busy ? 'disabled' : ''} title="Rename this ship design (everywhere it appears)">Rename</button>` : ''}${sellBtn}
        <span>${esc(d.cls)} · ${status} · ${fmt(y.built)} built${mine ? ` · paid ${fmt(y.paid)}` : ''}</span></div>`;
      };
      const groups = new Map();
      for (const y of P.yards) { if (!groups.has(y.design)) groups.set(y.design, []); groups.get(y.design).push(y); }
      for (const [did, Y] of groups) {
        const nY = countYards(Y);
        if (nY === 1) { part += yardRow(Y[0]); continue; }
        const d = world.designs[did], key = `yg:${P.id}:${did}`, open = !!ui.folds?.[key];
        const free = Y.filter((y) => y.editAt == null && y.sellAt == null), nFree = countYards(free), changing = nY - nFree;
        const nextAt = free.length ? free.reduce((a, y) => Math.min(a, y.next), Infinity) : null;
        const built = Y.reduce((a, y) => a + y.built, 0), paid = Y.reduce((a, y) => a + y.paid, 0);
        const all = mine ? `<button class="small" data-act="edit-all" data-design="${esc(did)}" ${busy || !free.length ? 'disabled' : ''} title="Change all ${fmt(nFree)} of these shipyards to another design at once: pay the difference for each if it's dearer, nothing back if it's cheaper. Takes ${fmtHours(EDIT_HOURS)}.">Edit all</button>` : '';
        part += `<div class="ygroup${open ? ' open' : ''}"><div class="yard"><b><button class="fold" data-act="fold" data-key="${key}" aria-expanded="${open}">${open ? '▾' : '▸'} ${esc(d.name)} ×${fmt(nY)}</button></b>${mine && d.owner === ui.me ? `<button class="small" data-act="rename" data-design="${esc(did)}" ${busy ? 'disabled' : ''} title="Rename this ship design (everywhere it appears)">Rename</button>` : ''}${all}
        <span>${esc(d.cls)} · ${nextAt != null ? `next in <span data-next="${nextAt}"></span>` : 'all changing'}${changing ? ` · <span class="selling">${fmt(changing)} changing</span>` : ''} · ${fmt(built)} built${mine ? ` · paid ${fmt(paid)}` : ''}</span></div>${open ? `<div class="ylist">${Y.map(yardRow).join('')}</div>` : ''}</div>`;
      }
    }
  }
  html += psec('yards', part);
  if (mine && !me().eliminated) html += psec('auto', autoPanel(P)); // auto build (22 Dec 2026): right under the shipyards it builds

  // Siege: everyone at the world, and whether they'll fight when the battle starts (free-for-all:
  // each player fights the players they're at war with; anyone with no enemy here sits it out).
  for (const sg of siegeAt(world, P.id)) {
    const parties = siegeParties(world, sg);
    const role = (q) => (!q.enemy ? 'no enemies here: sits out unless one arrives'
      : (P.owner === null ? q.owner === null : q.owner === P.owner || allied(world, q.owner, P.owner)) ? 'defending' : 'attacking');
    const SS = siegeSummary(sg), valOf = (o) => SS.players.find((p) => p.owner === o)?.v ?? 0;
    const rows = parties.map((q) => (q.owner === null && q.horrors && !q.stacks.length ? `<span style="color:${HORROR_WORLD}">${horrorLine(P)}</span> <span class="hint">· defending</span>` : `${q.owner === null ? 'Militia' : who(q.owner)} ${forceText(q.ships, valOf(q.owner))} <span class="hint">· ${role(q)}</span>`)).join('<br>')
      + SS.alliances.map((g) => `<br><b>Alliance</b> ${g.owners.map(nameOf).join(' + ')}: ${forceText(g.n, g.v)}`).join('')
      + (parties.length > 1 ? `<br><span class="hint">Everyone here: ${forceText(SS.n, SS.v)}</span>` : '');
    const mine = parties.find((q) => q.owner === ui.me);
    const foes = mine ? parties.filter((q) => q.owner !== ui.me && hostile(world, q.owner, ui.me)).map((q) => (q.owner === null ? 'militia' : esc(playerName(world, q.owner)))) : [];
    html += psec('battle', `<h2>Battle here · in <span data-arrive="${sg.startsAt}"></span></h2><div class="route siege"><b>Battle in <span data-arrive="${sg.startsAt}"></span></b><br>${rows}<br>
      <span class="hint">${mine ? (foes.length ? `You'll fight ${foes.join(', ')}. ` : 'Nobody here is your enemy right now. ') : ''}Everyone here fights everyone they're at war with, in one battle. Ships sent here before then join in${allied(world, P.owner, ui.me) ? ', and shipyards here keep building' : ''}.</span></div>`);
  }

  // Ships, and moving them.
  const shipsHere = P.garrison.reduce((a, g) => a + (g.n > 0 ? g.n : 0), 0) + admiralsAt(P).length;
  part = `<h2>Ships here (${fmt(shipsHere)})</h2>${garrisonTable(P)}`;
  if (P.horrors > 0) part += `<p class="hint" style="color:${HORROR_WORLD}"><b>Held by ${horrorLine(P)}.</b> They took this world when they beat every fleet that fought here. Each is worth about ${fmt(HORROR.worth)} cr of warships; they never leave or attack other worlds, and anyone who kills every one of them takes the world.</p>`;
  if (world.admirals) {
    // 3.0: ships fly with their world's admiral (the Admiral section below says where he is and what he'll do).
    const leaders = [...new Set(P.garrison.filter((g) => g.owner === ui.me && g.n > 0 && g.adm).map((g) => g.adm))].map((id) => world.admirals[id]).filter(Boolean);
    if (leaders.length) part += `<p class="hint">${leaders.map((A) => `Your ${A.at === P.id ? 'ships with' : 'ships here wait for'} <b>Admiral ${esc(A.name)}</b>${A.at === P.id ? '' : ` (${A.planet === P.id ? 'they were built here and leave with the admiral when the admiral comes back' : 'of ' + esc(world.planets[A.planet].name)})`}.`).join(' ')}</p>`;
  } else if (world.auto) {
    // 2.0: nobody moves ships. Say what yours here will do.
    if (haveShips && friendly) {
      const why = new Set();
      for (const g of P.garrison) {
        if (g.owner !== ui.me || g.n <= 0 || world.designs[g.design].fixed) continue;
        why.add(holdReason(world, P, ui.me, { [g.design]: g.n }, g.goal === undefined ? (P.dest?.to ?? null) : g.goal));
      }
      const say = { held: '<b>A siege is under way here</b> with your enemies in it: your ships can\'t leave until its battle is over.', pinned: '<b>An enemy fleet is on its way here</b>, so your ships stay to defend this world.', siege: 'Some of your ships are <b>waiting</b>: the battle where they\'d go next starts before they could get there, so they stay until it\'s over.', nothing: 'There\'s no enemy left for some of your ships to go for.', null: 'Your ships here leave by themselves.' };
      part += `<p class="hint">${[...why].map((r) => say[r]).join(' ')}</p>`;
    }
  } else if (haveShips && !me().eliminated) {
    if (!move || move.from !== P.id) part += `<div class="row"><button class="go" data-act="move" ${busy ? 'disabled' : ''}>Move ships…</button></div>`;
    else part += movePanel(P, myShips);
  }
  if (!friendly && !haveShips) part += `<p class="hint">${P.owner === null ? (P.horrors > 0 ? 'Unclaimed: held by interdimensional horrors.' : 'Unclaimed: held by militia.') : 'Enemy world.'} ${world.admirals ? 'Your admirals choose their own targets; to aim one here, select the admiral\'s world and order an attack on this one.' : world.auto ? 'Your fleets attack the nearest enemy worlds by themselves; to aim them here, make it a destination for your worlds (below).' : 'Send a fleet here and win the battle to take it:'} Winning it destroys every shipyard on it and its income becomes yours.</p>`;
  html += psec('ships', part);
  if (world.admirals) html += psec('admirals', admiralPanel(P) + visitingAdmirals(P)); // 3.0: the admiral right under the ships he leads; others parked here (10 Dec 2026)
  if (mine) {
    part = '';
    const n = defenseCount(P, ui.me);
    part += `<h2>Defences (${fmt(n)})<button class="small go" data-act="defend" ${busy || me().eliminated ? 'disabled' : ''}>Build</button></h2>`;
    for (const j of jobsAt(world, P.id, 'defence')) {
      part += `<div class="yard building"><b>${fmt(j.count)} × ${esc(world.designs[j.design].name)}</b><span>under construction · ready in <span data-arrive="${j.done}"></span></span></div>`;
    }
    const lay = P.owner === ui.me ? layoutAt(world, P.id) : null;
    const bps = world.blueprints?.[ui.me]?.length || 0;
    if (n || lay || bps) {
      const placed = lay ? Math.min(n, lay.spots.length) : 0;
      part += `<div class="row"><button class="small go" data-act="arrange" ${busy ? 'disabled' : ''} title="Place and turn each defence here, to build your own fortress, or load one of your blueprints">Arrange defences…</button></div>`;
      part += `<p class="hint">${lay ? `<b>Arranged by you:</b> ${fmt(placed)} of ${fmt(n)} stand where you put them${n > placed ? `; ${fmt(n - placed)} more stand in rows facing the attackers` : ''}${lay.spots.length > n ? `; ${fmt(lay.spots.length - n)} empty spot${lay.spots.length - n === 1 ? '' : 's'} wait for new defences of their design` : ''}.` : n ? 'Laid out automatically in rows facing each attacker. Arrange them to build your own fortress.' : 'No defences here yet. Load one of your blueprints to lay one out and build what it needs.'}</p>`;
    }
    part += `<p class="hint">${n ? 'Listed with the ships above. ' : ''}Defences cost ${Math.round(DEFENSE_PRICE_SHARE * 100)}% of their blocks' price and are <b>${defenceReadyText(fmtHours)}</b>, quick enough to build when an attack is coming. They never move and fight for this world. When one is destroyed it's gone, and they're all lost (finished or not) if the world falls.</p>`;
    html += psec('defences', part);
  }
  html += psec('citizens', citizensPanel(P, mine));
  html += psec('trade', tradePanel(P, mine));
  if (!world.admirals) html += psec('orders', world.auto ? destPanel(P, mine) : rallyPanel(P, mine, friendly));
  return html;
}

// 3.0 trade (owner, 7 Dec 2026): what this world makes and wants; on your worlds its merchant shipyards and trade route.
const TIER_NAME = { common: 'common', uncommon: 'uncommon', rare: 'rare' };
function resChip(key, extra = '') {
  const R = RESOURCE[key];
  if (!R) return '';
  return `<span class="res-chip ${R.tier}${extra}" title="${esc(R.name)}: ${TIER_NAME[R.tier]}, worth +${fmt(resourceValue(key))} cr a cargo hold for each world on a route that wants it">${esc(R.name)}</span>`;
}
/** Why Build merchant shipyard is greyed out on your world P, or '' (owner, 13 Dec 2026: greyed until the world has a trade route, saying why on hover). */
function mbuildWhy(P) {
  if (!hasTech(world, ui.me, 'merchant')) return 'Not researched yet: research Merchant shipyards first (Research button).';
  if (!world.routes?.[P.id]) return `Create a trade route for ${P.name} first (Create a route on the trade map…): merchant ships need a route to sail.`;
  return '';
}
function tradePanel(P, mine) {
  if (!tradeOn(world)) return '';
  const g = goodsAt(world, P.id), Y = P.myards || [];
  const mWhy = mine ? mbuildWhy(P) : '';
  let html = `<h2>Trade${mine ? `<button class="small go" data-act="mbuild" ${busy || me().eliminated ? 'disabled' : ''} ${mWhy ? 'aria-disabled="true"' : ''} title="${mWhy ? `${esc(mWhy)} ` : ''}A merchant shipyard (${MERCHANT_YARD_MULT}× its ship's price) makes ${MERCHANT_SHIPS === 1 ? 'a merchant ship' : `${MERCHANT_SHIPS} merchant ships`} every ${MERCHANT_INTERVAL_MIN} min that sail this world's trade route; armed ones fight off pirates">Build merchant shipyard</button>` : ''}</h2>`;
  html += `<dl class="kv"><dt>Makes</dt><dd>${g.m.map((k) => resChip(k)).join(' ') || '—'}</dd><dt>Wants</dt><dd>${g.w.map((k) => resChip(k)).join(' ') || '—'}</dd></dl>`;
  if (mine) {
    // 20 Dec 2026 (owner: "make merchant shipyards be grouped together and edited together the same as shipyards can"): merchant
    // shipyards of one design share a box that folds, with Edit all; opened it lists each one with its own Edit. Starts folded (remembered).
    const off = busy || me().eliminated;
    const shipTxt = (d) => `merchant · ${fmt(d?.cargo || 0)} cargo hold${d?.cargo === 1 ? '' : 's'}${d?.clones ? ` · ${fmt(d.clones)} cloning vat${d.clones === 1 ? '' : 's'}` : ''} a ship`;
    const myardRow = (y) => { const d = world.designs[y.design]; return `<div class="yard"><b>${esc(d?.name ?? '?')}${yardN(y) > 1 ? ` ×${fmt(yardN(y))}` : ''}</b><button class="small" data-act="edit-myard" data-yard="${y.id}" ${off ? 'disabled' : ''} title="Change ${yardN(y) > 1 ? 'one of these merchant shipyards' : 'this merchant shipyard'} to another merchant ship: pay the difference if it's dearer, nothing back if it's cheaper. The next merchants to set off are the new ship.">Edit${yardN(y) > 1 ? ' one' : ''}</button><span>${shipTxt(d)} · ${fmt(y.built)} sailed · paid ${fmt(y.paid)}</span></div>`; };
    const mgroups = new Map();
    for (const y of Y) { if (!mgroups.has(y.design)) mgroups.set(y.design, []); mgroups.get(y.design).push(y); }
    for (const [did, G] of mgroups) {
      const nG = countYards(G);
      if (nG === 1) { html += myardRow(G[0]); continue; }
      const d = world.designs[did], key = `myg:${P.id}:${did}`, open = !!ui.folds?.[key];
      const built = G.reduce((a, y) => a + y.built, 0), paid = G.reduce((a, y) => a + y.paid, 0);
      html += `<div class="ygroup${open ? ' open' : ''}"><div class="yard"><b><button class="fold" data-act="fold" data-key="${key}" aria-expanded="${open}">${open ? '▾' : '▸'} ${esc(d?.name ?? '?')} ×${fmt(nG)}</button></b><button class="small" data-act="medit-all" data-design="${esc(did)}" ${off ? 'disabled' : ''} title="Change all ${fmt(nG)} of these merchant shipyards to another merchant ship at once: pay the difference for each if it's dearer, nothing back if it's cheaper. The next merchants to set off are the new ship.">Edit all</button><span>${shipTxt(d)} · ${fmt(built)} sailed · paid ${fmt(paid)}</span></div>${open ? `<div class="ylist">${G.map(myardRow).join('')}</div>` : ''}</div>`;
    }
    const R = world.routes?.[P.id], q = R ? quoteTrip(world, ui.me, P.id) : null, out = (world.trips || []).filter((T) => T.from === P.id);
    if (R) {
      html += `<p class="hint"><b>Route:</b> ${R.stops.map((id) => esc(world.planets[id].name)).join(' → ')} and back.</p>`;
      if (q?.ok) html += `<p class="hint">${Y.length ? `Every ${MERCHANT_INTERVAL_MIN} min ${fmt(q.ships)} ships set off (next in <span data-arrive="${P.mnext}"></span>), take ${fmtHours(q.hours)} there and back and bring <b>${fmt(q.net)} cr</b>${q.tolls.length ? ` (other players earn ${fmt(q.tolls.reduce((a, [, c]) => a + c, 0))} cr of tolls on top)` : ''}${q.clones ? ` and ${fmt(q.clones)} of your citizens at each world` : ''}.` : 'Build a merchant shipyard here to start trading on it.'}${q.blocked ? ` <b>Blocked part way:</b> they only sail as far as ${esc(world.planets[q.stops[q.stops.length - 1]].name)} now.` : ''}</p>`;
      else if (q) html += `<p class="hint"><b>${esc(q.error)}</b> No merchants sail until the route is open again.</p>`;
    } else html += `<p class="hint">${Y.length ? '<b>No trade route yet:</b> plan one on the trade map, or the merchant ships stay in port.' : `Merchant ships carry cargo along a trade route you choose and come back with credits. Routes through a world that makes a resource and one that wants it earn far more.`}</p>`;
    if (out.length) html += `<p class="hint">${out.length} trip${out.length === 1 ? '' : 's'} out: the next one is back in <span data-arrive="${Math.min(...out.map((T) => T.back))}"></span>.</p>`;
    html += `<div class="row"><button class="small go" data-act="trade-map" ${busy ? 'disabled' : ''}>${R ? 'Change route on the trade map…' : 'Create a route on the trade map…'}</button></div>`;
  } else if (P.owner !== null && P.myards?.length && piratesOn(world) && !me().eliminated) html += `<p class="hint">${esc(playerName(world, P.owner))} has ${fmt(countYards(P.myards))} merchant shipyard${countYards(P.myards) === 1 ? '' : 's'} here: their merchants set off next in <span data-arrive="${P.mnext}"></span>.</p><div class="row"><button class="small" data-act="pirates" data-planet="${P.id}">Send pirates after them…</button></div>`;
  if (!mine && P.owner !== null && mayTradeAt(world, ui.me, P.id)) html += `<p class="hint">Your merchants may call here (${P.owner === ui.me ? 'yours' : allied(world, P.owner, ui.me) ? 'an ally' : 'a trading partner'}); ${esc(playerName(world, P.owner))} earns a toll worth ${Math.round(TOLL_SHARE * 100)}% of each trip's profit, paid on top (it costs you nothing).</p>`;
  return html;
}

// How many domes / vats to build (owner, 16 Dec 2026: "players can choose how many biosphere domes and/or cloning vats they
// build"): a number box and one Build button each. Kept here so a panel rebuild doesn't lose it; back to 1 on another world.
let buyN = { planet: -1, dome: 1, vat: 1 };
const buyCount = (kind, planetId) => (buyN.planet === planetId ? buyN[kind] : 1);
/** What the Build button says and whether it can be pressed, for `n` of `kind`. */
function buyQuote(kind, n) {
  const free = kind === 'vat' ? Math.min(n, me().freeVats || 0) : 0; // vats robbed from merchants (as in buyBuildings)
  const price = (n - free) * (kind === 'dome' ? DOME_PRICE : VAT_PRICE);
  const tech = hasTech(world, ui.me, kind === 'dome' ? 'dome' : 'vats');
  return {
    text: `Build ${fmt(n)} · ${free ? `${fmt(free)} free${price ? ` + ${fmt(price)} cr` : ''}` : `${fmt(price)} cr`}`,
    off: !!busy || !tech || me().credits < price, short: tech && me().credits < price, tech,
  };
}
function buyRow(kind, planetId) {
  const n = buyCount(kind, planetId), q = buyQuote(kind, n), dome = kind === 'dome', name = dome ? 'Biosphere domes' : 'Cloning vats';
  const each = dome ? `${fmt(DOME_PRICE)} cr each` : `${fmt(VAT_PRICE)} cr each${me().freeVats ? `, ${fmt(me().freeVats)} free` : ''}`;
  const tip = `${q.tech ? '' : `Not researched yet: research ${name} first (Research button). `}${dome
    ? `Each makes the air, water and food for ${DOME_CAPACITY} more citizens. Pays for itself in about ${BUILDING_PAYBACK_HOURS} h when it fills with your own species.`
    : `Each makes ${VAT_RATE} of your own species an hour while there is empty housing. Pays for itself in about ${BUILDING_PAYBACK_HOURS} h. Destroyed if the world is taken.`}`;
  return `<div class="buy-row" title="${tip}"><span><b>${name}</b> <span class="hint">· ${each}</span></span><input type="number" inputmode="numeric" min="1" max="${MAX_BUILDING_ORDER}" step="1" value="${n}" data-buyn="${kind}" aria-label="How many ${name.toLowerCase()} to build" ${q.tech ? '' : 'disabled'}><button class="small go" data-act="buy" data-kind="${kind}" data-n="${n}" ${q.off ? 'disabled' : ''}>${q.text}</button><span class="why" ${q.short ? '' : 'hidden'}>Not enough credits</span></div>`;
}

/** A world's housing and growth right now (citizens an hour, vats included): the world panel and the Population list. */
function popNow(P, C) {
  const tot = popOf(C), house = housingOf(C), room = Math.max(0, house - tot);
  const gRate = growthOf(world, P.owner);
  // 3.0 Liberation Front (11 Dec 2026): its species is born twice as fast (vats and its share of the growth).
  const libs = Object.keys(C.p).map((k) => world.species[k]?.owner ?? null).filter((o) => o !== null && birthMult(world, o) > 1);
  const vatMake = (P.owner !== null ? Math.min(room, C.v * VAT_RATE) : 0) * (P.owner !== null ? birthMult(world, P.owner) : 1);
  const grow = Math.min(room, vatMake + (tot > 0 ? 1 : 0) * Math.max(0, room - vatMake) * gRate * (libs.length ? (Object.entries(C.p).reduce((a, [k, n]) => a + n * birthMult(world, world.species[k]?.owner ?? null), 0) / Math.max(1, tot)) : 1));
  return { tot, house, room, gRate, libs, vatMake, grow };
}

// 3.0 citizens (owner, 7 Dec 2026): who lives here, housing and growth, and (your own worlds) domes and cloning vats.
function citizensPanel(P, mine) {
  const C = world.citizens?.[P.id];
  if (!C) return '';
  const { tot, house, room, gRate, libs, grow } = popNow(P, C);
  const domeMs = AUTO_DOME_HOURS * HOUR_MS, nextDome = (Math.floor(world.clock / domeMs) + 1) * domeMs;
  const list = speciesAt(world, P.id);
  let html = `<h2>Citizens (${fmt(tot)})</h2>`;
  html += `<div class="species-rows">${list.map((sp) => {
    const owner = sp.owner === null ? '<span class="hint">natives: pay no royalties</span>' : `${who(sp.owner)}'s species`;
    return `<button class="sp-row" data-act="species" data-key="${esc(sp.key)}" title="See this species">${portraitHTML(world, sp.key, 30)}<span><b>${esc(sp.name)}</b><br><span class="hint">${owner}</span></span><em>${fmt(sp.n)}<br><span class="hint">${Math.round((sp.n / Math.max(1, tot)) * 100)}%</span></em></button>`;
  }).join('')}</div>`;
  html += rebellionRows(P, list);
  if (mine && govOf(world, ui.me) === 'commonwealth') { // safe haven (16 Dec 2026)
    const R = refugeesFrom(world, P, ui.me);
    html += `<p class="hint">Commonwealth safe haven: if this world falls, ${R ? `about ${fmt(R.n)} citizen${R.n === 1 ? '' : 's'} (some of every species here) flee to <b>${esc(R.to.name)}</b>, your nearest world, even if its housing is full.` : 'its people have nowhere to flee: you hold no other world.'}</p>`;
  }
  html += `<p class="hint">Housing for <b>${fmt(house)}</b> in ${fmt(C.d)} dome${C.d === 1 ? '' : 's'} (${DOME_CAPACITY} each), ${fmt(room)} empty. A new dome goes up by itself every ${AUTO_DOME_HOURS} h (next in <span data-arrive="${nextDome}"></span>). ${room > 0 && tot <= 0 ? `Nobody lives here, so nobody is born. ${C.v ? `${fmt(C.v)} cloning vat${C.v === 1 ? '' : 's'} make${C.v === 1 ? 's' : ''} up to ${fmt(C.v * VAT_RATE)} of ${P.owner === null ? 'nobody' : esc(playerName(world, P.owner))}'s species an hour.` : 'A cloning vat brings a species here.'}` : room > 0 ? `Growing about <b>+${grow < 10 ? grow.toFixed(1) : fmt(grow)}</b> an hour: ${+(gRate * 100).toFixed(1)}% of the empty housing fills each hour, in the same mix of species already here${libs.length ? ` (the Liberation Front's ${[...new Set(libs)].map((o) => esc(world.species[playerSpecies(o)]?.name ?? '?')).join(', ')} born twice as fast)` : ''}${C.v ? `, and ${fmt(C.v)} cloning vat${C.v === 1 ? '' : 's'} make${C.v === 1 ? 's' : ''} up to ${fmt(C.v * VAT_RATE)} of ${P.owner === null ? 'nobody' : esc(playerName(world, P.owner))}'s species an hour` : ''}.` : 'Full: it grows again when the next dome goes up.'}</p>`;
  const purs = [...new Set(Object.keys(C.p).map((k) => world.species[k]?.owner ?? null).filter((o) => o !== null && royaltyMult(world, o) > 1))];
  html += `<p class="hint">Every citizen pays whoever holds this world ${CITIZEN_TAX} cr/h, and pays the player whose species it is ${CITIZEN_ROYALTY} cr/h on top, wherever it lives${purs.length ? ` (${purs.map((o) => esc(playerName(world, o))).join(', ')}: Purist Regime, ${fmt(CITIZEN_ROYALTY * royaltyMult(world, purs[0]))} cr/h)` : ''}.</p>`;
  if (mine && !me().eliminated) {
    html += buyRow('dome', P.id) + buyRow('vat', P.id);
    html += `<p class="hint">${C.v ? `<b>${fmt(C.v)} cloning vat${C.v === 1 ? '' : 's'}</b> here. ` : ''}Cloning vats are how you bring your own species to a world you took. They need empty housing, so build domes too. Vats are destroyed if the world is taken; domes and citizens stay.</p>`;
  }
  return html;
}

// 3.0 governments (owner, 7 Dec 2026): the Purist Regime purges a species from its own worlds, the Liberation Front incites
// its own species elsewhere. Either way the citizens become a rebel fleet worth REBEL_HOURS of their income.
let rebelArm = null; // `${planet}|${species}` clicked once: click again to start it
function rebelText(q, plain = false) {
  const n = countShips(q.ships), v = fleetValue(world, q.ships);
  return `${fmt(n)} rebel ship${n === 1 ? '' : 's'} (${fmt(v)} cr) for ${q.owner === null ? 'the militia' : plain ? esc(playerName(world, q.owner)) : who(q.owner)}`;
}
function rebellionRows(P, list) {
  if (!world.citizens || me().eliminated) return '';
  const g = govOf(world, ui.me);
  let h = '';
  if (g === 'purist' && P.owner === ui.me) {
    for (const sp of list) {
      if (sp.key === playerSpecies(ui.me) || purgeProblem(world, ui.me, P.id, sp.key)) continue;
      const q = rebellionQuote(world, P.id, sp.key), k = `${P.id}|${sp.key}`, war = q.owner !== null && relationOf(world, ui.me, q.owner) !== 'war';
      h += `<div class="row"><button class="small ${rebelArm === k ? 'go' : ''}" data-act="purge" data-key="${esc(sp.key)}" ${busy ? 'disabled' : ''} title="The ${fmt(q.n)} ${esc(sp.name)} here leave and rise up: ${rebelText(q, true)}, fighting you for this world after the usual ${Math.round(HOLD_MS / HOUR_MS)}-hour hold. If they win, the world is theirs and they stay.${war ? ` This declares war on ${esc(playerName(world, q.owner))}.` : ''}">${rebelArm === k ? `Click again: purge them (${rebelText(q, true)})${war ? ' and go to war' : ''}` : `Purge the ${esc(sp.name)}…`}</button></div>`;
    }
    h += exileRows(P, list);
    if (h) h = `<p class="hint">Purist Regime: drive any species but your own off this world. You can purge as often as you like, here and on your other worlds. Each purge raises a rebel fleet worth ${GOV_REBEL_HOURS} hours of that species' income, which fights you for the world. Or send a species away in peace to another player's world: they have to accept them.</p>${h}`;
  }
  if (g === 'liberation' && P.owner !== ui.me && !allied(world, ui.me, P.owner) && relationOf(world, ui.me, P.owner) !== 'war'
    && (world.citizens[P.id]?.p?.[playerSpecies(ui.me)] || 0) >= 1) {
    // Trading or neutral: nothing could fight there, so it's greyed out (owner, 8 Dec 2026).
    const who = esc(playerName(world, P.owner));
    h += `<p class="hint">Liberation Front: your ${esc(world.species[playerSpecies(ui.me)].name)} here can only take up arms once you're allied with ${who} (they guard this world with ${who}'s ships) or at war with them (they rise up against ${who}). Use the Diplomacy window.</p>
      <div class="row"><button class="small" disabled title="Declare war on ${who} or make an alliance with them first">Take up arms…</button></div>`;
  }
  if (g === 'liberation' && inciteWait(world, ui.me, P.id) > 0 && (world.citizens[P.id]?.p?.[playerSpecies(ui.me)] || 0) >= 1) {
    // They rose up here less than REBEL_AGAIN_HOURS ago (owner, 27 Dec 2026): greyed out, with how long is left.
    const left = inText(inciteWait(world, ui.me, P.id));
    h += `<p class="hint">Liberation Front: your ${esc(world.species[playerSpecies(ui.me)].name)} rose up on this world less than ${REBEL_AGAIN_HOURS} hours ago. They can take up arms here again in ${left}.</p>
      <div class="row"><button class="small" disabled title="Your species can rise up against a world's owner once every ${REBEL_AGAIN_HOURS} hours a world">Take up arms… (in ${left})</button></div>`;
  }
  if (g === 'liberation' && !inciteProblem(world, ui.me, P.id)) {
    const key = playerSpecies(ui.me), q = rebellionQuote(world, P.id, key), k = `${P.id}|${key}`;
    const guard = P.owner === ui.me || allied(world, ui.me, P.owner), n = countShips(q.ships), v = fleetValue(world, q.ships);
    h += `<p class="hint">Liberation Front: your ${fmt(q.n)} ${esc(world.species[key].name)} here can take up arms as ${fmt(n)} ship${n === 1 ? '' : 's'} (${fmt(v)} cr) of yours. ${guard
      ? 'They join the ships here at once and guard this world for good: they never leave it.'
      : `They rise up and fight for this world after the usual ${Math.round(HOLD_MS / HOUR_MS)}-hour hold, and stay for good if they win. After that your species can't rise up on this world again for ${REBEL_AGAIN_HOURS} hours.`}</p>
      <div class="row"><button class="small ${rebelArm === k ? 'go' : ''}" data-act="incite" ${busy ? 'disabled' : ''}>${rebelArm === k ? `Click again: take up arms (${fmt(q.n)} citizens leave their homes)` : 'Take up arms…'}</button></div>`;
  }
  return h;
}
// Purist Regime, sending a species away (owner, 22 Dec 2026): the whole species on this world, to another player's world
// (anyone not at war), who has to accept them; they arrive at once, even past the housing. Militia worlds can't accept.
let exileArm = null; // `${planet}|${species}`: the destination picker is open
function exileTargets(src, key) {
  const offered = new Set(exilesFor(world, ui.me, 'from').filter((x) => x.src === src && x.species === key).map((x) => x.dst));
  return world.planets.filter((Q) => !offered.has(Q.id) && !exileProblem(world, ui.me, src, key, Q.id))
    .sort((a, b) => a.owner - b.owner || a.name.localeCompare(b.name));
}
function exileRows(P, list) {
  let h = '';
  const out = exilesFor(world, ui.me, 'from').filter((x) => x.src === P.id);
  for (const sp of list) {
    if (sp.key === playerSpecies(ui.me)) continue;
    const k = `${P.id}|${sp.key}`, xs = out.filter((o) => o.species === sp.key);
    for (const x of xs) {
      const Q = world.planets[x.dst];
      h += `<div class="row"><span class="hint">${esc(sp.name)}: offered to ${who(x.to)} for <b>${esc(Q.name)}</b>, waiting (lapses in <span data-arrive="${x.t + EXILE_OFFER_HOURS * HOUR_MS}"></span>)</span><button class="small" data-act="exile-withdraw" data-id="${esc(x.id)}" ${busy ? 'disabled' : ''}>Withdraw</button></div>`;
    }
    if (xs.length > 1) h += `<p class="hint">The first to accept gets the ${esc(sp.name)}; the other offers are then cancelled.</p>`;
    if (exileArm !== k) {
      h += `<div class="row"><button class="small" data-act="exile-open" data-key="${esc(sp.key)}" ${busy ? 'disabled' : ''} title="Offer all ${fmt(sp.n)} ${esc(sp.name)} here to another player's world. You can offer them to several worlds at once: the first to accept gets them, and they arrive at once, even past the housing there.">${xs.length ? `Offer the ${esc(sp.name)} to another world too…` : `Send the ${esc(sp.name)} away…`}</button></div>`;
      continue;
    }
    const ts = exileTargets(P.id, sp.key);
    if (!ts.length) { h += `<div class="row"><span class="hint">No world to send the ${esc(sp.name)} to: only worlds of players you're not at war with can take them (not militia worlds).</span><button class="small" data-act="exile-close">Close</button></div>`; continue; }
    const groups = [...new Set(ts.map((Q) => Q.owner))].map((o) => `<optgroup label="${esc(playerName(world, o))}">${ts.filter((Q) => Q.owner === o).map((Q) => { const C = world.citizens[Q.id]; return `<option value="${Q.id}">${esc(Q.name)} (${fmt(popOf(C))} / ${fmt(housingOf(C))} housing)</option>`; }).join('')}</optgroup>`).join('');
    if (exilePick?.key === sp.key && exilePick.src === P.id) {
      h += `<p class="hint pick">${CLICK} the world on the map to send the ${esc(sp.name)} to (a world of a player you're not at war with). ${CLICK} empty space or press Esc to stop.</p><div class="row"><button class="small" data-act="exile-map-stop">Stop choosing on the map</button></div>`;
      continue;
    }
    const groups2 = exileDst !== null && ts.some((Q) => Q.id === exileDst) ? groups.replace(`<option value="${exileDst}">`, `<option value="${exileDst}" selected>`) : groups;
    h += `<div class="row" style="flex-wrap:wrap;gap:6px"><span class="hint">Send all ${fmt(sp.n)} ${esc(sp.name)} to:</span><select id="exile-dst" aria-label="World to send them to">${groups2}</select><button class="small" data-act="exile-map" data-key="${esc(sp.key)}">Choose on map</button><button class="small go" data-act="exile-send" data-key="${esc(sp.key)}" ${busy ? 'disabled' : ''}>Offer</button><button class="small" data-act="exile-close">Cancel</button></div>`;
  }
  return h;
}
/** A world clicked on the map while choosing where to send a species (null: stop choosing). */
function exileMapPick(hit) {
  const o = exilePick;
  if (hit?.kind === 'planet' && o) {
    const e = exileProblem(world, ui.me, o.src, o.key, hit.id);
    if (e) { toast(e, true); return; } // keep choosing
    if (exilesFor(world, ui.me, 'from').some((x) => x.src === o.src && x.species === o.key && x.dst === hit.id)) { toast(`You've already offered them to ${world.planets[hit.id].name}.`, true); return; }
    exileDst = hit.id;
  }
  exilePick = null;
  renderPanel(true);
  if (PHONE.matches) setSheet(true);
}
async function exileAct(act, P, b) {
  if (act === 'exile-open') { exileArm = `${P.id}|${b.dataset.key}`; exileDst = null; renderPanel(true); return; }
  if (act === 'exile-close') { exileArm = null; exilePick = null; exileDst = null; renderPanel(true); return; }
  if (act === 'exile-map') { exilePick = { src: P.id, key: b.dataset.key }; renderPanel(true); if (PHONE.matches) setSheet(false); return; }
  if (act === 'exile-map-stop') { exileMapPick(null); return; }
  let r;
  if (act === 'exile-send') {
    const key = b.dataset.key, dst = Number($('exile-dst')?.value);
    r = await perform({ type: 'exile', planet: P.id, species: key, to: dst }, () => offerExile(world, ui.me, P.id, key, dst));
    if (r.ok) { exileArm = null; exileDst = null; toast(`Offered to ${playerName(world, world.planets[dst].owner)}. The ${world.species[key].name} leave if they accept (within ${EXILE_OFFER_HOURS} h).`); }
  } else {
    r = await perform({ type: 'exileDecline', id: b.dataset.id }, () => declineExile(world, ui.me, b.dataset.id));
    if (r.ok) toast('Offer withdrawn.');
  }
  if (!r.ok) toast(r.error, true);
  save(); renderPanel(true);
}

async function startRebel(planetId, key) {
  const k = `${planetId}|${key ?? playerSpecies(ui.me)}`;
  if (rebelArm !== k) { rebelArm = k; renderPanel(true); return; }
  rebelArm = null;
  const r = key ? await perform({ type: 'purge', planet: planetId, species: key }, () => purgeSpecies(world, ui.me, planetId, key))
    : await perform({ type: 'incite', planet: planetId }, () => inciteRebellion(world, ui.me, planetId));
  if (!r.ok) { renderPanel(true); return toast(r.error, true); }
  if (r.garrison) { toast(`${fmt(r.garrison)} ship${r.garrison === 1 ? '' : 's'} now guard ${world.planets[planetId].name} for good.`); save(); renderPanel(true); return; }
  toast(`Rebellion at ${world.planets[planetId].name}: the battle starts in ${fmtHours(HOLD_MS / HOUR_MS)}.`);
  save(); renderPanel(true);
}

// 3.0 admirals (owner, 7 Dec 2026): who leads this world's ships, where he is, his level and ship, and
// (for your own) his orders. Ships built here can't leave without him.
// A world's name as a link (owner, 22 Dec 2026, a player's request: "planets on admirals orders like defend planet 1 be highlighted
// and clickable which takes you straight to that planet"): highlighted, and a click selects the world and centres the map on it
// (the click handler is by the events list's). Used in an admiral's Orders, Status, Heading for and Doing now, wherever they show.
const wlink = (id) => { const P = world.planets[id]; return P ? `<button type="button" class="wlink" data-goto="${P.id}" title="Go to ${esc(P.name)}">${esc(P.name)}</button>` : '?'; };
const ORDER_NAME = (o) => (o.kind === 'attack' ? `Attack ${wlink(o.to)}` : o.kind === 'defend' ? `Defend ${wlink(o.to)}` : o.kind === 'player' ? `Fight ${esc(playerName(world, o.to))}` : o.kind === 'home' ? 'Come home' : 'Independent command');
// The order as the player gave it. What the admiral makes of it right now is the status line's job (admiralStatus, 19 Dec 2026).
const ORDER_TEXT = (A) => {
  const o = A.order || {};
  if (A.recall && (A.back ?? 'called') === 'called') return `Come home to ${wlink(A.planet)} <span class="hint">(to collect the ships waiting there${o.kind && o.kind !== 'none' ? `, then back to: ${ORDER_NAME(o)}` : ''})</span>`;
  if (o.kind === 'defend') return `${ORDER_NAME(o)} <span class="hint">(the admiral stays close enough to get back before an enemy fleet could attack it)</span>`;
  return ORDER_NAME(o);
};
/**
 * 19 Dec 2026 (owner: "players are confused when an admiral isn't doing what they are telling it to do… make it more clear what
 * a admiral is doing and why and when an admiral is disobeying orders and why"): under every order, one line that says whether
 * the admiral is following it, getting ready for it, held by something it has no choice about (a siege, a flight already
 * begun, a lost battle), or has chosen to do something else first ("not following orders": only ever its own choice), and why (world.js admiralReport gives the
 * reason; the sentences are here). Never that admirals look for even fights (the war council is secret).
 * Returns { cls, tag, text } or null (no order to follow).
 */
function admiralStatus(A) {
  const r = admiralReport(world, A);
  if (!r) return null;
  const o = r.order, N = wlink, home = N(A.planet);
  if (r.follows === 'free') {
    // No order (owner, 19 Dec 2026, on his own admirals, all on Independent command: "both admirals screens are identical to how
    // they were before"): what the admiral has decided to do, and why, in the same place.
    const at = r.at != null ? N(r.at) : '?', T = r.target != null ? N(r.target) : at, why = WHY_TEXT[r.why] ? ` ${WHY_TEXT[r.why]}` : '';
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const text = r.reason === 'won-elsewhere' ? `Won the battle at ${N(r.from)}, but the world went to ${esc(playerName(world, r.winner))}. The fleet is flying to ${at} and decides from there.`
      : r.doing === 'siege' ? `Fighting for ${at}.`
      : r.doing === 'falling-back' ? (r.reason === 'alone' ? `The admiral has no ships left and is going home to ${home} for new ones.` : r.reason === 'unwelcome' ? `The world the fleet stood at is no longer friendly, so it is going home to ${home}.` : `The fleet lost a battle and is falling back to ${home} for new ships.`)
      : r.wait === 'held' ? `Nobody leaves a world under siege: the fleet fights the battle at ${at} first.`
      : r.wait === 'pinned' ? `An enemy fleet is about to arrive at ${at}, and nobody leaves a world an enemy is about to attack. The fleet fights there first.`
      : r.doing === 'waiting' ? (r.wait ? `${cap(waitSay(world.planets[r.at], r.wait))}.` : 'About to set off.')
      : `${r.doing === 'leaving' ? 'Setting off' : 'Heading'} for ${T}${why}.`;
    // (the same split as under an order: its own decision, or something it has no choice about)
    const held = r.reason === 'won-elsewhere' ? 'Battle won' : r.doing === 'falling-back' ? (r.reason === 'alone' ? 'No ships left' : 'Falling back') : r.wait === 'held' ? 'In a siege' : r.wait === 'pinned' ? 'Enemy arriving' : r.wait === 'home' ? 'Waiting for ships' : null;
    return held ? { cls: 'st-cant', tag: held, text, free: true } : { cls: 'st-free', tag: 'Deciding for itself', text, free: true };
  }
  const X = o.kind === 'player' ? esc(playerName(world, o.to)) : o.kind === 'home' ? home : N(o.to);
  const theirs = o.kind === 'player' ? `${X}'s worlds in reach are` : `${X} is`; // what is too strong for him
  const at = r.at != null ? N(r.at) : '?', T = r.target != null ? N(r.target) : at;
  const whyT = WHY_TEXT[r.why] ? ` (${WHY_TEXT[r.why]})` : '';
  const after = o.kind === 'home' ? 'comes home' : 'goes back to its order';
  const text = {
    // following
    'on-way': o.kind === 'player' ? `Going for ${T}, one of ${X}'s worlds.` : `On its way to attack ${X}.`,
    battle: o.kind === 'defend' ? `Defending ${at} in the battle there.` : o.kind === 'player' ? `Fighting ${X} at ${at}.` : `Fighting for ${at}.`,
    through: `${at} stands on the way to ${o.kind === 'player' ? `${X}'s worlds` : X}: the fleet fights its way through it first.`,
    'coming-home': `Coming home to ${home} for the ships waiting there${r.then ? `, then back to: ${ORDER_NAME(r.then)}` : ''}.`,
    'to-post': `Moving back within reach of ${X}.`,
    'at-post': `Guarding ${X}${r.wait === 'meet' || r.wait === 'pinned' ? ': an enemy fleet is on its way here, and the fleet stays to fight it' : ''}.`,
    'in-reach': r.doing === 'waiting' ? `Staying within reach of ${X}${r.wait === 'intercept' ? ', waiting to cut off the enemy fleet next door' : ''}.` : `${r.doing === 'siege' ? `Fighting for ${at}` : `Striking at ${T}`} nearby, close enough to get back to ${X} before an enemy fleet could attack it.`,
    // getting ready
    gather: `${theirs} held too strongly for the ships with the admiral, so the fleet is collecting the ships waiting at ${home} first. Then it ${o.kind === 'player' ? 'goes for them' : 'attacks'}.`,
    rally: `${theirs} held too strongly for this fleet alone. It is ${r.doing === 'waiting' ? `waiting at ${at} for` : 'moving up to join'} your other admirals with the same order, and they attack together: quicker than going home for new ships.`,
    'build-up': `${theirs} held too strongly for this fleet for now. The admiral is building up the fleet at ${at} and sets off when it is strong enough.`,
    warning: `Preparing an attack on a shipyard world: the fleet sets off within ${PLAN_NOTICE_HOURS} hours.`,
    late: 'The battle it would go to next starts before the fleet could get there, so it waits for that battle to end.',
    'no-ships': `No ships with the admiral yet: ${r.at != null ? waitSay(world.planets[r.at], 'home') : 'waiting for ships'}.`,
    // no choice: something holds the fleet
    'siege-first': `Nobody leaves a world under siege: the fleet fights the battle at ${at} first, then ${after}.`,
    'in-flight': `The fleet was already flying to ${at} when the order came, and a fleet can't turn round between worlds. It ${o.kind === 'home' ? 'turns for home' : 'takes up the order'} when it gets there.${r.enemyAhead ? ` ${at} is an enemy world, so it has to fight the battle there first.` : ''}`,
    'won-elsewhere': `Won the battle at ${N(r.from)}, but the world went to ${esc(playerName(world, r.winner))}. The fleet is flying to ${at}. After that it ${after}.`,
    beaten: `The fleet lost a battle and is falling back to ${home} for new ships. After that it ${after}.`,
    alone: `The admiral has no ships left and is going home to ${home} for new ones. After that it ${after}.`,
    nothing: o.kind === 'player' ? `None of ${X}'s worlds can be reached right now.` : `The fleet has no way to reach ${X} right now.`,
    unwelcome: `The world the fleet stood at is no longer friendly, so it is going home to ${home}. After that it ${after}.`,
    pinned: `An enemy fleet is about to arrive at ${at}, and nobody leaves a world an enemy is about to attack. The fleet fights there first, then ${after}.`,
    // the admiral's own choice: something else first
    shipyards: r.why === 'repel' ? `An enemy fleet is attacking ${T}: the fleet drives it off first, then ${after}.` : `The shipyards at ${T} are under attack and need this fleet: it defends them first, then ${after}.`,
    'too-strong': `${X} is held too strongly for this fleet for now. Rather than lose the fleet there, the admiral is ${r.doing === 'siege' ? `fighting for ${at}` : `going for ${T}`} first${r.doing === 'siege' ? '' : whyT} and attacks ${X} when the fleet has the strength.`,
    'enemy-coming': `An enemy fleet is heading for ${at}, so the fleet stays to fight it. After that it ${after}.`,
    guard: `An enemy fleet is close enough to attack the shipyards at ${at} before the fleet could get back, so it stays to protect them for now.`,
    intercept: `Waiting at ${at} to cut off the enemy fleet next door. After that it ${after}.`,
    other: `The admiral is going for ${T} first${whyT}, then ${after}.`,
  }[r.reason] ?? '';
  // "Not following orders" is only ever the admiral's own choice (owner, 19 Dec 2026); held by something, the tag names what holds it.
  const HELD = { 'siege-first': 'In a siege', 'in-flight': 'Already in flight', 'won-elsewhere': 'Battle won', beaten: 'Falling back', unwelcome: 'Falling back', alone: 'No ships left', pinned: 'Enemy arriving', nothing: 'No way there' };
  const [cls, tag] = r.follows === 'yes' ? ['st-yes', 'Following orders'] : r.follows === 'preparing' ? ['st-prep', 'Following orders: getting ready'] : r.follows === 'cant' ? ['st-cant', HELD[r.reason] ?? 'Held up'] : ['st-no', 'Not following orders for now'];
  return { cls, tag, text };
}
/** The short form, for a folded section's title and the admirals list: ' not following' in its colour, or '' when the admiral is simply doing as told (or has no order). */
const admiralStatusShort = (A) => { const st = admiralStatus(A); return !st || st.cls === 'st-yes' || st.free ? '' : `<span class="${st.cls}-t" title="${esc(`${st.tag}: ${st.text.replace(/<[^>]+>/g, '')}`)}">${st.cls === 'st-no' ? 'not following orders for now' : st.cls === 'st-cant' ? st.tag.toLowerCase() : 'getting ready'}</span>`; };
const admiralStatusRow = (A) => { const st = admiralStatus(A); return st ? `<dt>Status</dt><dd><span class="tag ${st.cls}">${st.tag}</span> ${st.text}</dd>` : ''; };
// 3.0 war planner (owner, 8 Dec 2026): why he chose where he's going.
// (13 Dec 2026, the war council: what a commander trying to win would say; never that he looks for even fights: owner)
const WHY_TEXT = { engage: 'to engage the enemy there', join: 'to attack with your other admirals', take: 'to capture it while no fleet defends it', support: 'to reinforce the battle there', press: 'to press the attack', defend: 'to defend its shipyards', gather: 'to collect the ships waiting at home', rally: 'to join up with your other admirals and attack it together',
  intercept: 'to cut off the enemy fleet near it', repel: 'to drive off the enemy fleet attacking it', cover: 'to stay within reach of the shipyards it protects' };
function admiralPlanText(A) {
  const f = A.fleet !== null ? world.fleets.find((x) => x.id === A.fleet) : null;
  let target = null, why = null;
  if (f && !f.retreat && f.wait == null && A.aim != null) { target = A.aim; why = A.why; }
  else if (A.at !== null) { const n = admiralNextMove(world, A); if (n) { target = n.target; why = n.why ?? (n.home ? 'gather' : null); } }
  if (target === null || target === undefined || !world.planets[target]) return '';
  return `<dt>Heading for</dt><dd>${wlink(target)}${WHY_TEXT[why] ? ` <span class="hint">(${WHY_TEXT[why]})</span>` : ''}</dd>`;
}
function admiralWhere(A, bare = false) {
  if (!A.active) return 'Without a fleet';
  if (A.fleet !== null) {
    const f = world.fleets.find((x) => x.id === A.fleet);
    if (!f) return '?';
    if (f.wait != null) return `At the battle for ${wlink(f.legs[f.leg].to)}, in <span data-arrive="${world.sieges.find((x) => x.id === f.wait)?.startsAt ?? world.clock}"></span>`;
    return `${f.retreat ? 'Falling back to' : 'Flying to'} ${wlink(f.legs[f.leg].to)}, <span data-arrive="${f.next}"></span>`;
  }
  const P = world.planets[A.at], why = admiralWaits(world, A);
  const at = A.at === A.planet ? 'At home' : `At ${wlink(P.id)}`;
  if (bare) return `${at}${why ? '' : ', leaving now'}`; // (the Status line right above says why)
  return `${at}${why ? `, ${waitSay(P, why)}` : ', leaving now'}`;
}
/** Why a parked admiral is waiting, as words (admiralWaits' reason; never that admirals look for even fights). */
function waitSay(P, why) {
  const nb = P.yards.length ? Math.min(...P.yards.filter((y) => !yardIdle(y)).map((y) => y.next)) : Infinity;
  const say = { home: `waiting for ships${nb < Infinity ? ` (next ${fmt(SHIPS_PER_BUILD * countYards(P.yards))} in <span data-arrive="${nb}"></span>)` : ''}`, defend: 'defending it: an enemy fleet is too near to go anywhere', pinned: 'an enemy fleet is on its way, so the fleet stays to defend it', meet: 'an enemy fleet is heading here, so the fleet stays to fight it', guard: 'an enemy fleet is close enough to attack these shipyards before the fleet could get back, so it stays', muster: 'building up the fleet: every enemy in reach is too strong for it for now', rally: 'waiting for your other admirals so they can attack together: quicker than going home for new ships', intercept: 'waiting to cut off the enemy fleet next door', prepare: `preparing an attack on a shipyard world: the fleet sets off within ${PLAN_NOTICE_HOURS} hours`, siege: 'waiting: the battle it would go to next starts before it could get there', held: 'a siege is under way here with enemies in it: the fleet can\'t leave until its battle is over', nothing: 'no enemy left to go for' };
  return say[why] ?? '';
}
function admiralPanel(P) {
  if (!world || P.owner === null) return '';
  const A = admiralOf(world, P), mine = P.owner === ui.me;
  const short = A && mine ? admiralStatusShort(A) : ''; // (the section starts folded: its title says when the admiral isn't simply doing as told)
  let html = `<h2>Admiral${short ? ` (${short})` : ''}</h2>`;
  if (!A) {
    const old = mine ? Object.values(world.admirals).find((x) => x.planet === P.id && x.owner === ui.me && !x.active) : null;
    html += `<p class="hint">${old ? `<b>Admiral ${esc(old.name)}</b> (level ${old.level}) returns to lead this world's fleet with your first shipyard here.` : mine ? 'No admiral yet: your first shipyard here brings one, who leads every ship built here.' : 'No admiral here.'}</p>`;
    return html;
  }
  const ships = admiralShips(world, A), wait = waitingFor(world, A), D = world.designs[A.ship];
  const lv = levelFor(A.total), pct = Math.min(100, Math.round((lv.into / lv.need) * 100));
  const own = A.owner === ui.me;
  html += `<div class="route"><b>Admiral ${esc(A.name)}</b>${own ? ` <button class="small" data-act="adm-rename" data-adm="${A.id}" ${busy ? 'disabled' : ''}>Rename</button>` : ''} <span class="tag">level ${A.level}</span>
    <div class="adm-bar" title="${fmt(lv.into)} of ${fmt(lv.need)} cr destroyed toward level ${A.level + 1}"><i style="width:${pct}%"></i></div>
    <span class="hint">${fmt(A.total)} cr destroyed by this fleet · ${fmt(lv.need - lv.into)} more for level ${A.level + 1}</span></div>
    <dl class="kv">
      <dt>Orders</dt><dd>${ORDER_TEXT(A)}</dd>
      ${admiralStatusRow(A) || admiralPlanText(A)}
      <dt>Doing now</dt><dd>${admiralWhere(A, !!admiralStatus(A))}</dd>
      <dt>Bonuses</dt><dd>${(() => { const b = admiralBonus(world, A), B = BOONS[world.planets[A.planet].boon]; const t = bonusText(b), cw = commonwealthBonus(world, A);
        const inc = [B ? `<span style="color:${B.color}">${B.name}</span>` : '', cw.add > 0 ? `Commonwealth +${pctOf(cw.add)} for ${cw.species} species at home` : ''].filter(Boolean).join(', ');
        return `${t || 'none yet'}${inc ? ` <span class="hint">(incl. ${inc})</span>` : ''}<br><span class="hint">Damage and health: only the ships with the admiral, in the admiral's battles. Income: ${esc(world.planets[A.planet].name)}'s tax. Level ${A.level + 1}: +${pctOf(ADMIRAL_LEVEL_BONUS)} more of each.${govOf(world, A.owner) === 'commonwealth' ? ` Commonwealth: +${pctOf(COMMONWEALTH_SPECIES_BONUS)} more of each for every species living on ${esc(world.planets[A.planet].name)}.` : ''}</span>`; })()}</dd>
      <dt>Admiral's ship</dt><dd>${esc(D?.name ?? '?')} <span class="hint">(${fmt(worthOf(world, A.ship))} of ${fmt(flagshipBudget(A.level))} cr${A.dflt ? `, your level ${A.level} default` : A.custom ? '' : ', ready-made'})</span></dd>
      <dt>Ships with the admiral</dt><dd>${countShips(ships) ? forceText(countShips(ships), fleetValue(world, ships)) : 'no ships'}</dd>
      <dt>Whole fleet</dt><dd>${forceText(countShips(ships) + 1, fleetValue(world, ships) + worthOf(world, A.ship))}</dd>
      ${slowestRow(ships, A.ship)}
      ${countShips(wait) ? `<dt>Waiting at home</dt><dd>${forceText(countShips(wait), fleetValue(world, wait))}</dd>` : ''}
    </dl>`;
  if (A.fleet !== null) html += `<div class="row"><button class="small" data-act="fleet" data-fleet="${A.fleet}">Show the fleet</button></div>`;
  else if (A.at !== null && A.at !== P.id) html += `<div class="row"><button class="small" data-act="goto" data-planet="${A.at}">Show ${esc(world.planets[A.at].name)}</button></div>`;
  if (own && !me().eliminated) {
    html += admiralOrderRows(A) + admiralStanceRow(A);
    html += `<div class="row"><button class="small go" data-act="adm-ship" data-adm="${A.id}" ${busy ? 'disabled' : ''} title="Design the admiral's ship: free, worth up to ${fmt(flagshipBudget(A.level))} cr at level ${A.level}">Redesign the admiral's ship…</button>${A.custom ? `<button class="small" data-act="adm-ready" data-adm="${A.id}" ${busy ? 'disabled' : ''} title="Go back to the ready-made ship for the admiral's level">Ready-made ship</button>` : ''}</div>`;
    { const dfl = defaultShip(world, A.owner, A.level); // 15 Dec 2026: a player's own ship for every admiral reaching a level
      if (A.custom && dfl !== A.ship) html += `<div class="row"><button class="small" data-act="adm-dflt" data-adm="${A.id}" ${busy ? 'disabled' : ''} title="Your level ${A.level} admirals on the ready-made ship or the old default change to this ship, and so does every admiral reaching level ${A.level} from now on${A.level === 1 ? ' (and new admirals)' : ''}. Ships you redesigned by hand stay as they are.">Use this ship as the default design for level ${A.level}</button></div>`;
      if (dfl) html += `<p class="hint">Default design for level ${A.level}: ${esc(world.designs[dfl].name)}. <button class="small" data-act="adm-nodflt" data-adm="${A.id}" ${busy ? 'disabled' : ''}>Stop</button></p>`; }
    html += `<p class="hint">Every ship built here flies with the admiral, one hyperlane at a time; new ones wait here until the admiral comes back. The admiral decides where to go unless you give orders, and keeps your shipyards safe first (never going further than they can get back from before an enemy fleet could attack them), so you lose nothing by leaving it to them. Just before the admiral's ship would be destroyed in a battle, it teleports out: admirals never die. If the fleet loses, it falls back home with what's left, collects the ships waiting there and sets off again. If this world falls and the fleet is then beaten, the fleet is gone; retake the world and build a shipyard to bring the admiral back. The admiral goes up a level each time the fleet destroys ${fmt(200000)} cr, then twice as much again; each level doubles what the admiral's ship can be worth and adds ${pctOf(ADMIRAL_LEVEL_BONUS)} to the fleet's ship damage and health and to this world's income.</p>`;
  }
  return html;
}

// 2.0 destinations (owner, 18 Nov 2026; replace rally points): where new fleets from a world go.
// Unset: the nearest enemy along the hyperlanes. Fleets decide again at every world they reach.
function destPanel(P, mine) {
  if (!world || me().eliminated) return '';
  let html = '';
  const here = world.planets.filter((Q) => Q.owner === ui.me && Q.dest?.to === P.id);
  const label = (Q) => `${esc(Q.name)}${Q.owner === ui.me ? '' : Q.owner === null ? ' (militia)' : ` (${esc(playerName(world, Q.owner))})`}`;
  if (mine) {
    const D = P.dest ? world.planets[P.dest.to] : null;
    const next = nextHop(world, P.id, ui.me, D ? D.id : null);
    const picking = destPick === P.id;
    html += `<h2>Destination</h2>
      <dl class="kv"><dt>Fleets from here go to</dt><dd>${D ? label(D) : 'The nearest enemy'}</dd></dl>
      ${picking
        ? `<p class="hint pick">${CLICK} the world on the map that fleets from here should go to. ${CLICK} empty space or press Esc to stop.</p>
           <div class="row"><button class="small" data-act="dest-pick-cancel">Cancel</button></div>`
        : `<div class="row"><button class="small go" data-act="dest-pick" ${busy ? 'disabled' : ''}>Choose on map</button>${D ? `<button class="small" data-act="goto" data-planet="${D.id}">Show ${esc(D.name)}</button><button class="small" data-act="dest-clear" ${busy ? 'disabled' : ''}>Nearest enemy instead</button>` : ''}</div>`}
      <p class="hint">${next ? `Right now the next fleet from here would go to <b>${esc(world.planets[next.hop].name)}</b>${next.target !== next.hop ? ` on its way to ${esc(world.planets[next.target].name)}` : ''}. ` : ''}Ships built here leave together as one fleet. ${D ? `They fly along the hyperlanes to ${esc(D.name)}, fighting any enemy world on the way, then go for the nearest enemy from there.` : 'They go for the nearest enemy world along the hyperlanes, or to defend one of your or your allies\' worlds an enemy fleet is heading for.'} At every world they reach they decide again where to go. If an enemy fleet is heading here, ships here stay to defend it, keeping their own orders. They never set off for a battle that would start before they got there: they wait for it to end instead.</p>`;
  }
  const mineAll = world.planets.filter((Q) => Q.owner === ui.me && Q.id !== P.id);
  if (mineAll.length) {
    if (!mine) html += '<h2>Destination</h2>';
    if (here.length) html += `<p class="hint">Fleets from ${here.map((Q) => `<b>${esc(Q.name)}</b>`).join(', ')} head here.</p>`;
    html += `<div class="row">${mineAll.some((Q) => Q.dest?.to !== P.id) ? `<button class="small go" data-act="dest-all" ${busy ? 'disabled' : ''} title="Every one of your worlds sends its new fleets here">Send fleets from all my worlds here</button>` : ''}${here.length ? `<button class="small" data-act="dest-none" ${busy ? 'disabled' : ''}>Stop sending them here</button>` : ''}</div>`;
  }
  return html;
}

// Rally points (owner, 12 Nov 2026): new ships from a world's shipyards fly on to a friendly world.
function rallyPanel(P, mine, friendly) {
  if (!world || me().eliminated) return '';
  let html = '';
  const here = world.planets.filter((Q) => Q.owner === ui.me && Q.rally?.to === P.id);
  if (mine) {
    const R = P.rally ? world.planets[P.rally.to] : null, bad = R && !allied(world, R.owner, ui.me);
    const opts = world.planets.filter((Q) => Q.id !== P.id && Q.owner !== null && allied(world, Q.owner, ui.me))
      .sort((a, b) => (a.owner === ui.me ? 0 : 1) - (b.owner === ui.me ? 0 : 1) || a.name.localeCompare(b.name));
    html += `<h2>Rally point</h2>
      <label class="rally">New ships from here go to
        <select data-act="rally" ${busy ? 'disabled' : ''} aria-label="Rally point for ${esc(P.name)}">
          <option value="">Nowhere: they stay here</option>
          ${opts.map((Q) => `<option value="${Q.id}" ${P.rally?.to === Q.id ? 'selected' : ''}>${esc(Q.name)}${Q.owner === ui.me ? '' : ` (${esc(playerName(world, Q.owner))})`}</option>`).join('')}
        </select></label>
      ${R ? `<div class="row"><button class="small" data-act="goto" data-planet="${R.id}">Show ${esc(R.name)}</button></div>` : ''}
      <p class="hint">${bad ? `<b style="color:var(--bad)">${esc(R.name)} isn't yours or an ally's any more: this rally point will be cancelled when the next ship is built.</b> ` : ''}${P.yards.length ? '' : 'No shipyards here yet. '}Ships this world's shipyards build leave straight away for the rally point (one of your worlds or an ally's). They go round worlds your side doesn't hold, and stay here while this world is under attack. Ships already here don't move.</p>`;
  }
  if (friendly) {
    const yardWorlds = world.planets.filter((Q) => Q.owner === ui.me && Q.id !== P.id && Q.yards.length);
    if (here.length || yardWorlds.length) {
      if (!mine) html += '<h2>Rally point</h2>';
      if (here.length) html += `<p class="hint">New ships from ${here.map((Q) => `<b>${esc(Q.name)}</b>`).join(', ')} come here.</p>`;
      html += `<div class="row">${yardWorlds.some((Q) => Q.rally?.to !== P.id) ? `<button class="small go" data-act="rally-all" ${busy ? 'disabled' : ''} title="Every one of your worlds with a shipyard sends its new ships here">Send new ships from all my shipyards here</button>` : ''}${here.length ? `<button class="small" data-act="rally-none" ${busy ? 'disabled' : ''}>Stop sending them here</button>` : ''}</div>`;
    }
  }
  return html;
}

function movePanel(P, myShips) {
  let html = `<h2>Move ships</h2><table><thead><tr><th>Design</th><th>Here</th><th>Send</th></tr></thead><tbody>`;
  for (const [d, n] of Object.entries(myShips)) {
    const D = world.designs[d], fixed = D.speed < MIN_FLEET_SPEED;
    html += `<tr><td>${esc(D.name)}</td><td>${fmt(n)}</td><td>${fixed ? `<span title="${D.fixed ? 'A defence: never leaves its world' : 'No engines: it can\'t leave'}">${D.fixed ? 'defence' : 'fixed'}</span>` : `<input type="number" min="0" max="${n}" step="1" value="${move.ships[d] ?? 0}" data-ship="${d}" aria-label="${esc(D.name)} to send">`}</td></tr>`;
  }
  html += `</tbody></table><div class="row"><button class="small" data-act="all">All</button><button class="small" data-act="none">None</button></div>`;
  html += `<label class="check"><input type="checkbox" data-act="lanes" ${move.lanes ? 'checked' : ''}> Use hyperlanes (${HYPERLANE_SPEEDUP}× faster)</label>`;
  html += `<label class="check" title="Fleets stop at every world on their route, and defenders at worlds you don't hold will fight them"><input type="checkbox" data-act="avoid" ${move.avoid ? 'checked' : ''}> Avoid worlds you don't hold</label>`;
  if (move.to === null) {
    html += `<div class="route">${move.picking ? `<b>${CLICK} a world on the map</b> to send them there.${TOUCH ? '' : ' Esc cancels.'}` : 'Pick where to send them.'}${move.preview && !move.preview.ok ? `<br><span style="color:var(--bad)">${esc(move.preview.error)}</span>` : ''}</div>`;
    html += `<div class="row"><button data-act="cancel-move">Cancel</button><button class="go" data-act="pick" ${move.picking ? 'disabled' : ''}>Choose destination</button></div>`;
  } else {
    const T = world.planets[move.to], pv = move.preview;
    const kind = allied(world, T.owner, ui.me) ? (T.owner === ui.me ? 'Reinforce your world' : 'Help defend an ally') : T.owner === null ? 'Attack militia' : `Attack ${esc(playerName(world, T.owner))}`;
    html += `<div class="route"><b>${kind}: ${esc(T.name)}</b><br>`;
    if (pv?.ok) {
      const laneLegs = pv.legs.filter((l) => l.lane).length, spaceLegs = pv.legs.length - laneLegs;
      html += `<span class="eta">${fmtHours(pv.hours)}</span><br>${laneLegs ? `${laneLegs} hyperlane jump${laneLegs > 1 ? 's' : ''}` : 'No hyperlanes'}${spaceLegs ? `${laneLegs ? ' + ' : ', '}${spaceLegs} leg${spaceLegs > 1 ? 's' : ''} through normal space` : ''} · speed ${pv.speed.toFixed(1)} · arrives ${clockText(world.clock + pv.hours * HOUR_MS)}`;
      const via = pv.legs.slice(0, -1).map((l) => l.to);
      if (via.length) html += `<br>Stops at ${via.map((id) => esc(world.planets[id].name)).join(', ')} on the way.`;
      // Hyperlanes on but none used because "Avoid worlds you don't hold" blocks them (the usual
      // case early on: every lane beyond your first neighbours runs through militia worlds).
      if (move.lanes && move.avoid && !laneLegs) {
        const alt = previewFleet(world, move.from, move.to, move.ships, { owner: ui.me, lanes: true, avoid: false });
        if (alt.ok && alt.legs.some((l) => l.lane) && alt.hours < pv.hours - 1e-6) {
          html += `<br><span style="color:var(--warn)">No hyperlanes on this route because they pass ${alt.stops.length} world${alt.stops.length > 1 ? 's' : ''} you don't hold. Using them would take <b>${fmtHours(alt.hours)}</b>, but the fleet stops and fights at each.</span> <button class="small" data-act="use-lanes">Use hyperlanes anyway</button>`;
        }
      }
      html += `<br><span class="hint">Battles start ${fmtHours(HOLD_MS / HOUR_MS)} after the fleet arrives, so reinforcements can join.</span>`;
      if (pv.stops.length) {
        const list = pv.stops.map((id) => { const S = world.planets[id], n = shipTotal(S); return `${esc(S.name)} (${esc(playerName(world, S.owner))}${n ? `, ${n} ships` : ''})`; }).join(', ');
        html += `<br><span style="color:var(--warn)">Passes worlds you don't hold: ${list}. The fleet stops at each for the usual hold. It fights any defenders there: if it wins, or nobody defends it, it takes that world and flies on; if it loses, the survivors turn back.</span>`;
      }
    } else html += `<span style="color:var(--bad)">${esc(pv?.error || '')}</span>`;
    html += `</div><div class="row"><button data-act="cancel-move">Cancel</button><button data-act="pick">Change</button><button class="go" data-act="launch" ${pv?.ok && !busy ? '' : 'disabled'}>Launch</button></div>`;
  }
  return html;
}

/**
 * An admiral's order buttons (His own choice / Attack… / Defend… / Come home / Fight a player). Shown at his home world, at the
 * world where he's parked and on his fleet's panel (owner, 10 Dec 2026: "admirals should be able to be given orders from their
 * planet and their fleet").
 */
function admiralOrderRows(A) {
  if (A.owner !== ui.me || me().eliminated) return '';
  const picking = admPick?.aid === A.id;
  const foes = world.players.filter((q) => q.id !== ui.me && !q.eliminated && hostile(world, ui.me, q.id));
  return picking
    ? `<p class="hint pick">${CLICK} the world on the map Admiral ${esc(A.name)} should ${admPick.kind === 'attack' ? 'attack (an enemy or militia world)' : 'defend (yours or an ally\'s)'}. ${CLICK} empty space or press Esc to stop.</p>
       <div class="row"><button class="small" data-act="adm-pick-cancel">Cancel</button></div>`
    : `<div class="row"><button class="small${A.order?.kind === 'none' || !A.order ? ' go' : ''}" data-act="adm-order" data-adm="${A.id}" data-kind="none" ${busy ? 'disabled' : ''} title="The admiral picks the targets: enemy fleets to engage, worlds to capture, your and your allies' worlds to defend, working with your other admirals">Independent command</button>
       <button class="small${A.order?.kind === 'attack' ? ' go' : ''}" data-act="adm-pick" data-adm="${A.id}" data-kind="attack" ${busy ? 'disabled' : ''} title="The admiral goes for the world you pick and captures what's in the way, but still thinks: collects the ships waiting at home first if they're needed, defends your shipyards first if they're attacked, and if the world is held too strongly fights elsewhere until the fleet has the strength. Your other admirals help">Attack…</button>
       <button class="small${A.order?.kind === 'defend' ? ' go' : ''}" data-act="adm-pick" data-adm="${A.id}" data-kind="defend" ${busy ? 'disabled' : ''} title="The admiral protects the world you pick: fights and captures nearby, but never goes further than the fleet can get back from before an enemy fleet could attack it">Defend…</button>
       ${A.at !== A.planet && world.planets[A.planet].owner === ui.me ? `<button class="small" data-act="adm-order" data-adm="${A.id}" data-kind="home" ${busy || A.recall ? 'disabled' : ''} title="The admiral comes home now to collect the ships built at the home world while the fleet was away, then carries on with the orders">Come home</button>` : ''}</div>
       ${foes.length ? `<label class="rally">Fight a player <select data-act="adm-foe" data-adm="${A.id}" ${busy ? 'disabled' : ''}><option value="">Choose…</option>${foes.map((q) => `<option value="${q.id}" ${A.order?.kind === 'player' && A.order.to === q.id ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select></label>` : ''}`;
}

/** An admiral's ship's stance and start position (owner, 18 Dec 2026), also in Fleet and admirals. */
function admiralStanceRow(A) {
  if (A.owner !== ui.me || me().eliminated) return '';
  const s = admiralStance(world, A);
  const sel = (key, info, cur) => `<select data-act="adm-stance" data-key="${key}" data-adm="${A.id}" ${busy ? 'disabled' : ''} title="${esc(info[cur].hint)}">${stanceOptions(info, cur)}</select>`;
  return `<div class="row"><label class="rally">Ship's stance ${sel('stance', STANCE_INFO, s.stance)}</label><label class="rally">Starts ${sel('place', PLACE_INFO, s.place)}</label></div>`;
}

/** Your admirals from other worlds parked at this one: who they are and their orders, so they can be ordered from here too. */
function visitingAdmirals(P) {
  if (!world.admirals) return '';
  const here = Object.values(world.admirals).filter((A) => A.active && A.owner === ui.me && A.at === P.id && A.planet !== P.id);
  if (!here.length) return '';
  const short1 = here.length === 1 ? admiralStatusShort(here[0]) : ''; // (folded, the title says when a lone visiting admiral isn't simply doing as told)
  let html = `<h2>${here.length === 1 ? `Admiral here${short1 ? ` (${short1})` : ''}` : `Admirals here (${here.length})`}</h2>`;
  for (const A of here) {
    const ships = admiralShips(world, A);
    html += `<div class="route"><b>Admiral ${esc(A.name)}</b> <span class="tag">level ${A.level}</span> <span class="hint">of ${esc(world.planets[A.planet].name)}</span></div>
      <dl class="kv"><dt>Orders</dt><dd>${ORDER_TEXT(A)}</dd>${admiralStatusRow(A) || admiralPlanText(A)}<dt>Ships with the admiral</dt><dd>${countShips(ships) ? forceText(countShips(ships), fleetValue(world, ships)) : 'no ships'}</dd><dt>Whole fleet</dt><dd>${forceText(countShips(ships) + 1, fleetValue(world, ships) + worthOf(world, A.ship))} <span class="hint">with the admiral's ship</span></dd>${slowestRow(ships, A.ship)}</dl>`;
    html += admiralOrderRows(A) + admiralStanceRow(A);
    html += `<div class="row"><button class="small" data-act="goto" data-planet="${A.planet}">Show the admiral's home</button></div>`;
  }
  return html;
}

function fleetPanel(f) {
  const T = world.planets[f.to], F = world.planets[f.from];
  const lanes = f.legs.filter((l) => l.lane).length;
  const N = world.planets[f.legs[f.leg].to];
  const canStop = !world.auto && f.owner === ui.me && !f.retreat && f.leg < f.legs.length - 1;
  const G = f.goal != null ? world.planets[f.goal] : null;
  const stack = fleetsStackedWith(f), S = stack.length > 1 ? stackSummary(stack) : null;
  const k = stack.indexOf(f) + 1;
  const stackHtml = S ? `<h2>${stack.length} fleets here · ${forceText(S.n, S.v)}</h2>
    ${S.each ? `<p class="hint">${forceLines(S)}</p>` : ''}
    <p class="hint">These fleets are drawn on top of each other on the map. ${CLICK} one to see it.</p>
    <div class="list">${stack.map((o, i) => `<button data-act="fleet" data-fleet="${o.id}"${o === f ? ' aria-current="true" style="outline:2px solid var(--azure);background:rgba(110,190,255,.14)"' : ''}><span class="swatch" style="background:${colorOf(o.owner)}"></span><span>${o === f ? '<b>▶ ' : ''}Fleet ${i + 1}: ${forceText(fleetCount(world, o), fleetWorth(world, o))} → ${esc(world.planets[o.legs[o.leg].to].name)}${o === f ? ' (showing)</b>' : ''}</span><em>${o.owner === null ? 'Militia' : esc(playerName(world, o.owner))}</em></button>`).join('')}</div>` : '';
  const FA = f.adm ? world.admirals?.[f.adm] : null; // 3.0: the admiral leading it
  const slow = slowestOf(f.ships, FA?.ship), row = (d, n, name) => `<tr><td>${name}${slow?.next != null && slow.ids.includes(d) ? ' <span class="tag st-no">slowest</span>' : ''}</td><td>${fmt(n)}</td><td>${(world.designs[d]?.speed ?? 0).toFixed(1)}</td></tr>`;
  const rows = Object.entries(f.ships).map(([d, n]) => row(d, n, esc(world.designs[d].name))).join('');
  return `<h1><span class="swatch" style="background:${colorOf(f.owner)}"></span>${FA ? `Admiral ${esc(FA.name)}'s fleet` : 'Fleet'}${S ? ` ${k} of ${stack.length}` : ''}${FA ? ` <span class="tag">level ${FA.level}</span>` : ''}${f.retreat ? ` <span class="tag">${FA?.recall ? 'going home' : 'retreating'}</span>` : ''}${f.turned != null ? ' <span class="tag">turned back</span>' : ''}</h1>
    <div class="sub">${who(f.owner)}${S ? ` · <span style="color:var(--azure)">fleet ${k} of ${stack.length} here, ${forceText(S.n, S.v)} in all</span>` : ''}</div>
    <dl class="kv">
      <dt>From</dt><dd>${esc(F.name)}</dd>
      <dt>To</dt><dd>${esc(T.name)}</dd>
      ${f.wait != null
        ? `<dt>Holding at</dt><dd>${esc(world.planets[f.legs[f.leg].to].name)}</dd><dt>Battle in</dt><dd data-arrive="${world.sieges.find((x) => x.id === f.wait)?.startsAt ?? world.clock}"></dd>`
        : `<dt>Next stop</dt><dd>${esc(world.planets[f.legs[f.leg].to].name)}, <span data-arrive="${f.next}"></span></dd>`}
      <dt>Arrives in</dt><dd data-arrive="${f.arrive}"></dd>
      ${FA ? `<dt>Orders</dt><dd>${ORDER_TEXT(FA)}</dd>${admiralStatusRow(FA)}<dt>Home</dt><dd>${esc(world.planets[FA.planet].name)}</dd><dt>Admiral's ship</dt><dd>${esc(world.designs[FA.ship]?.name ?? '?')}</dd>` : world.auto && !f.retreat ? `<dt>Plan</dt><dd>${G ? `head for ${esc(G.name)}` : 'the nearest enemy'}</dd>` : ''}
      <dt>Route</dt><dd>${lanes} lane / ${f.legs.length - lanes} space</dd>
      <dt>Speed</dt><dd>${fleetSpeedText(f, slow)}</dd>
      ${slowestRow(f.ships, FA?.ship)}
      <dt>Value</dt><dd>${fmt(fleetWorth(world, f))} cr${FA ? ` <span class="hint">(incl. the admiral's ship, ${fmt(worthOf(world, FA.ship))})</span>` : ''}</dd>
    </dl>
    ${FA && FA.owner === ui.me && !me().eliminated ? `<h2>Orders for Admiral ${esc(FA.name)}</h2>${admiralOrderRows(FA)}` : ''}
    <h2>Ships</h2><table><thead><tr><th>Design</th><th>Ships</th><th>Speed</th></tr></thead><tbody>${FA ? row(FA.ship, 1, flagName(FA.ship)) : ''}${rows}</tbody></table>
    ${stackHtml}
    ${f.legs.length > 1 ? `<p class="hint">Route: ${[f.from, ...f.legs.map((l) => l.to)].map((id, k) => { const N = esc(world.planets[id].name); return k === f.leg + 1 ? `<b>${N}</b>` : N; }).join(' → ')}</p>` : ''}
    <p class="hint">${FA ? `Admirals lead their world's ships one hyperlane at a time, deciding again at every world. Give the admiral orders here, at the world the fleet is at, or at the admiral's home world. At an enemy world the battle starts ${fmtHours(HOLD_MS / HOUR_MS)} after they arrive; if the fleet loses, it falls back home with what's left.`
      : world.auto
      ? `Fleets move by themselves, one hyperlane at a time, and decide again at every world where to go next. At an enemy world the battle starts ${fmtHours(HOLD_MS / HOUR_MS)} after they arrive, so both sides can bring reinforcements; winning takes the world. A fleet that loses falls back to a friendly world nearby.`
      : `Fleets stop at every world on their route. At a world they mean to attack, or where defenders bar the way, the battle starts ${fmtHours(HOLD_MS / HOUR_MS)} after they arrive, so both sides can bring reinforcements. Winning takes the world. Fleets can't be recalled once launched, but a trip through several worlds can be called off: the fleet still reaches its next stop, then goes no further.`}</p>
    <div class="row"><button data-act="goto" data-planet="${T.id}">Show destination</button>${FA ? `<button data-act="goto" data-planet="${FA.planet}">Show the admiral's home</button>` : ''}${canStop ? `<button data-act="stop-fleet" data-fleet="${f.id}" ${busy ? 'disabled' : ''} title="The fleet still arrives at ${esc(N.name)} (and fights there if it isn't yours), then goes no further">${armedStop === f.id ? `${CLICK} again: stop at ${esc(N.name)}` : `Stop at ${esc(N.name)}`}</button>` : ''}</div>`;
}

function alliesText(pid) {
  const lord = lordOf(world, pid), vs = vassalsOf(world, pid);
  return (lord !== null ? `<b>Vassal of ${esc(playerName(world, lord))}</b> · ` : vs.length ? `<b>Lord of ${vs.map((v) => esc(playerName(world, v))).join(', ')}</b> · ` : '') + alliesText0(pid);
}
function alliesText0(pid) {
  const al = world.players.filter((p) => p.id !== pid && allied(world, p.id, pid));
  const peace = world.players.filter((p) => p.id !== pid && !p.eliminated && atPeace(world, p.id, pid));
  return (al.length ? `Allied with ${al.map((p) => esc(p.name)).join(', ')}` : 'No allies') + (peace.length ? ` · at peace with ${peace.map((p) => esc(p.name)).join(', ')}` : '');
}

function overviewPanel() {
  const P = me();
  const mine = world.planets.filter((p) => p.owner === ui.me);
  let html = `<h1><span class="swatch" style="background:${P.color}"></span>${esc(P.name)}</h1>
    <div class="sub">${alliesText(ui.me)}${P.eliminated ? ' · <span style="color:var(--bad)">knocked out</span>' : ''}</div>
    <p class="hint">${CLICK} a world to see it. ${world.admirals ? 'Build shipyards on your worlds: each world with one gets an admiral, who leads the ships built there along the hyperlanes (bright lines). Select a world to give its admiral orders.' : world.auto ? 'Build shipyards on your worlds: the ships they build go and fight by themselves, along the hyperlanes (bright lines). Give a world a destination to aim its fleets.' : `Build shipyards on your worlds; select a world with your ships on it to move them. Hyperlanes (bright lines) are ${HYPERLANE_SPEEDUP}× faster than normal space.`}</p>
    <h2>Your worlds</h2><div class="list">`;
  html += mine.map((p) => `<button data-act="goto" data-planet="${p.id}"><span class="swatch" style="background:${P.color}"></span><span>${esc(p.name)}</span><em>${fmt(worldIncome(world, p))}/h · ${fmt(countYards(p.yards))} yd · ${shipTotal(p)} sh</em></button>`).join('') || '<p class="hint">None.</p>';
  html += '</div>';
  const adms = world.admirals ? admiralsOf(world, ui.me).filter((A) => A.active) : [];
  if (adms.length) {
    html += '<h2>Your admirals</h2><div class="list">';
    html += adms.map((A) => `<button data-act="goto" data-planet="${A.planet}"><span class="swatch" style="background:${P.color}"></span><span>${esc(A.name)} <small>L${A.level}</small>${(() => { const t = admiralStatusShort(A); return t ? `<br><small>${t}</small>` : ''; })()}</span><em>${countShips(admiralShips(world, A))} sh · ${A.fleet !== null ? 'out' : A.at === A.planet ? 'home' : esc(world.planets[A.at].name)}</em></button>`).join('');
    html += '</div>';
  }
  const fleets = world.fleets.filter((f) => f.owner === ui.me);
  if (fleets.length) {
    html += '<h2>Your fleets</h2><div class="list">';
    html += fleets.map((f) => `<button data-act="fleet" data-fleet="${f.id}"><span class="swatch" style="background:${P.color}"></span><span>${fleetCount(world, f)} ship${fleetCount(world, f) === 1 ? '' : 's'} → ${esc(world.planets[f.to].name)}</span><em data-arrive="${f.arrive}"></em></button>`).join('');
    html += '</div>';
  }
  html += '<h2>Players</h2><table class="score"><thead><tr><th>Player</th><th>Worlds</th><th>Income</th><th>Ships</th></tr></thead><tbody>';
  for (const pl of world.players) {
    const worlds = world.planets.filter((p) => p.owner === pl.id).length;
    const ships = world.planets.reduce((a, p) => a + p.garrison.filter((s) => s.owner === pl.id).reduce((b, s) => b + s.n, 0), 0) + world.fleets.filter((f) => f.owner === pl.id).reduce((a, f) => a + countShips(f.ships), 0);
    html += `<tr class="${pl.eliminated ? 'out' : ''}"><td class="who">${who(pl.id)}${pl.id !== ui.me && allied(world, pl.id, ui.me) ? ' <span class="tag">ally</span>' : ''}</td><td>${worlds}</td><td>${fmt(incomeOf(world, pl.id))}</td><td>${fmt(ships)}</td></tr>`;
  }
  return html + '</tbody></table>';
}

// While a pointer is pressed on the panel, the periodic redraw waits (owner, 25 Nov 2026: buttons in lists
// that change often, like stacked fleets, could be rebuilt between press and release and the click was lost).
$('panel').addEventListener('pointerdown', () => { panelPress = true; });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { if (panelPress) { panelPress = false; setTimeout(() => renderPanel(), 0); } });
$('panel').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.tagName === 'INPUT') return;
  const act = b.dataset.act;
  if (act === 'goto') { const P = world.planets[Number(b.dataset.planet)]; cam.x = P.x; cam.y = P.y; cam.zoom = Math.max(cam.zoom, 1.6); select({ kind: 'planet', id: P.id }); }
  else if (act === 'fleet') select({ kind: 'fleet', id: Number(b.dataset.fleet) });
  else if (act === 'yard') { $('yard-count').value = 1; openYardDialog(sel.id, 'yard'); }
  else if (act === 'autob') openAuto(sel.id);
  else if (act === 'mbuild') { const why = mbuildWhy(world.planets[sel.id]); if (why) toast(why, true); else { $('yard-count').value = 1; openYardDialog(sel.id, 'merchant'); } }
  else if (act === 'edit-myard') openYardDialog(sel.id, 'medit', b.dataset.yard);
  else if (act === 'medit-all') openYardDialog(sel.id, 'meditall', b.dataset.design);
  else if (act === 'trade-map') openTradeMap(sel.id);
  else if (act === 'pirates') openPirates(Number(b.dataset.planet));
  else if (act === 'defend') { $('yard-count').value = 1; openYardDialog(sel.id, 'defense'); }
  else if (act === 'arrange') openArranger(sel.id);
  else if (act === 'buy') buyHere(sel.id, b.dataset.kind, Number(b.dataset.n) || 1);
  else if (act === 'species') openSpecies(b.dataset.key);
  else if (act === 'purge') startRebel(sel.id, b.dataset.key);
  else if (act === 'incite') startRebel(sel.id, null);
  else if (act.startsWith('exile-')) exileAct(act, sel, b);
  else if (act === 'fold') { const k = b.dataset.key; ui.folds = ui.folds || {}; if (ui.folds[k]) delete ui.folds[k]; else ui.folds[k] = 1; store.set(UI_KEY, ui); renderPanel(true); }
  else if (act === 'edit-yard') openYardDialog(sel.id, 'edit', b.dataset.yard);
  else if (act === 'edit-all') openYardDialog(sel.id, 'editall', b.dataset.design);
  else if (act === 'adm-order') setAdmOrder(b.dataset.adm, { kind: b.dataset.kind });
  else if (act === 'adm-pick') { const A = world.admirals[b.dataset.adm]; admPick = { aid: A.id, kind: b.dataset.kind }; destPick = A.at ?? world.fleets.find((f) => f.id === A.fleet)?.legs.at(-1).to ?? A.planet; renderPanel(true); }
  else if (act === 'adm-pick-cancel') { admPick = null; destPick = null; renderPanel(true); ordersReturn(); }
  else if (act === 'adm-rename') openRename(null, null, b.dataset.adm);
  else if (act === 'adm-ship') openDesigner(sel.id, 'flagship', b.dataset.adm);
  else if (act === 'adm-ready') setFlag(b.dataset.adm, null);
  else if (act === 'adm-dflt' || act === 'adm-nodflt') setFlagDefault(b.dataset.adm, act === 'adm-dflt');
  else if (act === 'unsell') keepYard(sel.id, b.dataset.yard);
  else if (act === 'stop-fleet') stopTrip(Number(b.dataset.fleet));
  else if (act === 'rally-all') rallyHere(sel.id, true);
  else if (act === 'dest-pick') { destPick = sel.id; renderPanel(true); }
  else if (act === 'dest-pick-cancel') { destPick = null; renderPanel(true); }
  else if (act === 'dest-clear') setDest(sel.id, null);
  else if (act === 'dest-all') destHere(sel.id, true);
  else if (act === 'dest-none') destHere(sel.id, false);
  else if (act === 'rally-none') rallyHere(sel.id, false);
  else if (act === 'rename') openRename(b.dataset.design);
  else if (act === 'rename-planet') openRename(null, sel.id);
  else if (act === 'move') startMove(sel.id);
  else if (act === 'all' || act === 'none') {
    const have = shipsAt(world.planets[move.from], ui.me);
    for (const d of Object.keys(have)) if (world.designs[d].speed >= MIN_FLEET_SPEED) move.ships[d] = act === 'all' ? have[d] : 0;
    refreshPreview(); renderPanel(true);
  } else if (act === 'pick') { move.picking = true; move.to = null; refreshPreview(); renderPanel(true); toast(`${CLICK} a world to send the fleet there.`); }
  else if (act === 'cancel-move') cancelMove();
  else if (act === 'launch') launchMove();
  else if (act === 'use-lanes') { move.lanes = true; move.avoid = false; refreshPreview(); renderPanel(true); }
});
$('panel').addEventListener('change', (e) => {
  if (e.target.dataset.buyn) e.target.value = buyCount(e.target.dataset.buyn, sel.id); // an empty or too big number shows what will be built
  if (e.target.dataset.act === 'rally') setRallyPoint(sel.id, e.target.value === '' ? null : Number(e.target.value));
  if (e.target.dataset.act === 'dest') setDest(sel.id, e.target.value === '' ? null : Number(e.target.value));
  if (e.target.dataset.act === 'adm-foe' && e.target.value !== '') setAdmOrder(e.target.dataset.adm, { kind: 'player', to: Number(e.target.value) });
  if (e.target.dataset.act === 'adm-stance') setAdmStance(e.target.dataset.adm, { [e.target.dataset.key]: e.target.value });
  if (e.target.dataset.act === 'lanes') { move.lanes = e.target.checked; refreshPreview(); renderPanel(true); }
  if (e.target.dataset.act === 'avoid') { move.avoid = e.target.checked; refreshPreview(); renderPanel(true); }
});
$('panel').addEventListener('input', (e) => {
  const kind = e.target.dataset.buyn;
  if (kind) { // how many domes / vats: reprice the button without rebuilding the box being typed in
    if (buyN.planet !== sel.id) buyN = { planet: sel.id, dome: 1, vat: 1 };
    const n = buyN[kind] = Math.max(1, Math.min(MAX_BUILDING_ORDER, Math.floor(Number(e.target.value)) || 1));
    const row = e.target.closest('.buy-row'), b = row.querySelector('button'), q = buyQuote(kind, n);
    b.dataset.n = n; b.textContent = q.text; b.disabled = q.off; row.querySelector('.why').hidden = !q.short;
    return;
  }
  const d = e.target.dataset.ship;
  if (!d || !move) return;
  const have = shipsAt(world.planets[move.from], ui.me)[d] || 0;
  move.ships[d] = Math.max(0, Math.min(have, Math.floor(Number(e.target.value) || 0)));
  refreshPreview();
  // Update the route box without rebuilding the inputs.
  const route = $('panel').querySelector('.route');
  if (route && move.to !== null) {
    const keep = document.activeElement;
    const html = movePanel(world.planets[move.from], shipsAt(world.planets[move.from], ui.me));
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    route.replaceWith(tmp.querySelector('.route'));
    const launch = $('panel').querySelector('[data-act=launch]'), fresh = tmp.querySelector('[data-act=launch]');
    if (launch && fresh) launch.disabled = fresh.disabled;
    keep?.focus();
  }
});

// ------------------------------------------------------------ moving ships
function startMove(from) {
  const have = shipsAt(world.planets[from], ui.me);
  const ships = {};
  for (const [d, n] of Object.entries(have)) ships[d] = world.designs[d].speed >= MIN_FLEET_SPEED ? n : 0;
  move = { from, ships, to: null, lanes: true, avoid: false, picking: true, preview: null, hoverTo: null }; // avoid off by default (owner, Nov 2026)
  renderPanel(true);
  toast(`${CLICK} a world to send the fleet there.`);
}
function cancelMove() { move = null; renderPanel(true); }
function refreshPreview() {
  if (!move) return;
  const to = move.to;
  move.preview = to === null ? (Object.values(move.ships).some((n) => n > 0) ? null : { ok: false, error: 'Pick some ships to send.' }) : previewFleet(world, move.from, to, move.ships, { owner: ui.me, lanes: move.lanes, avoid: move.avoid });
}
function setMoveTarget(to, commit) {
  if (!move) return;
  move.to = to;
  if (commit) move.picking = false;
  refreshPreview();
  if (commit) renderPanel(true);
  // Phones: the panel is short, so bring the Launch button into view once a world is picked.
  if (commit && PHONE.matches) document.querySelector('#panel [data-act=launch]')?.scrollIntoView({ block: 'nearest' });
}
/**
 * Do an action: hot-seat runs the world function here; online sends it to the server, which runs
 * the same function as the logged-in player and sends back the new world.
 */
let acting = false;
async function perform(action, local) {
  if (!ONLINE) return local();
  if (acting) return { ok: false, error: 'Still sending your last order…' };
  acting = true;
  try { return await net.act(action); } finally { acting = false; }
}

/** The defence arranger for one of your worlds (owner, 20 Nov 2026; src/galaxy/arrange.js). */
function openArranger(planetId) {
  const P = world.planets[planetId];
  if (!P || P.owner !== ui.me) return;
  const counts = {}, designs = {};
  for (const g of P.garrison) if (g.owner === ui.me && g.n > 0 && world.designs[g.design]?.fixed) counts[g.design] = (counts[g.design] || 0) + g.n;
  // Every defence design of yours, so blueprints made elsewhere can show their missing pieces.
  for (const [id, D] of Object.entries(world.designs)) if (D.fixed && D.owner === ui.me) designs[id] = { name: D.name, design: designOf(world, id) };
  const lay = layoutAt(world, planetId);
  openArrange({
    title: `Arrange defences at ${P.name}`, designs, counts, layout: lay ? lay.spots.filter((s) => designs[s.d]) : null,
    colors: BLOCK_COLOR, touch: TOUCH, toast,
    save: async (spots) => {
      const r = await perform({ type: 'layout', planet: planetId, spots }, () => setLayout(world, ui.me, planetId, spots));
      if (r.ok) { save(); renderPanel(true); }
      return r;
    },
    blueprints: () => world.blueprints?.[ui.me] || [],
    saveBlueprint: async (name, spots) => { const r = await perform({ type: 'blueprint', name, spots }, () => saveBlueprint(world, ui.me, name, spots)); if (r.ok) save(); return r; },
    deleteBlueprint: async (id) => { const r = await perform({ type: 'unblueprint', id }, () => deleteBlueprint(world, ui.me, id)); if (r.ok) save(); return r; },
    price: (id) => defensePrice(designOf(world, id)),
    credits: () => me().credits,
    buildMissing: async (list) => {
      for (const { id, count } of list) {
        const d = designOf(world, id);
        const r = await perform({ type: 'defend', planet: planetId, design: encodeDesign(d), count }, () => buildDefense(world, ui.me, planetId, d, count));
        if (!r.ok) return r;
      }
      save(); renderPanel(true); renderEvents();
      return { ok: true };
    },
  });
}

async function launchMove() {
  if (busy || !move) return;
  const { from, to, ships, lanes, avoid } = move;
  const r = await perform({ type: 'fleet', from, to, ships, lanes, avoid }, () => sendFleet(world, ui.me, from, to, ships, { lanes, avoid }));
  if (!r.ok) return toast(r.error, true);
  toast(`Fleet launched: arrives at ${world.planets[to].name} in ${fmtHours((r.fleet.arrive - world.clock) / HOUR_MS)}.`);
  move = null;
  select({ kind: 'fleet', id: r.fleet.id });
  save(); renderEvents();
}

async function setRallyPoint(planetId, to) {
  if (busy) return;
  const r = await perform({ type: 'rally', planet: planetId, to }, () => setRally(world, ui.me, planetId, to));
  if (!r.ok) { toast(r.error, true); return renderPanel(true); }
  toast(to === null ? 'Rally point removed: new ships stay here.' : `New ships from ${world.planets[planetId].name} will go to ${world.planets[to].name}.`);
  save(); renderPanel(true); renderEvents();
}
async function setDest(planetId, to) {
  if (busy) return;
  const r = await perform({ type: 'dest', planet: planetId, to }, () => setDestination(world, ui.me, planetId, to));
  if (!r.ok) { toast(r.error, true); return renderPanel(true); }
  toast(to === null ? `Fleets from ${world.planets[planetId].name} go for the nearest enemy.` : `Fleets from ${world.planets[planetId].name} will head for ${world.planets[to].name}.`);
  save(); renderPanel(true); renderEvents();
}
async function destHere(to, on) {
  if (busy) return;
  const r = await perform({ type: 'destAll', to, on }, () => destinationAll(world, ui.me, to, on));
  if (!r.ok) return toast(r.error, true);
  toast(on ? `Fleets from ${r.n} world${r.n === 1 ? '' : 's'} will head for ${world.planets[to].name}.` : `${r.n} world${r.n === 1 ? '' : 's'} stopped sending fleets to ${world.planets[to].name}.`);
  save(); renderPanel(true); renderEvents();
}
async function rallyHere(to, on) {
  if (busy) return;
  const r = await perform({ type: 'rallyAll', to, on }, () => rallyAll(world, ui.me, to, on));
  if (!r.ok) return toast(r.error, true);
  toast(on ? `New ships from ${r.n} world${r.n === 1 ? '' : 's'} will come to ${world.planets[to].name}.` : `${r.n} world${r.n === 1 ? '' : 's'} stopped sending new ships to ${world.planets[to].name}.`);
  save(); renderPanel(true); renderEvents();
}

// Call off the rest of a multi-world trip: the fleet still reaches its next stop. Two clicks.
let armedStop = null;
async function stopTrip(fleetId) {
  if (busy) return;
  if (armedStop !== fleetId) {
    armedStop = fleetId; renderPanel(true);
    setTimeout(() => { if (armedStop === fleetId) { armedStop = null; renderPanel(true); } }, 3000);
    return;
  }
  armedStop = null;
  const r = await perform({ type: 'stop', fleet: fleetId }, () => stopFleet(world, ui.me, fleetId));
  if (!r.ok) return toast(r.error, true);
  toast(`Trip called off: the fleet stops at ${world.planets[r.stop].name}.`);
  save(); renderPanel(true); renderEvents(); updateTop();
}

// ------------------------------------------------------------ admirals (3.0)
async function setAdmOrder(aid, order) {
  if (busy) return;
  const r = await perform({ type: 'admiral', admiral: aid, order }, () => setAdmiralOrder(world, ui.me, aid, order));
  if (!r.ok) { toast(r.error, true); return renderPanel(true); }
  const A = world.admirals[aid];
  // (19 Dec 2026: and at once what the admiral makes of it, when that isn't simply doing it)
  const st = admiralStatus(A), plain = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  toast(`Admiral ${A.name}: ${plain(ORDER_NAME(A.recall ? { kind: 'home' } : A.order || {}))}.${st && st.cls !== 'st-yes' && !st.free ? ` ${st.tag}: ${plain(st.text)}` : ''}`);
  save(); renderPanel(true); renderEvents();
}
async function setAdmStance(aid, o) { // one admiral's ship, or 'all'
  if (busy) return false;
  const r = await perform({ type: 'admiralStance', admiral: aid, ...o }, () => setAdmiralStance(world, ui.me, aid, o));
  if (!r.ok) { toast(r.error, true); renderPanel(true); return false; }
  const whose = aid === 'all' ? 'Every admiral\'s ship' : `Admiral ${world.admirals[aid].name}'s ship`;
  toast(o.stance !== undefined ? `${whose} now fights as ${STANCE_INFO[o.stance].label}, from its next battle.`
    : `${whose} now starts at ${PLACE_INFO[o.place].label.toLowerCase()}, from its next battle.`);
  save(); renderPanel(true);
  return true;
}
async function setFlag(aid, design) {
  if (busy) return false;
  const r = await perform({ type: 'flagship', admiral: aid, design: design ? encodeDesign(design) : null }, () => setFlagship(world, ui.me, aid, design));
  if (!r.ok) { toast(r.error, true); return false; }
  const A = world.admirals[aid];
  toast(`Admiral ${A.name} commands the ${world.designs[A.ship].name} from the next battle.`);
  save(); renderPanel(true); renderEvents();
  return true;
}

async function setFlagDefault(aid, on) {
  if (busy) return;
  const r = await perform({ type: 'flagshipDefault', admiral: aid, on }, () => setFlagshipDefault(world, ui.me, aid, on));
  if (!r.ok) { toast(r.error, true); return; }
  const A = world.admirals[aid];
  toast(on ? `${world.designs[A.ship].name} is your default design for level ${A.level}${r.n ? ` (${r.n} more admiral${r.n > 1 ? 's' : ''} changed to it)` : ''}.` : `Level ${A.level} has no default design now: admirals reaching it get the ready-made ship.`);
  save(); renderPanel(true); renderEvents();
}

async function setLevel(level, design) { // Admiral designs: the default ship for a level (null = none)
  if (busy) return false;
  const r = await perform({ type: 'levelDesign', level, design: design ? encodeDesign(design) : null }, () => setLevelDesign(world, ui.me, level, design));
  if (!r.ok) { toast(r.error, true); return false; }
  toast(design ? `${design.name || 'Unnamed'} is your ship for level ${level} admirals${r.n ? ` (${r.n} admiral${r.n > 1 ? 's' : ''} changed to it)` : ''}.` : `Level ${level} has no design of yours now: admirals reaching it get the ready-made ship, or keep one you made by hand.`);
  save(); renderPanel(true); renderEvents();
  return true;
}

// ------------------------------------------------------------ shipyards
async function editYard(planetId, yardId, design) {
  const r = await perform({ type: 'edit', planet: planetId, yard: yardId, design: encodeDesign(design) }, () => editShipyard(world, ui.me, planetId, yardId, design));
  if (!r.ok) { toast(r.error, true); return false; }
  toast(`The shipyard at ${world.planets[planetId].name} builds ${design.name} in ${fmtHours(EDIT_HOURS)}${r.price ? ` (${fmt(r.price)} cr paid)` : ''}.`);
  save(); renderPanel(true); renderEvents(); updateTop();
  return true;
}
async function editAllYards(planetId, fromId, design) { // 14 Dec 2026: every shipyard of one design at once
  const r = await perform({ type: 'editall', planet: planetId, from: fromId, design: encodeDesign(design) }, () => editShipyards(world, ui.me, planetId, fromId, design));
  if (!r.ok) { toast(r.error, true); return false; }
  toast(`${fmt(r.n)} shipyards at ${world.planets[planetId].name} build ${design.name} in ${fmtHours(EDIT_HOURS)}${r.price ? ` (${fmt(r.price)} cr paid)` : ''}.`);
  save(); renderPanel(true); renderEvents(); updateTop();
  return true;
}
let armedSell = null;
async function sellYard(planetId, yardId) {
  const P = world.planets[planetId], y = P.yards.find((x) => x.id === yardId);
  if (!y || busy) return;
  // Two clicks to sell (no confirm(): hosts like the artifact viewer block it).
  if (armedSell !== yardId) {
    armedSell = yardId;
    const b = $('panel').querySelector(`[data-act=sell][data-yard="${yardId}"]`);
    if (b) b.textContent = `${CLICK} again: sell (next sale in ${SELL_GAP_HOURS} h)`;
    setTimeout(() => { if (armedSell === yardId) { armedSell = null; renderPanel(true); } }, 3000);
    return;
  }
  armedSell = null;
  const r = await perform({ type: 'sell', planet: planetId, yard: yardId }, () => sellShipyard(world, ui.me, planetId, yardId));
  if (!r.ok) return toast(r.error, true);
  toast(`Selling: it has stopped building, and ${fmt(r.refund)} credits come in ${fmtHours(SELL_HOURS)}. Your next sale can start in ${SELL_GAP_HOURS} hours.`);
  save(); renderPanel(true); renderEvents(); updateTop();
}
async function keepYard(planetId, yardId) {
  if (busy) return;
  const r = await perform({ type: 'unsell', planet: planetId, yard: yardId }, () => cancelSale(world, ui.me, planetId, yardId));
  if (!r.ok) return toast(r.error, true);
  toast('Sale called off: the shipyard is building again, and you can sell one again as before.');
  save(); renderPanel(true); renderEvents(); updateTop();
}

// Rename a design, or a world you hold (planetId): a small dialog (no prompt(): some hosts block it).
let renameDlg = null;
function openRename(designId, planetId = null, admiralId = null, species = false) {
  const P = planetId === null ? null : world.planets[planetId];
  const A = admiralId ? world.admirals[admiralId] : null;
  const S = species ? world.species?.[playerSpecies(ui.me)] : null;
  const d = S ? { name: S.name } : A ? { name: A.name } : P ? { name: P.name } : world.designs[designId];
  if (!d) return;
  if (!renameDlg) {
    renameDlg = document.createElement('dialog');
    renameDlg.className = 'rename-dlg';
    renameDlg.innerHTML = `<form method="dialog"><h3>Rename ship design</h3><input id="rename-input" maxlength="40" autocomplete="off" style="width:100%">
      <p class="hint">The new name shows on every shipyard, garrison and fleet with this design.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button value="cancel" class="small">Cancel</button><button value="ok" class="small go">Rename</button></div></form>`;
    document.body.appendChild(renameDlg);
  }
  const input = renameDlg.querySelector('#rename-input');
  renameDlg.querySelector('h3').textContent = S ? 'Rename your species' : A ? 'Rename admiral' : P ? 'Rename world' : 'Rename ship design';
  renameDlg.querySelector('.hint').textContent = S ? 'Everyone sees it wherever your citizens live. Up to 30 characters; it can\'t match another species.' : A ? 'Everyone sees the admiral\'s name in the battle log. Up to 30 characters.' : P ? 'Everyone sees the new name on the map. Up to 24 characters; it can\'t match another world\'s name.' : 'The new name shows on every shipyard, garrison and fleet with this design.';
  input.maxLength = S || A ? 30 : P ? 24 : 40;
  input.value = d.name;
  renameDlg.onclose = async () => {
    if (renameDlg.returnValue !== 'ok') return;
    const name = input.value.trim();
    if (!name || name === d.name) return;
    const r = S ? await perform({ type: 'speciesName', name }, () => renameSpecies(world, ui.me, name))
      : A ? await perform({ type: 'renameAdmiral', admiral: A.id, name }, () => renameAdmiral(world, ui.me, A.id, name))
      : P ? await perform({ type: 'renamePlanet', planet: P.id, name }, () => renamePlanet(world, ui.me, P.id, name))
      : await perform({ type: 'rename', design: designId, name }, () => renameDesign(world, ui.me, designId, name));
    if (!r.ok) return toast(r.error, true);
    toast(`Renamed to “${r.name}”.`);
    save(); renderPanel(true); renderEvents(); if ($('species').open) renderSpecies();
  };
  renameDlg.returnValue = '';
  renameDlg.showModal();
  input.select();
}

// ------------------------------------------------------------ 3.0: citizens, species, starting world
async function buyHere(planetId, kind, n) {
  const r = await perform({ type: 'buy', planet: planetId, kind, count: n }, () => buyBuildings(world, ui.me, planetId, kind, n));
  if (!r.ok) return toast(r.error, true);
  const what = kind === 'dome' ? (n === 1 ? 'A biosphere dome' : `${n} biosphere domes`) : (n === 1 ? 'A cloning vat' : `${n} cloning vats`);
  toast(`${what} built at ${world.planets[planetId].name} (${r.free ? `${fmt(r.free)} free from robbed merchants, ` : ''}${fmt(r.price)} cr).`);
  if (buyN.planet === planetId) buyN[kind] = 1; // so a second press can't repeat a big order by accident
  save(); renderPanel(true);
}

/** Where a species lives: [{ P, n }] (most first) and its total. */
function speciesCensus(key) {
  const at = [];
  let n = 0;
  for (const P of world.planets) { const c = world.citizens?.[P.id]?.p[key] || 0; if (c >= 0.5) { at.push({ P, n: c }); n += c; } }
  return { at: at.sort((a, b) => b.n - a.n), n };
}
let speciesFocus = null;
/** The Species window: yours (picture, name) and everyone else's. key: a species to show first. */
function openSpecies(key = null) {
  if (!world.species) return toast('This galaxy has no species: it was started before version 3.', true);
  speciesFocus = key;
  renderSpecies();
  if (!$('species').open) $('species').showModal();
}
function renderSpecies() {
  const mineKey = playerSpecies(ui.me), S = world.species[mineKey];
  let html = '';
  const focus = speciesFocus && speciesFocus !== mineKey ? world.species[speciesFocus] : null;
  if (focus) {
    const c = speciesCensus(speciesFocus);
    html += `<div class="sp-card big">${portraitHTML(world, speciesFocus, 128)}<div><h2>${esc(focus.name)}</h2><p class="hint" style="font-size:13px;color:var(--ink)">${focus.owner === null ? 'Natives of this galaxy. They pay no royalties to anyone, only tax to whoever holds their world.' : `${who(focus.owner)}'s species. Wherever they live, each pays ${who(focus.owner)} ${CITIZEN_ROYALTY} cr/h in royalties.`}</p>
      <p class="hint">${fmt(c.n)} citizens on ${c.at.length} world${c.at.length === 1 ? '' : 's'}${c.at.length ? `: ${c.at.slice(0, 8).map(({ P, n }) => `${esc(P.name)} ${fmt(n)}`).join(', ')}${c.at.length > 8 ? '…' : ''}` : ''}</p></div></div>`;
  }
  html += populationHTML();
  if (S) {
    const c = speciesCensus(mineKey), roy = c.n * CITIZEN_ROYALTY;
    html += `<h2>Your species</h2><div class="sp-card big">${portraitHTML(world, mineKey, 128)}<div><h2>${esc(S.name)}</h2>
      <p class="hint">${traitOf(world, ui.me) ? `<b>${esc(TRAITS[traitOf(world, ui.me)].name)}:</b> ${esc(TRAITS[traitOf(world, ui.me)].blurb)}` : mayChooseTrait(world, ui.me) ? '<button class="small go" id="sp-trait">Choose your species\' trait…</button>' : ''}</p>
      <p class="hint">${fmt(c.n)} of your citizens live on ${c.at.length} world${c.at.length === 1 ? '' : 's'}, paying you ${fmt(roy)} cr/h in royalties (on top of tax from the worlds you hold). Everyone can see your species' name and picture.</p>
      <div class="row"><button class="small" id="sp-rename">Rename</button><button class="small go" id="sp-upload">${S.img ? 'Change picture…' : 'Upload a picture…'}</button>${S.img && !ONLINE ? '<button class="small" id="sp-unpic">Remove picture</button>' : ''}</div>
      <p class="hint">Pictures are cropped to a square and shrunk to 256×256 before they're sent. The organiser can remove one that isn't suitable.</p></div></div>`;
  }
  html += '<h2>Every player\'s species</h2><div class="sp-grid">';
  for (const pl of world.players) {
    const k = playerSpecies(pl.id), sp = world.species[k];
    if (!sp || pl.claimed === false) continue;
    const c = speciesCensus(k);
    html += `<button class="sp-card" data-sp="${esc(k)}">${portraitHTML(world, k, 64)}<span><b>${esc(sp.name)}</b>${TRAITS[sp.trait] ? `<span class="trait-tag" title="${esc(TRAITS[sp.trait].blurb)}">${esc(TRAITS[sp.trait].name)}</span>` : ''}<br>${who(pl.id)}<br><span class="hint">${fmt(c.n)} citizens · ${fmt(incomeOf(world, pl.id))} cr/h income</span></span></button>`;
  }
  html += '</div>';
  const natives = Object.keys(world.species).filter((k) => world.species[k].owner === null && speciesCensus(k).n >= 0.5).length;
  html += `<p class="hint">Plus ${natives} native species living on worlds across the galaxy. Your own species only starts on your home world: to bring it to a world you take, build cloning vats there.</p>`;
  $('species-body').innerHTML = html;
}
$('species-btn').addEventListener('click', () => openSpecies());

// Population (owner, 18 Dec 2026: "a population menu (combine it with species) … that shows how pop growth/housing/and
// the ability to buy domes and vats cause it's tedious having to go to each world and see if they need more housing"):
// every world you hold in one list, fullest first, with its growth and Build buttons for domes and vats.
let popN = 1; // how many domes / vats each button in the list builds (back to 1 after a build, as on the world panel)
const popLevel = (g) => (g.room < 1 ? 'full' : g.room < g.house * 0.1 ? 'near' : 'ok');
function populationHTML() {
  if (me().eliminated) return '';
  const rows = [];
  for (const P of world.planets) {
    const C = P.owner === ui.me ? world.citizens?.[P.id] : null;
    if (C) rows.push({ P, C, g: popNow(P, C) });
  }
  if (!rows.length) return '';
  const rank = { full: 0, near: 1, ok: 2 };
  rows.sort((a, b) => rank[popLevel(a.g)] - rank[popLevel(b.g)] || b.g.tot / Math.max(1, b.g.house) - a.g.tot / Math.max(1, a.g.house));
  const sum = (f) => rows.reduce((a, r) => a + f(r), 0);
  const tot = sum((r) => r.g.tot), house = sum((r) => r.g.house), grow = sum((r) => r.g.grow);
  const nFull = rows.filter((r) => popLevel(r.g) === 'full').length, nNear = rows.filter((r) => popLevel(r.g) === 'near').length;
  const domeMs = AUTO_DOME_HOURS * HOUR_MS, nextDome = (Math.floor(world.clock / domeMs) + 1) * domeMs;
  const dq = buyQuote('dome', popN), vq = buyQuote('vat', popN);
  let h = `<h2>Your worlds' population</h2>
    <p class="hint">${fmt(tot)} citizens in housing for ${fmt(house)} on ${rows.length} world${rows.length === 1 ? '' : 's'}, growing about <b>+${fmt(grow)}</b> an hour. ${nFull ? `<b class="pop-full">${nFull} full</b>${nNear ? ', ' : ''}` : ''}${nNear ? `<b class="pop-near">${nNear} nearly full</b>` : ''}${nFull || nNear ? ': they grow again when they get more domes. ' : 'None are full. '}Every world gets a free dome every ${AUTO_DOME_HOURS} h (next in <span data-arrive="${nextDome}"></span>).</p>
    <div class="pop-build"><label>Each button builds <input type="number" id="pop-n" inputmode="numeric" min="1" max="${MAX_BUILDING_ORDER}" step="1" value="${popN}" aria-label="How many domes or vats each button builds"></label>
      <span class="hint">Dome ${fmt(DOME_PRICE)} cr (housing for ${DOME_CAPACITY})${dq.tech ? '' : ', not researched yet'} · Vat ${fmt(VAT_PRICE)} cr (${VAT_RATE} of your species an hour)${vq.tech ? '' : ', not researched yet'}${me().freeVats ? ` · ${fmt(me().freeVats)} free vat${me().freeVats === 1 ? '' : 's'}` : ''}</span></div>
    <div class="pop-list"><div class="pop-row pop-headrow"><span>World</span><span>Citizens / housing</span><span>Growth</span><span>Build</span></div>`;
  for (const { P, C, g } of rows) {
    const lv = popLevel(g), pct = Math.min(100, Math.round((g.tot / Math.max(1, g.house)) * 100));
    const state = lv === 'full' ? '<b class="pop-full">Full</b>' : lv === 'near' ? `<b class="pop-near">Room for ${fmt(g.room)}</b>` : `Room for ${fmt(g.room)}`;
    const growTxt = g.grow <= 0 ? (lv === 'full' ? 'needs domes' : g.tot <= 0 ? 'nobody to grow: build a vat' : '0') : `+${g.grow < 10 ? g.grow.toFixed(1) : fmt(g.grow)}/h`;
    h += `<div class="pop-row ${lv}"><span><button class="linkish" data-pgoto="${P.id}" title="Show this world on the map">${esc(P.name)}</button><br><span class="hint">${fmt(C.d)} dome${C.d === 1 ? '' : 's'} · ${fmt(C.v)} vat${C.v === 1 ? '' : 's'}</span></span>
      <span>${fmt(g.tot)} / ${fmt(g.house)} <span class="hint">${state}</span><span class="pop-bar"><i style="width:${pct}%"></i></span></span>
      <span>${growTxt}</span>
      <span class="pop-btns"><button class="small go" data-pbuy="dome" data-planet="${P.id}" ${dq.off ? 'disabled' : ''} title="${dq.tech ? `${dq.text} (biosphere dome${popN === 1 ? '' : 's'})` : 'Research Biosphere domes first'}">+${fmt(popN)} dome${popN === 1 ? '' : 's'}</button><button class="small" data-pbuy="vat" data-planet="${P.id}" ${vq.off ? 'disabled' : ''} title="${vq.tech ? `${vq.text} (cloning vat${popN === 1 ? '' : 's'})` : 'Research Cloning vats first'}">+${fmt(popN)} vat${popN === 1 ? '' : 's'}</button></span></div>`;
  }
  h += `</div><p class="hint">${dq.short || vq.short ? 'Greyed out: not enough credits. ' : ''}Cloning vats need empty housing to work and are destroyed if the world is taken; domes and citizens stay.</p>`;
  return h;
}
// Keep the list up to date while the window is open (citizens grow, free domes go up, credits come in).
let popSig = '';
function refreshSpecies() {
  const d = $('species');
  if (!d.open || d.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  const sig = [busy, Math.floor(me().credits / 500), Object.keys(world.research?.p?.[ui.me]?.done || {}).length, me().freeVats || 0,
    ...world.planets.filter((P) => P.owner === ui.me).map((P) => { const C = world.citizens?.[P.id]; return C ? `${P.id}:${C.d}:${C.v}:${Math.floor(popOf(C))}` : ''; })].join('|');
  if (sig === popSig) return;
  popSig = sig;
  const top = $('species-body').scrollTop;
  renderSpecies();
  $('species-body').scrollTop = top;
}

// ------------------------------------------------------------ 3.0 research (owner, 7 Dec 2026)
// A tree that researches itself (weapons first, in a random order fixed per game) unless you pick what's next. Point
// defence first, then two branches: weapons (cannons, auto guns, guided missiles, fighter bays → plasma, flak, shields →
// Doomsday) and economy (biosphere domes → cloning vats → merchant shipyards → pirates). Anything not researched is greyed out.
const START_BLOCKS = 'Lasers · Missile launchers (rockets) · Thrusters · Mega thrusters · Gigathrusters · Terathrusters · Armour · Heavy armour · Frame · Hub';
let researchSig = '', researchDoneN = null, researchFor = null;
function openResearch() {
  if (!researchOn(world)) return toast('This galaxy has no research: it was started before research went in, so everything is open.', true);
  researchSig = '';
  renderResearch();
  if (!$('research').open) $('research').showModal();
}
function rsCard(x, v) {
  const left = x.total - x.ms, pct = Math.round((x.ms / x.total) * 100);
  const needs = x.needs.filter((n) => v.techs.find((t) => t.key === n).state !== 'done').map((n) => TECH[n].name).join(', ');
  const st = x.state === 'done' ? `✓ Researched${x.doneAt != null ? ` (${clockText(x.doneAt)})` : ''}`
    : x.state === 'cur' ? `Researching: ${inText(v.ends - world.clock)} left${x.path ? ` · on the way to ${esc(TECH[v.next].name)}` : ''}`
    : x.state === 'next' ? `Your pick${x.ms ? ` · ${pct}% done` : ''}${needs ? ` · researching what it needs first, ready in about ${inText(v.nextLeft)}` : ''}`
    : x.path ? `On the way to ${esc(TECH[v.next].name)}${x.ms ? ` · ${pct}% done` : ''}`
    : x.state === 'open' ? (x.ms ? `Paused at ${pct}% · ${inText(left)} left` : 'Ready to research')
    : `Needs ${needs} · about ${inText(x.left)} with what it needs`;
  // 10 Dec 2026 (owner): any item can be picked; one that needs research first gets it first, by itself.
  const can = !me().eliminated && x.state !== 'done' && x.state !== 'cur';
  const nowTip = x.state === 'locked' ? `Start on it now: first ${needs}, then this (about ${inText(x.left)}). What you're researching keeps its progress` : 'Switch to this now: what you\'re researching keeps its progress';
  const btns = can ? `<div class="row"><button class="small go" data-rs="now" data-k="${x.key}" ${busy ? 'disabled' : ''} title="${nowTip}">Research now</button>${x.state === 'next' ? `<button class="small" data-rs="clear" ${busy ? 'disabled' : ''} title="Let research pick for you again">Don't pick it</button>` : `<button class="small" data-rs="next" data-k="${x.key}" ${busy ? 'disabled' : ''} title="${x.state === 'locked' ? 'When the current one is done, research what this needs, then this' : 'Research this when the current one is done'}">Next</button>`}</div>` : '';
  const bar = x.state !== 'done' && x.ms > 0 ? `<div class="bar"><i style="width:${pct}%"></i></div>` : '';
  return `<div class="rs-card ${x.state}${x.path ? ' path' : ''}"><span class="t">${x.hours} h</span><b>${esc(x.name)}</b><p>${esc(x.what)}</p><div class="st">${st}</div>${bar}${btns}</div>`;
}
function renderResearch() {
  const v = researchView(world, ui.me);
  if (!v) { $('research-body').innerHTML = '<p class="hint">You have no research in this galaxy.</p>'; return; }
  const by = Object.fromEntries(v.techs.map((x) => [x.key, x]));
  const cur = v.cur ? by[v.cur] : null, done = v.techs.filter((x) => x.state === 'done').length;
  const leftAll = v.techs.reduce((s, x) => s + (x.total - x.ms), 0);
  let h = `<div class="rs-sum">${cur ? `Researching <b>${esc(cur.name)}</b>: done in <b>${inText(v.ends - world.clock)}</b>.<div class="bar" style="height:4px;background:rgba(255,255,255,.08);margin-top:6px"><i style="display:block;height:100%;width:${Math.round((cur.ms / cur.total) * 100)}%;background:var(--azure)"></i></div>` : '<b>Everything is researched.</b>'}
    <div class="rs-line hint">${v.next ? `Your pick: <b>${esc(TECH[v.next].name)}</b>${v.techs.some((x) => x.path && x.key !== v.next && x.state !== 'cur') || cur?.path ? `, after what it needs (${v.techs.filter((x) => x.path && x.key !== v.next).map((x) => esc(x.name)).join(', ')}): ready in about <b>${inText(v.nextLeft)}</b>` : ''}.` : cur ? 'Next: picked for you (weapons first, then economy). Pick one yourself with <b>Next</b> or <b>Research now</b>.' : ''} ${done} of ${v.techs.length} researched${leftAll > 0 ? ` · the rest takes ${inText(leftAll)}` : ''}.</div></div>`;
  h += `<div class="rs-start">Researched from the start: ${START_BLOCKS.split(' · ').map((x) => `<span>${esc(x)}</span>`).join('')}</div>`;
  h += `<div class="rs-root">${rsCard(by.pd, v)}</div>`;
  const lane = (name, cols) => `<div class="rs-lane${cols.length > 4 ? ' long' : ''}"><h4>${name}</h4>${cols.map((c) => `<div class="rs-col">${c.map((k) => rsCard(by[k], v)).join('')}</div>`).join('<div class="rs-arrow">→</div>')}</div>`;
  h += lane('Weapons', [['cannon', 'auto', 'guided', 'bay'], ['plasma', 'flak', 'shield', 'horror'], ['doomsday']]);
  h += lane('Economy', [['dome'], ['vats'], ['merchant'], ['pirates'], ['gov']]);
  if (by.gov) h += govSection(by.gov.state === 'done');
  h += `<p class="hint">Research never stops: when one finishes the next starts by itself. Each weapons step opens once every item before it is done. You can pick <b>any</b> item, even one that needs others first: research then does what it needs first, by itself, and then it. Anything not researched yet is greyed out in the designers and can't be built; ships you already have keep their weapons. ${CLICK} <b>Research now</b> to switch (the one you leave keeps its progress) or <b>Next</b> to queue it.</p>`;
  $('research-body').innerHTML = h;
}
// 3.0 governments (owner, 7 Dec 2026): picked here once Government is researched. Since 11 Dec 2026 the choice is permanent.
let govArm = null; // a government button clicked once (click again to confirm: it can't be changed)
function govSection(open) {
  const cur = govOf(world, ui.me), sw = govSwitch(world, ui.me), chosen = !!world.gov?.[ui.me];
  let h = `<h3 style="margin:14px 0 6px">Government</h3>`;
  if (!open) h += '<p class="hint">Research <b>Government</b> (after Pirates) to choose how your empire is run. The choice is for good.</p>';
  else h += `<p class="hint">${chosen ? `Your government: <b>${esc(GOV[cur].name)}</b>, for good.${sw ? ` The change to <b>${esc(GOV[sw.to].name)}</b> you started earlier still happens in <span data-arrive="${sw.at}"></span>, then it stays for good.` : ''}` : '<b>Choose carefully: your government is permanent.</b> Each one gives its own bonus and unlocks its own summoning block for your ships.'}</p>`;
  h += '<div class="gov-row">';
  for (const g of GOVS) {
    const state = g.key === cur ? 'cur' : sw?.to === g.key ? 'next' : open && !chosen ? 'open' : 'locked';
    const label = chosen ? '' : govArm === g.key ? 'Click again: choose for good' : 'Choose…';
    const btn = open && label && !me().eliminated ? `<div class="row"><button class="small ${govArm === g.key ? 'go' : ''}" data-gov="${g.key}" ${busy ? 'disabled' : ''}>${label}</button></div>` : '';
    const st = state === 'cur' ? '✓ In force' : state === 'next' ? 'Coming in' : '';
    const unit = g.unit ? `<p class="t">Unlocks: ${esc(g.unit)}</p>` : '';
    h += `<div class="rs-card ${state === 'open' ? '' : state}"><b>${esc(g.name)}</b><span class="t">${esc(g.short)}</span><p>${esc(g.what)}</p>${unit}${st ? `<div class="st">${st}</div>` : ''}${btn}</div>`;
  }
  h += '</div>';
  const others = world.players.filter((p) => p.id !== ui.me && p.claimed !== false && govOf(world, p.id));
  if (others.length) h += `<p class="hint">Other governments: ${others.map((p) => `${who(p.id)} ${esc(GOV[govOf(world, p.id)].name)}`).join(' · ')}</p>`;
  return h;
}
function syncResearch() {
  const on = researchOn(world) && !!world.research.p[ui.me];
  $('research-btn').hidden = !on;
  if (!on) return;
  const v = researchView(world, ui.me);
  $('research-now').textContent = v.cur ? `${TECH[v.cur].name} ${inText(v.ends - world.clock)}` : '✓';
  const doneN = v.techs.filter((x) => x.state === 'done').length;
  if (researchFor !== ui.me) { researchFor = ui.me; researchDoneN = null; } // hot-seat: another player picked
  if (researchDoneN !== null && doneN > researchDoneN) {
    const last = v.techs.filter((x) => x.state === 'done').sort((a, b) => b.doneAt - a.doneAt)[0];
    toast(`Research finished: ${last.name}.${v.cur ? ` Now researching ${TECH[v.cur].name}.` : ' Everything is researched.'}`);
  }
  researchDoneN = doneN;
  if ($('research').open) {
    const sig = `${Math.floor(world.clock / 60000)}|${v.cur}|${v.next}|${doneN}|${busy}|${govOf(world, ui.me)}|${govSwitch(world, ui.me)?.to}|${govArm}`;
    if (sig !== researchSig) { researchSig = sig; renderResearch(); }
  }
}
$('research-btn').addEventListener('click', () => openResearch());
$('research-close').addEventListener('click', () => $('research').close());
$('research-body').addEventListener('click', async (e) => {
  const gb = e.target.closest('[data-gov]');
  if (gb) {
    const key = gb.dataset.gov;
    if (govArm !== key) { govArm = key; researchSig = ''; renderResearch(); return; }
    govArm = null;
    const r = await perform({ type: 'government', gov: key }, () => chooseGovernment(world, ui.me, key));
    if (!r.ok) return toast(r.error, true);
    toast(`You now have the ${GOV[key].name}, for good.`);
    save(); researchSig = ''; renderResearch(); renderPanel(true);
    return;
  }
  const b = e.target.closest('[data-rs]');
  if (!b) return;
  const kind = b.dataset.rs, key = kind === 'clear' ? null : b.dataset.k, now = kind === 'now';
  const r = await perform({ type: 'research', tech: key, now }, () => chooseResearch(world, ui.me, key, now));
  if (!r.ok) return toast(r.error, true);
  const R0 = world.research.p[ui.me], via = key && R0.next === key && R0.cur !== key; // 10 Dec 2026: a pick that needs research first
  toast(key === null ? 'Research picks for you again.' : now ? (via ? `Researching ${TECH[R0.cur].name} on the way to ${TECH[key].name}.` : `Researching ${TECH[key].name} now.`) : `${TECH[key].name} is next${techOpen(world, ui.me, key) ? '' : ' (what it needs first)'}.`);
  save(); researchSig = ''; renderResearch(); syncResearch();
});
$('species-close').addEventListener('click', () => $('species').close());
$('species-body').addEventListener('click', (e) => {
  const card = e.target.closest('[data-sp]');
  if (card) { speciesFocus = card.dataset.sp; renderSpecies(); $('species-body').scrollTop = 0; return; }
  const pb = e.target.closest('[data-pbuy]');
  if (pb) return buyHere(Number(pb.dataset.planet), pb.dataset.pbuy, popN).then(() => { popN = 1; popSig = ''; refreshSpecies(); });
  const pg = e.target.closest('[data-pgoto]');
  if (pg) { const P = world.planets[Number(pg.dataset.pgoto)]; $('species').close(); cam.x = P.x; cam.y = P.y; cam.zoom = Math.max(cam.zoom, 1.6); return select({ kind: 'planet', id: P.id }); }
  if (e.target.id === 'sp-trait') { $('species').close(); return maybeOfferTrait(); }
  if (e.target.id === 'sp-rename') return openRename(null, null, null, true);
  if (e.target.id === 'sp-upload') return $('sp-file').click();
  if (e.target.id === 'sp-unpic') { setSpeciesPortrait(world, ui.me, null); save(); renderSpecies(); }
});
$('species-body').addEventListener('input', (e) => {
  if (e.target.id !== 'pop-n') return;
  const n = Math.floor(Number(e.target.value));
  if (!(n >= 1 && n <= MAX_BUILDING_ORDER)) return;
  popN = n; // the buttons change in place, so the box keeps the typing (the whole list redraws when it loses focus)
  for (const b of $('species-body').querySelectorAll('[data-pbuy]')) {
    const q = buyQuote(b.dataset.pbuy, n), dome = b.dataset.pbuy === 'dome';
    b.textContent = `+${fmt(n)} ${dome ? 'dome' : 'vat'}${n === 1 ? '' : 's'}`;
    b.disabled = q.off;
    if (q.tech) b.title = `${q.text} (${dome ? 'biosphere dome' : 'cloning vat'}${n === 1 ? '' : 's'})`;
  }
});
$('species-body').addEventListener('change', (e) => { if (e.target.id === 'pop-n') { e.target.value = popN; popSig = ''; } });
$('sp-file').addEventListener('change', async () => {
  const f = $('sp-file').files[0];
  $('sp-file').value = '';
  if (!f) return;
  let pic;
  try { pic = await shrinkPicture(f); } catch (err) { return toast(err.message, true); }
  if (ONLINE) {
    const r = await net.portrait(pic.base64);
    if (!r.ok) return toast(r.error, true);
    world.species[playerSpecies(ui.me)].img = r.img; // the server's update follows
  } else { setSpeciesPortrait(world, ui.me, pic.dataUrl); save(); }
  toast('Picture saved. Everyone can see it now.');
  if ($('species').open) renderSpecies();
  renderPanel(true);
});

// Owner, 7 Dec 2026: "when a player joins the game they can choose their own planet out of the starting planets".
let homePickSel = null;
function maybeOfferHome() {
  if (!world || !world.citizens || !mayChooseHome(world, ui.me) || $('claim').open || $('homepick').open) return;
  if (isOpenSeat(world, ui.me)) return; // name and colour first
  const ch = homeChoices(world, ui.me);
  if (ch.length < 2) return;
  homePickSel = me().home;
  renderHomePick();
  $('homepick').showModal();
}
function renderHomePick() {
  const ch = homeChoices(world, ui.me);
  if (!ch.includes(homePickSel)) homePickSel = me().home;
  const R = world.radius * 1.08;
  const lanes = world.lanes.map(([a, b]) => { const A = world.planets[a], B = world.planets[b]; return `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/>`; }).join('');
  const dots = world.planets.map((P) => {
    const can = ch.includes(P.id), on = P.id === homePickSel, home = P.home >= 0;
    const fill = can ? (on ? colorOf(ui.me) : '#cfe3ff') : home ? colorOf(P.owner) : '#4b5872';
    return `<circle cx="${P.x}" cy="${P.y}" r="${home ? R * 0.03 : R * 0.016}" fill="${fill}"${can ? ` data-home="${P.id}" class="pick${on ? ' on' : ''}"` : ''}><title>${esc(P.name)}${can ? '' : home ? ` (${esc(playerName(world, P.owner))})` : ''}</title></circle>`;
  }).join('');
  $('homepick-map').setAttribute('viewBox', `${-R} ${-R} ${2 * R} ${2 * R}`);
  $('homepick-map').innerHTML = `<g class="lanes" stroke-width="${R * 0.004}">${lanes}</g>${dots}`;
  const deg = (id) => world.lanes.filter(([a, b]) => a === id || b === id).length;
  $('homepick-list').innerHTML = ch.map((id) => { const P = world.planets[id]; return `<button data-home="${id}" class="${id === homePickSel ? 'on' : ''}"><b>${esc(P.name)}</b>${id === me().home ? ' <span class="tag">yours now</span>' : ''} <span class="hint">${deg(id)} hyperlane${deg(id) === 1 ? '' : 's'}</span></button>`; }).join('');
  $('homepick-go').textContent = homePickSel === me().home ? `Keep ${world.planets[homePickSel].name}` : `Move to ${world.planets[homePickSel].name}`;
}
async function pickHome(id) {
  const r = await perform({ type: 'home', planet: id }, () => chooseHome(world, ui.me, id));
  if (!r.ok) { toast(r.error, true); renderHomePick(); return; }
  $('homepick').close();
  const P = world.planets[me().home];
  cam.x = P.x; cam.y = P.y; cam.zoom = Math.max(cam.zoom, 1.6);
  save(); select({ kind: 'planet', id: P.id });
  toast(`${P.name} is your home world.`);
  maybeOfferTrait();
}
for (const id of ['homepick-map', 'homepick-list']) $(id).addEventListener('click', (e) => { const t = e.target.closest('[data-home]'); if (t) { homePickSel = Number(t.dataset.home); renderHomePick(); } });
$('homepick-go').addEventListener('click', () => pickHome(homePickSel));
$('homepick').addEventListener('cancel', (e) => e.preventDefault());

// 3.0 species trait (owner, 12 Dec 2026: "when the game starts after choosing their name and planet a player should choose
// their species name and bonus"): after the name/colour and home world dialogs, once. Players in a game started before this
// get it the next time they open the page (no trait means no bonus until then).
function maybeOfferStart() { maybeOfferHome(); maybeOfferTrait(); }
let traitSel = null;
function maybeOfferTrait() {
  if (!world || !mayChooseTrait(world, ui.me) || isOpenSeat(world, ui.me)) return;
  if (['claim', 'homepick', 'traitpick'].some((id) => $(id).open)) return;
  traitSel = null;
  $('tp-name').value = world.species[playerSpecies(ui.me)].name;
  $('tp-err').textContent = '';
  renderTraitPick();
  $('traitpick').showModal();
}
function renderTraitPick() {
  $('tp-traits').innerHTML = TRAIT_KEYS.map((k) => { const T = TRAITS[k]; return `<button type="button" role="radio" aria-checked="${k === traitSel}" class="${k === traitSel ? 'on' : ''}" data-trait="${k}"><b>${esc(T.name)}</b><span>${esc(T.blurb)}</span><span class="hint">${esc(T.example)}</span></button>`; }).join('');
  $('tp-go').disabled = !traitSel;
  $('tp-go').textContent = traitSel ? `Be ${TRAITS[traitSel].name}` : 'Choose a trait';
}
$('tp-traits').addEventListener('click', (e) => { const b = e.target.closest('[data-trait]'); if (b) { traitSel = b.dataset.trait; renderTraitPick(); } });
$('tp-go').addEventListener('click', async () => {
  if (!traitSel) return;
  $('tp-go').disabled = true; $('tp-err').textContent = '';
  const S = world.species[playerSpecies(ui.me)], name = $('tp-name').value.trim();
  if (name && name !== S.name) {
    const r = await perform({ type: 'speciesName', name }, () => renameSpecies(world, ui.me, name));
    if (!r.ok) { $('tp-err').textContent = r.error; $('tp-go').disabled = false; return; }
  }
  const key = traitSel, r = await perform({ type: 'trait', trait: key }, () => chooseTrait(world, ui.me, key));
  if (!r.ok) { $('tp-err').textContent = r.error; $('tp-go').disabled = false; return; }
  $('traitpick').close();
  toast(`The ${world.species[playerSpecies(ui.me)].name} are ${TRAITS[key].name}.`);
  save(); renderPanel(true); if ($('species').open) renderSpecies();
});
$('traitpick').addEventListener('cancel', (e) => e.preventDefault());

let yardPlanet = null, yardMode = 'yard', yardEdit = null;
let yardAutoNext = false; // the next Build window opens with Auto build ticked (from the Auto build window); 'all': and On all my worlds
/** What `n` shipyards for `design` cost here now, bought one after another (2.0 saves add the crowding surcharge to each). */
function yardsQuote(P, design, n) {
  let existing = yardListValue(P), price = 0, list = 0, surcharge = 0;
  const l = shipyardPrice(design);
  for (let k = 0; k < n; k++) { const x = crowdingSurcharge(l, existing); list += l; surcharge += x; price += l + x; existing += l; }
  return { price, list, surcharge };
}
/**
 * The New shipyard / New defences / Edit shipyard / merchant dialogs (mode 'yard', 'defense', 'edit' or 'medit' with the yard's
 * id, 'merchant'). 'yard', 'merchant' and 'defense' take a number (owner, 10 Dec 2026: "an option to enter the amount of
 * shipyards wanted").
 */
function openYardDialog(planetId, mode = yardMode, editId = yardEdit) {
  yardPlanet = planetId; yardMode = mode; yardEdit = mode === 'edit' || mode === 'medit' || mode === 'editall' || mode === 'meditall' ? editId : null;
  const mAll = mode === 'meditall'; // 20 Dec 2026: every merchant shipyard of one design (editId is the design)
  const eAll = mode === 'editall', def = mode === 'defense', edit = mode === 'edit' || eAll, medit = mode === 'medit' || mAll, mer = mode === 'merchant' || medit;
  const P = world.planets[planetId], existing = yardListValue(P);
  const AY = eAll ? editableYards(P, editId) : null; // Edit all (14 Dec 2026): the group's shipyards, quoted as one
  const MY = mAll ? merchantYardsOf(P, editId) : null;
  const EY = eAll ? AY[0] : mAll ? MY[0] : edit ? P.yards.find((y) => y.id === editId) : medit ? (P.myards || []).find((y) => y.id === editId) : null;
  if ((edit || medit) && !EY) return;
  $('yard-title').textContent = mAll ? `Change all ${fmt(countYards(MY))} ${world.designs[EY.design].name} merchant shipyards at ${P.name}` : medit ? `Change the ${world.designs[EY.design].name} merchant shipyard at ${P.name}` : mer ? `New merchant shipyards at ${P.name}` : def ? `New defences at ${P.name}` : eAll ? `Change all ${fmt(countYards(AY))} ${world.designs[EY.design].name} shipyards at ${P.name}` : edit ? `Change the ${world.designs[EY.design].name} shipyard at ${P.name}` : `New shipyards at ${P.name}`;
  $('yard-design').textContent = mer ? 'Design a new merchant ship…' : def ? 'Design a new defence…' : 'Design a new ship…';
  const counted = !edit && !medit;
  // Auto build (22 Dec 2026): ticked, picking a design sets up an auto-build of it here instead of building now.
  if (!$('yard-dlg').open) { $('yard-auto').checked = counted && !!yardAutoNext; $('yard-auto-all').checked = yardAutoNext === 'all'; $('yard-auto-max').value = ''; }
  yardAutoNext = false;
  $('yard-auto-row').hidden = !counted;
  const auto = counted && $('yard-auto').checked;
  $('yard-auto-all-row').hidden = !auto;
  $('yard-auto-who').textContent = $('yard-auto-all').checked ? 'each world' : 'this world';
  const autoAll = auto && $('yard-auto-all').checked;
  if (autoAll) $('yard-title').textContent = `Auto build ${mer ? 'merchant shipyards' : def ? 'defences' : 'shipyards'} on all your worlds`;
  $('yard-count-row').hidden = !counted || auto;
  const cmax = def ? MAX_DEFENSE_ORDER : MAX_SHIPYARD_ORDER;
  $('yard-count').max = String(cmax);
  const count = counted ? Math.max(1, Math.min(cmax, Math.floor(Number($('yard-count').value)) || 1)) : 1;
  const pct = Math.round((crowdingMult(existing) - 1) * 100);
  $('yard-info').innerHTML = auto
    ? `Pick what to keep building ${autoAll ? 'on every world you hold, and on worlds you take later' : `at ${esc(P.name)}`}. Auto build buys one whenever you have the credits, also while you're away, until ${autoAll ? 'each' : 'this'} world has the number you type${autoAll ? ', the world with the fewest first' : ''}${autoAll && mer ? ' (worlds with a trade route only)' : ''} (leave it blank for no limit${def ? '; defences that are destroyed are built again' : ''}). Your auto-builds take turns, one each, and credits are saved up for whoever's turn it is. Nothing is bought right now if you can't afford it. Stop or change it any time with the <b>Auto build</b> button.`
    : mAll
    ? `Pick the merchant ship all ${fmt(countYards(MY))} of these merchant shipyards make instead. For each one you pay the difference in price if the new one is dearer (a merchant shipyard costs ${MERCHANT_YARD_MULT}× its ship) and get nothing back if it's cheaper. The next merchants to set off are the new ship. You have <b>${fmt(me().credits)}</b> credits.`
    : medit
    ? `Pick the merchant ship this merchant shipyard makes instead. You pay the difference in price if the new one is dearer (a merchant shipyard costs ${MERCHANT_YARD_MULT}× its ship) and get nothing back if it's cheaper. The next merchants to set off are the new ship. You have <b>${fmt(me().credits)}</b> credits.`
    : mer
    ? `A merchant shipyard costs ${MERCHANT_YARD_MULT}× the ship it makes and makes ${MERCHANT_SHIPS === 1 ? 'one' : MERCHANT_SHIPS} every ${MERCHANT_INTERVAL_MIN} min, which sail ${esc(P.name)}'s trade route and come back with credits (more merchant shipyards here make the fleet bigger; one route per world). Merchant ships carry Cargo holds and/or Cloning vats, or nothing at all (an armed fleet with empty holds makes a trap for pirates), and need thrusters. Any of your ship designs can be a merchant ship. Destroyed if the world falls. You have <b>${fmt(me().credits)}</b> credits.`
    : def
    ? `A defence is <b>${defenceReadyText(fmtHours)}</b> (paid now) and costs <b>${Math.round(DEFENSE_PRICE_SHARE * 100)}%</b> of its blocks' price, paid once. It can't have thrusters, never moves or turns (its front, the right-hand side in the designer, always faces the enemy) and never leaves ${esc(P.name)}. Destroyed is gone for good, and all of them, finished or not, are lost if the world falls. You have <b>${fmt(me().credits)}</b> credits.`
    : eAll
      ? `Pick the design all ${fmt(countYards(AY))} of these shipyards build instead. For each one you pay the difference in shipyard price if the new one is dearer (a shipyard costs ${SHIPYARD_PRICE_MULT}× the ship it builds) and get nothing back if it's cheaper. They stop building for <b>${fmtHours(EDIT_HOURS)}</b>, then build the new design. You have <b>${fmt(me().credits)}</b> credits.`
    : edit
      ? `Pick the design this shipyard builds instead. You pay the difference in shipyard price if the new one is dearer (a shipyard costs ${SHIPYARD_PRICE_MULT}× the ship it builds) and get nothing back if it's cheaper. It stops building for <b>${fmtHours(EDIT_HOURS)}</b>, then builds the new design. You have <b>${fmt(me().credits)}</b> credits.`
      : pct > 0
      ? `${P.name} already has <b>${fmt(countYards(P.yards))}</b> shipyard${countYards(P.yards) > 1 ? 's' : ''} worth ${fmt(existing)} cr, so a new one here costs <b>${pct}% more</b> than its list price. You have <b>${fmt(me().credits)}</b> credits.`
      : `A shipyard costs ${SHIPYARD_PRICE_MULT}× the ship it builds, and makes ${SHIPS_PER_BUILD} every ${SHIPYARD_INTERVAL_MIN} min for free.${world.admirals ? ` Its ships fly with ${esc(P.name)}'s admiral${P.yards.length ? '' : ', who arrives with your first shipyard here'}.` : ''} Type how many you want above the list. You have <b>${fmt(me().credits)}</b> credits.`;
  // Your designs already in the game, then your designer library. Each can be starred (goes to
  // the top) or removed from this list; removed ones can be brought back. Defences are listed
  // only for defences, ships only for shipyards.
  const seen = new Set(), all = [], prefs = yardPrefs(), tag = def ? 'def|' : mer ? 'mer|' : '';
  for (const d of Object.values(world.designs)) {
    if (d.owner !== ui.me || !!d.fixed !== def || !!d.merchant !== mer) continue;
    const key = `${tag}${d.name}|${d.data.cells}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push({ design: designOf(world, d.id), src: d.fixed ? 'Your defence' : 'In use', key });
  }
  if (def) for (const d of Object.values(world.designs)) { // your ships, as defences if they have no thrusters
    if (d.owner !== ui.me || d.fixed || d.merchant) continue;
    const key = `${tag}${d.name}|${d.data.cells}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push({ design: designOf(world, d.id), src: 'In use', key });
  }
  library().forEach((o, k) => {
    try {
      const d = decodeDesign(o), key = `${tag}${d.name}|${o.cells}`;
      if (seen.has(key) || !analyzeDesign(d).ok) return;
      if (!mer && d.cells.some((t) => t === BT.CARGO || t === BT.CLONE)) return; // cargo / vat designs only for merchant shipyards; any ship may be a merchant (18 Dec 2026: no cargo needed, a trap for pirates)
      all.push({ design: d, src: 'Library', key, lib: k });
    } catch { /* skip broken entries */ }
  });
  const hidden = all.filter((it) => prefs.hidden.includes(it.key));
  // 3.0 research: a design with a block not researched yet is greyed out and can't be built (owner).
  const notYet = (d) => { const m = missingTechs(world, ui.me, d); return m.length ? `Not researched yet: ${m.map((k) => TECH[k].name).join(', ')}` : govProblem(world, ui.me, d); };
  const ready = (it) => ((def && defenseProblem(it.design)) || (mer && merchantProblem(it.design)) || notYet(it.design) ? 0 : 1);
  const items = all.filter((it) => !prefs.hidden.includes(it.key))
    .sort((a, b) => (prefs.fav.includes(b.key) ? 1 : 0) - (prefs.fav.includes(a.key) ? 1 : 0) || ready(b) - ready(a));
  const list = $('yard-list');
  list.innerHTML = '';
  if (!items.length) list.innerHTML = `<p class="empty">No designs on your list. Press <b>${mer ? 'Design a new merchant ship…' : def ? 'Design a new defence…' : 'Design a new ship…'}</b> (its <b>Save</b> button keeps a design in your library, and it shows up here), or bring back ones you removed below.</p>`;
  for (const it of items) {
    const why = (def ? defenseProblem(it.design) : mer ? merchantProblem(it.design) : null) || notYet(it.design);
    const q = def ? null : mAll ? quoteMerchantEditAll(world, P, EY.design, it.design) : medit ? quoteMerchantEdit(world, EY, it.design) : mer ? { price: merchantYardPrice(it.design) * count } : eAll ? quoteEditAll(world, P, EY.design, it.design) : edit ? quoteEdit(world, EY, it.design) : yardsQuote(P, it.design, count);
    const price = def ? defensePrice(it.design) * count : q.price, afford = me().credits >= price;
    const same = (edit || medit) && world.designs[EY.design]?.name === it.design.name && world.designs[EY.design]?.data.cells === encodeDesign(it.design).cells;
    const row = document.createElement('div');
    row.className = why ? 'design locked' : 'design';
    const fav = prefs.fav.includes(it.key);
    const each = def ? defensePrice(it.design) : mer ? merchantYardPrice(it.design) : shipyardPrice(it.design);
    const priceTxt = auto ? `<span class="price">${fmt(each)} cr</span> <span>each</span>` : edit || medit ? (same ? `<span>${medit ? 'makes' : 'builds'} this now</span>` : `<span class="price">${q.price ? `${fmt(q.price)} cr` : 'free'}</span> <span>(${eAll || mAll ? `${fmt(q.n)} × ` : ''}${fmt(q.to)} vs ${fmt(q.from)} now)</span>`)
      : `<span class="price">${fmt(price)} cr</span>${count > 1 ? ` <span>(${fmt(count)} × ${fmt(each)})</span>` : ''}${!def && !mer && q.surcharge ? ` <span>(list ${fmt(q.list)} + ${fmt(q.surcharge)})</span>` : ''}`;
    const info = def ? `${esc(it.design.cls)} · ${fmt(designCost(it.design))} cr of blocks · ${it.src}` : `${esc(it.design.cls)} · ${fmt(designCost(it.design))} cr a ship · ${it.src}`;
    row.innerHTML = `<canvas width="96" height="48"></canvas><div><b>${fav ? '★ ' : ''}${esc(it.design.name)}</b><span>${info}</span><br>${why ? `<span class="why">${esc(why)}</span>` : priceTxt}</div>
      <div class="design-acts"><button class="small" data-k="fav" title="${fav ? 'Unstar' : 'Star: keep it at the top of this list'}">${fav ? '★' : '☆'}</button><button class="small" data-k="hide" title="Remove from this list (you can bring it back below)">✕</button><button class="go" data-k="build" ${(afford || auto) && !why && !same ? '' : 'disabled'} title="${why ? esc(why) : afford || auto ? '' : 'Not enough credits'}">${auto ? 'Auto' : eAll ? `Change all ${fmt(countYards(AY))}` : mAll ? `Change all ${fmt(countYards(MY))}` : edit || medit ? 'Change' : count > 1 ? `Build ${fmt(count)}` : 'Build'}</button></div>`;
    thumb(row.querySelector('canvas'), it.design);
    row.querySelector('[data-k=fav]').addEventListener('click', () => { toggleYardPref('fav', it.key); openYardDialog(planetId); });
    row.querySelector('[data-k=hide]').addEventListener('click', () => { toggleYardPref('hidden', it.key, true); openYardDialog(planetId); });
    row.querySelector('[data-k=build]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      const ok = auto ? await addAuto($('yard-auto-all').checked ? null : planetId, def ? 'def' : mer ? 'myard' : 'yard', it.design, $('yard-auto-max').value) : mAll ? await editAllMerchants(planetId, editId, it.design) : medit ? await editMerchant(planetId, editId, it.design) : mer ? await buildMerchant(planetId, it.design, count) : def ? await buildDef(planetId, it.design, count) : eAll ? await editAllYards(planetId, editId, it.design) : edit ? await editYard(planetId, editId, it.design) : await build(planetId, it.design, count);
      if (ok) $('yard-dlg').close(); else e.currentTarget.disabled = false;
    });
    list.append(row);
  }
  if (hidden.length) {
    const more = document.createElement('details');
    more.className = 'yard-hidden';
    more.innerHTML = `<summary>Removed from the list (${hidden.length})</summary>`;
    for (const it of hidden) {
      const r = document.createElement('div');
      r.className = 'hidden-row';
      r.innerHTML = `<span>${esc(it.design.name)} <small>${esc(it.design.cls)} · ${it.src}</small></span><button class="small">Put back</button>`;
      r.querySelector('button').addEventListener('click', () => { toggleYardPref('hidden', it.key, false); openYardDialog(planetId); });
      more.append(r);
    }
    list.append(more);
  }
  if (!$('yard-dlg').open) $('yard-dlg').showModal();
}
$('yard-auto').addEventListener('change', () => { if ($('yard-dlg').open) openYardDialog(yardPlanet, yardMode); });
$('yard-auto-all').addEventListener('change', () => { if ($('yard-dlg').open) openYardDialog(yardPlanet, yardMode); });
$('yard-count').addEventListener('input', () => { if ($('yard-dlg').open && ['defense', 'yard', 'merchant'].includes(yardMode)) openYardDialog(yardPlanet, yardMode); });
// ------------------------------------------------------------ auto build (22 Dec 2026, src/world/autoBuild.js)
// The world panel shows what is built automatically there (autoPanel); everything is set in one window (#autob): the
// credits to keep, domes and vats for all worlds, one world's own dome / vat setting, and the list of auto-builds of
// shipyards, merchant shipyards and defences (added from the Build windows with Auto build ticked).
const AUTO_KIND = { yard: 'Shipyard', myard: 'Merchant shipyard', def: 'Defence' };
const pirateName = (R) => esc(pirateFleetsOf(world, ui.me).find((F) => F.id === R.fleet)?.name ?? 'a pirate fleet'); // (a 'pir' auto-build: a pirate fleet kept at strength)
const domeText = (s) => (s.on ? (s.spare ? `keep ${fmt(s.spare)} places empty` : 'a dome when full') : 'off');
const vatText = (s) => (s.on ? (s.max == null ? 'no limit' : `up to ${fmt(s.max)}`) : 'off');
function autoPanel(P) {
  const A = autoOf(world, ui.me), rules = A.rules.filter((r) => r.planet === P.id || (r.planet === null && r.kind !== 'pir' && !A.rules.some((o) => o.planet === P.id && o.kind === r.kind && o.design === r.design))), plan = rules.length ? autoPlan(world, ui.me) : null;
  const d = autoDomeAt(A, P.id), v = autoVatAt(A, P.id), own = A.w[P.id] || {};
  const n = rules.length + (d.on ? 1 : 0) + (v.on ? 1 : 0);
  let html = `<h2>Auto build (${n ? fmt(n) : 'off'})<button class="small go" data-act="autob" ${busy ? 'disabled' : ''} title="Have shipyards, merchant shipyards, defences, cloning vats and biosphere domes bought for you whenever you have the credits, also while you're away">Set up</button></h2>`;
  if (!n) return html + `<p class="hint">Nothing is built automatically here. Auto build buys shipyards, defences, cloning vats and biosphere domes for you whenever you have the credits, also while you're away.</p>`;
  html += '<ul class="ab-list">';
  for (const R of rules) {
    const i = plan.info[R.id];
    if (R.planet === null) { html += `<li><b>${esc(world.designs[R.design]?.name ?? '?')}</b> <span class="hint">${AUTO_KIND[R.kind].toLowerCase()} · all my worlds, ${R.max == null ? 'no limit' : `${fmt(R.max)} each`}${i.why ? ` · waiting: ${esc(i.why)}` : ''}</span></li>`; continue; }
    html += `<li><b>${esc(world.designs[R.design]?.name ?? '?')}</b> <span class="hint">${AUTO_KIND[R.kind].toLowerCase()} · ${fmt(i.have)}${R.max == null ? ' here, no limit' : ` of ${fmt(R.max)}`}${i.why ? ` · waiting: ${esc(i.why)}` : ''}</span></li>`;
  }
  if (world.citizens) html += `<li>Biosphere domes: ${domeText(d)} <span class="hint">${own.dome ? 'this world\'s own setting' : 'all worlds'}</span></li><li>Cloning vats: ${vatText(v)} <span class="hint">${own.vat ? 'this world\'s own setting' : 'all worlds'}</span></li>`;
  return html + '</ul>';
}

let autoPlanet = null; // the world whose own settings the window shows (opened from its panel), or null
function openAuto(planetId = null) {
  autoPlanet = planetId;
  renderAuto();
  if (!$('autob').open) $('autob').showModal();
}
function autoStatus(A, plan) {
  const on = A.dome.on || A.vat.on || A.rules.length || Object.values(A.w).some((o) => o.dome?.on || o.vat?.on);
  const nm = (id) => esc(world.planets[id]?.name ?? '?');
  let h;
  if (!on) h = 'Auto build is off: nothing is switched on yet.';
  else if (plan.domes.length || plan.vats.length || plan.rules.length) h = `Buying at the next check, in <span data-arrive="${world.autobNext ?? world.clock}"></span>.`;
  else if (plan.next) {
    const what = plan.next.key === 'dome' ? `a biosphere dome at ${nm(plan.next.planet)}` : plan.next.key === 'vat' ? `a cloning vat at ${nm(plan.next.planet)}` : (() => { const R = A.rules.find((r) => r.id === plan.next.key); return R.kind === 'pir' ? `a pirate ship for ${pirateName(R)}` : `${esc(world.designs[R.design]?.name ?? '?')} (${AUTO_KIND[R.kind].toLowerCase()}) at ${nm(plan.next.planet)}`; })();
    h = `Saving for <b>${what}</b>: <b>${fmt(Math.floor(plan.spendable))}</b> of ${fmt(plan.next.price)} cr${A.keep ? ` (above the ${fmt(A.keep)} cr you keep)` : ''}.`;
  } else h = 'Nothing to buy right now: everything is at its target, or waiting for something other than credits.';
  if (plan.domeWhy && on) h += `<br><span class="hint">Biosphere domes: ${esc(plan.domeWhy)}</span>`;
  if (plan.vatWhy && on) h += `<br><span class="hint">Cloning vats: ${esc(plan.vatWhy)}</span>`;
  if (A.last) h += `<br><span class="hint">Last bought, ${fmtHours(Math.max(0, world.clock - A.last.t) / HOUR_MS)} ago: ${esc(A.last.text)} (${fmt(A.last.cr)} cr).</span>`;
  return h;
}
function renderAuto() {
  const A = autoOf(world, ui.me), plan = autoPlan(world, ui.me);
  const P = autoPlanet !== null ? world.planets[autoPlanet] : null, here = P && P.owner === ui.me ? P : null;
  const off = busy || me().eliminated ? 'disabled' : '';
  let h = `<p class="hint">Auto build buys for you whenever you have the credits, also while you're away. <b>Biosphere domes come first.</b> Everything else <b>takes turns</b>: each auto-build buys one, then the next gets its turn, and your credits are saved up for whoever's turn it is, so a dear shipyard still gets built. It looks every ${AUTO_EVERY_MIN} minutes of game time, and at once when you change something here.</p>
    <div class="ab-status" id="ab-status">${autoStatus(A, plan)}</div>
    <h4>All my worlds</h4>
    <label class="ab-line">Never spend my last <input type="number" id="ab-keep" min="0" step="1000" inputmode="numeric" value="${A.keep}"> cr</label>`;
  if (world.citizens) h += `<label class="ab-line"><input type="checkbox" id="ab-dome" ${A.dome.on ? 'checked' : ''}> Biosphere domes (${fmt(DOME_PRICE)} cr): keep <input type="number" id="ab-spare" min="0" step="100" inputmode="numeric" value="${A.dome.spare}"> places empty on every world <span class="hint">0 = a dome when a world is full. Citizens fill 1% of the empty places an hour, so more empty places means faster growth.</span></label>
    <label class="ab-line"><input type="checkbox" id="ab-vat" ${A.vat.on ? 'checked' : ''}> Cloning vats (${fmt(VAT_PRICE)} cr): up to <input type="number" id="ab-vmax" min="1" step="1" inputmode="numeric" placeholder="no limit" value="${A.vat.max ?? ''}"> on every world <span class="hint">Blank = no limit. Each goes to the world with the fewest vats that has empty housing.</span></label>`;
  h += `<div class="row"><button class="go" data-ab="save" ${off}>Save</button></div>
    <p class="hint">Keep some of a design on <b>every</b> world you hold, and on worlds you take later:</p>
    <div class="row"><button data-ab="add" data-all="1" data-mode="yard" ${off}>Shipyards on all worlds…</button>${tradeOn(world) ? `<button data-ab="add" data-all="1" data-mode="merchant" ${off}>Merchant shipyards on all worlds…</button>` : ''}<button data-ab="add" data-all="1" data-mode="defense" ${off}>Defences on all worlds…</button></div>`;
  if (here) {
    const own = A.w[here.id] || {}, pick = (o) => (!o ? 'all' : o.on ? 'own' : 'off'), opt = (v, cur, t) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${t}</option>`;
    h += `<h4>${esc(here.name)} only</h4>`;
    if (world.citizens) h += `<label class="ab-line">Biosphere domes here: <select id="ab-wd">${opt('all', pick(own.dome), `Same as all my worlds (${domeText(A.dome)})`)}${opt('own', pick(own.dome), 'Keep this many places empty:')}${opt('off', pick(own.dome), 'Never here')}</select> <input type="number" id="ab-wspare" min="0" step="100" inputmode="numeric" value="${own.dome?.on ? own.dome.spare : A.dome.spare}" ${own.dome?.on ? '' : 'disabled'}></label>
      <label class="ab-line">Cloning vats here: <select id="ab-wv">${opt('all', pick(own.vat), `Same as all my worlds (${vatText(A.vat)})`)}${opt('own', pick(own.vat), 'Up to this many (blank = no limit):')}${opt('off', pick(own.vat), 'Never here')}</select> <input type="number" id="ab-wvmax" min="1" step="1" inputmode="numeric" placeholder="no limit" value="${own.vat?.on ? own.vat.max ?? '' : ''}" ${own.vat?.on ? '' : 'disabled'}></label>
      <div class="row"><button class="go" data-ab="wsave" ${off}>Save for ${esc(here.name)}</button></div>`;
    h += `<p class="hint">Keep building a design at ${esc(here.name)}: pick it in the Build window (Auto build is ticked for you).</p>
      <div class="row"><button data-ab="add" data-mode="yard" ${off}>Auto build shipyards…</button>${tradeOn(world) ? `<button data-ab="add" data-mode="merchant" ${off}>Auto build merchant shipyards…</button>` : ''}<button data-ab="add" data-mode="defense" ${off}>Auto build defences…</button></div>`;
  } else h += `<p class="hint">To keep building shipyards, merchant shipyards or defences at a world: select the world on the map and press <b>Set up</b> under Auto build, or tick <b>Auto build</b> in any Build window.</p>`;
  if (piratesOn(world)) h += `<p class="hint">To have the ships a pirate fleet loses hired again: <b>Pirates</b> button, then <b>Auto replenish</b> on the fleet.</p>`;
  h += `<h4>Shipyards, merchant shipyards, defences and pirate fleets (${fmt(A.rules.length)})</h4>`;
  if (!A.rules.length) h += '<p class="hint">None yet.</p>';
  for (const R of A.rules) {
    const i = plan.info[R.id], turn = plan.next?.key === R.id;
    if (R.kind === 'pir') { // a pirate fleet kept at strength (set from the Pirates window)
      const st = i.why ? `<span class="why">Waiting: ${esc(i.why)}</span>` : i.done ? `<span class="hint">At full strength: ${fmt(i.have)} of ${fmt(i.max)} ships.</span>` : `${turn ? `<span class="turn">Next in turn: saving ${fmt(plan.next.price)} cr.</span> ` : ''}<span class="hint">${fmt(i.have)} of ${fmt(i.max)} ships${turn ? '' : ' · waiting its turn'}.</span>`;
      h += `<div class="ab-rule"><div><b>${pirateName(R)}</b> <span class="hint">Pirate fleet kept at ${shipsText(R.ships)}${R.again ? '; if beaten, goes back to the same trade route' : ''}</span><br>${st}</div><span></span><button class="small" data-ab="stop" data-id="${R.id}" ${off}>Stop</button></div>`;
      continue;
    }
    const all = R.planet === null, turnText = turn ? `<span class="turn">Next in turn: saving ${fmt(plan.next.price)} cr${all ? ` for ${esc(world.planets[plan.next.planet]?.name ?? '?')}` : ''}.</span> ` : '';
    const st = i.why ? `<span class="why">Waiting: ${esc(i.why)}</span>` : all ? (i.done ? `<span class="hint">Target reached on ${i.worlds === 1 ? 'your one world' : `all ${fmt(i.worlds)} worlds`}.</span>` : `${turnText}<span class="hint">${R.max == null ? `${fmt(i.have)} on ${fmt(i.worlds)} world${i.worlds === 1 ? '' : 's'} now` : `${fmt(i.full)} of ${fmt(i.worlds)} world${i.worlds === 1 ? '' : 's'} at the target`}${turn ? '' : ' · waiting its turn'}.</span>`) : i.done ? `<span class="hint">Target reached: ${fmt(i.have)} of ${fmt(R.max)}.</span>` : turn ? `<span class="turn">Next in turn: saving ${fmt(plan.next.price)} cr.</span> <span class="hint">${fmt(i.have)} there now.</span>` : `<span class="hint">${fmt(i.have)} there now${R.max == null ? '' : ` of ${fmt(R.max)}`} · waiting its turn.</span>`;
    h += `<div class="ab-rule"><div><b>${esc(world.designs[R.design]?.name ?? '?')}</b> <span class="hint">${AUTO_KIND[R.kind]} ${all ? 'on all my worlds' : `at ${esc(world.planets[R.planet]?.name ?? '?')}`}</span><br>${st}</div><label>${all ? 'Each world' : 'Target'} <input type="number" min="1" step="1" inputmode="numeric" placeholder="no limit" value="${R.max ?? ''}" data-abmax="${R.id}" ${off}></label><button class="small" data-ab="stop" data-id="${R.id}" ${off}>Stop</button></div>`;
  }
  const ws = Object.keys(A.w).map(Number).filter((id) => world.planets[id]);
  if (ws.length) {
    h += `<h4>Worlds with their own dome or vat setting (${fmt(ws.length)})</h4>`;
    for (const id of ws) {
      const o = A.w[id], W = world.planets[id];
      h += `<div class="ab-rule"><div><b>${esc(W.name)}</b>${W.owner === ui.me ? '' : ' <span class="why">not yours now</span>'}<br><span class="hint">${[o.dome ? `Domes: ${domeText(o.dome)}` : '', o.vat ? `Vats: ${vatText(o.vat)}` : ''].filter(Boolean).join(' · ')}</span></div>${W.owner === ui.me ? `<button class="small" data-ab="show" data-planet="${id}">Change</button>` : '<span></span>'}<button class="small" data-ab="wreset" data-planet="${id}" ${W.owner === ui.me ? off : 'disabled'} title="Follow the all-worlds setting again">Same as all</button></div>`;
    }
  }
  $('autob-body').innerHTML = h;
}
async function autoAct(action, local, done) {
  const r = await perform(action, local);
  if (!r.ok) { toast(r.error, true); return false; }
  toast(done);
  save(); renderPanel(true); updateTop();
  if ($('autob').open) renderAuto();
  return true;
}
/** Keep building `design` at a world, or at all of them (planetId null) (from a Build window with Auto build ticked). */
async function addAuto(planetId, kind, design, max) {
  const m = String(max ?? '').trim() === '' ? null : Number(max), all = planetId === null, name = all ? 'all your worlds' : world.planets[planetId].name;
  return autoAct({ type: 'autoAdd', planet: all ? 'all' : planetId, kind, design: encodeDesign(design), max: m }, () => addAutoRule(world, ui.me, planetId, kind, design, m),
    `Auto build: ${design.name} ${AUTO_KIND[kind].toLowerCase()}s ${all ? 'on' : 'at'} ${name}${m ? `, until ${all ? 'each' : 'it'} has ${fmt(m)}` : ', no limit'}. It buys whenever you have the credits.`);
}
$('autob-btn').addEventListener('click', () => openAuto(sel?.kind === 'planet' && world.planets[sel.id]?.owner === ui.me ? sel.id : null));
$('autob-close').addEventListener('click', () => $('autob').close());
setInterval(() => { // the status line follows the credits; the rest (its number boxes) is left alone while it is open
  if (!$('autob').open || !world) return;
  const el = $('ab-status');
  if (el) el.innerHTML = autoStatus(autoOf(world, ui.me), autoPlan(world, ui.me));
}, 2000);
$('autob-body').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ab]');
  if (!b || b.disabled) return;
  const k = b.dataset.ab, val = (id) => $(id)?.value ?? '', blank = (x) => (String(x).trim() === '' ? null : Number(x));
  if (k === 'save') {
    const a = { keep: Number(val('ab-keep')) || 0 };
    if (world.citizens) { a.dome = { on: $('ab-dome').checked, spare: Number(val('ab-spare')) || 0 }; a.vat = { on: $('ab-vat').checked, max: blank(val('ab-vmax')) }; }
    autoAct({ type: 'autoSet', ...a }, () => setAutoBuild(world, ui.me, a), 'Auto build saved for all your worlds.');
  } else if (k === 'wsave') {
    const d = val('ab-wd'), v = val('ab-wv');
    const a = { dome: d === 'all' ? null : { on: d === 'own', spare: Number(val('ab-wspare')) || 0 }, vat: v === 'all' ? null : { on: v === 'own', max: v === 'own' ? blank(val('ab-wvmax')) : null } };
    autoAct({ type: 'autoWorld', planet: autoPlanet, ...a }, () => setAutoWorld(world, ui.me, autoPlanet, a), `Auto build saved for ${world.planets[autoPlanet].name}.`);
  } else if (k === 'wreset') {
    const id = Number(b.dataset.planet), a = { dome: null, vat: null };
    autoAct({ type: 'autoWorld', planet: id, ...a }, () => setAutoWorld(world, ui.me, id, a), `${world.planets[id].name} follows your all-worlds setting again.`);
  } else if (k === 'show') { autoPlanet = Number(b.dataset.planet); renderAuto(); $('autob').scrollTop = 0; }
  else if (k === 'stop') autoAct({ type: 'autoStop', id: b.dataset.id }, () => removeAutoRule(world, ui.me, b.dataset.id), 'Auto-build stopped. What it built stays.');
  else if (k === 'add') {
    const mode = b.dataset.mode;
    if (mode === 'merchant' && !hasTech(world, ui.me, 'merchant')) return toast('Not researched yet: research Merchant shipyards first (Research button).', true);
    $('autob').close();
    const all = !!b.dataset.all, mineNow = world.planets.filter((P) => P.owner === ui.me);
    // (for all worlds the window still opens at one of them: the one shown, or for merchants one with a trade route)
    const at = !all ? autoPlanet : [world.planets[autoPlanet], world.planets[me().home], ...mineNow].filter((P) => P && P.owner === ui.me).sort((p, q) => (mode === 'merchant' ? !!world.routes?.[q.id] - !!world.routes?.[p.id] : 0))[0]?.id;
    if (at === undefined) return toast('You hold no worlds.', true);
    yardAutoNext = all ? 'all' : true; $('yard-count').value = 1;
    openYardDialog(at, mode);
  }
});
$('autob-body').addEventListener('change', (e) => {
  if (e.target.id === 'ab-wd') { $('ab-wspare').disabled = e.target.value !== 'own'; return; } // the number only counts for the world's own setting
  if (e.target.id === 'ab-wv') { $('ab-wvmax').disabled = e.target.value !== 'own'; return; }
  const id = e.target.dataset?.abmax;
  if (!id) return;
  const m = String(e.target.value).trim() === '' ? null : Number(e.target.value);
  autoAct({ type: 'autoRule', id, max: m }, () => setAutoRule(world, ui.me, id, { max: m }), m ? `Target set to ${fmt(m)}.` : 'Target removed: no limit.');
});

// Your shipyard shortlist choices (starred / removed designs), kept in this browser per game and player.
const yardPrefsKey = () => `lsb.yardlist.v1.${ONLINE ? 'online' : 'local'}.${world.seed}.${ui.me}`;
function yardPrefs() {
  const p = store.get(yardPrefsKey(), null) || {};
  return { fav: Array.isArray(p.fav) ? p.fav : [], hidden: Array.isArray(p.hidden) ? p.hidden : [] };
}
function toggleYardPref(kind, key, on) {
  const p = yardPrefs(), had = p[kind].includes(key);
  const want = on === undefined ? !had : on;
  p[kind] = p[kind].filter((k) => k !== key);
  if (want) p[kind].push(key);
  if (kind === 'hidden' && want) p.fav = p.fav.filter((k) => k !== key);
  store.set(yardPrefsKey(), p);
}
$('yard-cancel').addEventListener('click', () => $('yard-dlg').close());
$('yard-design').addEventListener('click', () => { $('yard-dlg').close(); openDesigner(yardPlanet, yardMode, yardEdit); });

async function build(planetId, design, count = 1) {
  const r = await perform({ type: 'build', planet: planetId, design: encodeDesign(design), count }, () => buildShipyard(world, ui.me, planetId, design, count));
  if (!r.ok) { toast(r.error, true); return false; }
  toast(`${count > 1 ? `${fmt(count)} shipyards` : 'Shipyard'} built at ${world.planets[planetId].name}: first ${fmt(SHIPS_PER_BUILD * count)} ${world.designs[r.yard.design].name} in ${fmtHours((r.yard.next - world.clock) / HOUR_MS)}.`);
  save(); renderPanel(true); renderEvents(); updateTop();
  return true;
}

async function buildMerchant(planetId, design, count = 1) { // 3.0 trade
  const r = await perform({ type: 'mbuild', planet: planetId, design: encodeDesign(design), count }, () => buildMerchantYard(world, ui.me, planetId, design, count));
  if (!r.ok) { toast(r.error, true); return false; }
  const P = world.planets[planetId], what = count > 1 ? `${fmt(count)} merchant shipyards` : 'Merchant shipyard';
  toast(world.routes?.[planetId] ? `${what} built at ${P.name}: the next ships set off in ${fmtHours((P.mnext - world.clock) / HOUR_MS)}.` : `${what} built at ${P.name}. Create its trade route on the trade map so its ships have somewhere to sail.`);
  save(); renderPanel(true); renderEvents(); updateTop();
  return true;
}

async function editMerchant(planetId, yardId, design) { // 10 Dec 2026: merchant shipyards can be changed too
  const r = await perform({ type: 'medit', planet: planetId, yard: yardId, design: encodeDesign(design) }, () => editMerchantYard(world, ui.me, planetId, yardId, design));
  if (!r.ok) { toast(r.error, true); return false; }
  toast(`The merchant shipyard at ${world.planets[planetId].name} now makes ${design.name}${r.price ? ` (${fmt(r.price)} cr paid)` : ''}.`);
  save(); renderPanel(true); renderEvents(); updateTop();
  return true;
}

async function editAllMerchants(planetId, fromId, design) { // 20 Dec 2026: every merchant shipyard of one design at once
  const r = await perform({ type: 'meditall', planet: planetId, from: fromId, design: encodeDesign(design) }, () => editMerchantYards(world, ui.me, planetId, fromId, design));
  if (!r.ok) { toast(r.error, true); return false; }
  toast(`${fmt(r.n)} merchant shipyards at ${world.planets[planetId].name} now make ${design.name}${r.price ? ` (${fmt(r.price)} cr paid)` : ''}.`);
  save(); renderPanel(true); renderEvents(); updateTop();
  return true;
}

async function buildDef(planetId, design, count) {
  const r = await perform({ type: 'defend', planet: planetId, design: encodeDesign(design), count }, () => buildDefense(world, ui.me, planetId, design, count));
  if (!r.ok) { toast(r.error, true); return false; }
  toast(`${r.count === 1 ? 'Defence' : `${fmt(r.count)} defences`} ordered at ${world.planets[planetId].name} (${fmt(r.price)} cr): ${defenceReadyText(fmtHours)}.`);
  save(); renderPanel(true); renderEvents(); updateTop();
  return true;
}

function thumb(c, d) {
  const x = c.getContext('2d'), s = Math.min(c.width / d.w, c.height / d.h), ox = (c.width - d.w * s) / 2, oy = (c.height - d.h * s) / 2;
  for (let j = 0; j < d.h; j++) for (let i = 0; i < d.w; i++) {
    const t = d.cells[j * d.w + i];
    if (!t) continue;
    x.fillStyle = BLOCK_COLOR[t] || '#888';
    x.fillRect(ox + i * s, oy + j * s, Math.max(1, s), Math.max(1, s));
  }
}

// The ship designer runs in an overlay (tools/build-viewer.mjs builds it into this page). It
// shares this page's storage, so its library is the one listed above.
/* global __DESIGNER_PAGE__, __VIEWER_PAGE__ */
const DESIGNER_PAGE = typeof __DESIGNER_PAGE__ === 'string' ? __DESIGNER_PAGE__ : '';
const VIEWER_PAGE = typeof __VIEWER_PAGE__ === 'string' ? __VIEWER_PAGE__ : '';
const pageDoc = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0">${body}</body></html>`;
let designerFor = null, designerTimer = 0, designerMode = 'yard', designerArg = null; // arg: the yard being edited / the admiral (3.0)
function designerInfo(withDesigns = false) {
  const P = world.planets[designerFor];
  // The battle simulator (designerFor -1) has no world: it only tests, nothing is built.
  const info = P ? { type: 'lsb-designer-embed', mode: designerMode === 'medit' || designerMode === 'meditall' ? 'merchant' : designerMode, planet: P.name, existing: yardListValue(P), credits: Math.floor(me().credits), yards: countYards(P.yards) }
    : { type: 'lsb-designer-embed', mode: 'sim', credits: Math.floor(me().credits) };
  if (P && designerMode === 'yard' && guideOn && guideStage !== 'finale') info.guide = 'basic'; // the guided tutorial's designer part (11 Dec 2026)
  if (P && tour && ((tour.kind === 'defences' && designerMode === 'defense') || (tour.kind === 'trade' && designerMode === 'merchant'))) info.tour = tour.kind; // a feature tour's designer part (12 Dec 2026)
  if (P) { // 3.0 research: blocks this player can't use yet, greyed out in the palette ({ block: research name })
    const locked = {};
    for (const b of lockedBlocks(world, ui.me)) locked[b] = lockName(b); // a research's name, or gov:<government> for a government's unit (11 Dec 2026)
    info.locked = locked;
  }
  if (P && designerMode === 'editall') { const Y = editableYards(P, designerArg); if (Y.length) Object.assign(info, { mode: 'edit', editFrom: quoteEdit(world, Y[0], designOf(world, Y[0].design)).from, editName: world.designs[Y[0].design].name, editCount: countYards(Y) }); }
  if (P && designerMode === 'edit') { const y = P.yards.find((x) => x.id === designerArg); if (y) Object.assign(info, { editFrom: quoteEdit(world, y, designOf(world, y.design)).from, editName: world.designs[y.design].name }); }
  if (P && designerMode === 'meditall') { const Y = merchantYardsOf(P, designerArg); if (Y.length) Object.assign(info, { editFrom: quoteMerchantEdit(world, Y[0], designOf(world, Y[0].design)).from, editName: world.designs[Y[0].design].name, editCount: countYards(Y) }); }
  if (P && designerMode === 'medit') { const y = (P.myards || []).find((x) => x.id === designerArg); if (y) Object.assign(info, { editFrom: quoteMerchantEdit(world, y, designOf(world, y.design)).from, editName: world.designs[y.design].name }); }
  if (P && designerMode === 'flagship') {
    const A = world.admirals[designerArg];
    if (A) Object.assign(info, { admiral: A.name, level: A.level, budget: flagshipBudget(A.level) }, withDesigns ? { start: { ...world.designs[A.ship].data, ...admiralStance(world, A) } } : {});
  }
  if (P && designerMode === 'level') { // Admiral designs (25 Dec 2026): starts from the level's design, else the best one below it
    const L = designerArg;
    Object.assign(info, { mode: 'flagship', forLevel: L, level: L, budget: flagshipBudget(L) }, withDesigns ? { start: levelStart(L) } : {});
  }
  // Every design in play in this galaxy (yours and other players'), so test battles can be fought
  // against the ships people are really building. Sent once, when the designer opens.
  if (withDesigns) {
    const myYards = new Set(world.planets.filter((p) => p.owner === ui.me).flatMap((p) => [...p.yards, ...(p.myards || [])].map((y) => y.design))); // 18 Dec 2026: merchant shipyards' ships too
    const mer = designerMode === 'merchant' || designerMode === 'medit' || designerMode === 'meditall', ship = mer || ['yard', 'edit', 'editall', 'flagship', 'level'].includes(designerMode);
    // 25 Dec 2026: another player's admiral's ship nobody flies (one planned for a level to come) isn't in play: never shown.
    const flown = new Set(Object.values(world.admirals || {}).map((A) => A.ship));
    for (const p of world.planets) for (const y of p.yards) flown.add(y.design);
    // 18 Dec 2026 (owner): the other kind's shipyard ships come too, marked startOnly (Start from only, not test battles).
    info.designs = Object.values(world.designs).filter((d) => !d.flagship || d.owner === ui.me || flown.has(d.id)).filter((d) => !!d.merchant === mer || (ship && myYards.has(d.id))).map((d) => ({ name: d.name, owner: d.owner === null ? 'Militia' : playerName(world, d.owner), mine: d.owner === ui.me, yard: myYards.has(d.id), merchant: !!d.merchant, startOnly: !!d.merchant !== mer, defence: d.owner === ui.me && !!d.fixed, fixed: !!d.fixed, data: d.data }));
  }
  return info;
}
function openDesigner(planetId, mode = 'yard', arg = null) {
  if (!DESIGNER_PAGE) return toast('This build has no ship designer. Run npm run build.', true);
  designerFor = planetId; designerMode = mode; designerArg = arg;
  $('designer-for').textContent = mode === 'level'
    ? `Designing your ship for level ${arg} admirals: free, worth up to ${fmt(flagshipBudget(arg))} cr. Nothing changes until you press Use for level ${arg}.`
    : mode === 'flagship'
    ? `Designing Admiral ${world.admirals[arg]?.name}'s ship: free, worth up to ${fmt(flagshipBudget(world.admirals[arg]?.level ?? 1))} cr. Nothing changes until you press Use as admiral's ship.`
    : mode === 'editall'
    ? `Designing a new ship for all ${fmt(countYards(editableYards(world.planets[planetId], arg)))} ${world.designs[arg]?.name ?? ''} shipyards at ${world.planets[planetId].name}. Nothing is spent until you press Change shipyards.`
    : mode === 'edit'
    ? `Designing a new ship for the shipyard at ${world.planets[planetId].name}. Nothing is spent until you press Change shipyard.`
    : mode === 'sim'
    ? 'Battle simulator: pick any ships in the game for each side, then Fight. A practice battle with the real battle sim; nothing is spent and nothing happens in the galaxy.'
    : mode === 'meditall'
    ? `Designing a new merchant ship for all ${fmt(countYards(merchantYardsOf(world.planets[planetId], arg)))} ${world.designs[arg]?.name ?? ''} merchant shipyards at ${world.planets[planetId].name}. Nothing is spent until you press Change merchant shipyards.`
    : mode === 'medit'
    ? `Designing a new merchant ship for the merchant shipyard at ${world.planets[planetId].name}. Nothing is spent until you press Change merchant shipyard.`
    : mode === 'merchant'
    ? `Designing a merchant ship for a new merchant shipyard at ${world.planets[planetId].name}. Nothing is spent until you press Build merchant shipyard.`
    : mode === 'defense'
    ? `Designing a defence for ${world.planets[planetId].name}: no thrusters, it never moves. Nothing is spent until you press Build defence.`
    : `Designing a ship for a new shipyard at ${world.planets[planetId].name}. Nothing is spent until you press Build shipyard.`;
  $('designer-overlay').hidden = false;
  document.body.classList.add('designing'); // messages and the refresh bar show on top of it (index.html)
  $('designer-frame').srcdoc = pageDoc(DESIGNER_PAGE);
  clearInterval(designerTimer);
  designerTimer = setInterval(() => { if (designerFor !== null) $('designer-frame').contentWindow?.postMessage(designerInfo(), '*'); }, 2000);
}
function closeDesigner() {
  const back = designerFor !== null && designerMode === 'level'; // Admiral designs opens again
  designerFor = null; clearInterval(designerTimer);
  document.body.classList.remove('designing');
  $('designer-overlay').hidden = true; $('designer-frame').srcdoc = '';
  refreshLibrary(); // designs saved in the designer just now
  if (back) openLevels();
}
$('designer-close').addEventListener('click', closeDesigner);
addEventListener('message', (e) => {
  const frame = $('designer-frame');
  if (e.source !== frame.contentWindow || designerFor === null) return;
  if (e.data?.type === 'lsb-designer-ready') frame.contentWindow.postMessage(designerInfo(true), '*');
  if (e.data?.type === 'lsb-design-chosen' && designerMode !== 'sim') {
    let d;
    try { d = decodeDesign(e.data.design); } catch (err) { return toast(err.message, true); }
    (designerMode === 'merchant' ? buildMerchant(designerFor, d, 1)
      : designerMode === 'medit' ? editMerchant(designerFor, designerArg, d)
      : designerMode === 'meditall' ? editAllMerchants(designerFor, designerArg, d)
      : designerMode === 'defense' ? buildDef(designerFor, d, Math.max(1, Math.floor(e.data.count) || 1))
      : designerMode === 'editall' ? editAllYards(designerFor, designerArg, d)
      : designerMode === 'edit' ? editYard(designerFor, designerArg, d)
      : designerMode === 'flagship' ? setFlag(designerArg, d)
      : designerMode === 'level' ? setLevel(designerArg, d)
      : build(designerFor, d, 1)).then((ok) => { if (ok) closeDesigner(); });
  }
});

// ------------------------------------------------------------ replays
async function watch(id) {
  if (!VIEWER_PAGE) return toast('This build has no replay viewer. Run npm run build.', true);
  // Open the viewer at once and let it show the download and every loading step with its own bar
  // (owner, 3 Dec 2026: friends thought big replays wouldn't load, there was nothing to see for so long).
  const my = ++watchSeq, frame = $('replay-frame');
  watchAbort?.abort();
  const abort = (watchAbort = typeof AbortController !== 'undefined' ? new AbortController() : null);
  let ready = false, rep = null, prog = null;
  const LB = world.log.find((x) => x.battle?.id === id)?.battle, LP = LB ? world.planets[LB.target] : null;
  const title = LP ? `${LB.passing ? 'Ambush' : 'Battle'} of ${LP.name}` : '';
  const post = (msg, tr) => { if (my === watchSeq && ready) frame.contentWindow?.postMessage(msg, '*', tr); };
  const deliver = () => {
    if (!ready || !rep) return;
    const copy = rep.bytes.slice();
    // Side colours for replays recorded before ships carried their owner's colour.
    const B = world.log.find((x) => x.battle?.id === id)?.battle;
    const sideColors = B ? [colorOf(B.attacker), colorOf(B.defender)] : null;
    post({ type: 'lsb-replay', bytes: copy.buffer, computeMs: rep.computeMs, sides: rep.sides, teams: rep.teams, title: rep.title, sideColors }, [copy.buffer]);
    rep = null;
  };
  const onReady = (e) => {
    if (e.source !== frame.contentWindow || e.data?.type !== 'lsb-viewer-ready') return;
    removeEventListener('message', onReady);
    if (my !== watchSeq) return;
    ready = true;
    if (prog) post(prog);
    deliver();
  };
  addEventListener('message', onReady);
  // Dialogs sit above everything, so step out of the combat log while the replay plays.
  backToCombat = $('combat').open;
  if (backToCombat) $('combat').close();
  $('replay-overlay').hidden = false;
  frame.srcdoc = pageDoc(VIEWER_PAGE);
  let got = null;
  try {
    got = ONLINE ? await net.replay(id, (n, total) => { prog = { type: 'lsb-progress', got: n, total, title }; post(prog); }, abort?.signal) : await replays.get(id);
  } catch (err) {
    if (err?.name === 'AbortError' || my !== watchSeq) return; // closed (or another replay opened) while downloading
    got = null;
  }
  if (my !== watchSeq) return;
  if (!got) {
    removeEventListener('message', onReady);
    closeReplay();
    return toast(ONLINE ? 'Couldn\'t load that replay from the server. Check your connection and try again.' : 'That replay isn\'t saved any more: this browser keeps the last 80 battles.', true);
  }
  rep = got;
  deliver();
}
let watchSeq = 0, watchAbort = null;
let backToCombat = false;

/**
 * Save a battle's replay as a file. First (owner, 14 Nov 2026) a raw `.lsbreplay` for bug reports;
 * since 22 Nov 2026 (owner: "a standalone playable in a browser file") a self-contained `.html`
 * page: the replay viewer plus the replay, opened by double-clicking, no server or game needed.
 * Inside it: `<script id="lsb-meta" type="application/json">` holds what the viewer is sent (title,
 * sides, teams, side colours) plus the world, time and log text; `<script id="lsb-replay"
 * type="text/plain">` the packed replay, gzipped, base64 (unpackReplay() after gunzip, as before).
 */
async function downloadReplay(id) {
  if (!VIEWER_PAGE) return toast('This build has no replay viewer. Run npm run build.', true);
  if (ONLINE) toast('Preparing the replay file…');
  const rep = ONLINE ? await net.replay(id) : await replays.get(id);
  if (!rep) return toast('Couldn\'t load that replay.', true);
  const entry = world.log.find((x) => x.battle?.id === id);
  const P = entry ? world.planets[entry.planet] : null;
  const B = entry?.battle;
  const title = rep.title || (P ? `Battle at ${P.name}` : 'Battle replay');
  const meta = { id, title, sides: rep.sides, teams: rep.teams, computeMs: rep.computeMs, planet: P?.name, t: entry?.t, text: entry?.text,
    sideColors: B ? [colorOf(B.attacker), colorOf(B.defender)] : null };
  const gz = await new Response(new Blob([rep.bytes]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  const b64 = await new Promise((ok, fail) => { // a data URL is the fast way to base64 a big blob
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).slice(String(fr.result).indexOf(',') + 1));
    fr.onerror = () => fail(fr.error);
    fr.readAsDataURL(gz);
  }).catch(() => null);
  if (b64 === null) return toast('Couldn\'t prepare the replay file.', true);
  const [head, tail] = replayPageParts(pageDoc(VIEWER_PAGE), meta);
  const url = URL.createObjectURL(new Blob([head, b64, tail], { type: 'text/html' }));
  const a = document.createElement('a');
  a.href = url; a.download = `battle-${(P?.name || 'replay').replace(/[^A-Za-z0-9]+/g, '-')}-${id}.html`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('Replay saved to your downloads: open the file in any web browser to watch it.');
}
/**
 * Share a replay as a link (owner, 26 Nov 2026: a downloaded replay sent to the friends' Facebook group
 * didn't open on a phone). The server gives /watch/<battle>/<key>; anyone with the link can watch that
 * battle in a browser with no login. Phones get the share sheet (Messenger, WhatsApp…), computers a
 * copied link.
 */
async function shareReplay(id) {
  const r = await net.share(id);
  if (!r?.ok) return toast(r?.error || 'Couldn\'t make a link for that replay.', true);
  const url = location.origin + r.url;
  const entry = world.log.find((x) => x.battle?.id === id);
  const P = entry ? world.planets[entry.planet] : null;
  const title = P ? `Battle at ${P.name}` : 'Battle replay';
  if (TOUCH && navigator.share) {
    try { await navigator.share({ title, url }); return; } catch (err) { if (err?.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it anywhere: anyone with it can watch this battle, no login needed.'); }
  catch { window.prompt('Copy this link to share the replay:', url); }
}
function closeReplay() {
  watchSeq++; watchAbort?.abort(); watchAbort = null; // stop a download still going
  $('replay-overlay').hidden = true; $('replay-frame').srcdoc = '';
  if (backToCombat) { backToCombat = false; renderCombat(); $('combat').showModal(); }
}
$('replay-close').addEventListener('click', closeReplay);

// ------------------------------------------------------------ events list
function renderEvents() {
  const list = $('events');
  // Battles only by default (owner, 11 Nov 2026: "one look when you log in, scan it for battles
  // and watch the interesting ones"): entries with a fought battle, won or lost. All (ui.allEvents)
  // brings back everything, since fleets, shipyards and diplomacy are shown nowhere else.
  const all = !!ui.allEvents;
  $('ev-title').textContent = all ? 'Events' : 'Battles';
  $('ev-all').setAttribute('aria-pressed', String(all));
  const evf = ui.evFilter ?? (ui.mine ? 'allies' : 'all'); // ui.mine: the old Mine button (you and allies)
  document.querySelectorAll('[data-evf]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.evf === evf)));
  const items = world.log.filter((e) => (all || e.battle) && passesFilter(e, evf)).slice(-120).reverse();
  list.innerHTML = items.map((e) => {
    const c = colorOf(e.players?.[0]);
    const btn = e.battle && hasReplay(e.battle.id) ? `<button class="small" data-watch="${e.battle.id}">Watch</button>` : '';
    const sz = e.battle ? battleSize(e.battle) : null;
    return `<li class="${e.kind}${sz ? ` size-${sz.tier}` : ''}" ${sz ? `title="${sz.label} battle: ${fmtCr(sz.destroyed)} of ships and defences destroyed, ${fmt(sz.ships)} ships in all"` : ''} style="${e.kind === 'battle' || sz ? '' : `border-left-color:${hexA(c, 0.6)}`}" ${e.planet !== undefined ? `data-planet="${e.planet}"` : ''}><span>${esc(e.text)}</span>${btn}<time>${clockText(e.t)}</time></li>`;
  }).join('') || `<li><span class="hint">${all ? 'Nothing yet' : 'No battles yet'}${evf === 'mine' ? ' involving you' : evf === 'allies' ? ' involving you or your allies' : ''}.</span></li>`;
}
$('events').addEventListener('click', (e) => {
  const w = e.target.closest('[data-watch]');
  if (w) return watch(w.dataset.watch);
  const li = e.target.closest('[data-planet]');
  if (li) { const P = world.planets[Number(li.dataset.planet)]; cam.x = P.x; cam.y = P.y; select({ kind: 'planet', id: P.id }); }
});
// World links (wlink): close the window the link is in, select the world and centre the map on it.
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-goto]');
  const P = b && world ? world.planets[Number(b.dataset.goto)] : null;
  if (!P) return;
  e.preventDefault();
  b.closest('dialog')?.close();
  cam.x = P.x; cam.y = P.y; select({ kind: 'planet', id: P.id });
});
$('ev-all').addEventListener('click', () => { ui.allEvents = !ui.allEvents; renderEvents(); store.set(UI_KEY, ui); });
document.querySelectorAll('[data-evf]').forEach((b) => b.addEventListener('click', () => {
  const cur = ui.evFilter ?? (ui.mine ? 'allies' : 'all');
  ui.evFilter = cur === b.dataset.evf ? 'all' : b.dataset.evf; delete ui.mine;
  renderEvents(); store.set(UI_KEY, ui);
}));
function syncEventsWin() {
  $('events-win').classList.toggle('closed', !ui.evOpen);
  $('ev-toggle').textContent = ui.evOpen ? 'Hide' : 'Show';
  $('ev-toggle').setAttribute('aria-expanded', String(!!ui.evOpen));
}
$('ev-toggle').addEventListener('click', () => { ui.evOpen = !ui.evOpen; syncEventsWin(); store.set(UI_KEY, ui); });

// ------------------------------------------------------------ diplomacy
// Four levels since 3.0 trade (owner, 7 Dec 2026): Allied, Trading, Neutral, At war. Only players at war fight.
// Moving up needs both players to agree (propose, accept); either one can drop to any lower level alone.
let armedBreak = null, giftTo = null;
const REL_CLASS = { ally: 'good', trade: 'trade', neutral: 'neutral', war: 'bad' };
const REL_UP = { ally: 'Propose alliance', trade: 'Propose trading', neutral: 'Propose peace' };
const REL_DOWN = { trade: 'Drop to trading', neutral: 'Drop to neutral', war: 'Declare war' };
const REL_WANTS = { ally: 'wants an alliance', trade: 'wants to trade', neutral: 'wants peace' };
function renderDiplomacy() {
  const meP = me(), others = world.players.filter((p) => p.id !== ui.me && !p.eliminated), myLord = lordOf(world, ui.me);
  $('dip-who').innerHTML = `${who(ui.me)} · ${alliesText(ui.me)}`;
  // Purist Regime offers to send you a species (22 Dec 2026)
  const offers = meP.eliminated ? [] : exilesFor(world, ui.me);
  const offerHTML = offers.length ? `<h3>Citizens offered to you</h3>${offers.map((x) => {
    const Q = world.planets[x.dst], C = world.citizens[Q.id], n = Math.floor(world.citizens[x.src]?.p?.[x.species] || 0), sp = world.species[x.species];
    return `<div class="dip"><div class="who-col">${who(x.from)}<span class="hint">Purist Regime</span></div><div style="min-width:0;white-space:normal">${portraitHTML(world, x.species, 24)} <b>${fmt(n)} ${esc(sp?.name ?? '?')}</b> from ${esc(world.planets[x.src].name)} to your <b>${esc(Q.name)}</b><br><span class="hint">${esc(Q.name)} has ${fmt(popOf(C))} / ${fmt(housingOf(C))} housing; they may go past it. Each pays you ${CITIZEN_TAX} cr/h tax there. They may be offered to other worlds too: the first to accept gets them. Lapses in <span data-arrive="${x.t + EXILE_OFFER_HOURS * HOUR_MS}"></span>.</span></div><div class="acts"><button class="small go" data-dip="exile-accept" data-id="${esc(x.id)}">Accept them</button><button class="small" data-dip="exile-decline" data-id="${esc(x.id)}">Decline</button></div></div>`;
  }).join('')}<h3>Players</h3>` : '';
  $('dip-list').innerHTML = offerHTML + others.map((p) => {
    const rel = relationOf(world, ui.me, p.id), theirs = proposalOf(world, p.id, ui.me), mine = proposalOf(world, ui.me, p.id);
    const out = p.eliminated || meP.eliminated;
    const worlds = world.planets.filter((x) => x.owner === p.id).length;
    let status = `<span class="res ${REL_CLASS[rel]}">${RELATION_NAME[rel]}</span>`;
    if (theirs) status += ` <span class="tag">${REL_WANTS[proposalLevel(theirs)]}</span>`;
    if (mine) status += ` <span class="tag">you proposed ${RELATION_NAME[proposalLevel(mine)].toLowerCase()}</span>`;
    if (p.bot) status += ' <span class="tag">bot</span>';
    let acts = '';
    const r = RELATIONS.indexOf(rel);
    // Vassals (25 Dec 2026): nobody can change a relation with a vassal in it.
    const theirLord = lordOf(world, p.id), asks = vassalAsk(world, p.id, ui.me), asked = vassalAsk(world, ui.me, p.id);
    if (myLord === p.id) status += ' <span class="tag gold">your lord</span>';
    else if (theirLord === ui.me) status += ' <span class="tag gold">your vassal</span>';
    else if (theirLord !== null) status += ` <span class="tag">vassal of ${esc(playerName(world, theirLord))}</span>`;
    if (asks) status += ` <span class="tag gold">${asks.serve ? 'offers to be your vassal' : 'wants you as their vassal'}</span>`;
    if (asked) status += ` <span class="tag">${asked.serve ? 'you offered to be their vassal' : 'you asked them to be your vassal'}</span>`;
    if (out) acts = '<span class="hint">Out of the game</span>';
    else if (myLord !== null) acts = myLord === p.id ? '<span class="hint">You follow their diplomacy</span>' : `<span class="hint">Set by your lord, ${esc(playerName(world, myLord))}</span>`;
    else if (theirLord !== null) acts = theirLord === ui.me ? `<span class="hint">Follows your diplomacy</span><button class="small danger" data-dip="drop" data-level="war" data-p="${p.id}" title="Frees them: they stop being your vassal">${armedBreak === `${p.id}:war` ? `${CLICK} again: war, and they're free` : 'Declare war'}</button>` : `<span class="hint">Follows ${esc(playerName(world, theirLord))}: make agreements with them</span>`;
    else {
      if (asks) acts += `<button class="small go" data-dip="${asks.serve ? 'vassal-take' : 'vassal-read'}" data-p="${p.id}">${asks.serve ? 'Accept as my vassal' : 'Read their vassal offer…'}</button><button class="small" data-dip="vassal-no" data-p="${p.id}">Decline</button>`;
      if (asked) acts += `<button class="small" data-dip="vassal-no" data-p="${p.id}">Withdraw vassal offer</button>`;
      if (theirs) acts += `<button class="small go" data-dip="accept" data-p="${p.id}">Accept ${RELATION_NAME[proposalLevel(theirs)].toLowerCase()}</button><button class="small" data-dip="decline" data-p="${p.id}">Decline</button>`;
      else if (mine) acts += `<button class="small" data-dip="decline" data-p="${p.id}">Withdraw</button>`;
      if (p.bot && !theirs) acts += '<span class="hint">Bots never make agreements</span>';
      else for (const lv of RELATIONS.slice(r + 1)) if (!(theirs && proposalLevel(theirs) === lv) && !(mine && proposalLevel(mine) === lv)) acts += `<button class="small go" data-dip="propose" data-level="${lv}" data-p="${p.id}">${REL_UP[lv]}</button>`;
      for (const lv of RELATIONS.slice(0, r).reverse()) {
        const key = `${p.id}:${lv}`, armed = armedBreak === key;
        acts += `<button class="small${lv === 'war' ? ' danger' : ''}" data-dip="drop" data-level="${lv}" data-p="${p.id}">${armed ? `${CLICK} again: ${REL_DOWN[lv].toLowerCase()}` : REL_DOWN[lv]}</button>`;
      }
      if (!asked && !asks && !p.bot) acts += `<button class="small" data-dip="vassal-ask" data-p="${p.id}">Ask to be my vassal</button><button class="small" data-dip="vassal-serve" data-p="${p.id}">Offer to be their vassal…</button>`;
    }
    // Credit gifts (owner, Nov 2026): to anyone, ally or enemy.
    if (!out && !(myLord !== null && rel === 'war')) acts += `<button class="small" data-dip="gift" data-p="${p.id}">Send credits</button>`;
    const gift = giftTo === p.id && !out
      ? `<div class="gift" style="grid-column:1/-1;display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px"><span class="hint">Send to ${esc(p.name)} (you have ${fmt(Math.floor(meP.credits))} cr):</span><input id="gift-amt" type="number" min="1" step="1" max="${Math.floor(meP.credits)}" placeholder="credits" style="width:9em"><button class="small go" data-dip="send" data-p="${p.id}">Send</button><button class="small" data-dip="nogift" data-p="${p.id}">Cancel</button></div>`
      : '';
    return `<div class="dip ${p.eliminated ? 'out' : ''}"><div class="who-col">${who(p.id)}<span class="hint">${worlds} world${worlds === 1 ? '' : 's'} · ${fmt(incomeOf(world, p.id))} cr/h</span></div><div>${status}</div><div class="acts">${acts}</div>${gift}</div>`;
  }).join('');
  // Everyone's relations at a glance (owner, 5 Dec 2026: easy to read; knocked-out players left out): name chips per level.
  const ps = world.players.filter((p) => !p.eliminated);
  const chip = (id, cls) => `<span class="rel-chip ${cls}" title="${esc(playerName(world, id))}"><span class="swatch" style="background:${colorOf(id)}"></span>${esc(playerName(world, id))}</span>`;
  const LINES = [['ally', 'Allies', 'good', 'ally'], ['trade', 'Trading', 'trade', 'trade'], ['neutral', 'Neutral', 'neutral', 'neutral'], ['war', 'At war', 'bad', 'foe']];
  const rows = ps.map((a) => {
    const lord = lordOf(world, a.id);
    let h = `<div class="rel-row ${a.id === ui.me ? 'mine' : ''}"><div class="rel-who">${who(a.id)}${lord !== null ? `<br><span class="hint">vassal of ${esc(playerName(world, lord))}</span>` : ''}</div><div class="rel-lines">`;
    for (const [lv, lab, cls, chipCls] of LINES) {
      const list = ps.filter((b) => b.id !== a.id && relationOf(world, a.id, b.id) === lv);
      if (!list.length && (lv === 'trade' || lv === 'neutral')) continue;
      h += `<div class="rel-line"><span class="rel-lab ${cls}">${lab}</span>${list.length ? list.map((b) => chip(b.id, chipCls)).join('') : '<span class="hint">none</span>'}</div>`;
    }
    return `${h}</div></div>`;
  }).join('');
  const gone = world.players.filter((p) => p.eliminated);
  $('dip-grid').innerHTML = `<div class="rels">${rows}</div>` + (gone.length ? `<p class="hint">Out of the game (not shown): ${gone.map((p) => esc(p.name)).join(', ')}</p>` : '');
}
// ------------------------------------------------------------ 3.0 trade map
// Owner, 7 Dec 2026: routes are chosen "probably on a separate galaxy screen". Pick one of your worlds, then click
// worlds joined to the last stop by a hyperlane (yours, an ally's or a trading partner's) to add them; click the last
// stop to take it off. The side panel shows each stop's resources and what a trip would bring, worked out by the same
// code as the real trips (quoteTrip). Click a resource in the key to light up the worlds making and wanting it.
let tradeHome = null, tradeDraft = [], tradeFocus = null, tradeRes = null, tradeHi = null; // tradeHi: the route picked on the overview (18 Dec 2026)
function openTradeMap(planetId = null) {
  if (!tradeOn(world)) return;
  tradeHome = null; tradeDraft = []; tradeFocus = null; tradeHi = null;
  if (planetId !== null && world.planets[planetId]?.owner === ui.me) editRoute(planetId);
  renderTradeMap();
  if (!$('trade').open) $('trade').showModal();
}
function editRoute(id) {
  tradeHome = id; tradeFocus = id;
  tradeDraft = world.routes?.[id]?.stops ? [...world.routes[id].stops] : [id];
}
/** Worlds the draft could go to next: joined to its last stop by a lane, allowed, not on it yet. */
function tradeNext() {
  if (tradeHome === null) return new Set(); // no length limit (owner, 11 Dec 2026)
  const last = tradeDraft[tradeDraft.length - 1], out = new Set();
  for (const v of worldLanes(world).get(last) || []) if (!tradeDraft.includes(v) && mayTradeAt(world, ui.me, v)) out.add(v);
  return out;
}
/** Quote for the draft with this world's merchant shipyards, or (none yet) one sample 1-hold merchant fleet. */
function tradeQuote() {
  if (tradeHome === null || tradeDraft.length < 2) return null;
  const P = world.planets[tradeHome];
  if (P.myards?.length) return { q: quoteTrip(world, ui.me, tradeHome, tradeDraft), sample: false };
  return { q: quoteTrip(world, ui.me, tradeHome, tradeDraft, { ships: MERCHANT_SHIPS, holds: MERCHANT_SHIPS, vats: 0, speed: 16.5 }), sample: true }; // a sample merchant's speed (11 Dec 2026: map speed = battle speed)
}
/**
 * 12 Dec 2026 (owner: "can you show matching resources on a trade route"): the matches on the route being planned, worked out
 * by the same rule as a real trip (quoteTrip): each world on it that wants a resource another world on it makes.
 */
function draftMatches() {
  const q = tradeQuote()?.q;
  if (q?.ok) return q.matches;
  const out = [];
  for (const j of tradeDraft) for (const res of goodsAt(world, j).w) {
    const from = tradeDraft.find((i) => i !== j && goodsAt(world, i).m.includes(res));
    if (from !== undefined) out.push({ res, from, to: j });
  }
  return out;
}
function renderTradeMap() {
  const R = world.radius * 1.08, next = tradeNext(), r0 = R * 0.017;
  const lanes = world.lanes.map(([a, b]) => { const A = world.planets[a], B = world.planets[b]; return `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/>`; }).join('');
  const path = (stops, cls, w) => stops.length > 1 ? `<polyline points="${stops.map((id) => `${world.planets[id].x},${world.planets[id].y}`).join(' ')}" fill="none" stroke="${cls}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" opacity="0.9"/>` : '';
  let routes = '';
  // 18 Dec 2026 (owner: "i can't tell them apart i want it so i can click on each one and it highlights the trade route by
  // changing the colour of that route"): on the overview, the route picked (its row, or its home world) turns cyan and is drawn
  // on top, thicker; the others fade.
  const hi = tradeHome === null && world.routes?.[tradeHi]?.owner === ui.me ? tradeHi : null;
  for (const [id, Rt] of Object.entries(world.routes || {})) if (Rt.owner === ui.me && Number(id) !== tradeHome && Number(id) !== hi) routes += path(Rt.stops, tradeHome !== null || hi !== null ? 'rgba(255,209,102,0.4)' : 'rgba(255,209,102,0.85)', R * (tradeHome === null ? 0.009 : 0.006));
  if (hi !== null) routes += `<g class="route-hi">${path(world.routes[hi].stops, '#ff2a2a', R * 0.014)}</g>`; // 18 Dec: bright red glow (was blue)
  routes += path(tradeDraft, '#ffd166', R * 0.011);
  // 11 Dec 2026 (owner: "only highlight other planets that need that resource not make that resource… its hard to tell the
  // next available planet for the trade route and the need that resource symbol apart"): worlds that want the resource get a
  // filled orange glow; worlds you can add to the route next a solid gold ring with a +; nothing marks other makers.
  const resWant = tradeRes ? new Set(world.planets.filter((P) => goodsAt(world, P.id).w.includes(tradeRes)).map((P) => P.id)) : null;
  let glows = ''; // drawn under every world, so a glow never covers a neighbour
  const dots = world.planets.map((P) => {
    const home = P.home >= 0, onRoute = tradeDraft.indexOf(P.id), ok = P.owner !== null && mayTradeAt(world, ui.me, P.id);
    const rr = home ? r0 * 1.6 : r0;
    let ring = '';
    if (resWant?.has(P.id) && P.id !== tradeFocus) glows += `<circle cx="${P.x}" cy="${P.y}" r="${rr * 2.6}" class="wants"/>`;
    // 12 Dec 2026 (owner: "adding planets to a route should be a green circle with add next to it clicking on a planet to
    // remove should have a red circle with remove written next to it"): worlds you can add next get a green ring and "Add",
    // the last stop (the one a click takes off) a red ring and "Remove".
    if (next.has(P.id)) ring += `<circle cx="${P.x}" cy="${P.y}" r="${rr * 1.9}" fill="none" class="tadd" stroke-width="${R * 0.005}"/><text class="taddt" x="${P.x + rr * 2.3}" y="${P.y + rr * 0.9}">Add</text>`;
    if (tradeHome !== null && onRoute > 0 && onRoute === tradeDraft.length - 1) ring += `<circle cx="${P.x}" cy="${P.y}" r="${rr * 1.9}" fill="none" class="trm" stroke-width="${R * 0.005}"/><text class="trmt" x="${P.x + rr * 2.3}" y="${P.y + rr * 2.4}">Remove</text>`;
    const g = goodsAt(world, P.id), tip = `${P.name}${P.owner === null ? ' (militia)' : ` (${playerName(world, P.owner)})`}\nMakes: ${g.m.map((k) => RESOURCE[k].name).join(', ') || '—'}\nWants: ${g.w.map((k) => RESOURCE[k].name).join(', ') || '—'}`;
    // Rarity of what it makes (owner, 11 Dec 2026: "each planet should have a little symbol next to it… the rarity of the good
    // it produces"): up and left of the world. 12 Dec 2026 (owner: the common dot and uncommon diamond were too alike): a hollow
    // grey ring for common, a blue triangle for uncommon, a gold star for rare.
    const mk = RESOURCE[g.m[0]], sx = P.x - rr * 1.75, sy = P.y - rr * 1.75, s = rr * 0.75;
    const rarity = !mk ? '' : mk.tier === 'rare' ? `<path class="rar rare" d="${starPath(sx, sy, s * 1.3)}"/>`
      : mk.tier === 'uncommon' ? `<path class="rar uncommon" d="${triPath(sx, sy, s * 1.15)}"/>`
      : `<circle class="rar common" cx="${sx}" cy="${sy}" r="${s * 0.5}" stroke-width="${s * 0.32}"/>`;
    const label = onRoute >= 0 ? `<text x="${P.x + rr * 1.6}" y="${P.y - rr * 1.6}">${onRoute === 0 ? '⌂' : onRoute}</text>` : '';
    return `${ring}<circle cx="${P.x}" cy="${P.y}" r="${rr}" fill="${colorOf(P.owner)}" opacity="${(ok || onRoute >= 0 ? 1 : 0.45) * (tradeRes && !resWant.has(P.id) && onRoute < 0 && !next.has(P.id) && P.id !== tradeFocus ? 0.4 : 1)}" stroke="${P.id === tradeFocus ? '#fff' : 'none'}" stroke-width="${R * 0.004}" data-w="${P.id}"><title>${esc(tip)}</title></circle>${rarity}${label}`;
  }).join('');
  $('trade-map').setAttribute('viewBox', `${-R} ${-R} ${2 * R} ${2 * R}`);
  $('trade-map').innerHTML = `<g class="lanes" stroke-width="${R * 0.004}">${lanes}</g>${glows}${routes}${dots}`;
  $('trade-title').textContent = tradeHome === null ? 'Trade' : `${world.routes?.[tradeHome] ? 'Change' : 'Create'} the trade route from ${world.planets[tradeHome].name}`;
  $('trade-key').innerHTML = (tradeHome === null ? `Your trade routes are drawn in gold. ${CLICK} a world to see what it makes and wants; on one of your worlds you can then create its route. Faded worlds are ones your merchants can't call at (not yours, an ally's or a trading partner's).`
    : `${CLICK} a world with a <b style="color:#5ee08a">green ring and Add</b> to add it next (it must be joined to the last stop by a hyperlane), or the last stop, with a <b style="color:#ff5a5a">red ring and Remove</b>, to take it off. A route can be as long as you like; a longer one takes longer to come home. Every resource on the route that finds a match is <b style="color:#5ee08a">ticked green</b> in the list, so you can see at a glance what still needs matching.`)
    + ` ${CLICK} any world to see the worlds that want what it makes: they <b style="color:#ff9f43">glow orange</b>.`
    + ` <span class="rarkey">What each world makes: <svg viewBox="-6 -6 12 12"><circle class="rar common" r="3.2" stroke-width="1.6"/></svg> common <svg viewBox="-6 -6 12 12"><path class="rar uncommon" d="${triPath(0, 0, 5.5)}"/></svg> uncommon <svg viewBox="-6 -6 12 12"><path class="rar rare" d="${starPath(0, 0, 5.5)}"/></svg> rare.</span>`;
  $('trade-side').innerHTML = tradeSide();
}
/**
 * 11 Dec 2026 (owner: "it's hard to tell which planets make what… clicking on a planet that makes something should show all
 * the planets that want that resource"): the worlds that want resource `key`, nearest first by hyperlane jumps from `from`
 * (they're also ringed orange on the trade map).
 */
/** A five-pointed star centred on (x, y), outer radius r (the trade map's mark for a world making a rare resource). */
/** An upward triangle centred on (x, y), outer radius r (the trade map's mark for a world making an uncommon resource). */
function triPath(x, y, r) {
  return `M${x} ${(y - r).toFixed(2)}L${(x + r * 0.87).toFixed(2)} ${(y + r * 0.5).toFixed(2)}L${(x - r * 0.87).toFixed(2)} ${(y + r * 0.5).toFixed(2)}Z`;
}
function starPath(x, y, r) {
  let d = '';
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? r * 0.45 : r; d += `${k ? 'L' : 'M'}${(x + q * Math.cos(a)).toFixed(2)} ${(y + q * Math.sin(a)).toFixed(2)}`; }
  return d + 'Z';
}
function wantersText(from, key) {
  const want = world.planets.filter((Q) => Q.id !== from && goodsAt(world, Q.id).w.includes(key));
  if (!want.length) return `<p class="hint">No world wants ${esc(RESOURCE[key].name)}.</p>`;
  const hops = new Map([[from, 0]]), q = [from], adj = worldLanes(world);
  while (q.length) { const a = q.shift(); for (const b of adj.get(a) || []) if (!hops.has(b)) { hops.set(b, hops.get(a) + 1); q.push(b); } }
  const jumps = (id) => hops.get(id) ?? Infinity;
  want.sort((a, b) => jumps(a.id) - jumps(b.id) || a.name.localeCompare(b.name));
  const near = want.slice(0, 8).map((Q) => `<button class="small want-w" data-tfocus="${Q.id}" title="${esc(Q.owner === null ? 'Militia' : playerName(world, Q.owner))}"><b>${esc(Q.name)}</b> <span class="hint">${Number.isFinite(jumps(Q.id)) ? `${jumps(Q.id)} jump${jumps(Q.id) === 1 ? '' : 's'}` : 'no lane'}${Q.owner !== null && Q.owner !== ui.me && !mayTradeAt(world, ui.me, Q.id) ? ' · can\'t call' : ''}</span></button>`).join('');
  return `<p><b>${want.length} world${want.length === 1 ? '' : 's'} want${want.length === 1 ? 's' : ''}</b> ${resChip(key)} (glowing orange). Nearest:</p><div class="want-list">${near}</div>`;
}
function tradeSide() {
  let h = '';
  const P = tradeHome === null ? null : world.planets[tradeHome];
  if (!P) {
    const mine = world.planets.filter((Q) => Q.owner === ui.me);
    const trading = mine.filter((Q) => Q.myards?.length || world.routes?.[Q.id]);
    h += `<h4>Your trade</h4>`;
    const tr = me().trade, out = tripsOf(world, ui.me);
    h += `<p class="hint">${tr ? `${fmt(tr.trips)} trips home so far: ${fmt(tr.earned)} cr earned, ${fmt(tr.tolls)} cr of tolls from other players' merchants${tr.clones ? `, ${fmt(tr.clones)} citizens cloned` : ''}.` : 'No trips home yet.'} ${out.length} trip${out.length === 1 ? '' : 's'} out now.</p>`;
    if (trading.length) {
      // 12 Dec 2026: the overview lists every route with what a trip brings, so it isn't the route planner again.
      h += `<table class="route-tab"><tr><th>World</th><th>Stops</th><th>Matches</th><th>A trip</th><th></th></tr>${trading.map((Q) => {
        const Rt = world.routes?.[Q.id], q = Rt ? quoteTrip(world, ui.me, Q.id) : null, ny = countYards(Q.myards);
        const trip = !Rt ? '<span class="hint">no route</span>' : !q?.ok ? `<span class="hint">${esc(q?.error || '?')}</span>` : !ny ? '<span class="hint">no merchant shipyard</span>' : `<b>${fmt(q.net)} cr</b> <span class="hint">· ${fmtHours(q.hours)}</span>`;
        return `<tr class="${Rt ? 'route-row' : ''}${Q.id === tradeHi ? ' hi' : ''}" ${Rt ? `data-thi="${Q.id}" title="Click to light this route up on the map"` : ''}><td><b>${esc(Q.name)}</b><br><span class="hint">${fmt(ny)} merchant shipyard${ny === 1 ? '' : 's'}</span></td><td>${Rt ? Rt.stops.length - 1 : '—'}</td><td>${q?.ok ? `${q.matches.length} <span class="hint">(+${fmt(q.perHold - TRADE_BASE)} cr a hold)</span>` : '—'}</td><td>${trip}</td><td><button class="small route-btn" data-tw="${Q.id}">${Rt ? 'Change route' : 'Create route'}</button></td></tr>`;
      }).join('')}</table>`;
    } else h += `<p class="hint">None of your worlds trade yet. ${CLICK} one of your worlds on this map and press <b>Create its route</b>, then build a merchant shipyard there (its Trade section on the galaxy map) to send ships along it.</p>`;
    if (out.length) {
      const soon = [...out].sort((a, b) => a.back - b.back);
      h += `<h4>Trips out</h4><table>${soon.slice(0, 10).map((T) => `<tr><td>${esc(world.planets[T.from]?.name ?? '?')}</td><td>${fmt(T.holds)} hold${T.holds === 1 ? '' : 's'}${T.vats ? `, ${fmt(T.vats)} vat${T.vats === 1 ? '' : 's'}` : ''}</td><td><b>${fmt(T.net)} cr</b></td><td>back in <span data-arrive="${T.back}"></span></td></tr>`).join('')}</table>${soon.length > 10 ? `<p class="hint">and ${soon.length - 10} more.</p>` : ''}`;
    }
  } else {
    h += `<h4>Route from ${esc(P.name)}</h4>`;
    // 12 Dec 2026 (owner: "can you show matching resources on a trade route"): a resource that matches on this route is
    // ticked and lit green, one that doesn't is dimmed; the matches are listed below (12 Dec: no arrows on the map, too cluttered).
    // 12 Dec 2026 (owner: "if 2 planets make nitrogen and they are matched they should both be green… a player can easily tell
    // what still needs matching that way by ticking all resources"): every world on the route making a resource that some
    // world on it wants is ticked, not only the one the trip counts it from.
    const M = draftMatches(), made = (j, r) => M.some((m) => m.res === r && m.to !== j), got = (j, r) => M.some((m) => m.to === j && m.res === r);
    const chip = (r, on) => resChip(r, on ? ' match' : ' dim').replace('">', `">${on ? '✓ ' : ''}`);
    h += tradeDraft.map((id, k) => { const Q = world.planets[id], g = goodsAt(world, id); return `<div class="stop"><b>${k === 0 ? '⌂' : k}</b><span>${esc(Q.name)} <span class="hint">${Q.owner === ui.me ? 'yours' : `${esc(playerName(world, Q.owner))} · toll ${Math.round(TOLL_SHARE * 100)}%`}</span></span><span>${g.m.map((x) => chip(x, made(id, x))).join('')}<span class="hint"> → wants </span>${g.w.map((x) => chip(x, got(id, x))).join('')}</span></div>`; }).join('');
    if (tradeDraft.length >= 2) h += M.length ? `<h4>Matching resources <span class="hint">(${M.length}, +${fmt(M.reduce((a, m) => a + resourceValue(m.res), 0))} cr a cargo hold)</span></h4><div class="matches">${M.map((m) => `<div>${resChip(m.res, ' match')} <span>${esc(world.planets[m.from].name)} → ${esc(world.planets[m.to].name)}</span> <span class="hint">+${fmt(resourceValue(m.res))} cr</span></div>`).join('')}</div>`
      : `<p class="hint"><b>No matching resources yet:</b> no world on this route wants what another one on it makes, so each hold earns only the basic ${TRADE_BASE} cr. ${CLICK} a world to see who wants what it makes.</p>`;
    const T = tradeQuote(), q = T?.q;
    if (!q) h += `<p class="hint">Add at least one more world.</p>`;
    else if (!q.ok) h += `<p class="hint"><b>${esc(q.error)}</b></p>`;
    else {
      h += `<h4>Each trip${T.sample ? ' <span class="hint">(no merchant shipyard here yet: shown for one with a 1-hold ship)</span>' : ''}</h4><table>`;
      h += `<tr><td>Ships</td><td>${fmt(q.ships)} every ${MERCHANT_INTERVAL_MIN} min, ${fmt(q.holds)} cargo hold${q.holds === 1 ? '' : 's'}</td></tr>`;
      h += `<tr><td>There and back</td><td>${fmtHours(q.hours)}</td></tr>`;
      h += `<tr><td>A cargo hold earns</td><td>${fmt(q.perHold)} cr (${TRADE_BASE} + resources)</td></tr>`;
      // 17 Dec 2026 (owner: "hourly rate is just confusing people you can remove it. also tolls should not reduce the trade income"):
      // no cr/h, no separate Profit line (it is what you get); tolls are shown as extra money the other players earn.
      h += `<tr><td><b>You get</b></td><td><b>${fmt(q.net)} cr</b> a trip</td></tr>`;
      if (q.tolls.length) h += `<tr><td>Tolls earned by others</td><td>${q.tolls.map(([o, c]) => `${esc(playerName(world, o))} ${fmt(c)}`).join(', ')} cr <span class="hint">(extra, not taken from you)</span></td></tr>`;
      if (q.clones) h += `<tr><td>Cloning vats</td><td>${fmt(q.clones)} of your citizens at each of the ${q.stops.length} worlds</td></tr>`;
      h += `</table>`;
    }
    const saved = world.routes?.[P.id]?.stops, same = saved && saved.length === tradeDraft.length && saved.every((x, k) => x === tradeDraft[k]);
    const why = tradeDraft.length >= 2 ? routeProblem(world, ui.me, tradeDraft) : 'Add at least one more world.';
    h += `<div class="row"><button class="small go" data-tact="save" ${why || same || busy ? 'disabled' : ''} title="${esc(why || (same ? 'This is the route already' : 'Merchants sail this route from their next departure'))}">Save route</button>
      <button class="small" data-tact="undo" ${tradeDraft.length < 2 ? 'disabled' : ''}>Remove last stop</button>
      ${saved ? `<button class="small danger" data-tact="clear" ${busy ? 'disabled' : ''}>Delete route</button>` : ''}
      <button class="small" data-tact="back">All your routes</button></div>`;
  }
  if (tradeFocus !== null) {
    const Q = world.planets[tradeFocus], g = goodsAt(world, Q.id);
    h += `<h4>${esc(Q.name)}${tradeHome === null && Q.owner === ui.me ? ` <button class="small go route-btn-inline" data-tw="${Q.id}">${world.routes?.[Q.id] ? 'Change its route' : 'Create its route'}</button>` : ''}</h4><p class="hint">${Q.owner === null ? 'Militia' : Q.owner === ui.me ? 'Yours' : `${esc(playerName(world, Q.owner))} · ${RELATION_NAME[relationOf(world, ui.me, Q.owner)]}`}${Q.owner === ui.me || mayTradeAt(world, ui.me, Q.id) ? '' : ' · your merchants can\'t call here'}</p><p>Makes ${g.m.map((x) => resChip(x)).join('') || '—'}<br>Wants ${g.w.map((x) => resChip(x)).join('') || '—'}</p>`;
    for (const k of g.m) h += wantersText(Q.id, k);
  }
  // The resources: value and how many worlds make and want each (click to light them up on the map).
  h += `<h4>Resources</h4><table>${resourcesIn(world).map((x) => {
    const mk = world.planets.filter((Q) => goodsAt(world, Q.id).m.includes(x.key)).length, wt = world.planets.filter((Q) => goodsAt(world, Q.id).w.includes(x.key)).length;
    return `<tr class="res-row${tradeRes === x.key ? ' on' : ''}" data-tres="${x.key}"><td>${resChip(x.key)}</td><td>+${fmt(RESOURCE_VALUE[x.tier])} cr</td><td>${mk} make</td><td>${wt} want</td></tr>`;
  }).join('')}</table><p class="hint">${tradeRes ? `<b>${esc(RESOURCE[tradeRes].name)}</b>: the worlds that want it glow orange. ` : ''}A world on a route that wants a resource another world on it makes adds that resource's value to every cargo hold, each trip. Every world held by another player earns its owner a ${Math.round(TOLL_SHARE * 100)}% toll on top of your pay. Placeholder numbers, to be balanced.</p>`;
  return h;
}
// 12 Dec 2026 (owner: "the trade button at the top just takes the player to the same screen as the plan a trade route button
// they should be different"): the top button always opens the overview of all your trade; a world's own button plans its route.
$('trade-btn').addEventListener('click', () => openTradeMap(null));
$('trade-close').addEventListener('click', () => $('trade').close());
$('trade-map').addEventListener('click', (e) => {
  const t = e.target.closest('[data-w]');
  if (!t) return;
  const id = Number(t.dataset.w), P = world.planets[id];
  tradeFocus = id;
  tradeRes = goodsAt(world, id).m[0] ?? tradeRes; // ring every world that wants what this one makes
  if (tradeHome === null && world.routes?.[id]?.owner === ui.me) tradeHi = id; // one of your routes' home world: light its route up
  if (tradeHome !== null && id === tradeDraft[tradeDraft.length - 1] && tradeDraft.length > 1) tradeDraft.pop();
  else if (tradeHome !== null && tradeNext().has(id)) tradeDraft.push(id);
  else if (P.owner === ui.me && tradeHome !== null && tradeDraft.length <= 1) editRoute(id); // another of your worlds: plan its route instead
  renderTradeMap();
});
$('trade-side').addEventListener('click', async (e) => {
  const rw = e.target.closest('[data-tw]');
  if (rw) { editRoute(Number(rw.dataset.tw)); renderTradeMap(); return; }
  const hr = e.target.closest('[data-thi]');
  if (hr) { const id = Number(hr.dataset.thi); tradeHi = tradeHi === id ? null : id; renderTradeMap(); return; }
  const wf = e.target.closest('[data-tfocus]');
  if (wf) { tradeFocus = Number(wf.dataset.tfocus); renderTradeMap(); return; }
  const rs = e.target.closest('[data-tres]');
  if (rs) { tradeRes = tradeRes === rs.dataset.tres ? null : rs.dataset.tres; renderTradeMap(); return; }
  const b = e.target.closest('[data-tact]');
  if (!b || busy) return;
  const act = b.dataset.tact;
  if (act === 'back') { tradeHome = null; tradeDraft = []; tradeFocus = null; renderTradeMap(); return; }
  if (act === 'undo') { if (tradeDraft.length > 1) tradeDraft.pop(); renderTradeMap(); return; }
  const stops = act === 'clear' ? null : [...tradeDraft], home = tradeHome;
  const r = await perform({ type: 'route', planet: home, stops }, () => setRoute(world, ui.me, home, stops));
  if (!r.ok) return toast(r.error, true);
  if (act === 'clear') tradeDraft = [home];
  toast(act === 'clear' ? `Trade route from ${world.planets[home].name} deleted.` : `Trade route from ${world.planets[home].name} saved.`);
  save(); renderTradeMap(); renderPanel(true);
});

// ------------------------------------------------------------ pirates
// 3.0 piracy (owner, 7 Dec 2026): hire pirate ships from any ship design in play at exactly its price, into as many pirate
// fleets as you like; send a fleet to lie in wait for another player's merchants or to join an upcoming battle on any
// player's side. Nobody else is shown who hired them (src/world/pirates.js).
let pirSearch = '', pirFocus = null; // pirFocus: a merchant world to preselect (from a world panel)
function openPirates(focusPlanet = null) {
  if (!piratesOn(world)) return;
  pirFocus = focusPlanet;
  renderPirates(true);
  if (!$('pirates').open) $('pirates').showModal();
}
const shipsText = (ships) => Object.entries(ships).filter(([, n]) => n > 0).map(([d, n]) => `${fmt(n)} × ${esc(world.designs[d]?.name ?? '?')}`).join(', ') || 'no ships';
const pirateWorth = (ships) => Object.entries(ships).reduce((s, [d, n]) => s + (world.designs[d] ? n * worthOf(world, d) : 0), 0);
function pirateOrderText(F) {
  const T = F.target, rest = restingAt(F, world.clock) ? ` <b>Resting after its last battle:</b> ready to fight again in <span data-arrive="${F.rest}"></span>.` : '';
  return pirateOrderText0(F, T) + rest;
}
function pirateOrderText0(F, T) {
  if (goingBack(world, F)) return `<b>Rebuilding.</b> Once it's at full strength it goes back to rob ${who(F.beaten.owner)}'s merchants at <b>${esc(world.planets[F.beaten.planet].name)}</b>. Recall it if you don't want that.`;
  if (!T) return '<b>No orders.</b> Send it after some merchants or into a battle.';
  if (T.kind === 'merchant') {
    const P = world.planets[T.planet], why = notSailing(world, T.planet);
    if (why) return `<b class="why">No merchants are sailing from ${esc(P.name)}</b>: ${why}. The fleet waits there for ${who(P.owner)}'s merchants and attacks if they start sailing again. Recall it, or send it somewhere else.`;
    return `Lying in wait for ${who(P.owner)}'s merchants at <b>${esc(P.name)}</b>: they set off next in <span data-arrive="${P.mnext}"></span>. It keeps robbing every departure until you recall it or it's beaten (after each battle it rests ${fmtHours(PIRATE_REST_MIN / 60)}, so on one route it catches every second departure).`;
  }
  const sg = world.sieges.find((x) => x.id === T.siege), P = sg ? world.planets[sg.planet] : null;
  return P ? `Will fight for ${who(T.side)} in the battle at <b>${esc(P.name)}</b>, in <span data-arrive="${sg.startsAt}"></span>. Survivors come back here afterwards.` : 'Waiting for its battle.';
}
function renderPirates(all = false) {
  const pl = me(), mine = pirateFleetsOf(world, ui.me), S = pirateSummary(world, ui.me);
  const mts = merchantTargets(world, ui.me), bts = battleTargets(world, ui.me).filter((b) => b.sides.length);
  let h = `<p class="hint" style="font-size:13px">Pirates don't travel: they appear in the battle you send them to and vanish after. Nobody is shown who hired them: battles, the combat log and replays just say <b>Pirates</b>. ${pl.freeVats ? `<b>You have ${fmt(pl.freeVats)} free cloning vat${pl.freeVats === 1 ? '' : 's'}</b> from robbed merchants: your next ${pl.freeVats === 1 ? 'one is' : pl.freeVats + ' are'} free (build them in a world's Citizens section).` : ''} ${VATS_PER_FREE_VAT === 1 ? 'Every cloning vat unit your pirates rob from merchant ships gives you one free cloning vat' : `Every ${VATS_PER_FREE_VAT} cloning vat units your pirates rob from merchant ships give you one free cloning vat`}${pl.vatLoot ? ` (${fmt(pl.vatLoot)} of ${VATS_PER_FREE_VAT} so far)` : ''}.</p>`;
  h += `<h4>Your pirate fleets${mine.length ? ` <span class="hint">· ${fmt(S.ships)} ships · ${fmtCr(S.value)}</span>` : ''}</h4>`;
  if (!mine.length) h += '<p class="hint">None yet: hire some below.</p>';
  for (const F of mine) {
    const n = countShips(F.ships), st = F.stats || {};
    h += `<div class="pir-card" data-pf="${esc(F.id)}"><div class="pir-head"><b>${esc(F.name)}</b><span class="hint">${n ? `${shipsText(F.ships)} · ${fmtCr(pirateWorth(F.ships))}` : 'no ships left'}</span><button class="small" data-pa="rename">Rename</button></div>`;
    h += `<p class="hint">${pirateOrderText(F)}</p>`;
    if (F.last) h += `<p class="hint"><i>${esc(F.last.text)}</i></p>`;
    if (st.battles) h += `<p class="hint">${fmt(st.battles)} battle${st.battles === 1 ? '' : 's'} · ${fmt(st.loot)} cr robbed${st.vats ? ` · ${fmt(st.vats)} vats` : ''} · ${fmtCr(st.lost)} of ships lost</p>`;
    if (n) {
      const mOpts = mts.map((id) => { const P = world.planets[id]; return `<option value="${id}" ${F.target?.kind === 'merchant' && F.target.planet === id ? 'selected' : !F.target && pirFocus === id ? 'selected' : ''}>${esc(P.name)} (${esc(playerName(world, P.owner))}, ${fmt(countYards(P.myards))} merchant shipyard${countYards(P.myards) === 1 ? '' : 's'}${notSailing(world, id) ? ', not sailing now' : ''})</option>`; }).join('');
      const bOpts = bts.filter((b) => !restingAt(F, b.startsAt)).flatMap((b) => b.sides.map((o) => `<option value="${b.siege}|${o}" ${F.target?.kind === 'battle' && F.target.siege === b.siege && F.target.side === o ? 'selected' : ''}>${esc(world.planets[b.planet].name)} in ${inText(b.startsAt - world.clock)}: fight for ${esc(playerName(world, o))}${o === ui.me ? ' (you)' : ''}</option>`)).join('');
      h += `<div class="row pir-row"><select data-pa="msel" ${mts.length ? '' : 'disabled'}><option value="">${mts.length ? 'Merchants to rob…' : 'Nobody has merchant shipyards yet'}</option>${mOpts}</select><button class="small go" data-pa="merchant" ${busy || !mts.length ? 'disabled' : ''}>Intercept</button></div>`;
      h += `<div class="row pir-row"><select data-pa="bsel" ${bts.length ? '' : 'disabled'}><option value="">${bts.length ? 'An upcoming battle, and whose side…' : 'No upcoming battles right now'}</option>${bOpts}</select><button class="small go" data-pa="battle" ${busy || !bts.length ? 'disabled' : ''}>Join battle</button></div>`;
    }
    // Auto build's replenishing (22 Dec 2026): the ships this fleet loses are hired again.
    const AR = autoOf(world, ui.me).rules.find((r) => r.kind === 'pir' && r.fleet === F.id);
    if (AR) {
      const have = Object.entries(AR.ships).reduce((t, [d, k]) => t + Math.min(k, F.ships[d] || 0), 0), full = countShips(AR.ships);
      h += `<p class="hint"><b>Auto replenish is on</b>: Auto build hires back the ships this fleet loses, up to ${shipsText(AR.ships)} (${have >= full ? 'at full strength now' : `${fmt(have)} of ${fmt(full)} now`}). Hiring more into it by hand raises that.</p>
        <label class="check"><input type="checkbox" data-pc="again" ${AR.again ? 'checked' : ''} ${busy ? 'disabled' : ''}> If merchants beat it, attack the same trade route again once it's back at full strength</label>
        <p class="hint">It keeps going back, and keeps spending your credits on new ships, until you untick this or recall it.</p>
        <div class="row pir-row"><button class="small" data-pa="auto" ${busy || !n ? 'disabled' : ''} title="${n ? 'Take the fleet as it is right now as its full strength' : 'The fleet has no ships right now'}">Set to what it has now</button><button class="small" data-pa="autostop" ${busy ? 'disabled' : ''}>Stop replenishing</button></div>`;
    } else h += `<div class="row pir-row"><button class="small" data-pa="auto" ${busy || !n ? 'disabled' : ''} title="${n ? 'Auto build hires back the ships this fleet loses, whenever you have the credits, also while you\'re away. It takes turns with your other auto-builds.' : 'Hire the ships it should have first'}">Auto replenish</button></div>`;
    const others = mine.filter((x) => x !== F);
    h += `<div class="row pir-row">${F.target || goingBack(world, F) ? `<button class="small" data-pa="recall" ${busy ? 'disabled' : ''}>Recall</button>` : ''}${others.length && n ? `<select data-pa="into"><option value="">Merge into…</option>${others.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select><button class="small" data-pa="merge" ${busy ? 'disabled' : ''}>Merge</button>` : ''}${!n ? `<button class="small danger" data-pa="disband" ${busy ? 'disabled' : ''}>Disband</button>` : ''}</div></div>`;
  }
  $('pir-fleets').innerHTML = h;
  if (all) { $('pir-search').value = pirSearch; renderPirateHire(); }
  else { // keep what's typed; refresh the fleet choices
    const sel = $('pir-into'), keep = sel.value;
    sel.innerHTML = `<option value="">A new pirate fleet</option>${mine.map((F) => `<option value="${esc(F.id)}">${esc(F.name)}</option>`).join('')}`;
    sel.value = [...sel.options].some((o) => o.value === keep) ? keep : '';
  }
}
function renderPirateHire() {
  const words = searchWords(pirSearch);
  const all = hireableDesigns(world);
  const list = all.filter((id) => { const D = world.designs[id], hay = searchWords(`${D.name} ${D.owner === null || D.owner === undefined ? 'militia' : playerName(world, D.owner)}`); return words.every((w) => hay.some((x) => x.startsWith(w))); });
  const mine = pirateFleetsOf(world, ui.me), cr = me().credits;
  $('pir-into').innerHTML = `<option value="">A new pirate fleet</option>${mine.map((F) => `<option value="${esc(F.id)}">${esc(F.name)}</option>`).join('')}`;
  $('pir-list').innerHTML = list.length ? list.slice(0, 60).map((id) => {
    const D = world.designs[id], c = pirateCost(world, id), by = D.owner === null || D.owner === undefined ? 'militia' : esc(playerName(world, D.owner));
    // 3.0 research: Pirates must be researched; the ship's own weapons don't matter (owner)
    const m = hasTech(world, ui.me, 'pirates') ? [] : ['pirates'];
    const why = m.length ? `Not researched yet: ${m.map((k) => TECH[k].name).join(', ')}` : '';
    return `<div class="pir-hire${why ? ' locked' : ''}" data-pd="${esc(id)}"><span><b>${esc(D.name)}</b> <span class="hint">${by} · map speed ${(D.speed ?? 0).toFixed(1)}${why ? ` · <span class="why">${esc(why)}</span>` : ''}</span></span><span>${fmt(c)} cr each</span><input type="number" min="1" max="${MAX_PIRATE_HIRE}" value="1" inputmode="numeric" aria-label="How many" data-each="${c}"><button class="small go" data-pa="hire" ${busy || me().eliminated || cr < c || why ? 'disabled' : ''} title="${esc(why)}">Hire · <span class="pir-total">${fmt(c)}</span> cr</button></div>`;
  }).join('') + (list.length > 60 ? `<p class="hint">${list.length - 60} more: type to narrow it down.</p>` : '')
    : `<p class="hint">${all.length ? 'No design matches.' : 'No ship designs in play yet.'}</p>`;
}
$('pirates-btn').addEventListener('click', () => openPirates());
$('pirates-close').addEventListener('click', () => $('pirates').close());
$('pir-search').addEventListener('input', () => { pirSearch = $('pir-search').value; renderPirateHire(); });
// The total for the number typed (owner, 10 Dec 2026: "show total price of pirate ships to be hired").
$('pir-list').addEventListener('input', (e) => {
  const inp = e.target.closest('input[data-each]');
  if (!inp) return;
  const row = inp.closest('[data-pd]'), b = row.querySelector('[data-pa="hire"]'), n = Math.floor(Number(inp.value)), each = Number(inp.dataset.each);
  const ok = Number.isInteger(n) && n >= 1 && n <= MAX_PIRATE_HIRE, total = ok ? n * each : 0;
  row.querySelector('.pir-total').textContent = ok ? fmt(total) : '—';
  b.disabled = busy || me().eliminated || !ok || me().credits < total || row.classList.contains('locked');
  b.title = row.classList.contains('locked') ? b.title : !ok ? `Hire 1 to ${fmt(MAX_PIRATE_HIRE)} at a time` : me().credits < total ? `You have ${fmt(me().credits)} credits` : '';
});
$('pirates').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-pa]');
  if (!b || busy) return;
  const act = b.dataset.pa;
  if (act === 'hire') {
    const row = b.closest('[data-pd]'), id = row.dataset.pd, n = Math.floor(Number(row.querySelector('input').value)), into = $('pir-into').value || null;
    const r = await perform({ type: 'hire', design: id, count: n, fleet: into }, () => { const x = hirePirates(world, ui.me, id, n, into); return x.ok ? { ok: true, fleet: x.fleet.id, price: x.price } : x; });
    if (!r.ok) return toast(r.error, true);
    toast(`Hired ${fmt(n)} × ${world.designs[id]?.name ?? 'ships'} for ${fmt(r.price)} cr.`);
    save(); renderPirates(); renderPirateHire(); if (r.fleet) $('pir-into').value = r.fleet; return;
  }
  const card = b.closest('[data-pf]');
  if (!card) return;
  const fid = card.dataset.pf, F = pirateFleetsOf(world, ui.me).find((x) => x.id === fid);
  if (!F) return;
  let action = null, local = null, done = '';
  if (act === 'merchant') {
    const v = card.querySelector('[data-pa="msel"]').value;
    if (v === '') return toast('Pick whose merchants to rob first.', true);
    const target = { kind: 'merchant', planet: Number(v) };
    action = { type: 'pirateOrder', fleet: fid, target }; local = () => setPirateTarget(world, ui.me, fid, target);
    done = `${F.name} will rob the next merchants leaving ${world.planets[target.planet].name}.`;
  } else if (act === 'battle') {
    const v = card.querySelector('[data-pa="bsel"]').value;
    if (v === '') return toast('Pick a battle and a side first.', true);
    const [siege, side] = v.split('|').map(Number), target = { kind: 'battle', siege, side };
    action = { type: 'pirateOrder', fleet: fid, target }; local = () => setPirateTarget(world, ui.me, fid, target);
    done = `${F.name} will fight for ${playerName(world, side)}.`;
  } else if (act === 'recall') {
    action = { type: 'pirateOrder', fleet: fid, target: null }; local = () => setPirateTarget(world, ui.me, fid, null); done = `${F.name} recalled.`;
  } else if (act === 'merge') {
    const into = card.querySelector('[data-pa="into"]').value;
    if (!into) return toast('Pick the fleet to merge it into.', true);
    action = { type: 'pirateMerge', from: fid, into }; local = () => mergePirates(world, ui.me, fid, into); done = 'Fleets merged.';
  } else if (act === 'auto') {
    action = { type: 'autoPirate', fleet: fid }; local = () => { const r = setAutoPirate(world, ui.me, fid); return r.ok ? { ok: true } : r; };
    done = `Auto build keeps ${F.name} at ${shipsText(F.ships).replace(/<[^>]+>/g, '')}: the ships it loses are hired again when you have the credits.`;
  } else if (act === 'autostop') {
    const R = autoOf(world, ui.me).rules.find((r) => r.kind === 'pir' && r.fleet === fid);
    if (!R) return;
    action = { type: 'autoStop', id: R.id }; local = () => removeAutoRule(world, ui.me, R.id); done = `${F.name} is no longer replenished.`;
  } else if (act === 'disband') {
    action = { type: 'pirateDisband', fleet: fid }; local = () => disbandPirates(world, ui.me, fid); done = `${F.name} disbanded.`;
  } else if (act === 'rename') {
    const name = prompt('Name this pirate fleet', F.name);
    if (name === null) return;
    action = { type: 'pirateRename', fleet: fid, name }; local = () => renamePirates(world, ui.me, fid, name); done = 'Renamed.';
  }
  if (!action) return;
  const r = await perform(action, local);
  if (!r.ok) return toast(r.error, true);
  toast(done); save(); renderPirates(); renderPirateHire();
});

$('pirates').addEventListener('change', async (e) => {
  const c = e.target.closest('input[data-pc="again"]');
  if (!c) return;
  const fid = c.closest('[data-pf]').dataset.pf, F = pirateFleetsOf(world, ui.me).find((x) => x.id === fid), on = c.checked;
  if (!F || busy) { c.checked = !on; return; }
  const r = await perform({ type: 'autoPirateAgain', fleet: fid, on }, () => setAutoPirateAgain(world, ui.me, fid, on));
  if (!r.ok) { c.checked = !on; return toast(r.error, true); }
  toast(on ? `If merchants beat ${F.name}, it goes back to the same trade route once it's rebuilt.` : `If ${F.name} is beaten, it waits for your orders.`);
  save(); renderPirates();
});

function syncDipBadge() {
  const n = proposalsFor(world, ui.me).length + (me()?.eliminated ? 0 : vassalAsksFor(world, ui.me).length) + (me()?.eliminated ? 0 : exilesFor(world, ui.me).length), b = $('dip-badge');
  b.hidden = !n; b.textContent = String(n);
}
// Battle simulator (owner, Nov 2026: new players might never find the designer's Test battle):
// the designer opened with no world, straight into its test battle.
$('sim-btn').addEventListener('click', () => openDesigner(-1, 'sim'));

// ------------------------------------------------------------ fleet stances
// Owner, 25 Nov 2026 (a player's request): change the stance and start position of every ship of a
// design in play at once. Lists your designs with ships, shipyards or defences anywhere.
function ordersInPlay() {
  const by = new Map(), row = (id) => { if (!by.has(id)) by.set(id, { id, ships: 0, yards: 0 }); return by.get(id); };
  for (const P of world.planets) {
    for (const g of P.garrison) if (g.owner === ui.me && g.n > 0) row(g.design).ships += g.n;
    if (P.owner === ui.me) for (const y of P.yards) row(y.design).yards += yardN(y);
  }
  for (const f of world.fleets) if (f.owner === ui.me) for (const [d, n] of Object.entries(f.ships)) if (n > 0) row(d).ships += n;
  return [...by.values()].filter((r) => world.designs[r.id]?.owner === ui.me)
    .sort((a, b) => b.yards - a.yards || b.ships - a.ships || world.designs[a.id].name.localeCompare(world.designs[b.id].name));
}
const stanceOptions = (info, cur, hint = 'hint') => Object.entries(info).map(([k, v]) => `<option value="${k}" title="${esc(v[hint] || v.hint)}"${k === cur ? ' selected' : ''}>${esc(v.label)}</option>`).join('');
/**
 * Admirals in Fleet and admirals (owner, 18 Dec 2026: "another place you can command admirals ... the full list of admirals you can quickly
 * scroll down"): each with where they are, their orders and order buttons, and their ship's stance; an "All admirals" row sets every ship's.
 */
function admiralStanceRows() {
  const list = world.admirals ? admiralsOf(world, ui.me).filter((A) => A.active) : [];
  if (!list.length) return '';
  const row = (id, name, hint, s) => {
    const sel = (key, info) => `<select data-ord="${key}" data-adm="${esc(id)}" title="${esc(info[s[key]]?.hint || 'Your admirals\' ships differ. Pick one to set them all.')}">${s[key] ? '' : '<option value="" selected disabled>Mixed</option>'}${stanceOptions(info, s[key])}</select>`;
    const A = world.admirals[id];
    const more = A ? `<div class="ords"><dl class="kv"><dt>Orders</dt><dd>${ORDER_TEXT(A)}</dd>${admiralStatusRow(A) || admiralPlanText(A)}<dt>Doing now</dt><dd>${admiralWhere(A, !!admiralStatus(A))}</dd>${slowestRow(admiralShips(world, A), A.ship)}</dl>${admiralOrderRows(A)}<div class="row"><button class="small" data-act="goto" data-planet="${A.at ?? A.planet}">Show on the map</button></div></div>` : '';
    return `<div class="order${A ? ' adm' : ''}"><div class="nm"><b title="${esc(name)}">${esc(name)}</b><span class="hint">${hint}</span></div><label>Ship's stance${sel('stance', STANCE_INFO)}</label><label>Start${sel('place', PLACE_INFO)}</label>${more}</div>`;
  };
  const all = list.map((A) => admiralStance(world, A)), same = (k) => (all.every((s) => s[k] === all[0][k]) ? all[0][k] : null);
  return '<h4>Admirals</h4>'
    + (list.length > 1 ? row('all', 'All admirals\' ships', `sets the stance of all ${list.length} at once`, { stance: same('stance'), place: same('place') }) : '')
    + list.map((A, k) => row(A.id, `Admiral ${A.name}`, `${esc(world.designs[A.ship]?.name ?? '?')} · level ${A.level} · ${esc(world.planets[A.planet].name)}`, all[k])).join('');
}
function renderOrders() {
  const rows = ordersInPlay(), admirals = admiralStanceRows();
  if (!rows.length && !admirals) { $('orders-list').innerHTML = '<p class="hint">You have no ships, shipyards or defences in play yet.</p>'; return; }
  const opts = stanceOptions;
  $('orders-list').innerHTML = (admirals && rows.length ? '<h4>Designs</h4>' : '') + rows.map((r) => {
    const D = world.designs[r.id], d = designOf(world, r.id), fixed = !!D.fixed;
    const what = [r.ships ? `${fmt(r.ships)} ${fixed ? (r.ships === 1 ? 'defence' : 'defences') : (r.ships === 1 ? 'ship' : 'ships')}` : '', r.yards ? `${r.yards} shipyard${r.yards === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
    const place = PLACE_INFO[d.place] ? d.place : 'auto';
    const stance = fixed ? '<label>Stance<select disabled title="Defences never move"><option>None</option></select></label>'
      : `<label>Stance<select data-ord="stance" data-d="${esc(r.id)}" title="${esc(STANCE_INFO[d.stance]?.hint || '')}">${opts(STANCE_INFO, d.stance)}</select></label>`;
    return `<div class="order"><div class="nm"><b title="${esc(D.name)}">${esc(D.name)}</b><span class="hint">${esc(D.cls || '')}${fixed ? ' defence' : ''} · ${what}</span></div>${stance}<label>Start<select data-ord="place" data-d="${esc(r.id)}" title="${esc(PLACE_INFO[place][fixed ? 'defHint' : 'hint'])}">${opts(PLACE_INFO, place, fixed ? 'defHint' : 'hint')}</select></label></div>`;
  }).join('') + admirals;
}
$('orders-btn').addEventListener('click', () => { renderOrders(); $('orders').showModal(); });
// Admirals' orders from Fleet and admirals (18 Dec 2026). Attack… / Defend… close the window to pick the world on the map, then it opens again
// where it was (ordersBack holds the scroll position).
let ordersBack = null;
function ordersReturn() {
  if (ordersBack === null || admPick) return;
  const y = ordersBack; ordersBack = null;
  renderOrders(); $('orders').showModal(); $('orders-list').scrollTop = y;
}
$('orders-list').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b || b.disabled) return;
  const act = b.dataset.act, y = $('orders-list').scrollTop;
  if (act === 'adm-order') { await setAdmOrder(b.dataset.adm, { kind: b.dataset.kind }); renderOrders(); $('orders-list').scrollTop = y; }
  else if (act === 'adm-pick') {
    const A = world.admirals[b.dataset.adm];
    ordersBack = y; $('orders').close();
    const P = world.planets[A.at ?? A.planet]; cam.x = P.x; cam.y = P.y; select({ kind: 'planet', id: A.planet });
    admPick = { aid: A.id, kind: b.dataset.kind }; destPick = A.at ?? world.fleets.find((f) => f.id === A.fleet)?.legs.at(-1).to ?? A.planet; renderPanel(true);
    toast(`${CLICK} the world Admiral ${A.name} should ${b.dataset.kind === 'attack' ? 'attack' : 'defend'}. Esc or empty space to cancel.`);
  } else if (act === 'goto') { $('orders').close(); const P = world.planets[Number(b.dataset.planet)]; cam.x = P.x; cam.y = P.y; cam.zoom = Math.max(cam.zoom, 1.6); select({ kind: 'planet', id: P.id }); }
});
$('orders-close').addEventListener('click', () => $('orders').close());
$('orders-list').addEventListener('change', async (e) => {
  if (e.target.dataset.act === 'adm-foe' && e.target.value !== '') { const y = $('orders-list').scrollTop; await setAdmOrder(e.target.dataset.adm, { kind: 'player', to: Number(e.target.value) }); renderOrders(); $('orders-list').scrollTop = y; return; }
  const el = e.target.closest('[data-ord]');
  if (!el) return;
  const id = el.dataset.d, key = el.dataset.ord, value = el.value, o = { [key]: value };
  if (el.dataset.adm) { el.disabled = true; await setAdmStance(el.dataset.adm, o); renderOrders(); return; }
  el.disabled = true;
  const r = await perform({ type: 'orders', design: id, ...o }, () => setDesignOrders(world, ui.me, id, o));
  if (!r.ok) { toast(r.error, true); renderOrders(); return; }
  const D = world.designs[id];
  toast(key === 'stance' ? `Every ${D?.name ?? 'ship'} now fights as ${STANCE_INFO[r.stance]?.label ?? r.stance}, from its next battle.`
    : `Every ${D?.name ?? 'ship'} now starts at ${(PLACE_INFO[r.place]?.label ?? r.place).toLowerCase()}, from its next battle.`);
  save(); renderOrders(); renderPanel(true);
});

// ------------------------------------------------------------ admiral designs
// Owner, 25 Dec 2026: "a new button admiral designs. allowing to change the default design for every level of admiral they have and 2
// additional levels". Every level from 1 (new admirals start there) to two past the best admiral.
/** Where designing for level L starts: its design, else a ship you made for an admiral there, else your best one below it, else the ready-made ship. */
function levelStart(L) {
  for (let k = L; k > 0; k--) {
    const id = defaultShip(world, ui.me, k) ?? admiralsOf(world, ui.me).find((A) => A.level === k && A.custom && worthOf(world, A.ship) <= flagshipBudget(k))?.ship;
    if (id) return world.designs[id].data;
  }
  return encodeDesign(makeFlagship(L));
}
function renderLevels() {
  const mine = admiralsOf(world, ui.me), top = topDesignLevel(world, ui.me), out = me().eliminated, box = $('lvl-list');
  box.innerHTML = '';
  for (let L = top; L >= 1; L--) {
    const id = defaultShip(world, ui.me, L), D = id ? world.designs[id] : null, here = mine.filter((A) => A.level === L), hand = here.filter((A) => A.custom && !A.dflt).length;
    const who = !here.length ? 'No admirals at this level yet' : `${here.length} admiral${here.length > 1 ? 's' : ''}: ${here.slice(0, 3).map((A) => esc(A.name)).join(', ')}${here.length > 3 ? ` and ${here.length - 3} more` : ''}${hand ? ` · ${hand} in ${hand > 1 ? 'ships' : 'a ship'} you made by hand` : ''}`;
    const row = document.createElement('div');
    row.className = 'lvl';
    row.innerHTML = `<canvas width="300" height="120"></canvas><div class="nm"><b>Level ${L}: ${D ? esc(D.name) : 'ready-made ship'}</b><span class="hint">${D ? `${fmt(worthOf(world, id))} of ${fmt(flagshipBudget(L))} cr` : `Up to ${fmt(flagshipBudget(L))} cr`}</span><span class="hint">${who}</span></div>
      <div class="acts"><button class="small go" data-lv="${L}" data-k="edit" ${out ? 'disabled' : ''}>${D ? 'Change design…' : 'Design a ship…'}</button>${D ? `<button class="small" data-lv="${L}" data-k="stop" ${out ? 'disabled' : ''} title="Admirals reaching level ${L} get the ready-made ship again. Those flying this one keep it until their next level.">Stop using it</button>` : ''}</div>`;
    thumb(row.querySelector('canvas'), D ? designOf(world, id) : makeFlagship(L));
    box.append(row);
  }
}
function openLevels() { renderLevels(); if (!$('lvl').open) $('lvl').showModal(); }
$('lvl-btn').addEventListener('click', openLevels);
$('lvl-close').addEventListener('click', () => $('lvl').close());
$('lvl-list').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-lv]');
  if (!b || b.disabled || busy) return;
  const L = Number(b.dataset.lv);
  if (b.dataset.k === 'stop') { if (await setLevel(L, null)) renderLevels(); return; }
  $('lvl').close();
  openDesigner((world.planets.find((p) => p.owner === ui.me) ?? world.planets[0]).id, 'level', L);
});

// ------------------------------------------------------------ tutorial
// Owner, 23 Nov 2026: a step-by-step guide (src/galaxy/tutorial.js) that opens only from its
// button, never by itself. Remembers the page it was left on in this visit.
const TUT = tutorialPages(CLICK);
let tutAt = 0;
function showTutorial(i) {
  tutAt = Math.max(0, Math.min(TUT.length - 1, i));
  const pg = TUT[tutAt];
  $('tut-page').innerHTML = `<h4>${esc(pg.title)}</h4>${pg.art}${pg.html}`;
  $('tut-page').scrollTop = 0;
  $('tut-count').textContent = `${tutAt + 1} of ${TUT.length}`;
  $('tut-back').disabled = tutAt === 0;
  $('tut-next').textContent = tutAt === TUT.length - 1 ? 'Done' : 'Next';
  $('tut-dots').innerHTML = TUT.map((p, k) => `<button data-tut="${k}" title="${esc(p.title)}" aria-label="Page ${k + 1}: ${esc(p.title)}"${k === tutAt ? ' aria-current="step"' : ''}></button>`).join('');
}
// The Tutorial button offers the guided Basic tutorial or these pages, the Advanced tutorial (11 Dec 2026).
$('tut-btn').addEventListener('click', () => $('tut-choose').showModal());
$('tutc-close').addEventListener('click', () => $('tut-choose').close());
$('tutc-basic').addEventListener('click', () => { $('tut-choose').close(); startGuide(); });
$('tutc-adv').addEventListener('click', () => { $('tut-choose').close(); showTutorial(tutAt); $('tutorial').showModal(); $('tut-next').focus(); });
// The feature tours (12 Dec 2026): only the ones this galaxy has, ✓ once finished in this browser.
$('tut-btn').addEventListener('click', () => {
  if (!world) return;
  const here = toursHere();
  for (const b of document.querySelectorAll('#tut-choose [data-tour]')) {
    const k = b.dataset.tour;
    b.hidden = !here[k];
    b.querySelector('.tdone').hidden = store.get(tourKey(k), null) !== 'done';
  }
});
$('tut-choose').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tour]');
  if (!b) return;
  $('tut-choose').close(); startTour(b.dataset.tour);
});
$('tut-close').addEventListener('click', () => $('tutorial').close());
$('tut-back').addEventListener('click', () => showTutorial(tutAt - 1));
$('tut-next').addEventListener('click', () => { if (tutAt === TUT.length - 1) { $('tutorial').close(); tutAt = 0; } else showTutorial(tutAt + 1); });
$('tut-dots').addEventListener('click', (e) => { const b = e.target.closest('[data-tut]'); if (b) showTutorial(Number(b.dataset.tut)); });
// ------------------------------------------------------------ the guided Basic tutorial
// Owner, 11 Dec 2026: "a proper tutorial one that guides the player through each click like glows yellows on what
// they need to press. The game is very simple to start with build shipyard, design a ship (it should explain weapon
// and thruster positioning) and build it… that should tell players this is all you need to play the game log in once
// every now and then to build more shipyards… try the advanced tutorial for extra things you can do." It starts by
// itself the first time a player with no shipyards logs in (owner's choice; the 2.0 guide only opened from its
// button), and from Tutorial → Basic tutorial any time. guide.js draws it; here the step is worked out every frame
// from what's on screen, so a cancelled dialog or a step done out of order just moves the tour to the right place.
// The ship designer (its own frame) shows its part of the tour: it's told with `guide: 'basic'` (designerInfo).
const guide = makeGuide(document, (el) => { if (!el || !PHONE.matches) return; if (el.closest('#topbtns')) setMenu(true); else if (el.closest('aside')) setSheet(true); });
let guideOn = false, guideStage = 'welcome', guideYards = 0, guideTried = false, guidePage = 0;
const guideKey = () => `lsb.guide.basic.v1.${ONLINE ? 'online' : 'local'}.${world.seed}.${ui.me}`;
const myYardCount = () => world.planets.reduce((a, p) => a + (p.owner === ui.me ? countYards(p.yards) : 0), 0);
function startGuide() {
  if (!world || me().eliminated) return;
  tour = null; // one tour at a time
  guideOn = true; guideStage = 'welcome'; guideYards = myYardCount(); guidePage = 0;
}
function endGuide(how) {
  guideOn = false; guide.hide();
  store.set(guideKey(), how);
  if (how === 'skipped') toast(`Tutorial skipped. ${PHONE.matches ? 'Menu → ' : ''}Tutorial → Basic tutorial starts it again any time.`);
}
/** The first time a player with no shipyards is here (after choosing a name and home world), start by itself. */
function maybeAutoGuide() {
  if (guideTried || guideOn || tour || !world) return;
  if (me().eliminated || me().bot) { guideTried = true; return; }
  if ($('claim').open || $('homepick').open || $('traitpick').open || !$('endcard').hidden || $('login') && !$('login').hidden) return;
  guideTried = true;
  if (store.get(guideKey(), null) || myYardCount() > 0) return;
  startGuide();
}
const isOpen = (id) => !!$(id)?.open;
/** A world on the map as a box on screen (for the ring), or null if it's off the map's view. */
function planetRect(P) {
  const [x, y] = toScreen(P.x, P.y), cr = canvas.getBoundingClientRect(), r = Math.max(16, planetR(P) * cam.zoom + 10);
  if (x < 0 || y < 0 || x > cr.width || y > cr.height) return null;
  return { left: cr.left + x - r, top: cr.top + y - r, right: cr.left + x + r, bottom: cr.top + y + r, width: 2 * r, height: 2 * r };
}
function guideTick() {
  if (tour) { tourTick(); return; } // a feature tour (defences, research, trade, pirates; 12 Dec 2026)
  if (!guideOn) return;
  if (!world || me().eliminated) { guideOn = false; guide.hide(); return; }
  const skip = () => endGuide('skipped');
  const n = (k) => (k ? `Basic tutorial · step ${k} of 4` : 'Basic tutorial');
  const home = world.planets[me().home]?.owner === ui.me ? world.planets[me().home] : world.planets.find((p) => p.owner === ui.me);
  if (myYardCount() > guideYards && guideStage !== 'finale') { guideStage = 'finale'; if (designerFor !== null && designerMode === 'yard') closeDesigner(); }
  // Anything else covering the screen (another window, a replay, the designer for something else): wait.
  const other = ['tutorial', 'tut-choose', 'diplomacy', 'vassal', 'orders', 'lb', 'notes', 'combat', 'trade', 'research', 'pirates', 'species', 'claim', 'homepick', 'traitpick'].some(isOpen)
    || !$('replay-overlay').hidden || !$('endcard').hidden || (isOpen('yard-dlg') && yardMode !== 'yard');
  if (other || (designerFor !== null && (designerMode !== 'yard' || guideStage !== 'finale'))) { guide.hide(); return; }
  if (guideStage === 'welcome') {
    guide.set({ key: 'welcome', rect: null, count: 'Basic tutorial', title: 'Welcome, Commander',
      html: `<p>This short tour shows you <b>everything you need to play</b>: build a shipyard and design the ship it builds. It takes about two minutes.</p><p>Shipyards build ships for free, forever, and your admirals lead them into battle by themselves. Just follow the <b>glowing yellow</b> highlights.</p>`,
      buttons: [{ label: 'Start', primary: true, go: () => { guideStage = 'play'; } }], skip });
  } else if (guideStage === 'finale' && guidePage === 0) {
    // Owner, 13 Dec 2026: the Basic tutorial should "recommend spending all credits on shipyards straight away as the
    // optimal play", say more credits are coming soon anyway, explain swapping a design you don't like for one that
    // doesn't cost less, and point a losing player to defences (how: the Advanced tutorial). Two pages at the end.
    const P = world.planets.filter((p) => p.owner === ui.me && p.yards.length).sort((a, b) => countYards(b.yards) - countYards(a.yards))[0];
    guide.set({ key: 'finale', rect: () => rectOf($('credits').parentElement), el: () => $('credits').parentElement, pad: 6, count: 'Basic tutorial · done', title: 'Spend it all on shipyards',
      html: `<p>Your shipyard${P ? ` at <b>${esc(P.name)}</b>` : ''} builds <b>${SHIPS_PER_BUILD} ships every ${SHIPYARD_INTERVAL_MIN} minutes</b>, for free, forever.</p><p><b>The best thing to do now is spend all your credits on more shipyards, straight away.</b> Every shipyard you buy early has longer to build ships for you. Don't save up: your worlds earn credits every hour, so <b>you'll have more credits soon anyway</b>.</p>`,
      buttons: [{ label: 'Next', primary: true, go: () => { guidePage = 1; } }], skip: null });
  } else if (guideStage === 'finale') {
    guide.set({ key: 'finale2', rect: () => rectOf($('tut-btn')), el: () => $('tut-btn'), count: 'Basic tutorial · done', title: 'That\'s all you need to play!',
      html: `${world.admirals ? `<p><b>Your admirals fight for you automatically.</b> They lead your ships into battle, capture worlds and defend your shipyards by themselves.</p>` : ''}<p><b>Not happy with your design?</b> Make a new one and press <b>Edit</b> on each of your shipyards to change them to it. Just make sure the new design <b>doesn't cost less</b>: you pay the difference if it's dearer, but get nothing back if it's cheaper.</p><p><b>Starting to lose?</b> Try building <b>defences</b> at your worlds. Find out how in the <b>Advanced tutorial</b>, from this Tutorial button.</p><p><b>Log in every now and then and build more shipyards.</b> That's the whole game.</p>`,
      buttons: [{ label: 'Back', go: () => { guidePage = 0; } }, { label: 'Finish', primary: true, go: () => endGuide('done') }], skip: null });
  } else if (isOpen('yard-dlg')) {
    guide.set({ key: 'design', rect: () => rectOf($('yard-design')), el: () => $('yard-design'), count: n(2), title: 'Design its ship',
      html: `<p>Every shipyard builds one ship design, and you design your own ships. Let's make your first one.</p><p>${CLICK} <b>Design a new ship…</b></p>`, skip });
  } else if (sel?.kind === 'planet' && world.planets[sel.id]?.owner === ui.me) {
    const P = world.planets[sel.id], b = () => document.querySelector('#panel [data-act="yard"]');
    guide.set({ key: 'build', rect: () => rectOf(b()), el: b, count: n(1), title: 'Build a shipyard',
      html: `<p>Shipyards are the heart of the game. A shipyard builds <b>${SHIPS_PER_BUILD} ships every ${SHIPYARD_INTERVAL_MIN} minutes, for free, forever</b>.${world.admirals ? ` Your first one on a world also brings an admiral, who leads its ships into battle.` : ''}</p><p>${CLICK} <b>Build</b> next to Shipyards on ${esc(P.name)}.</p>`, skip });
  } else if (home) {
    const row = () => document.querySelector(`#panel [data-act="goto"][data-planet="${home.id}"]`);
    const inList = !!rectOf(row());
    guide.set({ key: inList ? 'select-list' : 'select-map', rect: () => (inList ? rectOf(row()) : planetRect(home)), el: inList ? row : null, round: !inList, pad: inList ? 6 : 2, count: n(0), title: 'Your home world',
      html: `<p>This is <b>${esc(home.name)}</b>, your home world. Your worlds earn credits every hour, and you spend them on shipyards.</p><p>${CLICK} <b>${esc(home.name)}</b> ${inList ? 'in Your worlds' : 'on the map'} to open it.</p>`, skip });
  }
  guide.tick();
}
// The designer's part of the tour tells us when it's skipped there.
addEventListener('message', (e) => {
  if (e.source !== $('designer-frame').contentWindow || e.data?.type !== 'lsb-guide-skip') return;
  if (guideOn) endGuide('skipped');
  if (tour) endTour('skipped');
});

// ------------------------------------------------------------ feature tours: defences, research, trade, pirates
// Owner, 12 Dec 2026: "can you do an glowing button tutorial for defences, trade, research and pirates". Four short
// tours in the same glowing-yellow style as the Basic tutorial, each started from Tutorial → its own button and each
// worked out every frame from what's on screen (like the Basic one), so closing a window or doing a step another way
// just moves the tour to where you are. Explanation-only steps have a Next button; steps that need a click move on
// when the click has happened. The defence and merchant designers show their own short part (designerInfo: tour).
let tour = null; // { kind, stage, base: { counts when it started } }
const tourKey = (kind) => `lsb.guide.${kind}.v1.${ONLINE ? 'online' : 'local'}.${world.seed}.${ui.me}`;
const TOUR_NAME = { defences: 'Defences tour', research: 'Research tour', trade: 'Trade tour', pirates: 'Pirates tour' };
const myDefences = () => world.planets.reduce((a, P) => a + defenseCount(P, ui.me), 0)
  + (world.jobs || []).reduce((a, j) => a + (j.kind === 'defence' && j.owner === ui.me ? j.count || 0 : 0), 0);
const myMerchantYards = () => world.planets.reduce((a, P) => a + (P.owner === ui.me ? countYards(P.myards) : 0), 0);
const myRoutes = () => JSON.stringify(Object.entries(world.routes || {}).filter(([, R]) => R.owner === ui.me)); // changes when one is saved or changed
/** Which tours this galaxy has (trade and pirates only in galaxies made since they went in, research likewise). */
function toursHere() {
  return { defences: true, research: !!(researchOn(world) && world.research.p[ui.me]), trade: tradeOn(world), pirates: piratesOn(world) };
}
function startTour(kind) {
  if (!world || me().eliminated || !toursHere()[kind]) return;
  guideOn = false; // one tour at a time
  const v = researchOn(world) ? researchView(world, ui.me) : null;
  tour = { kind, stage: 0, base: { def: myDefences(), myards: myMerchantYards(), routes: myRoutes(), pir: pirateFleetsOf(world, ui.me).length, rcur: v?.cur ?? null, rnext: v?.next ?? null }, home: null };
  guide.hide();
}
function endTour(how) {
  if (!tour) return;
  store.set(tourKey(tour.kind), how);
  if (how === 'skipped') toast(`${TOUR_NAME[tour.kind]} stopped. Tutorial starts it again any time.`);
  tour = null; guide.hide();
}
/** The step that asks you to open one of your worlds (the given one if it's yours, else your home world). */
function tourPickWorld(count, P, why) {
  const row = () => document.querySelector(`#panel [data-act="goto"][data-planet="${P.id}"]`);
  const inList = !!rectOf(row());
  return { key: `${tour.kind}-select-${inList ? 'list' : 'map'}-${P.id}`, rect: () => (inList ? rectOf(row()) : planetRect(P)), el: inList ? row : null, round: !inList, pad: inList ? 6 : 2, count, title: `Open ${P.name}`,
    html: `<p>${why}</p><p>${CLICK} <b>${esc(P.name)}</b> ${inList ? 'in Your worlds' : 'on the map'} to open it.</p>` };
}
function tourTick() {
  if (!world || me().eliminated || !toursHere()[tour.kind]) { tour = null; guide.hide(); return; }
  const T = tour, skip = () => endTour('skipped'), finish = () => endTour('done');
  const next = (k) => () => { if (tour) tour.stage = k; };
  const home = world.planets[me().home]?.owner === ui.me ? world.planets[me().home] : world.planets.find((p) => p.owner === ui.me);
  const selMine = sel?.kind === 'planet' && world.planets[sel.id]?.owner === ui.me ? world.planets[sel.id] : null;
  // Windows a tour doesn't use, a replay, the end card or the arranger: wait until they're closed.
  const mine = { defences: ['yard-dlg'], research: ['research'], trade: ['trade', 'yard-dlg'], pirates: ['pirates'] }[T.kind];
  const others = ['tutorial', 'tut-choose', 'diplomacy', 'vassal', 'orders', 'lb', 'notes', 'combat', 'trade', 'research', 'pirates', 'species', 'claim', 'homepick', 'traitpick', 'econ', 'yard-dlg'].filter((id) => !mine.includes(id));
  const dmode = { defences: 'defense', trade: 'merchant' }[T.kind];
  if (others.some(isOpen) || !$('replay-overlay').hidden || !$('endcard').hidden || (arrangeOpen() && T.kind !== 'defences')
    || (isOpen('yard-dlg') && yardMode !== dmode) || designerFor !== null) { guide.hide(); return; } // the designer shows its own part
  const n = (k, of) => `${TOUR_NAME[T.kind]} · step ${k} of ${of}`;
  let s = null;

  if (T.kind === 'defences') {
    const ordered = myDefences() > T.base.def;
    // 14 Dec 2026 (owner: "the tutorial should then teach how to arrange the defences"): once ordered, wait for it to be
    // built, open the world, open Arrange defences…, move or turn it, see Blueprints…, Save.
    if (ordered && T.at == null) T.at = (world.planets.find((p) => p.owner === ui.me && jobsAt(world, p.id, 'defence').length) || selMine || home)?.id ?? null;
    const P = T.at != null ? world.planets[T.at] : null;
    if (ordered && P && P.owner !== ui.me) { finish(); return; } // the world fell meanwhile
    if (!arrangeOpen()) T.inAr = false;
    const job = P ? jobsAt(world, P.id, 'defence').find((j) => j.owner === ui.me) || jobsAt(world, P.id, 'defence')[0] : null;
    const sigNow = () => JSON.stringify(layoutAt(world, P.id)?.spots || null);
    const arrBtn = () => document.querySelector('#panel [data-act="arrange"]');
    if (ordered && arrangeOpen()) {
      if (!T.inAr) { T.inAr = true; T.ar = 0; if (T.laySig == null) T.laySig = sigNow(); arrangeFocus(); }
      const A = arrangeInfo() || {}, bar = (a) => () => document.querySelector(`#arrange [data-a="${a}"]`);
      if (T.ar === 0 && A.dirty) T.ar = 1;
      const m = (k) => `${TOUR_NAME.defences} · arranging · ${k} of 3`;
      if (T.ar === 0) {
        const cv = () => document.querySelector('#arrange canvas');
        s = { key: 'def-ar-move', rect: () => { const r = rectOf(cv()); return r && { left: r.left + r.width * 0.3, top: r.top + r.height * 0.3, right: r.right - r.width * 0.3, bottom: r.bottom - r.height * 0.3, width: r.width * 0.4, height: r.height * 0.4 }; }, count: m(1), title: 'Move and turn it',
          html: `<p>This is ${esc(P.name)} from above, zoomed in on your defence. The red arrow shows where attackers come from. Until you arrange your defences they stand in rows facing whoever attacks.</p><p><b>Drag</b> your defence to move it. ${TOUCH ? 'Tap' : 'Click'} it to select it, then turn it with <b>⟲ 15°</b> / <b>⟳ 15°</b> at the top${TOUCH ? '' : ' (or Q and E)'} or its round handle. Its front is the side with the gun. The mouse wheel${TOUCH ? ' (or a pinch)' : ''} zooms, <b>Fit</b> shows everything.</p><p>Move or turn it now, or press Next.</p>`,
          buttons: [{ label: 'Next', primary: true, go: () => { if (tour) tour.ar = 1; } }] };
      } else if (T.ar === 1) {
        s = { key: 'def-ar-bp', rect: () => rectOf(bar('bp')()), el: bar('bp'), count: m(2), title: 'Blueprints',
          html: `<p>With more defences you can build your own fortress: place and turn each one, then save the whole layout as a <b>blueprint</b> under <b>Blueprints…</b>.</p><p>Load a blueprint at another world and <b>Build missing</b> orders every defence it still needs, already in place.</p>`,
          buttons: [{ label: 'Next', primary: true, go: () => { if (tour) tour.ar = 2; } }] };
      } else {
        s = { key: 'def-ar-save', rect: () => rectOf(bar('save')()), el: bar('save'), count: m(3), title: 'Save it',
          html: `<p>Nothing changes until you save. ${CLICK} <b>Save</b>: battles at ${esc(P.name)} then use your layout.</p>` };
      }
    } else if (ordered && T.laySig != null && sigNow() !== T.laySig) {
      s = { key: 'def-done', count: `${TOUR_NAME.defences} · done`, title: 'Your world is defended',
        html: `<p><span class="g-done">Arranged.</span> Your defence stands where you put it and fights every battle at ${esc(P.name)}, whether you're online or not.</p><p>Early on, spend most of your credits on <b>shipyards</b>. Build more defences (they're <b>${defenceReadyText(fmtHours)}</b>) when you see an attack coming, and use <b>blueprints</b> to lay out the same fortress at your other worlds.</p><p>Remember: defences fight only for their own world, and they're all lost if it falls.</p>`,
        buttons: [{ label: 'Finish', primary: true, go: finish }] };
    } else if (ordered && job) {
      const row = () => document.querySelector('#panel .ps-defences .yard.building');
      const shown = selMine && selMine.id === P.id;
      s = { key: 'def-wait', rect: shown ? () => rectOf(row()) : null, el: shown ? row : null, count: `${TOUR_NAME.defences} · being built`, title: 'It\'s being built',
        html: `<p><span class="g-done">Ordered.</span> Your defence is ready at <b>${esc(P.name)}</b> in <b>${inText(job.done - world.clock)}</b>. Defences build quickly, so you can order them when you see an attack coming.</p><p>Once it's built this tour shows you how to <b>arrange</b> it. Leave this open, or come back later.</p>` };
    } else if (ordered) {
      if (!selMine || selMine.id !== P.id) s = tourPickWorld(`${TOUR_NAME.defences} · arranging`, P, `<span class="g-done">Your defence is built.</span> Now let's arrange it.`);
      else if (rectOf(arrBtn())) {
        s = { key: 'def-arrange', rect: () => rectOf(arrBtn()), el: arrBtn, count: `${TOUR_NAME.defences} · arranging`, title: 'Arrange your defences',
          html: `<p><span class="g-done">Your defence is built.</span> On their own, defences stand in rows facing whoever attacks. You can place and turn each one yourself to build your own fortress.</p><p>${CLICK} <b>Arrange defences…</b>${T.laySig != null ? ' (nothing was saved last time)' : ''}.</p>` };
      } else {
        const h = () => document.querySelector('#panel .ps-defences h2 .fold');
        s = { key: 'def-open-sec', rect: () => rectOf(h()), el: h, count: `${TOUR_NAME.defences} · arranging`, title: 'Open Defences',
          html: `<p><span class="g-done">Your defence is built.</span> ${CLICK} <b>Defences</b> to open the section.</p>` };
      }
    } else if (isOpen('yard-dlg')) {
      s = { key: 'def-pick', rect: () => rectOf($('yard-design')), el: () => $('yard-design'), count: n(3, 4), title: 'Pick or design a defence',
        html: `<p>A defence is any design <b>with no thrusters</b>. It costs only <b>${Math.round(DEFENSE_PRICE_SHARE * 100)}%</b> of its blocks' price, so it's far cheaper than ships of the same strength, but it never moves or leaves this world.</p><p>Your defences will be listed here. For your first one, ${CLICK.toLowerCase()} <b>Design a new defence…</b>: you'll start on a small, cheap one.</p>` };
    } else if (selMine) {
      const b = () => document.querySelector('#panel [data-act="defend"]');
      s = { key: 'def-build', rect: () => rectOf(b()), el: b, count: n(2, 4), title: 'Defences guard a world',
        html: `<p><b>Defences</b> are fixed guns and fortresses that stand at one world and fight every battle there, whether you're online or not. They're how you make a world hard to take.</p><p>${CLICK} <b>Build</b> next to Defences on ${esc(selMine.name)}.</p>` };
    } else if (home) s = tourPickWorld(n(1, 4), home, 'Defences are built at one of your worlds. Start with your home world, where your shipyards are.');
  } else if (T.kind === 'research') {
    const v = researchView(world, ui.me);
    const moved = v && (v.cur !== T.base.rcur || v.next !== T.base.rnext);
    if (moved && T.stage < 2) T.stage = 2;
    if (!isOpen('research')) {
      s = { key: 'rs-open', rect: () => rectOf($('research-btn')), el: () => $('research-btn'), count: n(1, 4), title: 'Research',
        html: `<p><b>Research</b> unlocks new weapons and blocks for your designs, and new things for your economy: biosphere domes, cloning vats, merchant shipyards, pirates and your government.</p><p>It runs by itself all the time, even while you're away. The button shows what you're researching and how long is left.</p><p>${CLICK} <b>Research</b> ${TOP}.</p>` };
    } else if (T.stage === 0) {
      const c = () => document.querySelector('#research-body .rs-root .rs-card.cur, #research-body .rs-lane .rs-card.cur') || document.querySelector('#research-body .rs-sum');
      s = { key: 'rs-cur', rect: () => rectOf(c()), el: c, count: n(2, 4), title: 'What you\'re researching',
        html: `<p>This is what you're researching now, with the time left. When it's done the next one starts by itself.</p><p>Left alone, research picks for you: <b>weapons first</b>, then the economy. Anything not researched yet is greyed out in the designers and can't be built.</p>`,
        buttons: [{ label: 'Next', primary: true, go: next(1) }] };
    } else if (T.stage === 1) {
      const lanes = () => document.querySelectorAll('#research-body .rs-lane');
      const b = () => lanes()[1]?.querySelector('[data-rs="now"]') || document.querySelector('#research-body [data-rs="now"]');
      s = { key: 'rs-pick', rect: () => rectOf(b()?.closest('.rs-card')), el: () => b()?.closest('.rs-card'), count: n(3, 4), title: 'Pick what\'s next yourself',
        html: `<p>You can pick <b>any</b> card, even one that needs others first: research then does what it needs first, by itself, and then it.</p><p><b>Research now</b> switches to it straight away (what you leave keeps its progress). <b>Next</b> queues it after the current one.</p><p>Try it on a card, or press Next to carry on.</p>`,
        buttons: [{ label: 'Next', primary: true, go: next(2) }] };
    } else {
      const eco = () => document.querySelectorAll('#research-body .rs-lane')[1] || document.querySelector('#research-body .rs-lane');
      s = { key: 'rs-lanes', rect: () => rectOf(eco()), el: eco, count: n(4, 4), title: 'Two branches',
        html: `${moved ? '<p><span class="g-done">Picked.</span></p>' : ''}<p>After point defence the tree splits. <b>Weapons</b>: cannons, auto guns, guided missiles and fighter bays, then plasma, flak, shields and horror pods, then the Doomsday rift engine.</p><p><b>Economy</b> (here): biosphere domes, cloning vats, merchant shipyards, pirates, then <b>Government</b>. Choose your government carefully: it's for good.</p>`,
        buttons: [{ label: 'Finish', primary: true, go: finish }] };
    }
  } else if (T.kind === 'trade') {
    const planning = isOpen('trade') && tradeHome !== null, routed = myRoutes() !== T.base.routes, built = myMerchantYards() > T.base.myards;
    if (routed && T.stage < 3) { T.stage = 3; T.home = tradeHome; } // the world whose route was just saved
    if (built) {
      s = { key: 'tr-done', rect: selMine ? () => rectOf(document.querySelector('#panel .ps-trade')) : null, el: selMine ? () => document.querySelector('#panel .ps-trade') : null, count: `${TOUR_NAME.trade} · done`, title: 'Your merchants are trading',
        html: `<p><span class="g-done">Merchant shipyard built.</span> Every ${MERCHANT_INTERVAL_MIN} minutes it sends ${MERCHANT_SHIPS === 1 ? 'a merchant ship' : `${MERCHANT_SHIPS} merchant ships`} along ${world.planets.some((p) => p.owner === ui.me && world.routes?.[p.id] && p.myards?.length) ? 'the route' : 'the world\'s trade route (until it has one, they stay in port)'}. You're paid when they come home: the longer the route, the longer the wait.</p><p>Other players can hire <b>pirates</b> to rob them as they set off. Merchant ships with guns can fight pirates off. More merchant shipyards on the same world make the fleet bigger.</p>`,
        buttons: [{ label: 'Finish', primary: true, go: finish }] };
    } else if (isOpen('trade') && T.stage >= 3) { // the route is saved: on to its merchant shipyard
      s = { key: `tr-close-${!!T.noRoute}`, rect: () => rectOf($('trade-close')), el: () => $('trade-close'), count: n(5, 6), title: T.noRoute ? 'Merchant ships' : 'Route saved',
        html: `<p>${T.noRoute ? 'Once a world has a route, it needs' : '<span class="g-done">Route saved.</span> Now it needs'} merchant ships to sail it. They come from a <b>merchant shipyard</b> on the world the route starts from.</p><p>${CLICK} <b>Close</b>.</p>` };
    } else if (planning) {
      const saveB = () => document.querySelector('#trade-side [data-tact="save"]');
      const ready = tradeDraft.length >= 2 && saveB() && !saveB().disabled;
      const stuck = tradeDraft.length < 2 && !tradeNext().size; // nowhere it may call yet (only your home world, militia all round)
      s = stuck
        ? { key: 'tr-stuck', rect: () => rectOf($('trade-map')), light: true, count: n(4, 6), title: 'No world to trade with yet',
          html: `<p>Merchants can only call at <b>your own worlds</b>, your <b>allies'</b> and your <b>trading partners'</b> (agree trade in <b>Diplomacy</b>), joined by hyperlanes. Right now no world next to ${esc(world.planets[tradeHome].name)} is one of those.</p><p>Come back once you've taken a neighbouring world or agreed trade with a neighbour, and a green <b>Add</b> ring will show. Press Next to see the rest.</p>`,
          buttons: [{ label: 'Next', primary: true, go: () => { if (tour) { tour.stage = 3; tour.home = tradeHome; tour.noRoute = true; } } }] }
        : ready
        ? { key: 'tr-save', rect: () => rectOf(saveB()), el: saveB, count: n(4, 6), title: 'Save the route',
          html: `<p>Your route: ${tradeDraft.map((id) => esc(world.planets[id].name)).join(' → ')} and back. Resources made on it that another stop wants are <b style="color:#5ee08a">ticked green</b>; each match adds to what every cargo hold earns.</p><p>Add more worlds if you like, then ${CLICK.toLowerCase()} <b>Save route</b>.</p>` }
        : { key: 'tr-add', rect: () => rectOf($('trade-map')), light: true, count: n(4, 6), title: 'Plan a route',
          html: `<p>A route starts at your world and goes along hyperlanes, world to world, then comes back the same way. ${CLICK} a world with a <b style="color:#5ee08a">green ring and Add</b> to add it; ${CLICK.toLowerCase()} the last stop again (<b style="color:#ff5a5a">Remove</b>) to take it off.</p><p>Look for worlds that <b style="color:#ff9f43">glow orange</b>: they want what a world on your route makes. You can stop at your own, your allies' and your trading partners' worlds (they earn a ${Math.round(TOLL_SHARE * 100)}% toll on top, at no cost to you).</p>` };
    } else if (isOpen('trade') && T.stage === 0) {
      s = { key: 'tr-map', rect: () => rectOf($('trade-map')), light: true, count: n(2, 6), title: 'Every world makes something',
        html: `<p>Each world <b>makes one resource</b> and <b>wants three</b>. The mark beside a world shows how rare what it makes is: a grey ring is common, a blue triangle uncommon, a gold star rare (worth the most).</p><p>Merchant ships sail a route you choose and come back with credits. A route through a world that makes something and one that wants it earns far more. ${CLICK} any world to see who wants what it makes.</p>`,
        buttons: [{ label: 'Next', primary: true, go: next(1) }] };
    } else if (isOpen('trade') && T.stage === 1) {
      s = { key: 'tr-side', rect: () => rectOf($('trade-side')), el: () => $('trade-side'), count: n(3, 6), title: 'Your trade at a glance',
        html: `<p>Here are your worlds that trade, their routes and what a trip earns, the merchant trips that are out and when they're back, and every resource with how many worlds make and want it.</p>`,
        buttons: [{ label: 'Next', primary: true, go: next(2) }] };
    } else if (isOpen('trade') && T.stage === 2) {
      const P = home;
      const own = tradeFocus !== null && world.planets[tradeFocus]?.owner === ui.me;
      const cb = () => document.querySelector('#trade-side [data-tw]');
      s = own && rectOf(cb())
        ? { key: 'tr-create', rect: () => rectOf(cb()), el: cb, count: n(4, 6), title: 'Create a route',
          html: `<p>Every one of your worlds can have <b>one trade route</b>, starting and ending there.</p><p>${CLICK} <b>Create its route</b>.</p>` }
        : { key: `tr-pickhome-${P?.id}`, rect: () => rectOf(document.querySelector(`#trade-map circle[data-w="${P?.id}"]`)), round: true, pad: 8, count: n(4, 6), title: 'Pick a world to trade from',
          html: `<p>Let's give one of your worlds a trade route. ${CLICK} <b>${esc(P?.name ?? 'your world')}</b> on this map${P?.home >= 0 ? ' (your home world)' : ''}.</p>` };
    } else if (T.stage < 3) {
      s = { key: 'tr-open', rect: () => rectOf($('trade-btn')), el: () => $('trade-btn'), count: n(1, 6), title: 'Trade',
        html: `<p><b>Trade</b> earns credits with merchant ships that sail between worlds, without fighting anyone.</p><p>${CLICK} <b>Trade</b> ${TOP} to see the trade map.</p>` };
    } else {
      const routeHome = Object.entries(world.routes || {}).find(([, R]) => R.owner === ui.me)?.[0];
      const P = world.planets[T.home ?? routeHome] || home;
      const researched = hasTech(world, ui.me, 'merchant'), routedHere = !!world.routes?.[P.id];
      if (isOpen('yard-dlg')) {
        s = { key: 'tr-design', rect: () => rectOf($('yard-design')), el: () => $('yard-design'), count: n(6, 6), title: 'Its merchant ship',
          html: `<p>A merchant shipyard costs <b>${MERCHANT_YARD_MULT}× its ship's price</b> and makes ${MERCHANT_SHIPS === 1 ? 'one merchant ship' : `${MERCHANT_SHIPS} merchant ships`} every ${MERCHANT_INTERVAL_MIN} minutes. Merchant ships carry <b>cargo holds</b> (credits) and/or <b>cloning vats</b> (your citizens at every stop), or nothing (a well-armed empty fleet is a trap for pirates), and need thrusters.</p><p>Pick one of your merchant ships, or ${CLICK.toLowerCase()} <b>Design a new merchant ship…</b></p>` };
      } else if (selMine?.id === P.id) {
        const b = () => document.querySelector('#panel [data-act="mbuild"]');
        s = { key: `tr-mbuild-${researched}-${routedHere}`, rect: () => rectOf(b()), el: b, count: n(6, 6), title: 'Build a merchant shipyard',
          html: !routedHere ? `<p>Here in ${esc(P.name)}'s Trade section you see what it makes and wants.</p><p><b>Build merchant shipyard</b> opens once ${esc(P.name)} has a <b>trade route</b>: merchant ships need one to sail. Create it on the trade map (<b>Create a route on the trade map…</b>), then come back here and build one.</p>`
            : researched ? `<p>Here in ${esc(P.name)}'s Trade section you see what it makes and wants, its route and what each trip brings home.</p><p>${CLICK} <b>Build merchant shipyard</b>.</p>`
            : `<p>Here in ${esc(P.name)}'s Trade section you see what it makes and wants, its route and what each trip brings home.</p><p><b>Build merchant shipyard</b> opens once you've researched <b>Merchant shipyards</b> (Research button, economy side). Then come back here and build one, and its ships set off on the route.</p>`,
          buttons: researched && routedHere ? [] : [{ label: 'Finish', primary: true, go: finish }] };
      } else s = tourPickWorld(n(5, 6), P, `Merchant ships sail ${P.name}'s route from a merchant shipyard on ${P.name}.`);
    }
  } else if (T.kind === 'pirates') {
    const hired = pirateFleetsOf(world, ui.me).length > T.base.pir;
    if (hired && T.stage < 1) T.stage = 1;
    const researched = hasTech(world, ui.me, 'pirates');
    if (!isOpen('pirates')) {
      s = { key: 'pi-open', rect: () => rectOf($('pirates-btn')), el: () => $('pirates-btn'), count: n(1, 3), title: 'Pirates',
        html: `<p><b>Pirates</b> are ships you hire to rob other players' merchants or to join a battle on anyone's side. They don't fly anywhere: they appear in the battle and vanish after it. <b>Nobody is shown who sent them.</b></p><p>${CLICK} <b>Pirates</b> ${TOP}.</p>` };
    } else if (T.stage === 0) {
      const list = () => $('pir-list');
      s = { key: 'pi-hire', rect: () => rectOf(list()), el: list, count: n(2, 3), title: 'Hire pirates',
        html: `<p>Any ship design in play, <b>anyone's</b>, can be hired at exactly the ship's price. They join a pirate fleet at once (a new one, or one you have: pick it next to the search box).</p>${researched ? `<p>Type how many, then ${CLICK.toLowerCase()} <b>Hire</b> on a design, or press Next to carry on.</p>` : `<p>Hiring opens once you've researched <b>Pirates</b> (Research button, economy side).</p>`}`,
        buttons: [{ label: 'Next', primary: true, go: next(1) }] };
    } else {
      const card = () => document.querySelector('#pir-fleets .pir-card') || $('pir-fleets');
      s = { key: `pi-orders-${!!document.querySelector('#pir-fleets .pir-card')}`, rect: () => rectOf(card()), el: card, count: n(3, 3), title: 'Give them orders',
        html: `${hired ? '<p><span class="g-done">Hired.</span></p>' : ''}<p><b>Intercept</b>: pick a world with merchant shipyards. Every time its merchants set off, your pirates ambush them; win and you take everything that trip would have earned, plus free cloning vats for any vats they carried. They keep at it until recalled or beaten.</p><p><b>Join battle</b>: pick an upcoming battle and the side to fight for, even your own. <b>Recall</b> calls them off. Beaten pirates come back here with whoever survives.</p><p>You can also send pirates from another player's world: its Trade section has <b>Send pirates after them…</b></p>`,
        buttons: [{ label: 'Finish', primary: true, go: finish }] };
    }
  }
  if (!s) { guide.hide(); return; }
  s.skip = s.buttons?.some((b) => b.go === finish) ? null : skip;
  guide.set(s);
  guide.tick();
}

$('tutorial').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') { e.preventDefault(); if (tutAt < TUT.length - 1) showTutorial(tutAt + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); showTutorial(tutAt - 1); }
});

// ------------------------------------------------------------ patch notes
// Owner, Nov 2026: every update is listed (src/shared/patchNotes.js). The button shows "new"
// until this browser has opened the newest entry.
const NOTES_SEEN_KEY = 'lsb.patchnotes.seen.v1';
function syncNotesBadge() { $('notes-badge').hidden = !PATCH_NOTES.length || store.get(NOTES_SEEN_KEY, null) === PATCH_NOTES[0].id; }
$('notes-btn').addEventListener('click', () => {
  const seen = store.get(NOTES_SEEN_KEY, null);
  const fresh = new Set();
  for (const n of PATCH_NOTES) { if (n.id === seen) break; fresh.add(n.id); }
  if (seen === null) fresh.clear(); // first visit: don't mark the whole history as new
  $('notes-list').innerHTML = PATCH_NOTES.map((n) => `<section><h4><small>${esc(n.date)}</small>${esc(n.title)}${fresh.has(n.id) ? '<span class="tag">new</span>' : ''}</h4><ul>${n.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>`).join('');
  if (PATCH_NOTES.length) store.set(NOTES_SEEN_KEY, PATCH_NOTES[0].id);
  syncNotesBadge();
  $('notes').showModal();
  $('notes-list').scrollTop = 0;
});
$('notes-close').addEventListener('click', () => $('notes').close());

// ------------------------------------------------------------ leaderboards
// Owner, 29 Nov 2026: every player's stats, live (src/galaxy/leaderboard.js). Sort remembered per browser.
function renderLeaderboard() {
  const sc = document.querySelector('#lb .lb-scroll'), keep = sc ? [sc.scrollLeft, sc.scrollTop] : null;
  const sort = ui.lbSort || { key: 'rank', dir: -1 };
  $('lb-body').innerHTML = leaderboardHTML(endReport(world), ONLINE || ui.me !== undefined ? ui.me : null, sort);
  $('lb-when').textContent = `${clockText(world.clock)} · live`;
  const sc2 = document.querySelector('#lb .lb-scroll');
  if (keep && sc2) { sc2.scrollLeft = keep[0]; sc2.scrollTop = keep[1]; }
}
$('lb-btn').addEventListener('click', () => { renderLeaderboard(); $('lb').showModal(); });
$('lb-close').addEventListener('click', () => $('lb').close());
$('lb-body').addEventListener('click', (e) => {
  const b = e.target.closest('[data-lb-sort]');
  if (!b) return;
  const key = b.dataset.lbSort, cur = ui.lbSort || { key: 'rank', dir: -1 };
  ui.lbSort = { key, dir: cur.key === key && !b.classList.contains('lb-lead') ? -cur.dir : -1 };
  store.set(UI_KEY, ui);
  renderLeaderboard();
  // Bring the column now ranked by into view (on phones most columns are off to the side).
  const sc = document.querySelector('#lb .lb-scroll'), th = sc?.querySelector('thead th.on');
  if (sc && th && key !== 'rank') sc.scrollLeft = Math.max(0, th.offsetLeft - sc.clientWidth / 2 + th.offsetWidth / 2);
  if (b.classList.contains('lb-lead')) sc?.scrollIntoView({ block: 'center' }); // the honours' cards sit below the table
});
// ------------------------------------------------------------ economy
// Owner, 12 Dec 2026: where your credits came from and what you spent them on (src/galaxy/economy.js, world.money).
function renderEconomy() {
  const pid = ui.me;
  if (pid === undefined || pid === null || !world.players[pid]) { $('econ-body').innerHTML = '<p class="hint">Pick a player first.</p>'; return; }
  let rate = null;
  if (world.citizens) {
    const r = citizenRateParts(world, (o) => (world.players[o]?.bot ? BOT_INCOME_MULT : 1)).get(pid);
    rate = r ? { tax: r.tax, royalty: r.royalty } : { tax: 0, royalty: 0 };
  } else rate = { tax: incomeOf(world, pid), royalty: 0 };
  const show = ['tax', 'bounty', 'yards', 'defences'];
  if (world.citizens) show.push('royalty', 'domes', 'vats');
  if (world.goods) show.push('trade', 'tolls', 'loot', 'merchant', 'pirates');
  const gameStart = (world.log || []).find((e) => e.kind === 'start')?.t ?? 0;
  $('econ-body').innerHTML = economyHTML(world, pid, { rate, clockText, gameStart, show });
  $('econ-when').textContent = `${clockText(world.clock)} · ${playerName(world, pid)}`;
}
$('econ-btn').addEventListener('click', () => { renderEconomy(); $('econ').showModal(); });
$('econ-close').addEventListener('click', () => $('econ').close());
setInterval(() => { if ($('econ').open) renderEconomy(); }, 1000);
syncNotesBadge();
$('dip-btn').addEventListener('click', () => { armedBreak = null; giftTo = null; renderDiplomacy(); $('diplomacy').showModal(); });
$('dip-close').addEventListener('click', () => $('diplomacy').close());
$('dip-list').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-dip]');
  if (!b || busy) return;
  const other = Number(b.dataset.p), act = b.dataset.dip, level = b.dataset.level;
  if (act === 'exile-accept' || act === 'exile-decline') {
    const id = b.dataset.id, yes = act === 'exile-accept';
    const r = await perform({ type: yes ? 'exileAccept' : 'exileDecline', id }, () => (yes ? acceptExile : declineExile)(world, ui.me, id));
    if (!r.ok) toast(r.error, true); else toast(yes ? `${fmt(r.n)} new citizens have arrived.` : 'Declined.');
    renderDiplomacy(); afterEvent(); syncDipBadge(); return;
  }
  if (act === 'drop' && armedBreak !== `${other}:${level}`) { // two clicks to drop (owner: "declare war" was one click away)
    const key = (armedBreak = `${other}:${level}`);
    renderDiplomacy(); setTimeout(() => { if (armedBreak === key) { armedBreak = null; if ($('diplomacy').open) renderDiplomacy(); } }, 3000); return;
  }
  armedBreak = null;
  if (act === 'vassal-serve' || act === 'vassal-read') { openVassal(act === 'vassal-serve' ? 'serve' : 'read', other); return; }
  if (act === 'vassal-ask' || act === 'vassal-take') { // the lord's side: no warning (owner)
    const ask = act === 'vassal-ask', nm = playerName(world, other);
    const r = await perform({ type: ask ? 'vassalAsk' : 'vassalAccept', player: other }, () => (ask ? askVassal : acceptVassal)(world, ui.me, other));
    if (!r.ok) toast(r.error, true); else toast(lordOf(world, other) === ui.me ? `${nm} is now your vassal.` : `You asked ${nm} to become your vassal. They have to accept it.`);
    renderDiplomacy(); afterEvent(); syncDipBadge(); return;
  }
  if (act === 'vassal-no') {
    const r = await perform({ type: 'vassalDecline', player: other }, () => declineVassal(world, ui.me, other));
    if (!r.ok) toast(r.error, true); else toast('Done.');
    renderDiplomacy(); afterEvent(); syncDipBadge(); return;
  }
  if (act === 'gift') { giftTo = other; renderDiplomacy(); $('gift-amt')?.focus(); return; }
  if (act === 'nogift') { giftTo = null; renderDiplomacy(); return; }
  if (act === 'send') {
    const amount = Math.floor(Number($('gift-amt')?.value));
    const r = await perform({ type: 'gift', player: other, amount }, () => giveCredits(world, ui.me, other, amount));
    if (!r.ok) return toast(r.error, true);
    giftTo = null;
    toast(`Sent ${fmt(r.amount ?? amount)} cr to ${world.players[other].name}.`);
    renderDiplomacy(); afterEvent();
    return;
  }
  const name = world.players[other].name;
  let r;
  if (act === 'propose') r = await perform({ type: 'propose', player: other, level }, () => proposeAlliance(world, ui.me, other, level));
  else if (act === 'drop') r = await perform({ type: 'drop', player: other, level }, () => dropRelation(world, ui.me, other, level));
  else {
    const fn = { accept: acceptAlliance, decline: declineAlliance }[act];
    if (!fn) return;
    r = await perform({ type: act, player: other }, () => fn(world, ui.me, other));
  }
  if (!r.ok) return toast(r.error, true);
  const now = relationOf(world, ui.me, other);
  toast(act === 'propose' && !r.agreed ? `Proposed ${RELATION_NAME[level].toLowerCase()} to ${name}. They have to accept it.`
    : act === 'propose' || act === 'accept' || act === 'drop' ? `You and ${name}: ${RELATION_NAME[now]}.` : 'Done.');
  renderDiplomacy(); afterEvent();
});

// ------------------------------------------------------------ vassals
// Owner, 25 Dec 2026: whoever becomes the vassal (accepting an offer, or offering themselves) first gets one text box with
// everything that will happen and types "understood". The lord's side needs no warning. The rules are in src/world/vassals.js.
let vas = null; // { mode: 'read' | 'serve', other }
function openVassal(mode, other) { vas = { mode, other }; renderVassal(); if (!$('vassal').open) $('vassal').showModal(); $('vassal').scrollTop = 0; } // (opening focuses a button at the bottom: on a phone that scrolled past the title)
function vassalChanges(other) {
  const rows = vassalPreview(world, ui.me, other);
  const chip = (x) => `<span class="rel-chip">${`<span class="swatch" style="background:${colorOf(x.id)}"></span>`}${esc(playerName(world, x.id))}</span>`;
  const by = RELATIONS.slice().reverse().map((lv) => {
    const list = rows.filter((x) => x.now === lv && x.was !== lv);
    return list.length ? `<div class="rel-line"><span class="rel-lab ${REL_CLASS[lv]}">${RELATION_NAME[lv]}</span>${list.map((x) => `${chip(x)} <span class="hint">was ${RELATION_NAME[x.was].toLowerCase()}</span>`).join(' ')}</div>` : '';
  }).join('');
  const same = rows.filter((x) => x.now === x.was);
  return `<div class="vas-changes">${by || '<p class="hint">None of your relations change today.</p>'}${by && same.length ? `<p class="hint">No change with ${same.map((x) => esc(playerName(world, x.id))).join(', ')}.</p>` : ''}</div>`;
}
function renderVassal() {
  const L = `<b>${esc(playerName(world, vas.other))}</b>`, mine = vassalsOf(world, ui.me);
  $('vassal-title').textContent = `Become ${playerName(world, vas.other)}'s vassal?`;
  $('vassal-body').innerHTML = `<div class="vas-box"><p>${vas.mode === 'read' ? `${L} asks you to become their vassal.` : `You are offering to become ${L}'s vassal. It starts the moment they accept; until then you can withdraw the offer.`} Instead of being conquered, you serve them as your lord and keep playing.</p>
    <p><b class="why">You can't undo this.</b> It only ends if ${L} is knocked out of the game or declares war on you. Then you're free, and keep the relations you have until you change them. (If ${L} declares war on you, their other vassals are at war with you too.)</p>
    <h4>What you give up</h4><ul><li><b>Your diplomacy.</b> You are ${L}'s ally, and your relations with everyone else are always the same as theirs. When they make peace, an alliance or a war, so do you, without being asked.</li>
    <li><b>New worlds.</b> Every world you take belongs to ${L}, even your own old worlds if you lose them and win them back.</li>
    <li><b>Pirates against their side.</b> Your pirates can't attack ${L} or any of their allies. Any already sent are called off.</li>
    <li><b>Sending credits</b> to ${L}'s enemies.</li></ul>
    ${mine.length ? `<p><b>Your own vassals</b> (${mine.map((v) => esc(playerName(world, v))).join(', ')}) become ${L}'s vassals.</p>` : ''}
    <h4>What you keep</h4><ul><li>The worlds you hold now, with everything on them, and their income.</li><li>Your ships, admirals, designs, research, government and credits. ${L} can't command any of them.</li><li>If ${L}'s side wins the galaxy while you're their vassal, <b>you share the win</b>.</li></ul>
    <h4>What changes ${vas.mode === 'read' ? 'straight away' : 'if they accept, as things stand now'}</h4>${vassalChanges(vas.other)}
    <p class="hint">Your ships on the worlds of anyone who stops being your ally fly home.</p></div>
    <label class="check" style="display:block">Type <b>UNDERSTOOD</b> to go on:<br><input id="vassal-word" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" style="width:12em;margin-top:6px"></label>`;
  $('vassal-go').textContent = vas.mode === 'read' ? `Become ${playerName(world, vas.other)}'s vassal` : 'Send the offer';
  $('vassal-go').disabled = true;
}
const vassalSure = () => $('vassal-word')?.value.trim().toUpperCase() === 'UNDERSTOOD';
$('vassal-body').addEventListener('input', () => { $('vassal-go').disabled = !vassalSure(); });
$('vassal-cancel').addEventListener('click', () => $('vassal').close());
$('vassal-go').addEventListener('click', async () => {
  if (!vas || busy || !vassalSure()) return;
  const { mode, other } = vas, name = playerName(world, other);
  const r = mode === 'serve' ? await perform({ type: 'vassalAsk', player: other, serve: true, sure: true }, () => askVassal(world, ui.me, other, true))
    : await perform({ type: 'vassalAccept', player: other, sure: true }, () => acceptVassal(world, ui.me, other));
  if (!r.ok) return toast(r.error, true);
  $('vassal').close();
  toast(lordOf(world, ui.me) === other ? `You are now ${name}'s vassal.` : `You offered to become ${name}'s vassal. They have to accept it.`);
  renderDiplomacy(); afterEvent(); syncDipBadge();
});

// ------------------------------------------------------------ combat log
// Every battle, from the chosen player's point of view, with the replay where this browser still
// has it. Battles only (owner, 22 Nov 2026: "i only want battles in combat log"): sieges starting
// and worlds taken without a fight are left out (they're still in the Battles window's All).
const isCombat = (e) => !!e.battle;
// Colour by importance compared with every other battle in this galaxy (owner, 22 Nov 2026: first by ships
// on all sides; then "importance should be in credit value of ships/defences destroyed", so 5 ships
// thrown at a huge force is Small, not Epic). Ranked against all battles in the log (not just the ones
// shown), so a battle keeps its colour whatever the filter. Tiers by share of battles it's bigger than.
const SIZE_TIERS = [
  [2, 'legendary', 'Legendary'], // only the most destructive battle so far (owner, 22 Nov 2026)
  [0.95, 'epic', 'Epic'], [0.8, 'huge', 'Huge'], [0.5, 'large', 'Large'], [0.2, 'medium', 'Medium'], [-1, 'small', 'Small'],
];
const battleShips = (B) => B.players ? B.players.reduce((t, q) => t + (q.ships || 0), 0) : (B.ships || []).reduce((t, n) => t + (n || 0), 0);
/** Credits of ships and defences destroyed in the battle, every side together. */
const battleDestroyed = (B) => B.players ? B.players.reduce((t, q) => t + (q.lost || 0), 0) : (B.lost || []).reduce((t, n) => t + (n || 0), 0);
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
/** Credits, short: 950 cr, 12.4k cr, 3.1M cr. */
// A battle too big to work out whole was fought smaller (battleSetup.js scaleGroups, 27 Dec 2026): its line in the list says so.
const scaleNote = (B) => (B.whole ? ' · every ship fought' : B.scale > 1 ? ` · fought at 1/${B.scale >= 10 ? Math.round(B.scale) : Math.round(B.scale * 10) / 10} size` : '');
const fmtCr = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k` : fmt(n)) + ' cr';
let sizeCache = { n: -1, last: -1, sorted: [] };
/** { tier, label, ships, destroyed, rank, of } for a battle log entry, compared with every battle in the galaxy. */
function battleSize(B) {
  const last = world.log.length ? world.log[world.log.length - 1].id : -1;
  if (sizeCache.n !== world.log.length || sizeCache.last !== last) {
    sizeCache = { n: world.log.length, last, sorted: world.log.filter((x) => x.battle).map((x) => battleDestroyed(x.battle)).sort((a, b) => a - b) };
  }
  const all = sizeCache.sorted, destroyed = battleDestroyed(B);
  let lo = 0, hi = all.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (all[m] < destroyed) lo = m + 1; else hi = m; } // battles that destroyed less
  let eq = lo; while (eq < all.length && all[eq] === destroyed) eq++;
  // Share of the other battles this one beats (ties count half). The most destructive battle so far is Legendary
  // (unless nothing died; ties share it); the rest go by share, Epic for the top 5%.
  const p = all.length <= 1 ? 0.5 : (lo + (eq - lo - 1) / 2) / (all.length - 1);
  const top = destroyed > 0 && destroyed >= all[all.length - 1] && all.length > 1;
  const [, tier, label] = top ? SIZE_TIERS[0] : SIZE_TIERS.slice(1).find(([min]) => p >= min);
  return { tier, label, ships: battleShips(B), destroyed, rank: all.length - eq + 1, of: all.length };
}
/** Players named in a log entry (battle sides, siege, capture, or its `players`). */
function entryPlayers(e) {
  const B = e.battle;
  if (B) return [B.attacker, ...(B.attackers || []), B.defender, ...(B.defenders || []), ...(B.players || []).map((q) => q.id)];
  if (e.siege) return [e.siege.by, e.siege.against];
  if (e.capture) return [e.capture.by, e.capture.from, e.capture.via ?? e.capture.by];
  return e.players || [];
}
/** Does a log entry involve pid or (alone = false) any of pid's allies? */
function involves(e, pid, alone = false) {
  return entryPlayers(e).some((x) => x !== null && x !== undefined && (alone ? x === pid : allied(world, x, pid)));
}
/** Owner, 25 Nov 2026 (a friend's request): Mine = only battles you fought in; Allies = you or any ally; all = everyone. */
const passesFilter = (e, f) => f === 'all' || !f || involves(e, ui.me, f === 'mine');
/** [tone, label] for a combat entry, seen by player pid. tone: 'good' | 'bad' | ''. */
function verdict(e, pid) {
  if (e.battle) {
    const B = e.battle, captured = B.captured ?? (B.won && !B.passing);
    if (B.pirates) { // 3.0 piracy: pirates against someone's merchants (who hired them isn't shown, even to them here)
      const mine = allied(world, B.defender, pid);
      if (mine) return B.won ? ['bad', B.defender === pid ? 'Merchants robbed' : 'Ally robbed'] : ['good', 'Pirates fought off'];
      return ['', B.won ? 'Merchants robbed' : 'Pirates fought off'];
    }
    if (B.players) {
      // Free-for-all battles (Nov 2026): judged by who ended up holding the world.
      const mine = (x) => allied(world, x, pid), took = B.won ? B.winner : null;
      if (took !== null && mine(took)) return ['good', 'World taken'];
      if (took !== null && B.defender === pid) return ['bad', 'World lost'];
      if (took !== null && mine(B.defender)) return ['bad', 'Ally lost a world'];
      if (took === null && mine(B.defender) && B.players.some((q) => q.side === 1 && mine(q.id))) return ['good', B.passing ? 'Blocked a fleet' : 'Defended'];
      if (B.players.some((q) => mine(q.id))) return ['bad', B.passing ? 'Ambushed' : 'Repelled'];
      return ['', took !== null ? 'World taken' : 'Battle'];
    }
    const att = [B.attacker, ...(B.attackers || [])].some((x) => allied(world, x, pid)), def = allied(world, B.defender, pid) || (B.defenders || []).some((d) => allied(world, d, pid));
    if (att) return B.won ? ['good', captured ? 'World taken' : 'Broke through'] : ['bad', B.passing ? 'Ambushed' : 'Repelled'];
    if (def) return B.won ? ['bad', captured ? (B.defender === pid ? 'World lost' : 'Ally lost a world') : 'Fleet got past'] : ['good', B.passing ? 'Blocked a fleet' : 'Defended'];
    return ['', captured ? 'World taken' : B.passing ? 'Ambush' : 'Battle'];
  }
  if (e.siege) {
    if (allied(world, e.siege.by, pid)) return ['', e.siege.join ? 'Joined attack' : 'Attack begins'];
    if (allied(world, e.siege.against, pid)) return ['bad', 'Under attack'];
    return ['', 'Siege'];
  }
  if (allied(world, e.capture.by, pid)) return ['good', 'World taken'];
  if (allied(world, e.capture.from, pid)) return ['bad', e.capture.from === pid ? 'World lost' : 'Ally lost a world'];
  return ['', 'World taken'];
}
let combatFilter = 'mine';
function unreadCombat() {
  const seen = ui.seen?.[ui.me] ?? 0;
  // New things done *to* you (or your allies): battles, attacks starting on you, worlds lost.
  const mineToo = (e) => (e.capture && !e.battle && allied(world, e.capture.by, ui.me)) || (e.siege && allied(world, e.siege.by, ui.me));
  return world.log.filter((e) => e.id > seen && isCombat(e) && involves(e, ui.me) && !mineToo(e)).length;
}
function syncCombatBadge() {
  const n = unreadCombat(), b = $('combat-badge');
  b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n);
  $('combat-btn').title = n ? `${n} new since you last looked` : 'Every battle, with replays, coloured by how big it was';
}
function renderCombat() {
  const seen = ui.seen?.[ui.me] ?? 0;
  if (['mine', 'allies', 'all'].includes(ui.combatFilter)) combatFilter = ui.combatFilter; // remembered per browser
  const shown = world.log.filter((e) => isCombat(e) && passesFilter(e, combatFilter));
  // Search (owner, 26 Nov 2026): every word typed must appear somewhere in the entry (world, players, story,
  // result, importance), any order, any case.
  const words = searchWords($('combat-search').value);
  const items = (words.length ? shown.filter((e) => { const h = combatHaystack(e); return words.every((w) => h.some((t) => t.startsWith(w))); }) : shown).reverse();
  $('combat-count').hidden = !words.length;
  $('combat-count').textContent = words.length ? `${fmt(items.length)} of ${fmt(shown.length)} battle${shown.length === 1 ? '' : 's'} match` : '';
  document.querySelectorAll('[data-cfilter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cfilter === combatFilter)));
  $('combat-list').innerHTML = items.map((e) => {
    const [tone, label] = verdict(e, ui.me), P = world.planets[e.planet];
    let nums = '';
    if (e.battle) {
      // What each side started with and what it lost, ships and credits (owner, 28 Dec 2026: "the starting credit value of fleets not just lost").
      const B = e.battle, force = (n, alive, value, lost) => `${fmt(n)} ships${value === undefined ? '' : ` worth ${fmt(value)} cr`}, ${fmt(n - alive)} lost (${fmt(lost)} cr)`;
      const side = (k) => force(B.ships[k], B.survived[k], B.value?.[k], B.lost[k]);
      const att = (B.attackers || [B.attacker]).map((a) => esc(playerName(world, a))).join(' + ');
      nums = B.players && B.players.length > 2
        ? `${B.players.map((q) => `${q.id === null ? 'Militia' : esc(playerName(world, q.id))}: ${force(q.ships, q.survived, q.value, q.lost || 0)}`).join(' · ')} · ${B.seconds} s${scaleNote(B)}`
        : `${att}: ${side(0)} · ${B.defender === null ? 'Militia' : esc(playerName(world, B.defender))}${(B.defenders || []).length > 1 ? ' and allies' : ''}: ${side(1)} · ${B.seconds} s${scaleNote(B)}`;
    } else if (e.capture?.yards) nums = `${e.capture.yards} shipyard${e.capture.yards > 1 ? 's' : ''} destroyed`;
    const can = e.battle && hasReplay(e.battle.id);
    const sz = battleSize(e.battle);
    const szTip = `${fmt(sz.destroyed)} cr of ships and defences destroyed (all sides, ${fmt(sz.ships)} ships in all): ${sz.of > 1 ? `the ${sz.rank === 1 ? 'costliest' : `${ordinal(sz.rank)} costliest`} of ${fmt(sz.of)} battles in this galaxy` : 'the only battle so far'}`;
    return `<div class="fight ${tone} size-${sz.tier}${e.id > seen && involves(e, ui.me) ? ' new' : ''}">
      <div class="fhead"><span class="res">${label}</span><span class="size" title="${szTip}">${sz.label} · ${fmtCr(sz.destroyed)} destroyed</span><span class="where">${esc(P?.name ?? '')}</span><time>${clockText(e.t)}</time></div>
      <p>${esc(e.text)}</p>${nums ? `<div class="nums">${nums}</div>` : ''}
      <div class="acts">${e.battle ? `<button class="small ${can ? 'go' : ''}" data-watch="${e.battle.id}" ${can ? '' : `disabled title="${ONLINE ? 'No replay for this battle' : 'This replay is no longer saved in this browser'}"`}>Watch</button>` : ''}${can ? `${ONLINE ? `<button class="small" data-share="${e.battle.id}" title="Get a link to this replay that anyone can open in a browser, even on a phone, with no login">Share</button>` : ''}<button class="small" data-dl="${e.battle.id}" title="Save this replay as a web page to keep on a computer (phones and chat apps can't open the file: use Share for those)">Download</button>` : ''}<button class="small" data-planet="${e.planet}">Map</button></div>
    </div>`;
  }).join('') || `<p class="empty">${words.length ? `No battles match “${esc(words.join(' '))}”${combatFilter !== 'all' ? ' (try Everyone)' : ''}.` : combatFilter === 'mine' ? 'No battles involving you yet. Every battle you fight shows up here.' : combatFilter === 'allies' ? 'No battles involving you or your allies yet.' : 'No battles yet.'}</p>`;
}
/** Search words: lower case, split on anything that isn't a letter or digit (so "#12" is 12). */
const searchWords = (s) => (s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** The words a combat log search looks through for one entry: its story (without the bounty sentence, which names
 * everyone who was paid), the world's name now, the players in it, its result and importance, its battle number.
 * A typed word matches the start of any of these, so "bo" finds Bo, not "bounty". */
function combatHaystack(e) {
  const P = world.planets[e.planet];
  const names = entryPlayers(e).filter((x) => x !== undefined).map((x) => (x === null ? 'militia' : playerName(world, x)));
  const sz = e.battle ? battleSize(e.battle) : null;
  const story = (e.text || '').replace(/\s*Bounty \(.*$/s, '');
  return searchWords([story, P?.name, ...names, verdict(e, ui.me)[1], sz?.label, e.battle ? e.battle.id : ''].join(' '));
}
function openCombat() {
  renderCombat();
  ui.seen = { ...(ui.seen || {}), [ui.me]: world.log.length ? world.log[world.log.length - 1].id : 0 };
  store.set(UI_KEY, ui);
  syncCombatBadge();
  if (!$('combat').open) $('combat').showModal();
}
$('combat-btn').addEventListener('click', openCombat);
$('combat-close').addEventListener('click', () => $('combat').close());
$('combat-search').addEventListener('input', () => renderCombat());
document.querySelectorAll('[data-cfilter]').forEach((b) => b.addEventListener('click', () => { combatFilter = ui.combatFilter = b.dataset.cfilter; store.set(UI_KEY, ui); renderCombat(); }));
$('combat-list').addEventListener('click', (e) => {
  const w = e.target.closest('[data-watch]');
  if (w && !w.disabled) return watch(w.dataset.watch);
  const dl = e.target.closest('[data-dl]');
  if (dl) return downloadReplay(dl.dataset.dl);
  const sh = e.target.closest('[data-share]');
  if (sh) return shareReplay(sh.dataset.share);
  const m = e.target.closest('[data-planet]');
  if (m) { $('combat').close(); const P = world.planets[Number(m.dataset.planet)]; cam.x = P.x; cam.y = P.y; cam.zoom = Math.max(cam.zoom, 1.6); select({ kind: 'planet', id: P.id }); }
});

// ------------------------------------------------------------ top bar
function setupTop() {
  if (ONLINE) {
    // You are who you logged in as: no picking players, no time controls, no new game.
    $('me').hidden = true; $('me-name').hidden = false; $('me-name').textContent = me().name;
    $('me-pick').title = 'You, as logged in';
    $('speed').hidden = true; $('new-btn').hidden = true; $('logout-btn').hidden = false;
    return;
  }
  const sel = $('me');
  sel.innerHTML = '';
  world.players.forEach((p) => sel.add(new Option(`${p.name}${p.eliminated ? ' (out)' : ''}`, String(p.id))));
  if (!world.players[ui.me]) ui.me = 0;
  sel.value = String(ui.me);
  const sp = $('speed');
  sp.innerHTML = '';
  for (const [v, l] of SPEEDS) {
    const b = document.createElement('button');
    b.textContent = l; b.dataset.speed = v;
    b.title = v === 0 ? 'Pause the galaxy' : v === 1 ? 'Real time, as on the server' : `${v}× faster, for testing`;
    b.addEventListener('click', () => { ui.speed = v; syncSpeed(); store.set(UI_KEY, ui); });
    sp.append(b);
  }
  syncSpeed();
}
function syncSpeed() { document.querySelectorAll('[data-speed]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === ui.speed))); }
$('me').addEventListener('change', () => {
  ui.me = Number($('me').value); move = null; sel = null;
  setTimeout(maybeOfferStart, 0);
  store.set(UI_KEY, ui);
  renderPanel(true); renderEvents(); updateTop(); syncCombatBadge(); syncDipBadge();
  if ($('diplomacy').open) renderDiplomacy();
  const H = world.planets[me().home];
  if (H && H.owner === ui.me) { cam.x = H.x; cam.y = H.y; }
});
function updateTop() {
  const p = me();
  $('trade-btn').hidden = !tradeOn(world); // 3.0 trade: only galaxies made since trade went in
  $('pirates-btn').hidden = !piratesOn(world); // 3.0 piracy: the same galaxies
  syncResearch(); // 3.0 research
  if (ONLINE) $('me-name').textContent = p.name;
  $('me-swatch').style.background = p.color;
  document.documentElement.style.setProperty('--me', p.color);
  $('credits').textContent = fmt(p.credits);
  $('income').textContent = `+${fmt(incomeOf(world, ui.me))}/h`;
  const sp = ONLINE ? net.state?.speed ?? 1 : 1;
  $('clock').textContent = clockText(world.clock) + (sp === 1 ? '' : sp === 0 ? ' · paused' : ` · ${sp}×`);
  const b = $('banner');
  const ends = world.winner ? (sp === 0 ? 'win-paused' : 'win') : p.eliminated ? 'out' : ''; // (the server pauses the game when it's won, 2 Jan 2027)
  if (b.dataset.ends !== `${ends}|${ui.me}|${(world.winner || []).join(',')}`) {
    b.dataset.ends = `${ends}|${ui.me}|${(world.winner || []).join(',')}`;
    if (world.winner) { b.hidden = false; b.innerHTML = `<span>${world.winner.map((id) => who(id)).join(' &amp; ')} won the galaxy.${sp === 0 ? ' The game is paused.' : ''}</span><button class="small go" id="banner-results">Final results</button>${ONLINE ? '' : '<button class="small" id="banner-new">New game</button>'}`; }
    else if (p.eliminated) { b.hidden = false; b.innerHTML = `<span>${esc(p.name)} has been knocked out.${ONLINE ? ' You can still watch the galaxy and its battles.' : ' Pick another player above, or start a new game.'}</span><button class="small" id="banner-results">Your results</button>`; }
    else b.hidden = true;
  }
  // The end card opens by itself once per browser (per game, player and ending); the banner's
  // button brings it back.
  if (ends && !endShown) {
    const key = `lsb.endcard.v1.${ONLINE ? 'online' : 'local'}.${world.seed}.${ui.me}.${ends}`;
    endShown = true;
    if (!store.get(key, false)) { store.set(key, true); openEndCard(); }
  }
}

// ------------------------------------------------------------ end of game (16 Nov 2026)
let endShown = false;
{ const st = document.createElement('style'); st.textContent = END_CARD_CSS; document.head.appendChild(st); }
function openEndCard() {
  const R = endReport(world), el = $('endcard');
  el.innerHTML = endCardHTML(R, ONLINE || ui.me !== undefined ? ui.me : null, { seed: world.seed, online: ONLINE });
  el.hidden = false; el.scrollTop = 0;
  $('ec-close')?.focus({ preventScroll: true });
  el.querySelector('#ec-close')?.addEventListener('click', closeEndCard);
  el.querySelector('#ec-save')?.addEventListener('click', () => savePicture(reportArt(R, world.seed), `galaxy-${world.seed}-victory.png`));
}
function closeEndCard() { const el = $('endcard'); el.hidden = true; el.innerHTML = ''; }
$('update-go').addEventListener('click', () => location.reload());
$('banner').addEventListener('click', (e) => { if (e.target.id === 'banner-new') openNewGame(); if (e.target.id === 'banner-results') openEndCard(); });

// ------------------------------------------------------------ new game
const ngPlayers = [];
function openNewGame() {
  const count = $('ng-count');
  if (!count.options.length) for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) count.add(new Option(String(n), String(n)));
  count.value = String(world ? world.players.length : 4);
  $('ng-seed').value = String(1 + Math.floor(Math.random() * 9999));
  if (!ngPlayers.length) for (let k = 0; k < MAX_PLAYERS; k++) ngPlayers.push({ name: world?.players[k]?.name ?? `Player ${k + 1}`, color: world?.players[k]?.color ?? CHOOSABLE_COLORS[k], team: world?.players[k]?.team ?? '' });
  renderNgPlayers();
  $('ng-cancel').hidden = !world;
  $('ng-warn').hidden = !world;
  $('newgame').showModal();
}
function renderNgPlayers() {
  const n = Number($('ng-count').value), box = $('ng-players');
  box.innerHTML = '<div class="prow"><span></span><label>Name</label><label>Colour</label><label title="Players with the same letter start as allies">Start team</label></div>';
  for (let k = 0; k < n; k++) {
    const p = ngPlayers[k], row = document.createElement('div');
    row.className = 'prow';
    row.innerHTML = `<span>${k + 1}</span><input type="text" maxlength="24" value="${esc(p.name)}" aria-label="Player ${k + 1} name"><input type="color" value="${p.color}" aria-label="Player ${k + 1} colour"><select aria-label="Player ${k + 1} team"><option value="">None</option>${'ABCDE'.split('').map((t) => `<option ${p.team === t ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
    const [name, color, team] = row.querySelectorAll('input, select');
    name.addEventListener('input', () => { p.name = name.value; });
    color.addEventListener('input', () => { p.color = color.value; });
    team.addEventListener('change', () => { p.team = team.value; });
    box.append(row);
  }
}
$('ng-count').addEventListener('change', renderNgPlayers);
$('new-btn').addEventListener('click', openNewGame);
$('ng-cancel').addEventListener('click', () => $('newgame').close());
$('newgame').addEventListener('cancel', (e) => { if (!world) e.preventDefault(); });
$('ng-start').addEventListener('click', () => {
  if (busy) return toast('Wait for the battle to finish.', true);
  const n = Number($('ng-count').value);
  const players = ngPlayers.slice(0, n).map((p, k) => ({ name: p.name.trim() || `Player ${k + 1}`, color: p.color, team: p.team }));
  const teams = new Set(players.map((p, k) => p.team || `solo${k}`));
  if (teams.size < 2) return toast('Everyone is on one team: put at least one player on another side.', true);
  const planets = Math.max(3, Math.min(14, Number($('ng-planets').value) || 7));
  world = createWorld({ players, seed: Math.max(1, Number($('ng-seed').value) || 1), planetsPerPlayer: planets });
  gameTarget = world.clock;
  ui.me = 0; ui.seen = {}; sel = null; move = null; replays.clear();
  $('newgame').close();
  start();
  save();
});

// ------------------------------------------------------------ time and battles
let lastReal = performance.now();
async function pump(now) {
  const dt = Math.min(1000, now - lastReal); lastReal = now;
  if (ONLINE) {
    // The server runs events and battles; between its updates, income and shipyards tick on here
    // (pure functions of time), so the numbers move smoothly.
    if (world && net.state) advanceTo(world, Math.max(world.clock, net.gameNow()), { rally: false }); // the server sends rally fleets
    return;
  }
  if (busy || !world) return;
  gameTarget = Math.max(gameTarget, world.clock) + dt * ui.speed;
  // Events in order; most resolve on the spot, battles run over several frames.
  for (let guard = 0; guard < 400; guard++) {
    const ev = dueEvent(world, gameTarget);
    if (!ev) break;
    advanceTo(world, ev.at);
    const plan = planEvent(world, ev);
    if (plan.kind === 'battle') { await fight(ev, plan); return; }
    const entry = applyEvent(world, ev, plan, null);
    if (entry) {
      if (entry.siege && allied(world, entry.siege.against, ui.me)) toast(entry.text, true);
      afterEvent();
    }
  }
  if (advanceTo(world, gameTarget)) afterEvent(); // new ships left for a rally point
}

/** Each battle side's name, for the replay viewer (one side per player in a free-for-all). */
const teamNames = (B) => B.teamNames || B.owners?.map((o) => (o === null ? 'Militia' : playerName(world, o))) || null;

async function fight(ev, plan) {
  busy = true;
  renderPanel(true);
  const B = plan.battle, P = world.planets[B.planet];
  const attackers = B.attackers || [B.attacker];
  const sides = [attackers.map((a) => playerName(world, a)).join(' + '), B.ambush ? playerName(world, B.defender) : P.owner === null ? `${P.name} militia` : playerName(world, B.defender)];
  $('fight').hidden = false;
  const attHtml = attackers.map((a) => who(a)).join(' + ');
  $('fight-title').innerHTML = B.ambush ? `Pirates attack ${who(B.defender)}'s merchants leaving <b>${esc(P.name)}</b>` : B.passing
    ? `Ambush at <b>${esc(P.name)}</b>: ${who(B.defender)} blocks ${attHtml}`
    : `Battle at <b>${esc(P.name)}</b>: ${attHtml} ${attackers.length > 1 ? 'attack' : 'attacks'} ${who(B.defender)}`;
  const b = battleFor(B);
  const t0 = performance.now();
  while (!b.done) {
    const end = performance.now() + 30;
    while (!b.done && performance.now() < end) b.step();
    $('fight-status').textContent = `${(b.tick * DT).toFixed(0)} s simulated · ${b.teamAlive.join(' vs ')} ships`;
    $('fight-bar').style.width = `${Math.min(100, (b.tick / b.maxTicks) * 100)}%`;
    await new Promise((r) => requestAnimationFrame(r));
  }
  const computeMs = performance.now() - t0;
  const result = readBattle(b, B);
  const rep = b.toReplay();
  stampReplay(rep, B);
  const entry = applyEvent(world, ev, plan, result);
  if (entry?.battle) await replays.put({ id: entry.battle.id, t: entry.t, bytes: packReplay(rep.meta, rep.cols), computeMs, sides, teams: teamNames(B), title: B.title || `${B.passing ? 'Ambush' : 'Battle'} of ${P.name}` });
  $('fight').hidden = true;
  busy = false;
  lastReal = performance.now(); // the clock stood still while the battle ran
  if (entry) toast(entry.text);
  afterEvent();
}

function afterEvent() {
  if (move && !Object.keys(shipsAt(world.planets[move.from], ui.me)).length) move = null;
  if (sel?.kind === 'fleet' && !world.fleets.some((f) => f.id === sel.id)) sel = null;
  setupTopIfNeeded();
  renderEvents(); renderPanel(); updateTop(); syncCombatBadge(); syncDipBadge();
  if ($('combat').open) renderCombat();
  if ($('lb').open) renderLeaderboard();
  if ($('econ').open) renderEconomy();
  if ($('pirates').open && !$('pir-fleets').contains(document.activeElement)) renderPirates();
  save();
}
let knownOut = '';
function setupTopIfNeeded() {
  const out = world.players.map((p) => p.eliminated).join();
  if (out !== knownOut) { knownOut = out; const keep = ui.me; setupTop(); ui.me = keep; $('me').value = String(keep); }
}

// ------------------------------------------------------------ main loop
let lastSave = 0, lastPanel = 0;
function loop(now) {
  keyPan(now);
  pump(now);
  draw(now);
  if (world && now - lastPanel > 250) { lastPanel = now; updateTop(); renderPanel(); refreshSpecies(); maybeAutoGuide(); }
  guideTick();
  if (world && !busy && now - lastSave > 3000) { lastSave = now; save(); }
  requestAnimationFrame(loop);
}

function start() {
  makeStars(); setupTop(); knownOut = world.players.map((p) => p.eliminated).join();
  resize(); fit();
  const H = world.planets[me().home];
  if (H) { cam.x = H.x * 0.5; cam.y = H.y * 0.5; }
  renderPanel(true); renderEvents(); updateTop(); syncCombatBadge(); syncDipBadge(); syncEventsWin();
  if (!ONLINE) maybeOfferStart(); // 3.0: pick a starting world (online: after the first server update)
}

addEventListener('resize', resize);
new ResizeObserver(resize).observe(canvas);
addEventListener('beforeunload', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); else lastReal = performance.now(); });

// ------------------------------------------------------------ online: login and server updates
// A new copy of the world from the server. Keep what the player is doing (selection, a fleet
// being planned) as long as it still makes sense, and tell them about things that happened to them.
const chat = ONLINE ? makeChat({ getWorld: () => world, me: () => ui.me, net, toast, esc, phone: PHONE }) : null; // chat.js; the hot-seat page has nobody to talk to
function applyServerState(s) {
  $('net').hidden = !!s; // no snapshot = the connection dropped (net.js keeps retrying)
  if (!s) return;
  if (s.world) {
    const first = !world, lastSeen = world?.log.length ? world.log[world.log.length - 1].id : Infinity;
    world = s.world;
    ui.me = s.me;
    if (first) start();
    else for (const e of world.log) {
      if (e.id <= lastSeen) continue;
      if ((e.battle || e.capture) && involves(e, ui.me)) toast(e.text, verdict(e, ui.me)[0] === 'bad');
      else if (e.siege && allied(world, e.siege.against, ui.me)) toast(e.text, true);
    }
    if (!first) { if (move) refreshPreview(); afterEvent(); }
  }
  chat.update(s.chat);
  showServerBattle(s.status?.battle);
  // The world is behind the clock while a long battle is worked out, then catches up in a burst (owner, 14 Dec 2026:
  // "each time a battle ends the galaxy jumps forward it's hard to tell if the galaxy has caught up or not").
  showPaused(s.paused);
  $('behind').hidden = !s.behind;
  if (s.behind) $('behind').textContent = `Catching up · ${inText(s.behind)} behind`;
  if (world && isOpenSeat(world, ui.me)) openClaim(); else { if ($('claim').open) $('claim').close(); maybeOfferStart(); }
}

// An open seat: the player picks their name and colour the first time they log in.
// Every colour is shown; the ones other players picked carry their name and can't be pressed (owner, 15 Dec 2026).
let claimColor = null, claimDrawn = '';
function openClaim() {
  const list = colorChoices(world, ui.me), named = me().claimed !== false; // named: the admin gave this seat its name
  const lost = claimColor && list.find((c) => c.color === claimColor && c.by !== null);
  if (lost) { claimColor = null; $('claim-err').textContent = `${playerName(world, lost.by)} just took that colour. Pick another.`; }
  const key = JSON.stringify(list.map((c) => c.by !== null && playerName(world, c.by)));
  if (key !== claimDrawn) { // only when someone picks: redrawing on every update would drop the keyboard's place
    claimDrawn = key;
    const n = list.filter((c) => c.by !== null).length;
    $('claim-sub').textContent = n ? `Your colour (${n} already picked, with the player's name)` : 'Your colour (nobody has picked yet)';
    $('claim-colors').innerHTML = list.map((c, k) => {
      const by = c.by === null ? '' : esc(playerName(world, c.by));
      return `<button type="button" role="radio" aria-checked="${c.color === claimColor}" aria-label="Colour ${k + 1}${by ? `, picked by ${by}` : ''}" data-color="${c.color}" style="--c:${c.color}"${by ? ` disabled title="Picked by ${by}"` : ''}><i></i>${by ? `<span>${by}</span>` : ''}</button>`;
    }).join('');
  }
  if (!$('claim').open) {
    $('claim-title').textContent = named ? `Welcome to the galaxy, ${me().name}` : 'Welcome to the galaxy';
    $('claim-hint').textContent = `Choose the ${named ? 'colour' : 'name and colour'} everyone will see you as. You can only pick once.`;
    $('claim-name-row').hidden = named; $('claim-name').required = !named;
    $('claim').showModal();
    if (!named) $('claim-name').focus();
  }
}
if (ONLINE) {
  $('claim').addEventListener('cancel', (e) => e.preventDefault()); // has to be done before playing
  $('claim-colors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]');
    if (!b || b.disabled) return;
    $('claim-err').textContent = '';
    claimColor = b.dataset.color;
    for (const x of $('claim-colors').children) x.setAttribute('aria-checked', String(x === b));
  });
  $('claim-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!claimColor) { $('claim-err').textContent = 'Pick a colour.'; return; }
    $('claim-go').disabled = true; $('claim-err').textContent = '';
    const r = await perform({ type: 'claim', name: $('claim-name').value, color: claimColor }, () => ({ ok: false }));
    $('claim-go').disabled = false;
    if (!r.ok) { $('claim-err').textContent = r.error; if (world) openClaim(); return; }
    $('claim').close();
    toast(`Welcome, ${me().name}. Your home world is ${world.planets[me().home].name}.`);
    const H = world.planets[me().home]; cam.x = H.x; cam.y = H.y; cam.zoom = Math.max(cam.zoom, 1.4);
    select({ kind: 'planet', id: H.id });
    maybeOfferStart(); // 3.0: then pick a starting world, if any are still free, then the species
  });
}
/** The server's battle progress card: everyone sees when a battle is being fought out. */
// The server pauses the game just before a battle that crashes it (owner, 26 Dec 2026: "it should show that the game is
// paused, why it's paused and that I am working on fixing it"; server/battleGuard.mjs).
let pausedDrawn = '';
function showPaused(p) {
  const key = p && world ? `${p.planet}|${p.at}` : '';
  if (key === pausedDrawn) return;
  if (!key && pausedDrawn) toast('The game is running again.');
  pausedDrawn = key;
  $('paused').hidden = !key;
  if (!key) return;
  const since = new Date(p.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  $('paused').innerHTML = `<b>The game is paused</b>The battle at ${esc(world.planets[p.planet]?.name ?? 'a world')} (${fmt(p.ships)} ships) crashed the server. The game's creator is working on fixing it.
    <span class="m">Time has stopped for everyone, just before that battle, and carries on from there once it's fixed. You can still give orders that don't change the battle. Paused since ${esc(since)}.</span>`;
}

function showServerBattle(B) {
  $('fight').hidden = !B || !world;
  if (!B || !world) return;
  const P = world.planets[B.planet], att = B.attackers.map((a) => who(a)).join(' + ');
  $('fight-title').innerHTML = B.passing ? `Ambush at <b>${esc(P.name)}</b>: ${who(B.defender)} blocks ${att}` : `Battle at <b>${esc(P.name)}</b>: ${att} ${B.attackers.length > 1 ? 'attack' : 'attacks'} ${who(B.defender)}`;
  $('fight-status').textContent = `Being fought out on the server · ${B.seconds} s simulated · ${B.alive[0]} vs ${B.alive[1]} ships`;
  $('fight-bar').style.width = `${Math.round(B.frac * 100)}%`;
}

function showLogin(msg = '') {
  $('login').hidden = false;
  $('login-err').textContent = msg;
  $('login-go').disabled = false;
  setTimeout(() => $('login-pw').focus(), 0);
}
// Saved designs are kept on the server too (26 Dec 2026), so a player's Library is the same on every device: started
// once the page is logged in, it then keeps itself in step (shared/designLibrary.js; server/library.mjs).
let librarySync = null;
function startLibrarySync() {
  if (librarySync) return librarySync();
  librarySync = syncWithServer((text) => toast(`The game server wouldn't keep a saved design (it is still saved in this browser). ${text}`, true));
}
async function onlineStart() {
  net.onState = applyServerState;
  net.onLoggedOut = () => { location.reload(); };
  net.onOutdated = () => { $('update').hidden = false; };
  try {
    if (await net.fetchState()) { $('login').hidden = true; net.poll(); startLibrarySync(); return; }
  } catch { return showLogin('Can\'t reach the game server. Try again in a moment.'); }
  showLogin(net.noGame ? 'The game hasn\'t been set up yet. Ask the organiser.' : '');
}
if (ONLINE) {
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('login-pw').value;
    if (!pw.trim()) return;
    $('login-go').disabled = true; $('login-err').textContent = '';
    let r;
    try { r = await net.login(pw); } catch { r = { ok: false, error: 'Can\'t reach the game server.' }; }
    if (!r.ok) return showLogin(r.error || 'That didn\'t work.');
    $('login-pw').value = '';
    try { await net.fetchState(); } catch { return showLogin('Logged in, but couldn\'t load the game. Reload the page.'); }
    $('login').hidden = true;
    net.poll();
    startLibrarySync();
  });
  $('logout-btn').addEventListener('click', async () => { await net.logout(); location.reload(); });
}

// Load the saved game; time spent away counts at 1× (as it will on the server).
ui = { ...ui, ...store.get(UI_KEY, {}) };
const saved = ONLINE ? null : store.get(WORLD_KEY, null);
if (ONLINE) {
  resize();
  onlineStart();
} else if (saved?.format === 'lsb-world') {
  world = upgradeWorld(saved);
  const away = Math.max(0, Date.now() - (ui.saved || Date.now()));
  gameTarget = world.clock + away;
  start();
  if (away > 60000) toast(`Welcome back: ${fmtHours(away / HOUR_MS)} passed in the galaxy while you were away.`);
} else {
  resize();
  openNewGame();
}
requestAnimationFrame((now) => { resize(); if (world) fit(); lastReal = now; loop(now); });
// Which replays this browser still has (for the Watch buttons).
if (!ONLINE) replays.init().then(() => { if (world) { renderEvents(); if ($('combat').open) renderCombat(); } });

// Small hook for debugging and automated checks.
window.galaxy = { get world() { return world; }, get ui() { return ui; }, cam, fit, select, replays, preview: (from, to, ships, o = {}) => previewFleet(world, from, to, ships, { owner: ui.me, avoid: false, ...o }) };
