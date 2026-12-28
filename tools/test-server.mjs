// Usage: node tools/test-server.mjs
// Runs the real game server on a throwaway data folder and checks logins, sessions, that nobody
// can act as another player, the login rate limit, and a full battle resolved by the worker with
// its replay served back. Needs dist/play.html (npm run build).
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { makeDesign } from '../src/shared/designs.js';
import { BT } from '../src/shared/blocks.js';
import { encodeDesign } from '../src/shared/shipStats.js';
import { unpackReplay } from '../src/shared/replayFormat.js';
import { WorldCopy } from '../src/galaxy/worldDelta.js';
import { HOME_INCOME } from '../src/shared/economy.js';

if (!existsSync('dist/play.html')) { console.error('dist/play.html missing: run npm run build'); process.exit(1); }

const DATA = mkdtempSync(join(tmpdir(), 'lsb-test-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, LSB_DATA: DATA, PORT: String(PORT), HOST: '127.0.0.1', LSB_SPEED: '3600', LSB_TRUST_PROXY: '1', LSB_ADMIN_PASSWORD: 'admin-test-password' };
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function admin(...args) { return execFileSync(process.execPath, ['server/admin.mjs', ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
function passwords(out) {
  const m = {};
  for (const line of out.split('\n')) { const x = line.match(/^\s+(\S+)\s+([a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4})$/); if (x) m[x[1]] = x[2]; }
  return m;
}

let server = null;
async function startServer() {
  server = spawn(process.execPath, ['server/server.mjs'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.output = '';
  server.stdout.on('data', (d) => { server.output += d; });
  server.stderr.on('data', (d) => { server.output += d; });
  for (let k = 0; k < 100; k++) {
    try { if ((await fetch(`${BASE}/healthz`)).ok) return; } catch { /* not up yet */ }
    await sleep(100);
  }
  throw new Error(`server didn't start:\n${server.output}`);
}
async function stopServer() {
  const s = server;
  const done = new Promise((r) => s.on('exit', r));
  s.kill('SIGTERM');
  await done;
}

let ip = 1;
// The build id stamped into the page the server serves (tools/build-viewer.mjs); the page sends it.
const BUILD = /<meta name="lsb-build" content="([0-9a-f]+)">/.exec(readFileSync('dist/play.html', 'utf8'))?.[1];

/** A client with its own cookie jar and (via X-Forwarded-For) its own address. */
function client() {
  const c = { cookie: '', ip: `10.0.0.${ip++}` };
  c.req = async (method, path, body, headers = {}) => {
    const res = await fetch(BASE + path, {
      method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': c.ip, ...(c.cookie ? { Cookie: c.cookie } : {}), ...headers },
    });
    const set = res.headers.get('set-cookie');
    if (set) c.cookie = set.split(';')[0];
    return res;
  };
  // The server sends the world in pieces (server/worldSync.mjs); rebuild it like the page does.
  c.copy = new WorldCopy();
  c.bytes = 0;
  const rebuild = (s) => {
    if (!s?.wdelta) return;
    if (s.wdelta.from === -1) c.copy = new WorldCopy();
    s.world = c.copy.apply(s.wdelta, s.wv) ?? undefined;
  };
  c.json = async (method, path, body, headers) => {
    const r = await c.req(method, path, body, headers);
    const text = await r.text();
    c.bytes += text.length;
    const b = JSON.parse(text);
    rebuild(b); rebuild(b.state);
    return { status: r.status, body: b, res: r };
  };
  c.act = (a, build = BUILD) => c.json('POST', '/api/act', a, build ? { 'X-LSB-Build': build } : {});
  c.state = () => c.json('GET', '/api/state');
  return c;
}

try {
  // ---- a fresh install: no game yet, the admin page makes one
  await startServer();
  {
    const anon = client(), boss = client();
    ok((await anon.req('GET', '/')).status === 200 && (await (await anon.req('GET', '/admin')).text()).includes('Game admin'), 'the site and the admin page are up before there is a game');
    ok((await anon.state()).status === 503 && (await anon.json('POST', '/api/login', { password: 'abcd-efgh-jkmn' })).status === 503, 'players are told there is no game yet');
    ok((await boss.json('GET', '/api/admin/state')).status === 401, 'admin needs a login');
    ok((await boss.json('POST', '/api/admin/new-game', { players: ['A', 'B'] })).status === 401, 'no game creation without admin login');
    ok((await boss.json('POST', '/api/admin/login', { password: 'admin-test-passwor' })).status === 401, 'wrong admin password refused');
    const login = await boss.json('POST', '/api/admin/login', { password: 'admin-test-password' });
    ok(login.body.ok && login.body.game === null && /lsb_admin=/.test(boss.cookie), 'admin logs in');
    ok(!(await boss.json('POST', '/api/admin/new-game', { players: ['Solo'] })).body.ok, 'a game needs two players');
    const made = await boss.json('POST', '/api/admin/new-game', { players: ['Cat', 'Dan', 'Eve'], teams: ['A', 'A', ''], worlds: 4 });
    ok(made.body.ok && made.body.passwords.length === 3 && made.body.game.players[0].team === 'A', 'admin makes a game and gets every password');
    ok((await boss.json('POST', '/api/admin/new-game', { players: ['X', 'Y'] })).status === 409, 'replacing a game needs confirming');
    const cat = client();
    ok((await cat.json('POST', '/api/login', { password: made.body.passwords[0].password })).body.name === 'Cat', 'a player logs in with the password from the admin page');
    ok((await cat.state()).body.world.players.length === 3, 'and plays the new game');
    ok((await cat.json('GET', '/api/admin/state')).status === 401, 'a player session is not an admin session');
    const reset = await boss.json('POST', '/api/admin/reset-password', { player: 0 });
    ok(reset.body.passwords[0].name === 'Cat' && reset.body.passwords[0].password !== made.body.passwords[0].password, 'admin resets a password');
    ok((await cat.state()).status === 401, 'which logs that player out');
    // ---- open seats: players pick their own name and colour, once
    const seats = await boss.json('POST', '/api/admin/new-game', { count: 4, players: ['Cat'], replace: true });
    ok(seats.body.ok && seats.body.passwords.length === 4 && seats.body.passwords.filter((p) => p.open).length === 3, 'a game with one named player and three open seats');
    const catNow = seats.body.passwords[0].password, seat2 = seats.body.passwords[1].password, seat3 = seats.body.passwords[2].password;
    const p2 = client(), p3 = client(), cat2 = client();
    await p2.json('POST', '/api/login', { password: seat2 });
    await p3.json('POST', '/api/login', { password: seat3 });
    await cat2.json('POST', '/api/login', { password: catNow });
    let w = (await p2.state()).body.world;
    ok(w.players[1].claimed === false && w.players[0].claimed === true, 'open seats are marked until claimed');
    ok(/already called/.test((await p2.act({ type: 'claim', name: 'cat', color: '#f89890' })).body.error), 'names must be different (any case)');
    ok(/of your own/.test((await p2.act({ type: 'claim', name: 'player 9', color: '#f89890' })).body.error), 'placeholder names are refused');
    ok(w.players.every((p) => p.color === w.players[0].color), 'nobody has a colour until they pick one');
    ok((await cat2.act({ type: 'claim', name: 'Kitty', color: '#5ce8ff' })).body.state.world.players[0].name === 'Cat', 'a named player picks a colour and keeps their name');
    ok(/Cat already has/.test((await p2.act({ type: 'claim', name: 'Dan', color: '#5ce8ff' })).body.error), 'someone else\'s colour is refused');
    ok(/colours shown/.test((await p2.act({ type: 'claim', name: 'Dan', color: 'red' })).body.error), 'made-up colours are refused');
    let c = await p2.act({ type: 'claim', name: '  Dan <b>the</b>  Bold ', color: '#F89890' });
    ok(c.body.ok && c.body.state.world.players[1].name === 'Dan bthe/b Bold' && c.body.state.world.players[1].color === '#f89890' && c.body.state.world.players[1].claimed, 'a player claims their seat (name tidied)');
    ok(!(await p2.act({ type: 'claim', name: 'Again', color: '#309800' })).body.ok, 'only once');
    ok(!(await cat2.act({ type: 'claim', name: 'Kitty', color: '#309800' })).body.ok, 'named players pick once too');
    ok(/already has/.test((await p3.act({ type: 'claim', name: 'Eve', color: '#f89890' })).body.error), 'a colour just taken is gone');
    ok((await p3.act({ type: 'claim', name: 'Eve', color: '#309800' })).body.ok, 'the next player claims theirs');
    // ---- the admin controls the game's speed for everyone
    ok((await p3.json('POST', '/api/admin/speed', { speed: 0 })).status === 401, 'players can\'t change the speed');
    let sp = await boss.json('POST', '/api/admin/speed', { speed: 0 });
    ok(sp.body.ok && sp.body.game.speed === 0, 'admin pauses the game');
    const t0 = (await p2.state()).body;
    await sleep(300);
    const t1 = (await p2.state()).body;
    ok(t0.speed === 0 && t1.gameNow === t0.gameNow, 'paused: the clock stands still');
    const j = await boss.json('POST', '/api/admin/jump', { hours: 2 });
    ok(j.body.ok && Math.abs(j.body.game.clock - t1.gameNow - 2 * 3600e3) < 1000, 'jump ahead moves the clock');
    const yard2 = (await p2.state()).body.world;
    ok(yard2.players[1].credits > t1.world.players[1].credits + 2 * HOME_INCOME * 0.9, 'and income arrives for the jump');
    ok(!(await boss.json('POST', '/api/admin/jump', { hours: -1 })).body.ok && !(await boss.json('POST', '/api/admin/speed', { speed: 'fast' })).body.ok, 'bad speeds and jumps are refused');
    sp = await boss.json('POST', '/api/admin/speed', { speed: 600 });
    ok(sp.body.game.speed === 600 && (await p2.state()).body.speed === 600, 'players get the new speed');

    const adm = (await boss.json('GET', '/api/admin/state')).body.game.players;
    ok(adm[1].name === 'Dan bthe/b Bold' && adm[1].joined && !adm[3].joined, 'the admin page shows who has joined');
    // ---- bots (owner, 18 Nov 2026): an open seat handed to a bot; nobody can log in as it
    const p4 = client();
    await p4.json('POST', '/api/login', { password: seats.body.passwords[3].password });
    ok((await p4.state()).status === 200, 'seat 4 can log in before');
    ok((await p2.json('POST', '/api/admin/make-bot', { player: 3 })).status === 401, 'players can\'t make bots');
    const mb = await boss.json('POST', '/api/admin/make-bot', { player: 3 });
    ok(mb.body.ok && mb.body.game.players[3].bot && mb.body.game.players[3].name === 'Bot 1', 'admin turns the open seat into Bot 1');
    ok((await p4.state()).status === 401 && (await client().json('POST', '/api/login', { password: seats.body.passwords[3].password })).status === 401, 'its password and session stop working');
    ok(!(await boss.json('POST', '/api/admin/make-bot', { player: 3 })).body.ok && !(await boss.json('POST', '/api/admin/reset-password', { player: 3 })).body.ok, 'no second time, and no password for a bot');
    { // ---- chat (owner, 17 Dec 2026): a group chat, private chats nobody else is sent. Cat 0, Dan 1, Eve 2, Bot 3.
      const say = (c, to, text, more = {}) => c.json('POST', '/api/chat', { to, text, ...more });
      const news = async (c, cm = 0) => (await c.json('GET', `/api/state?cv=0&cm=${cm}`)).body.chat;
      ok((await say(client(), 'all', 'hi')).status === 401, 'chat needs a login');
      const hello = await say(cat2, 'all', '  hello\nall ');
      ok(hello.body.ok && hello.body.message.text === 'hello all' && hello.body.message.from === 0, 'a message to everyone, on one line');
      const secret = await say(cat2, 1, 'SECRET-PLAN attack Eve', { from: 2, player: 2 });
      ok(secret.body.ok && secret.body.message.from === 0, 'a private message comes from the session\'s player, whatever the request says');
      const dan = await news(p2), eve = await news(p3);
      ok(dan.messages.length === 2 && dan.messages[1].to === 1 && dan.messages[1].text.startsWith('SECRET-PLAN'), 'Dan gets both');
      ok(eve.messages.length === 1 && eve.messages[0].to === 'all', 'Eve gets only the group message');
      ok(!(await (await p3.req('GET', '/api/state?v=-1&wv=-1&cv=0&cm=0')).text()).includes('SECRET-PLAN') && !readFileSync(join(DATA, 'game.json'), 'utf8').includes('SECRET-PLAN'), 'the private one is nowhere in what Eve is sent, nor in the world');
      ok((await p2.state()).body.chat === undefined, 'a page from before chat is sent none');
      ok((await news(p2, dan.messages[0].id)).messages.length === 1, 'only messages the page doesn\'t have are sent');
      ok((await p2.json('POST', '/api/chat/read', { to: 0, id: 9e15 })).body.ok && (await news(p2)).read['0'] === dan.messages[1].id && !(await news(p3)).read['0'], 'what Dan has read is kept, for Dan only');
      const cv = (await news(p2)).v, waiting = (async () => { // a page waiting for news hears of a message at once
        for (;;) { const b = (await p2.json('GET', `/api/state?v=${(await p2.state()).body.v}&cv=${cv}&cm=${dan.messages[1].id}`)).body; if (b.chat) return b.chat; }
      })();
      await sleep(200); const t0 = Date.now();
      await say(p3, 1, 'psst');
      ok((await waiting).messages[0].text === 'psst' && Date.now() - t0 < 2000, 'a waiting page gets a new message straight away');
      for (const [to, text] of [[3, 'hi bot'], [0, 'me'], [99, 'x'], [-1, 'x'], ['1', 'x'], ['__proto__', 'x'], [null, 'x'], ['all', '   '], ['all', 5], ['all', 'x'.repeat(501)]]) ok((await say(cat2, to, text)).status === 400, `refused: to ${to}, ${String(text).slice(0, 8)}`);
      let k = 0; while (k < 20 && (await say(p3, 'all', `spam ${k}`)).body.ok) k++;
      ok(k >= 5 && k < 11, 'a flood of messages is stopped');
      await sleep(500);
      ok(readFileSync(join(DATA, 'chat.json'), 'utf8').includes('SECRET-PLAN'), 'messages are saved');
    }
    {
      const st = (await boss.json('GET', '/api/admin/state')).body.game;
      ok(st.map && st.map.planets.length === st.worlds && st.map.lanes.length, 'admin state has the map');
      ok((await p2.json('POST', '/api/admin/add-lane', { a: 0, b: 1 })).status === 401, 'players can\'t add hyperlanes');
      const has = new Set(st.map.lanes.map(([x, y]) => `${x}-${y}`));
      let added = null;
      for (let x = 0; x < st.worlds && !added; x++) for (let y = x + 1; y < st.worlds && !added; y++) {
        if (has.has(`${x}-${y}`)) continue;
        const r = await boss.json('POST', '/api/admin/add-lane', { a: x, b: y });
        if (r.body.ok) added = [x, y, r.body.game.map.lanes.length];
      }
      ok(added && added[2] === st.map.lanes.length + 1, 'admin adds a hyperlane');
      ok((await p2.state()).body.world.lanes.some(([x, y]) => x === added[0] && y === added[1]), 'players get it');
      ok((await boss.json('POST', '/api/admin/add-lane', { a: added[0], b: added[1] })).status === 400, 'not twice');
    }
    {
      // ---- 26 Nov 2026 (owner): a friend joins late, on a new home world with no hyperlanes
      ok((await p2.json('POST', '/api/admin/add-player', { x: 0, y: 0, credits: 1 })).status === 401, "players can't add players");
      const st = (await boss.json('GET', '/api/admin/state')).body.game, n0 = st.players.length;
      ok(st.maxSeats === 18 && st.map.reach > 1 && st.players.every((p) => Number.isFinite(p.income)), 'admin state has what the page needs');
      ok((await boss.json('POST', '/api/admin/add-player', { x: st.map.planets[0].x, y: st.map.planets[0].y, credits: 5 })).status === 400, 'not on top of a world');
      let got = null;
      for (let a = 0; a < 48 && !got; a++) for (const f of [1.1, 1.25]) {
        if (got) break;
        const r = await boss.json('POST', '/api/admin/add-player', { x: Math.cos(a / 48 * 6.2832) * st.map.radius * f, y: Math.sin(a / 48 * 6.2832) * st.map.radius * f, credits: 77777 });
        if (r.body.ok) got = r.body;
      }
      ok(got && got.game.players.length === n0 + 1 && got.passwords.length === 1 && got.passwords[0].open, 'admin adds a late player and gets their password');
      const late = client();
      ok((await late.json('POST', '/api/login', { password: got.passwords[0].password })).status === 200, 'the new player can log in');
      const lw = (await late.state()).body.world, me = lw.players[n0];
      ok(me.credits >= 77777 && me.credits < 80000 && lw.planets[me.home].owner === n0 && !lw.lanes.some(([x, y]) => x === me.home || y === me.home), 'with their credits and a world with no hyperlanes');
      const free = lw.players.length && ['#f89890', '#309800', '#00b0f0', '#f8b8f8', '#989000', '#b07840', '#009878', '#e800e8', '#ececec', '#5b8cff'].find((c) => !lw.players.some((p) => p.color.toLowerCase() === c));
      ok((await late.act({ type: 'claim', name: 'Latecomer', color: free })).body.ok, 'and pick their name and colour');
      ok((await p2.state()).body.world.players.some((p) => p.name === 'Latecomer'), 'everyone sees them');
    }
    await boss.json('POST', '/api/admin/jump', { hours: 1 });
    ok((await p2.state()).body.world.planets.some((P) => P.owner === 3 && P.yards.length), 'the bot buys a shipyard by itself');

    const dan = client();
    await dan.json('POST', '/api/login', { password: catNow });
    const waiting = dan.json('GET', `/api/state?v=${(await dan.state()).body.v}`);
    const again = await boss.json('POST', '/api/admin/new-game', { players: ['Fay', 'Gus'], replace: true });
    ok(again.body.ok && again.body.game.players.length === 2, 'admin replaces the game');
    const withBots = await boss.json('POST', '/api/admin/new-game', { count: 1, players: ['Hal'], bots: 3, replace: true });
    ok(withBots.body.ok && withBots.body.game.players.length === 4 && withBots.body.game.players.filter((p) => p.bot).length === 3 && withBots.body.passwords.length === 1, 'a new game with 1 player and 3 bots: one password');
    ok(!(await boss.json('POST', '/api/admin/new-game', { count: 1, players: ['Hal'], replace: true })).body.ok && !(await boss.json('POST', '/api/admin/new-game', { count: 2, bots: 17, replace: true })).body.ok, 'a game needs 2–18 seats with bots');
    const again2 = await boss.json('POST', '/api/admin/new-game', { players: ['Fay', 'Gus'], replace: true });
    ok(again2.body.ok, 'and back to Fay and Gus');
    ok((await waiting).status === 401 && (await dan.state()).status === 401, 'players of the old game are sent back to the login screen');
    ok((await dan.json('POST', '/api/login', { password: made.body.passwords[1].password })).status === 401, 'old passwords stop working');
  }
  await stopServer();

  // ---- the command-line tool: a new game prints a password per player, unique
  const pw = passwords(admin('new-game', '--players', 'Ann,Ben', '--seed', '7', '--worlds', '4', '--force'));
  ok(pw.Ann && pw.Ben && pw.Ann !== pw.Ben, 'every player gets their own password');
  ok(/already a game/.test((() => { try { admin('new-game', '--players', 'X,Y'); return ''; } catch (e) { return String(e.stderr); } })()), 'new-game refuses to replace a game without --force');
  // 3.0 research: the tests below build every kind of ship, so this game starts with everything researched except the
  // Doomsday engine (researched now), as if it were five days in. The research rules have their own tests in test-world.
  {
    const f = join(DATA, 'game.json'), G = JSON.parse(readFileSync(f, 'utf8'));
    ok(G.world.research && G.world.research.p[0].cur === 'pd', 'a new game starts researching point defence');
    for (const r of Object.values(G.world.research.p)) { r.done = Object.fromEntries(['pd', 'cannon', 'auto', 'guided', 'bay', 'plasma', 'flak', 'shield', 'horror', 'dome', 'vats', 'merchant', 'pirates', 'gov'].map((k) => [k, 0])); r.cur = 'doomsday'; r.start = G.world.clock; }
    for (const P of G.world.players) P.credits = 40000; // the tests below buy a lot; a new game starts with 20,000 (15 Dec 2026)
    writeFileSync(f, JSON.stringify(G));
  }

  await startServer();
  const anon = client();
  const page = await anon.req('GET', '/');
  ok(page.status === 200 && (await page.text()).includes('login-form'), 'the page is served with its login form');
  ok((await anon.state()).status === 401, 'no session, no state');
  ok((await anon.act({ type: 'propose', player: 1 })).status === 401, 'no session, no actions');

  // ---- logging in
  const bad = await anon.json('POST', '/api/login', { password: 'wrong-pass-word' });
  ok(bad.status === 401 && !anon.cookie, 'a wrong password is refused');
  const ann = client(), ben = client();
  const la = await ann.json('POST', '/api/login', { password: `  ${pw.Ann.toUpperCase()} ` });
  ok(la.status === 200 && la.body.player === 0 && la.body.name === 'Ann', 'the password picks the player (case and spaces forgiven)');
  ok(/HttpOnly/.test(la.res.headers.get('set-cookie')) && /SameSite=Strict/.test(la.res.headers.get('set-cookie')), 'session cookie is HttpOnly and SameSite=Strict');
  const lb = await ben.json('POST', '/api/login', { password: pw.Ben });
  ok(lb.body.player === 1, 'Ben logs in as Ben');
  let st = (await ann.state()).body;
  ok(st.me === 0 && st.world.players.length === 2 && st.world.format === 'lsb-world', 'state says who you are and has the world');
  ok(!JSON.stringify(st).includes('scrypt'), 'no password hashes in the state');

  // ---- requests that must be refused
  ok((await ann.json('POST', '/api/act', { type: 'propose', player: 1 }, { Origin: 'https://evil.example' })).status === 403, 'cross-site POSTs are refused');
  ok((await ann.json('POST', '/api/act', 'type=propose', { 'Content-Type': 'application/x-www-form-urlencoded' })).status === 415, 'form posts are refused');
  ok((await ann.json('POST', '/api/act', '{not json')).status === 400, 'bad JSON is refused');

  // ---- nobody can act as someone else
  const W = st.world, annHome = W.players[0].home, benHome = W.players[1].home;
  const design = encodeDesign({ ...makeDesign('destroyer', 99), name: 'Test Destroyer', stance: 'line' });
  let r = await ann.act({ type: 'build', planet: benHome, design, player: 1, pid: 1, me: 1 });
  ok(r.status === 400 && /don't hold/.test(r.body.error), 'Ann can\'t build on Ben\'s world, whatever player id she sends');
  r = await ann.act({ type: 'build', planet: annHome, design, player: 1, pid: 1 });
  ok(r.body.ok && r.body.state.world.planets[annHome].yards.length === 1, 'Ann builds on her own world');
  const after = r.body.state.world;
  ok(after.players[0].credits < W.players[0].credits && Math.abs(after.players[1].credits - W.players[1].credits) < 1e4, 'and Ann pays for it, not Ben');
  const yard = after.planets[annHome].yards[0].id;
  r = await ann.act({ type: 'build', planet: annHome, design, count: 3 }); // 10 Dec 2026: several in one go (all or nothing)
  ok(!r.body.ok && /^3 shipyards need/.test(r.body.error) && r.body.state.world.planets[annHome].yards.length === 1, `3 shipyards at once are priced together: ${r.body.error}`);
  ok(!(await ann.act({ type: 'build', planet: annHome, design, count: 'lots' })).body.ok && !(await ann.act({ type: 'build', planet: annHome, design, count: 0 })).body.ok, 'nonsense counts refused');
  // 3.0 research: picking what's next, refusals, and a design with an unresearched block.
  r = await ann.act({ type: 'research', tech: 'plasma', now: true });
  ok(!r.body.ok && /already researched/.test(r.body.error), 'research: already done is refused');
  ok(!(await ann.act({ type: 'research', tech: 'warp', now: true })).body.ok && !(await ann.act({ type: 'research', tech: 5 })).body.ok, 'research: nonsense refused');
  r = await ann.act({ type: 'research', tech: 'doomsday', now: false });
  ok(r.body.ok && r.body.state.world.research.p[0].cur === 'doomsday' && r.body.state.world.research.p[1].cur === 'doomsday', 'research: Ann picks only for herself');
  // 3.0 governments: pick, nonsense, rebellions refused where they make no sense.
  ok(!(await ann.act({ type: 'government', gov: 'tyranny' })).body.ok && !(await ann.act({ type: 'government', gov: 3 })).body.ok, 'government: nonsense refused');
  r = await ann.act({ type: 'government', gov: 'purist' });
  ok(r.body.ok && r.body.state.world.gov[0].cur === 'purist' && !r.body.state.world.gov[1], 'government: Ann picks the Purist Regime for herself only');
  r = await ann.act({ type: 'purge', planet: annHome, species: 'p0' });
  ok(!r.body.ok && /own species/.test(r.body.error), 'purge: not your own species');
  r = await ann.act({ type: 'purge', planet: benHome, species: 'p1' });
  ok(!r.body.ok && /hold/.test(r.body.error), 'purge: not on Ben\'s world');
  ok(!(await ann.act({ type: 'purge', planet: 9999, species: 'p1' })).body.ok, 'purge: no such world');
  r = await ann.act({ type: 'incite', planet: benHome });
  ok(!r.body.ok && /Liberation/.test(r.body.error), 'incite: only the Liberation Front');
  r = await ann.act({ type: 'government', gov: 'liberation' });
  ok(!r.body.ok && /permanent/.test(r.body.error), 'government: the choice is permanent (11 Dec 2026)');
  {
    // a 100x100 rift engine in an armour hull
    const Wd = 104, Hd = 104, cells = new Uint8Array(Wd * Hd).fill(BT.ARMOR);
    for (let y = 2; y < 102; y++) for (let x = 2; x < 102; x++) cells[y * Wd + x] = BT.RIFT;
    for (let y = 0; y < Hd; y++) cells[y * Wd] = BT.THRUSTER;
    cells[1 * Wd + 1] = BT.HUB;
    r = await ann.act({ type: 'build', planet: annHome, design: encodeDesign({ name: 'Rift test', cls: 'titan', w: Wd, h: Hd, cells, hub: 1 * Wd + 1, stance: 'line' }) });
    ok(!r.body.ok && /Not researched yet: Doomsday/.test(r.body.error), `a design with an unresearched block is refused: ${r.body.error}`);
  }
  // 3.0: Edit replaces selling; every world with a shipyard has an admiral.
  const design2 = encodeDesign({ ...makeDesign('frigate', 98), name: 'Test Frigate', stance: 'line' });
  r = await ben.act({ type: 'edit', planet: annHome, yard, design: design2 });
  ok(!r.body.ok, 'Ben can\'t edit Ann\'s shipyard');
  ok(!(await ann.act({ type: 'sell', planet: annHome, yard })).body.ok, '3.0: selling is gone');
  r = await ann.act({ type: 'edit', planet: annHome, yard, design: design2 });
  ok(r.body.ok && r.body.state.world.planets[annHome].yards[0].editAt > 0 && r.body.state.world.jobs.some((j) => j.kind === 'edit'), 'Ann starts changing her shipyard to another design');
  ok(!(await ann.act({ type: 'edit', planet: annHome, yard, design: { w: 1 } })).body.ok, 'broken designs are refused');
  const adm = Object.values(r.body.state.world.admirals).find((A) => A.owner === 0 && A.planet === annHome);
  ok(adm, 'Ann\'s home world has an admiral');
  ok(!(await ben.act({ type: 'admiral', admiral: adm.id, order: { kind: 'none' } })).body.ok && !(await ben.act({ type: 'renameAdmiral', admiral: adm.id, name: 'Ben' })).body.ok && !(await ben.act({ type: 'flagship', admiral: adm.id, design: null })).body.ok, 'Ben can\'t command, rename or refit Ann\'s admiral');
  ok(!(await ann.act({ type: 'admiral', admiral: '__proto__', order: { kind: 'none' } })).body.ok && !(await ann.act({ type: 'admiral', admiral: 5, order: {} })).body.ok, 'odd admiral ids are refused');
  r = await ann.act({ type: 'admiral', admiral: adm.id, order: { kind: 'player', to: 1 } });
  ok(r.body.ok && r.body.state.world.admirals[adm.id].order.kind === 'player', 'Ann tells her admiral to fight Ben');
  r = await ann.act({ type: 'renameAdmiral', admiral: adm.id, name: 'Nelson' });
  ok(r.body.ok && r.body.state.world.admirals[adm.id].name === 'Nelson', 'and renames him');
  r = await ann.act({ type: 'flagship', admiral: adm.id, design: encodeDesign({ ...makeDesign('destroyer', 97), name: 'Flag', stance: 'line' }) });
  ok(r.body.ok && r.body.state.world.designs[r.body.state.world.admirals[adm.id].ship].name === 'Flag', 'and gives him a ship of her own design');
  const dId = after.planets[annHome].yards[0].design;
  r = await ben.act({ type: 'rename', design: dId, name: 'Ben was here' });
  ok(!r.body.ok, 'Ben can\'t rename Ann\'s design');
  r = await ann.act({ type: 'rename', design: dId, name: 'Ann Destroyer' });
  ok(r.body.ok && r.body.state.world.designs[dId].name === 'Ann Destroyer', 'Ann renames her own design');
  r = await ann.act({ type: 'rename', design: '__proto__', name: 'x' });
  ok(!r.body.ok, 'odd design ids are refused');
  r = await ben.act({ type: 'admiralStance', admiral: adm.id, stance: 'raid' });
  ok(!r.body.ok, 'Ben can\'t change how Ann\'s admiral fights');
  r = await ann.act({ type: 'admiralStance', admiral: adm.id, stance: 'raid', place: 'top' });
  ok(r.body.ok && r.body.state.world.admirals[adm.id].stance === 'raid' && r.body.state.world.admirals[adm.id].place === 'top', 'Ann sets her admiral\'s stance and start position');
  // Fleet stances (owner, 25 Nov 2026): only the owner changes a design's orders.
  r = await ben.act({ type: 'orders', design: dId, stance: 'raid' });
  ok(!r.body.ok, 'Ben can\'t change the stance of Ann\'s design');
  r = await ann.act({ type: 'orders', design: dId, stance: 'raid', place: 'back' });
  ok(r.body.ok && r.body.state.world.designs[dId].data.stance === 'raid' && r.body.state.world.designs[dId].data.place === 'back', 'Ann changes her design\'s stance and start position');
  r = await ann.act({ type: 'orders', design: dId, stance: { bad: 1 } });
  ok(!r.body.ok, 'a broken stance is refused');
  r = await ann.act({ type: 'orders', design: '__proto__', stance: 'raid' });
  ok(!r.body.ok, 'odd design ids are refused for orders too');
  const fortD = makeDesign('corvette', 7);
  const fort = encodeDesign({ ...fortD, cells: fortD.cells.map((t) => (t === 5 ? 2 : t)), name: 'Test Fort', stance: 'line' }); // thrusters → armour
  r = await ben.act({ type: 'defend', planet: annHome, design: fort, count: 2 });
  ok(!r.body.ok, 'Ben can\'t build defences on Ann\'s world');
  r = await ann.act({ type: 'defend', planet: annHome, design, count: 1 });
  ok(!r.body.ok && /thruster/.test(r.body.error), 'a design with thrusters can\'t be a defence');
  r = await ann.act({ type: 'defend', planet: annHome, design: fort, count: 'lots' });
  ok(!r.body.ok, 'defence counts must be whole numbers');
  r = await ann.act({ type: 'defend', planet: annHome, design: fort, count: 2 });
  const fortId = r.body.ok && Object.values(r.body.state.world.designs).find((d) => d.fixed)?.id;
  const fortHere = r.body.ok && r.body.state.world.planets[annHome].garrison.some((g) => g.owner === 0 && g.design === fortId && g.n >= 2);
  const fortJob = r.body.ok && r.body.state.world.jobs.some((j) => j.kind === 'defence' && j.design === fortId && j.count === 2 && j.owner === 0 && j.planet === annHome);
  ok(fortId && (fortHere || fortJob), 'Ann orders 2 defences on her world (built at once since 14 Dec 2026)');
  // 2.0: nobody commands fleets; worlds get destinations.
  for (const order of [{ type: 'fleet', from: annHome, to: benHome, ships: { [after.planets[annHome].yards[0].design]: 1 } }, { type: 'stop', fleet: 1 }, { type: 'rally', planet: annHome, to: null }, { type: 'rallyAll', to: annHome }])
    ok(!(r = await ann.act(order)).body.ok && /by themselves/.test(r.body.error), `2.0: "${order.type}" orders are refused`);
  r = await ann.act({ type: 'dest', planet: annHome, to: benHome });
  ok(!r.body.ok && /admirals/.test(r.body.error) && !(await ann.act({ type: 'destAll', to: benHome })).body.ok, '3.0: world destinations are refused (admirals have orders)');
  r = await ann.act({ type: 'build', planet: annHome, design: { w: 5000, h: 5000, cells: '' } });
  ok(!r.body.ok, 'malformed designs are refused');
  r = await ann.act({ type: 'propose', player: 0 });
  ok(!r.body.ok, 'can\'t ally with yourself');
  r = await ann.act({ type: 'propose', player: 1 });
  ok(r.body.ok && r.body.state.world.proposals.some((p) => p.from === 0 && p.to === 1), 'Ann proposes to Ben as Ann');
  r = await ben.act({ type: 'decline', player: 0 });
  ok(r.body.ok, 'Ben declines');

  // ---- long poll: a change wakes a waiting client. At test speed the game also changes by itself
  // (2.0's 5-minute defence jobs, builds, fleets), so a wake-up may come from that first: keep
  // waiting (a few rounds) until Ann's proposal arrives.
  st = (await ben.state()).body;
  let woke = null;
  {
    const waiting = ben.json('GET', `/api/state?v=${st.v}&wv=${st.wv}`);
    await sleep(200);
    await ann.act({ type: 'propose', player: 1 });
    woke = await waiting;
    for (let k = 0; k < 10 && !(woke.body.world?.proposals?.length === 1); k++) woke = await ben.state();
  }
  ok(woke.body.v > st.v && woke.body.world.proposals.length === 1, 'a waiting client hears about the change');

  // Only what changed is sent (15 Nov 2026, Railway bills egress): a page that has the world gets a
  // small delta, the replay list only when it grew, and an unchanged game page is a 304.
  {
    const a = client(); a.cookie = ann.cookie; a.ip = ann.ip;
    const full = await a.state(), have = full.body.wv, rc = full.body.rc;
    ok(full.body.world && full.body.wdelta.from === -1 && Array.isArray(full.body.replays), 'a page with nothing gets the whole world and the replay list');
    const r = await a.json('POST', '/api/act', { type: 'renamePlanet', planet: annHome, name: 'Ann Prime' }, { 'X-LSB-Build': BUILD, 'X-LSB-WV': String(have), 'X-LSB-RC': String(rc) });
    const d = r.body.state.wdelta;
    ok(r.body.ok && d && d.from === have && r.body.state.world.planets[annHome].name === 'Ann Prime' && !r.body.state.replays, 'an order\'s answer carries only what changed');
    ok(JSON.stringify(d).length < JSON.stringify(full.body.wdelta).length / 5, `and is much smaller (${JSON.stringify(d).length} vs ${JSON.stringify(full.body.wdelta).length} bytes)`);
    const p1 = await a.req('GET', '/');
    const etag = p1.headers.get('etag');
    const p2 = await a.req('GET', '/', undefined, { 'If-None-Match': etag });
    ok(p1.status === 200 && etag && p2.status === 304, 'an unchanged game page isn\'t sent again');
  }

  // ---- a real battle, resolved by the worker, with a replay
  // At 3600× a second is an hour. 2.0: Ann's new ships leave by themselves for the nearest enemy
  // world (militia at first) and fight there.
  // Out-of-date pages (another build, or one from before build ids) can't send orders.
  ok(!!BUILD, 'the game page carries a build id');
  const stBefore = (await ann.state()).body;
  ok(stBefore.build === BUILD, 'the server tells pages which build it runs');
  for (const [b, what] of [['0123456789ab', 'another build'], ['', 'no build id']]) {
    const o = await ann.act({ type: 'propose', player: 1 }, b);
    ok(o.status === 409 && o.body.outdated && /Refresh/.test(o.body.error) && o.body.build === BUILD, `orders from a page with ${what} are refused with "refresh"`);
  }
  ok((await ann.state()).body.v === stBefore.v, '…and not carried out (nothing changed)');
  ok(!(await ben.act({ type: 'renamePlanet', planet: annHome, name: 'Bens Now' })).body.ok, 'Ben can\'t rename Ann\'s world');
  ok((await ann.act({ type: 'renamePlanet', planet: annHome, name: 'Annhold' })).body.ok, 'Ann renames her world');
  ok(!(await ann.act({ type: 'renamePlanet', planet: 'x', name: 'Q' })).body.ok, 'world rename needs a real world');
  // Arranging defences (owner, 20 Nov 2026): only your own world, only your own defence designs.
  ok(!(await ben.act({ type: 'layout', planet: annHome, spots: [] })).body.ok, 'Ben can\'t arrange Ann\'s defences');
  ok((await ann.act({ type: 'layout', planet: annHome, spots: [] })).body.ok, 'Ann can clear her own arrangement');
  ok(!(await ann.act({ type: 'layout', planet: annHome, spots: [{ d: 'nope', x: 0, y: 0, a: 0 }] })).body.ok, 'only real defence designs of hers');
  ok(!(await ann.act({ type: 'layout', planet: annHome, spots: 'x' })).body.ok, 'a broken layout is refused');
  ok(!(await ann.act({ type: 'blueprint', name: 'Empty', spots: [] })).body.ok, 'an empty blueprint is refused');
  ok(!(await ben.act({ type: 'unblueprint', id: 123456 })).body.ok, 'no such blueprint to delete');
  let battle = null;
  for (let k = 0; k < 600 && !battle; k++) {
    await sleep(250);
    st = (await ann.state()).body;
    battle = st.world.log.find((e) => e.battle && e.battle.players?.some((q) => q.id === 0));
  }
  const target = st.world.planets[battle?.battle.target ?? 0];
  ok(battle, `Ann's ships went and fought by themselves, at ${target.name}: ${battle?.text}`);
  ok(st.replays.includes(battle.battle.id), 'its replay is listed');
  const rep = await ann.req('GET', `/api/replay/${battle.battle.id}`);
  const meta = JSON.parse(decodeURIComponent(rep.headers.get('x-replay-meta')));
  const bytes = new Uint8Array(await rep.arrayBuffer());
  const { meta: rmeta, cols } = unpackReplay(bytes);
  ok(rep.status === 200 && meta.title.includes(target.name) && rmeta && Object.keys(cols).length > 5, 'the replay downloads and unpacks');
  ok((await anon.req('GET', `/api/replay/${battle.battle.id}`)).status === 401, 'replays need a login');
  ok((await ann.req('GET', '/api/replay/..%2Fgame')).status === 404, 'replay ids are checked');
  // ---- share links (owner, 26 Nov 2026): anyone with the link can watch, no login
  {
    const bid = battle.battle.id;
    ok((await anon.req('GET', `/api/share/${bid}`)).status === 401, 'only players make share links');
    const sh = await ann.json('GET', `/api/share/${bid}`);
    ok(sh.body.ok && new RegExp(`^/watch/${bid}/[A-Za-z0-9_-]{16}$`).test(sh.body.url), `a share link: ${sh.body.url}`);
    ok((await ben.json('GET', `/api/share/${bid}`)).body.url === sh.body.url, 'the same link for every player');
    const key = sh.body.url.split('/').pop();
    const page = await anon.req('GET', sh.body.url);
    const html = await page.text();
    ok(page.status === 200 && html.includes(`og:title" content="Battle at ${target.name}"`) && html.includes('lsb-viewer'), 'the link opens a page with no login, titled for link previews');
    const w = await anon.req('GET', `/api/watch/${bid}/${key}`);
    const wmeta = JSON.parse(decodeURIComponent(w.headers.get('x-replay-meta')));
    const wb = new Uint8Array(await w.arrayBuffer());
    ok(w.status === 200 && wb.length === bytes.length && wb.every((v, i) => v === bytes[i]) && wmeta.title.includes(target.name), 'and the replay plays from it, the same bytes');
    const wrong = key.slice(0, 15) + (key[15] === 'A' ? 'B' : 'A');
    ok((await anon.req('GET', `/api/watch/${bid}/${wrong}`)).status === 404, 'a wrong key gets nothing');
    ok((await anon.req('GET', `/api/watch/b999999/${key}`)).status === 404, "another battle's number with this key gets nothing");
    ok((await ann.json('GET', '/api/share/b999999')).status === 404, 'no link for a replay that isn\'t there');
    const bad = await (await anon.req('GET', `/watch/${bid}/${wrong}`)).text();
    ok(!bad.includes('og:title'), "a wrong link's page doesn't name the battle");
  }
  // ---- balance data (owner, 3 Dec 2026): every battle and hourly snapshots, downloaded from /admin
  {
    ok((await ann.req('GET', '/api/admin/balance')).status === 401, 'players can\'t download the balance data');
    const boss = client();
    ok((await boss.json('POST', '/api/admin/login', { password: 'admin-test-password' })).status === 200, 'admin logs in');
    const info = (await boss.json('GET', '/api/admin/state')).body.game.balance;
    ok(info && info.battles >= 1 && info.snapshots >= 1 && !info.error, `the admin page counts what is recorded: ${info?.battles} battles, ${info?.snapshots} snapshots`);
    const r = await boss.req('GET', '/api/admin/balance');
    const data = await r.json();
    ok(r.status === 200 && /attachment; filename="balance-data-\d{4}-\d\d-\d\d\.json"/.test(r.headers.get('content-disposition')), 'it downloads as a file');
    const rec = data.records.find((x) => x.kind === 'battle' && x.id === battle.battle.id);
    ok(rec && rec.groups.length && rec.groups.every((g) => g.design && g.n >= g.survived && typeof g.dealt === 'number' && typeof g.taken === 'number'), 'the battle is recorded, design by design');
    ok(rec.weapons.length && rec.weapons.some((w) => w.ship > 0 && w.cost > 0), 'with the damage each weapon type did and what those guns cost');
    const lost = rec.groups.reduce((n, g) => n + g.n - g.survived, 0), lostTo = rec.groups.reduce((n, g) => n + Object.values(g.lostTo || {}).reduce((a, b) => a + b, 0), 0);
    ok(lost === 0 || (lostTo > 0 && lostTo <= lost + 0.01), `lost ships are put down to the weapons that destroyed them (${lostTo.toFixed(1)} of ${lost})`);
    ok(data.records.some((x) => x.kind === 'snapshot' && x.players.length === 2 && x.players.every((p) => typeof p.credits === 'number')), 'hourly economy snapshots are recorded');
    ok(data.designs[rec.groups[0].design]?.blockCounts && data.summary.weapons.length && data.summary.designs.length, 'with a catalogue of every design and summary tables');
    ok(!JSON.stringify((await ann.state()).body).includes('lostTo'), 'none of it is sent to players');
    // 18 Dec 2026: the admirals' journal (every move, with why) and the saved game itself, for finding admirals that misbehave.
    const moves = data.records.filter((x) => x.kind === 'admiral');
    ok(data.world?.planets?.length && data.world.admirals && data.world.clock === data.clock, 'the download carries the saved game as it stood');
    ok(data.records.filter((x) => x.kind === 'snapshot').every((x) => x.t === 0 || Array.isArray(x.admirals)) && moves.every((x) => typeof x.t === 'number' && x.a && x.what), `with every admiral's moves (${moves.length}) and, each hour, who is parked and why`);
    const info2 = (await boss.json('GET', '/api/admin/state')).body.game.balance;
    const snaps = data.records.filter((x) => x.kind === 'snapshot').length;
    ok(info2.snapshots >= snaps && info2.snapshots <= snaps + 3, `admirals' lines are not counted as snapshots (${info2.snapshots} counted, ${snaps} in the file, ${moves.length} admiral lines)`);
  }

  // ---- 3.0: diplomacy levels and trade (owner, 7 Dec 2026)
  {
    const W0 = (await ann.state()).body.world;
    ok(W0.goods && W0.routes && Array.isArray(W0.trips), 'a new game has resources, routes and trips');
    const rel = (w) => w.relations['0|1'] || 'war';
    if (rel(W0) === 'ally') await ann.act({ type: 'break', player: 1 });
    ok((await ann.act({ type: 'propose', player: 1, level: 'trade' })).body.ok, 'Ann proposes trading');
    const acc = await ben.act({ type: 'accept', player: 0 });
    ok(acc.body.ok && rel(acc.body.state.world) === 'trade', 'Ben accepts: they trade');
    ok(!(await ann.act({ type: 'propose', player: 1, level: 'castle' })).body.ok, 'nonsense levels refused');
    const dr = await ben.act({ type: 'drop', player: 0, level: 'neutral' });
    ok(dr.body.ok && rel(dr.body.state.world) === 'neutral', 'Ben drops to neutral alone');
    ok(!(await ben.act({ type: 'drop', player: 0, level: 'ally' })).body.ok, 'nobody drops up');
    { // 25 Dec 2026: vassals: the warnings have to be confirmed, only the player asked can accept (checked on a refusal: the rest of this test needs both free)
      ok((await ann.act({ type: 'vassalAsk', player: 1 })).body.ok, 'Ann asks Ben to be her vassal');
      ok(!(await ben.act({ type: 'vassalAccept', player: 0 })).body.ok && !(await ann.act({ type: 'vassalAccept', player: 1, sure: true })).body.ok, 'no accepting without confirming, or for somebody else');
      ok(!(await ben.act({ type: 'vassalAsk', player: 0, serve: true })).body.ok, 'nor offering yourself without confirming');
      const no = await ben.act({ type: 'vassalDecline', player: 0 });
      ok(no.body.ok && !no.body.state.world.vassalAsks.length && !Object.keys(no.body.state.world.vassals).length, 'Ben declines');
    }
    const Wd = 13, Hd = 12, cells = new Uint8Array(Wd * Hd);
    for (let y = 0; y < 10; y++) for (let x = 1; x < 11; x++) cells[y * Wd + x] = BT.CARGO;
    for (let x = 0; x < Wd; x++) { cells[10 * Wd + x] = BT.FRAME; cells[11 * Wd + x] = BT.FRAME; }
    for (let y = 0; y < 10; y++) { cells[y * Wd] = BT.THRUSTER; cells[y * Wd + 11] = BT.FRAME; cells[y * Wd + 12] = BT.FRAME; }
    cells[10 * Wd + 12] = BT.HUB;
    const hauler = encodeDesign({ name: 'Hauler', cls: 'cruiser', w: Wd, h: Hd, cells, hub: 10 * Wd + 12, stance: 'line' });
    const home = W0.players[0].home;
    ok(!(await ann.act({ type: 'build', planet: home, design: hauler })).body.ok, 'cargo holds can\'t go in a warship shipyard');
    ok(!(await ben.act({ type: 'mbuild', planet: home, design: hauler })).body.ok, 'Ben can\'t build a merchant shipyard on Ann\'s world');
    const mb = await ann.act({ type: 'mbuild', planet: home, design: hauler });
    ok(mb.body.ok && mb.body.state.world.planets[home].myards.length === 1, 'Ann builds a merchant shipyard at home');
    { // 10 Dec 2026 (owner): several merchant shipyards in one go; merchant shipyards can be edited.
      const m3 = await ann.act({ type: 'mbuild', planet: home, design: hauler, count: 3 });
      ok(m3.body.ok && m3.body.count === 3 && m3.body.state.world.planets[home].myards[0].n === 4, 'Ann builds 3 more merchant shipyards in one go');
      ok(!(await ann.act({ type: 'mbuild', planet: home, design: hauler, count: 1e6 })).body.ok, 'silly counts refused');
      const cells2 = cells.slice(); for (let k = 0; k < cells2.length; k++) if (cells2[k] === BT.FRAME) cells2[k] = BT.ARMOR;
      const hauler2 = encodeDesign({ name: 'Armoured hauler', cls: 'cruiser', w: Wd, h: Hd, cells: cells2, hub: 10 * Wd + 12, stance: 'line' });
      const myard = m3.body.state.world.planets[home].myards[0].id;
      ok(!(await ben.act({ type: 'medit', planet: home, yard: myard, design: hauler2 })).body.ok, 'Ben can\'t change Ann\'s merchant shipyard');
      ok(!(await ann.act({ type: 'medit', planet: home, yard: 5, design: hauler2 })).body.ok && !(await ann.act({ type: 'medit', planet: home, yard: myard, design: { w: 1 } })).body.ok, 'nonsense refused');
      const me = await ann.act({ type: 'medit', planet: home, yard: myard, design: hauler2 });
      ok(me.body.ok && me.body.state.world.planets[home].myards.map((y) => `${me.body.state.world.designs[y.design].name === 'Armoured hauler'}${y.n || 1}`).join() === 'false3,true1', 'Ann changes one of her 4 merchant shipyards to another merchant ship');
    }
    const W1 = mb.body.state.world, lanes = W1.lanes.filter(([a, b]) => a === home || b === home).map(([a, b]) => (a === home ? b : a));
    ok(!(await ann.act({ type: 'route', planet: home, stops: [home, lanes[0]] })).body.ok, 'a militia world can\'t be on a route');
    ok(!(await ben.act({ type: 'route', planet: home, stops: null })).body.ok && !(await ann.act({ type: 'route', planet: home, stops: 'x' })).body.ok, 'others\' routes and nonsense refused');

    // 3.0 piracy (owner, 7 Dec 2026): hire from any ship design in play, send after merchants, anonymous on screen.
    const Wp = (await ben.state()).body.world;
    const ship = Object.keys(Wp.designs).find((id) => !Wp.designs[id].fixed && !Wp.designs[id].merchant && !Wp.designs[id].flagship);
    const merch = Object.keys(Wp.designs).find((id) => Wp.designs[id].merchant);
    ok(ship && !(await ben.act({ type: 'hire', design: merch, count: 1, fleet: null })).body.ok, 'merchant ships can\'t be hired as pirates');
    ok(!(await ben.act({ type: 'hire', design: { x: 1 }, count: 1 })).body.ok && !(await ben.act({ type: 'hire', design: ship, count: 1e9 })).body.ok, 'nonsense hires refused');
    const cr0 = Wp.players[1].credits, hp = await ben.act({ type: 'hire', design: ship, count: 2, fleet: null });
    ok(hp.body.ok && typeof hp.body.fleet === 'string' && hp.body.state.world.pirates.fleets.some((F) => F.id === hp.body.fleet && F.owner === 1 && F.ships[ship] === 2), 'Ben hires 2 pirate ships into a new fleet');
    ok(hp.body.state.world.players[1].credits < cr0, 'and pays for them');
    const pfid = hp.body.fleet;
    ok(!(await ann.act({ type: 'pirateOrder', fleet: pfid, target: null })).body.ok, 'Ann can\'t give Ben\'s pirates orders');
    ok(!(await ann.act({ type: 'hire', design: ship, count: 1, fleet: pfid })).body.ok, 'or hire into his fleet');
    const po = await ben.act({ type: 'pirateOrder', fleet: pfid, target: { kind: 'merchant', planet: home } });
    ok(po.body.ok && po.body.state.world.pirates.fleets.find((F) => F.id === pfid).target.planet === home, 'Ben sends them after Ann\'s merchants');
    ok(!(await ben.act({ type: 'pirateOrder', fleet: pfid, target: { kind: 'battle', siege: 999999, side: 0 } })).body.ok && !(await ben.act({ type: 'pirateOrder', fleet: pfid, target: 'x' })).body.ok, 'no such battle; nonsense orders refused');
    ok((await ben.act({ type: 'pirateOrder', fleet: pfid, target: null })).body.ok, 'and recalls them');
    ok((await ben.act({ type: 'pirateRename', fleet: pfid, name: 'Black Flag' })).body.ok && !(await ben.act({ type: 'pirateDisband', fleet: pfid })).body.ok, 'renamed; a fleet with ships can\'t be disbanded');
  }

  // ---- 3.0: citizens, species names and pictures (owner, 7 Dec 2026)
  {
    const W0 = (await ann.state()).body.world;
    ok(W0.citizens && W0.species.p0 && W0.species.p1, 'a new game has citizens and a species for each player');
    const home = W0.players[0].home, d0 = W0.citizens[home].d;
    const bd = await ann.act({ type: 'buy', planet: home, kind: 'dome', count: 2 });
    ok(bd.body.ok && bd.body.state?.world?.citizens[home].d >= d0 + 2, 'Ann buys 2 housing domes at home');
    ok(!(await ann.act({ type: 'buy', planet: W0.players[1].home, kind: 'vat', count: 1 })).body.ok, 'not on Ben\'s world');
    ok(!(await ann.act({ type: 'buy', planet: home, kind: 'castle', count: 1 })).body.ok && !(await ann.act({ type: 'buy', planet: 'x', kind: 'dome' })).body.ok, 'bad orders refused');
    // Auto build (22 Dec 2026): the settings go through the server; only your own worlds; nonsense refused.
    const as = await ann.act({ type: 'autoSet', keep: 1000, dome: { on: true, spare: 0 }, vat: { on: false, max: null } });
    ok(as.body.ok && as.body.state?.world?.autob?.[0]?.keep === 1000 && as.body.state.world.autob[0].dome.on, 'Ann switches auto build of domes on, keeping 1,000 cr');
    ok(!(await ann.act({ type: 'autoWorld', planet: W0.players[1].home, dome: { on: true, spare: 5 } })).body.ok && !(await ann.act({ type: 'autoSet', keep: 'lots' })).body.ok && !(await ann.act({ type: 'autoStop', id: 'a999' })).body.ok && !(await ann.act({ type: 'autoAdd', planet: home, kind: 'yard', design: 'x', max: 2 })).body.ok, 'auto build: not on Ben\'s world; nonsense refused');
    ok((await ann.act({ type: 'autoSet', dome: { on: false, spare: 0 } })).body.ok, 'and off again');
    { // on all worlds (28 Dec 2026)
      const dz = encodeDesign(makeDesign('corvette', 3)), all = await ann.act({ type: 'autoAdd', planet: 'all', kind: 'yard', design: dz, max: 1 }), R = all.body.state?.world?.autob?.[0]?.rules?.find((r) => r.planet === null);
      ok(all.body.ok && R?.max === 1 && !(await ann.act({ type: 'autoAdd', planet: null, kind: 'yard', design: dz, max: 1 })).body.ok, 'an auto-build on all her worlds; no world given is still refused');
      ok((await ann.act({ type: 'autoStop', id: R.id })).body.ok, 'and stopped');
    }
    ok(!(await ann.act({ type: 'autoPirate', fleet: 'x999' })).body.ok, 'auto replenish: not a pirate fleet that isn\'t hers');
    ok(!(await ann.act({ type: 'autoPirateAgain', fleet: 'x999', on: true })).body.ok, 'nor sent back to its trade route');
    ok((await ann.act({ type: 'speciesName', name: 'Glorbs' })).body.ok, 'Ann names her species');
    const W1 = (await ben.state()).body.world;
    ok(W1.species.p0.name === 'Glorbs' && W1.species.p1.name !== 'Glorbs', 'everyone sees it; Ben\'s is untouched');
    ok(!(await ben.act({ type: 'speciesName', name: 'glorbs' })).body.ok, 'no two species with one name');
    // Species traits (12 Dec 2026): once each, only your own.
    ok(!(await ann.act({ type: 'trait', trait: 'sneaky' })).body.ok && !(await ann.act({ type: 'trait', trait: 7 })).body.ok, 'no such trait refused');
    ok((await ann.act({ type: 'trait', trait: 'warlords' })).body.ok && (await ben.act({ type: 'trait', trait: 'peaceful' })).body.ok, 'Ann chooses Warlords, Ben Peaceful');
    ok(!(await ann.act({ type: 'trait', trait: 'peaceful' })).body.ok, 'a trait is for good');
    { const Wt = (await ben.state()).body.world; ok(Wt.species.p0.trait === 'warlords' && Wt.species.p1.trait === 'peaceful', 'everyone sees both'); }
    ok(!(await ann.act({ type: 'home', planet: W1.planets.find((P) => P.owner === null).id })).body.ok, 'a militia world is no starting world');
    // A picture: a real 1×1 PNG goes through; it's served back as an image, inert, to players and the admin only.
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const up = await ann.json('POST', '/api/portrait', { data: PNG });
    ok(up.status === 200 && /^[0-9a-f]{12}\.png$/.test(up.body.img), `a PNG is accepted (${up.body.img})`);
    const W2 = (await ben.state()).body.world;
    ok(W2.species.p0.img === up.body.img, 'everyone gets the picture\'s name in the world');
    const url = `/api/portrait/p0/${up.body.img}`, got = await ben.req('GET', url), bytes = Buffer.from(await got.arrayBuffer());
    ok(got.status === 200 && got.headers.get('content-type') === 'image/png' && got.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(got.headers.get('content-security-policy')) && bytes.equals(Buffer.from(PNG, 'base64')), 'Ben gets the same bytes back as image/png, nosniff, sandboxed');
    ok((await client().req('GET', url)).status === 401, 'nobody logged out can see it');
    ok((await ben.req('GET', '/api/portrait/p0/000000000000.png')).status === 404 && (await ben.req('GET', '/api/portrait/p0/../../game.json')).status === 404, 'only the picture the world names');
    ok((await ann.json('POST', '/api/portrait', { data: PNG })).status === 429, 'one upload every few seconds');
    await sleep(3100);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>').toString('base64');
    ok((await ben.json('POST', '/api/portrait', { data: svg })).status === 415, 'an SVG (which can carry scripts) is refused');
    await sleep(3100);
    const head = Buffer.from(PNG, 'base64'); head.writeUInt32BE(5000, 16);
    ok((await ben.json('POST', '/api/portrait', { data: head.toString('base64') })).status === 400, 'a picture bigger than 512×512 is refused');
    await sleep(3100);
    ok((await ben.json('POST', '/api/portrait', { data: Buffer.alloc(70000, 1).toString('base64') })).status === 413, 'a file over 64 KB is refused');
    await sleep(3100);
    ok((await ben.json('POST', '/api/portrait', { data: Buffer.from('MZ this is not a picture at all, it is an exe').toString('base64') })).status === 415, 'anything that isn\'t a PNG, JPEG or WebP is refused');
    // The organiser takes a picture down.
    const boss2 = client();
    await boss2.json('POST', '/api/admin/login', { password: 'admin-test-password' });
    const st = (await boss2.json('GET', '/api/admin/state')).body.game.players;
    ok(st[0].species === 'Glorbs' && st[0].portrait === up.body.img, 'the admin page lists species and pictures');
    ok((await boss2.req('GET', url)).status === 200, 'and the admin can see them');
    const rm = await boss2.json('POST', '/api/admin/remove-portrait', { player: 0 });
    ok(rm.body.ok && !rm.body.game.players[0].portrait, 'the admin removes Ann\'s picture');
    ok(!(await ben.state()).body.world.species.p0.img && (await ben.req('GET', url)).status === 404, 'it\'s gone for everyone');
  }

  // ---- sessions: logout, password reset
  const ben2 = client();
  await ben2.json('POST', '/api/login', { password: pw.Ben });
  ok((await ben2.state()).status === 200, 'a second device logs in');
  await ben2.json('POST', '/api/logout', {});
  ok((await ben2.state()).status === 401, 'logging out ends that session');
  ok((await ben.state()).status === 200, 'but not Ben\'s other session');
  const newBen = passwords(admin('reset-password', 'Ben')).Ben;
  ok(newBen && newBen !== pw.Ben, 'reset-password gives a new password');
  ok((await ben.state()).status === 401, 'resetting a password logs that player out everywhere');
  ok((await ben.json('POST', '/api/login', { password: pw.Ben })).status === 401, 'the old password stops working');
  ok((await ben.json('POST', '/api/login', { password: newBen })).body.player === 1, 'the new one works');
  ok((await ann.state()).status === 200, 'other players stay logged in');

  // ---- guessing passwords: blocked after a few tries from one address
  const guesser = client();
  let last;
  for (let k = 0; k < 9; k++) last = await guesser.json('POST', '/api/login', { password: `guess-${k}-xxxx` });
  ok(last.status === 429 && last.res.headers.get('retry-after'), 'too many wrong passwords from one address are blocked');
  ok((await guesser.json('POST', '/api/login', { password: newBen })).status === 429, 'even the right password, while blocked');
  ok((await client().json('POST', '/api/login', { password: newBen })).status === 200, 'other addresses are unaffected');

  // ---- restart: the world, sessions and time carry on
  ok((await ann.json('GET', '/api/state?cv=0&cm=0')).body.chat.messages.length === 0, 'a new game starts with an empty chat');
  ok((await ann.json('POST', '/api/chat', { to: 'all', text: 'see you after the restart' })).body.ok, 'Ann says something');
  const before = (await ann.state()).body;
  await stopServer();
  await startServer();
  const again = (await ann.state()).body;
  ok(again.me === 0, 'sessions survive a restart');
  ok((await ann.json('GET', '/api/state?cv=0&cm=0')).body.chat.messages[0].text === 'see you after the restart', 'and so do messages');
  ok(again.world.log.some((e) => e.battle?.id === battle.battle.id) && again.gameNow >= before.gameNow, 'the world and its clock survive a restart');
  { // A credit gift shows in the two players' private chat (owner, 21 Dec 2026), made by the server. (Here at the end: the
    // checks above expect an empty chat.)
    const chatOf = async (c) => (await c.json('GET', '/api/state?cv=0&cm=0')).body.chat;
    const gift = await ann.act({ type: 'gift', player: 1, amount: 123 });
    ok(gift.body.ok, `Ann sends Ben 123 cr ${gift.body.error ?? ''}`);
    const gm = (await chatOf(ben)).messages.find((m) => m.gift);
    ok(gm && gm.gift === 123 && gm.from === 0 && gm.to === 1, 'Ben sees the gift in his chat with Ann');
    ok((await chatOf(ann)).messages.some((m) => m.gift === 123 && m.to === 1), 'so does Ann');
    ok(!(await ann.json('POST', '/api/chat', { to: 1, text: 'fake', gift: 99999 })).body.message.gift, 'a typed message can\'t pretend to be a gift');
  }
  { // Saved designs kept on the server (owner, 26 Dec 2026): each player's own, by their session.
    const d = { ...encodeDesign({ ...makeDesign('destroyer', 3), name: 'Keeper' }), savedAt: 1000 };
    ok((await client().json('GET', '/api/library')).status === 401, 'no saved designs without logging in');
    const put = await ann.json('POST', '/api/library/put', { design: d });
    ok(put.body.ok && /^[0-9a-f]{16}$/.test(put.body.id), `Ann saves a design on the server ${put.body.error ?? ''}`);
    const ix = (await ann.json('GET', '/api/library')).body;
    ok(ix.ok && ix.player === 0 && /^[0-9a-f]{16}$/.test(ix.epoch) && ix.designs.length === 1 && ix.designs[0].name === 'Keeper' && ix.designs[0].savedAt === 1000, 'and it is in her list');
    const got = (await ann.json('GET', `/api/library/${put.body.id}`)).body;
    ok(got.name === 'Keeper' && got.cells === d.cells && got.w === d.w, 'she gets it back whole');
    ok(existsSync(join(DATA, 'designs', 'p0', `${put.body.id}.json.gz`)), 'it is a file in the data folder');
    ok((await ben.json('GET', '/api/library')).body.designs.length === 0 && (await ben.json('GET', `/api/library/${put.body.id}`)).status === 404, 'Ben neither sees nor gets it');
    ok(!(await ann.json('POST', '/api/library/put', { design: { ...d, name: 'Broken', cells: 'AAAA' } })).body.ok, 'a design whose cells don\'t fit its size is refused');
    ok((await ann.json('POST', '/api/library/put', { design: { ...d, savedAt: 2000 } })).body.ok && (await ann.json('GET', '/api/library')).body.designs.length === 1, 'saving the same name again replaces it');
    ok((await ann.json('POST', '/api/library/delete', { name: 'Keeper' })).body.ok, 'she deletes it');
    const ix2 = (await ann.json('GET', '/api/library')).body;
    ok(ix2.designs.length === 0 && ix2.gone.length === 1 && ix2.gone[0].name === 'Keeper', 'and the server remembers that it was deleted');
  }
  ok(/running/.test((() => { try { admin('new-game', '--players', 'X,Y', '--force'); return ''; } catch (e) { return String(e.stderr); } })()), 'new-game refuses while the server runs');
} finally {
  if (server && server.exitCode === null) await stopServer();
  rmSync(DATA, { recursive: true, force: true });
}
console.log(`server: ${checks} checks passed`);
