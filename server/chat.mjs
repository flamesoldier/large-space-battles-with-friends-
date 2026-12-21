// Player chat (owner, 17 Dec 2026): one group chat with everyone, and a private chat between any two players.
//
// Messages are NEVER part of the world: every browser gets the whole world, so a private message in it could be
// read by anyone. They live here and in data/chat.json, and since() only hands a player the conversations they
// are in. Chat doesn't take the game's lock, so it works while a battle is being fought.
//
// A conversation is 'all' or 'a-b' (the two player ids, lowest first). Message ids are times (ms, always rising):
// unlike a plain count, the gaps between them don't tell anyone that other people are talking.

import { readFileSync, existsSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic } from './accounts.mjs';

export const CHAT_MAX_TEXT = 500; // characters in one message
export const CHAT_KEEP = 500; // messages kept in each conversation; the oldest go first
const RATE_N = 10, RATE_MS = 10000; // at most this many messages from one player in this long
const FILE = 'chat.json';

/** A new game starts with no messages: seats change hands, and private messages belong to the old players. */
export const clearChat = (dir) => rmSync(join(dir, FILE), { force: true });

const roomOf = (a, b) => (b === 'all' ? 'all' : a < b ? `${a}-${b}` : `${b}-${a}`);
const has = (room, pid) => room === 'all' || room.split('-').includes(String(pid));
/** One line of plain text: no control characters, and none of the invisible ones that flip text direction. */
const clean = (s) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim();

export class Chat {
  constructor(dir, log = console.warn) {
    this.file = join(dir, FILE); this.log = log;
    this.rooms = {}; // conversation → [{ id, from, text }], oldest first
    this.read = {}; // player → { 'all' or the other player's id: id of the last message they have seen }
    if (existsSync(this.file)) {
      try {
        const d = JSON.parse(readFileSync(this.file, 'utf8'));
        this.rooms = d.rooms || {}; this.read = d.read || {};
      } catch (e) { // never stops the game from starting: put the bad file aside
        log(`Chat: couldn't read ${FILE} (${e.message}); starting with no messages.`);
        try { renameSync(this.file, `${this.file}.bad`); } catch { /* leave it */ }
      }
    }
    this.lastId = 0;
    for (const list of Object.values(this.rooms)) if (list.length) this.lastId = Math.max(this.lastId, list[list.length - 1].id);
    this.boot = Date.now();
    this.vers = new Map(); // player → changes whenever there is something new for them
    this.sent = new Map(); // player → times of their latest messages
    this.timer = 0; this.retired = false;
  }

  version(pid) { return this.vers.get(pid) ?? this.boot; }
  touch(pid) { this.vers.set(pid, Math.max(Date.now(), this.version(pid) + 1)); }

  save() { this.timer ||= setTimeout(() => this.flush(), 300); }
  flush() {
    clearTimeout(this.timer); this.timer = 0;
    if (this.retired) return;
    try { writeJsonAtomic(this.file, { rooms: this.rooms, read: this.read }); } catch (e) { this.log(`Chat: couldn't save (${e.message}).`); }
  }
  /** The game was replaced: never write again. */
  retire() { this.retired = true; clearTimeout(this.timer); }

  /** Send a message from `pid` (from the session) to 'all' or a player id. Returns { ok, message, players: who has news } or { ok: false, error }. */
  send(world, pid, to, raw) {
    const P = world.players, no = (error) => ({ ok: false, error });
    if (P[pid].claimed === false) return no('Pick your name and colour first.');
    if (to !== 'all') {
      if (!Number.isInteger(to) || !P[to] || to === pid) return no('No such player.');
      if (P[to].bot) return no(`${P[to].name} is a bot: it can't read messages.`);
      if (P[to].claimed === false) return no('Nobody has joined in that seat yet.');
    }
    if (typeof raw !== 'string') return no('Type a message first.');
    const text = clean(raw);
    if (!text) return no('Type a message first.');
    if (text.length > CHAT_MAX_TEXT) return no(`That message is too long: at most ${CHAT_MAX_TEXT} characters.`);
    const now = Date.now(), recent = (this.sent.get(pid) || []).filter((t) => now - t < RATE_MS);
    if (recent.length >= RATE_N) return no('You\'re sending messages very fast. Wait a few seconds.');
    recent.push(now); this.sent.set(pid, recent);

    const room = roomOf(pid, to), list = (this.rooms[room] ||= []);
    const m = { id: this.lastId = Math.max(now, this.lastId + 1), from: pid, text };
    list.push(m);
    if (list.length > CHAT_KEEP) list.splice(0, list.length - CHAT_KEEP);
    (this.read[pid] ||= {})[to] = m.id; // you have seen what you answer
    const players = to === 'all' ? P.map((p) => p.id) : [pid, to];
    for (const p of players) this.touch(p);
    this.save();
    return { ok: true, message: { ...m, to }, players };
  }

  /**
   * A credit gift (owner, 21 Dec 2026: "add when a player gives you money in the chat between 2 players"): a line in the
   * private chat of the two of them, from the giver, marked `gift` (the page draws it as a note, not as typed text). Made
   * by the server after the gift went through, so nobody can fake one. Nothing if either can't read messages (a bot, an
   * empty seat). Returns who has news.
   */
  gift(world, from, to, amount) {
    const P = world.players;
    if (!P[from] || !P[to] || from === to || P[from].bot || P[to].bot || P[from].claimed === false || P[to].claimed === false) return [];
    const room = roomOf(from, to), list = (this.rooms[room] ||= []);
    const m = { id: this.lastId = Math.max(Date.now(), this.lastId + 1), from, text: `Sent ${amount.toLocaleString('en-US')} cr`, gift: amount };
    list.push(m);
    if (list.length > CHAT_KEEP) list.splice(0, list.length - CHAT_KEEP);
    (this.read[from] ||= {})[to] = m.id; // the giver knows
    this.touch(from); this.touch(to); this.save();
    return [from, to];
  }

  /** `pid` has seen the conversation with `to` up to message `id`. Returns whether that was news. */
  markRead(pid, to, id) {
    if (!Number.isFinite(id) || (to !== 'all' && !Number.isInteger(to))) return false;
    const list = this.rooms[roomOf(pid, to)], r = (this.read[pid] ||= {});
    if (!list?.length) return false;
    const upTo = Math.min(id, list[list.length - 1].id);
    if (upTo <= (r[to] || 0)) return false;
    r[to] = upTo;
    this.touch(pid); this.save();
    return true;
  }

  /** What `pid` doesn't have yet: the messages after `last` in their own conversations, and what they have read. */
  since(pid, last) {
    const messages = [];
    for (const [room, list] of Object.entries(this.rooms)) {
      if (!has(room, pid)) continue;
      const peer = room === 'all' ? 'all' : Number(room.split('-').find((x) => x !== String(pid)));
      for (const m of list) if (m.id > last) messages.push({ ...m, to: room === 'all' ? 'all' : m.from === pid ? peer : pid });
    }
    messages.sort((a, b) => a.id - b.id);
    return { v: this.version(pid), messages, read: this.read[pid] || {} };
  }
}
