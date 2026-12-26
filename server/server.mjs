// The game's web server: serves the game page, logs players in with their password, and takes
// their actions. Plain Node, no dependencies.
//
//   npm run build && LSB_ADMIN_PASSWORD="something long" npm start      (http://localhost:8080)
//   then open /admin to make the game and get every player's password,
//   or use the command line: npm run admin -- new-game --players "Ann,Ben,Cat,Dan"
//
// Settings (environment):
//   PORT (8080), HOST (0.0.0.0)
//   LSB_DATA            data folder (default: the Railway volume if there is one, else ./data)
//   LSB_ADMIN_PASSWORD  turns on the /admin page (at least 10 characters)
//   LSB_SPEED           game speed (1 = real time)
//   LSB_TRUST_PROXY=1   behind a proxy that does HTTPS (Caddy, nginx; automatic on Railway): the
//                       session cookie is marked Secure and the client address comes from X-Forwarded-For
//
// Security model, for a game among friends: the password is the identity. A session cookie
// (random 256-bit token, HttpOnly, SameSite=Strict) carries it afterwards; the server takes the
// player from the session for every action, never from the request. Logins are rate limited per
// address. Run it behind HTTPS, or passwords cross the network in the clear.

import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync, unlinkSync, statSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomBytes, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { Accounts, sha256, writeJsonAtomic } from './accounts.mjs';
import { Game, gameExists } from './game.mjs';
import { Library, clearLibrary } from './library.mjs';
import { Chat, clearChat } from './chat.mjs';
import { makeNewGame } from './setup.mjs';
import { makeBot, addLane, addLatePlayer, incomeOf, setSpeciesPortrait, MAX_SEATS, LATE_REACH, LATE_CLEARANCE, LATE_LANE_GAP } from '../src/world/world.js';
import { STARTING_CREDITS } from '../src/shared/economy.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const env = process.env;
const ON_RAILWAY = !!(env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_PROJECT_ID);
const DATA = resolve(env.LSB_DATA || env.RAILWAY_VOLUME_MOUNT_PATH || join(ROOT, 'data'));
const PORT = Number(env.PORT || 8080), HOST = env.HOST || '0.0.0.0';
const SPEED = Math.max(0, Number(env.LSB_SPEED || 1));
const TRUST_PROXY = env.LSB_TRUST_PROXY === '1' || (ON_RAILWAY && env.LSB_TRUST_PROXY !== '0');
const ADMIN_PW = String(env.LSB_ADMIN_PASSWORD || '').trim();
const ADMIN_ON = ADMIN_PW.length >= 10;
const PAGE_FILE = join(ROOT, 'dist', 'play.html');
const ADMIN_FILE = join(ROOT, 'server', 'admin.html');
const WATCH_FILE = join(ROOT, 'dist', 'watch.html');

const SESSION_DAYS = 30, ADMIN_SESSION_HOURS = 12;
const LOGIN_WINDOW_MS = 15 * 60 * 1000, LOGIN_MAX_FAILS = 8;
const MAX_BODY = 4 * 1024 * 1024; // a giant ship design is under 1 MB of base64
const POLL_MS = 25000;

if (!existsSync(PAGE_FILE)) {
  console.error(`${PAGE_FILE} is missing. Run: npm run build`);
  process.exit(1);
}
mkdirSync(DATA, { recursive: true });
if (ADMIN_PW && !ADMIN_ON) console.warn('LSB_ADMIN_PASSWORD is too short (10 characters or more), so the admin page is off.');

// The game can be missing (a fresh install): the site still runs, and /admin makes one.
let game = gameExists(DATA) ? new Game({ dir: DATA, speed: SPEED }) : null;
const accounts = new Accounts(join(DATA, 'accounts.json'));
let library = new Library(DATA); // players' saved designs: theirs alone, never in the world (library.mjs)
let chat = new Chat(DATA); // players' messages: never in the world, which every browser gets whole (chat.mjs)
if (!game) console.warn(`No game yet in ${DATA}. ${ADMIN_ON ? 'Open /admin to make one.' : 'Set LSB_ADMIN_PASSWORD and open /admin, or run: npm run admin -- new-game --players "Ann,Ben"'}`);

// ------------------------------------------------------------------ sessions
// Stored as sha256(token) → { player, gen, expires } (players) or { admin, key, expires }, so the
// file alone can't be used to log in.
const SESS_FILE = join(DATA, 'sessions.json');
let sessions = existsSync(SESS_FILE) ? JSON.parse(readFileSync(SESS_FILE, 'utf8')) : {};
let sessTimer = 0;
const saveSessions = () => { clearTimeout(sessTimer); sessTimer = setTimeout(() => writeJsonAtomic(SESS_FILE, sessions), 200); };
const adminKey = () => sha256(`admin:${ADMIN_PW}`).slice(0, 16); // changing the admin password ends admin sessions

function newSession(record) {
  const token = randomBytes(32).toString('base64url');
  sessions[sha256(token)] = record;
  saveSessions();
  return token;
}
/** The player id for this request's session, or null. */
function sessionPlayer(req) {
  const token = cookies(req).lsb_session;
  if (!token || !game) return null;
  const key = sha256(token), s = sessions[key];
  if (!s || s.admin) return null;
  const acc = accounts.get(s.player);
  // Expired, or the password was reset since this session was made.
  if (s.expires < Date.now() || !acc || acc.gen !== s.gen || !game.world.players[s.player] || game.world.players[s.player].bot) { delete sessions[key]; saveSessions(); return null; }
  return s.player;
}
function isAdmin(req) {
  const token = cookies(req).lsb_admin;
  if (!token || !ADMIN_ON) return false;
  const key = sha256(token), s = sessions[key];
  if (!s || !s.admin) return false;
  if (s.expires < Date.now() || s.key !== adminKey()) { delete sessions[key]; saveSessions(); return false; }
  return true;
}
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const k = part.indexOf('=');
    if (k > 0) { try { out[part.slice(0, k).trim()] = decodeURIComponent(part.slice(k + 1).trim()); } catch { /* ignore bad cookies */ } }
  }
  return out;
}
const isHttps = (req) => TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
const cookie = (req, name, token, maxAge) => `${name}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;

// ------------------------------------------------------------------ login rate limit
// Shared by player and admin logins. Behind a proxy the client is the first X-Forwarded-For
// entry: Caddy and Railway's edge both replace whatever the client sent there.
const fails = new Map(); // address → [times]
const clientIp = (req) => (TRUST_PROXY && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress) || '?';
function recentFails(ip) {
  const now = Date.now(), list = (fails.get(ip) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
  if (list.length) fails.set(ip, list); else fails.delete(ip);
  return list;
}
setInterval(() => { for (const ip of fails.keys()) recentFails(ip); }, 60000).unref();
const stamp = () => `[${new Date().toISOString()}]`;

/** Runs a password check with the rate limit. check() returns a truthy match or null. Returns { hit } or { blocked: response sent }. */
function limited(req, res, label, check) {
  const ip = clientIp(req), recent = recentFails(ip);
  if (recent.length >= LOGIN_MAX_FAILS) {
    const wait = Math.ceil((recent[0] + LOGIN_WINDOW_MS - Date.now()) / 1000);
    fail(req, res, 429, `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} min.`, { 'Retry-After': String(wait) });
    return null;
  }
  const hit = check();
  if (!hit) {
    recent.push(Date.now()); fails.set(ip, recent);
    console.log(`${stamp()} Failed ${label} login from ${ip} (${recent.length}/${LOGIN_MAX_FAILS})`);
    return { hit: null };
  }
  fails.delete(ip);
  return { hit, ip };
}

// ------------------------------------------------------------------ responses
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "frame-ancestors 'self'",
};
// Bytes sent since the server started, by kind (owner, 15 Nov 2026: Railway bills egress; shown on /admin).
const TRAFFIC = { since: Date.now(), bytes: { pages: 0, updates: 0, actions: 0, replays: 0, other: 0 }, count: { pages: 0, updates: 0, actions: 0, replays: 0, other: 0 } };
function trafficKind(url) {
  if (url.startsWith('/api/state')) return 'updates';
  if (url.startsWith('/api/act')) return 'actions';
  if (url.startsWith('/api/replay/') || url.startsWith('/api/watch/')) return 'replays';
  if (url.startsWith('/api/')) return 'other';
  return 'pages';
}
function send(req, res, status, body, headers = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const h = { ...SECURITY_HEADERS, 'Cache-Control': 'no-store', ...headers };
  h['Content-Type'] ??= 'application/json; charset=utf-8';
  if (buf.length > 1024 && !h['Content-Encoding'] && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { buf = gzipSync(buf, { level: 5 }); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
  h['Content-Length'] = buf.length;
  const kind = trafficKind(req.url || '');
  TRAFFIC.bytes[kind] += buf.length + 400; // + roughly the headers
  TRAFFIC.count[kind]++;
  res.writeHead(status, h);
  res.end(buf);
}
/** Unzipped size of a stored replay (gzip's last 4 bytes), so the page can show download progress (3 Dec 2026). */
const rawSize = (gz) => String(gz.length >= 4 ? gz.readUInt32LE(gz.length - 4) : 0);
const fail = (req, res, status, error, headers) => send(req, res, status, { ok: false, error }, headers);

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return reject(Object.assign(new Error('Expected JSON.'), { status: 415 }));
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Request too large.'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('Bad JSON.'), { status: 400 })); } });
    req.on('error', reject);
  });
}

/** POSTs must come from our own page: JSON (no plain cross-site form can send it) and, if the browser says where from, from this host. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

// Pages are re-read after `npm run build` without restarting.
const pages = new Map();
function pageFile(file) {
  let m = 0;
  try { m = statSync(file).mtimeMs; } catch { /* missing */ }
  const c = pages.get(file);
  if (c && c.m === m) return c.gz;
  const raw = readFileSync(file);
  const gz = gzipSync(raw, { level: 9 });
  const b = /<meta name="lsb-build" content="([0-9a-f]+)">/.exec(raw.subarray(0, 2000).toString('utf8'));
  pages.set(file, { m, gz, build: b ? b[1] : null, etag: `"${createHash('sha1').update(gz).digest('base64url').slice(0, 16)}"` });
  return gz;
}
/** Build id of the game page being served now (null for a page built before build ids). */
function currentBuild() {
  try { pageFile(PAGE_FILE); } catch { return null; }
  return pages.get(PAGE_FILE)?.build ?? null;
}
const OUTDATED = 'The game has been updated while you were playing. Refresh the page to keep playing (that order wasn\'t sent).';
// Browsers keep the page and ask each time whether it changed (no-cache + ETag): an unchanged page
// costs a few hundred bytes instead of ~330 KB (owner, 15 Nov 2026, egress is billed).
const html = (req, res, file) => {
  const gz = pageFile(file), etag = pages.get(file).etag;
  if (req.headers['if-none-match'] === etag) return send(req, res, 304, Buffer.alloc(0), { 'Content-Type': 'text/html; charset=utf-8', ETag: etag, 'Cache-Control': 'no-cache' });
  return send(req, res, 200, gz, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-cache', ETag: etag });
};

// ------------------------------------------------------------------ replay share links
// Owner, 26 Nov 2026 ("send each other replays… it doesn't open on my phone"): the Share button gives
// /watch/<battle>/<key>, which anyone can open with no login. The key is an HMAC of the game's seed and
// the battle id with a secret kept on the volume, so links can't be guessed from battle numbers, and a
// new game (new seed, battle ids start again) never plays an old link's id as a different battle.
const SHARE_SECRET = (() => {
  const f = join(DATA, 'share.key');
  try { const k = readFileSync(f); if (k.length >= 32) return k; } catch { /* make one */ }
  const k = randomBytes(32);
  mkdirSync(DATA, { recursive: true });
  writeFileSync(f, k, { mode: 0o600 });
  return k;
})();
const shareKey = (g, id) => createHmac('sha256', SHARE_SECRET).update(`${g.world.seed}:${id}`).digest('base64url').slice(0, 16);
function shareOk(g, id, key) {
  if (!/^b\d{1,12}$/.test(id) || typeof key !== 'string' || key.length !== 16) return false;
  const a = Buffer.from(shareKey(g, id)), b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}
/** The battle's title and story from the galaxy log, for link previews (Messenger, WhatsApp…). */
function shareInfo(g, id) {
  const W = g.world, e = W.log.find((x) => x.battle?.id === id);
  const P = e ? W.planets[e.planet] : null, B = e?.battle;
  const colorOf = (p) => (p === null || p === undefined || !W.players[p] ? null : W.players[p].color);
  return {
    title: P ? `Battle at ${P.name}` : 'Battle replay',
    text: e?.text ? e.text.replace(/\s*Bounty \(.*$/, '').slice(0, 280) : 'A battle from Large Space Battles with Friends.',
    sideColors: B ? [colorOf(B.attacker), colorOf(B.defender)] : null,
  };
}
const attr = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function watchHtml(req, res, id, key) {
  let page;
  try { page = readFileSync(WATCH_FILE, 'utf8'); } catch { return fail(req, res, 500, 'The replay page is missing. Run npm run build.'); }
  const g = game, ok = g && shareOk(g, id, key), info = ok ? shareInfo(g, id) : null;
  const og = info ? `<title>${attr(info.title)}</title><meta property="og:title" content="${attr(info.title)}"><meta property="og:description" content="${attr(info.text)}"><meta property="og:type" content="video.other"><meta name="description" content="${attr(info.text)}">`
    : '<title>Battle replay</title>';
  return send(req, res, 200, page.replace('<!--LSB-OG-->', () => og), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
}

// ------------------------------------------------------------------ species portraits
// Owner, 7 Dec 2026 ("upload a picture for what the alien looks like that other players could see or would that risk
// getting viruses on our server?"; chose safe uploads + an admin remove). The page shrinks the picture to at most
// PORTRAIT_MAX_PX a side and re-saves it as WebP/JPEG/PNG before sending; the server then only keeps a file that IS a
// PNG, JPEG or WebP (checked from its own bytes, not what the browser says), at most PORTRAIT_MAX_BYTES, at most
// PORTRAIT_MAX_PX a side. SVG and everything else is refused (SVG can carry scripts). It is only ever served back as
// that image type with nosniff and a "run nothing" content security policy, from a name the server makes itself, and
// nothing on the server opens or runs it. One file per player per game; the old one is deleted.
const PORTRAIT_MAX_BYTES = 64 * 1024, PORTRAIT_MAX_PX = 512;
const PORTRAIT_DIR = join(DATA, 'portraits');
const PORTRAIT_TYPE = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const lastUpload = new Map(); // player → time, at most one upload every 3 s
/** The picture's kind and size from its bytes, or null if it isn't a PNG, JPEG or WebP we can read. */
function sniffImage(b) {
  if (b.length < 30) return null;
  if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a && b.toString('latin1', 12, 16) === 'IHDR') return { ext: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const c = b.toString('latin1', 12, 16);
    if (c === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { ext: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (c === 'VP8L' && b[20] === 0x2f) { const v = b.readUInt32LE(21); return { ext: 'webp', w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
    if (c === 'VP8X') return { ext: 'webp', w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1], len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { ext: 'jpg', w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  return null;
}
const portraitFile = (W, pid, img) => join(PORTRAIT_DIR, `${W.seed}-p${pid}-${img}`);
function dropPortrait(W, pid) {
  const img = W.species?.[`p${pid}`]?.img;
  if (img && !img.startsWith('data:')) { try { unlinkSync(portraitFile(W, pid, img)); } catch { /* already gone */ } }
}
async function uploadPortrait(req, res, pid, body) {
  const g = game;
  if (!g.world.species) return fail(req, res, 400, 'This galaxy has no species (it was started before version 3).');
  if (Date.now() - (lastUpload.get(pid) || 0) < 3000) return fail(req, res, 429, 'Wait a few seconds before sending another picture.');
  if (typeof body.data === 'string' && body.data.length > PORTRAIT_MAX_BYTES * 1.4) return fail(req, res, 413, `That picture is too big: at most ${PORTRAIT_MAX_BYTES / 1024} KB.`);
  const data = typeof body.data === 'string' ? Buffer.from(body.data, 'base64') : null;
  if (!data || !data.length) return fail(req, res, 400, 'No picture was sent.');
  if (data.length > PORTRAIT_MAX_BYTES) return fail(req, res, 413, `That picture is too big (${Math.round(data.length / 1024)} KB): at most ${PORTRAIT_MAX_BYTES / 1024} KB.`);
  const kind = sniffImage(data);
  if (!kind) return fail(req, res, 415, 'Only PNG, JPEG or WebP pictures can be used.');
  if (!(kind.w >= 1 && kind.h >= 1 && kind.w <= PORTRAIT_MAX_PX && kind.h <= PORTRAIT_MAX_PX)) return fail(req, res, 400, `Pictures can be at most ${PORTRAIT_MAX_PX}×${PORTRAIT_MAX_PX}.`);
  lastUpload.set(pid, Date.now());
  const img = `${createHash('sha1').update(data).digest('hex').slice(0, 12)}.${kind.ext}`;
  const r = await g.locked(async () => {
    await g.catchUp();
    mkdirSync(PORTRAIT_DIR, { recursive: true });
    writeFileSync(portraitFile(g.world, pid, img), data);
    const old = g.world.species[`p${pid}`]?.img;
    if (old !== img) dropPortrait(g.world, pid);
    const r = setSpeciesPortrait(g.world, pid, img);
    if (r.ok) { g.save(); g.changed(); }
    return r;
  });
  if (!r.ok) return fail(req, res, 400, r.error);
  console.log(`${stamp()} ${g.world.players[pid].name} uploaded a species portrait (${data.length} bytes, ${kind.ext} ${kind.w}×${kind.h})`);
  return send(req, res, 200, { ok: true, img });
}

// ------------------------------------------------------------------ admin
function adminState() {
  if (!game) return { ok: true, game: null };
  const W = game.world;
  return {
    ok: true,
    game: {
      seed: W.seed, worlds: W.planets.length, day: Math.floor(game.gameNow() / 864e5) + 1, speed: game.speed, clock: game.gameNow(),
      winner: W.winner, replays: game.replays.size, traffic: TRAFFIC,
      disk: { ...game.disk(), replayBytes: [...game.replayBytes.values()].reduce((a, b) => a + b, 0), replayCap: game.replayCap, saveError: game.saveError },
      map: { radius: W.radius, reach: LATE_REACH, clearance: LATE_CLEARANCE, laneGap: LATE_LANE_GAP, planets: W.planets.map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, owner: p.owner ?? null, home: p.home >= 0, ...(p.late ? { late: true } : {}) })), lanes: W.lanes },
      maxSeats: MAX_SEATS, startCredits: STARTING_CREDITS,
      balance: { ...game.balanceInfo },
      ahead: { ...game.ahead },
      pause: game.pause && { ...game.pause, name: W.planets[game.pause.planet]?.name },
      players: W.players.map((p) => ({ id: p.id, name: p.name, color: p.color, team: p.team, eliminated: p.eliminated, bot: !!p.bot, joined: p.claimed !== false, password: !!accounts.get(p.id), worlds: W.planets.filter((x) => x.owner === p.id).length, income: Math.round(incomeOf(W, p.id)), credits: Math.floor(p.credits),
        ...(W.species?.[`p${p.id}`] ? { species: W.species[`p${p.id}`].name, portrait: W.species[`p${p.id}`].img || null } : {}) })),
    },
  };
}

/** Swap in a brand-new game while the server runs: wait for anything in progress, then replace it. */
async function replaceGame(opts) {
  let old = game;
  if (old) {
    old.stopped = true;
    await old.locked(() => {}); // let a battle or action in progress finish
    old.retired = true;
    old.dropAhead();
  }
  let made;
  try { made = makeNewGame(DATA, opts); } catch (e) { if (old) { old.retired = false; old.stopped = false; } throw e; }
  chat.retire();
  clearChat(DATA); // anything the old game's chat wrote meanwhile
  chat = new Chat(DATA);
  clearLibrary(DATA); library = new Library(DATA); // seats change hands; each browser hands its own copy in again
  game = new Game({ dir: DATA, speed: SPEED });
  // Everyone's player sessions belonged to the old game; admin sessions stay.
  for (const [k, s] of Object.entries(sessions)) if (!s.admin) delete sessions[k];
  saveSessions();
  if (old) for (const w of [...old.watchers]) w(); // answer waiting clients (they'll be told to log in again)
  console.log(`${stamp()} New game: ${made.world.players.length} players, ${made.world.planets.length} worlds, seed ${made.world.seed}`);
  return made;
}

async function handleAdmin(req, res, path, body) {
  if (!ADMIN_ON) return fail(req, res, 403, 'The admin page is off. Set LSB_ADMIN_PASSWORD (10+ characters) on the server and restart it.');
  if (path === '/api/admin/login') {
    const pw = typeof body.password === 'string' ? body.password.trim() : '';
    const r = limited(req, res, 'admin', () => timingSafeEqual(Buffer.from(sha256(pw), 'hex'), Buffer.from(sha256(ADMIN_PW), 'hex')));
    if (!r) return;
    if (!r.hit) return fail(req, res, 401, 'Wrong admin password.');
    console.log(`${stamp()} Admin logged in from ${r.ip}`);
    const token = newSession({ admin: true, key: adminKey(), expires: Date.now() + ADMIN_SESSION_HOURS * 3600e3 });
    return send(req, res, 200, adminState(), { 'Set-Cookie': cookie(req, 'lsb_admin', token, ADMIN_SESSION_HOURS * 3600) });
  }
  if (path === '/api/admin/logout') {
    const token = cookies(req).lsb_admin;
    if (token) { delete sessions[sha256(token)]; saveSessions(); }
    return send(req, res, 200, { ok: true }, { 'Set-Cookie': cookie(req, 'lsb_admin', '', 0) });
  }
  if (!isAdmin(req)) return fail(req, res, 401, 'Please log in as admin.');
  if (path === '/api/admin/state') return send(req, res, 200, adminState());
  if (path === '/api/admin/balance') {
    // Owner, 3 Dec 2026: everything recorded for balancing, as one file to download (src/world/balance.js).
    if (!game) return fail(req, res, 400, 'There is no game yet.');
    let text;
    try { text = await game.balanceExport(); } catch (e) { return fail(req, res, 500, `Couldn't prepare the balance data: ${e?.message || e}`); }
    const day = new Date().toISOString().slice(0, 10);
    console.log(`${stamp()} Admin downloaded the balance data (${(text.length / 1e6).toFixed(1)} MB)`);
    return send(req, res, 200, text, { 'Content-Disposition': `attachment; filename="balance-data-${day}.json"` });
  }
  if (path === '/api/admin/new-game') {
    if (game && body.replace !== true) return fail(req, res, 409, 'There is already a game. Tick the box to replace it.');
    let made;
    if (body.players !== undefined && !Array.isArray(body.players)) return fail(req, res, 400, 'Bad player list.');
    try { made = await replaceGame({ count: body.count, names: body.players, teams: Array.isArray(body.teams) ? body.teams : [], seed: body.seed, worlds: body.worlds, bots: body.bots }); } catch (e) { return fail(req, res, 400, e.message); }
    return send(req, res, 200, { ...adminState(), passwords: made.passwords.map(([id, pw]) => ({ id, name: made.world.players[id].name, open: made.world.players[id].claimed === false, password: pw })) });
  }
  if (path === '/api/admin/speed') {
    if (!game) return fail(req, res, 400, 'There is no game yet.');
    const s = body.speed;
    if (!Number.isFinite(s) || s < 0 || s > 100000) return fail(req, res, 400, 'Bad speed.');
    game.setSpeed(s);
    console.log(`${stamp()} Admin set the game speed to ${s}×`);
    return send(req, res, 200, adminState());
  }
  if (path === '/api/admin/retry-battle') {
    // Owner, 26 Dec 2026: the game pauses at a battle that crashes the server (battleGuard.mjs); one more go.
    if (!game) return fail(req, res, 400, 'There is no game yet.');
    if (!(await game.retryBattle())) return fail(req, res, 400, 'The game isn\'t paused.');
    console.log(`${stamp()} Admin: trying the battle that paused the game again`);
    return send(req, res, 200, adminState());
  }
  if (path === '/api/admin/jump') {
    if (!game) return fail(req, res, 400, 'There is no game yet.');
    if (game.pause) return fail(req, res, 400, 'The game is paused at a battle that crashed. Try the battle again first.');
    const h = body.hours;
    if (!Number.isFinite(h) || h <= 0 || h > 24 * 14) return fail(req, res, 400, 'Jump between a minute and 14 days.');
    await game.jump(h * 3600e3);
    console.log(`${stamp()} Admin jumped the game ${h} h ahead`);
    return send(req, res, 200, adminState());
  }
  if (path === '/api/admin/make-bot') {
    if (!game) return fail(req, res, 400, 'There is no game yet.');
    const r = await game.locked(async () => {
      await game.catchUp();
      const r = makeBot(game.world, body.player);
      if (r.ok) { game.save(); game.changed(); }
      return r;
    });
    if (!r.ok) return fail(req, res, 400, r.error);
    accounts.remove(body.player); // nobody logs in as a bot (their sessions end with the password)
    console.log(`${stamp()} Admin made ${game.world.players[body.player].name} a bot`);
    return send(req, res, 200, adminState());
  }
  if (path === '/api/admin/add-lane') {
    if (!game) return fail(req, res, 400, 'There is no game yet.');
    const r = await game.locked(async () => {
      await game.catchUp();
      const r = addLane(game.world, body.a, body.b);
      if (r.ok) { game.save(); game.changed(); }
      return r;
    });
    if (!r.ok) return fail(req, res, 400, r.error);
    console.log(`${stamp()} Admin added a hyperlane: ${game.world.planets[body.a].name} <-> ${game.world.planets[body.b].name}`);
    return send(req, res, 200, adminState());
  }
  if (path === '/api/admin/add-player') {
    // Owner, 26 Nov 2026: a friend joins the running game late, on a new home world with no hyperlanes.
    if (!game) return fail(req, res, 400, 'There is no game yet.');
    const r = await game.locked(async () => {
      await game.catchUp();
      const r = addLatePlayer(game.world, { x: body.x, y: body.y, credits: body.credits });
      if (r.ok) { game.save(); game.changed(); }
      return r;
    });
    if (!r.ok) return fail(req, res, 400, r.error);
    const p = game.world.players[r.player];
    const pw = accounts.setPassword(p.id);
    console.log(`${stamp()} Admin added a late player: ${p.name} at ${game.world.planets[r.planet].name}, ${p.credits} cr`);
    return send(req, res, 200, { ...adminState(), added: { player: p.id, planet: game.world.planets[r.planet].name }, passwords: [{ id: p.id, name: p.name, open: true, password: pw }] });
  }
  if (path === '/api/admin/remove-portrait') {
    // 3.0: the admin takes down a species picture (owner chose uploads with an admin remove button).
    if (!game) return fail(req, res, 400, 'There is no game yet.');
    const p = game.world.players[body.player];
    if (!Number.isInteger(body.player) || !p || !game.world.species?.[`p${p.id}`]) return fail(req, res, 400, 'No such player.');
    await game.locked(async () => {
      await game.catchUp();
      dropPortrait(game.world, p.id);
      setSpeciesPortrait(game.world, p.id, null);
      game.save(); game.changed();
    });
    console.log(`${stamp()} Admin removed ${p.name}'s species portrait`);
    return send(req, res, 200, adminState());
  }
  if (path === '/api/admin/reset-password') {
    if (!game) return fail(req, res, 400, 'There is no game yet.');
    const p = game.world.players[body.player];
    if (!Number.isInteger(body.player) || !p) return fail(req, res, 400, 'No such player.');
    if (p.bot) return fail(req, res, 400, `${p.name} is a bot: nobody logs in as it.`);
    const pw = accounts.setPassword(p.id);
    console.log(`${stamp()} Admin reset ${p.name}'s password`);
    return send(req, res, 200, { ...adminState(), passwords: [{ id: p.id, name: p.name, open: p.claimed === false, password: pw }] });
  }
  return fail(req, res, 404, 'Not found.');
}

// ------------------------------------------------------------------ routes
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const path = url.pathname;

  if (req.method === 'GET' && (path === '/' || path === '/index.html')) return html(req, res, PAGE_FILE);
  if (req.method === 'GET' && (path === '/admin' || path === '/admin/')) return html(req, res, ADMIN_FILE);
  if (req.method === 'GET' && path === '/healthz') return send(req, res, 200, { ok: true });
  const wm = req.method === 'GET' && path.match(/^\/watch\/(b\d{1,12})\/([A-Za-z0-9_-]{1,40})\/?$/);
  if (wm) return watchHtml(req, res, wm[1], wm[2]);
  if (!path.startsWith('/api/')) return fail(req, res, 404, 'Not found.');

  if (req.method === 'POST' || (req.method === 'GET' && (path === '/api/admin/state' || path === '/api/admin/balance'))) {
    if (req.method === 'POST' && !sameOrigin(req)) return fail(req, res, 403, 'Wrong origin.');
    let body = {};
    if (req.method === 'POST') { try { body = await readJson(req); } catch (e) { return fail(req, res, e.status || 400, e.message); } }
    if (path.startsWith('/api/admin/')) return handleAdmin(req, res, path, body);

    if (path === '/api/login') {
      if (!game) return fail(req, res, 503, 'The game hasn\'t been set up yet. Ask the organiser.');
      const g = game;
      const r = limited(req, res, 'player', () => {
        const acc = typeof body.password === 'string' && body.password.length <= 200 ? accounts.find(body.password) : null;
        return acc && g.world.players[acc.id] ? acc : null;
      });
      if (!r) return;
      if (!r.hit) return fail(req, res, 401, 'That password doesn\'t match any player.');
      const acc = r.hit, name = g.world.players[acc.id].name;
      const token = newSession({ player: acc.id, gen: acc.gen, expires: Date.now() + SESSION_DAYS * 864e5 });
      console.log(`${stamp()} ${name} logged in from ${r.ip}`);
      return send(req, res, 200, { ok: true, player: acc.id, name }, { 'Set-Cookie': cookie(req, 'lsb_session', token, SESSION_DAYS * 86400) });
    }
    if (path === '/api/logout') {
      const token = cookies(req).lsb_session;
      if (token) { delete sessions[sha256(token)]; saveSessions(); }
      return send(req, res, 200, { ok: true }, { 'Set-Cookie': cookie(req, 'lsb_session', '', 0) });
    }
    if (path === '/api/portrait') {
      const pid = sessionPlayer(req);
      if (pid === null) return fail(req, res, 401, 'Please log in again.');
      return uploadPortrait(req, res, pid, body);
    }
    // Saved designs (owner, 26 Dec 2026): { design } to keep, { name } to delete. Whose they are is the session's player.
    if (path === '/api/library/put' || path === '/api/library/delete') {
      const pid = sessionPlayer(req);
      if (pid === null) return fail(req, res, 401, 'Please log in again.');
      const r = path === '/api/library/put' ? await library.put(pid, body.design) : library.remove(pid, body.name);
      return r.ok ? send(req, res, 200, r) : fail(req, res, 400, r.error);
    }
    // Chat (owner, 17 Dec 2026): { to: 'all' or a player id, text }. Who it's from is the session's player. Only the people in the conversation are woken.
    if (path === '/api/chat' || path === '/api/chat/read') {
      const pid = sessionPlayer(req);
      if (pid === null) return fail(req, res, 401, 'Please log in again.');
      const r = path === '/api/chat' ? chat.send(game.world, pid, body.to, body.text) : { ok: true, players: chat.markRead(pid, body.to, body.id) ? [pid] : [] };
      if (!r.ok) return fail(req, res, 400, r.error);
      for (const w of [...game.watchers]) if (r.players.includes(w.pid)) w();
      return send(req, res, 200, { ok: true, message: r.message });
    }
    if (path === '/api/act') {
      const pid = sessionPlayer(req);
      if (pid === null) return fail(req, res, 401, 'Please log in again.');
      // A page from an older build may send orders this server reads differently: refuse them.
      const build = currentBuild();
      if (build && req.headers['x-lsb-build'] !== build) return send(req, res, 409, { ok: false, outdated: true, build, error: OUTDATED });
      const g = game, r = await g.act(pid, body);
      if (g !== game) return fail(req, res, 401, 'A new game has started. Please log in again.');
      if (r.ok && body.type === 'gift') { // a note in the two players' private chat (chat.mjs gift)
        const who = chat.gift(g.world, pid, Number(body.player), r.amount);
        for (const w of [...g.watchers]) if (who.includes(w.pid)) w();
      }
      // The page says which world version and how many replay ids it has, so the answer only carries what changed.
      const hw = Number(req.headers['x-lsb-wv']), hr = Number(req.headers['x-lsb-rc']);
      return send(req, res, r.ok ? 200 : 400, { ...r, state: { ...g.snapshot(pid, Number.isFinite(hw) ? hw : -1, Number.isFinite(hr) ? hr : -1), build } });
    }
    return fail(req, res, 404, 'Not found.');
  }

  if (req.method !== 'GET') return fail(req, res, 405, 'Method not allowed.');
  if (!game) return send(req, res, 503, { ok: false, noGame: true, error: 'The game hasn\'t been set up yet.' });
  // A shared replay: no login, the key in the link is the permission.
  const sw = path.match(/^\/api\/watch\/([a-z0-9]+)\/([A-Za-z0-9_-]+)$/);
  if (sw) {
    const g = game, r = shareOk(g, sw[1], sw[2]) ? g.replay(sw[1]) : null;
    if (!r) return fail(req, res, 404, 'No such replay.');
    const info = shareInfo(g, sw[1]);
    return send(req, res, 200, r.gz, {
      'Content-Type': 'application/octet-stream', 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=86400',
      'X-Replay-Meta': encodeURIComponent(JSON.stringify({ title: info.title, ...r.meta, sideColors: info.sideColors })), 'X-Replay-Size': rawSize(r.gz),
    });
  }
  // A species portrait (any logged-in player, or the admin, may see everyone's): only the file the world names, as an image, inert.
  const pm = path.match(/^\/api\/portrait\/p(\d{1,3})\/([0-9a-f]{12})\.(png|jpg|webp)$/);
  if (pm) {
    const owner = Number(pm[1]), img = `${pm[2]}.${pm[3]}`;
    const g = game;
    if (sessionPlayer(req) === null && !isAdmin(req)) return fail(req, res, 401, 'Not logged in.');
    if (g.world.species?.[`p${owner}`]?.img !== img) return fail(req, res, 404, 'No such picture.');
    let data;
    try { data = readFileSync(portraitFile(g.world, owner, img)); } catch { return fail(req, res, 404, 'No such picture.'); }
    return send(req, res, 200, data, { 'Content-Type': PORTRAIT_TYPE[pm[3]], 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline', 'Content-Encoding': 'identity' });
  }
  const pid = sessionPlayer(req);
  if (pid === null) return fail(req, res, 401, 'Not logged in.');
  const g = game;

  // Saved designs: the list of what the server holds for this player, and one of them (stored gzipped, sent as it is).
  if (path === '/api/library') return send(req, res, 200, library.list(pid), { 'Cache-Control': 'no-store' });
  const lm = path.match(/^\/api\/library\/([0-9a-f]{16})$/);
  if (lm) {
    const buf = library.get(pid, lm[1]);
    if (!buf) return fail(req, res, 404, 'No such design.');
    return send(req, res, 200, buf, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store' });
  }

  if (path === '/api/state') {
    // Long poll: answer as soon as something changed since the client's version `v`, or after POLL_MS.
    const v = Number(url.searchParams.get('v')), wv = Number(url.searchParams.get('wv'));
    const rc = url.searchParams.has('rc') ? Number(url.searchParams.get('rc')) : -1;
    // Chat: `cv` is the chat version the page has (pages from before chat send none), `cm` the newest message it holds.
    const cv = url.searchParams.has('cv') ? Number(url.searchParams.get('cv')) : null, cm = Number(url.searchParams.get('cm')) || 0;
    const chatNews = () => cv !== null && cv !== chat.version(pid);
    const answer = () => ({ ...g.snapshot(pid, wv, rc), build: currentBuild(), ...(chatNews() ? { chat: chat.since(pid, cm) } : {}) });
    if (!Number.isFinite(v) || v !== g.version || chatNews()) return send(req, res, 200, answer());
    let done = false;
    const finish = () => {
      if (done) return;
      done = true; g.watchers.delete(finish); clearTimeout(timer);
      if (res.writableEnded || res.destroyed) return;
      if (g !== game) fail(req, res, 401, 'A new game has started. Please log in again.');
      else send(req, res, 200, answer());
    };
    finish.pid = pid; // chat wakes only the people in the conversation
    const timer = setTimeout(finish, POLL_MS);
    g.watchers.add(finish);
    req.on('close', () => { done = true; g.watchers.delete(finish); clearTimeout(timer); });
    return;
  }
  const sm = path.match(/^\/api\/share\/([a-z0-9]+)$/);
  if (sm) {
    if (!g.replays.has(sm[1])) return fail(req, res, 404, 'No such replay.');
    return send(req, res, 200, { ok: true, url: `/watch/${sm[1]}/${shareKey(g, sm[1])}` });
  }
  const m = path.match(/^\/api\/replay\/([a-z0-9]+)$/);
  if (m) {
    const r = g.replay(m[1]);
    if (!r) return fail(req, res, 404, 'No such replay.');
    // The replay is stored gzipped; browsers unzip it for us.
    return send(req, res, 200, r.gz, {
      'Content-Type': 'application/octet-stream', 'Content-Encoding': 'gzip',
      'X-Replay-Meta': encodeURIComponent(JSON.stringify(r.meta)), 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Replay-Size': rawSize(r.gz),
    });
  }
  return fail(req, res, 404, 'Not found.');
}

const server = createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) fail(req, res, 500, 'Server error.');
  });
});
server.requestTimeout = 0; // actions can wait behind a long battle
server.headersTimeout = 30000;

const PID_FILE = join(DATA, 'server.pid');
server.listen(PORT, HOST, () => {
  writeFileSync(PID_FILE, String(process.pid));
  console.log(`Large Space Battles server on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (game) console.log(`  ${game.world.players.length} players, ${game.world.planets.length} worlds, speed ${game.speed}×`);
  console.log(`  data in ${DATA}${TRUST_PROXY ? ', behind a proxy' : ''}, admin page ${ADMIN_ON ? 'on (/admin)' : 'off'}`);
});

// The clock: once a second, process everything that's due.
const ticker = setInterval(() => game?.tick(), 1000);
game?.tick();

function shutdown() {
  clearInterval(ticker);
  chat.flush();
  server.close();
  const g = game;
  const finish = () => {
    try { writeJsonAtomic(SESS_FILE, sessions); } catch { /* best effort */ }
    chat.flush();
    try { unlinkSync(PID_FILE); } catch { /* already gone */ }
    process.exit(0);
  };
  if (!g) return finish();
  g.stopped = true;
  g.guard.stop(); // first: a battle cut short by a restart hasn't crashed
  g.dropAhead();
  g.locked(() => g.save()).then(() => g.replaysWritten()).finally(finish); // replays still being compressed are written first
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
