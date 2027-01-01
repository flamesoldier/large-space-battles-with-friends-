// The live game: one world, a real-time clock, every player action and every event, in order.
//
// The world is the same JSON object and the same rules (src/world/) the hot-seat page uses. The
// server only adds what a browser can't: a clock that keeps running when nobody is looking, one
// place where every change happens (so nobody can act for someone else), battles in a worker
// thread, and replays on disk.
//
// Clock: game time = anchor.clock + (now − anchor.wall) × speed. Time the server was down counts
// (at the speed in force). The speed is the admin's to change (admin page: pause … 3600×, and
// "jump ahead"); it is saved with the game, LSB_SPEED only sets it for a game that has none yet.
// too, like a closed page did. Everything that changes the world runs under one lock: the tick
// (events and battles) and player actions. While a battle resolves the world waits at the moment
// the battle started (as the page did); players' orders sent meanwhile go through at once if they
// don't change that battle (actDuringBattle), else they are refused until it's over.

import { Worker } from 'node:worker_threads';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync, readdirSync, statSync, statfsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { gzip } from 'node:zlib';
import { availableParallelism, totalmem } from 'node:os';
import {
  advanceTo, dueEvent, planEvent, applyEvent, upgradeWorld, worthOf, traceAdmirals, admiralStates, sendFleet, stopFleet, setRally, rallyAll, setDestination, destinationAll, dispatchAll, buildShipyard, editShipyard, editShipyards, cancelSale, setAdmiralOrder, setAdmiralStance, renameAdmiral, setFlagship, setFlagshipDefault, setLevelDesign, renameDesign, setDesignOrders, renamePlanet, setLayout, saveBlueprint, deleteBlueprint, buildDefense, giveCredits,
  proposeAlliance, acceptAlliance, declineAlliance, breakAlliance, dropRelation, askVassal, vassalAsk, acceptVassal, declineVassal, buildMerchantYard, editMerchantYard, editMerchantYards, setRoute, playerName, claimPlayer, buyBuildings, chooseHome, renameSpecies, chooseTrait, chooseResearch, chooseGovernment, purgeSpecies, inciteRebellion, offerExile, acceptExile, declineExile,
  hirePirates, setPirateTarget, mergePirates, renamePirates, disbandPirates, setAutoBuild, setAutoWorld, addAutoRule, setAutoRule, removeAutoRule, setAutoPirate, setAutoPirateAgain,
} from '../src/world/world.js';
import { decodeDesign } from '../src/shared/shipStats.js';
import { writeJsonAtomic } from './accounts.mjs';
import { WorldSync } from './worldSync.mjs';
import { battleRecord, snapshotRecord } from '../src/world/balance.js';
import { HOUR_MS } from '../src/world/rules.js';
import { battleKey } from './lookAhead.mjs';
import { shipsIn, teamShips } from '../src/world/battleSetup.js';
import { WING_FROM } from '../src/sim/wings.js';
import { BattleGuard, TRIES } from './battleGuard.mjs';

const WORKER = new URL('./battleWorker.mjs', import.meta.url);
const BALANCE_WORKER = new URL('./balanceWorker.mjs', import.meta.url);
const AHEAD_WORKER = new URL('./aheadWorker.mjs', import.meta.url);

// Disk (owner, 15 Nov 2026: the Railway volume filled up with replays, every save failed with ENOSPC
// and players saw "Server error." on every order). The oldest replays are deleted whenever free space
// drops under KEEP_FREE (or a fifth of a small disk), always keeping the newest MIN_REPLAYS.
// Replays are also kept to REPLAY_CAP in all (owner, 23 Nov 2026: "maybe only keep 2 gig instead of 4.6", so the
// disk never runs close to full; players who want to keep a replay can download it). LSB_REPLAY_CAP (bytes) changes it.
const KEEP_FREE = 300e6, MIN_REPLAYS = 10;
// 13 Dec 2026 (owner, now on Railway Pro with room for a far bigger volume: "i assume we can increase both of those
// dramatically"): the limit follows the disk's size, so growing the volume in Railway raises it with nothing else to
// change: REPLAY_SHARE of the disk less REPLAY_SPARE, never under REPLAY_CAP (2 GB, which is what today's 4.7 GB disk gets).
export const REPLAY_CAP = 2e9, REPLAY_SHARE = 0.6, REPLAY_SPARE = 1e9;
const REPLAY_CAP_SET = Number(process.env.LSB_REPLAY_CAP) > 0 ? Number(process.env.LSB_REPLAY_CAP) : null;
/** Bytes of replays kept in all on a disk of `total` bytes (unknown size: 2 GB). */
export const replayCapFor = (total) => REPLAY_CAP_SET ?? Math.max(REPLAY_CAP, Math.floor((total || 0) * REPLAY_SHARE - REPLAY_SPARE));
const battleNo = (id) => Number(id.slice(1));

// Battles fought ahead, in parallel (owner, 9 Dec 2026: "yes build it and make it live", after asking whether a
// bigger galaxy needs Railway Pro: battles were fought one at a time, so every event waited behind a big one).
// While the world waits for a battle, a copy of the world is run on (the waiting battle given a quick guessed
// result) to find the battles due next; those start at once in their own workers. When the real world reaches one,
// its scenario is compared with the one fought ahead (sha1 of the whole scenario the worker gets): the battle
// simulation depends on nothing else, so an identical scenario gives exactly the same result and replay, and
// anything that changed it (the earlier battle ended differently, a player's order) means it's fought again.
// AHEAD_WORKERS extra workers (LSB_BATTLE_WORKERS), battles due up to AHEAD_MS of real time ahead, the copy run at
// most AHEAD_EVENTS events, looked at again every AHEAD_EVERY while a battle runs.
// All the CPUs (owner, 10 Dec 2026: "we have 8 and I can easily upgrade to 24… find a way to use them"): one extra
// worker per CPU the server may use beyond the first (was at most 4), CPUS read from the container's CPU quota as
// well (Railway: 8 on Hobby, 24 on Pro), and as many battles fought ahead at once as MEMORY allows: each battle is
// counted at SHIP_BYTES a ship + WORKER_BYTES (measured: 1,000 ships 179 MB, 5,000 508 MB, a 20,000-ship battle
// with every newer weapon ~3.3 GB), the battle being waited for included, within MEM_SHARE of the memory limit
// after MAIN_BYTES for the server itself (was a fixed 16,000 ships, so battles bigger than that were never
// fought ahead).
function cpuQuota() {
  let n = availableParallelism();
  try { // cgroup v2: "<quota> <period>" or "max <period>"
    const [q, per] = readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(/\s+/);
    if (q !== 'max' && Number(q) > 0 && Number(per) > 0) n = Math.min(n, Math.max(1, Math.floor(Number(q) / Number(per))));
  } catch {}
  try { // cgroup v1
    const q = Number(readFileSync('/sys/fs/cgroup/cpu/cpu.cfs_quota_us', 'utf8')), per = Number(readFileSync('/sys/fs/cgroup/cpu/cpu.cfs_period_us', 'utf8'));
    if (q > 0 && per > 0) n = Math.min(n, Math.max(1, Math.floor(q / per)));
  } catch {}
  return n;
}
function memoryLimit() {
  const t = totalmem(), c = process.constrainedMemory?.();
  return c > 0 && c < t ? c : t;
}
export const CPUS = cpuQuota(), MEMORY = memoryLimit();
const AHEAD_WORKERS = Number.isInteger(Number(process.env.LSB_BATTLE_WORKERS)) && process.env.LSB_BATTLE_WORKERS !== ''
  ? Math.max(0, Number(process.env.LSB_BATTLE_WORKERS))
  : Math.max(1, Math.min(31, CPUS - 1));
// WORKER_BYTES 200 → 600 MB (26 Dec 2026): a battle among its own side's defences may now keep up to 384 MB of route maps
// (battle.js NAV_KEEP_BYTES) instead of working them out again and again.
const SHIP_BYTES = 170e3, WORKER_BYTES = 600e6, MAIN_BYTES = 800e6, MEM_SHARE = 0.85;
// + for every square of every ship's design grid (27 Dec 2026; owner: "a battle finally crashed the server"): 1,710 giant ships
// defending World Forge were counted as 2,907 ships = 1.1 GB and needed 13 GB before the first shot (measured on a 1-in-20 copy), so
// the battle ran beside others on a worker's usual 4 GB of heap, then alone into the server's 24 GB. Ships now share their design's
// blocks until damaged (battle.js _hull0) and a replay stops growing at REPLAY_MAX, so that battle should need 10-17 GB at its worst:
// CELL_BYTES a square for the battle (a damaged ship's own blocks 5, its tile maps and thrust sums, the wreck it leaves, its guns) and
// REPLAY_CELL more, up to REPLAY_ROOM, for the recording and the copies made of it when it is put together. Counting high only means
// fewer battles are fought ahead beside a giant one.
const WHOLE_ROOM = 900e6;
const CELL_BYTES = 16, REPLAY_CELL = 20, REPLAY_ROOM = 4.5e9, BIG_BATTLE = 2e9;
export function battleBytes(B) {
  if (B._bytes === undefined) {
    const per = new Map();
    let cells = 0;
    if (B.whole) { // every ship, by sections (src/sim/fleet.js, 28 Dec 2026): about 400 bytes a ship and its replay, up to ~1 GB for 700,000 ships; past WING_FROM in wings (30 Dec): 3.4 million took 2.2 GB
      Object.defineProperty(B, '_bytes', { value: WORKER_BYTES + WHOLE_ROOM + (shipsIn(B) > WING_FROM ? WING_FROM * 1600 + 1e9 + shipsIn(B) * 50 : shipsIn(B) * 1600), enumerable: false }); return B._bytes;
    }
    for (const s of B.ships) { let c = per.get(s.design); if (c === undefined) { const d = B.designs[s.design]; per.set(s.design, c = d ? d.w * d.h : 0); } cells += c; }
    Object.defineProperty(B, '_bytes', { value: B.ships.length * SHIP_BYTES + cells * CELL_BYTES + Math.min(REPLAY_ROOM, cells * REPLAY_CELL) + WORKER_BYTES, enumerable: false }); // (not sent to the worker with it)
  }
  return B._bytes;
}
const AHEAD_MS = 3 * 60e3, AHEAD_EVENTS = 400, AHEAD_EVERY = 15e3;
// Catching up on many events at once (after a long battle, a jump ahead, a fast game; owner, 14 Dec 2026): players are
// told and the game saved at most every TELL_MS instead of after every event (a battle's result at once), and every
// BREATH_MS the server stops to answer whoever is waiting, so its pages don't hang while the world's rules run.
const TELL_MS = 250, BREATH_MS = 40;
// A battle that sends no word of its progress for this long (it does so twice a second) is stuck: it counts as crashed.
const STUCK_MS = 15 * 60e3;
// Faster than real time (the admin page's 60× to 3600×) the clock no longer runs away from the world (owner, same
// day: a bot game at 3600× "gets to a point where there is too many battles and it looks permanently frozen and
// can't keep up"): it never gets more than HOLD_MS of real time ahead of what has happened, so a fast game runs as
// fast as its battles allow and owes nothing afterwards. At 1× nothing changes: real time is real time.
const HOLD_MS = 2000;
// Players are shown "catching up" when the world is this far behind the clock (game ms; a tick's worth is normal).
const behindFrom = (speed) => 30e3 + 2500 * speed;
export { battleKey };

/** Whole number in [0, n), or null. Request bodies are untrusted, so everything is checked. */
const index = (v, n) => (Number.isInteger(v) && v >= 0 && v < n ? v : null);

export class Game {
  /** dir: the data folder (game.json, replays/). speed: game seconds per real second. */
  constructor({ dir, speed = 1, log = console.log, aheadWorkers = AHEAD_WORKERS, memory = MEMORY, worker = WORKER, stuckMs = STUCK_MS, version }) {
    this.dir = dir; this.log = log;
    this.file = join(dir, 'game.json');
    this.replayDir = join(dir, 'replays');
    mkdirSync(this.replayDir, { recursive: true });
    const saved = JSON.parse(readFileSync(this.file, 'utf8'));
    this.world = upgradeWorld(saved.world);
    this.speed = Number.isFinite(saved.speed) ? saved.speed : speed;
    // Older saves stored only the wall time matching world.clock.
    this.anchor = saved.anchor ?? { wall: saved.wall ?? Date.now(), clock: this.world.clock };
    this.replays = new Set(readdirSync(this.replayDir).filter((f) => f.endsWith('.bin.gz')).map((f) => f.slice(0, -7)));
    this.replayBytes = new Map(); // id -> bytes on disk
    for (const id of this.replays) this.replayBytes.set(id, this.fileSize(`${id}.bin.gz`) + this.fileSize(`${id}.json`));
    this.capSet = null; // replays kept in all, in bytes: null = by the disk's size (replayCapFor); tests set a number
    this.replayVer = 1; // bumped when a replay is added or deleted, so clients know to fetch the list
    this.saveError = null; // { at, message } while saving fails
    // Balance data (owner, 3 Dec 2026; src/world/balance.js): one JSON line per battle and per game hour,
    // in a file of its own named after the galaxy's seed, so a replaced game starts a new one and the
    // old one stays on the volume. Never part of the world, never sent to players.
    this.balanceFile = join(dir, `balance-${this.world.seed}.jsonl`);
    this.balanceInfo = { battles: 0, snapshots: 0, bytes: this.fileSizeAt(this.balanceFile), lastSnap: null, error: null };
    traceAdmirals(this.world, (rec) => this.recordBalance(rec)); // 18 Dec 2026: every admiral's move, one line each (the live world only: copies made for looking ahead are not traced)
    try {
      if (this.balanceInfo.bytes) for (const line of readFileSync(this.balanceFile, 'utf8').split('\n')) {
        if (line.startsWith('{"kind":"battle"')) this.balanceInfo.battles++;
        else if (line.startsWith('{"kind":"snapshot"')) { this.balanceInfo.snapshots++; const m = line.match(/"t":(\d+)/); if (m) this.balanceInfo.lastSnap = +m[1]; }
      }
    } catch {}
    this.lastSaveLog = 0;
    try { unlinkSync(`${this.file}.tmp`); } catch {} // a half-written save from a full disk
    this.version = 1; // any change worth telling clients about (world or status)
    this.worldVersion = 1; // the world itself changed
    this.status = null; // { battle: { planet, title, ... progress } } while one resolves
    this.watchers = new Set();
    this.sync = new WorldSync(); // sends clients only the parts of the world that changed
    this.queue = Promise.resolve();
    this.waiting = new Set(); // players' orders waiting for the lock (handed to actDuringBattle when a battle starts)
    this.fighting = null; // { ev, plan, B, key, job, acted } while the world waits for a battle
    this.failures = 0;
    this.jobs = new Map(); // battle key → { key, B, ships, worker, promise, out, ahead, onProgress }
    this.ahead = { started: 0, used: 0, wasted: 0, workers: aheadWorkers, cpus: CPUS, memoryGB: Math.round(memory / 1e8) / 10, most: 0 }; // battles fought ahead (admin page)
    this.memory = memory;
    this.look = { worker: null, busy: false, again: null, asked: null, id: 0 }; // the look-ahead thread (lookAhead)
    this.replayWrites = new Set(); // replays being compressed and written (storeReplay)
    this.jumpTo = 0; // game time a jump ahead asked for (holdClock)
    this.wasBehind = false; // players were told the world is catching up (behind)
    this.stopped = false; // shutting down: stop processing events
    this.retired = false; // replaced by a new game: never write to disk again
    this.worker = worker; this.stuckMs = stuckMs; // (tests give their own)
    this.guard = new BattleGuard(dir, { log, version }); // battles that crash the server (battleGuard.mjs)
    if (this.guard.resumed) { // the game was paused at a battle and has been updated since: time carries on from there
      this.anchor = { wall: Date.now(), clock: this.world.clock };
      this.save();
      this.log(`[${new Date().toISOString()}] The game was paused at a battle and has been updated: trying the battle again.`);
    }
    this.wonPaused = !!saved.wonPaused; // the win has paused this game already (pauseWon)
    if (this.pauseWon()) this.save();
  }

  /**
   * The galaxy has been won: time stops at that moment (owner, 2 Jan 2027), once; the admin can start it again on
   * /admin to play on. True when it has just been paused. The caller saves and tells everyone.
   */
  pauseWon() {
    if (!this.world.winner || this.wonPaused) return false;
    this.wonPaused = true; this.speed = 0; this.jumpTo = 0;
    this.anchor = { wall: Date.now(), clock: this.world.clock };
    this.dropAhead(); // nothing more to fight
    this.log(`[${new Date().toISOString()}] The galaxy has been won: the game is paused. Start it again on the admin page to play on.`);
    return true;
  }

  /** Why the game is paused at a battle that crashes the server, or null. */
  get pause() { return this.guard.pause; }

  /**
   * Pause the game just before a battle that keeps crashing: time stands still for everyone until an update or
   * retryBattle(). `fighting` stays set, so orders that don't change the battle still go through (actDuringBattle).
   */
  holdBattle(ev, plan, key) {
    const B = plan.battle;
    if (!this.pause) {
      this.guard.setPause({ planet: B.planet, ships: shipsIn(B), at: Date.now(), clock: this.world.clock, why: this.guard.now?.why || null });
      this.anchor = { wall: Date.now(), clock: this.world.clock };
      this.log(`[${new Date().toISOString()}] GAME PAUSED at the battle of ${this.world.planets[B.planet].name} (${shipsIn(B)} ships): it crashed ${TRIES} times or since the last update. Last: ${this.pause.why}`);
    }
    this.dropAhead(); this.guard.setAhead([]);
    this.fighting = { ev, plan, B, key, job: { out: null }, acted: false };
    this.handWaiting();
    this.changed(false);
  }

  /** The admin's "Try the battle again": one more go, alone. Time carries on from where it stopped. */
  retryBattle() {
    return this.locked(() => {
      if (!this.pause) return false;
      this.guard.release();
      this.fighting = null;
      this.anchor = { wall: Date.now(), clock: this.world.clock };
      this.save(); this.changed(false);
      return true;
    });
  }

  /** Change how fast game time runs from now on (0 = paused). Doesn't move the clock. */
  setSpeed(speed) {
    const now = Date.now();
    this.anchor = { wall: now, clock: this.gameNow(now) };
    this.speed = speed;
    this.save(); this.changed(false);
  }

  /** Move game time forward by ms at once (testing): everything due on the way happens, in order. */
  jump(ms) {
    return this.locked(async () => {
      if (this.pause) return;
      this.anchor = { wall: this.anchor.wall, clock: this.anchor.clock + ms };
      this.jumpTo = this.gameNow(); // asked for: holdClock never takes it back
      await this.catchUp();
      await this.replaysWritten();
      this.save(); this.changed();
    });
  }

  /** Make a new game file (the admin tool does this). */
  static create(dir, world) {
    mkdirSync(join(dir, 'replays'), { recursive: true });
    BattleGuard.clear(dir);
    writeJsonAtomic(join(dir, 'game.json'), { world, wall: Date.now() });
  }

  gameNow(wall = Date.now()) { return this.pause ? this.pause.clock : this.anchor.clock + (wall - this.anchor.wall) * this.speed; }

  /** The game time the clock may not pass while the world stands where it is (fast games only, see HOLD_MS). */
  clockLimit() { return this.speed > 1 ? Math.max(this.world.clock + this.speed * HOLD_MS, this.jumpTo) : Infinity; }

  /** A fast game's clock waits for the world (HOLD_MS). */
  holdClock() {
    const now = Date.now(), limit = this.clockLimit();
    if (this.gameNow(now) > limit) this.anchor = { wall: now, clock: limit };
  }

  /** How far the world is behind the clock, in game ms, when that is worth telling the players (else 0). */
  behind(now = Date.now()) {
    const lag = Math.min(this.gameNow(now), this.clockLimit()) - this.world.clock;
    return lag > behindFrom(this.speed) ? Math.round(lag) : 0;
  }

  /** Runs fn with the world to itself. Everything that changes the world goes through here. */
  locked(fn) {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => {});
    return run;
  }

  save() {
    if (this.retired) return;
    // The anchor is what the clock is measured from; saving it with the world keeps time running across restarts.
    const value = { world: this.world, anchor: this.anchor, speed: this.speed, ...(this.wonPaused ? { wonPaused: true } : {}) };
    try {
      this.pruneReplays();
      writeJsonAtomic(this.file, value);
      if (this.saveError) { this.log(`[${new Date().toISOString()}] Saving works again.`); this.saveError = null; }
    } catch (e) {
      try { unlinkSync(`${this.file}.tmp`); } catch {}
      // Disk full: make room by deleting old replays and try once more.
      if (e?.code === 'ENOSPC' && this.pruneReplays(50e6, true)) {
        try { writeJsonAtomic(this.file, value); this.saveError = null; return; } catch (e2) { e = e2; try { unlinkSync(`${this.file}.tmp`); } catch {} }
      }
      // Never fail the player's order over it (it has happened, in memory); tell the admin page and the log.
      this.saveError = { at: Date.now(), message: String(e?.message || e) };
      if (Date.now() - this.lastSaveLog > 60e3) { this.lastSaveLog = Date.now(); this.log(`[${new Date().toISOString()}] SAVE FAILED: ${this.saveError.message}`); }
    }
  }

  fileSizeAt(f) { try { return statSync(f).size; } catch { return 0; } }

  /** Append one balance record. Never throws: losing a line of statistics must not stop the game. */
  recordBalance(rec) {
    if (!rec || this.retired) return;
    try {
      const line = `${JSON.stringify(rec)}\n`;
      appendFileSync(this.balanceFile, line);
      this.balanceInfo.bytes += Buffer.byteLength(line);
      if (rec.kind === 'battle') this.balanceInfo.battles++; else if (rec.kind === 'snapshot') { this.balanceInfo.snapshots++; this.balanceInfo.lastSnap = rec.t; }
      this.balanceInfo.error = null;
    } catch (e) {
      if (!this.balanceInfo.error) this.log(`[${new Date().toISOString()}] Couldn't record balance data: ${e?.message || e}`);
      this.balanceInfo.error = String(e?.message || e);
    }
  }

  /** An economy snapshot once every game hour (taken at the first event of the hour). */
  snapshotIfDue() {
    const last = this.balanceInfo.lastSnap;
    if (last !== null && Math.floor(this.world.clock / HOUR_MS) <= Math.floor(last / HOUR_MS)) return;
    try { this.recordBalance({ ...snapshotRecord(this.world), admirals: admiralStates(this.world) }); } catch (e) { this.log(`Balance snapshot failed: ${e?.message || e}`); }
  }

  /** Everything recorded for this galaxy, ready to download (admin page): a promise of the file's text. Built in a worker. */
  balanceExport() {
    const extra = { speed: this.speed, replaysKept: this.replays.size };
    return new Promise((resolve, reject) => {
      const w = new Worker(BALANCE_WORKER, { workerData: { world: this.world, file: this.balanceFile, extra } });
      w.once('message', (text) => { resolve(text); w.terminate().catch(() => {}); });
      w.once('error', reject);
      w.once('exit', (code) => { if (code) reject(new Error(`balance export stopped (${code})`)); });
    });
  }

  fileSize(name) { try { return statSync(join(this.replayDir, name)).size; } catch { return 0; } }

  /** Replays kept in all, in bytes: follows the size of the disk unless set. */
  get replayCap() { return this.capSet ?? replayCapFor(this.disk()?.total); }
  set replayCap(v) { this.capSet = v; }

  /** { total, free } bytes of the disk the game is saved on, or null if unknown. */
  disk() {
    try { const s = statfsSync(this.dir); return { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch { return null; }
  }

  /**
   * Delete the oldest replays until the disk has KEEP_FREE (a fifth of a small disk) plus `need` bytes
   * free, keeping the newest MIN_REPLAYS. force: try even if the disk reports enough. Returns how many went.
   */
  pruneReplays(need = 0, force = false) {
    const d = this.disk();
    const want = Math.min(KEEP_FREE, (d?.total ?? 0) / 5) + need;
    let free = d ? d.free : Infinity, n = 0, used = 0;
    for (const b of this.replayBytes.values()) used += b;
    const cap = this.capSet ?? replayCapFor(d?.total);
    const over = () => used + need > cap || free < want; // too many replays, or the disk nearly full
    if (!d && force) free = 0;
    if (!over() && !force) return 0;
    const full = free < want || force;
    const ids = [...this.replays].sort((a, b) => battleNo(a) - battleNo(b));
    for (const id of ids) {
      if (!over() && !(force && n === 0)) break;
      if (this.replays.size <= MIN_REPLAYS) break;
      for (const f of [`${id}.bin.gz`, `${id}.json`]) { try { unlinkSync(join(this.replayDir, f)); } catch {} }
      const b = this.replayBytes.get(id) || 0;
      free += b; used -= b;
      this.replays.delete(id); this.replayBytes.delete(id);
      n++;
    }
    if (n) {
      this.replayVer++;
      const why = full ? 'Disk nearly full' : `Replays over ${(cap / 1e9).toFixed(1)} GB`;
      this.log(`[${new Date().toISOString()}] ${why}: deleted the ${n} oldest replay${n > 1 ? 's' : ''} (${this.replays.size} kept).`);
    }
    return n;
  }


  changed(world = true) {
    this.version++;
    if (world) this.worldVersion++;
    for (const w of this.watchers) w();
  }

  /** Bring the world up to now: income, shipyards, fleet arrivals, sieges and battles, in order. Call under the lock. */
  async catchUp() {
    if (this.pause && this.fighting) return 0; // paused at a battle that crashes (holdBattle)
    const won0 = this.pauseWon(); // (won by an order during a battle)
    this.holdClock();
    let target = this.gameNow();
    let n = 0, dirty = won0, told = performance.now(), breath = told;
    const tell = () => { this.save(); this.changed(); dirty = false; told = performance.now(); };
    for (let guard = 0; guard < 2000 && !this.stopped; guard++) {
      const ev = dueEvent(this.world, target);
      if (!ev) break;
      advanceTo(this.world, ev.at);
      let plan = planEvent(this.world, ev);
      let result = null, replay = null;
      while (plan.kind === 'battle') {
        if (dirty) tell(); // everyone sees the world as it stands while the battle is fought
        replay = await this.fight(plan.battle, ev, plan);
        breath = performance.now();
        if (!replay) { this.save(); return n; } // the worker failed: try again on the next tick
        if (!replay.acted) break;
        // Players' orders went through while it was fought (actDuringBattle): plan it again on the world as it is
        // now. Those orders were checked not to change the battle, so it is the same one and its result stands.
        const again = planEvent(this.world, ev);
        if (again.kind === 'battle' && battleKey(again.battle) === battleKey(plan.battle)) { plan = again; break; }
        this.log(`[${new Date().toISOString()}] An order changed the battle being fought: fighting it again`);
        plan = again; replay = null;
      }
      if (replay) result = replay.result;
      const entry = applyEvent(this.world, ev, plan, result);
      if (entry?.battle && replay) {
        if (replay.bytes) this.storeReplay(entry, plan.battle, replay);
        try {
          this.recordBalance(battleRecord(this.world, plan.battle, result, replay.balance, entry, { computeMs: replay.computeMs, replayBytes: replay.bytes?.byteLength ?? null }));
        } catch (e) { this.log(`Balance record failed: ${e?.stack || e}`); }
      }
      this.snapshotIfDue();
      if (entry) this.log(`[${new Date().toISOString()}] ${entry.text}`);
      n++;
      if (this.pauseWon()) { target = this.world.clock; dirty = true; break; }
      // Tell everyone as it happens, so a long string of battles shows up one by one: a battle's result at once,
      // other events at most every TELL_MS (see there; one event in a tick is told at the end, as before).
      dirty = true;
      const now = performance.now();
      if (entry?.battle || now - told >= TELL_MS) tell();
      if (now - breath >= BREATH_MS) { await new Promise((r) => setImmediate(r)); breath = performance.now(); }
    }
    if (dirty) tell();
    this.snapshotIfDue(); // hours with no events still get their snapshot
    // New ships leaving for a rally point change the world: tell everyone.
    if (advanceTo(this.world, Math.max(this.world.clock, target))) { this.save(); this.changed(); }
    // Caught up after being behind: the players' "catching up" note goes away.
    const lag = this.behind() > 0;
    if (this.wasBehind && !lag) this.changed(false);
    this.wasBehind = lag;
    return n;
  }

  /** Start a battle in a worker thread (the real one, or one fought ahead). Returns its job. */
  startJob(B, key, ahead, alone = false) {
    // alone: a battle's second go gets most of the server's memory (a worker may use ~4 GB by itself otherwise)
    // (27 Dec 2026: a battle counted at over BIG_BATTLE gets that heap from its first go; the count is what decides how many are fought at once)
    const limits = alone || battleBytes(B) > BIG_BATTLE ? { resourceLimits: { maxOldGenerationSizeMb: Math.max(2048, Math.floor((this.memory * MEM_SHARE - MAIN_BYTES) / 1048576)) } } : {};
    const job = { key, B, ships: shipsIn(B), bytes: battleBytes(B), ahead, out: undefined, onProgress: null, heard: Date.now(), fail: null, worker: new Worker(this.worker, limits) };
    const w = job.worker;
    job.promise = new Promise((resolve) => {
      let settled = false;
      const end = (v) => {
        if (settled) return;
        settled = true; job.out = v; job.worker = null;
        w.terminate().catch(() => {});
        resolve(v);
      };
      job.fail = (why) => end({ error: why });
      w.on('message', (m) => {
        job.heard = Date.now();
        if (m.type === 'progress') job.onProgress?.(m);
        else if (m.type === 'done') { if (m.lost) this.log(`[${new Date().toISOString()}] The battle counts, but its replay couldn't be made: ${m.lost}`); end({ result: m.result, balance: m.balance, bytes: m.bytes, computeMs: m.computeMs }); }
        else if (m.type === 'error') end({ error: m.error });
      });
      w.on('error', (err) => end({ error: `worker crashed: ${err?.stack || err}` }));
      w.on('exit', (code) => end({ error: `worker exited (${code})` }));
    });
    w.postMessage({ scenario: B });
    this.jobs.set(key, job);
    if (ahead) this.ahead.started++;
    return job;
  }

  /** Stop a job and forget it. */
  dropJob(job) {
    this.jobs.delete(job.key);
    if (job.worker) { const w = job.worker; job.worker = null; w.terminate().catch(() => {}); }
    if (job.ahead && !job.used) this.ahead.wasted++;
  }

  /** Stop every battle fought ahead (shutting down, or the game was replaced). */
  dropAhead() {
    for (const job of [...this.jobs.values()]) this.dropJob(job);
    const L = this.look, w = L.worker;
    L.worker = null; L.busy = false; L.again = null; L.asked = null;
    if (w) w.terminate().catch(() => {});
  }

  /**
   * Look ahead from the battle the world is waiting for (ev, plan): a copy of the world is run on, with that battle
   * given a guessed result, and the battles it reaches start in spare workers. Battles started earlier that the
   * copy no longer reaches (the world changed) are stopped. Never changes the real world. The copy is run in a
   * thread of its own (aheadWorker.mjs, 14 Dec 2026), so the answer comes a moment later (lookedAhead); asked again
   * meanwhile, it looks once more when that answer is in.
   */
  lookAhead(ev, plan, keep) {
    if (!this.ahead.workers || this.stopped) return;
    const L = this.look;
    if (L.busy) { L.again = { ev, plan, keep }; return; }
    try {
      if (!L.worker) {
        const w = L.worker = new Worker(AHEAD_WORKER);
        w.unref(); // never what keeps the server (or a test) running
        w.on('message', (m) => { if (L.worker === w) this.lookedAhead(m); });
        const lost = (why) => { if (L.worker !== w) return; L.worker = null; L.busy = false; L.again = null; this.log(`Looking ahead failed (battles are still fought one by one): ${why}`); };
        w.on('error', (err) => lost(err?.stack || err));
        w.on('exit', (code) => lost(`its worker stopped (${code})`));
      }
      L.busy = true; L.again = null;
      L.asked = { id: ++L.id, keep, worldVersion: this.worldVersion };
      // ev and plan point into the world, and go in the same message so they point into the worker's copy
      L.worker.postMessage({ id: L.id, world: this.world, ev, plan, opts: { keep, horizon: this.gameNow() + this.speed * AHEAD_MS, maxEvents: AHEAD_EVENTS, maxFound: this.ahead.workers * 3 } });
    } catch (e) {
      L.busy = false;
      this.log(`Looking ahead failed (battles are still fought one by one): ${e?.stack || e}`);
    }
  }

  /** The look-ahead's answer: start the battles it found, stop the ones no longer due. */
  lookedAhead(m) {
    const L = this.look, asked = L.asked, F = this.fighting, again = L.again;
    if (!asked || m.id !== asked.id) return;
    L.busy = false; L.again = null;
    if (m.error) this.log(`Looking ahead failed (battles are still fought one by one): ${m.error}`);
    // Only while the world still waits for that battle, unchanged: an order that went through meanwhile asked for
    // another look (below), and a battle that's over has started its own.
    const current = !this.stopped && F && F.key === asked.keep && F.job.out === undefined;
    if (current && asked.worldVersion === this.worldVersion) {
      const want = new Set(m.want);
      for (const job of [...this.jobs.values()]) if (!want.has(job.key)) this.dropJob(job);
      // Start the ones found, in the order they come, while workers and memory allow (every battle still being
      // worked out counts, the one the world waits for too).
      const room = this.memory * MEM_SHARE - MAIN_BYTES;
      for (const { key, B } of m.found) {
        if (this.jobs.has(key) || this.guard.suspects.has(key)) continue;
        const busy = [...this.jobs.values()].filter((j) => j.worker);
        if (busy.filter((j) => j.ahead).length >= this.ahead.workers) break;
        if (busy.reduce((x, j) => x + j.bytes, 0) + battleBytes(B) > room) continue;
        this.startJob(B, key, true);
        this.ahead.most = Math.max(this.ahead.most, busy.length + 1);
      }
      this.guard.setAhead([...this.jobs.values()].filter((j) => j.ahead && j.worker).map((j) => j.key));
    }
    const F2 = this.fighting;
    if (again && F2 && F2.key === again.keep && F2.job.out === undefined) this.lookAhead(again.ev, again.plan, again.keep);
  }

  /** Orders waiting for their turn go through now, or are refused, if a battle is being waited for. */
  handWaiting() {
    for (const p of [...this.waiting]) { p.done = true; this.waiting.delete(p); p.resolve(this.actDuringBattle(p.pid, p.a)); }
  }

  /** Resolve a battle: one fought ahead with exactly this scenario, else in a worker now. Returns { result, bytes, computeMs } or null if it failed. */
  async fight(B, ev, plan) {
    const P = this.world.planets[B.planet];
    const attackers = B.attackers || [B.attacker];
    const key = battleKey(B);
    if (this.pause || this.guard.used(key) >= TRIES) { this.holdBattle(ev, plan, key); return null; }
    const alone = this.guard.start(key) > 1; // it crashed before: everything else stops
    if (alone) this.dropAhead();
    this.guard.setAhead([...this.jobs.values()].filter((j) => j.ahead && j.worker && j.key !== key).map((j) => j.key));
    let job = this.jobs.get(key);
    const ahead = !!job;
    if (job) { job.used = true; this.ahead.used++; }
    else job = this.startJob(B, key, false, alone);
    this.status = { battle: {
      planet: B.planet, passing: !!B.passing, attackers, defender: B.defender, ships: shipsIn(B),
      seconds: 0, frac: 0, alive: [teamShips(B, 0), teamShips(B, 1)],
    } };
    // Orders sent meanwhile go through at once if they don't change this battle (actDuringBattle), also the ones
    // already waiting for their turn.
    const F = this.fighting = { ev, plan, B, key, job, acted: false };
    this.handWaiting();
    job.onProgress = (m) => { if (this.status) { Object.assign(this.status.battle, { seconds: m.seconds, frac: m.frac, alive: m.alive }); this.changed(false); } };
    this.changed(false);
    this.log(`[${new Date().toISOString()}] Resolving a battle at ${P.name}: ${shipsIn(B)} ships${B.whole ? ' (whole)' : ''}${ahead ? (job.out ? ' (already fought ahead)' : ' (started ahead)') : ''}${alone ? ' (alone: it crashed before)' : ''}`);
    let timer = null;
    job.heard = Date.now();
    const stuck = setInterval(() => { if (Date.now() - job.heard > this.stuckMs) job.fail(`stuck: no progress for ${Math.round(this.stuckMs / 60e3)} minutes`); }, Math.min(15e3, this.stuckMs / 2));
    if (job.out === undefined && ev && !alone) {
      this.lookAhead(ev, plan, key);
      timer = setInterval(() => this.lookAhead(ev, plan, key), AHEAD_EVERY);
    }
    let out;
    try { out = await job.promise; } finally { this.fighting = null; clearInterval(stuck); }
    if (timer) clearInterval(timer);
    job.onProgress = null; job.used = true;
    this.jobs.delete(key);
    this.holdClock(); // a fast game doesn't owe the time the battle took
    this.status = null; this.changed(false);
    if (!out || out.error) {
      this.failures++;
      this.log(`Battle at ${P.name} failed: ${out?.error}`);
      if (this.stopped) return null; // stopped on purpose (shutting down): not the battle's fault
      this.guard.failed(String(out?.error || 'unknown').slice(0, 1000));
      if (this.guard.used(key) >= TRIES) { // plan it again: orders may have gone through while it was fought
        const again = ev ? planEvent(this.world, ev) : plan;
        if (again.kind === 'battle') this.holdBattle(ev, again, battleKey(again.battle));
      }
      return null;
    }
    this.failures = 0;
    this.guard.done();
    return { ...out, acted: F.acted };
  }

  storeReplay(entry, B, rep) {
    const P = this.world.planets[B.planet];
    const attackers = B.attackers || [B.attacker];
    const meta = {
      sides: [attackers.map((a) => playerName(this.world, a)).join(' + '), B.defender === null ? `${P.name} militia` : playerName(this.world, B.defender)],
      title: B.title || `${B.passing ? 'Ambush' : 'Battle'} of ${P.name}`,
      // one name per battle side (a free-for-all has a side per player); pirates are just "Pirates"
      teams: B.teamNames || (B.owners ? B.owners.map((o) => (o === null ? 'Militia' : playerName(this.world, o))) : null),
      computeMs: rep.computeMs,
    };
    const id = entry.battle.id;
    // Compressed on another CPU (owner, 10 Dec 2026): gzip runs in Node's thread pool, so the server keeps answering
    // and the next battle starts while a giant replay (hundreds of MB) is squeezed; it's listed once it's written.
    const raw = Buffer.from(rep.bytes.buffer, rep.bytes.byteOffset, rep.bytes.byteLength);
    const done = new Promise((resolve) => gzip(raw, { level: 6 }, (err, gz) => {
      try {
        if (err) throw err;
        this.pruneReplays(gz.length);
        writeFileSync(join(this.replayDir, `${id}.bin.gz`), gz);
        writeFileSync(join(this.replayDir, `${id}.json`), JSON.stringify(meta));
        this.replays.add(id);
        this.replayBytes.set(id, gz.length + 300);
        this.replayVer++;
        this.changed(false);
      } catch (e) {
        // No room even after deleting old replays: lose this replay, not the battle's result.
        for (const f of [`${id}.bin.gz`, `${id}.json`]) { try { unlinkSync(join(this.replayDir, f)); } catch {} }
        this.log(`[${new Date().toISOString()}] Couldn't save the replay of ${id}: ${e?.message || e}`);
      }
      resolve();
    }));
    this.replayWrites.add(done);
    done.then(() => this.replayWrites.delete(done));
  }

  /** Wait for every replay still being compressed and written. */
  async replaysWritten() { while (this.replayWrites.size) await Promise.all([...this.replayWrites]); }

  /** Replay file and its meta, or null. id comes from a URL, so it must look like a battle id. */
  replay(id) {
    if (!/^b\d{1,12}$/.test(id) || !this.replays.has(id)) return null;
    const meta = JSON.parse(readFileSync(join(this.replayDir, `${id}.json`), 'utf8'));
    return { gz: readFileSync(join(this.replayDir, `${id}.bin.gz`)), meta };
  }

  /** The 1-second heartbeat: process anything due. */
  tick() {
    if (this.ticking) return;
    this.ticking = true;
    this.locked(() => this.catchUp()).catch((e) => this.log(`Tick failed: ${e?.stack || e}`)).finally(() => { this.ticking = false; });
  }

  /**
   * A player's action. `pid` comes from the session, never from the request: that is what stops
   * anyone acting as someone else. Returns the world function's result ({ ok, error?, ... }).
   */
  act(pid, a) {
    // Orders during a battle (owner, 10 Dec 2026: "i noticed i can't do anything while a battle is being calculated"):
    // while the world waits for a battle, an order goes through at once (actDuringBattle) instead of waiting for the lock.
    if (this.fighting) return Promise.resolve(this.actDuringBattle(pid, a));
    return new Promise((resolve, reject) => {
      // Queued behind the tick: if a battle starts before its turn comes, fight() hands it to actDuringBattle.
      const p = { pid, a, resolve, done: false };
      this.waiting.add(p);
      this.locked(async () => {
        if (p.done) return;
        if (this.retired) { p.done = true; this.waiting.delete(p); return resolve({ ok: false, error: 'A new game has started. Please log in again.' }); }
        await this.catchUp(); // a battle due now hands this order to actDuringBattle instead of making it wait
        if (p.done) return;
        p.done = true; this.waiting.delete(p);
        const r = this.apply(pid, a ?? {});
        if (r.ok && this.world.auto) dispatchAll(this.world); // 2.0: e.g. an alliance ended, so there are new enemies to go for
        if (r.ok) { this.pauseWon(); this.save(); this.changed(); }
        resolve(r);
      }).catch((e) => { this.waiting.delete(p); reject(e); });
    });
  }

  /**
   * An order sent while a battle is being fought. The world stands at the moment the battle started, so the order
   * happens then, just before the battle's result is written in. It is tried first on a copy of the world: if the
   * battle there would be exactly the same (same scenario, so the same result and replay), it is carried out on the
   * real world straight away; if it would change the battle (defences or a new admiral's ship at that world, a
   * change of diplomacy between the sides…), it is refused with a message, so a battle in progress can't be
   * changed by someone watching its progress card.
   */
  actDuringBattle(pid, a) {
    if (this.retired) return { ok: false, error: 'A new game has started. Please log in again.' };
    const F = this.fighting;
    let r;
    try {
      const c = structuredClone({ world: this.world, ev: F.ev });
      r = this.apply(pid, a ?? {}, c.world);
      if (!r.ok) return r;
      if (c.world.auto) dispatchAll(c.world);
      const again = planEvent(c.world, c.ev);
      if (again.kind !== 'battle' || battleKey(again.battle) !== F.key) {
        const P = this.world.planets[F.B.planet];
        return { ok: false, error: this.pause ? `The game is paused just before the battle at ${P.name}, and that would change the battle. Try again when the game is running.` : `That would change the battle being fought at ${P.name} right now. Try again when it's over.` };
      }
    } catch (e) {
      this.log(`Order during a battle failed: ${e?.stack || e}`);
      return { ok: false, error: 'That has to wait until the battle being fought is over. Try again in a moment.' };
    }
    r = this.apply(pid, a ?? {});
    if (r.ok && this.world.auto) dispatchAll(this.world);
    if (r.ok) {
      F.acted = true;
      this.save(); this.changed();
      if (F.job.out === undefined) this.lookAhead(F.ev, F.plan, F.key); // battles fought ahead follow the new world
    }
    return r;
  }

  apply(pid, a, W = this.world) {
    const nP = W.planets.length, nPl = W.players.length;
    // 2.0: nobody commands fleets; worlds get destinations instead.
    const manual = ['fleet', 'rally', 'rallyAll', 'stop'];
    if (W.auto && manual.includes(a.type)) return { ok: false, error: 'In this version fleets move by themselves: set a destination for a world instead.' };
    // 3.0: admirals lead every world's ships, so worlds have no destinations.
    if (W.admirals && (a.type === 'dest' || a.type === 'destAll')) return { ok: false, error: 'In this version admirals lead the fleets: give an admiral orders instead.' };
    switch (a.type) {
      case 'dest': { // where new fleets from one of your worlds go; to = null: the nearest enemy
        const okId = (x) => Number.isInteger(x) && x >= 0 && x < W.planets.length;
        if (!okId(a.planet) || !(a.to === null || okId(a.to))) return { ok: false, error: 'No such world.' };
        return setDestination(W, pid, a.planet, a.to);
      }
      case 'destAll': { // every world of yours → here (on), or stop sending them here
        if (!Number.isInteger(a.to) || a.to < 0 || a.to >= W.planets.length) return { ok: false, error: 'No such world.' };
        return destinationAll(W, pid, a.to, a.on !== false);
      }
      case 'fleet': {
        const from = index(a.from, nP), to = index(a.to, nP);
        if (from === null || to === null) return { ok: false, error: 'No such world.' };
        if (!a.ships || typeof a.ships !== 'object' || Array.isArray(a.ships)) return { ok: false, error: 'Pick some ships to send.' };
        const ships = {};
        for (const [d, n] of Object.entries(a.ships)) {
          if (!Object.hasOwn(W.designs, d)) return { ok: false, error: 'Unknown ship design.' };
          if (!Number.isInteger(n) || n < 0) return { ok: false, error: 'Ship counts must be whole numbers.' };
          if (n > 0) ships[d] = n;
        }
        return sendFleet(W, pid, from, to, ships, { lanes: a.lanes !== false, avoid: a.avoid !== false });
      }
      case 'rally': { // one world's rally point; to = null clears it
        const okId = (x) => Number.isInteger(x) && x >= 0 && x < W.planets.length;
        if (!okId(a.planet) || !(a.to === null || okId(a.to))) return { ok: false, error: 'No such world.' };
        return setRally(W, pid, a.planet, a.to);
      }
      case 'rallyAll': { // every world of yours with a shipyard → here (on), or stop rallying here
        if (!Number.isInteger(a.to) || a.to < 0 || a.to >= W.planets.length) return { ok: false, error: 'No such world.' };
        return rallyAll(W, pid, a.to, a.on !== false);
      }
      case 'stop': {
        if (!Number.isInteger(a.fleet)) return { ok: false, error: 'No such fleet.' };
        return stopFleet(W, pid, a.fleet);
      }
      case 'build': {
        const planet = index(a.planet, nP);
        if (planet === null) return { ok: false, error: 'No such world.' };
        let design;
        try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; }
        return buildShipyard(W, pid, planet, design, a.count ?? 1); // { count } (owner, 10 Dec 2026), default 1
      }
      case 'defend': {
        const planet = index(a.planet, nP);
        if (planet === null) return { ok: false, error: 'No such world.' };
        let design;
        try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; }
        return buildDefense(W, pid, planet, design, a.count);
      }
      case 'edit': { // 3.0: change a shipyard to another design (replaces selling)
        const planet = index(a.planet, nP);
        if (planet === null || typeof a.yard !== 'string') return { ok: false, error: 'No such shipyard.' };
        let design;
        try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; }
        return editShipyard(W, pid, planet, a.yard, design);
      }
      case 'editall': { // 14 Dec 2026: change every shipyard of one design on a world at once { planet, from, design }
        const planet = index(a.planet, nP);
        if (planet === null || typeof a.from !== 'string') return { ok: false, error: 'No such shipyard.' };
        let design;
        try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; }
        return editShipyards(W, pid, planet, a.from, design);
      }
      case 'admiral': { // 3.0: an admiral's orders { admiral, order: { kind, to } }
        if (typeof a.admiral !== 'string') return { ok: false, error: 'No such admiral.' };
        const o = a.order && typeof a.order === 'object' ? { kind: a.order.kind, to: a.order.to } : {};
        return setAdmiralOrder(W, pid, a.admiral, o);
      }
      case 'renameAdmiral': {
        if (typeof a.admiral !== 'string') return { ok: false, error: 'No such admiral.' };
        return renameAdmiral(W, pid, a.admiral, typeof a.name === 'string' ? a.name.slice(0, 100) : '');
      }
      case 'admiralStance': { // 18 Dec 2026: an admiral's ship's own stance and start position { admiral: id | 'all', stance?, place? }
        if (typeof a.admiral !== 'string') return { ok: false, error: 'No such admiral.' };
        const o = {};
        if (a.stance !== undefined) o.stance = a.stance;
        if (a.place !== undefined) o.place = a.place;
        return setAdmiralStance(W, pid, a.admiral, o);
      }
      case 'flagship': { // 3.0: redesign an admiral's ship; design null = the ready-made one
        if (typeof a.admiral !== 'string') return { ok: false, error: 'No such admiral.' };
        let design = null;
        if (a.design !== null) { try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; } }
        return setFlagship(W, pid, a.admiral, design);
      }
      case 'flagshipDefault': { // 15 Dec 2026: this admiral's ship becomes the player's ship for every admiral reaching his level
        if (typeof a.admiral !== 'string') return { ok: false, error: 'No such admiral.' };
        return setFlagshipDefault(W, pid, a.admiral, a.on === true);
      }
      case 'levelDesign': { // 25 Dec 2026 (Admiral designs): the player's default admiral's ship for a level; design null = none
        let design = null;
        if (a.design !== null) { try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; } }
        return setLevelDesign(W, pid, a.level, design);
      }
      case 'unsell': {
        const planet = index(a.planet, nP);
        if (planet === null || typeof a.yard !== 'string') return { ok: false, error: 'No such shipyard.' };
        return cancelSale(W, pid, planet, a.yard);
      }
      case 'rename': {
        if (typeof a.design !== 'string' || !Object.hasOwn(W.designs, a.design)) return { ok: false, error: 'No such ship design.' };
        return renameDesign(W, pid, a.design, typeof a.name === 'string' ? a.name.slice(0, 100) : '');
      }
      case 'orders': { // fleet stances: a design's stance and start position (owner, 25 Nov 2026)
        if (typeof a.design !== 'string' || !Object.hasOwn(W.designs, a.design)) return { ok: false, error: 'No such ship design.' };
        const o = {};
        if (a.stance !== undefined) o.stance = a.stance;
        if (a.place !== undefined) o.place = a.place;
        return setDesignOrders(W, pid, a.design, o);
      }
      case 'layout': { // arrange defences at a world you hold (owner, 20 Nov 2026)
        const planet = index(a.planet, nP);
        if (planet === null) return { ok: false, error: 'No such world.' };
        return setLayout(W, pid, planet, a.spots);
      }
      case 'blueprint': return saveBlueprint(W, pid, typeof a.name === 'string' ? a.name.slice(0, 100) : '', a.spots);
      case 'unblueprint': return typeof a.id === 'number' ? deleteBlueprint(W, pid, a.id) : { ok: false, error: 'No such blueprint.' };
      case 'renamePlanet': {
        const planet = index(a.planet, nP);
        if (planet === null) return { ok: false, error: 'No such world.' };
        return renamePlanet(W, pid, planet, typeof a.name === 'string' ? a.name.slice(0, 100) : '');
      }
      case 'propose': case 'accept': case 'decline': case 'break': {
        const other = index(a.player, nPl);
        if (other === null || other === pid) return { ok: false, error: 'No such player.' };
        if (a.type === 'propose') return proposeAlliance(W, pid, other, a.level === undefined ? 'ally' : String(a.level)); // 3.0 trade: { level: 'ally' | 'trade' | 'neutral' }
        const fn = { accept: acceptAlliance, decline: declineAlliance, break: breakAlliance }[a.type];
        return fn(W, pid, other);
      }
      case 'drop': { // 3.0 trade: drop alone to a less friendly relation { player, level: 'trade' | 'neutral' | 'war' }
        const other = index(a.player, nPl);
        if (other === null || other === pid) return { ok: false, error: 'No such player.' };
        return dropRelation(W, pid, other, String(a.level));
      }
      case 'vassalAsk': case 'vassalAccept': case 'vassalDecline': { // 25 Dec 2026: vassals; { player, serve } (serve: offer to be theirs); whoever becomes the vassal has to have typed that they understood: { sure: true }
        const other = index(a.player, nPl);
        if (other === null || other === pid) return { ok: false, error: 'No such player.' };
        const serving = a.type === 'vassalAsk' ? a.serve === true : a.type === 'vassalAccept' && !vassalAsk(W, other, pid)?.serve;
        if (serving && a.sure !== true) return { ok: false, error: 'Read the warning and type UNDERSTOOD first.' };
        return a.type === 'vassalAsk' ? askVassal(W, pid, other, a.serve === true) : (a.type === 'vassalAccept' ? acceptVassal : declineVassal)(W, pid, other);
      }
      case 'mbuild': { // 3.0 trade: a merchant shipyard { planet, design }
        const planet = index(a.planet, nP);
        if (planet === null) return { ok: false, error: 'No such world.' };
        let design;
        try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; }
        return buildMerchantYard(W, pid, planet, design, a.count ?? 1);
      }
      case 'medit': { // 10 Dec 2026: change a merchant shipyard to another merchant design { planet, yard, design }
        const planet = index(a.planet, nP);
        if (planet === null || typeof a.yard !== 'string') return { ok: false, error: 'No such merchant shipyard.' };
        let design;
        try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; }
        return editMerchantYard(W, pid, planet, a.yard, design);
      }
      case 'meditall': { // 20 Dec 2026: change every merchant shipyard of one design on a world at once { planet, from, design }
        const planet = index(a.planet, nP);
        if (planet === null || typeof a.from !== 'string') return { ok: false, error: 'No such merchant shipyard.' };
        let design;
        try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; }
        return editMerchantYards(W, pid, planet, a.from, design);
      }
      case 'route': { // 3.0 trade: a world's trade route { planet, stops: [planet ids] | null }. No length cap (19 Dec 2026: was 50, which refused galaxy-sized routes); a route can't visit a world twice, so it is never longer than nP.
        const planet = index(a.planet, nP);
        if (planet === null) return { ok: false, error: 'No such world.' };
        if (a.stops === null) return setRoute(W, pid, planet, null);
        if (!Array.isArray(a.stops) || a.stops.length > nP || !a.stops.every((x) => Number.isInteger(x))) return { ok: false, error: 'No such route.' };
        return setRoute(W, pid, planet, a.stops);
      }
      case 'gift': {
        const other = index(a.player, nPl);
        if (other === null || other === pid) return { ok: false, error: 'No such player.' };
        return giveCredits(W, pid, other, a.amount);
      }
      case 'claim': return claimPlayer(W, pid, typeof a.name === 'string' ? a.name.slice(0, 100) : '', typeof a.color === 'string' ? a.color : '');
      // Auto build (22 Dec 2026, autoBuild.js): the settings only; the buying happens on the game clock.
      case 'autoSet': return setAutoBuild(W, pid, { keep: a.keep, dome: a.dome, vat: a.vat }); // all the player's worlds
      case 'autoWorld': { // one world's own dome / vat setting (null: follow the all-worlds one)
        const planet = index(a.planet, nP);
        if (planet === null) return { ok: false, error: 'No such world.' };
        return setAutoWorld(W, pid, planet, { dome: a.dome, vat: a.vat });
      }
      case 'autoAdd': { // keep building a design here { planet, kind: 'yard' | 'myard' | 'def', design, max }; planet 'all': at every world the player holds
        const all = a.planet === 'all', planet = all ? null : index(a.planet, nP);
        if (planet === null && !all) return { ok: false, error: 'No such world.' };
        let design;
        try { design = decodeDesign(a.design); } catch (e) { return { ok: false, error: e.message }; }
        const r = addAutoRule(W, pid, planet, a.kind, design, a.max);
        return r.ok ? { ok: true, changed: r.changed } : r;
      }
      case 'autoPirate': { const r = setAutoPirate(W, pid, String(a.fleet)); return r.ok ? { ok: true, changed: r.changed } : r; } // keep a pirate fleet at the ships it has now
      case 'autoPirateAgain': return setAutoPirateAgain(W, pid, String(a.fleet), a.on === true); // beaten, it goes back to the same merchants once at full strength
      case 'autoRule': return setAutoRule(W, pid, String(a.id), { max: a.max });
      case 'autoStop': return removeAutoRule(W, pid, String(a.id));
      case 'buy': { // 3.0: housing domes / cloning vats { planet, kind: 'dome' | 'vat', count }
        const planet = index(a.planet, nP);
        if (planet === null) return { ok: false, error: 'No such world.' };
        return buyBuildings(W, pid, planet, a.kind, a.count);
      }
      case 'home': { // 3.0: pick another starting world before building anything { planet }
        const planet = index(a.planet, nP);
        if (planet === null) return { ok: false, error: 'No such world.' };
        return chooseHome(W, pid, planet);
      }
      case 'speciesName': return renameSpecies(W, pid, typeof a.name === 'string' ? a.name.slice(0, 100) : '');
      case 'trait': return typeof a.trait === 'string' ? chooseTrait(W, pid, a.trait.slice(0, 20)) : { ok: false, error: 'No such species trait.' }; // 3.0 species trait (12 Dec 2026), once
      case 'research': // 3.0: pick what to research { tech: key | null (clear "next"), now: true (switch now) | false (after the current one) }
        return a.tech === null || typeof a.tech === 'string' ? chooseResearch(W, pid, a.tech === null ? null : a.tech.slice(0, 20), a.now !== false) : { ok: false, error: 'Unknown research.' };
      // 3.0 governments (owner, 7 Dec 2026)
      case 'government': // { gov: 'commonwealth' | 'purist' | 'liberation' }
        return typeof a.gov === 'string' ? chooseGovernment(W, pid, a.gov.slice(0, 20)) : { ok: false, error: 'No such government.' };
      case 'purge': // Purist Regime { planet, species }
        { const planet = index(a.planet, nP); return planet !== null && typeof a.species === 'string' ? purgeSpecies(W, pid, planet, a.species.slice(0, 20)) : { ok: false, error: 'No such species.' }; }
      case 'exile': { // Purist Regime, send a species away (22 Dec 2026) { planet, species, to: world }
        const planet = index(a.planet, nP), dst = index(a.to, nP);
        return planet !== null && dst !== null && typeof a.species === 'string' ? offerExile(W, pid, planet, a.species.slice(0, 20), dst) : { ok: false, error: 'No such world.' };
      }
      case 'exileAccept': case 'exileDecline': // { id }
        return typeof a.id === 'string' && a.id.length < 40 ? (a.type === 'exileAccept' ? acceptExile : declineExile)(W, pid, a.id) : { ok: false, error: 'That offer is gone.' };
      case 'incite': // Liberation Front { planet }
        { const planet = index(a.planet, nP); return planet !== null ? inciteRebellion(W, pid, planet) : { ok: false, error: 'No such world.' }; }
      // 3.0 piracy (owner, 7 Dec 2026). Fleet and design ids are short strings ('x12', 'd34').
      case 'hire': { // { design, count, fleet: id | null }
        if (typeof a.design !== 'string' || a.design.length > 40) return { ok: false, error: 'No such design.' };
        const fleet = typeof a.fleet === 'string' && a.fleet.length < 40 ? a.fleet : null;
        const r = hirePirates(W, pid, a.design, a.count, fleet);
        return r.ok ? { ok: true, fleet: r.fleet.id, price: r.price } : r;
      }
      case 'pirateOrder': { // { fleet, target: null | { kind: 'merchant', planet } | { kind: 'battle', siege, side } }
        if (typeof a.fleet !== 'string' || a.fleet.length > 40) return { ok: false, error: 'No such fleet.' };
        const t = a.target;
        if (t === null) return setPirateTarget(W, pid, a.fleet, null);
        if (!t || typeof t !== 'object') return { ok: false, error: 'Unknown order.' };
        if (t.kind === 'merchant') { const planet = index(t.planet, nP); return planet === null ? { ok: false, error: 'No such world.' } : setPirateTarget(W, pid, a.fleet, { kind: 'merchant', planet }); }
        if (t.kind === 'battle') {
          const side = index(t.side, nPl);
          if (side === null || !Number.isInteger(t.siege)) return { ok: false, error: 'No such battle.' };
          return setPirateTarget(W, pid, a.fleet, { kind: 'battle', siege: t.siege, side });
        }
        return { ok: false, error: 'Unknown order.' };
      }
      case 'pirateMerge': return typeof a.from === 'string' && typeof a.into === 'string' ? mergePirates(W, pid, a.from, a.into) : { ok: false, error: 'Pick two of your pirate fleets.' };
      case 'pirateRename': return typeof a.fleet === 'string' ? renamePirates(W, pid, a.fleet, typeof a.name === 'string' ? a.name.slice(0, 100) : '') : { ok: false, error: 'No such fleet.' };
      case 'pirateDisband': return typeof a.fleet === 'string' ? disbandPirates(W, pid, a.fleet) : { ok: false, error: 'No such fleet.' };
      default: return { ok: false, error: 'Unknown action.' };
    }
  }

  /** What a client needs. The world is only included when it changed since the client's copy. */
  /**
   * What a client needs. haveWorld: the world layout id it holds (worldSync.mjs; -1 none); haveReplays: how many replay
   * list version it has (rc). The world goes as a delta (`wdelta`, see worldSync.mjs) and the replay list only when it
   * grew (owner, 15 Nov 2026: both were sent whole, the list on every 25 s poll, and egress is billed).
   */
  snapshot(pid, haveWorld, haveReplays = -1) {
    const now = Date.now();
    const s = {
      v: this.version, me: pid,
      gameNow: this.gameNow(now), speed: this.pause ? 0 : this.speed,
      status: this.status, rc: this.replayVer,
    };
    // While the world waits for a battle: how far behind the clock it is (the page says it is catching up) and, in
    // a fast game, where the clock stops until it's over (the page's own clock stops there too).
    const lag = this.behind(now);
    if (lag) { s.behind = lag; this.wasBehind = true; }
    if (this.pause) s.paused = { planet: this.pause.planet, ships: this.pause.ships, at: this.pause.at }; // the page says so (why it crashed is for the admin)
    else if (this.fighting && this.speed > 1) s.limit = this.clockLimit();
    if (haveReplays !== this.replayVer) s.replays = [...this.replays];
    // As before, the world goes only when its version moved on since the client's copy (the page runs
    // the clock forward itself in between); `wv` is then the id of the layout sent.
    if (this.sync.versionOf(haveWorld) !== this.worldVersion) { s.wdelta = this.sync.delta(this.world, this.worldVersion, haveWorld); s.wv = s.wdelta.sid; }
    else s.wv = haveWorld;
    return s;
  }
}

export const gameExists = (dir) => existsSync(join(dir, 'game.json'));
