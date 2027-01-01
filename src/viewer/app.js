// Replay viewer app: resolves a battle in the browser (same sim code the server will run),
// packs it into the replay format, loads it back, and plays it.

import { makeScenario } from '../shared/designs.js';
import { Battle, DT } from '../sim/battle.js';
import { packReplay } from '../shared/replayFormat.js';
import { ReplayModel } from './model.js';
import { Renderer, TEAM, applyColors } from './renderer.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
let renderer;
try { renderer = new Renderer(canvas); } catch (err) { $('progress-title').textContent = err.message; throw err; }

const cam = { x: 0, y: 0, zoom: 1 };
let model = null, t = 0, playing = true, speed = 1, last = performance.now();
let fps = 60, frames = 0, fpsT = performance.now(), drawMs = 0;
const info = { computeMs: 0, raw: 0, gz: 0, blocks: 0 };

// ------------------------------------------------------------ starfield (static, parallax via CSS)
(function stars() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  let s = 12345;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 420; i++) {
    const b = r(), sz = b > 0.97 ? 1.6 : b > 0.85 ? 1.1 : 0.7;
    g.fillStyle = `rgba(${200 + r() * 55 | 0},${210 + r() * 45 | 0},255,${0.25 + b * 0.6})`;
    g.fillRect(r() * 512, r() * 512, sz, sz);
  }
  document.documentElement.style.setProperty('--stars', `url(${c.toDataURL()})`);
})();

// ------------------------------------------------------------ resolve a battle
async function resolve() {
  const perSide = Number($('ships').value), seed = Number($('seed').value) || 1;
  playing = false;
  $('progress').hidden = false;
  $('resolve').disabled = true;
  const scen = makeScenario({ perSide, seed });
  info.blocks = scen.ships.reduce((n, s) => n + scen.designs[s.design].cells.reduce((k, c) => k + (c ? 1 : 0), 0), 0);
  $('progress-title').textContent = `Resolving ${(perSide * 2).toLocaleString()} ships · ${info.blocks.toLocaleString()} blocks`;
  await frame();
  const b = new Battle({ ...scen, seed });
  const t0 = performance.now();
  while (!b.done) {
    const sliceEnd = performance.now() + 30;
    while (!b.done && performance.now() < sliceEnd) b.step();
    $('progress-detail').textContent = `${(b.tick * DT).toFixed(1)} s simulated · ${b.teamAlive[0]} vs ${b.teamAlive[1]} ships left · ${b.P.n} rounds in flight`;
    $('progress-bar').style.width = `${Math.min(100, (b.tick / b.maxTicks) * 100)}%`;
    await frame();
  }
  info.computeMs = performance.now() - t0;
  $('progress-detail').textContent = 'Packing replay';
  await frame();
  const rep = b.toReplay();
  await show(packReplay(rep.meta, rep.cols));
  $('resolve').disabled = false;
}

/** Play a packed replay (from the sim above, or handed over by the ship designer). */
let sideCol = TEAM.map((T) => T.accent), pendingSides = null, pendingNames = null;

/** One header block per side (two by default; free-for-all battles have more). */
function buildSides(n, names) {
  const box = document.querySelector('.sides');
  if (n === 2 && !names) return;
  const old = [...box.querySelectorAll('.side small')].map((el) => el.textContent);
  box.classList.toggle('many', n > 3);
  box.innerHTML = Array.from({ length: n }, (_, k) => `<div class="side"><small></small><strong id="alive${k}">0</strong><em>ships</em><div class="meter"><i id="meter${k}"></i></div></div>`).join('');
  box.querySelectorAll('.side small').forEach((el, k) => { el.textContent = names?.[k] ?? old[k] ?? `Side ${k + 1}`; });
}
// ------------------------------------------------------------ opening a replay, step by step
// Owner, 3 Dec 2026: friends thought big replays wouldn't load ("it's just taking a long time after
// clicking watch"). Each step of opening one gets a row with its own bar: the download (when the page
// that hosts the viewer reports it, see 'lsb-progress'), then ReplayModel's steps, then the first frame.
const STEPS = [
  ['download', 'Downloading the battle'],
  ['unpack', 'Unpacking'],
  ['ships', 'Building the ships'],
  ['wrecks', 'Wrecks and damage'],
  ['shots', 'Shots and explosions'],
  ['aims', 'Aiming the turrets'],
  ['overview', 'Battle overview'],
  ['draw', 'Drawing the first frame'],
];
// Share of the work after the download, measured on a 3,000-ship replay (wrecks and shots are most of it).
const WEIGHT = { unpack: 2, ships: 15, wrecks: 45, shots: 28, aims: 5, overview: 2, draw: 3 };
const steps = { on: false, dl: null, state: {}, ms: {}, t0: 0 };
const mbs = (n) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
function stepsShow() {
  if (!steps.on) {
    steps.on = true;
    $('steps').innerHTML = STEPS.map(([id, label]) => `<li data-step="${id}"><span class="ic" aria-hidden="true">○</span><span>${label}</span><span class="sd"></span><span class="sb"><i></i></span></li>`).join('');
    $('steps').hidden = false;
  }
  const list = STEPS.filter(([id]) => id !== 'download' || steps.dl);
  let doneW = 0, allW = 0, k = 0, cur = null;
  list.forEach(([id], i) => {
    const li = $('steps').querySelector(`[data-step="${id}"]`), st = steps.state[id] || 'todo';
    li.hidden = false;
    li.className = st === 'now' ? `now${id === 'download' && steps.dl?.total ? '' : ' busy'}` : st;
    li.querySelector('.ic').textContent = st === 'done' ? '✓' : st === 'now' ? '▸' : '○';
    let d = '';
    if (id === 'download' && steps.dl) {
      const { got, total } = steps.dl;
      d = total ? `${mbs(got)} of ${mbs(total)}` : mbs(got);
      li.querySelector('.sb i').style.width = st === 'done' ? '100%' : total ? `${Math.min(100, (got / total) * 100)}%` : '';
    } else if (st === 'done' && steps.ms[id] >= 100) d = `${(steps.ms[id] / 1000).toFixed(1)} s`;
    li.querySelector('.sd').textContent = d;
    if (st === 'now') { cur = i; k = i; }
    if (id !== 'download') { allW += WEIGHT[id]; if (st === 'done') doneW += WEIGHT[id]; }
  });
  $('steps').querySelector('[data-step="download"]').hidden = !steps.dl;
  // Overall bar: the download is half of it when there is one (on a phone it's usually the slow part).
  const dl = steps.dl ? (steps.state.download === 'done' ? 1 : steps.dl.total ? Math.min(1, steps.dl.got / steps.dl.total) : 0) : null;
  const rest = allW ? doneW / allW : 0;
  $('progress-bar').style.width = `${(dl === null ? rest : dl * 0.5 + rest * 0.5) * 100}%`;
  if (cur !== null) $('progress-detail').textContent = `Step ${k + 1} of ${list.length} · ${list[k][1]}`;
}
function stepNow(id) {
  for (const [s2] of STEPS) if (s2 === id) break; else if (steps.state[s2] !== 'done' && (s2 !== 'download' || steps.dl)) steps.state[s2] = 'done';
  steps.state[id] = 'now';
  stepsShow();
}
function stepDone(id, ms) { steps.state[id] = 'done'; steps.ms[id] = ms; stepsShow(); }
/** Let the browser paint the progress card before the next (busy) step. Not rAF alone: a hidden tab never runs it. */
const paint = () => new Promise((r) => { let go = false; const f = () => { if (!go) { go = true; setTimeout(r, 0); } }; requestAnimationFrame(f); setTimeout(f, 120); });

async function show(bytes) {
  info.raw = bytes.length;
  info.gz = 0;
  gzipSize(bytes).then((n) => { info.gz = n; });
  $('progress').hidden = false;
  $('progress-title').textContent = 'Loading the replay';
  if (bytes.length > 30e6) $('progress-note').textContent = `A big battle (${mbs(bytes.length)}): this can take a minute, longer on a phone.`;
  // Load from the packed bytes, exactly like a downloaded replay, painting the progress card between steps.
  const m = await ReplayModel.load(bytes, async (id) => { stepNow(id); await paint(); }, stepDone);
  stepNow('draw');
  await paint();
  const d0 = performance.now();
  model = m;
  if (m.meta.cut) { // a battle too big to record whole (battle.js REPLAY_MAX, 27 Dec 2026): the replay stops part way and says so
    const mmss = (ticks) => { const s = Math.round(ticks * m.dt); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    document.querySelector('.brand span').textContent = `Too big to record whole: the replay stops at ${mmss(m.meta.ticks)}. The battle went on to ${mmss(m.meta.cut.ticks)}.`;
  }
  if (m.meta.scale > 1) { // a battle too big to work out whole, fought smaller (battleSetup.js scaleGroups, 27 Dec 2026)
    const el = document.querySelector('.brand span'), k = m.meta.scale >= 10 ? Math.round(m.meta.scale) : Math.round(m.meta.scale * 10) / 10;
    el.textContent = `Fought at 1/${k} of its size: each ship here stands for about ${k}.` + (m.meta.cut ? ' ' + el.textContent : '');
  }
  if (m.meta.whole) document.querySelector('.brand span').textContent = `The whole battle: all ${(m.meta.ships || m.meta.shipCount).toLocaleString()} ships.`; // 28 Dec 2026: src/sim/fleet.js (ships: fought in wings, 30 Dec)
  buildSides(model.teams, pendingNames);
  if (model.meta.horror && model.meta.horror.team < model.teams) { // 8 Dec 2026: the interdimensional horrors' own side
    const box = document.querySelectorAll('.sides .side')[model.meta.horror.team];
    if (box) { box.querySelector('small').textContent = 'Horrors'; const H = model.meta.horror, some = model.meta.whole && !H.count && H.spawned > model.startCount[H.team]; box.querySelector('em').textContent = some ? `drawn, of ${H.spawned.toLocaleString()} horrors` : 'horrors'; } // (big battles recorded before 2 Jan 2027 only know the total)
  }
  document.querySelector('.sides').style.visibility = '';
  sideCol = applyColors(model, pendingSides);
  for (let k = 0; k < model.teams; k++) { $(`meter${k}`).style.background = sideCol[k]; $(`alive${k}`).style.color = sideCol[k]; }
  $('scrub').max = model.ticks;
  drawStrength();
  // Open close enough to see individual blocks, centred on the line of contact.
  fitView();
  // Phones (under 760 px wide, or a touch screen on its side) open on the whole battle instead:
  // that close in, a phone showed empty space between the fleets. Computers open as before.
  const phone = canvas.clientWidth < 760 || matchMedia('(pointer: coarse) and (max-height: 500px)').matches;
  if (!phone) cam.zoom = Math.max(cam.zoom, 2.2);
  t = 0; playing = true; setPlayIcon();
  if (m.meta.whole && m.laser.n + m.death.n) { // a battle this size can be 100,000 blocks across: open where, and just before, the shooting starts
    const L = m.laser, S = m.shell, X = [], Y = []; let first = Infinity;
    for (const [q, at] of [[L, L.t], [S, S.t0], [m.missile, m.missile.t0]]) for (let i = 0; i < Math.min(q.n, 300); i++) { X.push(q.x || q.x0 ? (q.x || q.x0)[i] : 0); Y.push((q.y || q.y0)[i]); first = Math.min(first, at[i]); }
    if (X.length) { X.sort((a, b) => a - b); Y.sort((a, b) => a - b); cam.x = X[X.length >> 1]; cam.y = Y[Y.length >> 1]; if (!phone) cam.zoom = 0.7; t = Math.max(0, first - 60); }
  }
  renderer.draw(model, 0, cam); // the first frame builds what the renderer caches, so it's a step of its own
  stepDone('draw', performance.now() - d0);
  $('progress').hidden = true;
}

const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function gzipSize(bytes) {
  if (typeof CompressionStream === 'undefined') return 0;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

function fitView() {
  const b = model.bounds, w = canvas.clientWidth, h = canvas.clientHeight;
  cam.x = (b.minX + b.maxX) / 2; cam.y = (b.minY + b.maxY) / 2;
  cam.zoom = Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY)) * 0.95;
}

// ------------------------------------------------------------ main loop
function loop(now) {
  const dtReal = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (model) {
    if (playing) {
      t += (dtReal / DT) * speed;
      if (t >= model.ticks) { t = model.ticks; playing = false; setPlayIcon(); }
    }
    const d0 = performance.now();
    renderer.draw(model, t, cam);
    drawMs = performance.now() - d0; // time spent preparing the frame (for checking big replays)
    $('scrub').value = t;
    if (frames % 6 === 0) { updateHud(); drawMinimap(); }
  }
  document.documentElement.style.setProperty('--sx', `${-cam.x * 0.15}px`);
  document.documentElement.style.setProperty('--sy', `${-cam.y * 0.15}px`);
  frames++;
  if (now - fpsT > 500) { fps = (frames * 1000) / (now - fpsT); frames = 0; fpsT = now; }
  requestAnimationFrame(loop);
}

const fmtT = (ticks) => {
  const s = ticks * DT, m = Math.floor(s / 60);
  return `${m}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};
const mb = (n) => (n ? `${(n / 1e6).toFixed(2)} MB` : '…');

function updateHud() {
  const sec = Math.min(model.strength[0].length - 1, Math.floor(t * DT));
  for (let team = 0; team < model.teams; team++) {
    const alive = model.strength[team][sec], start = model.startCount[team] || 1;
    $(`alive${team}`).textContent = `${alive.toLocaleString()}`;
    $(`meter${team}`).style.width = `${(alive / start) * 100}%`;
    if (model.horrorsDrawn && team === model.meta.horror.team) { const em = $(`alive${team}`).nextElementSibling, txt = `horrors, ${model.horrorsDrawn[sec].toLocaleString()} drawn`; if (em.textContent !== txt) em.textContent = txt; }
  }
  $('time').textContent = `${fmtT(t)} / ${fmtT(model.ticks)}`;
  const s = renderer.stats;
  $('st-compute').textContent = `${(info.computeMs / 1000).toFixed(1)} s for ${(model.ticks * DT).toFixed(0)} s of battle`;
  $('st-size').textContent = `${mb(info.gz)} gzip (${mb(info.raw)} raw)`;
  $('st-draw').textContent = `${s.blocks.toLocaleString()} blocks · ${s.effects.toLocaleString()} fx`;
  $('st-fps').textContent = `${fps.toFixed(0)} fps · ${s.ships.toLocaleString()} ships on screen`;
  $('st-zoom').textContent = cam.zoom < 0.9 ? 'Fleet view (zoom in for blocks)' : `${cam.zoom.toFixed(1)} px per block`;
}

// ------------------------------------------------------------ timeline + strength graph
function drawStrength() {
  const c = $('strength'), dpr = Math.min(2, devicePixelRatio || 1);
  c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
  const g = c.getContext('2d'), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  const max = Math.max(1, ...model.startCount);
  const n = model.strength[0].length;
  model.startCount.forEach((_, team) => {
    const col = sideCol[team];
    g.beginPath();
    for (let k = 0; k < n; k++) {
      const x = (k / (n - 1)) * W, y = H - (model.strength[team][k] / max) * (H - 4 * dpr) - 2 * dpr;
      k ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = col; g.globalAlpha = 0.9; g.lineWidth = 1.5 * dpr; g.stroke();
    g.lineTo(W, H); g.lineTo(0, H); g.closePath();
    g.globalAlpha = 0.12; g.fillStyle = col; g.fill();
  });
  g.globalAlpha = 1;
}

$('scrub').addEventListener('input', (e) => { t = Number(e.target.value); });
const setPlayIcon = () => { $('play').textContent = playing ? 'Pause' : 'Play'; $('play').setAttribute('aria-pressed', String(playing)); };
$('play').addEventListener('click', () => {
  if (!model) return;
  if (!playing && t >= model.ticks) t = 0;
  playing = !playing; setPlayIcon();
});
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => {
  speed = Number(b.dataset.speed);
  document.querySelectorAll('[data-speed]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
}));
$('resolve').addEventListener('click', resolve);
$('fit').addEventListener('click', () => model && fitView());
addEventListener('resize', () => model && drawStrength());
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
  if (e.code === 'ArrowRight') t = Math.min(model.ticks, t + 50);
  if (e.code === 'ArrowLeft') t = Math.max(0, t - 50);
});

// ------------------------------------------------------------ camera: drag, wheel, pinch
const pointers = new Map();
let pinch0 = null;
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
canvas.addEventListener('pointerup', (e) => { pointers.delete(e.pointerId); pinch0 = null; });
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinch0 = null; });
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  if (pointers.size === 1) { cam.x -= (e.clientX - p.x) / cam.zoom; cam.y -= (e.clientY - p.y) / cam.zoom; }
  p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch0);
    pinch0 = d;
  }
});
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
function zoomAt(sx, sy, k) {
  const r = canvas.getBoundingClientRect();
  const wx = cam.x + (sx - r.left - r.width / 2) / cam.zoom, wy = cam.y + (sy - r.top - r.height / 2) / cam.zoom;
  cam.zoom = Math.max(0.05, Math.min(40, cam.zoom * k));
  cam.x = wx - (sx - r.left - r.width / 2) / cam.zoom; cam.y = wy - (sy - r.top - r.height / 2) / cam.zoom;
}

// ------------------------------------------------------------ minimap
const mm = $('minimap'), mg = mm.getContext('2d');
const tr = { x: 0, y: 0, a: 0 };
function mmScale() {
  const b = model.bounds, pad = 1.6;
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const s = Math.min(mm.width / ((b.maxX - b.minX) * pad), mm.height / ((b.maxY - b.minY) * pad));
  return { cx, cy, s };
}
function drawMinimap() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (mm.width !== mm.clientWidth * dpr) { mm.width = mm.clientWidth * dpr; mm.height = mm.clientHeight * dpr; }
  const { cx, cy, s } = mmScale(), W = mm.width, H = mm.height;
  mg.clearRect(0, 0, W, H);
  for (const e of model.ents) {
    if (e.kind !== 0 || t >= e.t1) continue;
    model.transform(e, t, tr);
    mg.fillStyle = e.look ? e.look.accent : sideCol[e.team];
    const sz = Math.max(1.2 * dpr, (e.wing ? e.wing.S.r * 1.3 : e.radius) * s * 0.8);
    mg.fillRect(W / 2 + (tr.x - cx) * s - sz / 2, H / 2 + (tr.y - cy) * s - sz / 2, sz, sz);
  }
  const vw = canvas.clientWidth / cam.zoom, vh = canvas.clientHeight / cam.zoom;
  mg.strokeStyle = 'rgba(230,238,255,0.8)'; mg.lineWidth = dpr;
  mg.strokeRect(W / 2 + (cam.x - vw / 2 - cx) * s, H / 2 + (cam.y - vh / 2 - cy) * s, vw * s, vh * s);
}
function minimapJump(e) {
  if (!model) return;
  const r = mm.getBoundingClientRect(), dpr = mm.width / r.width, { cx, cy, s } = mmScale();
  cam.x = cx + ((e.clientX - r.left) * dpr - mm.width / 2) / s;
  cam.y = cy + ((e.clientY - r.top) * dpr - mm.height / 2) / s;
}
mm.addEventListener('pointerdown', (e) => { mm.setPointerCapture(e.pointerId); minimapJump(e); });
mm.addEventListener('pointermove', (e) => { if (e.buttons) minimapJump(e); });

requestAnimationFrame(loop);
// Shown by the ship designer's test battle (inside its overlay, or opened as viewer.html#replay):
// the designer posts the packed replay.
const host = window.parent !== window ? window.parent : location.hash === '#replay' ? window.opener : null;
if (host) {
  document.querySelector('.setup').hidden = true; // the designer resolved this battle; no demo controls
  document.querySelector('.brand b').textContent = 'Test battle';
  $('progress').hidden = false;
  $('progress-title').textContent = 'Loading the replay';
  document.querySelector('.sides').style.visibility = 'hidden'; // no made-up side names while it loads
  addEventListener('message', (e) => {
    // The page hosting the viewer reports the download (owner, 3 Dec 2026): { got, total } bytes, total 0 if unknown.
    if (e.data?.type === 'lsb-progress' && !model) {
      steps.dl = { got: +e.data.got || 0, total: +e.data.total || 0 };
      if (typeof e.data.title === 'string' && e.data.title) document.querySelector('.brand b').textContent = e.data.title;
      if (steps.state.download !== 'done') stepNow('download'); else stepsShow();
      return;
    }
    if (!e.data || e.data.type !== 'lsb-replay') return;
    if (steps.dl) { steps.dl.got = steps.dl.total || steps.dl.got; stepDone('download', 0); }
    document.querySelectorAll('.side small').forEach((el, k) => { if (e.data.sides?.[k]) el.textContent = e.data.sides[k]; });
    if (e.data.title) document.querySelector('.brand b').textContent = e.data.title;
    info.computeMs = e.data.computeMs || 0;
    pendingSides = e.data.sideColors || null;
    pendingNames = Array.isArray(e.data.teams) && e.data.teams.length ? e.data.teams : null;
    // A replay that can't be opened says so instead of sitting on "Loading" for ever.
    const fail = (err) => {
      console.error(err);
      model = null;
      $('progress-title').textContent = 'This replay couldn\'t be opened';
      $('progress-detail').textContent = `Please send this to the game's owner: ${err?.message || err}`;
    };
    // The designer sends a Blob (30 Nov 2026), the galaxy page the bytes.
    if (e.data.blob) e.data.blob.arrayBuffer().then((buf) => show(new Uint8Array(buf))).catch(fail);
    else show(new Uint8Array(e.data.bytes)).catch(fail);
  });
  host.postMessage({ type: 'lsb-viewer-ready' }, '*');
} else resolve();

// Small hook for debugging and automated screenshots.
window.battleViewer = { get model() { return model; }, get drawMs() { return drawMs; }, renderer, cam, seek: (v) => { t = v; playing = false; setPlayIcon(); } };
