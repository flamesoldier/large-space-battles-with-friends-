// WebGL2 renderer: every block, shot, beam and spark is one instanced quad.
// Two draw calls per frame (opaque hull blocks, then additive glow effects).
// Per-frame CPU work is filling one Float32Array, with viewport culling and a
// level-of-detail switch that draws a whole ship as one quad when blocks are < ~1px.

import { BT, DRAGON, HORROR_MOUTHS, HORROR_MOUTH_R, horrorMouthAngle } from '../shared/blocks.js';
import { hash01 } from '../shared/rng.js';
import { lowerBound, fighterAt, creatureAt, creatureDist, creatureTimeAt, FIGHTER_POST } from './model.js';
import { riftParticle, RIFT_W } from '../shared/rift.js';
import { recolor } from '../world/rules.js';

const VS = `#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec3 posA;
layout(location=2) in vec3 sizeShape;
layout(location=3) in vec4 color;
uniform vec2 uCam; uniform vec2 uScale;
out vec2 vUV; out vec4 vCol; flat out highp float vShape; flat out float vAng; flat out highp vec2 vSize;
void main(){
  float c = cos(posA.z), s = sin(posA.z);
  // Detailed hull blocks (shape > 9.5) are always 0.5 a side, so their size slot carries a turning
  // turret's aim (ship-local radians) and ticks since it fired instead (flak and plasma, 22 Nov 2026).
  vec2 l = corner * (sizeShape.z > 9.5 ? vec2(0.5) : sizeShape.xy);
  vec2 w = posA.xy + vec2(l.x*c - l.y*s, l.x*s + l.y*c);
  gl_Position = vec4((w - uCam) * uScale, 0.0, 1.0);
  vUV = corner; vCol = color; vShape = sizeShape.z; vAng = posA.z; vSize = sizeShape.xy;
}`;

const FS = `#version 300 es
precision mediump float;
precision highp int; // shape codes run past 2^15: phones' mediump ints could garble them (22 Nov 2026)
in vec2 vUV; in vec4 vCol; flat in highp float vShape; flat in float vAng; flat in highp vec2 vSize; out vec4 o;
uniform float uDet;   // 0..1: how much fine detail to draw (by on-screen block size)
uniform highp float uTime;  // replay time in ticks, for glows that pulse (minutes of ticks: too big for mediump)
// Detailed hull block. Shape code = 10 + (type & 15) + 16 * open-sides mask + 256 * var + 2^22 (DEAD_BIT) if
// (type 0 is the rift engine, BT.RIFT = 16: empty cells are never drawn, and var needs 14 bits for its 100x100 unit);
// it's debris; var is 0..7 for variety, or for plasma cannon blocks u * 10 + v, the block's
// place in its 10x10 unit (the whole unit is drawn as one machine). Edges facing open space get a bevel lit from the upper left of the
// world and a dark outline, so a hull reads as solid plating instead of a grid of tiles; each
// block type has its own surface (plates, rivets, truss, nozzle, lens, turret, tubes, coils).
vec2 rotd(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c + v.y * s, -v.x * s + v.y * c); } // into a gun's own frame (barrels along +x)
float dgH(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); } // the Inferno horror's burning wings (14 Dec 2026): smooth noise
float dgN(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(dgH(i), dgH(i + vec2(1.0, 0.0)), f.x), mix(dgH(i + vec2(0.0, 1.0)), dgH(i + vec2(1.0, 1.0)), f.x), f.y); }
// The horror summoning units' detail (redrawn 14 Dec 2026): distance to a segment, and one engraved rune of a ring of n
// (radial band r0..r1; seed picks the alphabet): a stem, a bar and sometimes a slash, chosen per rune.
float hzSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
float hzRune(float R, float ang, float r0, float r1, float n, float seed) {
  float a = ang / 6.2832 * n, k = floor(a), u = fract(a), v = (R - r0) / (r1 - r0);
  if (v < 0.0 || v > 1.0 || u < 0.18 || u > 0.82) return 0.0;
  float h1 = dgH(vec2(k, seed)), h2 = dgH(vec2(k, seed + 1.7)), h3 = dgH(vec2(k, seed + 3.1)), w = 0.1;
  float sx = h1 < 0.33 ? 0.3 : h1 < 0.66 ? 0.5 : 0.7;
  float g = 1.0 - smoothstep(w * 0.55, w, abs(u - sx));
  float by = 0.2 + 0.6 * floor(h2 * 3.0) * 0.5;
  g = max(g, (1.0 - smoothstep(w * 0.55, w, abs(v - by))) * step(0.25, u) * step(u, 0.75));
  if (h3 > 0.45) { float t = h3 > 0.72 ? u : 1.0 - u; g = max(g, (1.0 - smoothstep(w * 0.55, w, abs(v - (t - 0.2) / 0.6) * 0.7)) * step(0.25, u) * step(u, 0.75)); }
  if (h2 > 0.8) g = max(g, 1.0 - smoothstep(0.07, 0.12, length(vec2(u - (1.0 - sx), v - 0.82))));
  return g;
}
vec3 hullBlock(int code, vec2 p) {
  int type = code & 15, mask = (code >> 4) & 15, var = (code >> 8) & 16383, hv = var & 7;
  bool dead = code >= 4194304;
  float c = cos(vAng), s = sin(vAng);
  vec2 Lw = vec2(-0.6, -0.8);
  vec2 L = vec2(Lw.x * c + Lw.y * s, -Lw.x * s + Lw.y * c); // light in block space
  vec3 col = vCol.rgb * (0.94 + 0.02 * float(hv));
  float lit = 1.0, ol = 0.0, b;
  if ((mask & 1) == 0) { b = smoothstep(0.45, 1.0, p.x);  lit += b * (L.x * 0.5 - 0.1);  ol = max(ol, smoothstep(0.80, 0.9, p.x)); }
  if ((mask & 2) == 0) { b = smoothstep(0.45, 1.0, -p.x); lit += b * (-L.x * 0.5 - 0.1); ol = max(ol, smoothstep(0.80, 0.9, -p.x)); }
  if ((mask & 4) == 0) { b = smoothstep(0.45, 1.0, p.y);  lit += b * (L.y * 0.5 - 0.1);  ol = max(ol, smoothstep(0.80, 0.9, p.y)); }
  if ((mask & 8) == 0) { b = smoothstep(0.45, 1.0, -p.y); lit += b * (-L.y * 0.5 - 0.1); ol = max(ol, smoothstep(0.80, 0.9, -p.y)); }
  float d = uDet, r = length(p), sh = dot(p, L);
  lit -= smoothstep(0.86, 1.0, max(abs(p.x), abs(p.y))) * 0.08 * d; // faint seams between plates
  vec3 glow = vec3(0.0);
  if (type == 1) {        // hub: glowing core
    float core = 1.0 - smoothstep(0.15, 0.6, r);
    float pulse = dead ? 0.0 : 0.75 + 0.25 * sin(uTime * 0.35);
    lit *= 0.75 + 0.25 * smoothstep(0.75, 0.6, r);
    glow = mix(col, vec3(1.0), 0.5) * core * pulse * d;
  } else if (type == 2) { // armour: plate with rivets in the corners
    float rv = 1.0 - smoothstep(0.06, 0.12, length(abs(p) - 0.66));
    lit += (rv * (0.12 - sh * 0.2) - sh * 0.04) * d;
  } else if (type == 3) { // heavy armour: raised inner plate, groove, rivets
    float m = max(abs(p.x), abs(p.y));
    float groove = smoothstep(0.5, 0.56, m) * (1.0 - smoothstep(0.62, 0.68, m));
    float rv = 1.0 - smoothstep(0.05, 0.1, length(abs(p) - 0.78));
    lit += (step(m, 0.56) * (0.06 - sh * 0.06) - groove * 0.25 + rv * 0.15) * d;
  } else if (type == 4 && var >= 16) { // cloning vats (merchant ships, 7 Dec 2026): a round green tank in a dark cradle
    float tank = 1.0 - smoothstep(0.52, 0.6, r), rim = smoothstep(0.52, 0.58, r) * (1.0 - smoothstep(0.64, 0.7, r));
    lit *= mix(1.0, 0.55 + tank * 0.35 + rim * 0.5 - sh * 0.15 * tank, d);
    if (!dead) glow = vec3(0.25, 0.85, 0.5) * tank * (0.35 + 0.15 * sin(uTime * 0.2 + float(hv))) * d;
  } else if (type == 4 && var >= 8) { // cargo hold (merchant ships, 7 Dec 2026): a wooden crate, planks and a cross brace
    float plank = 1.0 - smoothstep(0.03, 0.07, abs(fract(p.y * 1.5 + 0.5) - 0.5));
    float br = 1.0 - smoothstep(0.06, 0.11, abs(p.x - p.y));
    float edge = smoothstep(0.7, 0.78, max(abs(p.x), abs(p.y)));
    lit *= mix(1.0, 0.9 - plank * 0.18 + br * 0.14 + edge * 0.12 - sh * 0.05, d);
  } else if (type == 4) { // frame: open truss, X braces over a dark interior
    float br = min(abs(p.x - p.y), abs(p.x + p.y));
    float bar = 1.0 - smoothstep(0.08, 0.14, br);
    lit *= mix(1.0, 0.78 + 0.22 * bar, d);
  } else if (type == 5 && var >= 16) { // unit thrusters (15 Dec 2026): one big nozzle across a 2x2 mega (var 16+), 3x3 giga (24+) or 4x4 tera (40+)
    bool tera = var >= 40, giga = var >= 24;
    int n = tera ? 4 : giga ? 3 : 2, pos = var - (tera ? 40 : giga ? 24 : 16);
    vec2 P = ((vec2(float(pos / n), float(pos - (pos / n) * n)) + p * 0.5 + 0.5) / float(n) - 0.5) * 2.0; // -1..1 across the unit
    float R = length(P);
    float r1 = smoothstep(0.80, 0.85, R) * (1.0 - smoothstep(0.9, 0.95, R));
    float r2 = smoothstep(0.60, 0.65, R) * (1.0 - smoothstep(0.7, 0.75, R));
    float r3 = giga ? smoothstep(0.40, 0.45, R) * (1.0 - smoothstep(0.5, 0.55, R)) : 0.0;
    lit *= mix(1.0, 0.42 + r1 * 0.8 + r2 * 0.6 + r3 * 0.6 - dot(P, L) * 0.1, d);
    float r4 = tera ? smoothstep(0.24, 0.29, R) * (1.0 - smoothstep(0.33, 0.38, R)) : 0.0;
    lit *= mix(1.0, 1.0 + r4 * 0.5, d);
    vec3 hot = tera ? vec3(0.5, 0.95, 1.0) : giga ? vec3(0.85, 0.55, 1.0) : vec3(0.55, 0.7, 1.0);
    if (!dead) glow = (hot * (1.0 - smoothstep(0.0, giga ? 0.4 : 0.55, R)) + vec3(0.95) * (1.0 - smoothstep(0.0, 0.2, R))) * d;
  } else if (type == 5 && var >= 8) { // mega thruster (22 Nov 2026): heavier housing, two rings, a blue-white core
    float ring = smoothstep(0.66, 0.72, r) * (1.0 - smoothstep(0.8, 0.86, r));
    float ring2 = smoothstep(0.44, 0.5, r) * (1.0 - smoothstep(0.56, 0.62, r));
    lit *= mix(1.0, 0.45 + ring * 0.8 + ring2 * 0.6 - sh * 0.1, d);
    if (!dead) glow = (vec3(0.55, 0.7, 1.0) * (1.0 - smoothstep(0.0, 0.46, r)) + vec3(0.9) * (1.0 - smoothstep(0.0, 0.18, r))) * d;
  } else if (type == 5) { // thruster: housing with a nozzle, hot inside
    float ring = smoothstep(0.42, 0.5, r) * (1.0 - smoothstep(0.62, 0.7, r));
    lit *= mix(1.0, 0.55 + ring * 0.7 - sh * 0.1, d);
    if (!dead) glow = vec3(1.0, 0.55, 0.2) * (1.0 - smoothstep(0.0, 0.42, r)) * 0.9 * d;
  } else if (type == 6) { // laser (20 Nov 2026, second look): a glowing crystal between two slim emitter rails, energy running along them to a bright tip; no round turret, so it never reads as a cannon
    float ga = float(var & 7) * 0.7853982;
    vec2 r = rotd(p, ga), rL = rotd(L, ga);
    float base = 0.32 + 0.04 * step(0.5, fract((p.x + p.y) * 2.5));
    // dark faceted cradle round the crystal
    float cradle = 1.0 - smoothstep(0.62, 0.68, abs(r.x + 0.2) * 0.75 + abs(r.y) * 1.1);
    base = mix(base, 0.5 - dot(r, rL) * 0.5, cradle);
    // two slim rails out to the hull edge
    float ry = abs(r.y) - 0.22;
    float rail = step(abs(ry), 0.06) * step(-0.1, r.x) * step(r.x, 0.97);
    base = mix(base, 0.55 + 0.5 * (1.0 - (ry / 0.06) * (ry / 0.06)) - rL.y * sign(r.y) * 0.25, rail);
    // the crystal: a long faceted diamond
    float dm = abs(r.x + 0.22) * 0.85 + abs(r.y) * 1.5;
    float cry = 1.0 - smoothstep(0.42, 0.48, dm);
    float facet = 0.75 + 0.3 * sign((r.x + 0.22) * rL.x + r.y * rL.y + 0.001) * step(0.06, dm);
    lit *= mix(1.0, mix(base, 1.0, cry), d);
    float energy = step(abs(r.y), 0.045) * step(0.15, r.x) * step(r.x, 0.9);
    float tipd = 1.0 - smoothstep(0.05, 0.13, length(r - vec2(0.88, 0.0)));
    float flow = 0.6 + 0.4 * sin(r.x * 18.0 - uTime * 2.5);
    vec3 beam = mix(col, vec3(1.0), 0.45);
    glow = (beam * cry * facet * (dead ? 0.15 : 0.95)
         + vec3(1.0) * (1.0 - smoothstep(0.0, 0.12, dm)) * (dead ? 0.0 : 0.7)
         + beam * energy * flow * (dead ? 0.0 : 0.9)
         + vec3(1.0) * tipd * (dead ? 0.0 : 0.9)
         + beam * rail * step(0.8, r.x) * (dead ? 0.0 : 0.35)) * d;
  } else if (type == 7) { // cannon (20 Nov 2026, second look): a squat octagonal gunmetal turret, one short fat barrel and a big vented muzzle brake; dark, no glow but the ember in the bore
    float ga = float(var & 7) * 0.7853982;
    vec2 r = rotd(p, ga), rL = rotd(L, ga);
    vec2 ar = abs(p);
    col *= 0.78;
    float base = 0.42;
    float bolt = 1.0 - smoothstep(0.05, 0.1, length(ar - 0.8));
    base += bolt * 0.4;
    float oct = max(max(ar.x, ar.y), (ar.x + ar.y) * 0.7071);
    float turret = 1.0 - smoothstep(0.56, 0.6, oct);
    float bevel = turret * smoothstep(0.44, 0.52, oct);
    base = mix(base, 0.85 - dot(p, L) * 0.5, turret);
    base = mix(base, 1.05 - dot(normalize(p + 0.0001), L) * 0.6, bevel);
    base = mix(base, 0.18, (1.0 - smoothstep(0.56, 0.6, oct)) * smoothstep(0.58, 0.6, oct) + (1.0 - turret) * (1.0 - smoothstep(0.6, 0.66, oct)) * 0.6);
    float hw = 0.25;
    float brl = step(abs(r.y), hw) * step(0.3, r.x);
    float brake = step(abs(r.y), 0.36) * step(0.66, r.x) * step(r.x, 0.97);
    float cyl = 1.0 - (r.y / hw) * (r.y / hw);
    base = mix(base, 0.45 + 0.7 * cyl, brl);
    base = mix(base, 0.95 - rL.y * r.y * 1.4, brake);
    float vents = brake * step(abs(abs(r.x - 0.815) - 0.075), 0.022) * step(0.27, abs(r.y));
    base = mix(base, 0.12, vents);
    float bore = step(0.88, r.x) * step(abs(r.y), 0.17);
    base = mix(base, 0.05, bore);
    lit *= mix(1.0, base, d);
    // red-hot muzzle (owner, 22 Nov 2026: cannons blended into the hull): a glowing bore, a red rim
    // on the end of the muzzle brake and a soft halo, so every cannon shows red at its barrel's end
    float rimHot = step(abs(r.y), 0.36) * step(0.92, r.x) * step(r.x, 0.97) * (1.0 - bore);
    float halo = 1.0 - smoothstep(0.0, 0.32, length((r - vec2(0.93, 0.0)) * vec2(1.6, 1.0)));
    if (!dead) glow = (vec3(1.0, 0.3, 0.1) * bore * 1.1 + vec3(1.0, 0.18, 0.08) * rimHot * 0.75 + vec3(1.0, 0.25, 0.08) * halo * 0.35) * max(d, 0.6);
  } else if (type == 8 || type == 11) { // missile launcher (20 Nov 2026): a pod with two missiles side by side, warheads out of the hull, hazard stripes at the back (guided: green seekers)
    float ga = float(var & 7) * 0.7853982;
    vec2 r = rotd(p, ga), rL = rotd(L, ga);
    vec2 ar = abs(r);
    float stripe = step(0.5, fract((r.x + r.y) * 2.5));
    float back = step(r.x, -0.6);
    float frame = smoothstep(0.8, 0.86, max(ar.x, ar.y));
    float base = 0.42;
    base = mix(base, 0.85 - dot(p, L) * 0.5, frame);
    base = mix(base, 0.3 + 0.65 * stripe, back);
    float sy = ar.y - 0.36, hw = 0.19;
    float body = step(abs(sy), hw) * step(-0.52, r.x) * step(r.x, 0.3);
    float cone = step(abs(sy), hw * clamp((0.86 - r.x) / 0.56, 0.0, 1.0)) * step(0.3, r.x) * step(r.x, 0.86);
    float cyl = 1.0 - (sy / hw) * (sy / hw);
    float fins = step(abs(sy), 0.27) * step(-0.56, r.x) * step(r.x, -0.42) * (1.0 - body);
    base = mix(base, 0.5, fins);
    base = mix(base, 0.6 + 0.5 * cyl - rL.y * sign(r.y) * sy * 1.2, body);
    base = mix(base, 0.95 + 0.3 * cyl, cone);
    base = mix(base, 0.35, body * step(abs(r.x - 0.05), 0.03)); // band round each missile
    lit *= mix(1.0, base, d);
    if (!dead) {
      vec3 tc = type == 11 ? vec3(0.35, 1.0, 0.6) : vec3(1.0, 0.45, 0.2);
      float tipd = 1.0 - smoothstep(0.03, 0.09, length(vec2(r.x - 0.74, sy)));
      glow = tc * (cone * 0.25 + tipd * (type == 11 ? 1.0 : 0.6)) * d;
    }
  } else if (type == 9) { // point defence (20 Nov 2026): a sensor dish with a red eye and twin rapid-fire barrels pointing out of the hull
    float ga = float(var & 7) * 0.7853982;
    vec2 r = rotd(p, ga), rL = rotd(L, ga);
    float R = length(p);
    float base = 0.55;
    float dish = 1.0 - smoothstep(0.5, 0.55, R);
    float rings = (1.0 - smoothstep(0.03, 0.06, abs(R - 0.5))) + (1.0 - smoothstep(0.03, 0.06, abs(R - 0.3)));
    base = mix(base, 0.72 - dot(p, L) * 0.5, dish);
    base += min(rings, 1.0) * 0.3;
    float by = abs(r.y) - 0.17;
    float brl = step(abs(by), 0.065) * step(0.22, r.x) * step(r.x, 0.97);
    base = mix(base, 0.6 + 0.55 * (1.0 - (by / 0.065) * (by / 0.065)), brl);
    base = mix(base, 0.12, brl * step(0.88, r.x) * step(abs(by), 0.03));
    lit *= mix(1.0, base, d);
    if (!dead) glow = vec3(1.0, 0.25, 0.2) * (1.0 - smoothstep(0.08, 0.17, R)) * 0.9 * d;
  } else if (type == 10) { // plasma cannon: the whole 10x10 unit is one machine; since 20 Nov 2026 a coiled emitter barrel runs from the orb out of the hull
    int pos = var - (var / 100) * 100;
    float ga = float(var / 100) * 0.7853982;
    vec2 q = (vec2(float(pos / 10), float(pos - (pos / 10) * 10)) + p * 0.5 + 0.5) / 10.0 - 0.5; // -0.5..0.5 across the unit
    float R = length(q);
    vec2 aq = abs(q);
    // dark housing with panel lines
    float panel = 1.0 - smoothstep(0.004, 0.012, min(abs(fract(q.x * 5.0 + 0.5) - 0.5), abs(fract(q.y * 5.0 + 0.5) - 0.5)) / 5.0);
    float base = 0.5 - panel * 0.12;
    // machinery blocks in the corners
    float box = step(0.3, aq.x) * step(0.3, aq.y) * step(aq.x, 0.46) * step(aq.y, 0.46);
    float boxEdge = box * (1.0 - step(0.31, aq.x) * step(0.31, aq.y) * step(aq.x, 0.45) * step(aq.y, 0.45));
    base += box * (0.25 - dot(q, L) * 0.3) - boxEdge * 0.2;
    // pipes from the edges and corners into the orb
    float ax = min(aq.x, aq.y), dg = abs(aq.x - aq.y) * 0.7071;
    float pipe = (1.0 - smoothstep(0.022, 0.03, ax)) * step(0.2, R) + (1.0 - smoothstep(0.018, 0.026, dg)) * step(0.2, R) * step(R, 0.42);
    float pipeCore = (1.0 - smoothstep(0.0, 0.01, ax)) * step(0.2, R) + (1.0 - smoothstep(0.0, 0.008, dg)) * step(0.2, R) * step(R, 0.42);
    base = mix(base, 0.95 - dot(q, L) * 0.6, min(pipe, 1.0));
    // the emitter barrel: a wide tube from the orb to the hull edge, wound with coils, a heavy muzzle
    // ring. Since 22 Nov 2026 it turns to aim (vSize.x, ship-local) and kicks back when it fires.
    ga = vSize.x;
    float kick = vSize.y < 8.0 ? 0.045 * (1.0 - vSize.y / 8.0) * (1.0 - vSize.y / 8.0) : 0.0;
    vec2 rq = rotd(q, ga), rL = rotd(L, ga);
    rq.x += kick * step(0.16, rq.x);
    // The barrel (owner, 22 Nov 2026: "make the plasma barrel look a bit more professional"): an
    // armoured breech block at the orb's collar, a tapering accelerator of two shaded rails wound with
    // coil bands round an open glowing channel, a muzzle collar and two focusing prongs at the tip.
    // vSize.y < 0 = ticks until it fires (the channel charges up), >= 0 = ticks since it fired.
    float charge = vSize.y < 0.0 ? clamp(1.0 + vSize.y / 6.0, 0.0, 1.0) : 0.0;
    float fired = vSize.y >= 0.0 && vSize.y < 12.0 ? 1.0 - vSize.y / 12.0 : 0.0;
    float bx = rq.x, ay = abs(rq.y), sy = sign(rq.y);
    float bu = bx - 0.21;
    float breech = step(abs(bu), 0.04) * step(ay, 0.115) * step(abs(bu) + ay, 0.14);
    float hw = mix(0.08, 0.064, clamp((bx - 0.25) / 0.18, 0.0, 1.0));
    float body = step(0.25, bx) * step(bx, 0.43) * step(ay, hw);
    float chan = body * step(ay, 0.026);
    float rail = body - chan;
    float ringx = fract((bx - 0.25) / 0.034);
    float ring = rail * step(ringx, 0.24) * step(0.27, bx) * step(bx, 0.415);
    float seam = rail * step(0.24, ringx) * step(ringx, 0.34) * step(0.27, bx) * step(bx, 0.415);
    float mcol = step(abs(bx - 0.437), 0.011) * step(ay, 0.088);
    float pin = clamp((bx - 0.448) / 0.042, 0.0, 1.0);
    float prong = step(0.448, bx) * step(bx, 0.49) * step(0.022, ay) * step(ay, 0.072 - 0.032 * pin) * (1.0 - mcol);
    float gap = step(0.448, bx) * step(bx, 0.49) * step(ay, 0.022);
    float part = min(breech + body + mcol + prong, 1.0);
    // shading: rails and prongs as half-cylinders lit from the light's side, bands raised and bright,
    // the channel a dark slot, the breech a bevelled plate with a seam and two status lights
    float rc = (0.026 + hw) * 0.5, rw = (hw - 0.026) * 0.5, rt = (ay - rc) / rw;
    float railS = 0.3 + 0.38 * (1.0 - rt * rt) - rL.y * sy * 0.22 - smoothstep(hw - 0.007, hw, ay) * 0.25;
    float m = 0.5;
    m = mix(m, 0.42 - dot(rq - vec2(0.21, 0.0), rL) * 3.0 - (1.0 - smoothstep(0.0, 0.006, 0.14 - abs(bu) - ay)) * 0.25
             - (1.0 - smoothstep(0.0, 0.004, abs(bu))) * 0.25, breech);
    m = mix(m, railS, rail);
    m = mix(m, 0.55 + 0.35 * (1.0 - rt * rt) - rL.y * sy * 0.2, ring);
    m = mix(m, 0.06, chan);
    m = mix(m, 0.6 - rL.x * 0.2 - smoothstep(0.08, 0.088, ay) * 0.3, mcol);
    float pt = (ay - (0.047 - 0.016 * pin)) / (0.025 - 0.016 * pin);
    m = mix(m, 0.38 + 0.42 * (1.0 - pt * pt) - rL.y * sy * 0.25, prong);
    base = mix(base, m, part);
    col = mix(col, vec3(0.55, 0.6, 0.7), part * d); // gunmetal, whatever the side's colour
    pipeCore *= 1.0 - part;
    // collar round the orb
    float collar = (1.0 - smoothstep(0.012, 0.022, abs(R - 0.215)));
    base = mix(base, 1.1, collar);
    float orb = 1.0 - smoothstep(0.15, 0.17, R);
    lit *= mix(1.0, base, d);
    if (!dead) {
      float flow = 0.5 + 0.5 * sin(R * 60.0 + uTime * 0.6); // energy running inward along the pipes
      float pulse = 0.8 + 0.2 * sin(uTime * 0.4);
      float en = 1.0 + 2.5 * charge + 2.0 * fired;
      float beam = chan * (0.5 + 0.5 * (1.0 - smoothstep(0.0, 0.026, ay))) * (0.55 + 0.25 * smoothstep(0.3, 1.0, sin(bx * 40.0 - uTime * 1.6))) * en
                 + gap * (0.6 + 0.4 * (1.0 - smoothstep(0.0, 0.022, ay))) * en;
      float lamps = breech * (1.0 - smoothstep(0.006, 0.012, length(vec2(bu - 0.018, ay - 0.075))));
      glow = (vec3(0.25, 0.55, 1.0) * min(pipeCore, 1.0) * (0.4 + 0.6 * flow)
           + vec3(0.3, 0.65, 1.0) * beam + vec3(0.25, 0.55, 1.0) * seam * 0.3 * (1.0 + 2.0 * charge)
           + vec3(0.45, 0.85, 1.0) * lamps * (0.6 + 0.4 * sin(uTime * 0.5))
           + orb * mix(vec3(0.2, 0.5, 1.0), vec3(0.9, 0.97, 1.0), 1.0 - smoothstep(0.0, 0.13, R)) * pulse
           + vec3(0.15, 0.35, 0.9) * (1.0 - smoothstep(0.15, 0.3, R)) * 0.4) * d;
      lit *= 1.0 - orb * d * 0.8;
    } else lit *= 1.0 - orb * d * 0.3;
  } else if (type == 12) { // fighter bay (20 Nov 2026, second look): a dark steel hangar in a thin hazard rim, a lit runway to open doors on the side the fighters leave from, a small grey fighter waiting on it
    int pos = var - (var / 36) * 36;
    float ga = float(var / 36) * 0.7853982;
    vec2 q = (vec2(float(pos / 6), float(pos - (pos / 6) * 6)) + p * 0.5 + 0.5) / 6.0 - 0.5; // -0.5..0.5 across the unit
    vec2 aq = abs(q), rq = rotd(q, ga), rL = rotd(L, ga);
    float m = max(aq.x, aq.y);
    float frame = smoothstep(0.445, 0.455, m);
    float stripe = step(0.5, fract((q.x + q.y) * 10.0));
    // steel deck with panel seams, a runway down the middle toward the doors
    float seam = 1.0 - smoothstep(0.002, 0.005, min(abs(fract(rq.x * 5.0 + 0.5) - 0.5), abs(fract(rq.y * 5.0 + 0.5) - 0.5)) / 5.0);
    float runway = step(abs(rq.y), 0.11) * step(-0.36, rq.x) * step(rq.x, 0.38);
    float edge = runway * step(0.085, abs(rq.y));
    float doors = step(abs(rq.y), 0.16) * step(0.38, rq.x) * step(rq.x, 0.445);
    float doorEdge = doors * step(0.135, abs(rq.y));
    // the fighter: hull, swept wings, tail fins, nose toward the doors
    vec2 f = rq - vec2(-0.08, 0.0);
    float wing = step(abs(f.y), 0.03 + (0.06 - f.x) * 0.9) * step(-0.09, f.x) * step(f.x, 0.04);
    float fus = step(abs(f.y), 0.022 - max(0.0, f.x - 0.08) * 0.25) * step(-0.13, f.x) * step(f.x, 0.16);
    float fin = step(abs(abs(f.y) - 0.05), 0.012) * step(-0.13, f.x) * step(f.x, -0.08);
    float body = max(max(wing, fus), fin) * (1.0 - frame);
    float cockpit = 1.0 - smoothstep(0.008, 0.016, length(vec2(f.x - 0.08, f.y * 1.8)));
    col = mix(col, vec3(0.27, 0.29, 0.33), 1.0 - frame);
    col = mix(col, vec3(0.78, 0.81, 0.86), body);
    float base = 0.8 - seam * 0.25 + runway * 0.12 + edge * 0.35;
    base = mix(base, 0.25, doors);
    base = mix(base, 1.1, doorEdge);
    base = mix(base, 0.3 + 0.85 * stripe, frame);
    base = mix(base, 0.82 - dot(f, rL) * 1.5, body);
    base = mix(base, 0.4, cockpit);
    lit *= mix(1.0, base, d);
    if (!dead) {
      float lamps = edge * step(0.6, fract(rq.x * 14.0)) * (0.5 + 0.5 * sin(uTime * 1.2 - rq.x * 25.0));
      float corner = 1.0 - smoothstep(0.012, 0.022, length(aq - 0.405));
      glow = (vec3(1.0, 0.7, 0.3) * lamps * 0.9 + vec3(1.0, 0.65, 0.25) * corner * 0.8
            + vec3(0.45, 0.8, 1.0) * cockpit * 0.7 + vec3(1.0, 0.55, 0.2) * fus * step(f.x, -0.11) * 0.9
            + vec3(0.3, 0.5, 0.7) * doors * (1.0 - doorEdge) * 0.15) * d;
    }
  }
  else if (type == 13) { // flak cannon: the 10x10 unit is one gun battery; since 20 Nov 2026 four long barrels on a heavy turret point out of the hull
    int pos = var - (var / 100) * 100;
    float ga = float(var / 100) * 0.7853982;
    vec2 q = (vec2(float(pos / 10), float(pos - (pos / 10) * 10)) + p * 0.5 + 0.5) / 10.0 - 0.5; // -0.5..0.5 across the unit
    ga = vSize.x; // since 22 Nov 2026 the turret turns to aim (ship-local), see ReplayModel.aimAt
    vec2 aq = abs(q), rq = rotd(q, ga), rL = rotd(L, ga);
    float R = length(q), m = max(aq.x, aq.y);
    // gunmetal deck with diagonal tread plate, a raised armoured rim round the unit
    float tread = 0.5 + 0.5 * step(0.5, fract((q.x - q.y) * 14.0));
    float base = 0.55 + tread * 0.06;
    float rim = smoothstep(0.43, 0.45, m);
    base = mix(base, 0.8 - dot(q, L) * 0.5, rim);
    // ammunition feeds from the corners to the ring
    float feed = (1.0 - smoothstep(0.02, 0.03, abs(aq.x - aq.y) * 0.7071)) * step(0.33, R) * step(m, 0.43);
    base = mix(base, 0.4, feed * (1.0 - rim));
    // the turret ring and its collar
    float ring = 1.0 - smoothstep(0.31, 0.33, R);
    float collar = 1.0 - smoothstep(0.012, 0.024, abs(R - 0.32));
    base = mix(base, 0.72 - dot(q, L) * 0.7, ring);
    base = mix(base, 1.15, collar);
    // four barrels side by side, each with a muzzle brake and a dark bore; they fire in a quick
    // ripple (barrel order 1, 3, 0, 2, 0.7 ticks apart) and each kicks back and runs out again
    float bi = clamp(floor(rq.y / 0.09) + 2.0, 0.0, 3.0);
    float sinceB = vSize.y - (bi == 1.0 ? 0.0 : bi == 3.0 ? 0.7 : bi == 0.0 ? 1.4 : 2.1);
    float kick = sinceB >= 0.0 && sinceB < 6.0 ? 0.06 * (1.0 - sinceB / 6.0) * (1.0 - sinceB / 6.0) : 0.0;
    float hot = sinceB >= 0.0 && sinceB < 10.0 ? 1.0 - sinceB / 10.0 : 0.0;
    vec2 rb = vec2(rq.x + kick, rq.y); // the barrels, drawn pulled back by the kick
    float by = rq.y - (floor(rq.y / 0.09) + 0.5) * 0.09;
    float inB = step(abs(rq.y), 0.18);
    float bw = 0.028;
    float brl = inB * step(abs(by), bw) * step(0.12, rb.x) * step(rb.x, 0.485);
    float brake = inB * step(abs(by), bw * 1.45) * step(abs(rb.x - 0.44), 0.03);
    float cylf = 1.0 - (by / bw) * (by / bw);
    base = mix(base, 0.45 + 0.65 * cylf, brl);
    base = mix(base, 1.0 - rL.y * by * 8.0, brake);
    float bore = brl * step(0.47, rb.x) * step(abs(by), bw * 0.45);
    base = mix(base, 0.1, bore);
    // the mantlet the barrels come out of
    float mant = step(abs(rq.y), 0.2) * step(-0.17, rq.x) * step(rq.x, 0.15) * (1.0 - smoothstep(0.17, 0.2, length(rq * vec2(0.8, 1.0))));
    base = mix(base, 1.0 - dot(rq, rL) * 1.2, mant);
    lit *= mix(1.0, base, d);
    if (!dead) {
      float lights = 1.0 - smoothstep(0.01, 0.022, length(aq - vec2(0.39)));
      glow = (vec3(1.0, 0.62, 0.2) * lights * (0.65 + 0.35 * sin(uTime * 0.7 + q.x * 7.0)) + vec3(1.0, 0.45, 0.15) * bore * (0.8 + 1.5 * hot)
            + vec3(1.0, 0.35, 0.1) * brl * step(0.36, rb.x) * hot * hot * 0.6
            + vec3(1.0, 0.6, 0.25) * (1.0 - smoothstep(0.0, 0.025, length(rq + vec2(0.1, 0.0)))) * 0.6) * d;
    }
  }
  else if (type == 15) { // auto gun (20 Nov 2026): the 2x2 unit is one rotary cannon on an armoured mount; its barrels point out of the hull (dir, 45° steps)
    int pos = var & 3, dir = var >> 2;
    vec2 q = (vec2(float(pos / 2), float(pos - (pos / 2) * 2)) + p * 0.5 + 0.5) / 2.0 - 0.5; // -0.5..0.5 across the unit
    vec2 aq = abs(q);
    float ga = float(dir) * 0.7853982, ca = cos(ga), sa = sin(ga);
    vec2 r = vec2(q.x * ca + q.y * sa, -q.x * sa + q.y * ca); // gun frame: barrels along +r.x
    vec2 rL = vec2(L.x * ca + L.y * sa, -L.x * sa + L.y * ca);
    float m = max(aq.x, aq.y), R = length(q);
    // mount: dark plate, bright chamfered rim, a bolt in each corner
    float base = 0.42 + 0.05 * step(0.5, fract((q.x + q.y) * 7.0));
    float rim = smoothstep(0.40, 0.43, m) * (1.0 - smoothstep(0.47, 0.5, m));
    base = mix(base, 0.95 - dot(q, L) * 0.8, rim);
    float bolt = 1.0 - smoothstep(0.025, 0.04, length(aq - vec2(0.36)));
    base = mix(base, 1.1 - dot(aq - vec2(0.36), L) * 6.0, bolt);
    // ammunition box behind the turret, hazard-striped, with a feed chute
    float box = step(abs(r.y), 0.15) * step(-0.46, r.x) * step(r.x, -0.2);
    float hz = step(0.5, fract((r.x + r.y) * 9.0));
    base = mix(base, mix(0.35, 0.95, hz * step(r.x, -0.39)) + 0.25 * step(-0.39, r.x) - dot(r, rL) * 0.3, box);
    // turret: lit dome in a bright collar
    float dome = 1.0 - smoothstep(0.2, 0.215, R);
    float collar = (1.0 - smoothstep(0.215, 0.25, R)) * (1.0 - dome);
    base = mix(base, 0.3, collar * 0.6);
    base = mix(base, 1.2 * (0.72 - dot(q, L) * 1.6) * (1.0 - 0.25 * smoothstep(0.08, 0.2, R)), dome);
    // three barrels in a rotary cluster, round shading, a clamp band and dark bores at the muzzles
    float by = r.y - clamp(floor(r.y / 0.085 + 0.5), -1.0, 1.0) * 0.085;
    float bw = 0.033, onB = step(abs(by), bw) * step(0.06, r.x) * step(r.x, 0.495) * step(abs(r.y), 0.12);
    float cyl = 1.0 - (by / bw) * (by / bw);
    float band = step(abs(r.x - 0.33), 0.028) * step(abs(r.y), 0.13);
    float muzzle = onB * step(0.44, r.x);
    float bore = muzzle * step(abs(by), bw * 0.45);
    base = mix(base, 0.55 + 0.6 * cyl - rL.y * by * 6.0, max(onB, band) * (1.0 - dome));
    base = mix(base, 1.25, band * 0.5 * (1.0 - dome));
    base = mix(base, 0.1, bore);
    lit *= mix(1.0, base, d);
    if (!dead) {
      float heat = 0.55 + 0.45 * sin(uTime * 4.0 + float(var) * 1.7);
      float lamp = 1.0 - smoothstep(0.015, 0.03, length(r - vec2(-0.3, 0.0)));
      glow = (vec3(1.0, 0.55, 0.15) * muzzle * heat * 0.9 + vec3(1.0, 0.9, 0.5) * bore * heat
            + vec3(1.0, 0.75, 0.2) * lamp * (0.6 + 0.4 * sin(uTime * 0.8 + float(var)))
            + vec3(1.0, 0.85, 0.5) * dome * smoothstep(0.08, 0.0, R) * 0.25) * d;
    }
  }
  else if (type == 0) { // Doomsday Interdimensional Rift Engine (22 Nov 2026): the 100x100 unit is one machine, a green vortex
    // held in two turning rings inside an armoured housing. vSize.x = how far charged (0..1), vSize.y = 1 + how
    // full its rift is while one is open (0 otherwise).
    vec2 q = (vec2(float(var / 100), float(var - (var / 100) * 100)) + p * 0.5 + 0.5) / 100.0 - 0.5;
    vec2 aq = abs(q);
    col = mix(col, vec3(0.40, 0.45, 0.47), 0.72); // gunmetal whatever the side's colour, so the green glow is what reads
    float R = length(q), ang = atan(q.y, q.x), chg = clamp(vSize.x, 0.0, 1.0), open = step(0.5, vSize.y), fill = clamp(vSize.y - 1.0, 0.0, 1.0);
    float spin = 0.15 + 0.6 * chg + open * (1.0 + 2.5 * fill);
    float base = 0.3 + 0.04 * step(0.5, fract((q.x + q.y) * 9.0)); // dark gunmetal housing
    float seam = 1.0 - smoothstep(0.0, 0.012, min(abs(fract(q.x * 8.0 + 0.5) - 0.5), abs(fract(q.y * 8.0 + 0.5) - 0.5)) / 8.0 * 8.0);
    base -= seam * 0.08 * step(0.48, R);
    float cham = smoothstep(0.82, 0.84, aq.x + aq.y); // chamfered corners, a raised rim
    float rim = max(smoothstep(0.455, 0.47, max(aq.x, aq.y)), cham);
    base = mix(base, 0.55 - dot(q, L) * 0.6, rim);
    // four capacitor pylons in the corners
    vec2 pc = aq - vec2(0.39);
    float pyl = 1.0 - smoothstep(0.045, 0.055, length(pc)), pylCore = 1.0 - smoothstep(0.015, 0.028, length(pc));
    base = mix(base, 0.62 - dot(pc, L) * 6.0, pyl);
    // outer ring: a heavy torus wound with 16 coils, turning slowly
    float oR = smoothstep(0.375, 0.385, R) * (1.0 - smoothstep(0.445, 0.455, R));
    float tor = 1.0 - pow((R - 0.415) / 0.035, 2.0);
    float coil = step(0.5, fract(ang / 6.2832 * 16.0 + uTime * 0.0015 * spin));
    base = mix(base, (0.42 + 0.45 * tor) * (0.85 + 0.25 * coil) - dot(normalize(q + 1e-5), L) * 0.25, oR);
    // channel between the rings: green energy chasing round it
    float ch = smoothstep(0.345, 0.352, R) * (1.0 - smoothstep(0.368, 0.375, R));
    base = mix(base, 0.08, ch);
    // inner ring: eight emitter plates turning the other way, glowing slots between them
    float iR = smoothstep(0.26, 0.27, R) * (1.0 - smoothstep(0.335, 0.345, R));
    float ia = fract(ang / 6.2832 * 8.0 - uTime * 0.0025 * spin);
    float slot = 1.0 - smoothstep(0.04, 0.07, abs(ia - 0.5));
    base = mix(base, mix(0.5 - dot(q, L) * 0.5, 0.12, slot), iR);
    // the vortex: dark green spiral arms falling into a bright eye
    float core = 1.0 - smoothstep(0.255, 0.262, R);
    float arm = 0.5 + 0.5 * sin(ang * 3.0 + R * 55.0 - uTime * 0.05 * spin);
    base = mix(base, 0.1 + 0.12 * arm, core);
    lit *= mix(1.0, base, d);
    if (!dead) {
      float e = 0.25 + 0.75 * chg, pulse = 0.85 + 0.15 * sin(uTime * (0.2 + 0.6 * chg + open));
      vec3 G = vec3(0.25, 1.0, 0.45), W = vec3(0.85, 1.0, 0.9);
      float flow = pow(0.5 + 0.5 * sin(ang * 6.0 - uTime * 0.12 * spin), 3.0);
      float eye = 1.0 - smoothstep(0.0, 0.06 + 0.06 * chg + 0.08 * open, R);
      glow = (G * ch * (0.35 + 0.65 * flow) * e * 1.4
            + G * iR * slot * e * pulse
            + G * core * pow(arm, 2.0) * (0.25 + 0.75 * e) * (0.6 + 0.8 * open)
            + W * eye * (0.4 + 0.6 * e) * pulse * (1.0 + open)
            + G * pylCore * (0.3 + 0.7 * chg) * pulse
            + G * oR * coil * 0.12 * e) * d;
    }
  }
  else if (type == 14 && var >= 11000) { // Dimension Umbra Horror's summoning mirror (redrawn 14 Dec 2026): a tall oval of dark violet glass
    // in a beaded silver frame edged with thorns, a crown on its crest, gems at its sides and a teardrop below, on an ebony back
    // with a faint damask. In the glass: violet mist turning slowly, her sigil (a rune, no pentagram: 15 Dec 2026) in a ring of runes, a crescent moon, and a
    // sheen of light sliding across now and then. It glows brighter while the battle is young (she stepped out of it); once it is
    // destroyed its glass is shattered.
    int pv = var - 11000;
    vec2 q = (vec2(float(pv / 20), float(pv - (pv / 20) * 20)) + p * 0.5 + 0.5) / 20.0 - 0.5;
    vec2 aq = abs(q);
    float R = length(q), m = max(aq.x, aq.y), ang = atan(q.y, q.x), px = 0.004;
    float young = 1.0 - smoothstep(60.0, 300.0, uTime);
    vec3 SIL = vec3(0.82, 0.8, 0.9), V = vec3(0.72, 0.32, 1.0), Pk = vec3(1.0, 0.55, 0.92);
    // the ebony back and its damask of diamonds
    vec2 dq = q * 9.0; dq.x += 0.5 * step(0.5, fract(dq.y * 0.5));
    vec2 dm = abs(fract(dq) - 0.5);
    float dam = 1.0 - smoothstep(0.0, 0.05, abs(dm.x + dm.y - 0.3));
    vec3 alb = vec3(0.15, 0.1, 0.19) * (1.0 + 0.35 * dam);
    float sh = 0.85;
    float rim = smoothstep(0.455, 0.465, m);
    alb = mix(alb, SIL * 0.55, rim); sh = mix(sh, 1.0 - dot(q, L) * 0.6, rim);
    // the mirror: an oval, its crest at -y
    vec2 eq = vec2(q.x / 0.33, q.y / 0.385);
    float ov = length(eq), oa = atan(eq.y, eq.x);
    float glass = 1.0 - smoothstep(0.985, 1.0, ov);
    float frame = smoothstep(0.985, 1.0, ov) * (1.0 - smoothstep(1.13, 1.145, ov));
    float lip = 1.0 - smoothstep(0.0, 0.018, abs(ov - 1.01));
    float bead = (1.0 - smoothstep(0.32, 0.46, length(vec2(fract(oa / 6.2832 * 44.0) - 0.5, (ov - 1.075) * 8.0)))) * frame;
    float tooth = 1.0 - abs(fract(oa / 6.2832 * 30.0) - 0.5) * 2.0;
    float crestZone = step(aq.x, 0.1) * step(q.y, 0.0);
    float thorn = step(1.14, ov) * (1.0 - smoothstep(1.14 + 0.065 * tooth * tooth - 0.012, 1.14 + 0.065 * tooth * tooth, ov)) * (1.0 - crestZone);
    float fLit = 0.85 - dot(normalize(q + 1e-5), L) * 0.35 * sign(ov - 1.07);
    alb = mix(alb, SIL * (0.75 + 0.35 * bead), frame); sh = mix(sh, fLit + bead * 0.25, frame);
    alb = mix(alb, SIL, lip * 0.8);
    alb = mix(alb, SIL * 0.45, thorn); sh = mix(sh, 0.9 - dot(q, L) * 0.4, thorn);
    // the crown on its crest: a band and three points, a gem on each
    float cx3 = 0.0;
    for (int k = -1; k <= 1; k++) cx3 = max(cx3, 1.0 - abs(q.x - float(k) * 0.055) / 0.028);
    float crTop = -0.44 - 0.035 * max(cx3, 0.0);
    float crown = step(aq.x, 0.085) * smoothstep(crTop - px, crTop + px, q.y) * (1.0 - smoothstep(-0.405, -0.4, q.y));
    float crGem = 0.0;
    for (int k = -1; k <= 1; k++) crGem = max(crGem, 1.0 - smoothstep(0.008, 0.013, length(q - vec2(float(k) * 0.055, k == 0 ? -0.462 : -0.455))));
    float crBand = crown * (1.0 - smoothstep(0.0, 0.006, abs(q.y + 0.418)));
    alb = mix(alb, SIL * 1.05, crown); sh = mix(sh, 0.95 - q.x * 3.0 * L.x * 0.3, crown);
    alb = mix(alb, SIL * 0.6, crBand);
    // gems: one each side and a teardrop hanging below
    float sGem = 1.0 - smoothstep(0.012, 0.018, length(vec2(aq.x - 0.375, q.y * 0.7)));
    vec2 tq = q - vec2(0.0, 0.455);
    float tear = 1.0 - smoothstep(0.0, 0.005, length(vec2(tq.x * (1.0 + 2.5 * max(-tq.y, 0.0) / 0.03), tq.y * 0.8)) - 0.016);
    float gems = max(max(crGem, sGem), tear);
    alb = mix(alb, Pk * 0.8, gems);
    // the glass: deep violet, paler towards the top left where it catches the light
    vec3 gAlb = vec3(0.1, 0.05, 0.16) + vec3(0.12, 0.08, 0.16) * smoothstep(0.9, -0.6, eq.x + eq.y) * 0.6;
    float sigR = length(q);
    // her sigil (15 Dec 2026, owner: "a rune of some sort but not a pentagram"): a stem with a bar at each end, through a diamond,
    // under a crescent bowl, with three dots round it
    float star = 1.0 - smoothstep(0.0025, 0.006, hzSeg(q, vec2(0.0, -0.17), vec2(0.0, 0.17)));
    star = max(star, 1.0 - smoothstep(0.0025, 0.006, hzSeg(vec2(aq.x, aq.y), vec2(0.0, 0.17), vec2(0.035, 0.17))));
    star = max(star, 1.0 - smoothstep(0.0025, 0.006, hzSeg(aq, vec2(0.0, 0.1), vec2(0.06, 0.0))));
    vec2 bq = q - vec2(0.0, -0.2);
    star = max(star, (1.0 - smoothstep(0.0025, 0.006, abs(length(bq) - 0.15))) * step(0.04, bq.y));
    for (int k = 0; k < 3; k++) { float a0 = 1.5708 + float(k - 1) * 2.1; star = max(star, 1.0 - smoothstep(0.008, 0.013, length(q - vec2(cos(a0), sin(a0)) * 0.15))); }
    float circ = (1.0 - smoothstep(0.0025, 0.006, abs(sigR - 0.212))) + (1.0 - smoothstep(0.002, 0.005, abs(sigR - 0.252)));
    float sRunes = hzRune(sigR, ang, 0.219, 0.245, 26.0, 7.0);
    vec2 mq = q - vec2(0.0, -0.305);
    float moon = (1.0 - smoothstep(0.0, 0.004, length(mq) - 0.032)) * smoothstep(0.0, 0.004, length(mq - vec2(0.014, -0.008)) - 0.027);
    float sig = min(1.0, star + circ + sRunes);
    gAlb = mix(gAlb, vec3(0.45, 0.3, 0.6), sig * 0.5);
    float crack = 0.0;
    if (dead) { // her mirror shattered: pale cracks running out from a point of impact
      vec2 cq = q - vec2(0.06, -0.04);
      float ca = atan(cq.y, cq.x), cr = length(cq);
      float spoke = abs(fract(ca / 6.2832 * 11.0 + 0.25 * dgN(vec2(cr * 9.0, 3.0))) - 0.5) * cr;
      float ringC = abs(fract(cr * 9.0 + 0.3 * dgN(vec2(ca * 3.0, 1.0))) - 0.5);
      crack = max(1.0 - smoothstep(0.0, 0.006, spoke), (1.0 - smoothstep(0.0, 0.04, ringC)) * step(0.5, fract(ca * 3.0)));
      gAlb = mix(gAlb * 0.6, SIL * 0.8, crack);
    }
    alb = mix(alb, gAlb, glass); sh = mix(sh, 1.0, glass);
    col = mix(mix(col, vec3(0.22, 0.14, 0.3), 0.8), alb, d);
    lit *= mix(1.0, sh, d);
    if (!dead) {
      // violet mist turning slowly in the glass
      vec2 sq = rotd(q, sigR * 6.0 + uTime * 0.0025);
      float mist = smoothstep(0.42, 0.85, dgN(sq * 7.0 + vec2(uTime * 0.004, 0.0)) * 0.6 + dgN(sq * 15.0 - vec2(0.0, uTime * 0.006)) * 0.4);
      float run = pow(0.5 + 0.5 * cos(ang - uTime * 0.03), 12.0); // a spark running round the sigil's ring
      float sweep = fract(uTime * 0.0009) * 2.6 - 1.3;
      float sheen = (1.0 - smoothstep(0.0, 0.05, abs(q.x * 0.8 + q.y * 0.6 - sweep))) * glass;
      float hl = smoothstep(0.75, 0.97, ov) * smoothstep(0.2, 0.9, -(eq.x + eq.y) * 0.7) * glass;
      float twinkle = 0.7 + 0.3 * sin(uTime * 0.07 + q.x * 40.0);
      glow = (V * mist * glass * (0.22 + 0.35 * young) * (1.0 - 0.5 * sig)
            + V * sig * (0.55 + 0.45 * young) * (0.8 + 0.2 * sin(uTime * 0.05))
            + Pk * circ * run * 0.9
            + Pk * moon * 0.85
            + Pk * gems * 0.7 * twinkle
            + vec3(0.9, 0.85, 1.0) * (sheen * 0.22 + hl * 0.18 + bead * 0.06)
            + V * glass * (1.0 - smoothstep(0.0, 0.3, sigR)) * 0.35 * young) * d;
    }
  }
  else if (type == 14 && var >= 10000) { // Dimension Inferno Horror's summoning gate (redrawn 14 Dec 2026): a slab of basalt split by
    // glowing lava cracks, an iron rim with rivets and a pair of horns at each corner; a raised iron ring round a band of burning
    // runes, and inside it a pit of dark red scales with ember light between them, three molten claw gashes and a great slit
    // dragon's eye that looks about and blinks now and then. Embers drift out of it; the lava breathes; it burns brighter while
    // the battle is young (the horror came through it).
    int pv = var - 10000;
    vec2 q = (vec2(float(pv / 20), float(pv - (pv / 20) * 20)) + p * 0.5 + 0.5) / 20.0 - 0.5;
    vec2 aq = abs(q);
    float R = length(q), m = max(aq.x, aq.y), ang = atan(q.y, q.x), px = 0.004;
    float young = 1.0 - smoothstep(60.0, 300.0, uTime);
    vec3 LAVA = vec3(1.0, 0.36, 0.05), HOT = vec3(1.0, 0.78, 0.3);
    // basalt cracked into plates (Voronoi edges)
    vec2 gq = q * 7.0 + 11.0, gi = floor(gq), gf = fract(gq);
    float f1 = 9.0, f2 = 9.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o2 = vec2(float(i), float(j)), c = o2 + vec2(dgH(gi + o2), dgH(gi + o2 + 17.3)) - gf;
      float dd = dot(c, c);
      if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd;
    }
    float crack = 1.0 - smoothstep(0.0, 0.09, sqrt(f2) - sqrt(f1));
    vec3 alb = vec3(0.2, 0.15, 0.15) * (0.8 + 0.35 * dgN(q * 40.0)) * (1.0 - 0.7 * crack);
    float sh = 0.9 - 0.25 * smoothstep(0.0, 0.3, sqrt(f1)); // each plate a little domed
    // iron rim and rivets
    float rim = smoothstep(0.44, 0.45, m);
    float rv = (1.0 - smoothstep(0.008, 0.012, length(vec2(fract(q.x * 8.0 + 0.5) - 0.5, (aq.y - 0.47) * 8.0) / 8.0))) * step(0.455, aq.y)
             + (1.0 - smoothstep(0.008, 0.012, length(vec2(fract(q.y * 8.0 + 0.5) - 0.5, (aq.x - 0.47) * 8.0) / 8.0))) * step(0.455, aq.x);
    alb = mix(alb, vec3(0.3, 0.27, 0.27), rim); sh = mix(sh, 0.85 - dot(q, L) * 0.6 + min(rv, 1.0) * 0.5, rim);
    // a pair of curved horns at each corner, dark at the root, pale at the tip
    float horn = 0.0, hornT = 0.0;
    for (int s2 = 0; s2 < 2; s2++) {
      vec2 hq = s2 == 0 ? aq : aq.yx;
      vec2 A = vec2(0.468, 0.25), C = vec2(0.478, 0.452), B = vec2(0.35, 0.44);
      vec2 P0 = A;
      for (int k = 1; k < 7; k++) { // the curve in six straight pieces, tapering to a point
        float h = float(k) / 6.0;
        vec2 P1 = mix(mix(A, C, h), mix(C, B, h), h);
        float hh = h - (1.0 - clamp(dot(hq - P0, P1 - P0) / dot(P1 - P0, P1 - P0), 0.0, 1.0)) / 6.0;
        float hv2 = 1.0 - smoothstep(-px, px, hzSeg(hq, P0, P1) - 0.032 * (1.0 - hh * 0.9));
        if (hv2 > horn) { horn = hv2; hornT = hh; }
        P0 = P1;
      }
    }
    alb = mix(alb, mix(vec3(0.32, 0.24, 0.18), vec3(0.9, 0.84, 0.7), hornT), horn);
    sh = mix(sh, 0.9 - dot(q, L) * 0.4, horn);
    // the gate's rings: raised iron, a channel of runes, a thin inner ring
    float iron = smoothstep(0.39, 0.395, R) * (1.0 - smoothstep(0.428, 0.433, R));
    float chan = smoothstep(0.345, 0.35, R) * (1.0 - smoothstep(0.39, 0.395, R));
    float runes = hzRune(R, ang, 0.355, 0.386, 30.0, 5.0) * chan;
    float iron2 = smoothstep(0.33, 0.335, R) * (1.0 - smoothstep(0.345, 0.35, R));
    float rIn = max(iron, iron2);
    alb = mix(alb, vec3(0.32, 0.28, 0.28), rIn);
    sh = mix(sh, 0.8 - dot(q / max(R, 1e-3), L) * 0.45 * (iron * sign(0.411 - R) + iron2 * sign(0.34 - R)), rIn);
    alb = mix(alb, vec3(0.07, 0.04, 0.04), chan);
    // the pit: dark red scales, overlapping in rows
    float pit = 1.0 - smoothstep(0.33, 0.335, R);
    vec2 sc = q * 15.0; float row = floor(sc.y); sc.x += mod(row, 2.0) * 0.5;
    vec2 sf = vec2(fract(sc.x) - 0.5, fract(sc.y));
    float sd = length(vec2(sf.x, sf.y * 0.85));
    float gap = smoothstep(0.5, 0.62, sd);
    float keel = (1.0 - smoothstep(0.0, 0.06, abs(sf.x))) * smoothstep(0.1, 0.4, sd); // a ridge down each scale, its edge catching the light
    float edge = smoothstep(0.38, 0.5, sd) * (1.0 - gap);
    vec3 scal = mix(vec3(0.5, 0.12, 0.07), vec3(0.22, 0.05, 0.04), smoothstep(0.05, 0.5, sd)) * (1.0 - 0.6 * gap) + vec3(0.25, 0.08, 0.04) * (keel * 0.6 + edge * 0.8);
    alb = mix(alb, scal, pit); sh = mix(sh, 0.85 + 0.2 * (1.0 - sd) - 0.2 * gap, pit);
    // three molten claw gashes
    float gash = 0.0;
    for (int k = 0; k < 3; k++) {
      vec2 A = vec2(-0.3 + float(k) * 0.035, 0.05 + float(k) * 0.055), B = A + vec2(0.13, 0.11);
      float h = clamp(dot(q - A, B - A) / dot(B - A, B - A), 0.0, 1.0);
      gash = max(gash, 1.0 - smoothstep(-px, px, hzSeg(q, A, B) - 0.011 * sin(3.1416 * h)));
    }
    alb = mix(alb, vec3(0.08, 0.02, 0.01), gash);
    // the eye: an almond across the gate, a burning iris, a slit pupil that looks about; it blinks now and then
    float bt = fract(uTime / 137.0 + 0.3);
    float open = 1.0 - 0.95 * (1.0 - smoothstep(0.0, 0.018, abs(bt - 0.03)));
    float ax = 0.2, ay = 0.105 * open;
    float lens = ay * (1.0 - (q.x / ax) * (q.x / ax)) - aq.y;
    float eyeIn = smoothstep(-px, px, lens) * step(aq.x, ax);
    float lid = (1.0 - smoothstep(0.0, 0.028, abs(lens + 0.012))) * step(aq.x, ax + 0.03) * (1.0 - eyeIn);
    vec2 ic = vec2(0.03 * sin(uTime * 0.009) + 0.015 * sin(uTime * 0.023), 0.006 * sin(uTime * 0.013));
    vec2 iq = q - ic;
    float ir = length(iq), ia = atan(iq.y, iq.x);
    float iris = 1.0 - smoothstep(0.086, 0.092, ir);
    float fib = 0.75 + 0.25 * sin(ia * 38.0 + dgN(vec2(ia * 6.0, ir * 30.0)) * 4.0);
    vec3 irisC = mix(mix(HOT, LAVA, smoothstep(0.02, 0.06, ir)), vec3(0.4, 0.04, 0.02), smoothstep(0.06, 0.09, ir)) * fib;
    float pupil = 1.0 - smoothstep(-px, px, abs(iq.x) - 0.017 * sqrt(max(0.0, 1.0 - (iq.y / 0.08) * (iq.y / 0.08))));
    float spec = 1.0 - smoothstep(0.006, 0.011, length(q - ic - vec2(-0.03, -0.03)));
    vec3 eyeA = mix(mix(vec3(0.3, 0.06, 0.02), irisC, iris), vec3(0.02), pupil * iris);
    alb = mix(alb, vec3(0.1, 0.05, 0.05), lid); sh = mix(sh, 0.7 + 0.5 * (lens + 0.012) / 0.028, lid);
    alb = mix(alb, eyeA, eyeIn); sh = mix(sh, 1.0, eyeIn);
    col = mix(mix(col, vec3(0.2, 0.12, 0.12), 0.8), alb, d);
    lit *= mix(1.0, sh, d);
    if (!dead) {
      float heat = 0.6 + 0.4 * sin(uTime * 0.04 + dgN(q * 3.0) * 6.2832); // the lava breathes
      float flick = 0.7 + 0.3 * sin(uTime * 0.31 + R * 17.0) * sin(uTime * 0.17 + ang * 3.0);
      float rk = floor(ang / 6.2832 * 30.0);
      float runeF = 0.55 + 0.45 * sin(uTime * (0.1 + 0.08 * dgH(vec2(rk, 2.0))) + rk);
      float emb = 0.0;
      for (int k = 0; k < 8; k++) { // embers drifting out of the pit
        float fk = float(k), ph = fract(uTime * (0.0035 + 0.0015 * dgH(vec2(fk, 9.0))) + dgH(vec2(fk, 4.0)));
        float ea = fk * 0.785 + 0.4 * sin(ph * 6.0 + fk);
        vec2 ep = vec2(cos(ea), sin(ea)) * mix(0.12, 0.47, ph);
        emb += (1.0 - smoothstep(0.0, 0.008 + 0.004 * (1.0 - ph), length(q - ep))) * (1.0 - ph);
      }
      glow = (LAVA * crack * (1.0 - rim) * (1.0 - pit) * (1.0 - chan) * heat * 0.75
            + mix(LAVA, HOT, 0.4) * runes * runeF * flick * 1.1
            + LAVA * chan * (1.0 - runes) * 0.12 * heat
            + LAVA * gap * pit * 0.35 * heat * (1.0 - eyeIn)
            + mix(LAVA, HOT, 0.5) * gash * (0.7 + 0.3 * heat)
            + irisC * iris * (1.0 - pupil) * eyeIn * (0.55 + 0.25 * flick + 0.4 * young)
            + vec3(1.0, 0.95, 0.8) * spec * eyeIn * 0.6
            + HOT * emb * 0.9
            + LAVA * pit * (1.0 - smoothstep(0.0, 0.33, R)) * 0.3 * young) * d;
    }
  }
  else if (type == 14 && var >= 9000) { // Dimension Aurora Horror's summoning circle (redrawn 14 Dec 2026): white marble slabs with grey
    // veins, a raised rim with a gold line and a four-pointed gold star in each corner; a gold ring of engraved runes, a dark channel
    // inside it where aurora light (gold, sea green, rose) ripples round, a thin gold ring, an eight-pointed star of gold inlay;
    // and her emblem: a sword along the circle (+x) with a curved guard, a wrapped grip and a gem in its pommel, and two feathered
    // wings spread from its hilt. Motes of light circle in the channel; it glows brighter while the battle is young (she came through it).
    int pv = var - 9000;
    vec2 q = (vec2(float(pv / 20), float(pv - (pv / 20) * 20)) + p * 0.5 + 0.5) / 20.0 - 0.5;
    vec2 aq = abs(q);
    float R = length(q), m = max(aq.x, aq.y), ang = atan(q.y, q.x), px = 0.004;
    float young = 1.0 - smoothstep(60.0, 300.0, uTime);
    vec3 GOLD = vec3(1.0, 0.8, 0.42), WHITE = vec3(1.0, 0.97, 0.9);
    // marble slabs
    float vn = dgN(q * 9.0 + vec2(dgN(q * 3.0 + 7.0) * 2.5));
    float vein = 1.0 - smoothstep(0.0, 0.05, abs(vn - 0.5));
    vec2 sl = abs(fract(q * 4.0 + 0.5) - 0.5);
    float grout = 1.0 - smoothstep(0.0, 0.02, min(sl.x, sl.y));
    vec3 alb = vec3(0.92, 0.89, 0.82) * (1.0 - 0.14 * vein - 0.12 * grout);
    float sh = 0.92;
    float rim = smoothstep(0.455, 0.465, m);
    sh = mix(sh, 1.0 - dot(q, L) * 0.5, rim);
    float gl = 1.0 - smoothstep(0.003, 0.007, abs(m - 0.438));
    vec2 cs = aq - vec2(0.395);
    float star4 = 1.0 - smoothstep(-0.006, 0.006, sqrt(abs(cs.x)) + sqrt(abs(cs.y)) - sqrt(0.048));
    float cring = (1.0 - smoothstep(0.002, 0.005, abs(length(cs) - 0.022))) * (1.0 - star4);
    float gold = max(max(gl, star4), cring);
    // the rings
    float band = smoothstep(0.372, 0.377, R) * (1.0 - smoothstep(0.423, 0.428, R));
    float runes = hzRune(R, ang, 0.382, 0.418, 36.0, 1.0) * band;
    float chan = smoothstep(0.312, 0.317, R) * (1.0 - smoothstep(0.367, 0.372, R));
    float ring2 = 1.0 - smoothstep(0.003, 0.007, abs(R - 0.307));
    // an eight-pointed star of inlay, its rays tapering outwards (the long ones on the axes)
    float sa = ang / 0.7854, sk = floor(sa + 0.5), sd8 = abs(sa - sk) * 0.7854 * R;
    float rlen = mod(sk, 2.0) < 0.5 ? 0.295 : 0.235;
    float ray = (1.0 - smoothstep(-px, px, sd8 - 0.028 * clamp((rlen - R) / (rlen - 0.1), 0.0, 1.0))) * step(0.1, R);
    gold = max(gold, max(ring2, ray));
    // the wings: seven long feathers and five coverts a side, spread back from the hilt
    vec2 wq = vec2(q.x, aq.y);
    float wing = 0.0, wv = 0.0, we = 0.0, wu = 0.0;
    for (int k = 0; k < 12; k++) {
      bool cov = k >= 7;
      float t = cov ? float(k - 7) / 4.0 : float(k) / 6.0;
      float a = cov ? mix(1.85, 2.7, t) : mix(1.9, 2.85, t);
      float len = cov ? 0.085 + 0.025 * sin(t * 3.1) : 0.14 + 0.08 * sin(t * 2.6 + 0.3);
      float wdt = cov ? 0.03 : 0.022 + 0.006 * t;
      vec2 dir = vec2(cos(a), sin(a)), w = wq - vec2(-0.085, 0.028);
      float u = dot(w, dir), v = dot(w, vec2(-dir.y, dir.x)) - 0.6 * u * u;
      float e = length(vec2((u - len * 0.5) / (len * 0.5), v / wdt));
      float f = 1.0 - smoothstep(0.9, 1.0, e);
      if (f > 0.5 || f > wing) { wing = max(wing, f); wv = v / wdt; we = e; wu = u / len; }
    }
    wing *= 1.0 - smoothstep(0.298, 0.305, R);
    float shaft = (1.0 - smoothstep(0.04, 0.12, abs(wv))) * step(wu, 0.85);
    float barbs = 0.9 + 0.1 * sin((wu * 40.0 + abs(wv) * 3.0) * 3.1416);
    vec3 wAlb = WHITE * barbs * (1.0 - 0.5 * smoothstep(0.72, 0.98, we)) * mix(1.0, 0.82, wu); // each feather outlined against the next
    wAlb = mix(wAlb, GOLD, shaft * 0.7);
    // the sword
    float bw = 0.024 * clamp((0.275 - q.x) / 0.08, 0.0, 1.0);
    float blade = step(-0.07, q.x) * (1.0 - smoothstep(bw - px, bw + px, aq.y)) * step(q.x, 0.275);
    float fuller = blade * (1.0 - smoothstep(0.003, 0.006, aq.y)) * step(q.x, 0.17);
    float gq = q.x + 0.075 - 0.3 * q.y * q.y;
    float guard = (1.0 - smoothstep(0.011, 0.015, abs(gq))) * step(aq.y, 0.105)
                + (1.0 - smoothstep(0.014, 0.019, length(vec2(gq, aq.y - 0.105))));
    float grip = step(-0.15, q.x) * step(q.x, -0.083) * (1.0 - smoothstep(0.009, 0.012, aq.y));
    float wrap = 0.75 + 0.25 * step(0.5, fract((q.x + q.y * 0.6) * 90.0));
    float pomR = length(q - vec2(-0.168, 0.0));
    float pommel = 1.0 - smoothstep(0.022, 0.026, pomR), gem = 1.0 - smoothstep(0.011, 0.014, pomR);
    float hilt = max(min(guard, 1.0), max(grip, pommel));
    // put it together
    alb = mix(alb, GOLD * 0.95, gold * 0.9);
    alb = mix(alb, mix(GOLD * 0.9, vec3(0.5, 0.36, 0.14), runes), band); sh = mix(sh, 0.9 - dot(q / max(R, 1e-3), L) * 0.3 * sign(0.4 - R), band);
    alb = mix(alb, vec3(0.16, 0.17, 0.24), chan);
    alb = mix(alb, wAlb, wing); sh = mix(sh, 1.0 - 0.15 * abs(wv) * (1.0 - shaft), wing);
    alb = mix(alb, mix(vec3(0.92, 0.94, 1.0), vec3(0.62, 0.66, 0.74), fuller) * (0.9 + 0.2 * sign(q.y) * -L.y), blade);
    alb = mix(alb, GOLD * mix(1.0, wrap, grip), hilt); sh = mix(sh, 1.0, max(blade, hilt));
    alb = mix(alb, vec3(0.6, 0.9, 1.0), gem);
    if (dead) alb *= 0.65;
    col = mix(mix(col, vec3(0.86, 0.82, 0.72), 0.75), alb, d);
    lit *= mix(1.0, sh, d);
    if (!dead) {
      float wave = pow(0.5 + 0.5 * sin(ang * 2.0 - uTime * 0.04), 4.0); // light running round the runes
      vec3 aur = mix(GOLD, vec3(0.5, 1.0, 0.82), 0.5 + 0.5 * sin(ang * 3.0 + uTime * 0.021));
      aur = mix(aur, vec3(1.0, 0.55, 0.85), (0.5 + 0.5 * sin(ang * 5.0 - uTime * 0.017 + R * 30.0)) * 0.6);
      float curtain = 0.5 + 0.5 * sin(ang * 11.0 + 2.0 * sin(ang * 3.0 + uTime * 0.03) + uTime * 0.01);
      float fold = smoothstep(0.312, 0.372, R + 0.012 * sin(ang * 17.0 + uTime * 0.05));
      float motes = 0.0;
      for (int k = 0; k < 7; k++) {
        float fk = float(k), a = fk * 0.8976 + uTime * 0.0035 * (mod(fk, 2.0) < 0.5 ? 1.0 : -0.7);
        vec2 mp = vec2(cos(a), sin(a)) * (0.342 + 0.014 * sin(uTime * 0.02 + fk * 2.0));
        motes += (1.0 - smoothstep(0.0, 0.011, length(q - mp))) * (0.6 + 0.4 * sin(uTime * 0.09 + fk));
      }
      glow = (GOLD * runes * (0.35 + 1.0 * wave)
            + aur * chan * (0.15 + 0.55 * curtain * fold) * (0.8 + 0.4 * young)
            + WHITE * motes * 0.9
            + GOLD * gold * 0.18
            + WHITE * (wing * 0.06 + blade * 0.1) * (1.0 + 2.0 * young)
            + vec3(0.6, 0.9, 1.0) * gem * (0.7 + 0.3 * sin(uTime * 0.08))
            + GOLD * (1.0 - smoothstep(0.0, 0.3, R)) * 0.2 * young) * d;
    }
  }
  else if (type == 14 && var >= 8000) { // interdimensional horror pod (8 Dec 2026): a heavy containment vat, a dark shape curled up behind
    // green glass in a riveted cradle, held by four clamps; green sigils pulse round the rim and the thing inside stirs
    int pv = var - 8000;
    vec2 q = (vec2(float(pv / 10), float(pv - (pv / 10) * 10)) + p * 0.5 + 0.5) / 10.0 - 0.5;
    vec2 aq = abs(q);
    col = mix(col, vec3(0.30, 0.27, 0.34), 0.7); // dark iron whatever the side's colour
    float R = length(q), m = max(aq.x, aq.y), ang = atan(q.y, q.x);
    float base = 0.42 + 0.05 * step(0.5, fract((q.x - q.y) * 8.0));
    float rim = smoothstep(0.43, 0.455, m);
    base = mix(base, 0.78 - dot(q, L) * 0.6, rim);
    float rivet = (1.0 - smoothstep(0.012, 0.022, length(vec2(fract((q.x + 0.5) * 6.0) - 0.5, (aq.y - 0.47) * 6.0)))) * step(0.44, aq.y)
                + (1.0 - smoothstep(0.012, 0.022, length(vec2(fract((q.y + 0.5) * 6.0) - 0.5, (aq.x - 0.47) * 6.0)))) * step(0.44, aq.x);
    base += min(rivet, 1.0) * 0.35;
    // four clamps reaching in from the corners to the vat
    float clamp4 = (1.0 - smoothstep(0.025, 0.035, abs(aq.x - aq.y) * 0.7071)) * step(0.3, R) * step(m, 0.44);
    base = mix(base, 0.85 - dot(q, L) * 0.7, clamp4);
    // the vat: a ring of thick glass round a dark shape
    float vat = 1.0 - smoothstep(0.30, 0.315, R);
    float glassRim = (1.0 - smoothstep(0.012, 0.03, abs(R - 0.30)));
    float stir = sin(ang * 3.0 + uTime * 0.03) * 0.03 + sin(ang * 5.0 - uTime * 0.05) * 0.02;
    float beast = 1.0 - smoothstep(0.13 + stir, 0.17 + stir, R);
    base = mix(base, 0.25, vat);
    base = mix(base, 0.06, beast);
    base = mix(base, 1.05 - dot(normalize(q + 1e-5), L) * 0.4, glassRim);
    lit *= mix(1.0, base, d);
    if (!dead) {
      float pulse = 0.65 + 0.35 * sin(uTime * 0.35 + R * 9.0);
      float sig = step(0.5, fract(ang / 6.2832 * 12.0 + uTime * 0.004)) * (1.0 - smoothstep(0.0, 0.015, abs(R - 0.37)));
      float eyes = (1.0 - smoothstep(0.0, 0.022, length(q - vec2(0.045, 0.03 + stir)))) + (1.0 - smoothstep(0.0, 0.022, length(q - vec2(0.045, -0.03 + stir))));
      glow = (vec3(0.15, 1.0, 0.35) * vat * (1.0 - beast) * 0.55 * pulse + vec3(0.6, 1.0, 0.3) * sig * 0.8
            + vec3(0.95, 1.0, 0.35) * eyes * (0.6 + 0.4 * step(0.8, fract(uTime * 0.01))) + vec3(0.4, 1.0, 0.55) * glassRim * 0.25 * pulse) * d;
    }
  }
  else if (type == 14) { // shield generator: the 10x10 unit is one emitter, a glowing dish inside a ring of coils
    vec2 q = (vec2(float(var / 10), float(var - (var / 10) * 10)) + p * 0.5 + 0.5) / 10.0 - 0.5;
    vec2 aq = abs(q);
    float R = length(q), m = max(aq.x, aq.y), ang = atan(q.y, q.x);
    float base = 0.5 + 0.06 * step(0.5, fract(R * 12.0));
    float rim = smoothstep(0.44, 0.46, m);
    base = mix(base, 0.8 - dot(q, L) * 0.5, rim);
    // eight coils round the dish
    float coil = 1.0 - smoothstep(0.06, 0.075, length(vec2(R - 0.34, (fract(ang / 0.7854 + 0.5) - 0.5) * 0.27)));
    base = mix(base, 1.0 - dot(q, L) * 0.8, coil);
    float dish = 1.0 - smoothstep(0.24, 0.26, R);
    base = mix(base, 0.7 - dot(q, L) * 0.9, dish);
    lit *= mix(1.0, base, d);
    if (!dead) {
      float pulse = 0.75 + 0.25 * sin(uTime * 0.5 + R * 20.0);
      glow = (vec3(0.35, 0.9, 1.0) * (1.0 - smoothstep(0.0, 0.22, R)) * pulse + vec3(0.3, 0.85, 1.0) * coil * 0.35 * (0.6 + 0.4 * sin(uTime * 0.9 + ang * 4.0))) * d;
    }
  }
  col = col * max(lit, 0.0);
  // Glows go on after the dark outline (22 Nov 2026): guns point out of the hull, so their glowing
  // muzzles sit right on an open edge, and the outline was painting the cannons' red ember out.
  return mix(col, col * 0.3, ol * (0.4 + 0.6 * d)) + glow;
}
void main(){
  if (vShape > 9.5) {
    o = vec4(hullBlock(int(vShape - 10.0 + 0.5), vUV), 1.0);
  } else if (vShape < 0.5) {     // hull block: bevelled tile (far zoom, cheap)
    float e = max(abs(vUV.x), abs(vUV.y));
    float shade = 1.0 - smoothstep(0.6, 1.0, e) * 0.5 - vUV.y * 0.08;
    o = vec4(vCol.rgb * shade, 1.0);
  } else if (vShape < 1.5) {     // soft glow disc
    float a = clamp(1.0 - length(vUV), 0.0, 1.0); a *= a;
    o = vec4(vCol.rgb * a * vCol.a, 0.0);
  } else if (vShape < 2.5) {     // tracer streak, bright head at +x
    float ay = 1.0 - abs(vUV.y); float ax = vUV.x * 0.5 + 0.5;
    float a = ay * ay * ax * ax;
    o = vec4(vCol.rgb * a * vCol.a, 0.0);
  } else if (vShape < 3.5) {     // flat (far-zoom ship silhouette)
    o = vec4(vCol.rgb, 1.0);
  } else if (vShape > 3.55 && vShape < 3.95) { // the Inferno horror's own pieces (14 Dec 2026, its second round): scaled hide, wing membrane
    // Opaque pieces never blend, so a piece's alpha carries one shape parameter instead (par, 0..1).
    vec2 p = vUV; float par = vCol.a;
    vec2 L = rotd(vec2(-0.6, -0.8), vAng); vec3 Ln = normalize(vec3(L, 0.9));
    vec3 col;
    if (vShape < 3.65) { // 3.6: a stretch of its hide: a round bar (+x towards its head) covered in rows of scales, every other row half a
      // scale across, each plate lit at its front and dark under its rear lip; the paler belly shows along both sides; the fire inside
      // it glows in the seams between the plates (par: 0 none, 1 blazing)
      vec2 q = p * vSize; float rad = vSize.y, hl = max(vSize.x - rad, 0.001);
      float ax = max(abs(q.x) - hl, 0.0), d = length(vec2(ax, q.y)) / rad;
      if (d > 1.0) discard;
      float yy = q.y / rad; // lit as a tube, not a capsule: stretches overlapping along its back read as one body, not a string of beads
      vec3 n = normalize(vec3(0.0, yy, sqrt(max(0.0, 1.0 - yy * yy))));
      float lam = 0.4 + 0.6 * max(dot(n, Ln), 0.0);
      float sc = clamp(rad * 0.5, 0.2, 0.8);
      vec2 gq = vec2(q.x / sc, q.y / (sc * 0.92));
      gq.y += 0.5 * mod(floor(gq.x), 2.0);
      vec2 f = vec2(fract(gq.x), fract(gq.y) - 0.5);
      float plate = length(vec2((f.x - 0.42) * 1.1, f.y * 1.45));
      float seam = smoothstep(0.4, 0.6, plate);
      float w = abs(q.y) / rad;
      col = vCol.rgb * lam * (1.0 - 0.5 * seam) * (0.78 + 0.4 * f.x);
      col = mix(col, vec3(0.88, 0.42, 0.16) * lam * (1.0 - 0.3 * seam), smoothstep(0.6, 0.84, w) * 0.85);
      col = mix(col, col * 0.35, smoothstep(0.84, 1.0, abs(yy)) * 0.85);
      col = mix(col, col * 0.55, smoothstep(0.93, 1.0, d) * step(q.x, 0.0)); // a thin lip where it lies over the stretch behind
      col += vec3(1.0, 0.8, 0.6) * pow(max(dot(n, normalize(vec3(L, 1.5))), 0.0), 18.0) * 0.22 * (1.0 - seam);
      float fl = 0.7 + 0.3 * sin(uTime * 0.6 + gq.x * 1.7 + gq.y * 2.3);
      col += (vec3(1.0, 0.4, 0.06) * par * 1.25 * fl + vec3(1.0, 0.85, 0.4) * max(par - 0.6, 0.0) * 1.1) * seam * (1.0 - smoothstep(0.8, 1.0, d));
      col += vec3(0.5, 0.1, 0.0) * max(par - 0.7, 0.0) * 1.2 * (1.0 - seam);
    } else { // 3.7–3.79 / 3.8–3.89: a panel of wing membrane: a wedge from its apex (-x) out between two finger bones (the long one
      // along v = -1, or along v = +1 for 3.8…; the other (shape - 3.7 or 3.8) / 0.09 of its length), its trailing edge scalloped
      // between their tips; faint folds, darker along the bones and the edge. par = how far it has burned away: holes eat in from
      // the trailing edge and through the skin, each with a line of fire round it and charred skin behind that.
      bool flip = vShape > 3.795;
      float ratio = clamp((vShape - (flip ? 3.8 : 3.7)) / 0.09, 0.05, 1.0);
      float u = p.x * 0.5 + 0.5;
      if (u < 0.003) discard;
      float v = p.y / u;
      if (abs(v) > 1.0) discard;
      float hx2 = 2.0 * vSize.x, hy = vSize.y, leg = length(vec2(hx2, hy));
      float rho = u * length(vec2(hx2, hy * v)) / leg;
      float tv = (flip ? -v : v) * 0.5 + 0.5;
      float sag = min(0.84, 0.97 * hx2 / leg);
      float edge = mix(1.0, ratio, tv) * (1.0 - (1.0 - sag) * (1.0 - v * v));
      float rel = rho / max(edge, 0.01);
      if (rel > 1.0) discard;
      col = vCol.rgb * (0.8 + 0.2 * cos(v * 1.4)) * (0.93 + 0.07 * sin(v * 11.0 + rho * 3.0)) * (0.66 + 0.5 * rho);
      col = mix(col, col * 0.4, smoothstep(0.9, 1.0, rel));
      col = mix(col, col * 0.55, (1.0 - smoothstep(0.0, 0.14, 1.0 - abs(v))) * 0.6);
      if (par > 0.004) {
        float nz = dgN(vec2(rho * leg, v * rho * hy) * 1.5 + floor(vSize * 37.0));
        float fld = (1.0 - rel) * 0.5 + nz * 0.65 - par * 1.2;
        if (fld < 0.0) discard;
        col = mix(col, vec3(0.09, 0.03, 0.02), 1.0 - smoothstep(0.06, 0.32, fld));
        col = mix(col, mix(vec3(1.0, 0.93, 0.6), vec3(1.0, 0.42, 0.06), smoothstep(0.0, 0.07, fld)), 1.0 - smoothstep(0.03, 0.1, fld));
      }
    }
    o = vec4(col, 1.0);
  } else if (vShape > 5.5 && vShape < 8.5) { // horror flesh (8 Dec 2026, third round), drawn opaque with the hulls
    vec2 L = rotd(vec2(-0.6, -0.8), vAng); // the world's light, in this piece's own frame
    vec3 Ln = normalize(vec3(L, 0.9));
    vec2 p = vUV; float r = length(p);
    if (vShape < 6.5) { // 6: a wet lump of flesh, domed and mottled, darker at its edge
      if (r > 1.0) discard;
      vec3 n = normalize(vec3(p, sqrt(1.0 - r * r) * 0.9));
      float lam = 0.42 + 0.58 * max(dot(n, Ln), 0.0);
      float mott = 0.88 + 0.12 * sin(p.x * 7.0 + 2.5 * sin(p.y * 6.0 + vSize.x * 3.1)) * sin(p.y * 8.0 + vSize.y * 5.3);
      vec3 col = vCol.rgb * lam * mott;
      col = mix(col, col * 0.3, smoothstep(0.7, 1.0, r) * 0.85);
      col += vec3(0.55, 1.0, 0.6) * pow(max(dot(n, normalize(vec3(L, 1.6))), 0.0), 16.0) * 0.3; // wet sheen
      o = vec4(col, 1.0);
    } else if (vShape < 7.5) { // 7: a mouth: a fleshy lip, a ring of teeth pointing in, a dark gullet glowing green deep down
      if (r > 1.0) discard;
      float an = atan(p.y, p.x), tri = 1.0 - abs(fract(an * 1.4324 + vSize.x * 3.7) * 2.0 - 1.0); // 9 teeth round the ring
      float lip = 0.7 + 0.07 * sin(an * 3.0 + vSize.x * 7.0) + 0.04 * sin(an * 5.0 + vSize.y * 11.0); // a ragged, uneven lip
      vec3 col;
      if (r > lip) { float u = (r - lip) / (1.0 - lip); vec3 n = normalize(vec3(p * (u - 0.4), 0.7)); col = vCol.rgb * (0.4 + 0.6 * max(dot(n, Ln), 0.0)) * (0.85 + 0.15 * sin(an * 11.0 + vSize.x * 5.0)); col = mix(col, col * 0.3, smoothstep(0.75, 1.0, u)); }
      else if (r > lip - 0.36 * tri * tri) { float sh = 0.6 + 0.4 * dot(normalize(p), -L); col = vec3(0.84, 0.87, 0.68) * sh * (0.7 + 0.3 * (r - lip + 0.36) / 0.36); }
      else { float d = r / lip; col = mix(vec3(0.3, 0.85, 0.22), vec3(0.04, 0.02, 0.03), smoothstep(0.0, 0.65, d)); }
      o = vec4(col, 1.0);
    } else { // 8: a tentacle segment: a capsule, rounded across, faint rings, a row of pale suckers underneath
      vec2 q = p * vSize; float rad = vSize.y, hl = max(vSize.x - rad, 0.0);
      float ax = max(abs(q.x) - hl, 0.0), d = length(vec2(ax, q.y)) / rad;
      if (d > 1.0) discard;
      vec3 n = normalize(vec3(sign(q.x) * ax / rad, q.y / rad, sqrt(1.0 - d * d)));
      float lam = 0.42 + 0.58 * max(dot(n, Ln), 0.0);
      vec3 col = vCol.rgb * lam * (0.9 + 0.1 * sin(q.x * 6.0 / max(rad, 0.2)));
      float sp = rad * 1.5, u = mod(q.x + 50.0 * sp, sp) - sp * 0.5;
      float sk = length(vec2(u, q.y + rad * 0.5)) / (rad * 0.3);
      if (sk < 1.0 && rad > 0.25) col = mix(col, vec3(0.62, 0.78, 0.55) * lam, sk > 0.55 ? 0.9 : 0.35);
      col = mix(col, col * 0.35, smoothstep(0.7, 1.0, abs(q.y) / rad) * 0.8); // darker along its sides only, so joints don't show
      o = vec4(col, 1.0);
    }
  } else if (vShape > 8.5 && vShape < 8.95) { // the witch horror's own pieces (13 Dec 2026, her sixth round): cloth, limbs, talons, shards
    // Opaque pieces never blend, so a piece's alpha carries one shape parameter instead (par, 0..1).
    vec2 p = vUV; float par = vCol.a;
    vec2 L = rotd(vec2(-0.6, -0.8), vAng); vec3 Ln = normalize(vec3(L, 0.9)), Lh = normalize(vec3(L, 1.5));
    vec3 col;
    if (vShape < 8.65) { // 8.6: a petal of her gown: a long leaf, widest a third of the way from where it's gathered (-x) and drawn out
      // to a point (+x); satin, with a soft fold or two, darker up under the tier above, a thin pale hem along its free edge (par = how bright)
      float u = p.x * 0.5 + 0.5;
      float w = pow(max(sin(3.14159 * pow(u, 0.62)), 0.0), 0.85);
      if (w < 0.004) discard;
      float v = p.y / w;
      if (abs(v) > 1.0) discard;
      vec3 n = normalize(vec3(-0.2, v * 0.85, sqrt(max(0.0, 1.0 - v * v * 0.72))));
      float lam = 0.5 + 0.5 * max(dot(n, Ln), 0.0);
      float fold = 0.94 + 0.06 * sin(v * 4.0 + u * 2.0 + vSize.x * 7.0);
      col = vCol.rgb * lam * fold * (0.45 + 0.55 * smoothstep(0.0, 0.5, u));
      col += vec3(0.6, 0.45, 0.95) * pow(max(dot(n, Lh), 0.0), 12.0) * 0.22 * smoothstep(0.1, 0.5, u); // the satin's sheen
      float edge = (1.0 - abs(v)) * w * vSize.y; // blocks in from its edge
      float hemW = min(0.055, 0.2 * vSize.y);
      float hem = (1.0 - smoothstep(hemW, hemW * 1.8, edge)) * smoothstep(0.3, 0.7, u);
      col = mix(col, vec3(0.74, 0.62, 0.98) * (0.65 + 0.35 * lam), hem * par);
    } else if (vShape < 8.75) { // 8.7: a limb: a round bar tapering from its -x end to its +x end (par = how thin the far end is)
      vec2 q = p * vSize; float r0 = vSize.y, hl = max(vSize.x - r0, 0.001);
      float tt = clamp((q.x + hl) / (2.0 * hl), 0.0, 1.0), rad = r0 * mix(1.0, max(par, 0.08), tt);
      float ax = max(abs(q.x) - hl, 0.0), d = length(vec2(ax, q.y)) / rad;
      if (d > 1.0) discard;
      vec3 n = normalize(vec3(sign(q.x) * ax / rad, q.y / rad, sqrt(max(0.0, 1.0 - d * d))));
      float lam = 0.42 + 0.58 * max(dot(n, Ln), 0.0);
      col = vCol.rgb * lam;
      col = mix(col, col * 0.45, smoothstep(0.62, 1.0, abs(q.y) / rad) * 0.8); // rounder: darker along its sides
      col += vec3(0.9, 0.82, 1.0) * pow(max(dot(n, Lh), 0.0), 20.0) * 0.16;
    } else if (vShape < 8.85) { // 8.8: a talon: a blade hooking to one side as it narrows to its point (par: 0 hooks right, 0.5 straight, 1 left)
      float u = p.x * 0.5 + 0.5, bend = (par - 0.5) * 1.3;
      float w = 0.34 * pow(max(0.0, 1.0 - u), 0.75) + 0.012;
      float v = (p.y - bend * u * u) / w;
      if (abs(v) > 1.0 || u > 0.995) discard;
      float lam = 0.55 + 0.45 * max(dot(normalize(vec3(0.0, v, 0.7)), Ln), 0.0);
      col = mix(vCol.rgb * 0.3, vCol.rgb, smoothstep(0.05, 0.6, u)) * lam; // dark at the root, pale at the point
      col += vec3(1.0) * (1.0 - smoothstep(0.0, 0.35, abs(v + 0.25))) * 0.3 * smoothstep(0.1, 0.5, u); // a bright line along its edge
    } else if (vShape > 8.92) { // 8.93: smooth skin: a lit ellipse with a soft sheen (par unused)
      float r = length(p);
      if (r > 1.0) discard;
      vec3 n = normalize(vec3(p * 0.85, sqrt(max(0.0, 1.0 - r * r))));
      float lam = 0.5 + 0.5 * max(dot(n, Ln), 0.0);
      col = vCol.rgb * lam;
      col = mix(col, col * 0.6, smoothstep(0.7, 1.0, r) * 0.7);
      col += vec3(0.95, 0.9, 1.0) * pow(max(dot(n, Lh), 0.0), 16.0) * 0.14;
    } else { // 8.9: a shard of her mirror: a sliver of glass, split-lit, flashing as it turns (par = the flash)
      float u = p.x * 0.5 + 0.5;
      float w = 1.0 - abs(p.x) * (p.x > 0.0 ? 1.0 : 0.55);
      float v = p.y / max(w, 0.02);
      if (abs(v) > 1.0) discard;
      float facet = step(0.0, p.y + p.x * 0.3);
      col = vCol.rgb * (0.5 + 0.35 * facet + 0.15 * u);
      col += vec3(0.95, 0.9, 1.0) * par * (0.35 + 0.65 * facet);
    }
    o = vec4(col, 1.0);
  } else if (vShape > 8.5 && vShape < 9.5) { // 9: an angel's feather or robe (11 Dec 2026): a pale lit teardrop, pointed at +x
    // 9.2: the same teardrop of silk or hair (a witch's gown, 11 Dec 2026): no quill, a soft sheen; 9.4: a smooth ellipse (her skin)
    bool silk = vShape > 9.1, oval = vShape > 9.3;
    vec2 p = vUV; float w = oval ? 1.0 : max(0.06, 1.0 - 0.8 * max(p.x, 0.0));
    float r = length(vec2(p.x, p.y / w));
    if (r > 1.0) discard;
    vec2 L = rotd(vec2(-0.6, -0.8), vAng);
    vec3 n = normalize(vec3(p.x * 0.3, p.y / w * 0.8, sqrt(max(0.0, 1.0 - r * r))));
    float lam = 0.62 + 0.38 * max(dot(n, normalize(vec3(L, 0.9))), 0.0);
    float vane = 0.94 + 0.06 * sin(p.y / w * 9.0 + p.x * 14.0); // fine barbs
    vec3 col = vCol.rgb * lam * vane;
    col = mix(col, col * 0.78, smoothstep(0.75, 1.0, r));
    if (!silk) col += vec3(0.95, 0.75, 0.3) * (1.0 - smoothstep(0.0, 0.12, abs(p.y / w))) * 0.22 * step(-0.95, p.x); // a gold quill down its middle
    else col += vec3(0.9, 0.8, 1.0) * pow(max(dot(n, normalize(vec3(L, 1.4))), 0.0), oval ? 10.0 : 24.0) * (oval ? 0.18 : 0.3); // a soft sheen
    o = vec4(col, 1.0);
  } else if (vShape > 4.05 && vShape < 4.495) { // the Aurora horror's own pieces (14 Dec 2026, her second round): feathers, blade, silk, a cut's arc of light
    vec2 p = vUV; float par = vCol.a;
    if (vShape > 4.395) { // 4.40–4.44 / 4.45–4.49 (a glow, not a solid piece): the arc of light a cut leaves. The blade is along +x and has
      // swept there round the piece's middle (anticlockwise, or clockwise for 4.45…) through (shape − 4.40 or 4.45) / 0.04 × pi:
      // a crescent as long as the blade at the blade, thinning to its outer rim and fading back along the sweep
      bool cw = vShape > 4.447;
      float span = clamp((vShape - (cw ? 4.45 : 4.4)) / 0.04, 0.02, 1.0) * 3.14159;
      float r = length(p), an = atan(p.y, p.x);
      float tt = (cw ? an : -an) / span;
      float a = 0.0;
      if (tt >= 0.0 && tt <= 1.0 && r <= 1.0) {
        float band = smoothstep(0.58 + 0.34 * tt, 0.8 + 0.17 * tt, r) * (1.0 - smoothstep(0.95, 1.0, r));
        a = band * pow(1.0 - tt, 1.5) * (0.45 + 0.55 * smoothstep(0.84, 0.97, r)) * smoothstep(0.0, 0.07, tt);
      }
      o = vec4(vCol.rgb * a * par, 0.0);
      return;
    }
    vec2 L = rotd(vec2(-0.6, -0.8), vAng); vec3 Ln = normalize(vec3(L, 0.9));
    vec3 col; float u = p.x * 0.5 + 0.5, fire = 0.0;
    if (vShape < 4.15) { // 4.1: a feather: a narrow root (-x), a broad vane with a blunt rounded end (+x); a pale gold shaft, barbs slanting
      // back off it; pearl white shading to its own colour over the last half; darker at the root, where the feather beside it lies
      // over it. par = how far it has burned away, from the tip back, a line of white-gold fire along the burning edge
      float w = pow(max(sin(3.14159 * pow(u, 1.25)), 0.0), 0.5) * mix(1.0, 0.62, smoothstep(0.55, 1.0, u));
      if (w < 0.02) discard;
      float v = p.y / w;
      if (abs(v) > 1.0) discard;
      if (par > 0.004) { float e = 1.04 - par * 1.2 + 0.07 * sin(v * 5.0 + vSize.x * 31.0); if (u > e) discard; fire = 1.0 - smoothstep(0.0, 0.11, e - u); }
      vec3 n = normalize(vec3(0.0, v * 0.8, sqrt(max(0.0, 1.0 - v * v * 0.64))));
      float lam = 0.66 + 0.34 * max(dot(n, Ln), 0.0);
      float barb = 0.95 + 0.05 * sin(abs(v) * 7.0 - u * vSize.x * 9.0);
      col = mix(vec3(0.985, 0.975, 0.95), vCol.rgb, smoothstep(0.4, 0.95, u)) * lam * barb;
      col = mix(col, col * 0.7, (1.0 - smoothstep(0.0, 0.32, u)) * 0.75);
      col = mix(col, col * 0.8, smoothstep(0.78, 1.0, abs(v)) * 0.6);
      col += vec3(1.0, 0.85, 0.5) * (1.0 - smoothstep(0.0, 0.1, abs(v))) * 0.24 * (1.0 - 0.6 * u);
    } else if (vShape < 4.25) { // 4.2: her sword's blade: straight from the guard (-x), drawn in to a point over its last fifth; two bevels off a
      // bright ridge; par = how hot it is (white light)
      float w = u < 0.8 ? 1.0 - 0.2 * u : 0.84 * (1.0 - (u - 0.8) / 0.2);
      if (w < 0.02) discard;
      float v = p.y / w;
      if (abs(v) > 1.0) discard;
      col = vCol.rgb * (0.62 + 0.38 * (1.0 - abs(v))) * (v > 0.0 ? 1.0 : 0.74);
      col += vec3(1.0) * (1.0 - smoothstep(0.0, 0.16, abs(v))) * 0.4;
      col = mix(col, vec3(1.0, 0.97, 0.86), par);
    } else { // 4.3: a panel of her robe: gathered at the waist (-x), widening to a scalloped hem (+x); white silk in soft folds, a band of
      // gold above the hem; par = how far it has burned away into light, from the hem up
      float w = 0.3 + 0.7 * pow(u, 0.8), v = p.y / w;
      if (abs(v) > 1.0) discard;
      float hem = 1.0 - 0.03 * (1.0 + cos(v * 9.42));
      if (u > hem) discard;
      if (par > 0.004) { float e = 1.04 - par * 1.2 + 0.07 * sin(v * 6.0 + vSize.x * 17.0); if (u > e) discard; fire = 1.0 - smoothstep(0.0, 0.11, e - u); }
      float fold = sin(v * 7.0 + u * 2.5 + vSize.y * 9.0);
      vec3 n = normalize(vec3(-0.15, v * 0.7 + fold * 0.25, 1.0));
      float lam = 0.68 + 0.32 * max(dot(n, Ln), 0.0);
      col = vCol.rgb * lam * (0.93 + 0.07 * fold);
      col = mix(col, col * 0.72, (1.0 - smoothstep(0.0, 0.25, u)) * 0.6);
      float band = smoothstep(hem - 0.12, hem - 0.1, u) * (1.0 - smoothstep(hem - 0.05, hem - 0.035, u));
      col = mix(col, vec3(0.89, 0.7, 0.29) * (0.75 + 0.45 * lam), band);
    }
    col = mix(col, vec3(1.0, 0.95, 0.72), fire);
    o = vec4(col, 1.0);
  } else if (vShape > 4.5 && vShape < 5.5) { // ring (flak shockwave): a thin bright band at the edge
    float d = length(vUV);
    float a = clamp(1.0 - abs(d - 0.84) / 0.16, 0.0, 1.0); a *= a;
    o = vec4(vCol.rgb * a * vCol.a, 0.0);
  } else {                       // beam: even along its length
    float ay = 1.0 - abs(vUV.y);
    float a = ay * ay * (1.0 - smoothstep(0.85, 1.0, abs(vUV.x)));
    o = vec4(vCol.rgb * a * vCol.a, 0.0);
  }
}`;

const AIM_OUT = { a: 0, since: 0, next: 0 };
const FLAK_RIPPLE = [1.4, 0, 2.1, 0.7]; // ticks after the shot that each flak barrel fires (the shader's recoil uses the same)
const DEAD_BIT = 4194304; // debris flag in a detailed block's shape code (var takes bits 8-21: a 100x100 rift engine's place, or a 10x10 unit's place + 100 × direction)
const STRIDE = 7; // x, y, angle, sx, sy, shape, rgba(u32)

// Shield bubbles (15 Nov 2026): one quad per shielded ship over its distance map (model.shieldMap), so
// the bubble hugs the hull's real outline (holes in hollow fortresses included) with a rim of even width.
const SVS = `#version 300 es
layout(location=0) in vec2 corner;
uniform vec2 uCam, uScale, uC, uH; uniform float uA;
out vec2 vUV; out vec2 vP;
void main(){
  vP = corner * uH; vUV = corner * 0.5 + 0.5;
  float c = cos(uA), s = sin(uA);
  vec2 w = uC + vec2(vP.x*c - vP.y*s, vP.x*s + vP.y*c);
  gl_Position = vec4((w - uCam) * uScale, 0.0, 1.0);
}`;
const SFS = `#version 300 es
precision highp float;
in vec2 vUV; in vec2 vP; out vec4 o;
uniform sampler2D uMap; uniform float uMaxD, uEdge, uRim, uTime; uniform vec4 uCol;
void main(){
  float d = texture(uMap, vUV).r * uMaxD;            // distance to the hull, in blocks
  float x = d - uEdge;                                // < 0 inside the bubble
  float fw = max(fwidth(x), 1e-3), rw = max(uRim, 2.0 * fw);
  float in1 = 1.0 - smoothstep(-fw, fw, x), g = 1.0 - clamp(-x / rw, 0.0, 1.0);
  float rim = (g * g * 0.8 + smoothstep(1.0 - 1.5 * fw / rw, 1.0, g) * 0.6) * in1;
  float shim = 0.5 + 0.5 * sin(vP.x * 0.9 + uTime * 0.35) * sin(vP.y * 0.9 - uTime * 0.25);
  float a = rim + (0.07 + 0.06 * shim) * in1;
  o = vec4(uCol.rgb * a * uCol.a, 0.0);
}`;

class Batch {
  constructor(cap = 65536) { this.alloc(cap); this.n = 0; }
  alloc(cap) {
    const old = this.f;
    this.buf = new ArrayBuffer(cap * STRIDE * 4);
    this.f = new Float32Array(this.buf); this.u = new Uint32Array(this.buf); this.cap = cap;
    if (old) this.f.set(old);
  }
  push(x, y, a, sx, sy, shape, rgba) {
    if (this.n === this.cap) this.alloc(this.cap * 2);
    const o = this.n++ * STRIDE, f = this.f;
    f[o] = x; f[o + 1] = y; f[o + 2] = a; f[o + 3] = sx; f[o + 4] = sy; f[o + 5] = shape; this.u[o + 6] = rgba;
  }
}

/**
 * Far-zoom shape of a ship or wreck (21 Nov 2026): its blocks merged into cells of k × k blocks.
 * Each cell sits at the mean of its blocks (so edge cells don't stick out), lives until its last
 * block dies, and remembers which blocks it holds so its colour can be worked out per palette.
 * Built once per entity and k (k = 1, 2, 4 … as the camera zooms out), so drawing stays a pure
 * function of time.
 */
function lodCells(e, k, pal, accent) {
  // A ship that never loses a block looks like every other ship of its design (26 Dec 2026: a replay of 27,455 merchant
  // ships of one design made these for each ship, 360 million blocks' worth, the first time it was seen from far off):
  // those share one set of cells a design (on the model's template, `e.tpl`), coloured once for each side's palette.
  const T = e.tpl, shared = !!T && e.death === T.death, host = shared ? T : e;
  const cache = host.lodC || (host.lodC = new Map());
  let L = cache.get(k);
  if (!L) cache.set(k, (L = lodBuild(e, k)));
  if (!shared) { if (L.pal !== pal) lodColours(e, L, pal, accent); return L; }
  const by = L.by || (L.by = new Map());
  let V = by.get(pal);
  if (!V) { V = { n: L.n, x: L.x, y: L.y, death: L.death, cell: L.cell, col: new Uint32Array(L.n), pal: null }; lodColours(e, V, pal, accent); by.set(pal, V); }
  return V;
}
function lodBuild(e, k) {
  let L;
  const lx = e.lx, ly = e.ly, de = e.death, n = lx.length, ox = e.w / 2, oy = e.h / 2;
  const gw = Math.ceil(e.w / k) + 1, idx = new Map();
  const cell = new Int32Array(n);
  let m = 0;
  for (let i = 0; i < n; i++) {
    const key = Math.floor((ly[i] + oy) / k) * gw + Math.floor((lx[i] + ox) / k);
    let c = idx.get(key);
    if (c === undefined) { c = m++; idx.set(key, c); }
    cell[i] = c;
  }
  const x = new Float32Array(m), y = new Float32Array(m), cnt = new Float32Array(m), death = new Float32Array(m);
  for (let i = 0; i < n; i++) {
    const c = cell[i];
    x[c] += lx[i]; y[c] += ly[i]; cnt[c]++;
    if (de[i] > death[c]) death[c] = de[i];
  }
  for (let c = 0; c < m; c++) { x[c] /= cnt[c]; y[c] /= cnt[c]; }
  L = { n: m, x, y, death, cell, col: new Uint32Array(m), pal: null, by: null };
  return L;
}

/** Each cell's colour: the average of its blocks' colours, a little toward the side's colour so
 *  fleets stay easy to tell apart from far away (accent 0 = none, for wrecks). */
function lodColours(e, L, pal, accent) {
  const n = L.n, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n), w = new Float32Array(n);
  const ty = e.type, cell = L.cell;
  for (let i = 0; i < cell.length; i++) {
    const v = pal[ty[i]] >>> 0, c = cell[i];
    r[c] += v & 255; g[c] += (v >>> 8) & 255; b[c] += (v >>> 16) & 255; w[c]++;
  }
  const ar = accent & 255, ag = (accent >>> 8) & 255, ab = (accent >>> 16) & 255, mix = accent ? 0.45 : 0;
  for (let c = 0; c < n; c++) {
    const R = (r[c] / w[c]) * (1 - mix) + ar * mix, G = (g[c] / w[c]) * (1 - mix) + ag * mix, B = (b[c] / w[c]) * (1 - mix) + ab * mix;
    L.col[c] = (255 << 24) | (Math.min(255, B) << 16) | (Math.min(255, G) << 8) | Math.min(255, R);
  }
  L.pal = pal;
}

// little-endian RGBA packed into a u32 (bytes in memory: r, g, b, a)
const rgba = (hex, a = 255) => {
  const v = parseInt(hex.slice(1), 16);
  return ((a & 255) << 24) | ((v & 255) << 16) | (((v >> 8) & 255) << 8) | ((v >> 16) & 255);
};
const shade = (hex, k) => {
  const v = parseInt(hex.slice(1), 16);
  const ch = (s) => Math.min(255, Math.round(((v >> s) & 255) * k)).toString(16).padStart(2, '0');
  return '#' + ch(16) + ch(8) + ch(0);
};

// Point defence is one fixed colour for every side (owner: in the ship's colour it blended in).
const PD_COLOR = '#c2413f';

export const TEAM = [
  { name: 'Azure Compact', armor: '#5c7ea3', heavy: '#41597a', frame: '#90a6c0', hub: '#86e8ff', beam: '#63d4ff', accent: '#86e8ff' },
  { name: 'Ember Dominion', armor: '#a5684f', heavy: '#7a4a38', frame: '#c69c86', hub: '#ffd27a', beam: '#ff7a52', accent: '#ffb35c' },
];

function blockPalette(team, dead) {
  const T = TEAM[team], k = dead ? 0.7 : 1; // wrecks stay readable, just burnt
  const p = [];
  p[BT.HUB] = T.hub; p[BT.ARMOR] = T.armor; p[BT.HEAVY] = T.heavy; p[BT.FRAME] = T.frame;
  p[BT.THRUSTER] = '#3d434f'; p[BT.MEGA] = '#4a3f5c'; p[BT.GIGA] = '#5a3a4a'; p[BT.TERA] = '#3a4a5a'; p[BT.LASER] = team ? '#ffd9c9' : '#d8f4ff'; p[BT.CANNON] = '#9aa1ab'; p[BT.MISSILE] = '#b9b16c'; p[BT.PD] = PD_COLOR; p[BT.LANCE] = team ? '#8a4f63' : '#5b5f9c'; p[BT.GUIDED] = '#8fb79e'; p[BT.BAY] = '#c9a23c'; p[BT.FLAK] = '#6e6656'; p[BT.AUTO] = '#a7a08e'; p[BT.SHIELD] = '#2b6f7a'; p[BT.RIFT] = '#3c5a48'; p[BT.CARGO] = '#8a6a3c'; p[BT.CLONE] = '#2f7a5a'; p[BT.HORROR] = '#34503d'; p[BT.ANGEL] = '#d9c79a'; p[BT.DRAGON] = '#5a1a16'; p[BT.WITCH] = '#3a2448';
  return p.map((c) => (c ? rgba(dead ? shade(c, k) : c) : 0));
}
const PAL = [[blockPalette(0, false), blockPalette(1, false)], [blockPalette(0, true), blockPalette(1, true)]];

// Player colours (owner's request: ships are always drawn in their player's colour). A "look" is
// every colour one ship needs, built from one accent colour and cached per colour.
const mixHex = (a, b, k) => {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((x >> s) & 255) * (1 - k) + ((y >> s) & 255) * k).toString(16).padStart(2, '0');
  return '#' + ch(16) + ch(8) + ch(0);
};
const LOOKS = new Map();
function lookFor(hex) {
  hex = String(hex).toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(hex)) return null;
  let L = LOOKS.get(hex);
  if (L) return L;
  const armor = shade(mixHex(hex, '#6b7280', 0.35), 0.72);
  const T = { armor, heavy: shade(armor, 0.72), frame: shade(mixHex(hex, '#b8c0cc', 0.5), 0.85), hub: hex };
  const make = (dead) => {
    const p = [];
    p[BT.HUB] = T.hub; p[BT.ARMOR] = T.armor; p[BT.HEAVY] = T.heavy; p[BT.FRAME] = T.frame;
    p[BT.THRUSTER] = '#3d434f'; p[BT.MEGA] = '#4a3f5c'; p[BT.GIGA] = '#5a3a4a'; p[BT.TERA] = '#3a4a5a'; p[BT.LASER] = mixHex(hex, '#ffffff', 0.75); p[BT.CANNON] = '#9aa1ab'; p[BT.MISSILE] = '#b9b16c';
    p[BT.PD] = PD_COLOR; p[BT.LANCE] = shade(mixHex(hex, '#40404a', 0.5), 0.9); p[BT.GUIDED] = '#8fb79e'; p[BT.BAY] = '#c9a23c'; p[BT.FLAK] = shade(mixHex(hex, '#6e6656', 0.7), 0.95); p[BT.SHIELD] = shade(mixHex(hex, '#2b6f7a', 0.75), 0.95); p[BT.AUTO] = shade(mixHex(hex, '#a7a08e', 0.75), 1); p[BT.RIFT] = shade(mixHex(hex, '#3c5a48', 0.85), 1);
    p[BT.CARGO] = '#8a6a3c'; p[BT.CLONE] = '#2f7a5a'; // merchant ships (piracy, 7 Dec 2026)
    p[BT.HORROR] = shade(mixHex(hex, '#34503d', 0.8), 1); // horror pod (8 Dec 2026)
    p[BT.WITCH] = mixHex(hex, '#3a2448', 0.85); // witch's summoning mirror (11 Dec 2026): dark violet glass and silver whatever the side
    p[BT.DRAGON] = mixHex(hex, '#5a1a16', 0.85); // dragon's summoning gate (11 Dec 2026): obsidian and red whatever the side
    p[BT.ANGEL] = mixHex(hex, '#d9c79a', 0.85); // angel's summoning circle (11 Dec 2026): pale stone and gold whatever the side
    return p.map((c) => (c ? rgba(dead ? shade(c, 0.7) : c) : 0));
  };
  L = { pal: [make(false), make(true)], lod: rgba(hex), engine: rgba(hex, 150), accent: hex };
  LOOKS.set(hex, L);
  return L;
}
const DEFAULT_SIDES = TEAM.map((T) => T.accent), DEFAULT_ENGINE = ['#58b8ff', '#ff8a3d'];
export const HORROR_COLOR = '#3dff8f'; // the interdimensional horrors' side (8 Dec 2026; green, the colour of interdimensional energy)

/**
 * Colour a replay's ships by player: meta.colors ([start, n, colour] per group of ships) when the
 * replay has it, else sideColors ([attacker, defender]) for every ship on that side, else the
 * usual azure/ember. Effects (beams, missiles) take their side's colour. Returns the two side colours.
 */
export function applyColors(model, sideColors) {
  const nT = model.teams || 2;
  // sideColors come from the galaxy log as [attacker, defender], which is only the side order of
  // the old two-sided replays. Since free-for-all battles the world's side is team 0 and the
  // attackers come after it, so a replay that records its players' colours (meta.colors) must
  // take each side's colour from its own ships (fixed Nov 2026: fighters, missiles, beams and
  // the name labels were drawn in the other player's colour).
  const own = (model.meta.colors || []).length > 0;
  // Replays recorded before the colours were respread (26 Nov 2026) are drawn in the new ones.
  const sides = Array.from({ length: nT }, (_, t) => (own ? null : recolor(sideColors?.[t] || null)));
  const byShip = new Array(model.meta.shipCount).fill(null);
  for (const [start, n, c] of model.meta.colors || []) { const col = recolor(c); for (let k = start; k < start + n && k < byShip.length; k++) byShip[k] = col; }
  // A side with no colour given takes the colour of its first ship (the leader's group comes first).
  for (let t = 0; t < nT; t++) if (!sides[t]) for (let k = 0; k < byShip.length; k++) if (byShip[k] && model.ents[k].team === t) { sides[t] = byShip[k]; break; }
  for (let k = 0; k < model.ents.length; k++) {
    const e = model.ents[k];
    e.look = e.parent ? e.parent.look : lookFor(byShip[k] || sides[e.team] || '') || null;
  }
  if (model.meta.horror && model.meta.horror.team < nT) sides[model.meta.horror.team] = HORROR_COLOR; // 8 Dec 2026: the horrors' side is green
  const out = sides.map((c, t) => (lookFor(c || '') ? c : DEFAULT_SIDES[t] || '#9aa4b4'));
  for (let t = 0; t < nT; t++) {
    const custom = out[t] !== DEFAULT_SIDES[t];
    C.beam[t] = rgba(custom ? out[t] : TEAM[t].beam, 255); C.mGlow[t] = C.beam[t];
    C.mTip[t] = rgba(out[t]); C.lod[t] = rgba(out[t]);
    C.engine[t] = rgba(custom ? out[t] : DEFAULT_ENGINE[t], 150);
    C.pd[t] = rgba(custom ? mixHex(out[t], '#ffffff', 0.6) : ['#bff3ff', '#ffd0b8'][t], 255);
  }
  return out;
}
const FLAK_LIFE = 40; // ticks a flak burst is drawn for (its smoke lingers)
const LANCE_CHARGE = 6, LANCE_LIFE = 16; // heavy laser: charge-up and beam life, in ticks
const RIFT_BOOM = 60; // ticks a rift engine's detonation is drawn for
const HORROR_REACH = 8.5; // blocks from a horror's middle its drawing stays within: its body in the battle, HORROR.r 7 + 1.5 skin (8 Dec 2026, third round)
const HORROR_POP = 5; // ticks a dying horror bloats before it bursts (8 Dec 2026, fourth round)
const GRACE_LIFE = 20; // ticks the light an angel shields a ship with is drawn for (beam kind 7)
const ANGEL_BOOM = 60; // ticks an angel coming through (explosion 17) is drawn for
// Deaths of the government horrors (12 Dec 2026, owner: "better more detailed death animations for the 3 unique government horror units"):
// DEATH_POP ticks of death throes (her body, drawn by drawAngel / drawDragon / drawWitch), then the burst; how long each death is drawn.
const DEATH_POP = 8, ANGEL_DEATH = 120, DRAGON_DEATH = 130, WITCH_DEATH = 112;
// The witch horror's skeleton (13 Dec 2026, sixth round), in blocks: her chest ahead of her middle; hips, neck and head along her
// spine; shoulders (half-width shW, shF ahead of her chest); upper arm L1 and forearm L2; a stride of `stride` blocks along her path,
// each hand planted for the first `stance` of it, reachF ahead of her chest and reachN out to its side; at a hull she leans in `lean`
// and jabs `jab` further with each strike; inT / outT: ticks before a burst's first strike and after its last that she turns to it.
const WR = { chest: 1.2, hip: 2.0, neck: 1.0, head: 0.8, shW: 1.1, shF: 0.4, L1: 2.6, L2: 2.9, stride: 15, stance: 0.42, reachF: 4.4, reachN: 2.3, lean: 2.4, jab: 1.0, inT: 4.2, outT: 5, ap: 5.6 }; // ap: each of the two bones of an appendage
const sm01 = (x) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };
const par = (col, v) => (col & 0xffffff) | ((Math.max(0, Math.min(1, v)) * 255) << 24); // an opaque piece's shape parameter rides in its colour's alpha (shapes 8.6–8.9)
const mixCol = (a, b, f) => { // blend two packed colours (f 0 = a, 1 = b); keeps a's alpha
  f = Math.max(0, Math.min(1, f));
  const ch = (sh) => (((a >>> sh) & 255) * (1 - f) + ((b >>> sh) & 255) * f) & 255;
  return (a & 0xff000000) | (ch(16) << 16) | (ch(8) << 8) | ch(0);
};
const HORROR_BOOM = 80; // ticks a horror's death, its coming through, or a pod bursting is drawn for
const TELE_PRE = 10, TELE_POST = 18; // an admiral's ship teleporting out: ticks of shimmer before, effect after (3.0)
const FIGHTER_DEATH = 12; // a shot-down fighter tumbles and burns out over this many ticks (1.2 s)
if (FIGHTER_DEATH >= FIGHTER_POST) throw new Error('FIGHTER_POST in model.js must cover FIGHTER_DEATH');
const alpha2 = (col, k) => (col & 0xffffff) | ((Math.max(0, Math.min(1, k)) * 255) << 24);
const fadeCol = (col, k) => (col & 0xffffff) | ((((col >>> 24) * Math.max(0, Math.min(1, k))) | 0) << 24); // scales the colour's own alpha
const C = {
  tracer: rgba('#ffe7a6', 230), impact: rgba('#ffc46b', 255), spark: rgba('#ff9d47', 255), sparkHot: rgba('#fff1c4', 255),
  missile: rgba('#ffffff', 255), trail: rgba('#ff8a3d', 200), boom: rgba('#ff9b45', 255), boomCore: rgba('#fff4d6', 255),
  engine: [rgba('#58b8ff', 150), rgba('#ff8a3d', 150)], beam: TEAM.map((t) => rgba(t.beam, 255)),
  pd: [rgba('#bff3ff', 255), rgba('#ffd0b8', 255)], beamCore: rgba('#ffffff', 255), pop: rgba('#ffffff', 255),
  mBody: rgba('#c9ccd3'), mTip: TEAM.map((t) => rgba(t.accent)), mFlame: rgba('#ffb04a', 255),
  mGlow: TEAM.map((t) => rgba(t.beam, 255)), smoke: rgba('#9a8f86', 255),
  lod: TEAM.map((t) => rgba(t.accent)), lodDead: rgba('#7a7c86'), hotChunk: rgba('#ff7a2e', 255),
  // Plasma cannon: blue whatever the side (owner: "blue with a trail, that would look like plasma").
  plGlow: rgba('#2f7dff', 255), plBody: rgba('#6fd2ff', 255), plCore: rgba('#f4fcff', 255), plTrail: rgba('#3fa0ff', 220),
  fBody: rgba('#d3d9e3'), fCanopy: rgba('#7fd8ff'), // fighters
  // Flak (14 Nov 2026): hot amber shells, a white flash and a spray of orange shrapnel streaks.
  flShell: rgba('#fff0c2', 255), flTrail: rgba('#ffb347', 210), flFlash: rgba('#fff8e8', 255), flRing: rgba('#ffe0b0', 255), flCore: rgba('#fff0a0', 255), flGlow: rgba('#ff9a3c', 255),
  shield: rgba('#6fe8ff', 255),
  // Rift engine (22 Nov 2026): green whatever the side (owner: "I want the projectiles to be green").
  rfGlow: rgba('#2dff6a', 255), rfBody: rgba('#8dffb0', 255), rfCore: rgba('#effff4', 255), rfDeep: rgba('#0f8a3e', 255), rfTrail: rgba('#3dff86', 255), rfArc: rgba('#c8ffd8', 255),
  // Interdimensional horrors (8 Dec 2026): a dark green armoured hulk, glowing green tentacles and veins, yellow-green eyes.
  hrBody: rgba('#10261a'), hrHide: rgba('#22543a'), hrPlate: rgba('#173a26'), hrVein: rgba('#b8ff4a', 255), hrAura: rgba('#1fff5a', 255), hrTent: rgba('#4dff7a', 255), hrTip: rgba('#d8ff8a', 255), hrEye: rgba('#f4ff5a', 255), hrCore: rgba('#eaffea', 255),
  hrFlesh: rgba('#2e6a42'), hrTentS: rgba('#1d4a2e'), hrDark: rgba('#07120b'), hrLip: rgba('#3f5a36'), hrMist: rgba('#3f8a55', 255), hrIchor: rgba('#9dff5a', 255), // third round: flesh, tentacles, eye sockets, lips
  // Angels (11 Dec 2026): glowing white and gold (owner: "glowing white/gold with angel wings and a sword").
  // Red dragons (11 Dec 2026): red scales, dark wing membranes, bone horns, yellow eyes; their fireballs orange and gold.
  dgScale: rgba('#b3241c'), dgDark: rgba('#5e100c'), dgMem: rgba('#6a1512'), dgBelly: rgba('#d8622a'), dgHorn: rgba('#e8d2a0'), dgEye: rgba('#ffd24a', 255), dgGlow: rgba('#ff4a14', 255), dgChar: rgba('#2a0a06'), dgMem2: rgba('#4c0f0d'), dgAsh: rgba('#6e6660'), dgRidge: rgba('#e0a860'), dgCoal: rgba('#642618'), dgLimb: rgba('#8a1a15'), // second round (14 Dec 2026): the inner wing panel, ash
  // Interdimensional witches (11 Dec 2026): violet skin, black hair and gown, purple glowing claws and eyes; hex missiles magenta.
  wcSkin: rgba('#c3a6e6'), wcSkin2: rgba('#9274c2'), wcFace: rgba('#e9dcf8'), wcInk: rgba('#241238'), wcInk2: rgba('#2f1650'), wcRoyal: rgba('#5a2496'), wcRoyal2: rgba('#4a1c80'), wcBodice: rgba('#33154f'), wcSash2: rgba('#a02a6e'), wcTalon: rgba('#f6ecff'), wcCrown: rgba('#efe6f7'), wcHair2: rgba('#34235a'), wcMirror: rgba('#b9b4d6'), wcChip: rgba('#3a3440'), wcBone: rgba('#e6dcc8'), wcBone2: rgba('#b9ab95'), wcDark: rgba('#1e1028'), wcGown: rgba('#3b1856'), wcTrim: rgba('#c9a8ff'), wcHair: rgba('#110a1c'), wcClaw: rgba('#f2d0ff'), wcGlow: rgba('#b84cff', 255), wcCore: rgba('#ffe6ff', 255), wcPink: rgba('#ff5ae6', 255), wcGown2: rgba('#28103a'), wcDress: rgba('#4c2070'), wcHem: rgba('#8c5cb8'), wcSash: rgba('#7a1f58'), wcScratch: rgba('#fff3e6', 255), wcSpark: rgba('#ffd2a0', 255),
  fbCore: rgba('#fff4c0', 255), fbBody: rgba('#ffb028', 255), fbGlow: rgba('#ff4410', 255), fbSmoke: rgba('#5a4a44', 255),
  anGlow: rgba('#ffd46a', 255), anWhite: rgba('#fff8e6', 255), anCore: rgba('#ffffff', 255), anFeather: rgba('#f6f1e4'), anTip: rgba('#efd38a'), anRobe: rgba('#fbf7ee'), anGold: rgba('#e2b24a'), anHair: rgba('#f0cf7e'), anBlade: rgba('#e8f0ff'), anHalo: rgba('#ffe28a', 255), anAsh: rgba('#5c544c'), anTip2: rgba('#e3b44c'), anSkin: rgba('#f6e3c8'), anGoldD: rgba('#9c7426'), whiteShield: rgba('#fffdf4', 255),
  fxFury: rgba('#ff5a1e', 255), fxFire: rgba('#ff9a3a', 255), fxEmber: rgba('#ffe0a0', 255), fxCurse: rgba('#9a3cf0', 255), fxHex: rgba('#c77dff', 255), fxHexCore: rgba('#f3dcff', 255), // a dragon's fury, a witch's curse (12 Dec 2026)
  autoHalo: rgba('#ff8a1e', 255), autoFlash: rgba('#ffd27a', 255), autoSpark: rgba('#ffb347', 255), flShrap: rgba('#ffc070', 255), tracer: rgba('#ffe58a', 255), tracerHot: rgba('#fffbe8', 255), flSmoke: rgba('#8c8278', 255),
};

// The Inferno horror's skeleton (14 Dec 2026, its second round), in blocks at its true size: `len` snout to tail blade; its neck
// leaves its chest `neck0` ahead of its middle (where the sim has it), its head's middle rests `head` ahead and its jaws' tip
// `skull` beyond that (so its mouth is DRAGON.mouth, 9, ahead: where the sim starts its fireballs); `nn` points along its neck;
// `st` = stations down its back and tail (blocks behind its middle, along the path it has flown) and `rad` the hide's half width
// at each; `spade` the tail blade; `L1`, `L2`, `fin` its wing's upper arm, forearm and four fingers; `beat` its wingbeat (rad a
// tick: one every 1.5 s); it starts to draw breath `inT` ticks before a breath's first fireball and is itself again `outT` after.
const DG = {
  len: 28, neck0: 2.0, head: 6.9, skull: 1.75, nn: 5,
  st: [0, 1.5, 3.0, 4.5, 5.9, 7.2, 8.5, 9.8, 11.1, 12.4, 13.7, 15.0, 16.2],
  rad: [2.15, 2.25, 2.05, 1.7, 1.35, 1.12, 0.95, 0.8, 0.67, 0.55, 0.45, 0.36, 0.28],
  spade: 3.0, L1: 2.4, L2: 3.3, fin: [7.6, 7.6, 7.0, 6.2], beat: 0.42, inT: 6, outT: 8,
};
const dgNewRig = () => {
  const n = DG.st.length, wing = () => ({ sh: [0, 0], e: [0, 0], w: [0, 0], hp: [0, 0], t: [[0, 0], [0, 0], [0, 0], [0, 0]], fold: 0 });
  return { sx: new Float64Array(n), sy: new Float64Array(n), sa: new Float64Array(n), hid: new Uint8Array(n), nx: new Float64Array(DG.nn), ny: new Float64Array(DG.nn), w: [wing(), wing()], B: {}, o: {}, o2: {}, p0: {}, p1: {} };
};
/** A panel of wing membrane (shader shapes 3.7 / 3.8): a wedge from apex W out to P1 and P2, its far edge scalloped between them; burn 0..1 = how far it has burned away. */
const dgWedge = (sol, W, P1, P2, col, burn) => {
  const a1 = Math.atan2(P1[1] - W[1], P1[0] - W[0]), l1 = Math.hypot(P1[0] - W[0], P1[1] - W[1]), l2 = Math.hypot(P2[0] - W[0], P2[1] - W[1]);
  let d = Math.atan2(P2[1] - W[1], P2[0] - W[0]) - a1;
  d -= Math.round(d / 6.283185307) * 6.283185307;
  const phi = Math.abs(d) / 2;
  if (phi < 0.02 || phi > 1.35 || l1 < 1e-3 || l2 < 1e-3) return;
  const ax = a1 + d / 2, leg = Math.max(l1, l2), hx = leg * Math.cos(phi) / 2, hy = leg * Math.sin(phi);
  const longPlus = (d > 0 ? l2 : l1) >= leg; // is the long leg the one on the piece's +y side?
  sol.push(W[0] + Math.cos(ax) * hx, W[1] + Math.sin(ax) * hx, ax, hx, hy, (longPlus ? 3.8 : 3.7) + 0.09 * (Math.min(l1, l2) / leg), par(col, burn));
};
/** A bone's colour as it cools: white-hot, orange, red, charred black, then ash grey (h 1 … 0). */
const dgHot = (h) => (h > 0.75 ? mixCol(C.fbBody, C.fbCore, (h - 0.75) * 4) : h > 0.4 ? mixCol(C.dgGlow, C.fbBody, (h - 0.4) / 0.35) : h > 0.12 ? mixCol(C.dgCoal, C.dgGlow, (h - 0.12) / 0.28) : mixCol(C.dgAsh, C.dgCoal, Math.max(0, h) / 0.12));
const wrapA = (a) => { a %= 2 * Math.PI; return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; };
// The Dimension Aurora Horror's skeleton (second round, 14 Dec 2026), in blocks: a wing's arm (shoulder to wrist) and hand (wrist to
// tip), her blade, how far in front of her chest her sword hand goes in a cut and in the thrust; ticks before a combo she begins to
// pull up and after it she is back in flight (pre, post), the same for a white shield (gPre, gPost); wingbeats a tick; ticks she
// takes to unfold after coming through; the order her robe's five panels are drawn in.
const AU = { arm: 2.2, hand: 2.6, blade: 5.4, reach: 1.35, lunge: 2.3, pre: 4, post: 7, gPre: 5, gPost: 16, beat: 0.05, born: 12, panel: [-2, 2, -1, 1, 0] };
const AU_COL = [C.anFeather, C.anTip, C.anTip2]; // a feather's own colour, which its tip shades to: cream, pale gold, gold (the outer primaries)
const auNewRig = () => {
  const pt = () => [0, 0], wing = () => ({ S: pt(), W: pt(), T: pt() }), arm = () => ({ s: pt(), e: pt(), h: pt() });
  return { o: {}, o2: {}, B: {}, p: pt(), head: pt(), sh: pt(), hip: pt(), fe: new Float32Array(96 * 8), nf: 0, cl: new Float32Array(24 * 6), nc: 0, key: new Float32Array(64), w: [wing(), wing()], arm: [arm(), arm()], arc: [{ a: 0, span: 0, sg: 1, k: 0 }, { a: 0, span: 0, sg: 1, k: 0 }], arcN: 0 };
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error('This viewer needs WebGL2, which this browser has turned off.');
    this.gl = gl;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    this.prog = prog;
    this.uCam = gl.getUniformLocation(prog, 'uCam');
    this.uScale = gl.getUniformLocation(prog, 'uScale');
    this.uDet = gl.getUniformLocation(prog, 'uDet'); this.uTime = gl.getUniformLocation(prog, 'uTime');
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    const S = STRIDE * 4;
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, S, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, S, 12); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, S, 24); gl.vertexAttribDivisor(3, 1);
    const sp = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, SVS], [gl.FRAGMENT_SHADER, SFS]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(sp, sh);
    }
    gl.linkProgram(sp);
    this.sprog = sp;
    this.su = {};
    for (const n of ['uCam', 'uScale', 'uC', 'uH', 'uA', 'uMap', 'uMaxD', 'uEdge', 'uRim', 'uTime', 'uCol']) this.su[n] = gl.getUniformLocation(sp, n);
    this.shields = []; // shield bubbles to draw this frame: [entity, x, y, angle, alpha, grow, white]
    this.shTex = new Map(); // shield map (model.shieldMapOf) -> { tex, ver }
    this.shModel = null;
    this.solid = new Batch(1 << 17);
    this.glow = new Batch(1 << 16);
    this.tr = { x: 0, y: 0, a: 0 };
    this.stats = { blocks: 0, effects: 0, ships: 0 };
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(this.canvas.clientWidth * dpr), h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }

  /** cam: {x, y, zoom} where zoom = CSS pixels per block. t: time in ticks. */
  draw(model, t, cam) {
    this.resize();
    const { gl, solid, glow, tr } = this;
    solid.n = 0; glow.n = 0; this.shields.length = 0;
    if (this.shModel !== model) { for (const v of this.shTex.values()) gl.deleteTexture(v.tex); this.shTex.clear(); this.shModel = model; }
    const cw = this.canvas.clientWidth, chh = this.canvas.clientHeight, z = cam.zoom;
    const hw = cw / 2 / z, hh = chh / 2 / z;
    const vx0 = cam.x - hw, vx1 = cam.x + hw, vy0 = cam.y - hh, vy1 = cam.y + hh;
    const vis = (x, y, r) => x + r > vx0 && x - r < vx1 && y + r > vy0 && y - r < vy1;
    const px = 1 / z; // one CSS pixel in world units
    const lod = z < 0.9;
    const dpr = Math.min(2, window.devicePixelRatio || 1), detail = z * dpr >= 2.5; // detailed blocks from 2.5 screen pixels per block
    let blocks = 0, ships = 0;

    // Skip anything that can't be on screen without working out where it is (21 Nov 2026: a
    // 20,000-ship replay has ~100,000 ships and wrecks, and placing every one every frame was most
    // of the frame). Each one's last known centre and replay time are kept (lastPos); if it couldn't
    // have moved onto the screen since then at its own top speed (model.speeds), it's skipped. Exactly what
    // is drawn doesn't change.
    const whole = model.whole || null; // a battle fought whole (wholeHulls.js): only what is on screen, worked out as it is looked at
    const ents = whole ? whole.visible(t, vis, z, lod) : model.ents, speed = whole ? null : model.speeds();
    if (!whole && this.lastModel !== model) { this.lastModel = model; this.lastPos = new Float64Array(ents.length * 3).fill(NaN); }
    const LP = this.lastPos;
    for (let ei = 0; ei < ents.length; ei++) {
      const e = ents[ei];
      if (whole) {
        if (lod) { this.drawFar(whole, model, e, t, tr, px, vis); if (t < e.t1) ships++; continue; }
        if (e.whole) whole.at(e, t, tr); else model.transform(e, t, tr);
      } else {
      if (t < e.t0 || t >= e.t1) continue;
      const o = ei * 3;
      if (LP[o + 2] === LP[o + 2] && !vis(LP[o], LP[o + 1], e.radius + speed[ei] * Math.abs(t - LP[o + 2]))) continue;
      model.transform(e, t, tr);
      LP[o] = tr.x; LP[o + 1] = tr.y; LP[o + 2] = t;
      }
      if (!vis(tr.x, tr.y, e.radius)) continue;
      const dead = e.kind === 1;
      if (!dead) ships++;
      // Far zoom (owner, 21 Nov 2026: ships turned into coloured squares, "ugly"): the ship's own
      // shape shrunk down. Its blocks are merged into square cells of k × k blocks (k a power of 2,
      // so a cell is about a screen pixel), each drawn in the average colour of its blocks and shown
      // while any of them is alive. A pure function of time like the rest; cells cached per k.
      if (lod) {
        const k = 2 ** Math.max(0, Math.floor(Math.log2(px))); // cells under ~1 px, drawn at least ~1.2 px so they join up
        const pal = e.look ? e.look.pal[dead ? 1 : 0] : PAL[dead ? 1 : 0][e.team];
        const L = lodCells(e, k, pal, dead ? 0 : (e.look ? e.look.lod : C.lod[e.team]));
        const c = Math.cos(tr.a), s = Math.sin(tr.a), hs = Math.max(k * 0.5, px * 0.6);
        for (let i = 0; i < L.n; i++) {
          if (L.death[i] <= t) continue;
          solid.push(tr.x + L.x[i] * c - L.y[i] * s, tr.y + L.x[i] * s + L.y[i] * c, tr.a, hs, hs, 3, L.col[i]);
          blocks++;
        }
        if (!dead && (e.shN || e.wsN || e.fxK)) this.drawShield(model, e, t, tr, px);
        if (!dead && e.rfEng) this.drawRiftEngine(model, e, t, tr, px);
        continue;
      }
      const c = Math.cos(tr.a), s = Math.sin(tr.a), pal = e.look ? e.look.pal[dead ? 1 : 0] : PAL[dead ? 1 : 0][e.team];
      const lx = e.lx, ly = e.ly, ty = e.type, de = e.death;
      if (!detail) {
        const bs = Math.max(0.5, px * 0.6);
        for (let i = 0; i < lx.length; i++) {
          if (de[i] <= t) continue;
          solid.push(tr.x + lx[i] * c - ly[i] * s, tr.y + lx[i] * s + ly[i] * c, tr.a, bs, bs, 0, pal[ty[i]]);
          blocks++;
        }
      } else {
        // Detailed blocks: which sides are open (for bevels and outlines). Small guns are fixed mounts
        // pointing out of the hull; flak and plasma turrets turn to aim (ReplayModel.aimAt). Pure
        // function of time, like the rest.
        const nb = e.nb, un = e.unit, deadBit = dead ? DEAD_BIT : 0, gun = e.gun, rf = e.rfEng ? model.riftEngines(e, t) : null;
        let aimA = null, aimS = null;
        if (gun) { // flak and plasma turrets turn to aim (22 Nov 2026); a wreck's stays where it was when it broke off
          const src = e.kind === 0 ? e : e.parent, at = e.kind === 0 ? t : e.t0, G = model.designs[src.design]._guns;
          aimA = e._aimA || (e._aimA = new Float32Array(G.length)); aimS = e._aimS || (e._aimS = new Float32Array(G.length));
          for (let k = 0; k < G.length; k++) {
            model.aimAt(src, k, at, AIM_OUT);
            aimA[k] = AIM_OUT.a; aimS[k] = e.kind === 0 ? Math.min(AIM_OUT.since, 99) : 99;
            // a plasma barrel charging up (the 0.6 s before it fires) gets minus the ticks left
            if (e.kind === 0 && G[k].type === BT.LANCE && AIM_OUT.next < 6 && AIM_OUT.since >= 12) aimS[k] = -Math.max(AIM_OUT.next, 0.01);
          }
        }
        for (let i = 0; i < lx.length; i++) {
          if (de[i] <= t) continue;
          const o = i * 4, a0 = nb[o], a1 = nb[o + 1], a2 = nb[o + 2], a3 = nb[o + 3];
          const mask = (a0 >= 0 && de[a0] > t ? 1 : 0) | (a1 >= 0 && de[a1] > t ? 2 : 0) | (a2 >= 0 && de[a2] > t ? 4 : 0) | (a3 >= 0 && de[a3] > t ? 8 : 0);
          const type = ty[i], x = tr.x + lx[i] * c - ly[i] * s, y = tr.y + lx[i] * s + ly[i] * c;
          const v = un[i] ? un[i] - 1 : (i * 2654435761) >>> 29; // weapons: the way they point (+ place in a unit); else variety
          const g = gun ? gun[i] : -1; // a block of a turning turret: its aim and ticks since it fired ride in the size slot
          if (g >= 0) solid.push(x, y, tr.a, aimA[g], aimS[g], 10 + type + 16 * mask + 256 * v + deadBit, pal[type]);
          else if (type === BT.RIFT) { // shader type 0; its charge rides in the size slot (riftPhase)
            const k = rf ? e.rfEng.blk[i] : -1;
            solid.push(x, y, tr.a, k >= 0 ? rf.chg[k] : 0, k >= 0 ? rf.st[k] : 0, 10 + 16 * mask + 256 * v + deadBit, pal[type]);
          }
          else if (type === BT.CARGO || type === BT.CLONE) solid.push(x, y, tr.a, 0.5, 0.5, 10 + BT.FRAME + 16 * mask + 256 * ((type === BT.CLONE ? 16 : 8) + (v & 7)) + deadBit, pal[type]); // shader type 4 (frame), var 8+ crate, 16+ vat
          else if (type === BT.WITCH) solid.push(x, y, tr.a, 0.5, 0.5, 10 + BT.SHIELD + 16 * mask + 256 * (11000 + v) + deadBit, pal[type]); // shader type 14, var 11000+ = witch's summoning mirror
          else if (type === BT.DRAGON) solid.push(x, y, tr.a, 0.5, 0.5, 10 + BT.SHIELD + 16 * mask + 256 * (10000 + v) + deadBit, pal[type]); // shader type 14, var 10000+ = dragon's summoning gate
          else if (type === BT.ANGEL) solid.push(x, y, tr.a, 0.5, 0.5, 10 + BT.SHIELD + 16 * mask + 256 * (9000 + v) + deadBit, pal[type]); // shader type 14 (shield), var 9000+ = angel's summoning circle
          else if (type === BT.HORROR) solid.push(x, y, tr.a, 0.5, 0.5, 10 + BT.SHIELD + 16 * mask + 256 * (8000 + v) + deadBit, pal[type]); // shader type 14 (shield), var 8000+ = horror pod
          else if (type === BT.MEGA) solid.push(x, y, tr.a, 0.5, 0.5, 10 + BT.THRUSTER + 16 * mask + 256 * (un[i] ? 16 + v : 8 + (v & 7)) + deadBit, pal[type]); // shader type 5, var 8+ = an old one-block mega, 16+ a block of a 2x2 mega unit (15 Dec 2026)
          else if (type === BT.GIGA) solid.push(x, y, tr.a, 0.5, 0.5, 10 + BT.THRUSTER + 16 * mask + 256 * (24 + (un[i] ? v : 4)) + deadBit, pal[type]); // shader type 5, var 24+ = a block of a 3x3 gigathruster
          else if (type === BT.TERA) solid.push(x, y, tr.a, 0.5, 0.5, 10 + BT.THRUSTER + 16 * mask + 256 * (40 + (un[i] ? v : 5)) + deadBit, pal[type]); // shader type 5, var 40+ = a block of a 4x4 terathruster
          else solid.push(x, y, tr.a, 0.5, 0.5, 10 + type + 16 * mask + 256 * v + deadBit, pal[type]);
          blocks++;
        }
      }
      if (!dead) {
        // Flames (3.0 thruster placement): a thruster lights when it pushes the way the ship is speeding up, cruising or turning.
        // Each side a thruster is open to (design's exposure, or a neighbour block lost) pushes the other way; how hard it burns
        // comes from the ship's motion in its own frame (track points a step either side of t). Pure function of time.
        const th = e.thr;
        if (th && th.length) {
          const eng = e.look ? e.look.engine : C.engine[e.team], tb = e.thrBehind, tm = e.thrMega, bits = e.thrBits, TE = model.TE;
          const A = this._fA || (this._fA = { x: 0, y: 0, a: 0 }), B = this._fB || (this._fB = { x: 0, y: 0, a: 0 });
          model.transform(e, t - TE, A); model.transform(e, t + TE, B);
          const ivx = (tr.x - A.x) / TE, ivy = (tr.y - A.y) / TE, ovx = (B.x - tr.x) / TE, ovy = (B.y - tr.y) / TE; // blocks a tick
          const vx = (ivx + ovx) / 2, vy = (ivy + ovy) / 2, ax = (ovx - ivx) / TE, ay = (ovy - ivy) / TE;
          const vf = vx * c + vy * s, vl = vy * c - vx * s, af = ax * c + ay * s, al = ay * c - ax * s;
          const om = wrapA(B.a - A.a) / (2 * TE); // radians a tick
          // How hard each push burns: cruising speed counts a little (keeps engines lit at speed), speeding up a lot, turning too.
          const fwd = Math.min(1, Math.max(0, vf * 1.2 + af * 40)), rev = Math.min(1, Math.max(0, -vf * 1.2 - af * 40));
          const dn = Math.min(1, Math.max(0, vl * 1.2 + al * 40)), up = Math.min(1, Math.max(0, -vl * 1.2 - al * 40));
          const spin = om * 60;
          for (let k = 0; k < th.length; k++) {
            const i = th[k];
            if (de[i] <= t) continue;
            const ex = bits[k], q = k * 4, lxi = lx[i], lyi = ly[i];
            const big = tm[k] === 3 ? 4.2 : tm[k] === 2 ? 3.2 : tm[k] ? 2.2 : 1; // a mega thruster's flame is longer and wider, a giga's and a tera's more so
            const fl = (0.9 + 0.25 * Math.sin(t * 1.9 + k * 2.3) + 0.15 * Math.sin(t * 4.7 + k)) * big;
            // side d: flame direction (dx, dy) in ship frame; push = the opposite; torque sign of that push at this block
            for (let d = 0; d < 4; d++) {
              const nb = tb[q + d];
              if (nb < 0 ? !(ex & (1 << d)) : de[nb] > t) continue; // flames only from the outermost of a stack; a lost neighbour opens a side
              let p, tq;
              if (d === 0) { p = fwd; tq = -lyi; } else if (d === 1) { p = rev; tq = lyi; }
              else if (d === 2) { p = dn; tq = lxi; } else { p = up; tq = -lxi; }
              const r = Math.abs(tq) > 0.5 ? Math.max(0, Math.sign(tq) * spin) : 0;
              const k2 = Math.min(1, p + r);
              if (k2 < 0.08) continue;
              const len = fl * (0.35 + 0.65 * k2), dx = d === 0 ? -1 : d === 1 ? 1 : 0, dy = d === 2 ? -1 : d === 3 ? 1 : 0;
              const fx = lxi + dx * (0.5 + len), fy = lyi + dy * (0.5 + len), ang = tr.a + (d === 0 ? 0 : d === 1 ? Math.PI : d === 2 ? Math.PI / 2 : -Math.PI / 2);
              glow.push(tr.x + fx * c - fy * s, tr.y + fx * s + fy * c, ang, len + 0.2, 0.55 * (big > 1 ? 1.5 : 1), 1, eng);
            }
          }
        }
        if (e.shN || e.wsN || e.fxK) this.drawShield(model, e, t, tr, px);
        if (e.rfEng) this.drawRiftEngine(model, e, t, tr, px);
      } else if (t - e.t0 < 14) {
        const k = 1 - (t - e.t0) / 14;
        glow.push(tr.x, tr.y, 0, e.radius * 1.3, e.radius * 1.3, 1, (C.hotChunk & 0xffffff) | ((k * 170) << 24));
      }
    }

    this.drawEffects(model, t, vis, px);
    this.stats.blocks = whole ? solid.n : blocks; this.stats.ships = ships; this.stats.effects = glow.n;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.uniform2f(this.uCam, cam.x, cam.y);
    gl.uniform2f(this.uScale, (2 * z) / cw, (-2 * z) / chh);
    gl.uniform1f(this.uDet, Math.max(0, Math.min(1, (z * Math.min(2, window.devicePixelRatio || 1) - 2.5) / 5)));
    gl.uniform1f(this.uTime, t);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.disable(gl.BLEND);
    gl.bufferData(gl.ARRAY_BUFFER, solid.f.subarray(0, solid.n * STRIDE), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, solid.n);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bufferData(gl.ARRAY_BUFFER, glow.f.subarray(0, glow.n * STRIDE), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, glow.n);
    if (this.shields.length) this.drawShieldPass(model, t, cam, z, cw, chh);
  }

  /** A ship of a battle fought whole, or its wreck, from far off: its design's own small picture, less the sections it has lost. */
  drawFar(H, model, e, t, tr, px, vis) {
    const dead = t >= e.t1, solid = this.solid, k = 2 ** Math.max(0, Math.floor(Math.log2(px)));
    const pal = e.look ? e.look.pal[dead ? 1 : 0] : PAL[dead ? 1 : 0][e.team], L = lodCells(H.farOf(e), k, pal, dead ? 0 : (e.look ? e.look.lod : C.lod[e.team]));
    const hs = Math.max(k * 0.5, px * 0.6), secT = H.sections(e), C2 = secT ? H.cellsOf(e, L, k) : null;
    const lost = (i) => C2 !== null && (secT[C2.sec[i] * 6 + C2.g[i]] <= Math.min(t, e.t1) || (e.secOff !== null && e.secOff[C2.sec[i]] <= t));
    if (dead) {
      const P = H.breaks(e, e.t1), at = (this._pc ||= [0, 1, 2, 3, 4, 5, 6].map(() => ({ x: 0, y: 0, a: 0, c: 1, s: 0 })));
      for (let q = 0; q < P.n; q++) { H.pieceAt(P, q, t, at[q]); at[q].c = Math.cos(at[q].a); at[q].s = Math.sin(at[q].a); }
      for (let i = 0; i < L.n; i++) { if (lost(i)) continue; const q = H.nearest(P, L.x[i], L.y[i]), A = at[q], x = L.x[i] - P.sx[q], y = L.y[i] - P.sy[q]; solid.push(A.x + x * A.c - y * A.s, A.y + x * A.s + y * A.c, A.a, hs, hs, 3, L.col[i]); }
      return;
    }
    model.transform(e, t, tr);
    const c = Math.cos(tr.a), s = Math.sin(tr.a);
    for (let i = 0; i < L.n; i++) if (!lost(i)) solid.push(tr.x + L.x[i] * c - L.y[i] * s, tr.y + L.x[i] * s + L.y[i] * c, tr.a, hs, hs, 3, L.col[i]);
    if ((e.shN || e.wsN || e.fxK) && e.radius > px * 5) this.drawShield(model, e, t, tr, px);
    if (e.rfEng && (!H.c.wgNum || e.radius > px * 6)) this.drawRiftEngine(model, e, t, tr, px);
  }

  /** Sparks where sections of hulls went in the last moments of a battle fought whole (its blocks weren't recorded one by one). */
  drawWorn(m, t, vis, minW) {
    const H = m.whole, T = H.c.sdT, tr = this._wt || (this._wt = { x: 0, y: 0, a: 0 }), g = this.glow, alpha = (col, k) => (col & 0xffffff) | ((Math.max(0, Math.min(1, k)) * 255) << 24);
    for (let i = lowerBound(T, t - 14); i < T.length && T[i] <= t; i++) {
      const e = m.ents[H.c.sdEnt[i]], o = e.id * 3, P = H.pos; if (!vis(P[o], P[o + 1], e.radius + 40)) continue;
      const { S, sw } = H.secs(e), s = H.c.sdSec[i] >> 6, age = t - T[i], u = age / 14; m.transform(e, Math.min(T[i], e.t1), tr);
      const lx = ((s % sw) + 0.5) * S - e.w / 2, ly = (((s / sw) | 0) + 0.5) * S - e.h / 2, c = Math.cos(tr.a), sn = Math.sin(tr.a), x = tr.x + lx * c - ly * sn, y = tr.y + lx * sn + ly * c;
      if (!vis(x, y, S + 12)) continue;
      for (let j = 0; j < Math.min(12, 3 + S / 2); j++) {
        const a = hash01(i, j) * 6.283, v = 0.3 + hash01(i, j + 40) * 0.9, bx = (hash01(i, j + 80) - 0.5) * S, by = (hash01(i, j + 120) - 0.5) * S, z = Math.max(0.28 * (1 - u) + 0.12, minW * 0.8);
        if (age < 3 && j < 4) g.push(x + bx, y + by, 0, 1.9 * (1 - age / 3) + 0.3, 1.9 * (1 - age / 3) + 0.3, 1, alpha(C.sparkHot, 1 - age / 3));
        g.push(x + bx + Math.cos(a) * v * age, y + by + Math.sin(a) * v * age, a + age * 0.4, z, z, 1, alpha(C.spark, 1 - u));
      }
    }
  }

  /** The shield bubbles collected this frame, each one quad over its ship's distance map. */
  drawShieldPass(model, t, cam, z, cw, chh) {
    const gl = this.gl, u = this.su, L = this.shields;
    gl.useProgram(this.sprog);
    gl.uniform2f(u.uCam, cam.x, cam.y);
    gl.uniform2f(u.uScale, (2 * z) / cw, (-2 * z) / chh);
    gl.uniform1f(u.uTime, t);
    gl.uniform1i(u.uMap, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // In a battle fought whole thousands of bubbles can be in view, and their light adds up to plain white: past about the screen's own area of them each is dimmer.
    let dim = 1;
    if (model.whole) { let area = 0; for (let k = 0; k < L.length; k += 7) area += L[k].w * L[k].h; dim = Math.max(0.12, Math.min(1, (0.6 * cw * chh) / (z * z * Math.max(1, area)))); }
    // the vertex array's attribute 0 is the unit quad; the instanced attributes are unused here
    for (let k = 0; k < L.length; k += 7) {
      const e = L[k], M = this.shModel.shieldMapOf(e); // one texture a map: ships that share a map share it
      let T = this.shTex.get(M);
      if (!T) { T = { tex: gl.createTexture(), ver: -1 }; this.shTex.set(M, T); }
      gl.bindTexture(gl.TEXTURE_2D, T.tex);
      if (T.ver !== M.ver) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, M.gw, M.gh, 0, gl.RED, gl.UNSIGNED_BYTE, M.d);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        T.ver = M.ver;
      }
      const a = L[k + 3], grow = L[k + 5], hx = (M.gw * M.s) / 2, hy = (M.gh * M.s) / 2;
      const cx = M.ox + hx, cy = M.oy + hy, c = Math.cos(a), s = Math.sin(a);
      gl.uniform2f(u.uC, L[k + 1] + cx * c - cy * s, L[k + 2] + cx * s + cy * c);
      gl.uniform2f(u.uH, hx, hy);
      gl.uniform1f(u.uA, a);
      gl.uniform1f(u.uMaxD, M.maxD);
      gl.uniform1f(u.uEdge, Math.min(M.maxD - 0.5, M.m * grow));
      gl.uniform1f(u.uRim, 1.2 + 0.3 * M.m);
      const f = L[k + 6], col = f === 1 ? C.whiteShield : f === 2 ? C.fxFury : f === 3 ? C.fxCurse : C.shield; // an angel's shield glows white (owner, 11 Dec 2026); a dragon's fury red, a witch's curse violet (12 Dec 2026)
      gl.uniform4f(u.uCol, (col & 255) / 255, ((col >> 8) & 255) / 255, ((col >> 16) & 255) / 255, L[k + 4] * dim);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
    }
  }

  /** Shield generators: a bubble hugging the ship, brighter when struck, popping when the shield goes down. */
  drawShield(model, e, t, tr, px) {
    if (e.shN) {
      const S = model.shieldAt(e, t, this._sh || (this._sh = { v: 0, hit: 0, down: -1 }));
      if ((S.v > 0.004 || (S.down >= 0 && S.down < 10)) && model.shieldMap(e, t, px)) {
        if (S.v > 0.004) this.shields.push(e, tr.x, tr.y, tr.a, Math.min(1, 0.2 + 0.4 * S.v + Math.min(0.9, S.hit * 6)), 1, 0);
        else { const k = S.down / 10; this.shields.push(e, tr.x, tr.y, tr.a, 1 - k, 1 + k * 0.6, 0); }
      }
    }
    if (e.fxK && t >= e.fxT) this.drawBoon(model, e, t, tr, px);
    if (e.wsN) { // an angel's white shield (11 Dec 2026): a white bubble just outside any blue one, flaring as it's given
      const W = model.whiteAt(e, t, this._ws || (this._ws = { v: 0, hit: 0, down: -1, given: -1 }));
      if (!(W.v > 0.004) && !(W.down >= 0 && W.down < 10)) return;
      if (!model.shieldMap(e, t, px)) return;
      const g = W.given >= 0 && W.given < 15 ? 1 - W.given / 15 : 0, grow = e.shN ? 1.3 : 1;
      if (W.v > 0.004) this.shields.push(e, tr.x, tr.y, tr.a, Math.min(1, 0.3 + 0.4 * W.v + Math.min(0.9, W.hit * 6) + g), grow * (1 + 0.4 * g), 1);
      else { const k = W.down / 10; this.shields.push(e, tr.x, tr.y, tr.a, 1 - k, grow * (1 + k * 0.6), 1); }
    }
  }

  /**
   * A dragon's fury or a witch's curse on a ship (12 Dec 2026), for the rest of the battle: a glow hugging its hull (red-orange /
   * violet, breathing slowly, flaring as it's given) and, from close enough, embers rising off its blocks (fury) or dark violet wisps
   * curling off them (curse). Pure function of time.
   */
  drawBoon(model, e, t, tr, px) {
    const fury = e.fxK === 1, age = t - e.fxT, flare = age < 20 ? 1 - age / 20 : 0;
    const pulse = 0.5 + 0.5 * Math.sin(t * (fury ? 0.21 : 0.13) + e.radius);
    if (model.shieldMap(e, t, px)) this.shields.push(e, tr.x, tr.y, tr.a, Math.min(1, 0.45 + 0.2 * pulse + 0.6 * flare), 0.7 * (1 + 0.5 * flare), fury ? 2 : 3);
    const n = e.lx ? e.lx.length : 0;
    if (!n || e.radius / px < 12) return; // too small on screen for the sparks to show
    const g = this.glow, c = Math.cos(tr.a), s = Math.sin(tr.a), de = e.death, P = fury ? 14 : 26, many = Math.min(fury ? 14 : 9, 3 + (n >> 3));
    for (let j = 0; j < many; j++) {
      const ph = hash01(j * 13 + 5, e.fxT) * P, cyc = Math.floor((t + ph) / P), u = (t + ph) / P - cyc;
      const b = Math.floor(hash01(j * 7 + 1, cyc) * n);
      if (de[b] <= t) continue;
      const lx = e.lx[b], ly = e.ly[b], r = Math.hypot(lx, ly) || 1, ox = lx / r, oy = ly / r, drift = (fury ? 3.5 : 2.2) * u;
      const wob = Math.sin((u + j) * 6.283) * (fury ? 0.4 : 1.1);
      const qx = lx + ox * drift - oy * wob, qy = ly + oy * drift + ox * wob, k = Math.sin(u * Math.PI);
      const x = tr.x + qx * c - qy * s, y = tr.y + qx * s + qy * c, w = Math.max(fury ? 0.55 : 0.8, px * 1.4);
      if (fury) { g.push(x, y, 0, w * 1.8, w * 1.8, 1, alpha2(C.fxFire, 0.55 * k)); g.push(x, y, 0, w * 0.7, w * 0.7, 1, alpha2(C.fxEmber, 0.9 * k)); }
      else g.push(x, y, tr.a + j, w * 2.2, w * 1.1, 1, alpha2(C.fxCurse, 0.5 * k));
    }
  }

  /**
   * The moment a dragon gives fury (beam 9: a stream of fire from it to the ship, embers along it) or a witch lays a curse (beam 10: a
   * thin violet thread that writhes as it reaches the ship, then a ring of hex light closing on it).
   */
  drawBoonBeam(m, L, i, t, vis, minW) {
    const g = this.glow, fury = L.kind[i] === 9, life = GRACE_LIFE, age = t - L.t[i];
    if (age < 0 || age > life) return;
    const B = m.beamAt(i, t, this._beam || (this._beam = { x0: 0, y0: 0, x1: 0, y1: 0 }));
    const x0 = B.x0, y0 = B.y0, x1 = B.x1, y1 = B.y1, len = Math.hypot(x1 - x0, y1 - y0);
    if (!vis((x0 + x1) / 2, (y0 + y1) / 2, len / 2 + 30)) return;
    const u = age / life, k = 1 - u, a = Math.atan2(y1 - y0, x1 - x0), reach = Math.min(1, age / 4);
    const ex = x0 + (x1 - x0) * reach, ey = y0 + (y1 - y0) * reach, l2 = (len * reach) / 2, nx = -Math.sin(a), ny = Math.cos(a);
    if (fury) {
      g.push((x0 + ex) / 2, (y0 + ey) / 2, a, l2, Math.max(2, minW * 2.5), 4, alpha2(C.fxFury, 0.45 * k));
      g.push((x0 + ex) / 2, (y0 + ey) / 2, a, l2, Math.max(0.6, minW), 4, alpha2(C.fxEmber, 0.8 * k));
      for (let j = 0; j < 10; j++) { // embers tumbling along the stream
        const f = (hash01(i * 17 + 3, j) + age * 0.08) % 1;
        if (f > reach) continue;
        const sw = (hash01(i * 5 + 9, j) - 0.5) * 3 * (1 + u * 2);
        g.push(x0 + (x1 - x0) * f + nx * sw, y0 + (y1 - y0) * f + ny * sw, 0, Math.max(0.7, minW * 1.4), Math.max(0.7, minW * 1.4), 1, alpha2(C.fxFire, 0.9 * k));
      }
      if (reach >= 1) { g.push(x1, y1, 0, 6 + 16 * u, 6 + 16 * u, 5, alpha2(C.fxFire, 0.8 * k)); g.push(x1, y1, 0, 9 * k + 3, 9 * k + 3, 1, alpha2(C.fxFury, 0.55 * k)); }
      return;
    }
    const segs = 12; // the thread writhes: a chain of short pieces on a moving sine
    let px0 = x0, py0 = y0;
    for (let j = 1; j <= segs; j++) {
      const f = (j / segs) * reach, w = Math.sin(f * 18 - age * 0.9) * 1.6 * Math.sin(f * Math.PI);
      const qx = x0 + (x1 - x0) * f + nx * w, qy = y0 + (y1 - y0) * f + ny * w;
      const mx = (px0 + qx) / 2, my = (py0 + qy) / 2, hl = Math.hypot(qx - px0, qy - py0) / 2, aa = Math.atan2(qy - py0, qx - px0);
      g.push(mx, my, aa, hl, Math.max(1.2, minW * 2), 4, alpha2(C.fxCurse, 0.5 * k));
      g.push(mx, my, aa, hl, Math.max(0.3, minW * 0.6), 4, alpha2(C.fxHexCore, 0.8 * k));
      px0 = qx; py0 = qy;
    }
    if (reach >= 1) { const r = 4 + 18 * k; g.push(x1, y1, t * 0.05, r, r, 5, alpha2(C.fxHex, 0.85 * k)); g.push(x1, y1, 0, 4 + 6 * u, 4 + 6 * u, 1, alpha2(C.fxCurse, 0.6 * k)); } // the hex closing in on it
  }

  drawEffects(m, t, vis0, px) {
    // A battle fought in wings seen from very far off (30 Dec 2026): two million effects at least a pixel wide each were a white smear and seconds
    // a frame. Only those in a share of the field's 300-block squares are drawn there, all of them again as you come closer.
    const share = m.meta.wings ? 1 / px / 0.2 : 1;
    const vis = share >= 1 ? vis0 : (x, y, r) => vis0(x, y, r) && hash01(Math.floor(x / 300), Math.floor(y / 300)) < Math.max(0.02, share);
    const g = this.glow, dt = m.dt;
    const minW = px * 1.1;
    const alpha = (col, k) => (col & 0xffffff) | ((Math.max(0, Math.min(1, k)) * 255) << 24);

    // Beams: lasers are short coloured bolts; point defence is a thin, quick flicker; heavy
    // lasers charge up for 0.6 s at the gun, then fire a huge white-hot flickering lance that
    // holds for half a second and fades over 1.6 s, so the two can't be mistaken.
    const L = m.laser;
    for (let i = lowerBound(L.t, t); i < L.n && L.t[i] <= t + LANCE_CHARGE; i++)
      if (L.kind[i] === 2) this.drawLanceCharge(m, L, i, t, vis, minW);
    for (let i = lowerBound(L.t, t - Math.max(LANCE_LIFE, GRACE_LIFE)); i < L.n && L.t[i] <= t; i++) {
      if (L.kind[i] === 11) continue; // a witch's grip on a hull: her appendages are drawn with her (witchRig)
      if (L.kind[i] === 2) { this.drawLance(m, L, i, t, vis, minW); continue; }
      if (L.kind[i] === 8) { this.drawClaw(m, L, i, t, vis, minW); continue; } // a witch's claws
      if (L.kind[i] === 9 || L.kind[i] === 10) { this.drawBoonBeam(m, L, i, t, vis, minW); continue; } // a dragon's fury (9), a witch's curse (10)
      if (L.kind[i] === 6 || L.kind[i] === 7) { this.drawAngelBeam(m, L, i, t, vis, minW); continue; } // an angel's sword stroke (6) and the light she shields a ship with (7)
      if (L.kind[i] === 5) { this.drawLash(m, L, i, t, vis, minW); continue; } // a horror's claws (replays from before 8 Dec 2026's green bolts)
      const fg = L.kind[i] === 3; // fighter gun: a short quick flicker in the side's colour
      const pd = L.kind[i] === 1 || fg, life = pd ? 1.5 : 6, age = t - L.t[i];
      if (age > life) continue;
      if (!vis((L.x0[i] + L.x1[i]) / 2, (L.y0[i] + L.y1[i]) / 2, Math.hypot(L.x1[i] - L.x0[i], L.y1[i] - L.y0[i]) / 2 + 20)) continue;
      const B = m.beamAt(i, t, this._beam || (this._beam = { x0: 0, y0: 0, x1: 0, y1: 0 }));
      const x0 = B.x0, y0 = B.y0, x1 = B.x1, y1 = B.y1;
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, len = Math.hypot(x1 - x0, y1 - y0) / 2;
      const col = fg ? C.beam[L.team[i]] : pd ? C.pd[L.team[i]] : C.beam[L.team[i]], a = Math.atan2(y1 - y0, x1 - x0);
      if (pd) {
        const k = 1 - age / life;
        g.push(mx, my, a, len, Math.max(0.16, minW), 4, alpha(col, k));
        if (L.hit[i]) g.push(x1, y1, 0, Math.max(0.7, minW * 2), Math.max(0.7, minW * 2), 1, alpha(col, k));
        continue;
      }
      // Laser: a slim coloured bolt (the heavy laser is the big white one). Full strength for
      // 0.1 s, then fades; faint glow, coloured body, thin white core, a flash where it burns in.
      const k = age < 1 ? 1 : 1 - (age - 1) / (life - 1);
      g.push(mx, my, a, len, Math.max(1.3, minW * 2), 4, alpha(C.mGlow[L.team[i]], 0.22 * k));
      g.push(mx, my, a, len, Math.max(0.6, minW), 4, alpha(col, k));
      g.push(mx, my, a, len, Math.max(0.2, minW * 0.45), 4, alpha(C.beamCore, 0.8 * k));
      if (L.hit[i]) {
        const r = 1.6 + (age / life) * 1.6;
        g.push(x1, y1, 0, Math.max(r, minW * 2.5), Math.max(r, minW * 2.5), 1, alpha(col, k));
        if (age < 2) g.push(x1, y1, 0, Math.max(0.8, minW * 1.2), Math.max(0.8, minW * 1.2), 1, alpha(C.beamCore, 1 - age / 2));
      }
    }
    this.drawStraight(m.shell, t, vis, minW, false);
    this.drawStraight(m.missile, t, vis, minW, true);
    if (m.plasma) this.drawPlasma(m.plasma, t, vis, minW);
    if (m.flak) this.drawFlak(m.flak, t, vis, minW);
    if (m.frag) this.drawShrapnel(m.frag, t, vis, minW);
    if (m.auto) this.drawTracers(m.auto, t, vis, minW);
    if (m.fighter) { this._m = m; this.drawFighters(m.fighter, t, vis, minW); }
    if (m.rift) this.drawRifts(m.rift, t, vis, minW);
    if (m.riftShot) this.drawRiftShots(m.riftShot, t, vis, minW);
    if (m.fire) this.drawFireballs(m.fire, t, vis, minW);
    if (m.hex) this.drawHexes(m.hex, t, vis, minW);
    // Detonations: 0 = missile shot down, 1 = cannon shell, 2 = heavy missile, 3 = heavy-laser block cooking off,
    // 4 = plasma bolt bursting into a hull, 5 = plasma bolt's final blast (both blue)
    const E = m.expl;
    const LIFE = [6, 8, 24, 22, 12, 24, 0, 22, 16], BASE = [1, 1.5, 5, 3, 3, 6, 0, 6, 2.5], GROW = [2.5, 5, 15, 16, 9, 20, 0, 24, 8]; // 7: shield generator exploding, 8: explosive cannon shell (20 Nov 2026)
    for (let i = lowerBound(E.t, t - Math.max(FLAK_LIFE, RIFT_BOOM, HORROR_BOOM, ANGEL_BOOM, ANGEL_DEATH, DRAGON_DEATH, WITCH_DEATH)); i < E.n && E.t[i] <= t; i++) {
      if (E.s[i] === 11 || E.s[i] === 12) { this.drawRiftBoom(E, i, t, vis, minW); continue; }
      if (E.s[i] === 13) continue; // an admiral's ship teleporting out: drawn by drawTeleports
      if (E.s[i] >= 14 && E.s[i] <= 16) { this.drawHorrorBoom(E, i, t, vis, minW); continue; }
      if (E.s[i] === 18) { this.drawAngelDeath(E, i, t, vis, minW); continue; } // the government horrors dying (12 Dec 2026)
      if (E.s[i] === 20) { this.drawDragonDeath(E, i, t, vis, minW); continue; }
      if (E.s[i] === 23) { this.drawWitchDeath(E, i, t, vis, minW); continue; }
      if (E.s[i] === 17) { this.drawAngelBoom(E, i, t, vis, minW); continue; }
      if (E.s[i] >= 22 && E.s[i] <= 24) { this.drawWitchBoom(E, i, t, vis, minW); continue; }
      if (E.s[i] === 25) { this.drawTornBack(E, i, t, vis, minW); continue; } // a horror torn back through its tear: its summoning unit broke (11 Dec 2026) // a witch coming through (22), dying (23), a hex missile bursting (24)
      if (E.s[i] >= 19 && E.s[i] <= 21) { this.drawDragonBoom(E, i, t, vis, minW); continue; } // a fireball bursting (19), a dragon dying (20), coming through (21) // an angel coming through (17), dying (18) // horrors: 14 dying, 15 coming through, 16 a pod bursting
      if (E.s[i] === 6) { this._hasFrag = !!(m.frag && m.frag.n > 0); this.drawFlakBurst(E, i, t, vis, minW); continue; }
      if (E.s[i] === 9) { this.drawFlakHit(E, i, t, vis, minW); continue; }
      if (E.s[i] === 10) { this.drawFlakFire(E, i, t, vis, minW); continue; }
      const sz = E.s[i], life = LIFE[sz] ?? 8, age = t - E.t[i];
      if (age > life || !vis(E.x[i], E.y[i], 20)) continue;
      const u = age / life, base = BASE[sz] ?? 1.5, grow = GROW[sz] ?? 5;
      const r = base + u * grow;
      // Blue only for the plasma cannon (4, 5) and a shield generator going off (7). Size 8, the cannon's
      // explosive shell (20 Nov 2026), was caught by an old "4 and up" rule and drawn as a blue plasma flash.
      const pl = sz === 4 || sz === 5 || sz === 7;
      g.push(E.x[i], E.y[i], 0, r, r, 1, alpha(sz === 0 ? C.pop : pl ? C.plGlow : C.boom, 1 - u));
      if (u < 0.3) g.push(E.x[i], E.y[i], 0, r * 0.5, r * 0.5, 1, alpha(pl ? C.plCore : C.boomCore, 1 - u / 0.3));
    }
    // Block destruction sparks: 3 fragments each, positions are pure functions of age
    const sp = m.spark, sT = m.sparkT, life = 14;
    for (let i = lowerBound(sT, t - life); i < sT.length && sT[i] <= t; i++) {
      const o = i * 7, age = t - sp[o], u = age / life;
      const x = sp[o + 1], y = sp[o + 2];
      if (!vis(x, y, 12)) continue;
      const vx = sp[o + 3] * dt, vy = sp[o + 4] * dt, id = sp[o + 5];
      if (age < 3) g.push(x + vx * age, y + vy * age, 0, 1.6 * (1 - age / 3) + 0.3, 1.6 * (1 - age / 3) + 0.3, 1, alpha(C.sparkHot, 1 - age / 3));
      for (let j = 0; j < 3; j++) {
        const ang = hash01(id, j) * 6.283, spd = 0.3 + hash01(id, j + 7) * 0.9;
        const fx = x + (vx + Math.cos(ang) * spd) * age, fy = y + (vy + Math.sin(ang) * spd) * age;
        const sz = Math.max(0.28 * (1 - u) + 0.1, minW * 0.8);
        g.push(fx, fy, ang + age * 0.4, sz, sz, 1, alpha(C.spark, 1 - u));
      }
    }
    if (m.whole) this.drawWorn(m, t, vis, minW);
    // Ship death fireballs
    const D = m.death;
    for (let i = lowerBound(D.t, t - 20); i < D.n && D.t[i] <= t; i++) {
      const t0 = D.t[i], x = D.x[i], y = D.y[i], r = D.r[i];
      if (r < minW * 0.5 && i % 4) continue; // (specks: a share of them)
      if (!vis(x, y, r * 3)) continue;
      const u = (t - t0) / 20, R = r * (0.6 + u * 1.6);
      g.push(x, y, 0, R, R, 1, alpha(C.boom, (1 - u) * 0.9));
      if (u < 0.35) g.push(x, y, 0, R * 0.55, R * 0.55, 1, alpha(C.boomCore, 1 - u / 0.35));
    }
    if (m.tele?.length) this.drawTeleports(m, t, vis, minW);
  }

  /**
   * 3.0: an admiral's ship teleporting out (owner: "a teleport animation and the ship disappears, so players can see
   * the admiral lived"). TELE_PRE ticks before it goes, a shimmer gathers on the ship and a ring closes in on it; then a
   * white flash, a beam of light, a ring flung outward and sparks drawn up into where it was. Pure function of time.
   */
  drawTeleports(m, t, vis, minW) {
    const g = this.glow, tr = this._teleTr || (this._teleTr = { x: 0, y: 0, a: 0 });
    for (const p of m.tele) {
      const age = t - p.t;
      if (age < -TELE_PRE || age > TELE_POST) continue;
      const col = C.beam[p.team] ?? C.shield, R = Math.max(p.r, 4);
      if (age < 0) {
        m.transform(m.ents[p.k], t, tr);
        if (!vis(tr.x, tr.y, R * 3)) continue;
        const u = 1 + age / TELE_PRE; // 0 → 1 as it charges
        g.push(tr.x, tr.y, 0, R * (0.8 + 0.5 * u), R * (0.8 + 0.5 * u), 1, alpha2(col, 0.25 + 0.45 * u));
        g.push(tr.x, tr.y, 0, R * 0.7 * u, R * 0.7 * u, 1, alpha2(C.pop, 0.6 * u * u));
        const rr = R * (2.4 - 1.3 * u);
        g.push(tr.x, tr.y, 0, rr, rr, 5, alpha2(col, 0.4 + 0.6 * u));
        for (let j = 0; j < 8; j++) { // motes spiralling in
          const a = j * 0.785 + u * 4, d = R * (1.9 - 1.5 * u);
          g.push(tr.x + Math.cos(a) * d, tr.y + Math.sin(a) * d, 0, Math.max(0.6, minW * 1.5), Math.max(0.6, minW * 1.5), 1, alpha2(C.pop, u));
        }
        continue;
      }
      if (!vis(p.x, p.y, R * 4)) continue;
      const u = age / TELE_POST;
      if (age < 5) {
        const k = 1 - age / 5;
        g.push(p.x, p.y, 0, R * 1.4, R * 1.4, 1, alpha2(C.pop, k));
        g.push(p.x, p.y, 0, R * 0.35, R * 4.5 * (0.6 + 0.4 * k), 1, alpha2(C.pop, k)); // beam of light
        g.push(p.x, p.y, 0, R * 0.7, R * 6 * (0.6 + 0.4 * k), 1, alpha2(col, 0.7 * k));
      }
      const rr = R * (1 + 2.2 * u);
      g.push(p.x, p.y, 0, rr, rr, 5, alpha2(col, (1 - u) * 0.9));
      g.push(p.x, p.y, 0, R * (1.2 - 0.6 * u), R * (1.2 - 0.6 * u), 1, alpha2(col, 0.45 * (1 - u)));
      for (let j = 0; j < 10; j++) { // sparks rising into where it was
        const a = hash01(p.k, j) * 6.283, d = R * (0.4 + 1.6 * hash01(p.k, j + 11)) * (1 - u);
        const sz = Math.max(0.5, minW * 1.2) * (1 - u * 0.5);
        g.push(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d - R * 1.5 * u, 0, sz, sz, 1, alpha2(C.pop, 1 - u));
      }
    }
  }

  /** A rift engine's glow over its ship, so it reads at any zoom: swells as it charges, blazes while its rift is open. */
  drawRiftEngine(model, e, t, tr, px) {
    const E = model.riftEngines(e, t), g = this.glow, c = Math.cos(tr.a), s = Math.sin(tr.a);
    for (let k = 0; k < E.lx.length; k++) {
      // a destroyed engine has no glow (its blocks are gone): look at one block near its middle
      let alive = false;
      for (let i = 0; i < E.blk.length && !alive; i++) if (E.blk[i] === k && Math.abs(e.lx[i] - E.lx[k]) < 3 && Math.abs(e.ly[i] - E.ly[k]) < 3 && e.death[i] > t) alive = true;
      if (!alive) continue;
      const x = tr.x + E.lx[k] * c - E.ly[k] * s, y = tr.y + E.lx[k] * s + E.ly[k] * c, ch = E.chg[k], open = E.st[k] > 0;
      const pulse = 0.85 + 0.15 * Math.sin(t * (0.15 + 0.5 * ch) + k);
      const R = Math.max(8 + 22 * ch + (open ? 14 : 0), px * 3);
      g.push(x, y, 0, R * 1.6, R * 1.6, 1, alpha2(C.rfGlow, (0.08 + 0.22 * ch + (open ? 0.2 : 0)) * pulse));
      g.push(x, y, 0, R * 0.35, R * 0.35, 1, alpha2(C.rfCore, (0.15 + 0.45 * ch + (open ? 0.3 : 0)) * pulse));
    }
  }

  /**
   * Open rifts (22 Nov 2026): a green tear in space among the enemy with a bright eye, its projectiles coming
   * out of the eye one by one and looping round it in overlapping circles both ways round, like the guided
   * missiles in the owner's Elenris Minor replay (a rosette with a knot of light in the middle), each trailing
   * a long thin streak along its path (positions from src/shared/rift.js, pure functions of time), crackling
   * arcs from the eye; a projectile that flew into an enemy ship stops at its hit (F.dieAt, explosion 11).
   * Then a flash as the rest are released (shots of kind 8 from then on: drawRiftShots), or, if its engine was
   * lost, they all fall back into the eye. No rings (owner, 22 Nov 2026: "I don't like the green circles").
   */
  drawRifts(F, t, vis, minW) {
    const g = this.glow, W = F.W || RIFT_W, Rr = W.radius, P = this._rfp || (this._rfp = { x: 0, y: 0, vx: 0, vy: 0, r: 0, rr: 0, grow: 0 });
    const Q = this._rfq || (this._rfq = { x: 0, y: 0, vx: 0, vy: 0, r: 0, rr: 0, grow: 0 });
    const C0 = this._rfc0 || (this._rfc0 = [0, 0]), C1 = this._rfc1 || (this._rfc1 = [0, 0]);
    for (let i = 0; i < F.n; i++) {
      const t0 = F.t0[i], t1 = F.t1[i], end = F.end[i];
      if (t < t0 || t > t1 + 20) continue;
      F.at(i, Math.min(t, t1), C0); // the rift drifts with the enemy ships round it
      if (!vis(C0[0], C0[1], Rr * 2 + 60)) continue;
      const x = C0[0], y = C0[1], n = F.cnt[i], seed = F.seed[i], die = F.dieAt[i];
      if (t <= t1) {
        const a = (t - t0) * 0.1, fill = Math.min(1, a / W.swirl), flick = 0.85 + 0.15 * Math.sin(t * 0.9 + i);
        if (a < 2) { // the tear opening: a flash
          const u = a / 2;
          g.push(x, y, 0, 15 + 45 * u, 15 + 45 * u, 1, alpha2(C.rfGlow, 0.8 * (1 - u)));
          if (u < 0.4) g.push(x, y, 0, 10 * (1 - u), 10 * (1 - u), 1, alpha2(C.rfCore, 1 - u / 0.4));
        }
        // a faint green haze and the bright eye
        g.push(x, y, 0, Rr * (0.6 + 0.4 * fill), Rr * (0.6 + 0.4 * fill), 1, alpha2(C.rfDeep, (0.12 + 0.18 * fill) * flick));
        g.push(x, y, 0, Math.max(5 + 7 * fill, minW * 4), Math.max(5 + 7 * fill, minW * 4), 1, alpha2(C.rfGlow, (0.5 + 0.4 * fill) * flick));
        g.push(x, y, 0, Math.max(2 + 3 * fill, minW * 2), Math.max(2 + 3 * fill, minW * 2), 1, alpha2(C.rfCore, (0.6 + 0.4 * fill) * flick));
        // the projectiles, each with a long thin trail back along its loop (the centre's earlier spots worked out once)
        const TC = this._rftc || (this._rftc = new Float32Array(16));
        for (let j = 1; j <= 7; j++) { F.at(i, t - j, C1); TC[j * 2] = C1[0]; TC[j * 2 + 1] = C1[1]; }
        let last = -1;
        for (let k = 0; k < n; k++) {
          if (!riftParticle(k, n, seed, a, P, W)) break;
          if (t >= die[k]) continue;
          last = k;
          const px = x + P.x, py = y + P.y;
          let hx = px, hy = py;
          for (let j = 1; j <= 7; j++) {
            if (!riftParticle(k, n, seed, a - j * 0.1, Q, W)) break;
            const qx = TC[j * 2] + Q.x, qy = TC[j * 2 + 1] + Q.y, len = Math.hypot(qx - hx, qy - hy) / 2 + 0.15, ang = Math.atan2(qy - hy, qx - hx), f = 1 - j / 8;
            g.push((hx + qx) / 2, (hy + qy) / 2, ang, len, Math.max(0.35, minW * 0.8), 4, alpha2(C.rfTrail, 0.75 * f));
            if (j <= 3) g.push((hx + qx) / 2, (hy + qy) / 2, ang, len, Math.max(1.4, minW * 2), 4, alpha2(C.rfGlow, 0.18 * f));
            hx = qx; hy = qy;
          }
          g.push(px, py, 0, Math.max(2.4, minW * 3), Math.max(2.4, minW * 3), 1, alpha2(C.rfGlow, 0.5));
          g.push(px, py, 0, Math.max(0.9, minW * 1.4), Math.max(0.9, minW * 1.4), 1, alpha2(C.rfCore, 0.95));
          if (P.grow < 0.35) g.push(x, y, 0, 5, 5, 1, alpha2(C.rfCore, 0.5 * (1 - P.grow / 0.35))); // a spark at the eye as each one comes through
        }
        // crackling arcs from the eye to a few of them, new ones every 0.3 s
        if (last >= 0) {
          const slot = Math.floor(t / 3), life = 1 - (t - slot * 3) / 3;
          for (let arc = 0; arc < 2 + Math.round(3 * fill); arc++) {
            const k = Math.floor(hash01(slot * 7 + i, arc) * (last + 1));
            if (t >= die[k] || !riftParticle(k, n, seed, a, P, W)) continue;
            let px = x, py = y;
            for (let j = 1; j <= 5; j++) {
              const f = j / 5, jit = j < 5 ? (hash01(slot * 13 + arc, j + i) - 0.5) * 9 : 0;
              const qx = x + P.x * f - (P.y / (P.r || 1)) * jit, qy = y + P.y * f + (P.x / (P.r || 1)) * jit;
              g.push((px + qx) / 2, (py + qy) / 2, Math.atan2(qy - py, qx - px), Math.hypot(qx - px, qy - py) / 2 + 0.3, Math.max(0.6, minW), 4, alpha2(C.rfArc, 0.9 * life));
              px = qx; py = qy;
            }
          }
        }
        continue;
      }
      const u = (t - t1) / 20; // after the rift ends: 2 s
      if (end === 0) { // released: a burst of light
        g.push(x, y, 0, Rr * (0.8 + 1.6 * u), Rr * (0.8 + 1.6 * u), 1, alpha2(C.rfGlow, 0.7 * (1 - u)));
        if (u < 0.3) g.push(x, y, 0, Rr * 0.4 * (1 - u), Rr * 0.4 * (1 - u), 1, alpha2(C.rfCore, 1 - u / 0.3));
      } else if (end === 1) { // collapsed: everything falls into the eye, which pinches shut with a pop
        const v = Math.min(1, u * 2), a = (t1 - t0) * 0.1;
        if (v < 1) {
          const sh = (1 - v) * (1 - v);
          for (let k = 0; k < n; k++) {
            if (!riftParticle(k, n, seed, a + (t - t1) * 0.1, P, W)) break;
            if (t1 >= die[k]) continue;
            g.push(x + P.x * sh, y + P.y * sh, 0, Math.max(2.4, minW * 3), Math.max(2.4, minW * 3), 1, alpha2(C.rfGlow, 0.6 * (1 - v)));
          }
        } else {
          const w = (u - 0.5) * 2;
          g.push(x, y, 0, 8 + 30 * w, 8 + 30 * w, 1, alpha2(C.rfCore, 0.9 * (1 - w)));
        }
      }
    }
  }

  /** Released rift projectiles (shot kind 8): green orbs with a glowing trail, flying straight out. */
  drawRiftShots(S, t, vis, minW) {
    const g = this.glow;
    const [la, lb] = S.live(t);
    for (let q = la; q < lb; q++) {
      const i = S.liveIdx[q];
      if (S.t0[i] > t || t > S.t1[i]) continue;
      const age = t - S.t0[i], vx = S.vx[i], vy = S.vy[i], x = S.x[i] + vx * age, y = S.y[i] + vy * age;
      if (!vis(x, y, 20)) continue;
      const fade = S.hit[i] ? 1 : Math.min(1, (S.t1[i] - t) / 15);
      const a = Math.atan2(vy, vx), c = Math.cos(a), s = Math.sin(a);
      const trail = Math.min(age * Math.hypot(vx, vy), 16) / 2;
      if (trail > 0.3) {
        g.push(x - c * trail, y - s * trail, a, trail, Math.max(2.6, minW * 3), 2, alpha2(C.rfGlow, 0.45 * fade));
        g.push(x - c * trail, y - s * trail, a, trail, Math.max(0.9, minW * 1.2), 2, alpha2(C.rfTrail, 0.9 * fade));
      }
      const fl = 0.85 + 0.15 * Math.sin(t * 2.3 + i);
      g.push(x, y, 0, Math.max(3.6, minW * 4) * fl, Math.max(3.6, minW * 4) * fl, 1, alpha2(C.rfGlow, 0.6 * fade));
      g.push(x, y, 0, Math.max(1.3, minW * 1.8), Math.max(1.3, minW * 1.8), 1, alpha2(C.rfCore, fade));
    }
  }

  /** Explosion 11: a rift projectile's green blast. 12: a rift engine detonating, a huge green fireball and shock ring. */
  drawRiftBoom(E, i, t, vis, minW) {
    const g = this.glow, age = t - E.t[i], x = E.x[i], y = E.y[i];
    if (E.s[i] === 11) {
      const life = 16;
      if (age > life || !vis(x, y, 20)) return;
      const u = age / life, r = 2.5 + 11 * u;
      g.push(x, y, 0, r, r, 1, alpha2(C.rfGlow, 1 - u));
      if (u < 0.35) g.push(x, y, 0, r * 0.5, r * 0.5, 1, alpha2(C.rfCore, 1 - u / 0.35));
      return;
    }
    if (age > RIFT_BOOM || !vis(x, y, 300)) return;
    const u = age / RIFT_BOOM, R = 30 + 140 * Math.sqrt(u);
    g.push(x, y, 0, R, R, 1, alpha2(C.rfGlow, 0.9 * (1 - u)));
    g.push(x, y, 0, R * 0.6, R * 0.6, 1, alpha2(C.boom, 0.7 * (1 - u) * (1 - u)));
    if (u < 0.25) g.push(x, y, 0, 40 * (1 - u * 4) + 10, 40 * (1 - u * 4) + 10, 1, alpha2(C.rfCore, 1 - u * 4));
    for (let k = 0; k < 16; k++) { // green streaks flung out
      const ang = hash01(i, k) * 6.283, d = (30 + 200 * hash01(i, k + 20)) * Math.sqrt(u), len = 6 + 18 * (1 - u);
      g.push(x + Math.cos(ang) * d, y + Math.sin(ang) * d, ang, len, Math.max(1.4, minW * 1.5), 2, alpha2(C.rfTrail, 1 - u));
    }
  }

  /** Heavy laser charging: a glow that swells at the gun in the 0.6 s before it fires. */
  drawLanceCharge(m, L, i, t, vis, minW) {
    const u = 1 - (L.t[i] - t) / LANCE_CHARGE; // 0 → 1 as the shot approaches
    if (u <= 0) return;
    const B = m.beamAt(i, t, this._beam || (this._beam = { x0: 0, y0: 0, x1: 0, y1: 0 }));
    if (!vis(B.x0, B.y0, 20)) return;
    const g = this.glow, team = L.team[i], e = u * u;
    const flick = 0.85 + 0.15 * Math.sin(t * 2.9 + i);
    g.push(B.x0, B.y0, 0, Math.max(2 + 9 * e, minW * 4), Math.max(2 + 9 * e, minW * 4), 1, alpha2(C.mGlow[team], 0.6 * e * flick));
    g.push(B.x0, B.y0, 0, Math.max(0.8 + 3 * e, minW * 2), Math.max(0.8 + 3 * e, minW * 2), 1, alpha2(C.beamCore, e));
  }

  drawLance(m, L, i, t, vis, minW) {
    const g = this.glow, age = t - L.t[i], life = LANCE_LIFE;
    if (age > life) return;
    if (!vis((L.x0[i] + L.x1[i]) / 2, (L.y0[i] + L.y1[i]) / 2, Math.hypot(L.x1[i] - L.x0[i], L.y1[i] - L.y0[i]) / 2 + 20)) return;
    const B = m.beamAt(i, t, this._beam || (this._beam = { x0: 0, y0: 0, x1: 0, y1: 0 }));
    const x0 = B.x0, y0 = B.y0, x1 = B.x1, y1 = B.y1;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, len = Math.hypot(x1 - x0, y1 - y0) / 2;
    const a = Math.atan2(y1 - y0, x1 - x0), team = L.team[i];
    // Full strength for 0.5 s with a fast flicker, then fades and narrows. Wide team-coloured
    // bloom, coloured body, broad white-hot core: nothing else on screen is this big or white.
    const hold = 5, f = age < hold ? 1 : 1 - (age - hold) / (life - hold);
    const flick = age < hold ? 0.8 + 0.2 * Math.sin(age * 7.3 + i * 1.7) : 1;
    const wid = 0.55 + 0.45 * f;
    g.push(mx, my, a, len, Math.max(11 * wid, minW * 8), 4, alpha2(C.mGlow[team], 0.32 * f * flick));
    g.push(mx, my, a, len, Math.max(4 * wid, minW * 4), 4, alpha2(C.beam[team], 0.9 * f));
    g.push(mx, my, a, len, Math.max(2 * wid * flick, minW * 2), 4, alpha2(C.beamCore, f));
    // Muzzle flash and the burn where the beam stops.
    const r = 9 * (0.5 + f * 0.7);
    g.push(x0, y0, 0, r, r, 1, alpha2(C.mGlow[team], 0.7 * f));
    g.push(x0, y0, 0, r * 0.45, r * 0.45, 1, alpha2(C.beamCore, f));
    if (L.hit[i]) {
      g.push(x1, y1, 0, r * 1.4, r * 1.4, 1, alpha2(C.boom, f));
      g.push(x1, y1, 0, r * 0.6, r * 0.6, 1, alpha2(C.boomCore, f * flick));
    }
  }

  /**
   * Plasma cannon bolts: a 0.6 s blue charge-up glow at the gun before launch, a muzzle flash,
   * then a big flickering blue-white bolt with a long trail, flying dead straight (position is
   * launch + velocity * age). It carves on through hulls (blue bursts are recorded as explosions).
   */
  drawPlasma(S, t, vis, minW) {
    const g = this.glow, CH = 15; // 1.5 s charge-up: the unit's orb swells and brightens
    const [la, lb] = S.live(t);
    for (let q = la; q < lb; q++) {
      const i = S.liveIdx[q];
      if (S.t0[i] > t + CH) continue;
      const age = t - S.t0[i];
      if (age < 0) { // charging
        const e = (1 + age / CH) ** 2, fl = 0.9 + 0.1 * Math.sin(t * 5 + i);
        if (!vis(S.x[i], S.y[i], 20)) continue;
        g.push(S.x[i], S.y[i], 0, Math.max(3 + 10 * e, minW * 4) * fl, Math.max(3 + 10 * e, minW * 4) * fl, 1, alpha2(C.plGlow, 0.7 * e));
        g.push(S.x[i], S.y[i], 0, Math.max(1.2 + 2.4 * e, minW * 2), Math.max(1.2 + 2.4 * e, minW * 2), 1, alpha2(C.plCore, 0.3 + 0.7 * e));
        continue;
      }
      if (t > S.t1[i]) continue;
      if (age < 5 && vis(S.x[i], S.y[i], 20)) { // muzzle flash, at the end of the barrel (it turns to aim since 22 Nov 2026)
        const f = 1 - age / 5, sp = Math.hypot(S.vx[i], S.vy[i]) || 1, mx = S.x[i] + (S.vx[i] / sp) * 4.6, my = S.y[i] + (S.vy[i] / sp) * 4.6;
        g.push(mx, my, 0, 6 + 6 * f, 6 + 6 * f, 1, alpha2(C.plGlow, 0.7 * f));
        g.push(mx, my, 0, 3 * f + 0.5, 3 * f + 0.5, 1, alpha2(C.plCore, f));
      }
      const vx = S.vx[i], vy = S.vy[i], x = S.x[i] + vx * age, y = S.y[i] + vy * age;
      if (!vis(x, y, 40)) continue;
      const fade = S.hit[i] ? 1 : Math.min(1, (S.t1[i] - t) / 20);
      const a = Math.atan2(vy, vx), c = Math.cos(a), s = Math.sin(a);
      const flick = 0.85 + 0.15 * Math.sin(t * 3.1 + i * 2.3);
      const trail = Math.min(age * Math.hypot(vx, vy), 70) / 2;
      if (trail > 0.5) {
        g.push(x - c * trail, y - s * trail, a, trail, Math.max(5, minW * 5), 2, alpha2(C.plGlow, 0.45 * fade));
        g.push(x - c * trail, y - s * trail, a, trail, Math.max(2, minW * 2), 2, fadeCol(C.plTrail, fade));
      }
      const R = Math.max(12, minW * 12) * flick;
      g.push(x, y, 0, R, R, 1, alpha2(C.plGlow, 0.6 * fade));
      g.push(x, y, 0, Math.max(4.5, minW * 5), Math.max(4.5, minW * 5), 1, alpha2(C.plBody, fade));
      g.push(x, y, 0, Math.max(2, minW * 2.5), Math.max(2, minW * 2.5), 1, alpha2(C.plCore, fade));
    }
  }

  /**
   * Fighters (Nov 2026): a small swept-wing craft in its side's colour with an engine glow and a
   * short trail, flying piece by piece along its recorded path; a flash where it launches.
   */
  drawFighters(F, t, vis, minW) {
    const g = this.glow, sol = this.solid, P = this._fp || (this._fp = {});
    const [la, lb] = F.live(t);
    for (let q = la; q < lb; q++) {
      const f = F.liveIdx[q], st = fighterAt(F, f, t, FIGHTER_DEATH, P);
      if (!st) continue;
      if (F.hor[f] === 4) { this.drawWitch(P, F.fid[f], st, t, vis, minW, f); continue; }
      if (F.hor[f] === 3) { this.drawDragon(P, F.fid[f], st, t, vis, minW, f); continue; }
      if (F.hor[f] === 2) { this.drawAngel(P, F.fid[f], st, t, vis, minW, f); continue; }
      if (F.hor[f]) { this.drawHorror(P, F.fid[f], st, t, vis, minW); continue; }
      if (st === 2) { this.drawFighterDeath(P, f, F.fid[f], F.team[f], t, vis, minW); continue; }
      const age = t - P.t0, vx = P.vx, vy = P.vy, x = P.x + vx * age, y = P.y + vy * age;
      if (!vis(x, y, 8)) continue;
      const a = Math.atan2(vy, vx), c = Math.cos(a), s = Math.sin(a), team = F.team[f];
      const k = Math.max(1.9, minW / 0.35); // about 3 blocks long (owner: bigger); stays visible zoomed out
      // Two swept-back wings in the side's colour, a pale fuselage over them, a blue canopy.
      for (const side of [-1, 1]) {
        const wx = x - c * 0.3 * k - s * side * 0.38 * k, wy = y - s * 0.3 * k + c * side * 0.38 * k;
        sol.push(wx, wy, a - side * 1.05, 0.5 * k, 0.15 * k, 0, C.mTip[team]);
      }
      sol.push(x, y, a, 0.8 * k, 0.17 * k, 0, C.fBody);                       // fuselage
      sol.push(x + c * 0.4 * k, y + s * 0.4 * k, a, 0.2 * k, 0.1 * k, 0, C.fCanopy);
      g.push(x - c * 0.9 * k, y - s * 0.9 * k, 0, 0.55 * k, 0.55 * k, 1, C.mFlame);   // engine
      g.push(x - c * 2.4 * k, y - s * 2.4 * k, a, 1.5 * k, Math.max(0.25, minW * 0.6), 2, alpha2(C.mGlow[team], 0.55));
      if (P.first && age < 6) { const fl = 1 - age / 6; g.push(P.x, P.y, 0, 2.5 + 3 * fl, 2.5 + 3 * fl, 1, alpha2(C.mGlow[team], 0.8 * fl)); }
    }
  }

  /**
   * An interdimensional horror (owner, 8 Dec 2026, third round: "much more detailed… a mass of tentacles and mouths… make the
   * limbs stick out less"): a heaving mound of wet green flesh lumps, gnashing toothed mouths opening and closing all over it,
   * glowing eyes and veins between them, a ring of short writhing tentacles curling round its rim (dragged a little behind
   * as it goes) and a few smaller ones squirming on top. Everything stays within about HORROR_REACH blocks of its middle,
   * so it matches the body the battle uses (HORROR.r 7 + its 1.5 skin). Drawn at its true size at every zoom; only when that
   * would be under about 12 pixels across (zoomed far out) it is drawn bigger so it can still be seen. The mass turns slowly
   * by itself instead of pointing along its path, so a new path piece every 0.3 s never snaps it round. Shot down (st 2), it
   * shrinks into its death burst (explosion 14) with its tentacles curling up. A pure function of time, like everything else.
   */
  drawHorror(P, fid, st, t, vis, minW) {
    const g = this.glow, sol = this.solid, h = (j) => hash01(fid, j);
    const piece = P.t1 - P.t0, dt = st === 2 ? t - P.t1 : 0, age = st === 2 ? piece : t - P.t0;
    const x = P.x + P.vx * (age + dt * 0.3), y = P.y + P.vy * (age + dt * 0.3);
    // Dying (fourth round): it bloats for HORROR_POP ticks, then bursts (explosion 14 draws the pieces) and is gone in 3 more.
    const die = st !== 2 ? 1 : dt < HORROR_POP ? 1 + 0.3 * dt / HORROR_POP : Math.max(0.02, 1 - (dt - HORROR_POP) / 3);
    const k = Math.max(1, (12 * minW / 1.1) / (2 * HORROR_REACH)) * die; // 1 = true size; bigger only when tiny on screen
    if (!vis(x, y, 14 * k)) return;
    const ph = fid * 1.7, rot = h(1) * 6.283 + t * 0.004, back = Math.atan2(P.vy, P.vx) + Math.PI;
    const breath = 0.95 + 0.05 * Math.sin(t * 0.18 + ph), curlUp = st === 2 ? Math.max(0, 1 - die) : 0;
    g.push(x, y, 0, 10 * k * breath, 10 * k * breath, 1, alpha2(C.hrAura, 0.13 + 0.3 * Math.min(1, k / die - 1))); // brighter when zoomed far out, to be found
    const tentacle = (bx, by, dir, segs, len0, w0, sp, j, col, wild) => { // a chain of capsules, tapering, writhing, tip curling round
      for (let n = 0; n < segs; n++) {
        const f = n / segs;
        dir += Math.sin(t * (0.15 + 0.05 * wild) + ph + j * 1.7 + n * 0.9) * (0.3 + 0.15 * wild) + sp * (0.12 + 0.25 * curlUp) * n * (0.7 + 0.5 * Math.sin(t * 0.06 + j + ph));
        const len = len0 * (1 - f * 0.45) * k, w = w0 * (1 - f * 0.7) * k, qx = bx + Math.cos(dir) * len, qy = by + Math.sin(dir) * len;
        sol.push((bx + qx) / 2, (by + qy) / 2, dir, len / 2 + w * 0.7, w, 8, col);
        bx = qx; by = qy;
      }
      if (st !== 2) g.push(bx, by, 0, 0.9 * k, 0.9 * k, 1, alpha2(C.hrTip, 0.35 + 0.25 * Math.sin(t * 0.25 + j * 2.1 + ph)));
    };
    // 12 tentacles round the rim, under the body, pulled a little toward the back of its motion
    for (let j = 0; j < 12; j++) {
      const base = rot + j * 0.5236 + (h(j + 10) - 0.5) * 0.4, r0 = 3.6 + 0.4 * h(j + 50);
      let dd = back - base; dd -= Math.round(dd / 6.283) * 6.283;
      tentacle(x + Math.cos(base) * r0 * k, y + Math.sin(base) * r0 * k, base + dd * 0.22, 5, 0.85 + 0.25 * h(j + 70), 0.72 + 0.15 * h(j + 80), h(j + 30) < 0.5 ? 1 : -1, j, j % 3 ? C.hrTentS : C.hrFlesh, 0);
    }
    // the mound: a dark mass under a ring of ten heaving lumps, five inner ones and a crown
    sol.push(x, y, rot, 4.6 * k * breath, 4.3 * k * breath, 6, C.hrBody);
    const lumpCol = [C.hrBody, C.hrFlesh, C.hrHide, C.hrPlate];
    for (let j = 0; j < 10; j++) {
      const b = rot + j * 0.628 + (h(j + 90) - 0.5) * 0.3, d = (2.9 + 0.5 * h(j + 110)) * k;
      const s = (1.35 + 0.55 * h(j + 130)) * (0.92 + 0.08 * Math.sin(t * 0.21 + j * 2.1 + ph)) * k;
      sol.push(x + Math.cos(b) * d, y + Math.sin(b) * d, b, s * 1.15, s, 6, lumpCol[j % 4]);
    }
    for (let j = 0; j < 5; j++) {
      const b = rot + j * 1.2566 + 0.3, d = 1.5 * k, s = (1.4 + 0.3 * h(j + 140)) * (0.93 + 0.07 * Math.sin(t * 0.17 + j * 1.3 + ph)) * k;
      sol.push(x + Math.cos(b) * d, y + Math.sin(b) * d, b, s * 1.1, s, 6, j % 2 ? C.hrFlesh : C.hrHide);
    }
    sol.push(x, y, rot, 1.5 * k * breath, 1.4 * k * breath, 6, C.hrHide);
    // glowing veins pulsing between the lumps
    for (let j = 0; j < 6; j++) {
      const b = rot + j * 1.047 + 0.25, d = 2.1 * k;
      g.push(x + Math.cos(b) * d, y + Math.sin(b) * d, b + 0.4, 1.4 * k, Math.max(0.12 * k, minW * 0.5), 4, alpha2(C.hrVein, 0.25 + 0.2 * Math.sin(t * 0.3 + j * 2 + ph)));
    }
    // five smaller tentacles squirming out of the top of the mass
    for (let j = 0; j < 5; j++) {
      const b = rot + j * 1.2566 + 0.9 + (h(j + 230) - 0.5) * 0.5, d = (1.6 + 1.2 * h(j + 240)) * k;
      tentacle(x + Math.cos(b) * d, y + Math.sin(b) * d, b + (h(j + 250) - 0.5) * 1.2, 3, 0.75, 0.42, h(j + 260) < 0.5 ? 1 : -1, j + 20, C.hrTentS, 1);
    }
    // mouths: three big ones round the rim, the ones it fires from (13 Dec 2026: each covers its own third of the circle, so they
    // sweep round with the mass, horrorMouthAngle), and four small ones between them, each gnashing open and shut at its own pace
    for (let j = 0; j < HORROR_MOUTHS + 4; j++) {
      const big = j < HORROR_MOUTHS;
      const b = big ? horrorMouthAngle(fid, t, j) : rot + (j - HORROR_MOUTHS) * 1.5708 + 1.55 + (h(j + 150) - 0.5) * 0.4;
      const d = (big ? HORROR_MOUTH_R : 1.4 + 0.8 * h(j + 170)) * k;
      const s = (big ? 1.45 : 0.6 + 0.3 * h(j + 190)) * k, mx = x + Math.cos(b) * d, my = y + Math.sin(b) * d;
      const open = st === 2 ? 1 : 0.5 + 0.5 * Math.sin(t * (0.1 + 0.08 * h(j + 210)) + j * 2.3 + ph);
      sol.push(mx, my, b + 1.5708, s * 1.22, s * (0.55 + 0.6 * open), 6, C.hrBody); // the fold of flesh round it
      sol.push(mx, my, b + 1.5708, s, s * (0.25 + 0.75 * open), 7, C.hrLip);
      g.push(mx, my, 0, s * 1.5, s * 1.5, 1, alpha2(C.hrAura, (big ? 0.32 : 0.22) * open));
    }
    // eyes in the gaps between the mouths, blinking now and then
    for (let j = 0; j < 8; j++) {
      const b = rot + j * 0.785 + 0.95 + (h(j + 270) - 0.5) * 0.3, d = (1.1 + 2.4 * h(j + 280)) * k, e = (0.3 + 0.22 * h(j + 290)) * k;
      const ex = x + Math.cos(b) * d, ey = y + Math.sin(b) * d, blink = (Math.floor(t / 7 + fid + j * 3) % 11) === 0 ? 0.15 : 1;
      sol.push(ex, ey, b, e * 1.4, e * 1.2, 6, C.hrDark);
      g.push(ex, ey, 0, Math.max(e * 1.1, minW), Math.max(e * 1.1, minW), 1, alpha2(C.hrEye, 0.45 * blink * die));
      g.push(ex, ey, b + 1.5708, Math.max(e * 0.55, minW * 0.5), Math.max(e * 0.18, minW * 0.3), 1, alpha2(C.hrCore, 0.9 * blink * die)); // a slit pupil of light
    }
    if (st !== 2 && P.first && t - P.t0 < 15) { const fl = 1 - (t - P.t0) / 15; g.push(P.x, P.y, 0, 10 + 14 * fl, 10 + 14 * fl, 1, alpha2(C.hrAura, 0.8 * fl)); }
  }

  /**
   * The Dimension Aurora Horror, second round (owner, 14 Dec 2026: "dimension aurora horror has probably my favorite design she
   * looks really good, but can you make improvements to her animations, looks and death animation. feel free to change the mechanics
   * of how she moves and attacks to fit"). Still what he asked for first (11 Dec 2026: "an angel creature glowing white/gold with
   * angel wings and a sword"), seen from above, and still only inspired by an angel: white and gold feathered wings, a robe, golden
   * hair, a halo, a sword of light.
   *
   * How she moves (all from the replay, nothing kept between frames, so scrubbing works):
   * - her path is a smooth curve through her recorded points (creatureAt) and she faces along it; her robe, the two gold ribbons at
   *   her waist and her hair trail towards where she has just been, so they swing out through a turn and wave;
   * - each wing is an arm and a hand (shoulder, wrist, tip: AU.arm, AU.hand) carrying ten primaries fanned from the hand, seven
   *   secondaries and two scapulars along the arm, and two rows of coverts over their roots. They beat every 2 s: the arm sweeps
   *   forward on the way down, the wrist follows late and folds on the way up, so the fan of primaries closes and opens; the inner
   *   wing folds further in a turn; she comes through her circle upright with them folded round her and they open over a second;
   * - a combo (ReplayModel.comboAt: her strokes are in the replay before she makes them): she pulls up and hangs upright in the air
   *   facing her mark (the sim), robe gathered under her, wings thrown back and wide; a cut across from one side, a backhand cut back
   *   the other way, then both hands on the hilt and a lunge. The blade passes exactly along each stroke's line as its lance of
   *   light leaves, a crescent of light hangs where a cut has passed, the wings snap forward with each stroke;
   * - a white shield (ReplayModel.graceAt): she rises upright, spreads both wings to their full span and holds out her free hand
   *   towards the ship, her halo flaring.
   * auroraRig works the skeleton out (every feather, fold of cloth and joint, kept in R); auroraBody draws it; drawAngelDeath takes
   * the same skeleton apart.
   */
  auroraRig(m, f, t, q, K, ox, oy, lite, born = 1) {
    const F = m.fighter, L = m.laser, R = this._au || (this._au = auNewRig()), o = R.o, o2 = R.o2;
    if (!creatureAt(F, f, t, o)) return null;
    const fid = F.fid[f], ph = fid * 1.3, h = (j) => hash01(fid, j), tl = t > F.tB[f] ? F.tB[f] : t;
    const cl = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    // The way her path runs (dragonRig's rule): across 4 ticks of it; hanging in the air, back along the way she came.
    const pathDir = (tt, fb) => {
      creatureAt(F, f, tt - 2, o2);
      const x1 = o2.x, y1 = o2.y;
      creatureAt(F, f, tt + 2, o2);
      if (Math.hypot(o2.x - x1, o2.y - y1) > 0.8) return Math.atan2(o2.y - y1, o2.x - x1);
      const d = creatureDist(F, f, Math.min(tt, F.tB[f]));
      if (d > 3) { creatureAt(F, f, tt, o2); const x2 = o2.x, y2 = o2.y; creatureAt(F, f, creatureTimeAt(F, f, d - 3), o2); if (Math.hypot(x2 - o2.x, y2 - o2.y) > 0.5) return Math.atan2(y2 - o2.y, x2 - o2.x); }
      return fb;
    };
    const sp = Math.hypot(o.vx, o.vy), px0 = o.x, py0 = o.y, cx = px0 + ox, cy = py0 + oy;
    const aPath = pathDir(tl, sp > 1e-5 ? Math.atan2(o.vy, o.vx) : ph);
    const bank = cl(wrapA(pathDir(tl + 3, aPath) - pathDir(tl - 3, aPath)) * 1.2, -1, 1), fast = cl(sp / 2.8, 0, 1);
    // ---- her combo: the body turns to face it, the blade's angle and the hand's reach run through a list of keys ----
    const B = R.B, key = R.key, has = !!(L && L.kind && F.atkS) && m.comboAt(f, tl, AU.pre, AU.post, B);
    const sway = 0.07 * Math.sin(t * 0.21 + ph);
    let a = aPath, cw = 0, upC = 0, sw = 0, bAng = 0, reach = AU.reach, hot = 0, thr = 0, wBack = 0, wHit = 0;
    R.arcN = 0;
    if (has) {
      const n = B.k1 - B.k0 + 1, dOf = (k) => { const i = F.atkI[k]; return Math.atan2(L.y1[i] - L.y0[i], L.x1[i] - L.x0[i]); }, tOf = (k) => L.t[F.atkI[k]];
      cw = tl < B.t0 ? sm01(1 - (B.t0 - tl) / AU.pre) : tl <= B.t1 ? 1 : 1 - sm01((tl - B.t1) / AU.post);
      // She faces the way her last stroke (the thrust, straight down the middle) goes. A lone stroke (a replay from before her
      // second round: she struck in passing): she only half turns to it and stays flying.
      let face = dOf(B.k1);
      if (n === 2) face = dOf(B.k0) + wrapA(face - dOf(B.k0)) / 2;
      const turn = wrapA(face - aPath);
      a = aPath + (n >= 2 ? turn : cl(turn, -0.7, 0.7)) * cw;
      upC = cw * (n >= 2 ? 1 : 0.35);
      sw = tl < B.t0 - 1.2 ? sm01(1 - (B.t0 - 1.2 - tl) / (AU.pre - 1.2)) : tl <= B.t1 + 1.3 ? 1 : 1 - sm01((tl - B.t1 - 1.3) / (AU.post - 1.3));
      const guard = a - 0.35 + sway, sg0 = n >= 2 ? (wrapA(dOf(B.k0 + 1) - dOf(B.k0)) >= 0 ? 1 : -1) : (F.atkI[B.k0] & 1 ? 1 : -1);
      let nk = 0, prev = guard;
      const put = (tt, ang, rc, hit) => { // a key: time, the blade's angle (never the long way round from the one before), the hand's reach, 1 = a stroke lands here
        prev = nk ? prev + wrapA(ang - prev) : ang;
        if (nk && tt <= key[nk * 4 - 4]) tt = key[nk * 4 - 4] + 0.05;
        key[nk * 4] = tt; key[nk * 4 + 1] = prev; key[nk * 4 + 2] = rc; key[nk * 4 + 3] = hit; nk++;
      };
      put(B.t0 - AU.pre, guard, AU.reach, 0);
      for (let k = B.k0; k <= B.k1 && nk < 12; k++) {
        const s = tOf(k), d = dOf(k), sg = (k - B.k0) & 1 ? -sg0 : sg0, dt = tl - s, thrust = n >= 3 && k === B.k1;
        if (thrust) { put(s - 1.5, d, 0.3, 0); put(s, d, AU.lunge, 1); put(s + 1.6, d, AU.lunge - 0.35, 0); thr = dt < 0 ? sm01(1 + dt / 2.4) : 1 - sm01((dt - 1.6) / 3); }
        else {
          put(s - 1.2, d - sg * 2.1, AU.reach - 0.2, 0); put(s, d, AU.reach + 0.3, 1); put(s + 1.3, d + sg * 1.5, AU.reach, 0);
          // the crescent of light where this cut has passed: from where the blade is now back round the way it came, fading once the cut is through
          if (dt > -1.2 && dt < 4.6 && R.arcN < 2) {
            const off = dt < 0 ? -2.1 * (1 - (1 + dt / 1.2) ** 2.2) : dt < 1.3 ? 1.5 * (1 - (1 - dt / 1.3) ** 2.2) : 1.5, arc = R.arc[R.arcN++];
            arc.a = d + sg * off; arc.span = Math.min(2.7, off + 2.1); arc.sg = sg; arc.k = dt < 1.3 ? 1 : 1 - (dt - 1.3) / 3.3;
          }
        }
        if (dt > -1.5 && dt < 0) { wBack = Math.max(wBack, 1 + dt / 1.5); hot = Math.max(hot, 1 + dt / 1.5); }
        else if (dt >= 0 && dt < 3) { wHit = Math.max(wHit, (1 - dt / 3) ** 1.5); hot = Math.max(hot, 1 - dt / 3); }
      }
      put(B.t1 + AU.post, guard, AU.reach, 0);
      let j = 0;
      while (j < nk - 2 && tl >= key[j * 4 + 4]) j++;
      const u = cl((tl - key[j * 4]) / Math.max(1e-6, key[j * 4 + 4] - key[j * 4]), 0, 1);
      const e = key[j * 4 + 7] === 1 ? u ** 2.2 : key[j * 4 + 3] === 1 ? 1 - (1 - u) ** 2.2 : u * u * (3 - 2 * u); // into a stroke it speeds up, out of one it slows
      bAng = key[j * 4 + 1] + (key[j * 4 + 5] - key[j * 4 + 1]) * e; reach = key[j * 4 + 2] + (key[j * 4 + 6] - key[j * 4 + 2]) * e;
    }
    // ---- her white shield: the last one she gave (or is about to give) ----
    let gw = 0, gA = 0;
    const gi = L && L.kind && F.gfS ? m.graceAt(f, tl + AU.gPre) : -1;
    if (gi >= 0 && tl - L.t[gi] < AU.gPost) {
      const dg = tl - L.t[gi];
      gw = dg < 0 ? sm01(1 + dg / AU.gPre) : dg < 8 ? 1 : 1 - sm01((dg - 8) / (AU.gPost - 8));
      gA = Math.atan2(L.y1[gi] - L.y0[gi], L.x1[gi] - L.x0[gi]);
    }
    const up = Math.max(upC, 0.55 * gw, 1 - born, q); // 0: flying, stretched out along her path; 1: upright in the air (from above: head over her shoulders, the robe gathered under her)
    const c = Math.cos(a), s = Math.sin(a), lg = 0.6 * thr * cl((reach - 0.3) / 2, 0, 1); // lg: she leans into the thrust
    const at = (fw, n, out) => { out[0] = cx + (c * (fw + lg) - s * n) * K; out[1] = cy + (s * (fw + lg) + c * n) * K; return out; };
    const shFw = 1.0 - 0.8 * up, hipFw = -0.9 + 0.75 * up;
    R.K = K; R.a = a; R.cx = cx; R.cy = cy; R.q = q; R.lite = lite; R.ph = ph; R.up = up; R.cw = cw; R.gw = gw; R.gA = gA; R.hot = hot; R.thr = thr; R.born = born; R.c = c; R.s = s;
    at(1.95 - 1.35 * up - 0.45 * q, 0, R.head); at(shFw, 0, R.sh); at(hipFw, 0, R.hip);
    // ---- cloth: robe, ribbons, hair. They trail towards where she was four blocks of flying ago. ----
    let bend = 0;
    { const d = creatureDist(F, f, tl);
      if (d > 1.5) { creatureAt(F, f, creatureTimeAt(F, f, Math.max(0, d - 4)), o2); const dx = o2.x - px0, dy = o2.y - py0; if (dx * dx + dy * dy > 1) bend = cl(wrapA(Math.atan2(dy, dx) - (a + Math.PI)), -1, 1) * (1 - 0.5 * up); } }
    const cloth = R.cl, p = R.p;
    let nc = 0;
    const fold = (x, y, ang, len, wid, kind) => { const b = nc * 6; cloth[b] = x + Math.cos(ang) * len * 0.5; cloth[b + 1] = y + Math.sin(ang) * len * 0.5; cloth[b + 2] = ang; cloth[b + 3] = len * 0.5; cloth[b + 4] = wid; cloth[b + 5] = kind; nc++; };
    const robeLen = (5.2 - 2.9 * up) * (0.5 + 0.5 * born), spread = 0.15 + 0.25 * up;
    for (let n = 0; n < 5; n++) { // five panels fanned from her waist, the outer ones first (the middle one lies on top)
      const i = AU.panel[n], ai = Math.abs(i);
      at(hipFw + 0.3, i * 0.2 * (1 + up), p);
      fold(p[0], p[1], a + Math.PI + i * spread + bend * (0.55 + 0.12 * ai) + 0.09 * Math.sin(t * 0.24 + ph + i * 1.3) + q * 0.5 * Math.sin(t * 2.3 + i * 2.1), robeLen * (1 - 0.07 * ai) * K, (0.62 + 0.3 * up) * K, 0);
    }
    if (!lite) for (let rs = -1; rs <= 1; rs += 2) { // two long gold ribbons from her belt, a wave running down each
      at(hipFw + 0.15, rs * 0.45, p);
      let rx = p[0], ry = p[1];
      for (let j = 0; j < 5; j++) {
        const ra = a + Math.PI + rs * 0.16 + bend * (0.7 + 0.08 * j) + Math.sin(t * 0.3 + ph + rs - j * 1.0) * (0.08 + 0.08 * j), len = (1.5 - 0.5 * up) * K * born;
        fold(rx, ry, ra, len, (0.12 - 0.012 * j) * K, 2);
        rx += Math.cos(ra) * len * 0.88; ry += Math.sin(ra) * len * 0.88;
      }
    }
    for (let j = 3; j >= 0; j--) { // her hair, streaming back from under the halo
      const ha = a + Math.PI + bend * 0.25 * j + Math.sin(t * 0.3 + ph - j * 0.9) * 0.07 * j, back = (0.25 + 0.6 * j) * (1 - 0.3 * up);
      fold(R.head[0] + Math.cos(ha) * (back - 0.4) * K, R.head[1] + Math.sin(ha) * (back - 0.4) * K, ha, (1.55 - 0.1 * j) * K, (0.5 - 0.075 * j) * K, 1);
    }
    R.nc = nc;
    // ---- wings ----
    const fe = R.fe, wv = 6.2832 * (t * AU.beat + h(5)), amp = (0.62 + 0.3 * (1 - fast)) * (1 - 0.8 * cw) * (1 - gw) * (1 - q);
    let nf = 0;
    for (let wi = 0; wi < 2; wi++) {
      const sd = wi ? -1 : 1, Wg = R.w[wi], S = Wg.S, W = Wg.W, T = Wg.T;
      let al = 0.32 + amp * 0.3 * Math.sin(wv), be = -0.28 + amp * (0.28 * Math.sin(wv - 0.9) - 0.5 * Math.max(0, -Math.sin(wv - 0.4)) ** 1.4), span = 1 - amp * 0.16 * Math.max(0, -Math.sin(wv - 0.2));
      al += cw * (-0.14 - 0.3 * wBack + 0.6 * wHit); be += cw * (0.1 - 0.12 * wBack + 0.38 * wHit); // hanging in the air: thrown back as she winds up, snapped forward with the stroke
      al += (0.1 - al) * gw; be += (0.1 - be) * gw; span += (1.05 - span) * gw; // giving a shield: both wings at full span
      const fo = cl(Math.max(0, bank * sd) * 0.45 + (1 - born), 0, 1); // folded: the inner wing in a turn; both as she comes through
      al += (-0.45 - al) * fo * 0.9; be += (-1.5 - be) * fo; span *= 1 - 0.22 * fo;
      if (q > 0) { al += (0.8 - al) * q + Math.sin(t * 4.3 + sd) * 0.12 * q; be += (0.4 - be) * q + Math.sin(t * 5.1 + sd * 2) * 0.15 * q; span += (1.06 - span) * q; } // dying: flung wide, trembling
      at(shFw - 0.2, sd * 0.7, S);
      const dirX = (psi) => c * Math.sin(psi) - s * sd * Math.cos(psi), dirY = (psi) => s * Math.sin(psi) + c * sd * Math.cos(psi); // psi: from straight out to her side, round towards ahead
      W[0] = S[0] + dirX(al) * AU.arm * span * K; W[1] = S[1] + dirY(al) * AU.arm * span * K;
      T[0] = W[0] + dirX(be) * AU.hand * span * K; T[1] = W[1] + dirY(be) * AU.hand * span * K;
      const pin = -1.3 - Math.max(0, -1 - be) * 0.6, pout = Math.max(be - 0.12, pin - 0.05); // the fan of primaries: from nearly straight back to along the hand
      const bone = (v, out) => { if (v < 0.46) { const u = v / 0.46; out[0] = S[0] + (W[0] - S[0]) * u; out[1] = S[1] + (W[1] - S[1]) * u; } else { const u = (v - 0.46) / 0.54; out[0] = W[0] + (T[0] - W[0]) * u; out[1] = W[1] + (T[1] - W[1]) * u; } return out; };
      const psiAt = (v) => (v < 0.46 ? -1.5 + (pin + 1.5) * (v / 0.46) * 0.75 : pin + (pout - pin) * ((v - 0.46) / 0.54) ** 1.35); // the way the flight feather rooted there lies
      const feather = (v, psi, len, wid, col, row, fwd) => { // rooted v along the wing's bones (0 shoulder … 1 tip), `fwd` blocks ahead of them
        const b = nf * 8, x = dirX(psi), y = dirY(psi);
        bone(v, p);
        fe[b] = p[0] + x * (len * 0.5 - fwd) * K; fe[b + 1] = p[1] + y * (len * 0.5 - fwd) * K; fe[b + 2] = Math.atan2(y, x); fe[b + 3] = len * 0.5 * K; fe[b + 4] = wid * K; fe[b + 5] = col; fe[b + 6] = v; fe[b + 7] = sd * (row + 1);
        nf++;
      };
      for (let j = 9; j >= 0; j--) { // primaries, the tip first so each lies over the one outside it
        const u = j / 9, v = 0.46 + 0.54 * u ** 0.9;
        feather(v, pin + (pout - pin) * u ** 1.35 + 0.03 * Math.sin(t * 0.5 + j * 1.7 + sd), (3.0 + 1.9 * Math.sin(Math.PI * (0.12 + 0.8 * u))) * (0.94 + 0.08 * h(j + sd * 20 + 40)) * span, 0.34 - 0.07 * u, j >= 5 ? 2 : 1, 0, 0);
      }
      for (let j = 6; j >= 0; j--) { const u = (j + 0.5) / 7; feather(0.46 * u, psiAt(0.46 * u) + 0.03 * Math.sin(t * 0.5 + j * 1.3 + sd + 2), (3.3 + 0.5 * u) * span, 0.38, 0, 0, 0); } // secondaries
      for (let j = 0; j < 2; j++) feather(0.01, -1.72 - 0.25 * j, 2.7 - 0.6 * j, 0.35, 0, 0, 0); // scapulars, lying in over her back
      for (let j = 10; j >= 0; j--) { const v = 0.04 + 0.093 * j; feather(v, psiAt(v), (1.7 + 0.6 * Math.sin(Math.PI * v)) * span, 0.31, v > 0.75 ? 1 : 0, 1, 0.15); } // greater coverts over their roots
      if (!lite) for (let j = 8; j >= 0; j--) { const v = 0.03 + 0.1125 * j; feather(v, psiAt(v), (1.0 + 0.3 * Math.sin(Math.PI * v)) * span, 0.27, 0, 2, 0.28); } // lesser coverts along the leading edge
    }
    R.nf = nf;
    // ---- arms and sword. Right hand: the sword. Left: free (it balances a cut, joins the hilt for the thrust, gives the shield). ----
    const AR = R.arm[1], AL = R.arm[0], guardA = a - 0.35 + sway;
    at(shFw, -0.72, AR.s); at(shFw, 0.72, AL.s);
    at(shFw + 0.95, -1.3 + 0.05 * Math.sin(t * 0.17 + ph), AR.h);
    let ba = guardA;
    if (has) {
      ba = bAng;
      const th = a + wrapA(bAng - a) * (0.5 + 0.5 * thr); // the hand goes round her chest half as far as the blade swings; straight out for the thrust
      at(shFw + 0.15, 0, p);
      AR.h[0] += (p[0] + Math.cos(th) * reach * K - AR.h[0]) * sw; AR.h[1] += (p[1] + Math.sin(th) * reach * K - AR.h[1]) * sw;
    }
    if (q > 0) { at(shFw - 0.3, -1.9, p); AR.h[0] += (p[0] - AR.h[0]) * q; AR.h[1] += (p[1] - AR.h[1]) * q; ba += wrapA(a - 2.3 - ba) * q; } // dying: the sword arm drops
    R.ba = ba;
    at(shFw - 0.85 + 0.95 * cw, 1.3 + 0.15 * cw, AL.h);
    if (thr > 0) { AL.h[0] += (AR.h[0] - Math.cos(ba) * 0.35 * K - AL.h[0]) * thr; AL.h[1] += (AR.h[1] - Math.sin(ba) * 0.35 * K - AL.h[1]) * thr; }
    if (gw > 0) { at(shFw + 0.1, 0.3, p); AL.h[0] += (p[0] + Math.cos(gA) * 2.1 * K - AL.h[0]) * gw; AL.h[1] += (p[1] + Math.sin(gA) * 2.1 * K - AL.h[1]) * gw; }
    if (q > 0) { at(shFw + 0.3, 2.2, p); AL.h[0] += (p[0] - AL.h[0]) * q; AL.h[1] += (p[1] - AL.h[1]) * q; }
    for (let i = 0; i < 2; i++) { // the elbow: out to that side and back (two bones of 1.2)
      const A2 = R.arm[i], sd = i ? -1 : 1, dx = A2.h[0] - A2.s[0], dy = A2.h[1] - A2.s[1], d = Math.hypot(dx, dy) || 1e-6, hgt = Math.sqrt(Math.max(0, (1.2 * K) ** 2 - (d / 2) ** 2));
      const side = -sd * (s * dy + c * dx) - 0.6 * (dy * c - dx * s) > 0 ? 1 : -1; // of the two ways it could bend: the one out to that side and back
      A2.e[0] = A2.s[0] + dx / 2 + (dy / d) * hgt * side; A2.e[1] = A2.s[1] + dy / 2 - (dx / d) * hgt * side;
    }
    return R;
  }

  /** Draws the Aurora horror from her skeleton (auroraRig). die: fading (pulled back through a tear). far: 0…1, how far zoomed out (her glow grows so she can be found). */
  auroraBody(R, fid, t, minW, die, far) {
    const g = this.glow, sol = this.solid, K = R.K, a = R.a, q = R.q, x = R.cx, y = R.cy, c = R.c, s = R.s, lite = R.lite, h = (j) => hash01(fid, j);
    const fe = R.fe, cloth = R.cl, hot = R.hot, gw = R.gw, mw = (v, f) => Math.max(v * K, minW * f);
    g.push(x, y, 0, 13 * K, 13 * K, 1, alpha2(C.anGlow, 0.13 + 0.3 * far + 0.12 * gw));
    g.push(x, y, 0, 6.5 * K, 6.5 * K, 1, alpha2(C.anWhite, (0.2 + 0.08 * gw) * die));
    if (q > 0) { // light breaking out of her as she dies: a swelling glow and rays turning out through her
      g.push(x, y, 0, (6 + 14 * q) * K, (6 + 14 * q) * K, 1, alpha2(C.anWhite, 0.25 + 0.6 * q));
      for (let j = 0; j < 7; j++) {
        const ra = j * 0.8976 + h(j + 400) * 0.5 + t * 0.04, rl = (2 + 9 * q * (0.6 + 0.4 * h(j + 410))) * K;
        g.push(x + Math.cos(ra) * rl * 0.5, y + Math.sin(ra) * rl * 0.5, ra, rl * 0.5, mw(0.25, 0.6) * (0.5 + q), 4, alpha2(C.anCore, 0.3 + 0.6 * q));
      }
    } else if (!lite) for (let j = 0; j < 10; j++) { // motes of light drifting off behind her, each rising and fading over its own 2 s
      const life = 20, u = ((t + h(j + 300) * life) % life) / life, back = 1.5 + 9 * u * (1 - 0.7 * R.up), side = (h(j + 320) - 0.5) * 7 * (0.4 + u), ms = mw(0.35, 0.7) * (1 - u * 0.5);
      g.push(x + (-c * back - s * side) * K, y + (-s * back + c * side) * K, 0, ms, ms, 1, alpha2(j % 3 ? C.anGlow : C.anWhite, 0.75 * (1 - u) * die));
    }
    const drawCloth = (kind) => {
      for (let n = 0; n < R.nc; n++) {
        const b = n * 6;
        if (cloth[b + 5] !== kind) continue;
        if (kind === 0) {
          sol.push(cloth[b], cloth[b + 1], cloth[b + 2], cloth[b + 3], cloth[b + 4], 4.3, par(C.anRobe, 0));
          if (!lite) g.push(cloth[b] + Math.cos(cloth[b + 2]) * cloth[b + 3] * 0.8, cloth[b + 1] + Math.sin(cloth[b + 2]) * cloth[b + 3] * 0.8, 0, mw(0.55, 0.6), mw(0.55, 0.6), 1, alpha2(C.anGlow, 0.3 * die));
        } else sol.push(cloth[b], cloth[b + 1], cloth[b + 2], cloth[b + 3], cloth[b + 4], 9.2, kind === 1 ? C.anHair : C.anGold);
      }
    };
    drawCloth(2); drawCloth(0);
    // her body: the robe's bodice from hips to shoulders, a gold belt, gold on her shoulders
    const bl = Math.hypot(R.sh[0] - R.hip[0], R.sh[1] - R.hip[1]) / 2;
    sol.push((R.sh[0] + R.hip[0]) / 2, (R.sh[1] + R.hip[1]) / 2, a, bl + 0.55 * K, 0.84 * K, 9.4, C.anRobe);
    sol.push(R.hip[0] + c * 0.25 * K, R.hip[1] + s * 0.25 * K, a + 1.5708, 0.74 * K, 0.13 * K, 3, C.anGold);
    for (let i = 0; i < 2; i++) { // sleeves widening to the wrist, a hand
      const A2 = R.arm[i], e = A2.e, sh = A2.s, hd = A2.h;
      if (lite) { sol.push((sh[0] + hd[0]) / 2, (sh[1] + hd[1]) / 2, Math.atan2(hd[1] - sh[1], hd[0] - sh[0]), Math.hypot(hd[0] - sh[0], hd[1] - sh[1]) / 2, 0.3 * K, 8.7, par(C.anRobe, 0.9)); continue; }
      sol.push((sh[0] + e[0]) / 2, (sh[1] + e[1]) / 2, Math.atan2(e[1] - sh[1], e[0] - sh[0]), Math.hypot(e[0] - sh[0], e[1] - sh[1]) / 2 + 0.28 * K, 0.3 * K, 8.7, par(C.anRobe, 0.9));
      sol.push((hd[0] + e[0]) / 2, (hd[1] + e[1]) / 2, Math.atan2(e[1] - hd[1], e[0] - hd[0]), Math.hypot(e[0] - hd[0], e[1] - hd[1]) / 2 + 0.3 * K, 0.4 * K, 8.7, par(C.anRobe, 0.6));
      sol.push(hd[0], hd[1], a, 0.27 * K, 0.23 * K, 8.93, C.anSkin);
      sol.push(sh[0], sh[1], a, 0.46 * K, 0.36 * K, 9.4, C.anGold);
    }
    // the wings: every feather, then the light along their leading edges and at the tips of the primaries
    for (let n = 0; n < R.nf; n++) { const b = n * 8; sol.push(fe[b], fe[b + 1], fe[b + 2], fe[b + 3], fe[b + 4], 4.1, par(AU_COL[fe[b + 5]], 0)); }
    const beat = 0.5 + 0.5 * Math.sin(6.2832 * (t * AU.beat + h(5)));
    for (let wi = 0; wi < 2; wi++) {
      const Wg = R.w[wi], S = Wg.S, W = Wg.W, T = Wg.T, eg = (0.4 + 0.2 * beat + 0.3 * gw + 0.3 * hot) * die;
      g.push((S[0] + W[0]) / 2, (S[1] + W[1]) / 2, Math.atan2(W[1] - S[1], W[0] - S[0]), Math.hypot(W[0] - S[0], W[1] - S[1]) / 2 + 0.2 * K, mw(0.32, 0.5), 4, alpha2(C.anGlow, eg));
      g.push((T[0] + W[0]) / 2, (T[1] + W[1]) / 2, Math.atan2(T[1] - W[1], T[0] - W[0]), Math.hypot(T[0] - W[0], T[1] - W[1]) / 2 + 0.2 * K, mw(0.32, 0.5), 4, alpha2(C.anGlow, eg));
      if (gw > 0) g.push(T[0], T[1], 0, 2.6 * K, 2.6 * K, 1, alpha2(C.anGlow, 0.45 * gw)); // giving a shield: light at her wingtips
    }
    if (!lite) for (let n = 0; n < R.nf; n++) { // a point of light at the tip of each outer primary
      const b = n * 8;
      if (fe[b + 5] !== 2) continue;
      g.push(fe[b] + Math.cos(fe[b + 2]) * fe[b + 3] * 0.85, fe[b + 1] + Math.sin(fe[b + 2]) * fe[b + 3] * 0.85, 0, mw(0.45, 0.6), mw(0.45, 0.6), 1, alpha2(C.anGlow, (0.35 + 0.4 * gw) * die));
    }
    drawCloth(1);
    // the sword: a blade of pale light, a gold guard, grip and pommel; it glows as she winds up and blazes through a stroke
    const ba = R.ba, hd = R.arm[1].h, bc = Math.cos(ba), bs = Math.sin(ba), blade = (AU.blade + 0.5 * hot) * K, mx = hd[0] + bc * (0.35 * K + blade / 2), my = hd[1] + bs * (0.35 * K + blade / 2);
    for (let n = 0; n < R.arcN; n++) { // the crescent a cut leaves
      const arc = R.arc[n], r = 0.35 * K + blade;
      g.push(hd[0], hd[1], arc.a, r, r, (arc.sg > 0 ? 4.4 : 4.45) + 0.04 * (arc.span / Math.PI), alpha2(C.anGlow, 0.85 * arc.k * die));
      g.push(hd[0], hd[1], arc.a, r * 0.985, r * 0.985, (arc.sg > 0 ? 4.4 : 4.45) + 0.04 * (arc.span * 0.6 / Math.PI), alpha2(C.anCore, 0.7 * arc.k * die));
    }
    g.push(mx, my, ba, blade * 0.62, mw(0.9 + 0.9 * hot, 1.5), 4, alpha2(C.anGlow, (0.55 + 0.4 * hot) * die));
    sol.push(hd[0] - bc * 0.25 * K, hd[1] - bs * 0.25 * K, ba, 0.42 * K, 0.1 * K, 3, C.anGoldD);
    sol.push(mx, my, ba, blade / 2, 0.27 * K, 4.2, par(C.anBlade, 0.15 + 0.75 * hot));
    sol.push(hd[0] + bc * 0.3 * K, hd[1] + bs * 0.3 * K, ba + 1.5708, 0.72 * K, 0.13 * K, 3, C.anGold);
    sol.push(hd[0] - bc * 0.7 * K, hd[1] - bs * 0.7 * K, ba, 0.17 * K, 0.17 * K, 9.4, C.anGold);
    g.push(mx, my, ba, blade * 0.5, mw(0.1, 0.4), 4, alpha2(C.anCore, (0.5 + 0.5 * hot) * die));
    g.push(hd[0] + bc * (0.35 * K + blade), hd[1] + bs * (0.35 * K + blade), 0, (0.6 + 1.6 * hot) * K, (0.6 + 1.6 * hot) * K, 1, alpha2(C.anWhite, (0.4 + 0.5 * hot) * die));
    if (R.thr > 0 && hot > 0) g.push(mx, my, ba, blade * 0.9, mw(0.5, 1), 2, alpha2(C.anWhite, 0.8 * hot * R.thr * die)); // the thrust: a streak of light down the blade
    // her head and the halo: a ring of light and a fainter one outside it, eight short rays turning slowly; brighter as she strikes or gives a shield
    const qx = R.head[0], qy = R.head[1], ph = R.ph;
    sol.push(qx, qy, a, 0.66 * K, 0.6 * K, 9.4, C.anHair);
    if (!lite) sol.push(qx + c * 0.2 * K, qy + s * 0.2 * K, a + 1.5708, 0.5 * K, 0.07 * K, 3, C.anGold); // a gold circlet
    const flick = q > 0 ? Math.max(0, 1 - q * (0.5 + 0.5 * Math.sin(t * 3.1 + ph))) : 1, hb = (0.7 + 0.2 * Math.sin(t * 0.3 + ph) + 0.15 * hot + 0.3 * gw) * die * flick, hr = (1.3 + 0.35 * q + 0.25 * gw) * K;
    g.push(qx, qy, t * 0.05, hr, hr, 5, alpha2(C.anHalo, hb));
    g.push(qx, qy, 0, hr * 1.3, hr * 1.3, 5, alpha2(C.anGlow, hb * 0.3));
    g.push(qx, qy, 0, 1.8 * K, 1.8 * K, 1, alpha2(C.anGlow, (0.3 + 0.3 * hot + 0.4 * gw) * die));
    if (!lite) for (let j = 0; j < 8; j++) { const ra = j * 0.7854 + t * 0.03 + ph, r0 = hr * 1.05, rl = (0.35 + 0.25 * (j & 1) + 0.6 * gw + 0.3 * hot) * K; g.push(qx + Math.cos(ra) * (r0 + rl), qy + Math.sin(ra) * (r0 + rl), ra, rl, mw(0.09, 0.4), 4, alpha2(C.anHalo, hb * 0.8)); }
    if (gw > 0) { // the light gathering in her open hand
      const lh = R.arm[0].h, r = (0.5 + 1.3 * gw) * K;
      g.push(lh[0], lh[1], 0, r * 1.2, r * 1.2, 1, alpha2(C.anWhite, 0.7 * gw)); g.push(lh[0], lh[1], t * 0.2, r, r, 5, alpha2(C.anHalo, 0.9 * gw));
    }
  }

  drawAngel(P, fid, st, t, vis, minW, f = -1) {
    const m = this._m;
    if (f < 0 || !m || !m.fighter) return;
    const F = m.fighter, piece = P.t1 - P.t0, dt = st === 2 ? t - P.t1 : 0;
    // Killed: DEATH_POP ticks of death throes (her wings flung wide and trembling, the sword arm dropping, light breaking out of her,
    // the halo flickering), then explosion 18 takes her apart (drawAngelDeath). Pulled back through a tear (her circle broke): she
    // shrinks into it.
    const torn = st === 2 && F.torn && F.torn[f] === 1;
    if (st === 2 && !torn && dt >= DEATH_POP) return;
    const q = st === 2 && !torn ? dt / DEATH_POP : 0, die = torn ? Math.max(0.02, 1 - dt / 8) : 1;
    const born = st !== 2 ? sm01((t - F.tA[f]) / AU.born) : 1; // she comes through her circle upright, wings folded round her, and they open over a second
    const k0 = Math.max(1, (12 * minW / 1.1) / (2 * HORROR_REACH)), k = k0 * die * (0.6 + 0.4 * born);
    const D = st === 2 ? 9 * (1 - Math.exp(-dt / 30)) : 0, ox = P.vx * D, oy = P.vy * D; // her remains drift on (deathFrame's own rule, so nothing jumps when the explosion takes over)
    const age = st === 2 ? piece : t - P.t0;
    if (!vis(P.x + P.vx * age + ox, P.y + P.vy * age + oy, 18 * k)) return;
    const R = this.auroraRig(m, f, t, q, k, ox, oy, 18 * k < 40 * minW, born); // under about 40 pixels across: no lesser coverts, ribbons, sleeves or rays
    if (!R) return;
    this.auroraBody(R, fid, t, minW, die, Math.min(1, k0 - 1));
    if (st !== 2 && P.first && t - P.t0 < 20) { const fl = 1 - (t - P.t0) / 20; this.glow.push(P.x, P.y, 0, 10 + 16 * fl, 10 + 16 * fl, 1, alpha2(C.anWhite, 0.8 * fl)); }
  }

  /**
   * An angel horror's strike (beam kind 6; owner, 11 Dec 2026: "its attack projectile animation is good but can it be a straight
   * attack like a laser not curved"): a gold bolt with a white core leaves her blade and flies straight to where it lands in about a
   * tick, leaving a straight lance of light that thins and fades, then a flash and a four-pointed glint on the block it hit. Her
   * shielding light (7): a ray from her to the ship.
   */
  drawAngelBeam(m, L, i, t, vis, minW) {
    const g = this.glow, kind = L.kind[i], life = kind === 6 ? 8 : GRACE_LIFE, age = t - L.t[i];
    if (age < 0 || age > life) return;
    const B = m.beamAt(i, t, this._beam || (this._beam = { x0: 0, y0: 0, x1: 0, y1: 0 }));
    let x0 = B.x0, y0 = B.y0;
    const x1 = B.x1, y1 = B.y1, len = Math.hypot(x1 - x0, y1 - y0);
    if (!vis((x0 + x1) / 2, (y0 + y1) / 2, len / 2 + 20)) return;
    const u = age / life, k = 1 - u;
    if (kind === 6) {
      const d = Math.atan2(y1 - y0, x1 - x0), cd = Math.cos(d), sd = Math.sin(d), tip = Math.min(len * 0.6, 6.6); // her blade lies along the stroke as it lands (auroraRig): hand, guard and 5.4 of blade
      x0 += cd * tip; y0 += sd * tip; // from her blade's tip
      const L2 = len - tip, reach = Math.min(1, age / 1.2), ex = x0 + cd * L2 * reach, ey = y0 + sd * L2 * reach, hl = (L2 * reach) / 2;
      const fade = age < 1.2 ? 1 : Math.max(0, 1 - (age - 1.2) / (life - 1.2)), big = L.wk && L.wk[i] === 3 ? 1.6 : 1; // the thrust that ends a combo: a heavier lance
      g.push((x0 + ex) / 2, (y0 + ey) / 2, d, hl, Math.max((1.6 * fade + 0.2) * big, minW * 2), 4, alpha2(C.anGlow, 0.5 * fade));
      g.push((x0 + ex) / 2, (y0 + ey) / 2, d, hl, Math.max((0.45 * fade + 0.05) * big, minW * 0.6), 4, alpha2(C.anCore, 0.95 * fade));
      if (reach < 1) { g.push(ex, ey, d, 1.8, Math.max(0.9, minW * 1.5), 4, alpha2(C.anGlow, 0.95)); g.push(ex, ey, 0, 1.1, 1.1, 1, alpha2(C.anCore, 1)); } // the bolt's head
      else if (L.hit[i]) {
        const v = age - 1.2;
        g.push(x1, y1, 0, 2.5 + 3 * u, 2.5 + 3 * u, 1, alpha2(C.anGlow, 0.85 * k));
        if (v < 3) { const gl = (1 - v / 3) * 3.2; g.push(x1, y1, d, gl, Math.max(0.2, minW * 0.5), 4, alpha2(C.anCore, 1 - v / 3)); g.push(x1, y1, d + 1.5708, gl, Math.max(0.2, minW * 0.5), 4, alpha2(C.anCore, 1 - v / 3)); }
        g.push(x1, y1, 0, 1.5 + 5 * u, 1.5 + 5 * u, 5, alpha2(C.anHalo, 0.6 * k));
      }
      return;
    }
    const a = Math.atan2(y1 - y0, x1 - x0), reach = Math.min(1, age / 3);
    const ex = x0 + (x1 - x0) * reach, ey = y0 + (y1 - y0) * reach, l2 = (len * reach) / 2;
    g.push((x0 + ex) / 2, (y0 + ey) / 2, a, l2, Math.max(1.6, minW * 2), 4, alpha2(C.anGlow, 0.35 * k));
    g.push((x0 + ex) / 2, (y0 + ey) / 2, a, l2, Math.max(0.5, minW), 4, alpha2(C.anCore, 0.85 * k));
    if (reach >= 1) {
      g.push(x1, y1, 0, 6 + 14 * u, 6 + 14 * u, 5, alpha2(C.anHalo, 0.8 * k));
      g.push(x1, y1, 0, 10 * k + 3, 10 * k + 3, 1, alpha2(C.anWhite, 0.5 * k));
    }
  }

  /** Explosion 17: an angel coming through (a pillar of white light, a gold ring, golden motes). Her death (18) is drawAngelDeath. */
  drawAngelBoom(E, i, t, vis, minW) {
    const g = this.glow, age = t - E.t[i], x = E.x[i], y = E.y[i];
    if (age > ANGEL_BOOM || !vis(x, y, 60)) return;
    const u = age / ANGEL_BOOM, k = 1 - u, h = (j) => hash01(i * 31 + 7, j);
    g.push(x, y, 0, 8 + 30 * Math.sqrt(u), 8 + 30 * Math.sqrt(u), 5, alpha2(C.anHalo, 0.7 * k));
    g.push(x, y, 0, 18 * k + 4, 18 * k + 4, 1, alpha2(C.anWhite, 0.9 * k * k));
    g.push(x, y, 0, 6 * k + 2, 6 * k + 2, 1, alpha2(C.anCore, k));
    for (let j = 0; j < 10; j++) { // golden motes rising out of the light
      const b = h(j) * 6.283, r = (4 + 22 * h(j + 20)) * Math.sqrt(u);
      g.push(x + Math.cos(b) * r, y + Math.sin(b) * r, 0, 0.8 + minW, 0.8 + minW, 1, alpha2(C.anGlow, 0.9 * k));
    }
  }

  /**
   * The Dimension Inferno Horror (the red dragon), second round (owner, 14 Dec 2026: "dimension inferno horror looks pretty good but
   * can you improve the animations and looks and death of this creature you can change how it attacks to suit also it should
   * probably be a bit bigger"). Still what he asked for first (11 Dec 2026: "a red dragon from another dimension. It would shoot a
   * cone of fireballs"): red scales, great bat wings, a horned head, burning yellow eyes. About 1.4 times the size (DG).
   *
   * How it moves (all from the replay, nothing kept between frames, so scrubbing works):
   * - its path is a smooth curve through its recorded points (creatureAt); its back and tail lie along the path it has flown
   *   (stations DG.st blocks behind its middle, found by distance travelled), so the whole body snakes through a turn after the head,
   *   with a slow wave running down to the tail's blade; coming through its gate it is small and its tail follows it out;
   * - its head looks where it will be in 0.3 s; its wings beat (spread on the way down, half folded on the way up, the fingers
   *   closing like a fan), the inner wing folding further in a turn;
   * - a breath (ReplayModel.breathAt: the fireballs it is about to breathe are in the replay): it swings round and hangs in the
   *   air (the sim), its wings sweeping forward and beating deeper; over DG.inT ticks it draws its head back and to one side, the fire
   *   rising up its throat scale by scale and sparks drawn into its jaws; then the head thrusts out and sweeps along the stream,
   *   jaws open exactly where each fireball leaves them, a jet of flame at its mouth; afterwards the glow sinks back down its
   *   neck and smoke curls from its jaws.
   * dragonRig works the skeleton out; dragonBody draws it; drawDragonDeath burns the same skeleton down.
   */
  dragonRig(m, f, t, q, K, ox, oy, lite, born = 1) {
    const F = m.fighter, R = this._dg || (this._dg = dgNewRig()), o = R.o, o2 = R.o2;
    if (!creatureAt(F, f, t, o)) return null;
    const ph = F.fid[f] * 1.7, tl = t > F.tB[f] ? F.tB[f] : t, dist = creatureDist(F, f, tl);
    // The way its path runs at a time: across 4 ticks of it, not the curve's own tangent (hanging in the air it moves under a block a
    // tick, and recorded positions are rounded: the tangent there shook); barely moving at all, back along the path it came by.
    const pathDir = (tt, fb) => {
      creatureAt(F, f, tt - 2, o2);
      const x1 = o2.x, y1 = o2.y;
      creatureAt(F, f, tt + 2, o2);
      if (Math.hypot(o2.x - x1, o2.y - y1) > 0.8) return Math.atan2(o2.y - y1, o2.x - x1);
      const d = creatureDist(F, f, Math.min(tt, F.tB[f]));
      if (d > 3) { creatureAt(F, f, tt, o2); const x2 = o2.x, y2 = o2.y; creatureAt(F, f, creatureTimeAt(F, f, d - 3), o2); if (Math.hypot(x2 - o2.x, y2 - o2.y) > 0.5) return Math.atan2(y2 - o2.y, x2 - o2.x); }
      return fb;
    };
    let a = pathDir(tl, Math.hypot(o.vx, o.vy) > 1e-5 ? Math.atan2(o.vy, o.vx) : ph);
    const cx = o.x + ox, cy = o.y + oy, cx0 = o.x, cy0 = o.y, aPath = a;
    const headAt = (tt) => pathDir(tt, aPath);
    const aF = headAt(tl + 3), aP = headAt(tl - 3), cl = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    const bank = cl(wrapA(aF - aP) * 1.3, -1, 1), look = cl(wrapA(aF - a), -0.6, 0.6);
    // While it breathes its body faces its mark (the sim holds it there even when a hull or another body shoves it about, which
    // turns its path but not the dragon: 14 Dec 2026, "can it turn to face a ship a bit more before it fires"). The replay has no
    // headings, but it has the fireballs: the n-th of a breath leaves at the way it faces plus its place in the sweep across the
    // cone, so the way it faced is that fireball's direction less its share of the sweep. Blended in over the wind-up, out after.
    const S = m.fire, B = R.B, p0 = R.p0, p1 = R.p1, has = !!S && m.breathAt(f, t, DG.inT, DG.outT, B);
    const fAng = (k) => { const i = F.brI[k]; return Math.atan2(S.vy[i], S.vx[i]); };
    let way = 0, fresh = false;
    if (has) {
      const i0 = F.brI[B.k0];
      creatureAt(F, f, S.t0[i0], o2);
      fresh = Math.hypot(S.x[i0] - o2.x, S.y[i0] - o2.y) >= 3; // false: a replay from before its second round (fireballs left its middle, any way)
      if (B.k1 > B.k0) way = wrapA(fAng(B.k1) - fAng(B.k0)) > 0 ? 1 : -1;
    }
    const faceOf = (k) => fAng(k) - way * DRAGON.cone * (((k - B.k0 + 0.5) / DRAGON.count) * 2 - 1);
    if (has && fresh) {
      if (t < B.t0) a += wrapA(faceOf(B.k0) - a) * sm01(1 - (B.t0 - t) / DG.inT);
      else if (t <= B.t1) {
        let k = B.k0;
        while (k < B.k1 && S.t0[F.brI[k + 1]] <= t) k++;
        a = faceOf(k);
        if (k < B.k1) { const tk = S.t0[F.brI[k]], tn = S.t0[F.brI[k + 1]]; if (tn > tk) a += wrapA(faceOf(k + 1) - a) * ((t - tk) / (tn - tk)); }
      } else a += wrapA(faceOf(B.k1) - a) * (1 - sm01((t - B.t1) / DG.outT));
    }
    const ca = Math.cos(a), sa = Math.sin(a);
    R.K = K; R.a = a; R.cx = cx; R.cy = cy; R.q = q; R.lite = lite; R.ph = ph; R.born = born;
    // its back and tail, along the path it has flown
    creatureAt(F, f, F.tA[f], o2);
    const s0a = Math.hypot(o2.vx, o2.vy) > 1e-3 ? Math.atan2(o2.vy, o2.vx) : a;
    const n = DG.st.length, wig = 0.55 + 2.4 * q, wt = t * 0.45 + ph;
    // Each station takes its direction from the path where the dragon's middle was that far back, but its back can only bend so
    // much from one station to the next (its trunk stiffly, its tail freely): on a tight turn in the air it swings round like a
    // body, the tail curling after it, instead of folding up along its own track.
    let ta = a, cd = a, px = cx0, py = cy0;
    for (let j = 0; j < n; j++) {
      const s = DG.st[j], d = dist - s * K;
      let hid = 0;
      if (j > 0) {
        if (d >= 0) { // the path's direction there, across 3 blocks of it
          creatureAt(F, f, creatureTimeAt(F, f, Math.max(0, d - 1.5)), o2);
          const x1 = o2.x, y1 = o2.y;
          creatureAt(F, f, creatureTimeAt(F, f, Math.min(dist, d + 1.5)), o2);
          if (Math.hypot(o2.x - x1, o2.y - y1) > 0.4) ta = Math.atan2(o2.y - y1, o2.x - x1);
        }
        else { ta = s0a; hid = 1; } // not out of its gate yet
        const lim = j <= 4 ? 0.12 : 0.34, step = (s - DG.st[j - 1]) * K;
        cd += cl(wrapA(ta - cd), -lim, lim);
        px -= Math.cos(cd) * step; py -= Math.sin(cd) * step;
      }
      const off = (0.015 + 0.06 * s) * wig * Math.sin(wt - s * 0.5) * K;
      R.sx[j] = px + ox - Math.sin(cd) * off; R.sy[j] = py + oy + Math.cos(cd) * off; R.sa[j] = cd; R.hid[j] = hid;
    }
    // its breath: where its jaws are (ahead, to its left: in its own frame, in body lengths) and which way they point
    const restDir = look * 0.9 + 0.07 * Math.sin(t * 0.19 + ph);
    let mlx = Math.cos(look * 0.55) * DG.head + Math.cos(restDir) * DG.skull, mly = Math.sin(look * 0.55) * DG.head + Math.sin(restDir) * DG.skull, dir = restDir;
    let jaw = 0, hv = 0, heat = 0, flame = 0, wu = 0, smoke = 0;
    if (has) {
      const at = (k, out) => { // fireball k of the breath: where it left the jaws and which way, in the dragon's frame at that moment
        const i = F.brI[k];
        creatureAt(F, f, S.t0[i], o2);
        const a2 = fresh ? faceOf(k) : Math.hypot(o2.vx, o2.vy) > 0.25 ? Math.atan2(o2.vy, o2.vx) : aPath, dx = S.x[i] - o2.x, dy = S.y[i] - o2.y, len = Math.hypot(dx, dy);
        out.d = wrapA(Math.atan2(S.vy[i], S.vx[i]) - a2);
        const an = len < 3 ? cl(out.d, -0.9, 0.9) : Math.atan2(dy, dx) - a2, ln = len < 3 ? 9 : len; // replays from before: fireballs left its middle
        out.x = Math.cos(an) * ln; out.y = Math.sin(an) * ln;
      };
      if (t < B.t0) { // drawing breath: the head back and to the side the sweep starts from, then thrust out
        at(B.k0, p0);
        wu = 1 - (B.t0 - t) / DG.inT;
        const e = sm01(wu), back = wu < 0.8 ? sm01(wu / 0.8) : 1 - sm01((wu - 0.8) / 0.2), tw = -way * 0.3 * back, ct = Math.cos(tw), st = Math.sin(tw), sh = 1 - 0.32 * back;
        const bx = (p0.x * ct - p0.y * st) * sh, by = (p0.x * st + p0.y * ct) * sh;
        mlx += (bx - mlx) * e; mly += (by - mly) * e; dir += wrapA(p0.d + tw - dir) * e;
        jaw = 0.3 * wu * wu + (wu > 0.8 ? 0.7 * (wu - 0.8) / 0.2 : 0); hv = e; heat = wu;
      } else if (t <= B.t1) { // breathing: the jaws follow the stream
        let k = B.k0;
        while (k < B.k1 && S.t0[F.brI[k + 1]] <= t) k++;
        at(k, p0);
        mlx = p0.x; mly = p0.y; dir = p0.d;
        if (k < B.k1) {
          const tk = S.t0[F.brI[k]], tn = S.t0[F.brI[k + 1]], u = tn > tk ? (t - tk) / (tn - tk) : 0;
          at(k + 1, p1);
          mlx += (p1.x - p0.x) * u; mly += (p1.y - p0.y) * u; dir += wrapA(p1.d - p0.d) * u;
        }
        jaw = 1; hv = 1; heat = 1; flame = 1;
      } else { // spent: the head comes back, the glow sinks, smoke
        at(B.k1, p0);
        const po = (t - B.t1) / DG.outT, e = 1 - sm01(po);
        mlx += (p0.x - mlx) * e; mly += (p0.y - mly) * e; dir += wrapA(p0.d - dir) * e;
        jaw = e * e; hv = e; heat = 1 - po; flame = Math.max(0, 1 - (t - B.t1) / 2.5); smoke = po;
      }
    }
    if (q > 0) { // dying: the head thrown back and about, fire breaking out everywhere
      dir += Math.sin(t * 1.9 + ph) * 0.9 * q; mlx -= 2.4 * q; mly += Math.sin(t * 1.3 + ph) * 1.5 * q;
      jaw = Math.max(jaw, q); heat = Math.max(heat, q); flame = Math.max(flame, q * (0.6 + 0.4 * Math.sin(t * 3.3 + ph)));
    }
    const ah = a + dir, hc = Math.cos(ah), hs = Math.sin(ah);
    R.mx = cx + (ca * mlx - sa * mly) * K; R.my = cy + (sa * mlx + ca * mly) * K; R.ah = ah;
    R.hx = R.mx - hc * DG.skull * K; R.hy = R.my - hs * DG.skull * K;
    R.jaw = jaw; R.hv = hv; R.heat = heat; R.flame = flame; R.wu = wu; R.smoke = smoke; R.bank = bank;
    // its neck: a curve from its chest to the back of its skull
    { const n0x = cx + ca * DG.neck0 * K, n0y = cy + sa * DG.neck0 * K, bx = R.hx - hc * DG.skull * 0.7 * K, by = R.hy - hs * DG.skull * 0.7 * K;
      const d = Math.hypot(bx - n0x, by - n0y), wv = 0.3 * Math.sin(t * 0.19 + ph + 1) * K * (1 - hv);
      const c1x = n0x + ca * d * 0.42 - sa * wv, c1y = n0y + sa * d * 0.42 + ca * wv, c2x = bx - hc * d * 0.4, c2y = by - hs * d * 0.4;
      for (let j = 0; j < DG.nn; j++) {
        const u = j / (DG.nn - 1), v = 1 - u, b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
        R.nx[j] = b0 * n0x + b1 * c1x + b2 * c2x + b3 * bx; R.ny[j] = b0 * n0y + b1 * c1y + b2 * c2y + b3 * by;
      } }
    // its wings: shoulder, elbow, wrist, four fingers fanning back from the wrist; the membrane runs on to its flank (hp)
    const phi = t * DG.beat + ph, up = Math.pow(0.5 - 0.5 * Math.cos(phi), 1.6), sw = 0.16 * Math.sin(phi - 1.2);
    for (let w = 0; w < 2; w++) {
      const sd = w ? -1 : 1, W = R.w[w];
      let fold = 0.04 + (0.38 + 0.28 * hv) * up + 0.2 * bank * sd;
      fold = fold * (1 - q) + q * (0.1 + 0.32 * Math.abs(Math.sin(t * 2.3 + ph + sd)));
      fold = cl(Math.max(fold, 1 - born), 0, 0.97);
      const fwd = -0.3 * hv - 0.25 * q, th = 1.9 + 0.4 * fold - sw * 0.5 + fwd * 0.5, tf = 0.95 - 0.35 * fold - sw + fwd, t0 = 1.45 + 0.95 * fold - sw * 1.2 + fwd * 1.2, dl = 0.62 * (1 - 0.55 * fold);
      W.sh[0] = cx + (ca * 0.7 - sa * sd * 1.45) * K; W.sh[1] = cy + (sa * 0.7 + ca * sd * 1.45) * K;
      const l1 = DG.L1 * K * (1 - 0.1 * fold);
      W.e[0] = W.sh[0] + Math.cos(a + sd * th) * l1; W.e[1] = W.sh[1] + Math.sin(a + sd * th) * l1;
      W.w[0] = W.e[0] + Math.cos(a + sd * tf) * DG.L2 * K; W.w[1] = W.e[1] + Math.sin(a + sd * tf) * DG.L2 * K;
      for (let j = 0; j < 4; j++) { const fa = a + sd * (t0 + j * dl), len = DG.fin[j] * K * (1 - 0.1 * fold); W.t[j][0] = W.w[0] + Math.cos(fa) * len; W.t[j][1] = W.w[1] + Math.sin(fa) * len; }
      const hj = R.hid[4] ? 0 : 4, hb = hj ? 1.0 : 2.6;
      W.hp[0] = R.sx[hj] - Math.sin(R.sa[hj]) * sd * 1.0 * K - (hj ? 0 : ca * hb * K); W.hp[1] = R.sy[hj] + Math.cos(R.sa[hj]) * sd * 1.0 * K - (hj ? 0 : sa * hb * K);
      W.fold = fold;
    }
    return R;
  }

  /** One wing of a dragon's rig (sd 1: its left). D: burning (its death): D.burn[5] per panel, D.mem[5] their colours, D.bone[6] the bones' colours and D.bs[6] sizes (humerus, forearm, four fingers). */
  dragonWing(R, sd, D = null) {
    const W = R.w[sd > 0 ? 0 : 1], sol = this.solid, K = R.K;
    const limb = (p, q2, r0, tp, col) => sol.push((p[0] + q2[0]) / 2, (p[1] + q2[1]) / 2, Math.atan2(q2[1] - p[1], q2[0] - p[0]), Math.hypot(q2[0] - p[0], q2[1] - p[1]) / 2 + r0, r0, 8.7, par(col, tp));
    const pts = [W.sh, W.hp, W.t[3], W.t[2], W.t[1], W.t[0]];
    for (let j = 0; j < 5; j++) { // panels from its flank out to the wingtip, each a wedge from the wrist
      const burn = D ? D.burn[j] : 0;
      if (burn < 0.995) dgWedge(sol, W.w, pts[j], pts[j + 1], D ? D.mem[j] : j === 0 ? C.dgMem2 : C.dgMem, burn);
    }
    for (let j = 3; j >= 0; j--) { const z = D ? D.bs[2 + j] : 1; if (z > 0.03) limb(W.w, W.t[j], 0.26 * K * z, 0.3, D ? D.bone[2 + j] : C.dgDark); }
    const arm = (p, q2, r0, z, col) => { if (z <= 0.03) return; if (col) limb(p, q2, r0 * z, 0.8, col); else sol.push((p[0] + q2[0]) / 2, (p[1] + q2[1]) / 2, Math.atan2(q2[1] - p[1], q2[0] - p[0]), Math.hypot(q2[0] - p[0], q2[1] - p[1]) / 2 + r0 * 0.85, r0, 3.6, par(C.dgLimb, 0.03)); };
    arm(W.sh, W.e, 0.55 * K, D ? D.bs[0] : 1, D && D.bone[0] !== C.dgScale ? D.bone[0] : 0);
    arm(W.e, W.w, 0.46 * K, D ? D.bs[1] : 1, D && D.bone[1] !== C.dgScale ? D.bone[1] : 0);
    if (!R.lite && (!D || D.bs[1] > 0.5)) { // a hooked claw at the wrist
      const ca2 = Math.atan2(W.w[1] - W.e[1], W.w[0] - W.e[0]) - sd * 0.5, len = 1.1 * K;
      sol.push(W.w[0] + Math.cos(ca2) * len * 0.46, W.w[1] + Math.sin(ca2) * len * 0.46, ca2, len * 0.5, 0.36 * K, 8.8, par(C.dgHorn, 0.5 + sd * 0.3));
    }
  }

  /** A dragon's head from its rig: lower jaw and the fire in its throat, horns, skull, brows, eyes. */
  dragonHead(R, t, minW, die) {
    const g = this.glow, sol = this.solid, K = R.K, hc = Math.cos(R.ah), hs = Math.sin(R.ah), jaw = R.jaw, lite = R.lite;
    const hp = (fw, lf) => [R.hx + (hc * fw - hs * lf) * K, R.hy + (hs * fw + hc * lf) * K];
    const limb = (p, q2, r0, tp, col) => sol.push((p[0] + q2[0]) / 2, (p[1] + q2[1]) / 2, Math.atan2(q2[1] - p[1], q2[0] - p[0]), Math.hypot(q2[0] - p[0], q2[1] - p[1]) / 2 + r0, r0, 8.7, par(col, tp));
    const talon = (p, ang, len, wd, hook, col) => sol.push(p[0] + Math.cos(ang) * len * 0.46, p[1] + Math.sin(ang) * len * 0.46, ang, len * 0.5, wd, 8.8, par(col, hook));
    if (jaw > 0.05) { // its mouth open: the lower jaw showing ahead of the snout, fire in its throat
      limb(hp(-0.5, 0), hp(DG.skull - 0.3, 0), (0.9 + 0.16 * jaw) * K, 0.5, C.dgDark);
      const mp = hp(DG.skull - 0.55 - 0.3 * jaw, 0);
      sol.push(mp[0], mp[1], R.ah, 0.75 * jaw * K, 0.5 * jaw * K, 8.93, C.fbBody);
    }
    for (const sd of [1, -1]) { // two long horns swept back, two short ones at its cheeks
      talon(hp(-0.9, sd * 0.8), R.ah + Math.PI - sd * 0.36, 3.4 * K, 0.6 * K, 0.5 + sd * 0.2, C.dgHorn);
      if (!lite) talon(hp(-0.3, sd * 1.05), R.ah + Math.PI - sd * 1.0, 1.5 * K, 0.38 * K, 0.5 + sd * 0.15, C.dgHorn);
    }
    const tip = DG.skull - 0.55 * jaw;
    limb(hp(-0.3, 0), hp(tip - 0.5, 0), 1.12 * K, 0.5, C.dgScale); // the snout
    { const cp = hp(-0.7, 0); sol.push(cp[0], cp[1], R.ah, 1.3 * K, 1.3 * K, 3.6, par(C.dgScale, 0.1 + 0.5 * R.heat)); } // the back of its skull, scaled
    if (!lite) talon(hp(-1.3, 0), R.ah + Math.PI, 1.5 * K, 0.3 * K, 0.5, C.dgHorn); // a crest
    for (const sd of [1, -1]) {
      if (!lite) { const bp = hp(0.2, sd * 0.8); sol.push(bp[0], bp[1], R.ah + sd * 0.32, 0.7 * K, 0.26 * K, 8.93, C.dgDark); } // brow
      const ep = hp(0.42, sd * 0.62), es = Math.max(0.42 * K, minW * 0.7) * (1 + 0.5 * R.heat);
      if (!lite) sol.push(ep[0], ep[1], R.ah + sd * 0.4, 0.3 * K, 0.14 * K, 8.93, C.dgEye);
      g.push(ep[0], ep[1], 0, es, es, 1, alpha2(C.dgEye, die));
      if (!lite) { const np = hp(tip - 0.25, sd * 0.24); g.push(np[0], np[1], 0, 0.3 * K, 0.3 * K, 1, alpha2(C.fbBody, (0.35 + 0.6 * R.heat) * die)); } // nostrils
    }
  }

  /** Draw a dragon from its rig (dragonRig). die: its light fading as it is pulled back through a tear. */
  dragonBody(R, fid, t, minW, die) {
    const g = this.glow, sol = this.solid, K = R.K, lite = R.lite, n = DG.st.length, q = R.q, ph = R.ph;
    const ca = Math.cos(R.a), sa = Math.sin(R.a);
    const loc = (fw, lf) => [R.cx + (ca * fw - sa * lf) * K, R.cy + (sa * fw + ca * lf) * K];
    const talon = (px, py, ang, len, wd, hook, col) => sol.push(px + Math.cos(ang) * len * 0.46, py + Math.sin(ang) * len * 0.46, ang, len * 0.5, wd, 8.8, par(col, hook));
    const hide = (ax, ay, bx, by, r, heat) => sol.push((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), Math.hypot(bx - ax, by - ay) / 2 + r * 0.85, r, 3.6, par(C.dgScale, heat));
    g.push(R.cx, R.cy, 0, 16 * K, 16 * K, 1, alpha2(C.dgGlow, (0.1 + 0.3 * Math.min(1, K / die - 1) + 0.1 * R.heat) * die));
    this.dragonWing(R, 1); this.dragonWing(R, -1);
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.33 + ph);
    // No legs (owner, 14 Dec 2026: "i don't think it needs its front and back legs"): wings, body, neck and tail only.
    // its tail (a blade at the end) and back, from the tip forward so each stretch of hide overlaps the one behind
    if (!R.hid[n - 1]) {
      const j = n - 1, bc = -Math.cos(R.sa[j]), bs = -Math.sin(R.sa[j]), x0 = R.sx[j], y0 = R.sy[j];
      const tipP = [x0 + bc * DG.spade * K, y0 + bs * DG.spade * K];
      dgWedge(sol, tipP, [x0 - (bc * 0.5 + bs * 1.0) * K, y0 - (bs * 0.5 - bc * 1.0) * K], [x0 - (bc * 0.5 - bs * 1.0) * K, y0 - (bs * 0.5 + bc * 1.0) * K], C.dgDark, 0);
    }
    for (let j = n - 2; j >= 0; j--) {
      if (R.hid[j + 1]) continue;
      const r = DG.rad[j] * K * (j < 2 ? 1 + 0.07 * R.wu * (1 - R.wu) * 4 : 1); // its chest swells as it draws breath
      hide(R.sx[j + 1], R.sy[j + 1], R.sx[j], R.sy[j], r, j < 3 ? 0.1 + 0.08 * pulse + 0.45 * R.heat + q : 0.03 + q);
      if (!lite) { const sl = (0.5 * DG.rad[j] + 0.45) * K; talon((R.sx[j] + R.sx[j + 1]) / 2, (R.sy[j] + R.sy[j + 1]) / 2, R.sa[j + 1] + Math.PI, sl * 1.2, 0.3 * K + 0.16 * r, 0.5, C.dgRidge); } // a ridge of spines down its back
    }
    // its neck, from the chest up: the fire rises through it as it draws breath
    for (let j = 0; j < DG.nn - 1; j++) {
      const hn = R.wu > 0 && R.wu < 1 ? Math.max(0, Math.min(1, R.wu * DG.nn - j)) : R.heat, r = (1.5 - 0.17 * j) * K;
      hide(R.nx[j], R.ny[j], R.nx[j + 1], R.ny[j + 1], r, 0.08 + 0.85 * hn + q * 0.3);
      if (!lite && j > 0) talon(R.nx[j], R.ny[j], Math.atan2(R.ny[j] - R.ny[j + 1], R.nx[j] - R.nx[j + 1]), 1.2 * K, 0.42 * K, 0.5, C.dgRidge);
    }
    this.dragonHead(R, t, minW, die);
    // the fire in its chest: a slow heartbeat of light, swelling as it draws breath
    { const [hx, hy] = loc(0.5, 0); g.push(hx, hy, 0, (3 + 1.6 * R.heat) * K, (3 + 1.6 * R.heat) * K, 1, alpha2(C.dgGlow, (0.14 + 0.1 * pulse + 0.4 * R.heat) * die)); }
    const mx = R.mx, my = R.my, emb = 0.5 + 0.5 * Math.sin(t * 0.9 + ph) * Math.sin(t * 0.37 + ph);
    g.push(mx, my, 0, (0.9 + 0.5 * emb + 2 * R.jaw) * K, (0.9 + 0.5 * emb + 2 * R.jaw) * K, 1, alpha2(C.fbBody, (0.25 + 0.3 * emb + 0.45 * R.jaw) * die));
    if (R.wu > 0 && R.wu < 1 && !lite) for (let j = 0; j < 8; j++) { // sparks drawn into its jaws
      const b = R.ah + (hash01(fid, j + 700) - 0.5) * 2.4, v = (R.wu * 1.7 + hash01(fid, j + 710)) % 1, r = (1 + 8 * (1 - v)) * K, es = Math.max(0.3 * K, minW * 0.6);
      g.push(mx + Math.cos(b) * r, my + Math.sin(b) * r, 0, es, es, 1, alpha2(j % 3 ? C.fbBody : C.fbCore, v * R.wu));
    }
    if (R.flame > 0.02) { // the jet at its jaws; the fireballs fly on out of it
      const fl = R.flame;
      for (let j = 0; j < 3; j++) {
        const len = (6 + 2.5 * Math.sin(t * 2.9 + j * 2.1 + ph)) * K * fl, fa = R.ah + (j - 1) * 0.17 + 0.05 * Math.sin(t * 3.7 + j);
        g.push(mx + Math.cos(fa) * len * 0.5, my + Math.sin(fa) * len * 0.5, fa + Math.PI, len * 0.5, (1.9 - 0.35 * j) * K, 2, alpha2(j === 1 ? C.fbCore : C.fbBody, 0.85 * fl));
      }
      g.push(mx, my, 0, 3 * K, 3 * K, 1, alpha2(C.fbCore, 0.8 * fl));
      g.push(mx, my, 0, 14 * K, 14 * K, 1, alpha2(C.fbGlow, 0.3 * fl));
    }
    if (R.smoke > 0 && !lite) for (let j = 0; j < 5; j++) { // smoke curling from its jaws after a breath
      const v = Math.min(1, R.smoke * 1.2 + j * 0.06), b = R.ah + Math.PI + (hash01(fid, j + 730) - 0.5) * 1.6, r = (0.5 + 5 * v * (0.5 + hash01(fid, j + 740))) * K, sz = (1 + 2.2 * v) * K;
      g.push(mx + Math.cos(b) * r, my + Math.sin(b) * r, 0, sz, sz, 1, alpha2(C.fbSmoke, 0.3 * (1 - R.smoke) * Math.min(1, R.smoke * 6)));
    }
    if (q > 0) { // dying: the heat swelling, fire breaking out along its back
      g.push(R.cx, R.cy, 0, (9 + 12 * q) * K, (9 + 12 * q) * K, 1, alpha2(C.dgGlow, 0.3 + 0.5 * q));
      for (let j = 0; j < n; j++) {
        if (R.hid[j]) continue;
        const fl = 0.6 + 0.4 * Math.sin(t * 2.3 + j * 1.7), fa = hash01(fid, j + 520) * 6.283, len = (0.8 + 2.2 * q * fl) * K;
        g.push(R.sx[j] + Math.cos(fa) * len * 0.5, R.sy[j] + Math.sin(fa) * len * 0.5, fa + Math.PI, len * 0.5, Math.max(0.5 * K, minW * 0.5), 2, alpha2(j % 3 ? C.fbBody : C.fbCore, q * fl));
      }
    }
    if (!lite && !q) for (let j = 0; j < 5; j++) { // embers falling away behind it
      const sj = 4 + 2 * j;
      if (R.hid[sj]) continue;
      const v = (t * 0.045 + hash01(fid, j + 760)) % 1, b = R.sa[sj] + Math.PI + (hash01(fid, j + 770) - 0.5) * 2.2, r = (0.6 + 4.5 * v) * K, es = Math.max(0.24 * K, minW * 0.5);
      g.push(R.sx[sj] + Math.cos(b) * r, R.sy[sj] + Math.sin(b) * r, 0, es, es, 1, alpha2(C.fbBody, 0.8 * (1 - v) * (0.5 + 0.5 * Math.sin(t * 1.3 + j * 2.1)) * die));
    }
  }

  drawDragon(P, fid, st, t, vis, minW, f = -1) {
    const m = this._m;
    if (f < 0 || !m || !m.fighter) return;
    const F = m.fighter, piece = P.t1 - P.t0, dt = st === 2 ? t - P.t1 : 0;
    // Killed: DEATH_POP ticks of death throes (the head thrown back, wings flung wide and thrashing, its whole length writhing, fire
    // blazing in every seam of its hide and bursting from its jaws), then explosion 20 burns it down (drawDragonDeath). Pulled back
    // through a tear: it shrinks into it.
    const torn = st === 2 && F.torn && F.torn[f] === 1;
    if (st === 2 && !torn && dt >= DEATH_POP) return;
    const q = st === 2 && !torn ? dt / DEATH_POP : 0, die = torn ? Math.max(0.02, 1 - dt / 8) : 1;
    const born = st !== 2 ? Math.min(1, (t - F.tA[f]) / 10) : 1, grow = 0.3 + 0.7 * sm01(born); // it comes through its gate small, wings folded, and unfurls
    const k = Math.max(1, (12 * minW / 1.1) / (2 * HORROR_REACH)) * die * grow;
    const D = st === 2 ? 9 * (1 - Math.exp(-dt / 30)) : 0, ox = P.vx * D, oy = P.vy * D; // its remains drift on (deathFrame's own rule, so nothing jumps when the explosion takes over)
    if (!vis(P.x + P.vx * (st === 2 ? piece : t - P.t0) + ox, P.y + P.vy * (st === 2 ? piece : t - P.t0) + oy, 34 * k)) return;
    const R = this.dragonRig(m, f, t, q, k, ox, oy, DG.len * k * 1.1 < 46 * minW, sm01(born)); // under about 46 pixels long: no spines, legs, claws or sparks
    if (!R) return;
    this.dragonBody(R, fid, t, minW, die);
  }

  /** Dragons' fireballs (shot kind 12): a roiling ball of flame with a white-hot heart, tongues of fire licking back off it, a trail of flame, sparks and smoke; a flare where it leaves the jaws. */
  drawFireballs(S, t, vis, minW) {
    const g = this.glow;
    const [la, lb] = S.live(t);
    for (let q = la; q < lb; q++) {
      const i = S.liveIdx[q];
      if (S.t0[i] > t || t > S.t1[i]) continue;
      const age = t - S.t0[i], vx = S.vx[i], vy = S.vy[i], x = S.x[i] + vx * age, y = S.y[i] + vy * age;
      if (!vis(x, y, 20)) continue;
      const fade = S.hit[i] ? 1 : Math.min(1, (S.t1[i] - t) / 6);
      const a = Math.atan2(vy, vx), c = Math.cos(a), s = Math.sin(a), sp = Math.hypot(vx, vy);
      const trail = Math.min(age * sp, 12) / 2;
      if (trail > 0.3) {
        g.push(x - c * trail, y - s * trail, a, trail, Math.max(2.4, minW * 2.5), 2, alpha2(C.fbGlow, 0.55 * fade));
        g.push(x - c * trail * 1.6, y - s * trail * 1.6, a, trail, Math.max(1.5, minW * 1.6), 2, alpha2(C.fbSmoke, 0.25 * fade));
        if (minW < 0.6) for (let j = 0; j < 3; j++) { // tongues of fire licking back off it, sparks shed behind
          const w = Math.sin(t * 2.6 + i * 1.9 + j * 2.1), back = (1.2 + 1.3 * j) * Math.min(1, age), px = x - c * back - s * w * 0.9, py = y - s * back + c * w * 0.9;
          g.push(px, py, a + w * 0.5, 1.5 - 0.3 * j, Math.max(0.7 - 0.15 * j, minW), 2, alpha2(j ? C.fbBody : C.fbCore, 0.7 * fade));
          const v = (age * 0.12 + hash01(i, j + 5)) % 1, sx = x - c * trail * 2.2 * v - s * (hash01(i, j + 9) - 0.5) * 3 * v, sy = y - s * trail * 2.2 * v + c * (hash01(i, j + 9) - 0.5) * 3 * v;
          g.push(sx, sy, 0, 0.3 + minW * 0.5, 0.3 + minW * 0.5, 1, alpha2(C.fbCore, 0.8 * (1 - v) * fade));
        }
      }
      if (age < 2) { const fz = 1 - age / 2; g.push(S.x[i], S.y[i], 0, 3.5 * fz + 1, 3.5 * fz + 1, 1, alpha2(C.fbBody, 0.7 * fz)); }
      const fl = 0.8 + 0.2 * Math.sin(t * 3.7 + i * 1.3);
      g.push(x, y, 0, Math.max(3.4, minW * 3.5) * fl, Math.max(3.4, minW * 3.5) * fl, 1, alpha2(C.fbGlow, 0.7 * fade));
      g.push(x, y, 0, Math.max(1.9, minW * 2), Math.max(1.9, minW * 2), 1, alpha2(C.fbBody, fade));
      g.push(x, y, 0, Math.max(0.85, minW), Math.max(0.85, minW), 1, alpha2(C.fbCore, fade));
    }
  }

  /** Explosion 19: a fireball bursting into flame. 21: a dragon coming through (a slit of fire torn open, a ring, flames and sparks thrown out). Its death (20) is drawDragonDeath. */
  drawDragonBoom(E, i, t, vis, minW) {
    const g = this.glow, age = t - E.t[i], x = E.x[i], y = E.y[i], sz = E.s[i];
    const life = sz === 19 ? 12 : 40;
    if (age > life || !vis(x, y, 60)) return;
    const u = age / life, k = 1 - u, h = (j) => hash01(i * 37 + 11, j);
    if (sz === 19) {
      g.push(x, y, 0, 2 + 6 * u, 2 + 6 * u, 1, alpha2(C.fbGlow, 0.9 * k));
      if (u < 0.4) g.push(x, y, 0, 1.5 + 3 * u, 1.5 + 3 * u, 1, alpha2(C.fbBody, 1 - u / 0.4));
      for (let j = 0; j < 4; j++) { const b = h(j) * 6.283, r = 2 + 6 * u * (0.5 + h(j + 9)); g.push(x + Math.cos(b) * r, y + Math.sin(b) * r, 0, 0.5 + minW, 0.5 + minW, 1, alpha2(C.fbCore, k)); }
      return;
    }
    const open = Math.sin(Math.min(1, u * 1.6) * 3.1416), sa = h(0) * 3.1416;
    g.push(x, y, 0, 6 + 26 * Math.sqrt(u), 6 + 26 * Math.sqrt(u), 5, alpha2(C.dgGlow, 0.7 * k));
    g.push(x, y, 0, 18 * k + 4, 18 * k + 4, 1, alpha2(C.fbGlow, 0.7 * k * k));
    g.push(x, y, sa, 16 * open + 1, 2.6 * open + 0.3, 4, alpha2(C.fbBody, 0.9 * k)); // the slit it came through
    g.push(x, y, sa, 11 * open + 1, 1.0 * open + 0.2, 4, alpha2(C.fbCore, k));
    for (let j = 0; j < 12; j++) { // flames and sparks thrown out along it
      const along = (h(j + 20) - 0.5) * 26 * open, b = sa + 1.5708 * (j & 1 ? 1 : -1) + (h(j + 40) - 0.5) * 0.8, r = (2 + 16 * h(j + 60)) * Math.sqrt(u);
      const px = x + Math.cos(sa) * along + Math.cos(b) * r, py = y + Math.sin(sa) * along + Math.sin(b) * r;
      g.push(px, py, b + 3.1416, 1.4 * k + 0.4, 0.5 + minW * 0.5, 2, alpha2(j % 3 ? C.fbBody : C.fbCore, k));
    }
  }

  /**
   * The witch horror, sixth round (owner, 13 Dec 2026: "she comes from a dimension that imbodies pride, beauty, deadliness i like
   * the idea of her claws and how she moves and attacks but i was hoping you could improve her animations and looks and death
   * animation to look more professional"). What he'd already settled is kept: a woman, no witch's hat, a gown, no back legs (she
   * drags herself on her arms), four hooked claws a hand, no violet glow when she attacks, bursts of five strikes at five blocks.
   * Seen from above she is a dark flower with a pale figure at its heart: a gown in three tiers of satin petals with a pale hem
   * (peplum, skirt, a pointed train), a wine sash, a narrow-waisted bodice, pale lavender shoulders and arms, long black hair, a
   * diadem of pale spines swept back from her brow (not a hat: told to the owner), and arms too long for her, ending in four long
   * talons each.
   *
   * How she moves (all from the replay, nothing kept between frames, so scrubbing works):
   * - her path is a smooth curve through her recorded points (creatureAt), not straight pieces whose heading jumped every 0.3 s;
   * - her head turns first (it looks where she'll be in 0.9 ticks), then her chest, her hips, each tier of the gown and her hair
   *   later still (where she was heading up to 3.9 ticks ago), so the train and hair swing out behind her through a turn;
   * - her hands plant and stay planted in space while she hauls her body past them, then reach forward again (strides measured
   *   along the distance she has travelled, WR.stride blocks, left and right in turn), elbows bent out like a spider's legs;
   * - at a hull (ReplayModel.burstAt) she turns to face the blocks she'll strike, leans in, and for each strike the arm on its side
   *   draws back, lashes out to the block it hits (the strike's beam), rakes across it and comes back to guard, her shoulders
   *   twisting into it and her head following; the other hand stays braced.
   * witchRig() works the skeleton out, witchBody() draws it; her death (drawWitchDeath) breaks the same skeleton apart.
   */
  witchFace(m, f, t, o) {
    const F = m.fighter;
    if (!creatureAt(F, f, t, o)) return false;
    o.sp = Math.hypot(o.vx, o.vy); o.w = 0; o.k0 = 0; o.k1 = -1;
    // The way she's heading is the way she's moving. At a hull that means nothing (she is carried along by the ship she holds on to),
    // so there she turns from the way she was crawling as the burst began to face the blocks she strikes, and afterwards to the way
    // she'll crawl off. Anywhere else, if she slows to a stop (`sure` falls), she keeps the way she was last going.
    const p = this._wfb || (this._wfb = {});
    let am = o.sp > 1e-3 ? Math.atan2(o.vy, o.vx) : 0;
    const B = this._wB || (this._wB = { k0: 0, k1: 0, t0: 0, t1: 0 });
    if (m.burstAt(f, t, WR.inT, WR.outT, B)) {
      const bm = this._beamW || (this._beamW = { x0: 0, y0: 0, x1: 0, y1: 0 });
      let hx = 0, hy = 0;
      for (let k = B.k0; k <= B.k1; k++) { m.beamAt(F.atkI[k], t, bm); hx += bm.x1; hy += bm.y1; } // the blocks she strikes, where they are now (they ride their ship)
      hx /= B.k1 - B.k0 + 1; hy /= B.k1 - B.k0 + 1;
      o.w = Math.min(sm01((t - (B.t0 - WR.inT)) / (WR.inT - 1)), 1 - sm01((t - (B.t1 + 1)) / (WR.outT - 1)));
      const nb = B.k1 - B.k0 + 1, late = t > B.t1 + 1 && creatureAt(F, f, B.t1 + 1, p);
      let af = Math.atan2(hy - o.y, hx - o.x), px = o.x, py = o.y;
      if (late) { // crawling off again: she turns from the way she faced as she let go, not toward blocks now falling behind her
        hx = 0; hy = 0; px = p.x; py = p.y;
        for (let k = B.k0; k <= B.k1; k++) { m.beamAt(F.atkI[k], B.t1 + 1, bm); hx += bm.x1; hy += bm.y1; }
        af = Math.atan2(hy / nb - py, hx / nb - px);
      }
      o.room = 99; // how far ahead of her, the way she faces the hull, the nearest block she strikes is (she leans in no further)
      for (let k = B.k0; k <= B.k1; k++) { m.beamAt(F.atkI[k], late ? B.t1 + 1 : t, bm); o.room = Math.min(o.room, (bm.x1 - px) * Math.cos(af) + (bm.y1 - py) * Math.sin(af)); }
      am = creatureAt(F, f, t <= (B.t0 + B.t1) / 2 ? B.t0 - WR.inT : B.t1 + WR.outT, p) && Math.hypot(p.vx, p.vy) > 0.5 ? Math.atan2(p.vy, p.vx) : af;
      // Which way round she turns to the hull is settled by where its blocks are at her first strike (17 Dec 2026): flying in past
      // them, they could cross the line dead behind the way she came, and the shorter way round flipped mid-turn (she spun the
      // other way in one frame).
      let d = wrapA(af - am);
      if (!late && o.w < 1 && creatureAt(F, f, B.t0, p)) {
        let gx = 0, gy = 0;
        for (let k = B.k0; k <= B.k1; k++) { m.beamAt(F.atkI[k], B.t0, bm); gx += bm.x1; gy += bm.y1; }
        const d0 = wrapA(Math.atan2(gy / nb - p.y, gx / nb - p.x) - am);
        d = d0 + wrapA(d - d0);
      }
      am += d * o.w;
      o.k0 = B.k0; o.k1 = B.k1; o.bt0 = B.t0; o.bt1 = B.t1;
    } else {
      const sure = sm01((o.sp - 1.2) / 1.6); // she crawls at 4 blocks a tick; under 1.2 she isn't crawling (a ship may be carrying her)
      if (sure < 1) for (let j = 1; j <= 10; j++) if (creatureAt(F, f, t - j, p) && Math.hypot(p.vx, p.vy) > 1.5) { am += wrapA(Math.atan2(p.vy, p.vx) - am) * (1 - sure); break; }
    }
    o.a = am;
    return true;
  }

  /**
   * Her skeleton at time t (fighter f of model m), K blocks to her unit. q: her death throes, 0..1 (rearing back, arms flung wide).
   * Returns R (reused): x, y her middle; a her heading; w how far into a burst (0..1); amp how hard she's crawling; the angles of her
   * chest, hips and head (aCh, aHp, aHd) and of the three gown tiers (lag[0..2]); the points C chest, Hp hips, N neck, Hd head, and
   * for each arm (0 left, 1 right) S shoulder, El elbow, Hn hand, with hA the hand's angle, lift (0 planted … 1 mid-reach), spr how
   * wide the talons are spread, sl a slash in the air (0..1) along slA, and pl ticks since that hand was planted.
   */
  witchRig(m, f, t, q, K, ox = 0, oy = 0, lite = false) {
    const F = m.fighter, o = this._wf || (this._wf = {}), o2 = this._wf2 || (this._wf2 = {}), L = m.laser;
    const tf = Math.min(t, F.tB[f]);
    if (!this.witchFace(m, f, tf, o)) return null;
    const R = this._wR || (this._wR = { lag: [0, 0, 0], C: [0, 0], Hp: [0, 0], N: [0, 0], Hd: [0, 0], S: [[0, 0], [0, 0]], El: [[0, 0], [0, 0]], Hn: [[0, 0], [0, 0]], hA: [0, 0], lift: [0, 0], spr: [0, 0], sl: [0, 0], slA: [0, 0], pl: [9, 9], Ap: [{ r: [0, 0], k: [0, 0], t: [0, 0], hold: 0, stab: 99 }, { r: [0, 0], k: [0, 0], t: [0, 0], hold: 0, stab: 99 }] });
    const aC = o.a, w = o.w, x = o.x + ox, y = o.y + oy, sp = o.sp, k0 = o.k0, k1 = o.k1, room = k1 >= k0 ? o.room : 99, bt0 = o.bt0, bt1 = o.bt1;
    const rel = (tt, lim) => { if (!this.witchFace(m, f, tt, o2)) return 0; const d = wrapA(o2.a - aC); return d < -lim ? -lim : d > lim ? lim : d; };
    const dHd = lite ? 0 : rel(tf + 0.9, 0.8), dHp = lite ? 0 : rel(tf - 0.9, 0.9); // lite (she's tiny on screen): one stiff piece, nobody could see the rest
    R.lag[0] = aC + (lite ? 0 : rel(tf - 1.7, 1.2)); R.lag[1] = aC + (lite ? 0 : rel(tf - 2.7, 1.5)); R.lag[2] = aC + (lite ? 0 : rel(tf - 3.9, 1.8));
    R.lite = lite;
    // how fast she's crawling, evened out over a couple of ticks (a stop for one tick as she gathers herself to leap isn't a standstill)
    let spS = sp;
    if (!lite) { spS = 0; for (let j = -2; j <= 2; j++) { creatureAt(F, f, tf + j * 0.7, o2); spS += Math.hypot(o2.vx, o2.vy) * 0.2; } }
    const amp = sm01((spS - 0.5) / 1.6) * (1 - w) * (1 - q), move = sm01((spS - 0.25) / 1.0) * (1 - q);
    // Her strides are measured out along the distance she's travelled since she last let go of a hull (or since she came), starting
    // with one hand beside her and the other half-way through its reach, so she sets off from a burst with both hands near her.
    const sLast = m.strikeAt(f, tf - 1), sRef = sLast >= 0 ? creatureDist(F, f, L.t[sLast] + 1) : 0;
    const dist = creatureDist(F, f, tf), cyc = (dist - sRef) / WR.stride + 0.2, sway = Math.sin(cyc * 6.2832);
    // Her strikes round now: how hard she's jabbing, which way her shoulders twist, where she's looking; each arm's own strike.
    let jab = 0, twist = 0, lookX = 0, lookY = 0, lookW = 0;
    const act = [-1, -1], actDt = [0, 0], bm = this._beamW || (this._beamW = { x0: 0, y0: 0, x1: 0, y1: 0 });
    for (let k = k0; k <= k1; k++) {
      const bi = F.atkI[k], dt = t - L.t[bi], side = (L.wk ? L.wk[bi] : k - k0 + 1) & 1 ? 0 : 1;

      if (dt < -2.4 || dt > 2.8) continue;
      const pl = dt < 0 ? sm01((dt + 0.9) / 0.9) : Math.exp(-dt / 1.3);
      jab += pl; twist += (side ? 1 : -1) * pl;
      if (pl > lookW) { lookW = pl; m.beamAt(bi, t, bm); lookX = bm.x1; lookY = bm.y1; }
      if (act[side] < 0 || Math.abs(dt) < Math.abs(actDt[side])) { act[side] = bi; actDt[side] = dt; }
    }
    jab = Math.min(1.2, jab);
    // she leans in to the hull and jabs with each strike, but her shoulders stop 2.8 blocks short of the nearest block she strikes
    const psi = 0.13 * sway * amp, lean = Math.min(w * WR.lean + WR.jab * jab * w, Math.max(0, (room - WR.chest - WR.shF - 2.8 * K) / K)) - 1.2 * q, surge = 0.3 * Math.sin(cyc * 12.566 + 0.6) * amp;
    const shake = q > 0 ? (hash01(F.fid[f], Math.floor(t * 3) + 600) - 0.5) * 0.5 * q : 0;
    const aCh = aC + psi + 0.3 * twist * w + shake, aHp = aC + dHp - 0.6 * psi, aMid = aC + dHp * 0.5;
    const cc = Math.cos(aC), cs = Math.sin(aC), hc = Math.cos(aCh), hs = Math.sin(aCh);
    R.x = x; R.y = y; R.a = aC; R.w = w; R.amp = amp; R.q = q; R.K = K; R.aCh = aCh; R.aHp = aHp; R.cyc = cyc; R.sp = sp; R.vx = o.vx; R.vy = o.vy;
    const fw0 = (WR.chest + lean + surge) * K, n0 = 0.22 * sway * amp * K;
    const Cx = x + cc * fw0 - cs * n0, Cy = y + cs * fw0 + cc * n0;
    R.C[0] = Cx; R.C[1] = Cy;
    R.Hp[0] = Cx - Math.cos(aMid) * WR.hip * K; R.Hp[1] = Cy - Math.sin(aMid) * WR.hip * K;
    R.N[0] = Cx + hc * WR.neck * K; R.N[1] = Cy + hs * WR.neck * K;
    // her head: leads into a turn, stays level as her shoulders sway, follows the block she's striking, twitches now and then
    const fid = F.fid[f], tw = (Math.floor(t / 4 + fid) % 9) === 0 ? (hash01(fid, Math.floor(t / 4)) - 0.5) * 0.7 * (1 - w) : 0;
    let aHd = aC + dHd * 0.75 - psi * 0.3 + tw + (q > 0 ? (hash01(fid, Math.floor(t * 2) + 800) - 0.5) * 1.6 * q : 0);
    if (lookW > 0) aHd += wrapA(Math.atan2(lookY - R.N[1], lookX - R.N[0]) - aHd) * 0.55 * lookW * w;
    R.aHd = aHd;
    const headF = (WR.head - 0.35 * q) * K;
    R.Hd[0] = R.N[0] + Math.cos(aHd) * headF; R.Hd[1] = R.N[1] + Math.sin(aHd) * headF;
    // Where a hand is planted s blocks along her path: ahead and out to its side of where she was then.
    const total = creatureDist(F, f, F.tB[f]), P2 = this._wp || (this._wp = {});
    const plant = (s, sd, out) => {
      const sc = s < sRef ? sRef : s > total ? total : s, tp = creatureTimeAt(F, f, sc);
      creatureAt(F, f, tp, P2);
      const v = Math.hypot(P2.vx, P2.vy), pa = v > 0.3 ? Math.atan2(P2.vy, P2.vx) : aC, pc = Math.cos(pa), ps = Math.sin(pa);
      const fw = (WR.chest + WR.reachF) * K + (s - sc), n = sd * WR.reachN * K;
      out[0] = P2.x + ox + pc * fw - ps * n; out[1] = P2.y + oy + ps * fw + pc * n;
      return tp;
    };
    const W0 = this._w0 || (this._w0 = [0, 0]), W1 = this._w1 || (this._w1 = [0, 0]);
    for (let a = 0; a < 2; a++) {
      const sd = a ? -1 : 1, S = R.S[a], Hn = R.Hn[a], El = R.El[a];
      S[0] = Cx + (hc * WR.shF - hs * sd * WR.shW) * K; S[1] = Cy + (hs * WR.shF + hc * sd * WR.shW) * K;
      // crawling: planted, then reaching for the next hold
      const c = cyc + (a ? 0.5 : 0), n = Math.floor(c), u = c - n, s0 = sRef + (n - 0.2 - (a ? 0.5 : 0)) * WR.stride;
      const tp = plant(s0, sd, W0);
      let hx = W0[0], hy = W0[1], lift = 0;
      R.pl[a] = u < WR.stance ? tf - tp : 9;
      if (u >= WR.stance) {
        const v = (u - WR.stance) / (1 - WR.stance), e = sm01(v), out = 0.8 * K * Math.sin(Math.PI * v) * sd;
        plant(s0 + WR.stride, sd, W1);
        hx += (W1[0] - hx) * e - cs * out; hy += (W1[1] - hy) * e + cc * out; lift = Math.sin(Math.PI * v);
      }
      // standing: hands spread ahead of her
      const rx = Cx + (hc * 3.1 - hs * sd * 2.3) * K, ry = Cy + (hs * 3.1 + hc * sd * 2.3) * K;
      hx = rx + (hx - rx) * move; hy = ry + (hy - ry) * move; lift *= move;
      let spr = 0.17 + 0.16 * lift, sl = 0, slA = 0, hTurn = 0;
      if (w > 0) { // at a hull: on guard, or striking
        let gx = Cx + (hc * 3.9 - hs * sd * 1.9) * K, gy = Cy + (hs * 3.9 + hc * sd * 1.9) * K, bs = 0.24;
        const bi = act[a];
        if (bi >= 0) {
          const dt = actDt[a];
          m.beamAt(bi, t, bm);
          const Hx = bm.x1, Hy = bm.y1, kx = Cx + (hc * -0.3 - hs * sd * 3.5) * K, ky = Cy + (hs * -0.3 + hc * sd * 3.5) * K;
          const dl = Math.hypot(Hx - S[0], Hy - S[1]) || 1, rkx = sd * (Hy - S[1]) / dl, rky = -sd * (Hx - S[0]) / dl; // across the block, toward her other side
          const H1x = Hx + rkx * 1.3 * K, H1y = Hy + rky * 1.3 * K, Gx = gx, Gy = gy;
          if (dt < -0.8) { const e = sm01((dt + 2.4) / 1.6); gx = Gx + (kx - Gx) * e; gy = Gy + (ky - Gy) * e; bs = 0.24 + 0.2 * e; }
          else if (dt < 0) { const e = ((dt + 0.8) / 0.8) ** 2.2; gx = kx + (Hx - kx) * e; gy = ky + (Hy - ky) * e; bs = 0.44; sl = e; slA = Math.atan2(Hy - ky, Hx - kx); hTurn = -sd * 0.5 * e; }
          else if (dt < 0.9) { const e = 1 - (1 - dt / 0.9) ** 2; gx = Hx + (H1x - Hx) * e; gy = Hy + (H1y - Hy) * e; bs = 0.44 - 0.2 * e; sl = 1 - e; slA = Math.atan2(rky, rkx); hTurn = -sd * (0.5 + 0.5 * e); }
          else { const e = sm01((dt - 0.9) / 1.9); gx = H1x + (Gx - H1x) * e; gy = H1y + (Gy - H1y) * e; bs = 0.24; hTurn = -sd * (1 - e); }
        }
        hx += (gx - hx) * w; hy += (gy - hy) * w; lift *= 1 - w; spr += (bs - spr) * w; sl *= w; hTurn *= w;
      }
      if (q > 0) { // her death throes: arms flung out and back, raking at nothing
        const fa = aCh + sd * (1.7 + 0.5 * Math.sin(t * 2.3 + a * 2)) + (hash01(fid, Math.floor(t * 2.5) * 3 + a + 700) - 0.5) * 0.9, e = sm01(q * 1.8);
        const fx = Cx + Math.cos(fa) * 4.6 * K, fy = Cy + Math.sin(fa) * 4.6 * K;
        hx += (fx - hx) * e; hy += (fy - hy) * e; spr += (0.5 - spr) * e;
      }
      // Two bones from her shoulder to her hand, the elbow bent out to her side, seen from above: the elbow always points away from
      // her body, so with her hand ahead or behind it sticks out sideways, and with her hand straight out to the side it is raised
      // toward us and the arm looks shorter (no side to flip to, so it never jumps). A hand drawn in close to her shoulder folds the
      // arm up: the elbow goes straight out to her side whichever way the hand lies from the shoulder.
      let dx = hx - S[0], dy = hy - S[1], d = Math.hypot(dx, dy) || 1e-6;
      const dmax = (WR.L1 + WR.L2) * K * 0.985, dd = d > dmax ? dmax : d, dk = Math.max(dd, 0.8 * K);
      dx /= d; dy /= d; hx = S[0] + dx * dd; hy = S[1] + dy * dd;
      const l1 = WR.L1 * K, l2 = WR.L2 * K, aa = (l1 * l1 - l2 * l2 + dk * dk) / (2 * dk), hh = Math.sqrt(Math.max(0, l1 * l1 - aa * aa));
      const ux = -hs * sd, uy = hc * sd, ud = ux * dx + uy * dy, fold = 1 - sm01((dd - 0.8 * K) / (1.7 * K));
      El[0] = S[0] + (dx * aa + (ux - ud * dx) * hh) * (1 - fold) + ux * 0.85 * l1 * fold; El[1] = S[1] + (dy * aa + (uy - ud * dy) * hh) * (1 - fold) + uy * 0.85 * l1 * fold;
      Hn[0] = hx; Hn[1] = hy;
      // her hand points the way the forearm does, turned toward the way she faces (and across the block as she rakes it)
      const fa = Math.atan2(hy - El[1], hx - El[0]);
      R.hA[a] = fa + wrapA(aCh - fa) * (0.45 * (1 - w) * (1 - q)) + hTurn;
      R.lift[a] = lift; R.spr[a] = spr; R.sl[a] = sl; R.slA[a] = slA;
    }
    // Her two long bony appendages (owner, 13 Dec 2026: holding on to a hull with nothing "looks like she is breaking physics, could
    // she hold on to the ship with something maybe two long bony appendages"). They grow from between her shoulder blades, two bones
    // each and a hook. Crawling they lie folded back along her gown, the knees out to her sides, following her turns late. As she
    // leaps at a hull each reaches forward and stabs its hook into the block the battle says she holds on that side (ReplayModel
    // .gripAt: it rides the ship), stays there through the burst (moving to another block if that one is destroyed), and pulls
    // out and folds away as she lets go. In her death throes they are flung wide.
    const gl = this._wg || (this._wg = new Int32Array(8)), gb = this._wgb || (this._wgb = {}), lb = WR.ap * K;
    for (let a = 0; a < 2; a++) {
      const sd = a ? -1 : 1, A = R.Ap[a];
      const rx = Cx + (hc * -0.35 - hs * sd * 0.45) * K, ry = Cy + (hs * -0.35 + hc * sd * 0.45) * K;
      const fa = R.lag[1] + Math.PI - sd * (0.17 + 0.04 * Math.sin(t * 0.21 + a * 2 + fid) * (1 + amp));
      const fx = R.Hp[0] + Math.cos(fa) * 7 * K, fy = R.Hp[1] + Math.sin(fa) * 7 * K;
      let tx = fx, ty = fy;
      A.hold = 0; A.stab = 99;
      // from where its tip is to (bx, by) by share w: swung round its root, out through her own side (never through her body)
      const swing = (bx, by, w) => {
        const a0 = Math.atan2(ty - ry, tx - rx), r0 = Math.hypot(tx - rx, ty - ry), r1 = Math.hypot(bx - rx, by - ry);
        let d = wrapA(Math.atan2(by - ry, bx - rx) - a0);
        // Near the angle where the way round flips (d·sd = 0.5) the two ways are blended (15 Dec 2026: a hard flip made the tip snap
        // ~17 blocks for a frame as she reached for a hull).
        const ds = d * sd, k = ds <= 0.2 ? 0 : ds >= 0.8 ? 1 : sm01((ds - 0.2) / 0.6), r = r0 + (r1 - r0) * w;
        const an1 = a0 + d * w, an2 = a0 + (d - sd * 2 * Math.PI) * w;
        tx = rx + (Math.cos(an1) * (1 - k) + Math.cos(an2) * k) * r; ty = ry + (Math.sin(an1) * (1 - k) + Math.sin(an2) * k) * r;
      };
      const gn = m.gripsAt(f, t + 5.5, a ? 0 : 1, gl);
      if (gn > 0) {
        let end = L.t[gl[0]] + 3, from = L.t[gl[0]]; // she holds on until her burst is over
        if (m.burstAt(f, from, 8, 2, gb)) { end = gb.t1 + 1; from = gb.t0 - 8; }
        const out = (1 - sm01((t - end) / 3.5)) * (1 - q); // letting go
        if (out > 0) {
          // the first block it hooks into in this hold: a slow reach round her side, then the stab; a block it moves to because
          // the one it held was destroyed: straight there, quicker
          let first = true;
          for (let j = gn - 1; j >= 0; j--) {
            const gi = gl[j], tg = L.t[gi];
            if (tg < from) continue;
            const lead = first ? 5.5 : 1.6, e = t >= tg ? 1 : Math.max(0, 1 - (tg - t) / lead) ** 1.6; // (she raises it before she leaps)
            if (e > 0) {
              m.beamAt(gi, t, bm);
              if (first) swing(bm.x1, bm.y1, e); else { tx += (bm.x1 - tx) * e; ty += (bm.y1 - ty) * e; }
              A.hold = first ? e : 1; A.stab = t - tg;
            }
            first = false;
          }
          if (out < 1) { const cx = tx, cy = ty; tx = fx; ty = fy; swing(cx, cy, out); A.hold *= out; }
        }
      }
      if (q > 0) {
        const wa = aCh + sd * (2.3 + 0.35 * Math.sin(t * 1.9 + a * 3)), e = sm01(q * 1.8);
        swing(rx + Math.cos(wa) * 7.6 * K, ry + Math.sin(wa) * 7.6 * K, e);
      }
      let dx = tx - rx, dy = ty - ry, d = Math.hypot(dx, dy) || 1e-6;
      const dd = d > 2 * lb * 0.985 ? 2 * lb * 0.985 : d < K ? K : d;
      dx /= d; dy /= d; tx = rx + dx * dd; ty = ry + dy * dd;
      // the knee points out to her side and back, raised toward us when the tip lies that way (as her elbows do)
      const ux0 = -hs * sd * 0.8 - hc * 0.6, uy0 = hc * sd * 0.8 - hs * 0.6, ud = ux0 * dx + uy0 * dy, hh = Math.sqrt(Math.max(0, lb * lb - dd * dd / 4));
      A.r[0] = rx; A.r[1] = ry; A.t[0] = tx; A.t[1] = ty;
      A.k[0] = rx + dx * dd / 2 + (ux0 - ud * dx) * hh; A.k[1] = ry + dy * dd / 2 + (uy0 - ud * dy) * hh;
    }
    return R;
  }

  /**
   * One of her bony appendages from root (rx, ry) by its knee to its tip: two tapering bones with knobs along them, a knuckle and a
   * spur at the knee, a hook at the tip (bent toward her other side, `sd` 1 left / -1 right). z: its size (1; less as it crumbles).
   */
  witchLimb(rx, ry, kx, ky, tx, ty, sd, K, z, lite) {
    const sol = this.solid, a1 = Math.atan2(ky - ry, kx - rx), a2 = Math.atan2(ty - ky, tx - kx);
    const bone = (ax, ay, bx, by, r0, tp, col) => sol.push((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), Math.hypot(bx - ax, by - ay) / 2 + r0, r0, 8.7, par(col, tp));
    bone(rx, ry, kx, ky, 0.24 * K * z, 0.7, C.wcBone2);
    bone(kx, ky, tx, ty, 0.19 * K * z, 0.55, C.wcBone);
    if (!lite) {
      for (let j = 1; j <= 3; j++) sol.push(rx + (kx - rx) * j / 4, ry + (ky - ry) * j / 4, a1, 0.13 * K * z, 0.24 * K * z, 8.93, C.wcBone); // knobs like a spine's
      for (let j = 1; j <= 2; j++) sol.push(kx + (tx - kx) * j / 3, ky + (ty - ky) * j / 3, a2, 0.1 * K * z, 0.19 * K * z, 8.93, C.wcBone2);
      const ka = (a1 + Math.PI + a2) / 2 + (Math.abs(wrapA(a2 - a1 - Math.PI)) > 1.5708 ? 0 : Math.PI); // a spur out of the knee, away from the bend
      sol.push(kx + Math.cos(ka) * 0.4 * K * z, ky + Math.sin(ka) * 0.4 * K * z, ka, 0.42 * K * z, 0.24 * K * z, 8.8, par(C.wcBone, 0.5));
    }
    sol.push(kx, ky, 0, 0.25 * K * z, 0.25 * K * z, 8.93, C.wcBone);
    const ha = a2 - sd * 0.5, hl = 1.15 * K * z;
    sol.push(tx + Math.cos(ha) * hl * 0.42, ty + Math.sin(ha) * hl * 0.42, ha, hl * 0.5, 0.4 * K * z, 8.8, par(C.wcBone, 0.5 - sd * 0.42));
  }

  /**
   * Her gown, three tiers of satin petals fanned behind her hips, each tier following her turn later than the one above it (R.lag):
   * the fan closes as she speeds up and opens when she stops, flares as she strikes and in her death throes, and the petals ripple
   * in turn. Calls cb(bx, by, dir, len, halfWidth, colour, hem, n, tier) for each petal from the bottom up (the train 3, the skirt 2,
   * the peplum 1; within a tier from both edges in, so the middle petal lies on top): its gathered end, the way it lies, its length.
   */
  witchPetals(R, t, fid, cb) {
    const K = R.K, amp = R.amp, Hp = R.Hp, aHp = R.aHp;
    const fan = (1.0 - 0.45 * amp + 0.12 * R.w) * (1 + 0.5 * R.q), flut = (j, tier) => Math.sin(t * 0.5 - j * 0.9 + tier * 1.7 + fid) * (0.025 + 0.07 * amp + 0.05 * R.q);
    const b1 = R.lag[0] + Math.PI, b2 = R.lag[1] + Math.PI, b3 = R.lag[2] + Math.PI;
    let n = 0;
    const hx = Hp[0] + Math.cos(aHp) * 0.3 * K, hy = Hp[1] + Math.sin(aHp) * 0.3 * K;
    for (let j = 0; j < 5; j++) { // the train: the longest petals, drawn out to a point behind her
      const i = j & 1 ? 4 - (j >> 1) : j >> 1, f = (i - 2) / 2;
      cb(hx, hy, b3 + f * fan * 0.46 + flut(i, 3) * 1.3, (6.5 - 1.5 * f * f) * (1 + 0.1 * amp) * K, 0.98 * K, i & 1 ? C.wcInk2 : C.wcInk, 0.9, n++, 3);
    }
    for (let j = 0; j < 9; j++) { // the skirt
      const i = j & 1 ? 8 - (j >> 1) : j >> 1, f = (i - 4) / 4;
      cb(hx, hy, b2 + f * fan * 1.08 + flut(i, 2), (4.5 - 0.9 * f * f) * K, 0.92 * K, i & 1 ? C.wcInk : C.wcInk2, 0.5, n++, 2);
    }
    for (let j = 0; j < 7; j++) { // the peplum over her hips, a richer violet
      const i = j & 1 ? 6 - (j >> 1) : j >> 1, f = (i - 3) / 3;
      cb(hx, hy, b1 + f * fan * 1.3 + flut(i, 1) * 0.7, (2.5 - 0.4 * f * f) * K, 0.62 * K, i & 1 ? C.wcRoyal : C.wcRoyal2, 0.35, n++, 1);
    }
  }

  /**
   * Her diadem (not a hat): six pale spines standing out round her head like a crown of thorns, three a side, leaving her face clear
   * in front and her hair behind. z: its size (1; less as it crumbles).
   */
  witchCrown(x, y, a, K, z) {
    for (const sd of [-1, 1]) for (let j = 0; j < 3; j++) {
      const ba = a + sd * (0.95 + 0.52 * j), len = (0.95 - 0.12 * j) * K * z, bx = x + Math.cos(ba) * 0.3 * K, by = y + Math.sin(ba) * 0.3 * K, da = ba - sd * 0.25;
      this.solid.push(bx + Math.cos(da) * len * 0.46, by + Math.sin(da) * len * 0.46, da, len * 0.5, 0.24 * K * z, 8.8, par(C.wcCrown, 0.5 - sd * 0.16));
    }
  }

  /**
   * Her hair: one long black tail from the back of her head, bound with two pale rings, each stretch of it following her turn later
   * than the one before (her head, chest, hips, then the gown's tiers), so it whips out behind her through a turn and when she
   * strikes. z: its size (1; less as it thins away); loose: how freely it waves (1; more once she's dead).
   */
  witchTail(R, t, fid, z, loose) {
    const sol = this.solid, K = R.K, lags = [R.aHd, R.aCh, R.aCh, R.aHp, R.lag[0], R.lag[0], R.lag[1], R.lag[1], R.lag[2]];
    let px = R.Hd[0] - Math.cos(R.aHd) * 0.3 * K, py = R.Hd[1] - Math.sin(R.aHd) * 0.3 * K;
    for (let n = 0; n < 9; n++) {
      const dir = lags[n] + Math.PI + Math.sin(t * 0.3 + n * 0.7 + fid) * (0.05 + 0.1 * R.amp + 0.12 * R.q) * (0.4 + 0.25 * n) * loose;
      const len = (0.86 - 0.03 * n) * K * z, wd = (0.3 - 0.022 * n) * K * z, ex = px + Math.cos(dir) * len, ey = py + Math.sin(dir) * len;
      sol.push((px + ex) / 2, (py + ey) / 2, dir, len * 0.5 + wd, wd, 8.7, par(n & 1 ? C.wcHair2 : C.wcHair, n === 8 ? 0.15 : 0.86));
      if (n === 0 || n === 5) sol.push(px + (ex - px) * 0.9, py + (ey - py) * 0.9, dir + 1.5708, wd * 0.95, 0.075 * K * z, 8.93, C.wcCrown); // a pale ring binding it
      px = ex; py = ey;
    }
  }

  /** Draws her from her skeleton R (witchRig). die: 1, or less as she shrinks into a tear; eye: how bright her eyes burn (1 normal). */
  witchBody(R, fid, t, minW, die = 1, eye = 1) {
    const g = this.glow, sol = this.solid, h = (j) => hash01(fid, j), K = R.K, amp = R.amp, w = R.w, q = R.q;
    const limb = (ax, ay, bx, by, r0, taper, col) => sol.push((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), Math.hypot(bx - ax, by - ay) / 2 + r0, r0, 8.7, par(col, taper));
    const C0 = R.C, Hp = R.Hp, aCh = R.aCh, aHp = R.aHp, hc = Math.cos(aCh), hs = Math.sin(aCh);
    const lite = R.lite; // tiny on screen: her outline only (a battle can hold hundreds of her)
    g.push(R.x, R.y, 0, 9 * K, 9 * K, 1, alpha2(C.wcGlow, 0.06 + 0.3 * Math.min(1, K / die - 1))); // a breath of violet round her; more only when she'd be too small to see
    // black petals shed from her hem as she crawls, turning and shrinking away behind her
    if (!lite) for (let j = 0; j < 5; j++) {
      const life = 16, u = ((t + h(j + 400) * life) % life) / life, back = R.lag[2] + Math.PI + (h(j + 410) - 0.5) * 1.1, r = (5.5 + 6 * u * (0.3 + amp)) * K;
      const sz = (0.34 + 0.2 * h(j + 430)) * (1 - u) * (0.25 + 0.75 * amp) * K;
      if (sz > 0.04 * K) sol.push(Hp[0] + Math.cos(back) * r, Hp[1] + Math.sin(back) * r, back + t * 0.25 * (j & 1 ? 1 : -1) + h(j + 420) * 6, sz, sz * 0.45 * Math.abs(Math.cos(t * 0.4 + j)) + 0.03 * K, 8.6, par(j & 1 ? C.wcInk : C.wcInk2, 0.5));
    }
    this.witchPetals(R, t, fid, (bx, by, dir, len, hw, col, hem) => sol.push(bx + Math.cos(dir) * len * 0.5, by + Math.sin(dir) * len * 0.5, dir, len * 0.5, hw, 8.6, par(col, hem)));
    const b1 = R.lag[0] + Math.PI, b2 = R.lag[1] + Math.PI, b3 = R.lag[2] + Math.PI;
    // the sash's two ends, long ribbons trailing from the knot at the small of her back
    const Wx = (C0[0] + Hp[0]) / 2, Wy = (C0[1] + Hp[1]) / 2;
    if (!lite) for (const sd of [-1, 1]) {
      let px = Wx, py = Wy;
      for (let n = 0; n < 2; n++) {
        const dir = (n ? b2 : b1) + sd * (0.3 - 0.1 * n) + Math.sin(t * 0.45 + n * 1.3 + sd + fid) * (0.08 + 0.16 * amp + 0.1 * q), len = (2.3 - 0.3 * n) * K;
        sol.push(px + Math.cos(dir) * len * 0.5, py + Math.sin(dir) * len * 0.5, dir, len * 0.5, 0.2 * K, 8.6, par(n ? C.wcSash : C.wcSash2, 0));
        px += Math.cos(dir) * len * 0.8; py += Math.sin(dir) * len * 0.8;
      }
    }
    // her bodice: hips and ribs each narrowing to a small waist, the sash round it
    limb(Hp[0], Hp[1], Wx, Wy, 0.9 * K, 0.52, C.wcBodice);
    limb(C0[0] + hc * 0.1 * K, C0[1] + hs * 0.1 * K, Wx, Wy, 0.93 * K, 0.5, C.wcBodice);
    sol.push(Wx, Wy, Math.atan2(C0[1] - Hp[1], C0[0] - Hp[0]) + 1.5708, 0.56 * K, 0.17 * K, 9.4, C.wcSash);
    sol.push(Wx - (C0[0] - Hp[0]) * 0.06, Wy - (C0[1] - Hp[1]) * 0.06, aHp, 0.2 * K, 0.17 * K, 9.4, C.wcSash2); // the knot
    if (!lite) { const mx = (C0[0] + Wx) / 2, my = (C0[1] + Wy) / 2, ma = Math.atan2(C0[1] - Wy, C0[0] - Wx); // lacing down her back
      sol.push(mx, my, ma, 0.5 * K, 0.03 * K, 9.4, C.wcHair);
      for (let j = 0; j < 3; j++) { const lx = Wx + (C0[0] - Wx) * (0.3 + 0.26 * j), ly = Wy + (C0[1] - Wy) * (0.3 + 0.26 * j); sol.push(lx, ly, ma + (j & 1 ? 0.9 : -0.9), 0.16 * K, 0.028 * K, 9.4, C.wcTrim); } }
    // her two bony appendages: folded along her gown, or hooked into the hull she holds on to (sparks as each bites)
    for (let a = 0; a < 2; a++) {
      const A = R.Ap[a];
      this.witchLimb(A.r[0], A.r[1], A.k[0], A.k[1], A.t[0], A.t[1], a ? -1 : 1, K, 1, lite);
      if (A.stab >= 0 && A.stab < 3 && A.hold > 0.5) {
        const f2 = 1 - A.stab / 3, ba = Math.atan2(A.t[1] - A.k[1], A.t[0] - A.k[0]);
        g.push(A.t[0], A.t[1], 0, (0.5 + 1.2 * f2) * K, (0.5 + 1.2 * f2) * K, 1, alpha2(C.wcScratch, 0.7 * f2 * f2));
        for (let j = 0; j < 5; j++) { const b = ba + Math.PI + (h(j + 760 + a * 7) - 0.5) * 2.4, r = (0.4 + 2.6 * h(j + 770 + a * 7) * (1 - f2)) * K; g.push(A.t[0] + Math.cos(b) * r, A.t[1] + Math.sin(b) * r, b, Math.max(0.3 * K, minW * 0.6) * f2, Math.max(0.08 * K, minW * 0.4), 2, alpha2(C.wcSpark, f2)); }
      }
    }
    // her arms: bare, pale, too long for her, bent out at the elbow; a narrow hand and four talons
    for (let a = 0; a < 2; a++) {
      const sd = a ? -1 : 1, S = R.S[a], El = R.El[a], Hn = R.Hn[a], hA = R.hA[a], lift = R.lift[a], spr = R.spr[a];
      limb(S[0], S[1], El[0], El[1], 0.33 * K, 0.66, C.wcSkin2);
      limb(El[0], El[1], Hn[0], Hn[1], 0.23 * K, 0.56, C.wcSkin);
      if (!lite) { const ea = Math.atan2(El[1] - (S[1] + Hn[1]) / 2, El[0] - (S[0] + Hn[0]) / 2); sol.push(El[0] + Math.cos(ea) * 0.3 * K, El[1] + Math.sin(ea) * 0.3 * K, ea, 0.3 * K, 0.2 * K, 8.8, par(C.wcSkin, 0.5)); } // a spur of bone at the elbow
      const hl = (1 + 0.14 * lift), px = Hn[0] + Math.cos(hA) * 0.22 * K, py = Hn[1] + Math.sin(hA) * 0.22 * K;
      for (let j = 0; j < 4; j++) {
        const ca = hA + (j - 1.5) * spr * sd, fl = (0.62 + (j === 1 || j === 2 ? 0.1 : 0)) * hl * K, tl = (1.3 + (j === 1 || j === 2 ? 0.12 : 0)) * hl * K;
        const fx = px + Math.cos(ca) * fl, fy = py + Math.sin(ca) * fl;
        if (!lite) limb(px, py, fx, fy, 0.075 * K, 0.8, C.wcSkin2);
        const tc = ca - sd * 0.12;
        sol.push(fx + Math.cos(tc) * tl * 0.46, fy + Math.sin(tc) * tl * 0.46, tc, tl * 0.5, 0.34 * K, 8.8, par(C.wcTalon, 0.5 - sd * 0.36));
        if (R.sl[a] > 0.05 && !lite) { // her talons cutting the air: a pale streak behind each point, no colour
          const sa = R.slA[a], tx = fx + Math.cos(tc) * tl * 0.92, ty = fy + Math.sin(tc) * tl * 0.92, len = 1.5 * K * R.sl[a];
          g.push(tx - Math.cos(sa) * len, ty - Math.sin(sa) * len, sa, len, Math.max(0.09 * K, minW * 0.45), 2, alpha2(C.wcScratch, 0.55 * R.sl[a]));
        }
      }
      sol.push(px, py, hA, 0.3 * K, 0.2 * K, 8.93, C.wcSkin);
      if (R.pl[a] < 2.4 && amp > 0.3 && !lite) { // her talons biting into the void as the hand lands: a small pale ripple
        const u = R.pl[a] / 2.4, rr = (0.5 + 1.3 * u) * K, tx = px + Math.cos(hA) * 1.5 * K, ty = py + Math.sin(hA) * 1.5 * K;
        g.push(tx, ty, 0, rr, rr, 5, alpha2(C.wcTrim, 0.3 * (1 - u) * amp));
      }
    }
    // bare shoulders and upper back above the bodice's neckline; shoulder blades and the knobs of her spine showing
    const yx = C0[0] + hc * 0.42 * K, yy = C0[1] + hs * 0.42 * K;
    sol.push(yx, yy, aCh, 0.5 * K, 1.2 * K, 8.93, C.wcSkin);
    sol.push(C0[0] + hc * 0.0 * K, C0[1] + hs * 0.0 * K, aCh + 1.5708, 0.95 * K, 0.05 * K, 8.93, C.wcTrim); // the neckline's pale edge
    if (!lite) for (const sd of [-1, 1]) sol.push(yx - (hs * sd * 0.5) * K, yy + (hc * sd * 0.5) * K, aCh + sd * 0.45, 0.3 * K, 0.065 * K, 8.93, C.wcSkin2);
    if (!lite) for (let j = 0; j < 3; j++) sol.push(yx + hc * (0.3 - 0.26 * j) * K, yy + hs * (0.3 - 0.26 * j) * K, aCh, 0.07 * K, 0.065 * K, 8.93, C.wcSkin2);
    // neck and head: a pale face at the front of it, black hair drawn back from a widow's peak into one long tail
    const Hd = R.Hd, aHd = R.aHd, dc = Math.cos(aHd), ds = Math.sin(aHd);
    limb(yx + hc * 0.3 * K, yy + hs * 0.3 * K, Hd[0] - dc * 0.2 * K, Hd[1] - ds * 0.2 * K, 0.2 * K, 0.85, C.wcSkin2);
    if (!lite) for (const sd of [-1, 1]) { // a lock either side of her face, falling over each shoulder
      let px = Hd[0] - (dc * 0.1 + ds * sd * 0.36) * K, py = Hd[1] - (ds * 0.1 - dc * sd * 0.36) * K;
      for (let n = 0; n < 3; n++) {
        const dir = (n ? aCh : aHd) + Math.PI + sd * (0.5 - 0.12 * n) + Math.sin(t * 0.33 + n * 0.8 + sd + fid) * (0.06 + 0.1 * amp + 0.2 * q), len = (0.7 - 0.08 * n) * K;
        const ex = px + Math.cos(dir) * len, ey = py + Math.sin(dir) * len;
        sol.push((px + ex) / 2, (py + ey) / 2, dir, len * 0.62, (0.16 - 0.03 * n) * K, 9.2, C.wcHair);
        px = ex; py = ey;
      }
    }
    this.witchTail(R, t, fid, 1, 1);
    this.witchCrown(Hd[0], Hd[1], aHd, K, 1);
    sol.push(Hd[0] + dc * 0.06 * K, Hd[1] + ds * 0.06 * K, aHd, 0.64 * K, 0.45 * K, 8.93, C.wcSkin);
    sol.push(Hd[0] + dc * 0.3 * K, Hd[1] + ds * 0.3 * K, aHd, 0.36 * K, 0.36 * K, 8.93, C.wcFace);
    if (!lite) for (const sd of [-1, 1]) sol.push(Hd[0] + (dc * 0.4 - ds * sd * 0.17) * K, Hd[1] + (ds * 0.4 + dc * sd * 0.17) * K, aHd + sd * 0.5, 0.13 * K, 0.085 * K, 8.93, C.wcHair); // the hollows of her eyes
    sol.push(Hd[0] - dc * 0.2 * K, Hd[1] - ds * 0.2 * K, aHd, 0.44 * K, 0.47 * K, 8.93, C.wcHair);
    if (!lite) sol.push(Hd[0] + dc * 0.14 * K, Hd[1] + ds * 0.14 * K, aHd, 0.22 * K, 0.11 * K, 9.2, C.wcHair); // the widow's peak
    for (const sd of [-1, 1]) { // her eyes burn; they leave a thread of light when she's fast
      const ex = Hd[0] + (dc * 0.4 - ds * sd * 0.17) * K, ey = Hd[1] + (ds * 0.4 + dc * sd * 0.17) * K, es = Math.max(0.1 * K, minW * 0.6) * (1 + 1.2 * q);
      g.push(ex, ey, 0, es, es, 1, alpha2(C.wcCore, Math.min(1, die * eye)));
      g.push(ex, ey, 0, es * 2.4, es * 2.4, 1, alpha2(C.wcPink, 0.3 * die * eye));
      const tr = Math.min(1, R.sp / 3) * (1 - w);
      if (tr > 0.1) { const ta = Math.atan2(R.vy, R.vx); g.push(ex - Math.cos(ta) * 1.1 * K * tr, ey - Math.sin(ta) * 1.1 * K * tr, ta, 1.1 * K * tr, Math.max(0.06 * K, minW * 0.35), 2, alpha2(C.wcPink, 0.4 * tr * die)); }
    }
    if (q > 0) { // death throes: she is cracking like a mirror: pale lines running out over her from her heart
      for (let j = 0; j < 7; j++) {
        let px = C0[0], py = C0[1];
        const grow = Math.min(1, q * 1.6), fl = 0.6 + 0.4 * Math.sin(t * 3.1 + j);
        for (let n = 0; n < 3; n++) {
          const d = aCh + j * 0.9 + h(j + 900) * 0.6 + (h(j * 3 + n + 920) - 0.5) * 1.0, len = (0.8 + 1.5 * h(j * 3 + n + 950)) * K * grow;
          const qx = px + Math.cos(d) * len, qy = py + Math.sin(d) * len;
          g.push((px + qx) / 2, (py + qy) / 2, d, len / 2, Math.max(0.07 * K, minW * 0.4), 4, alpha2(C.wcScratch, 0.8 * q * fl));
          px = qx; py = qy;
        }
      }
    }
  }

  drawWitch(P, fid, st, t, vis, minW, f = -1) {
    const m = this._m;
    if (f < 0 || !m || !m.fighter) return;
    const piece = P.t1 - P.t0, dt = st === 2 ? t - P.t1 : 0, F = m.fighter;
    // Killed: DEATH_POP ticks of death throes (rearing back, her arms flung wide and raking at nothing, her head thrown about, her
    // gown flaring, cracks of light running over her), then explosion 23 breaks her apart. Pulled back through a tear: she shrinks into it.
    const torn = st === 2 && F.torn && F.torn[f] === 1;
    if (st === 2 && !torn && dt >= DEATH_POP) return;
    const q = st === 2 && !torn ? dt / DEATH_POP : 0, die = torn ? Math.max(0.02, 1 - dt / 8) : 1;
    const born = st !== 2 ? Math.min(1, (t - F.tA[f]) / 9) : 1, grow = 0.25 + 0.75 * sm01(born); // she steps out of her mirror: small, then her full height
    const k = Math.max(1, (12 * minW / 1.1) / (2 * HORROR_REACH)) * die * grow;
    const ox = st === 2 ? P.vx * dt * 0.3 : 0, oy = st === 2 ? P.vy * dt * 0.3 : 0;
    if (!vis(P.x + P.vx * (st === 2 ? piece : t - P.t0) + ox, P.y + P.vy * (st === 2 ? piece : t - P.t0) + oy, 20 * k)) return;
    const R = this.witchRig(m, f, t, q, k, ox, oy, 13 * k * 1.1 < 40 * minW); // under about 40 pixels from crown to train: her outline only
    if (!R) return;
    if (R.amp > 0.5 && st !== 2) for (let j = 1; j <= 2; j++) // faint after-images behind her when she's fast
      this.glow.push(R.Hp[0] - R.vx * j * 1.5, R.Hp[1] - R.vy * j * 1.5, R.a, 3.2 * k, 1.5 * k, 4, alpha2(C.wcGlow, 0.07 * R.amp / j));
    this.witchBody(R, fid, t, minW, die, 1);
  }

  /**
   * A witch horror's claw strike on the hull (beam kind 8): four gouges torn across the one block it hits, one after another as her
   * talons cross it, white-hot and cooling; a spray of sparks thrown the way the hand was going; chips of the block tumbling off.
   * Pale and orange only, no violet (owner, 11 Dec 2026: "no longer needs to glow purple when attacking").
   */
  drawClaw(m, L, i, t, vis, minW) {
    const g = this.glow, sol = this.solid, life = 8, age = t - L.t[i];
    if (age < 0 || age > life) return;
    const B = m.beamAt(i, t, this._beam || (this._beam = { x0: 0, y0: 0, x1: 0, y1: 0 }));
    const x0 = B.x0, y0 = B.y0, x1 = B.x1, y1 = B.y1;
    if (!vis(x1, y1, 20)) return;
    const u = age / life, k = 1 - u, d = Math.atan2(y1 - y0, x1 - x0), cd = Math.cos(d), sd0 = Math.sin(d);
    const side = (L.wk && L.wk[i] ? L.wk[i] & 1 : i & 1) ? 1 : -1, ra = d - side * 1.5708 + side * 0.25, rc = Math.cos(ra), rs = Math.sin(ra); // the way her talons were going: across it
    const heat = Math.max(0, 1 - age / 3), wd = Math.max(0.1, minW * 0.4);
    for (let j = 0; j < 4; j++) {
      const a2 = age - j * 0.14;
      if (a2 < 0) continue;
      const off = (j - 1.5) * 0.26, len = 0.62 * Math.min(1, a2 / 0.6) * (1 - Math.abs(j - 1.5) * 0.12), cx = x1 + cd * off + rc * (len - 0.5), cy = y1 + sd0 * off + rs * (len - 0.5);
      g.push(cx, cy, ra, len, wd * (1 + heat), 4, alpha2(mixCol(C.wcSpark, C.wcScratch, heat), heat * heat)); // gone in 3 ticks: the block under them usually is too
    }
    if (age < 1.6) { const f = 1 - age / 1.6, gl = (0.7 + 1.1 * f); g.push(x1, y1, ra, gl, wd * 1.3, 4, alpha2(C.wcScratch, f)); g.push(x1, y1, ra + 1.5708, gl * 0.55, wd, 4, alpha2(C.wcScratch, 0.8 * f)); } // the glint as they bite
    if (!L.hit[i]) return;
    for (let j = 0; j < 8; j++) { // sparks, thrown the way the hand went and falling short
      const b = ra + (hash01(i, j) - 0.5) * 1.5, v = 0.6 + 1.2 * hash01(i, j + 9), r = 0.4 + 4.2 * v * (1 - Math.exp(-age / 2.2)), sl = Math.max(0.25, minW * 0.6) * (0.6 + 1.6 * k * v);
      g.push(x1 + Math.cos(b) * r, y1 + Math.sin(b) * r, b, sl, Math.max(0.09, minW * 0.4), 2, alpha2(j % 3 ? C.wcSpark : C.wcScratch, k * k));
    }
    for (let j = 0; j < 3; j++) { // chips of the block
      const b = ra + (hash01(i, j + 30) - 0.5) * 2.2, r = 0.5 + (2 + 3 * hash01(i, j + 33)) * (1 - Math.exp(-age / 3)), sz = (0.1 + 0.08 * hash01(i, j + 36)) * k;
      if (sz > 0.02) sol.push(x1 + Math.cos(b) * r, y1 + Math.sin(b) * r, age * (0.5 + hash01(i, j + 39)) * (j & 1 ? 1 : -1), sz, sz * 0.7, 3, C.wcChip);
    }
  }

  /** Witches' hex missiles (shot kind 14): a slim dark missile wrapped in magenta light, a spiralling violet trail behind it. */
  drawHexes(S, t, vis, minW) {
    const g = this.glow, sol = this.solid;
    const [la, lb] = S.live(t);
    for (let q = la; q < lb; q++) {
      const i = S.liveIdx[q];
      if (S.t0[i] > t || t > S.t1[i]) continue;
      const age = t - S.t0[i], vx = S.vx[i], vy = S.vy[i], x = S.x[i] + vx * age, y = S.y[i] + vy * age;
      if (!vis(x, y, 20)) continue;
      const fade = S.hit[i] ? 1 : Math.min(1, (S.t1[i] - t) / 6);
      const a = Math.atan2(vy, vx), c = Math.cos(a), s = Math.sin(a), sp = Math.hypot(vx, vy);
      const trail = Math.min(age * sp, 14) / 2;
      if (trail > 0.3) {
        g.push(x - c * trail, y - s * trail, a, trail, Math.max(1.4, minW * 1.8), 2, alpha2(C.wcGlow, 0.55 * fade));
        for (let j = 1; j <= 4; j++) { // the spiral
          const f = j * 1.6, w = Math.sin(age * 1.2 - j * 1.4 + i) * 0.9;
          if (f > trail * 2) break;
          g.push(x - c * f - s * w, y - s * f + c * w, 0, Math.max(0.5, minW), Math.max(0.5, minW), 1, alpha2(C.wcPink, 0.7 * fade * (1 - j / 5)));
        }
      }
      sol.push(x, y, a, Math.max(1.1, minW * 1.5), Math.max(0.3, minW * 0.5), 9, C.wcDark);
      g.push(x + c * 0.8, y + s * 0.8, 0, Math.max(1.6, minW * 2.2), Math.max(1.6, minW * 2.2), 1, alpha2(C.wcPink, 0.8 * fade));
      g.push(x + c * 0.8, y + s * 0.8, 0, Math.max(0.6, minW), Math.max(0.6, minW), 1, alpha2(C.wcCore, fade));
    }
  }

  /** Explosion 22: a witch horror stepping out of her mirror (a slit of pale light opening and closing, shards of glass thrown from it). 24: a hex missile bursting (old replays). Her death (23) is drawWitchDeath. */
  drawWitchBoom(E, i, t, vis, minW) {
    const g = this.glow, sol = this.solid, age = t - E.t[i], x = E.x[i], y = E.y[i], sz = E.s[i];
    const life = sz === 24 ? 10 : 40;
    if (age > life || !vis(x, y, 60)) return;
    const u = age / life, k = 1 - u, h = (j) => hash01(i * 41 + 13, j);
    if (sz === 24) {
      g.push(x, y, 0, 2 + 6 * u, 2 + 6 * u, 1, alpha2(C.wcGlow, 0.9 * k));
      g.push(x, y, 0, 2 + 5 * u, 2 + 5 * u, 5, alpha2(C.wcPink, 0.8 * k));
      if (u < 0.4) g.push(x, y, 0, 1.2 + 2 * u, 1.2 + 2 * u, 1, alpha2(C.wcCore, 1 - u / 0.4));
      return;
    }
    const K = Math.max(1, (12 * minW / 1.1) / (2 * HORROR_REACH)), A = h(0) * 3.1416;
    const open = Math.sin(Math.PI * Math.min(1, age / 26)) ** 0.7, len = 9 * K * Math.min(1, age / 4) * (age > 26 ? Math.max(0, 1 - (age - 26) / 10) : 1);
    if (len > 0.1) {
      g.push(x, y, A, len, (0.5 + 2.6 * open) * K, 4, alpha2(C.wcGlow, 0.55 * (0.4 + 0.6 * open)));
      g.push(x, y, A, len * 0.92, (0.25 + 1.1 * open) * K, 4, alpha2(C.wcTrim, 0.6 * open));
      g.push(x, y, A, len, Math.max(0.12 * K, minW * 0.5), 4, alpha2(C.wcCore, 0.95));
    }
    if (age < 18) { const f = age / 18, r = (3 + 16 * Math.sqrt(f)) * K; g.push(x, y, 0, r, r, 5, alpha2(C.wcTrim, 0.35 * (1 - f))); }
    for (let j = 0; j < 12; j++) { // shards of the mirror's glass
      const b = h(j + 1) * 6.283, r = (2 + 16 * h(j + 20)) * K * (1 - Math.exp(-age / 9)), s2 = (0.3 + 0.45 * h(j + 40)) * K * k;
      const fl = Math.max(0, Math.sin(age * (0.3 + 0.4 * h(j + 60)) + h(j + 80) * 6.283)) ** 8, px = x + Math.cos(b) * r, py = y + Math.sin(b) * r;
      if (s2 > 0.03 * K) sol.push(px, py, b + age * 0.2 * (j & 1 ? 1 : -1), s2, s2 * 0.42, 8.9, par(j % 3 ? C.wcMirror : C.wcRoyal, fl));
      if (fl > 0.5) g.push(px, py, 0, s2 * 2.4, s2 * 2.4, 1, alpha2(C.wcCore, (fl - 0.5) * 1.4 * k));
    }
  }

  /**
   * Where a government horror's death (explosions 18, 20, 23; 12 Dec 2026) is at `age` ticks: the remains drift on the way she was
   * going and slow down; heading and speed from ReplayModel.matchDeaths (a made-up heading when she couldn't be matched). K: piece
   * size, bigger only when tiny on screen (as her body). at(fw, n): fw blocks ahead of where she was, n to her left.
   */
  deathFrame(E, i, age, minW) {
    const D = 9 * (1 - Math.exp(-age / 30)), ok = E.dF && E.dF[i] >= 0;
    const x = E.x[i] + (ok ? E.dVx[i] * D : 0), y = E.y[i] + (ok ? E.dVy[i] * D : 0), A = ok ? E.dA[i] : hash01(i, 999) * 6.283;
    const c = Math.cos(A), s = Math.sin(A), K = Math.max(1, (12 * minW / 1.1) / (2 * HORROR_REACH));
    return { x, y, A, K, torn: !!(E.torn && E.torn[i]), at: (fw, n) => [x + (c * fw - s * n) * K, y + (s * fw + c * n) * K] };
  }

  /** A horror pulled back through its tear (explosion 25 draws the tear): pieces of her spiralling into it and gone in 1.6 s. */
  drawSuckedIn(x, y, i, age, cols, K) {
    const life = 16;
    if (age > life) return;
    const v = age / life;
    for (let j = 0; j < 12; j++) {
      const b = hash01(i, j + 40) * 6.283 + v * 2.5, r = (3 + 8 * hash01(i, j + 60)) * (1 - v) ** 1.5 * K, z = (1 - v) * K;
      this.solid.push(x + Math.cos(b) * r, y + Math.sin(b) * r, b + 1.5708, (0.5 + 0.5 * hash01(i, j + 80)) * z, 0.25 * z, 9, cols[j % cols.length]);
    }
  }

  /**
   * Explosion 18: an Aurora horror dying (second round, owner, 14 Dec 2026: "improvements to her animations, looks and death
   * animation"). She comes apart from the very pose she died in (auroraRig at her last moment, drifting on). After her throes
   * (drawAngel): a blinding flash and a four-pointed glint; her body and robe burn away into light from the hem up; her halo breaks
   * into five golden arcs that spin away; a pillar of light (seen from above) and two rings. Her wings hold their shape a moment,
   * drifting apart, then shed every feather in a wave that runs from the shoulders out to the tips: each is thrown clear, tumbles and
   * rocks as it drifts, and burns away from its tip with a line of white-gold fire. Her sword falls from her hand turning slowly,
   * its light guttering, and bursts into splinters. Golden motes spiral out the whole time; a last star where her heart was winks
   * out. About 12 s. A death the replay can't put down to an angel horror: the lights, motes and a burst of feathers only.
   */
  drawAngelDeath(E, i, t, vis, minW) {
    const age = t - E.t[i];
    if (age > ANGEL_DEATH) return;
    const fr = this.deathFrame(E, i, age, minW), { x, y, A, K } = fr;
    if (!vis(x, y, 90 * K)) return;
    const g = this.glow, sol = this.solid, h = (j) => hash01(i * 53 + 17, j), a = age - DEATH_POP, u = age / ANGEL_DEATH, k = 1 - u;
    const mw = (v, f) => Math.max(v * K, minW * f);
    if (fr.torn) { this.drawSuckedIn(x, y, i, age, [C.anFeather, C.anTip, C.anRobe], K); return; }
    if (a < 0) { const p = age / DEATH_POP; g.push(x, y, 0, (1 + 3 * p) * K, (1 + 3 * p) * K, 1, alpha2(C.anCore, p)); return; } // the light gathering at her heart
    const endF = Math.min(1, (ANGEL_DEATH - age) / 15);
    if (a < 8) { const f = 1 - a / 8; g.push(x, y, 0, (10 + 30 * (1 - f)) * K, (10 + 30 * (1 - f)) * K, 1, alpha2(C.anWhite, f)); g.push(x, y, 0, (4 + 8 * f) * K, (4 + 8 * f) * K, 1, alpha2(C.anCore, f)); }
    if (a < 16) { // a four-pointed glint along her heading, with a fainter one across it
      const f = 1 - a / 16, gl = (10 + 30 * f) * K, w = mw(0.35, 0.8) * (0.5 + f);
      g.push(x, y, A, gl, w, 4, alpha2(C.anCore, f)); g.push(x, y, A + 1.5708, gl, w, 4, alpha2(C.anCore, f));
      g.push(x, y, A + 0.785, gl * 0.45, w * 0.7, 4, alpha2(C.anGlow, 0.8 * f)); g.push(x, y, A - 0.785, gl * 0.45, w * 0.7, 4, alpha2(C.anGlow, 0.8 * f));
    }
    g.push(x, y, 0, 9 * K * (0.6 + 0.4 * k), 9 * K * (0.6 + 0.4 * k), 1, alpha2(C.anWhite, 0.45 * k * k)); // the pillar of light, from above
    g.push(x, y, 0, 18 * K, 18 * K, 1, alpha2(C.anGlow, 0.22 * k));
    if (a < 30) { const f = a / 30, r = (6 + 40 * Math.sqrt(f)) * K; g.push(x, y, 0, r, r, 5, alpha2(C.anHalo, 0.4 * (1 - f))); }
    if (a < 70) { const f = a / 70, r = (4 + 24 * Math.sqrt(f)) * K; g.push(x, y, 0, r, r, 5, alpha2(C.anGlow, 0.3 * (1 - f))); }
    for (let j = 0; j < 40; j++) { // golden motes spiralling out
      const life = 40 + 70 * h(j + 100), b = a - 3 * h(j + 101);
      if (b < 0 || b > life) continue;
      const v = b / life, th = h(j + 102) * 6.283 + b * 0.03 * (j & 1 ? 1 : -1), r = (1.5 + 26 * h(j + 103)) * K * (1 - Math.exp(-b / 25)), ms = mw(0.3, 0.7) * (1 - v * 0.6);
      g.push(x + Math.cos(th) * r, y + Math.sin(th) * r, 0, ms, ms, 1, alpha2(j % 3 ? C.anGlow : C.anWhite, 0.9 * (1 - v) * (0.55 + 0.45 * Math.sin(b * 0.5 + j))));
    }
    { // the last star where her heart was: it beats slower and slower, then winks out in a small glint
      const life = ANGEL_DEATH - DEATH_POP - 6, f = Math.max(0, 1 - a / life), pulse = 0.7 + 0.3 * Math.sin(a * a * 0.004 + a * 0.25), r = (0.8 + 1.6 * f) * K * pulse;
      if (f > 0) { g.push(x, y, 0, r * 2.2, r * 2.2, 1, alpha2(C.anGlow, 0.5 * f)); g.push(x, y, 0, r, r, 1, alpha2(C.anCore, 0.5 + 0.5 * f)); }
      const w = a - life;
      if (w > -4 && w < 6) { const z = 1 - Math.abs(w - 1) / 5, gl = 5 * K * z; g.push(x, y, 0, gl, mw(0.12, 0.5), 4, alpha2(C.anCore, z)); g.push(x, y, 1.5708, gl, mw(0.12, 0.5), 4, alpha2(C.anCore, z)); }
    }
    // One feather set loose b ticks ago from (fx, fy), lying at `ang`: thrown out from her heart, slowing; rocking and wobbling like a
    // falling feather; burning away from its tip once it has drifted a while.
    const loose = (n, b, fx, fy, ang, hl, hw, col, sd) => {
      const burn = Math.min(1, Math.max(0, (b - 12 - 30 * h(n + 200)) / 20));
      if (burn >= 1) return;
      const od = Math.atan2(fy - y, fx - x) + (h(n + 240) - 0.5) * 0.9, dd = (2.5 + 15 * h(n + 280) ** 1.6) * K * (1 - Math.exp(-b / 20));
      const wob = Math.sin(b * 0.3 + n) * 0.8 * K * Math.min(1, b / 10), px = fx + Math.cos(od) * dd - Math.sin(od) * wob, py = fy + Math.sin(od) * dd + Math.cos(od) * wob;
      const rock = ang + Math.sin(b * 0.13 + n * 1.7) * 0.6 * Math.min(1, b / 8) + b * 0.012 * sd * (0.3 + 1.4 * h(n + 320));
      sol.push(px, py, rock, hl * endF, hw * endF, 4.1, par(col, burn));
      if (burn > 0) { // the fire at its burning edge
        const eu = (1.04 - burn * 1.2) * 2 - 1, ex = px + Math.cos(rock) * hl * eu, ey = py + Math.sin(rock) * hl * eu, es = mw(0.4, 0.5);
        g.push(ex, ey, 0, es, es, 1, alpha2(C.anCore, 0.9 * (1 - burn) * endF)); g.push(ex, ey, 0, es * 2.6, es * 2.6, 1, alpha2(C.anGlow, 0.4 * (1 - burn) * endF));
      }
    };
    const m = this._m, f = E.dF ? E.dF[i] : -1, F = m && m.fighter;
    const R = f >= 0 && F ? this.auroraRig(m, f, F.tB[f] + DEATH_POP, 1, K, x - E.x[i], y - E.y[i], false, 1) : null;
    if (!R) { // nobody to take apart: a burst of feathers from where she was
      for (let n = 0; n < 40; n++) { const b0 = h(n + 500) * 6.283, r0 = (1 + 5 * h(n + 540)) * K; loose(n, a, x + Math.cos(b0) * r0, y + Math.sin(b0) * r0, b0 + 1.2, (1 + 1.2 * h(n + 580)) * K, 0.32 * K, AU_COL[n % 3], n & 1 ? 1 : -1); }
      return;
    }
    const c = R.c, s = R.s, fe = R.fe, cloth = R.cl;
    // her robe, ribbons and hair burn away into light from their ends; her body melts into the glow
    const gone = Math.min(1, a / 14);
    if (gone < 1) {
      for (let n = 0; n < R.nc; n++) {
        const b = n * 6, kind = cloth[b + 5], dr = 2.5 * K * (1 - Math.exp(-a / 12)), ca = cloth[b + 2] + Math.sin(a * 0.3 + n) * 0.1, cx2 = cloth[b] + Math.cos(ca) * dr, cy2 = cloth[b + 1] + Math.sin(ca) * dr;
        if (kind === 0) { sol.push(cx2, cy2, ca, cloth[b + 3], cloth[b + 4], 4.3, par(C.anRobe, gone)); g.push(cx2 + Math.cos(ca) * cloth[b + 3] * (1 - 2.2 * gone), cy2 + Math.sin(ca) * cloth[b + 3] * (1 - 2.2 * gone), 0, 1.6 * K, 1.6 * K, 1, alpha2(C.anWhite, 0.5 * (1 - gone))); }
        else sol.push(cx2, cy2, ca, cloth[b + 3] * (1 - gone), cloth[b + 4] * (1 - gone), 9.2, kind === 1 ? C.anHair : C.anGold);
      }
      const z = 1 - gone, bl = Math.hypot(R.sh[0] - R.hip[0], R.sh[1] - R.hip[1]) / 2;
      sol.push((R.sh[0] + R.hip[0]) / 2, (R.sh[1] + R.hip[1]) / 2, R.a, (bl + 0.55 * K) * z, 0.84 * K * z, 9.4, C.anRobe);
      sol.push(R.head[0], R.head[1], R.a, 0.66 * K * z, 0.6 * K * z, 9.4, C.anHair);
      g.push(R.sh[0], R.sh[1], 0, 4 * K, 4 * K, 1, alpha2(C.anWhite, 0.7 * z));
    }
    { // the halo breaking into five golden arcs
      const hx0 = R.head[0], hy0 = R.head[1], Rh = 1.3 * K, flyH = 1 - Math.exp(-a / 12), fade = Math.max(0, 1 - a / 60);
      if (fade > 0) for (let j = 0; j < 5; j++) {
        const mid = A + (j + 0.5) * 1.2566 + (h(j) - 0.5) * 0.4, spin = (h(j + 5) - 0.5) * 0.12 * a, ms = mid + spin;
        const fx = hx0 + Math.cos(mid) * (Rh + (4 + 12 * h(j + 10)) * K * flyH), fy = hy0 + Math.sin(mid) * (Rh + (4 + 12 * h(j + 10)) * K * flyH);
        for (let n = -1; n <= 1; n++) {
          const th = ms + n * 0.38, px = fx + Rh * (Math.cos(th) - Math.cos(ms)), py = fy + Rh * (Math.sin(th) - Math.sin(ms));
          g.push(px, py, th + 1.5708, 0.3 * Rh, mw(0.12, 0.5), 4, alpha2(C.anHalo, 0.9 * fade));
        }
        sol.push(fx, fy, ms + 1.5708, 0.55 * Rh * fade, 0.07 * K * fade, 3, C.anGold);
      } }
    // her wings: whole for a moment, drifting apart and sagging back; then every feather comes loose, the shoulders first, the tips last
    const apart = 2.2 * K * (1 - Math.exp(-a / 22));
    for (let n = 0; n < R.nf; n++) {
      const b = n * 8, sd = fe[b + 7] > 0 ? 1 : -1, row = Math.abs(fe[b + 7]) - 1, v = fe[b + 6], rel = 4 + 26 * v + 5 * h(n + 160) + 2 * row;
      const wx = -s * sd * apart - c * apart * 0.5, wy = c * sd * apart - s * apart * 0.5; // the wing's own drift: out to its side and back
      if (a < rel) {
        const tr = Math.sin(a * 1.9 + n) * 0.05 * Math.min(1, a / 6);
        sol.push(fe[b] + wx, fe[b + 1] + wy, fe[b + 2] + tr, fe[b + 3], fe[b + 4], 4.1, par(AU_COL[fe[b + 5]], 0));
        if (rel - a < 2) g.push(fe[b] + wx, fe[b + 1] + wy, 0, fe[b + 3] * 1.3, fe[b + 3] * 1.3, 1, alpha2(C.anWhite, 0.5 * (1 - (rel - a) / 2))); // a flash as it lets go
      } else {
        const wr = 2.2 * K * (1 - Math.exp(-rel / 22));
        loose(n, a - rel, fe[b] - s * sd * wr - c * wr * 0.5, fe[b + 1] + c * sd * wr - s * wr * 0.5, fe[b + 2], fe[b + 3], fe[b + 4], AU_COL[fe[b + 5]], sd);
      }
    }
    for (let wi = 0; wi < 2; wi++) { // the light along their leading edges going out, from the shoulder outwards
      const Wg = R.w[wi], sd = wi ? -1 : 1, wx = -s * sd * apart - c * apart * 0.5, wy = c * sd * apart - s * apart * 0.5;
      for (let seg = 0; seg < 2; seg++) {
        const P0 = seg ? Wg.W : Wg.S, P1 = seg ? Wg.T : Wg.W, le = Math.max(0, 1 - a / (8 + 14 * seg));
        if (le > 0) g.push((P0[0] + P1[0]) / 2 + wx, (P0[1] + P1[1]) / 2 + wy, Math.atan2(P1[1] - P0[1], P1[0] - P0[0]), Math.hypot(P1[0] - P0[0], P1[1] - P0[1]) / 2 + 0.2 * K, mw(0.32, 0.5), 4, alpha2(C.anGlow, 0.7 * le));
      }
    }
    { // her sword: it falls from her hand, turning slowly, its light guttering; then it bursts into splinters
      const SH = 46, hd = R.arm[1].h, sdir = R.a - 1.9 + (h(60) - 0.5) * 0.6, fall = Math.min(a, SH), flyS = 1 - Math.exp(-fall / 20);
      const sx = hd[0] + Math.cos(sdir) * 7 * K * flyS, sy = hd[1] + Math.sin(sdir) * 7 * K * flyS, sa = R.ba + (h(61) > 0.5 ? 1 : -1) * 2.6 * (1 - Math.exp(-fall / 26));
      const bc = Math.cos(sa), bs = Math.sin(sa), blade = AU.blade * K, mx = sx + bc * (0.35 * K + blade / 2), my = sy + bs * (0.35 * K + blade / 2);
      if (a < SH) {
        const lit = Math.max(0, 1 - a / 40) * (0.65 + 0.35 * Math.sin(a * 1.3) * Math.sin(a * 0.37)), crack = Math.max(0, (a - SH + 10) / 10);
        g.push(mx, my, sa, blade * 0.62, mw(0.9, 1.5), 4, alpha2(C.anGlow, 0.6 * lit + 0.8 * crack));
        sol.push(sx - bc * 0.25 * K, sy - bs * 0.25 * K, sa, 0.42 * K, 0.1 * K, 3, C.anGoldD);
        sol.push(mx, my, sa, blade / 2, 0.27 * K, 4.2, par(C.anBlade, 0.15 * lit + crack));
        sol.push(sx + bc * 0.3 * K, sy + bs * 0.3 * K, sa + 1.5708, 0.72 * K, 0.13 * K, 3, C.anGold);
        g.push(mx, my, sa, blade * 0.5, mw(0.1, 0.4), 4, alpha2(C.anCore, lit));
      } else {
        const b = a - SH, f = Math.max(0, 1 - b / 34);
        if (b < 6) { const z = 1 - b / 6; g.push(mx, my, 0, (3 + 5 * (1 - z)) * K, (3 + 5 * (1 - z)) * K, 1, alpha2(C.anWhite, z)); g.push(mx, my, sa, blade * (0.6 + 0.5 * (1 - z)), mw(0.3, 0.8), 4, alpha2(C.anCore, z)); }
        if (f > 0) for (let j = 0; j < 7; j++) { // splinters of the blade, flashing as they turn; the guard spinning off
          const along = (j / 6 - 0.5) * blade, od = sa + (j & 1 ? 1.5708 : -1.5708) + (h(j + 70) - 0.5) * 1.6, dd = (1 + 5 * h(j + 80)) * K * (1 - Math.exp(-b / 12));
          const px = mx + bc * along + Math.cos(od) * dd, py = my + bs * along + Math.sin(od) * dd, fl = Math.max(0, Math.sin(b * 0.5 + j * 2.1));
          sol.push(px, py, sa + b * 0.14 * (j & 1 ? 1 : -1) * (0.5 + h(j + 90)), 0.5 * K * f, 0.16 * K * f, 8.9, par(C.anBlade, fl));
          if (fl > 0.6) g.push(px, py, 0, 0.9 * K, 0.9 * K, 1, alpha2(C.anCore, (fl - 0.6) * 2 * f));
        }
        if (f > 0) sol.push(sx + Math.cos(sdir) * 2 * K * (1 - f), sy + Math.sin(sdir) * 2 * K * (1 - f), sa + 1.5708 + b * 0.2, 0.72 * K * f, 0.13 * K * f, 3, C.anGold);
      }
    }
  }

  /**
   * Explosion 20: an Inferno horror dying (second round, owner, 14 Dec 2026: "improve the animations and looks and death of this
   * creature"). Its own fire burns it down, from the very pose it died in (dragonRig at its last moment, drifting on). After its
   * throes (drawDragon: head thrown back, wings flung wide, fire blazing in every seam): a blast at its heart, a shock ring and
   * tongues of flame; then the fire runs out from its chest along its body, up its neck and out along its wings. Where it passes
   * the hide burns off (scales flung out red-hot, cooling to black) and leaves the bones white-hot: spine, ribs, skull, horns, the
   * arms and fingers of both wings. The wing membranes burn through in holes ringed with fire, from the flanks out to the tips. The
   * skeleton hangs there glowing, cooling from white through orange and red to black, then crumbles to ash from the tail tip and
   * the wingtips inward, the skull last, its eyes guttering out. In the ribcage its heart goes on beating, a coal of light, each
   * beat slower than the one before, and goes out last in a puff of sparks. Embers drift up off it the whole time. About 13 s.
   */
  drawDragonDeath(E, i, t, vis, minW) {
    const age = t - E.t[i];
    if (age > DRAGON_DEATH) return;
    const fr = this.deathFrame(E, i, age, minW), { x, y, K } = fr;
    if (!vis(x, y, 110 * K)) return;
    const g = this.glow, sol = this.solid, h = (j) => hash01(i * 59 + 23, j), a = age - DEATH_POP;
    if (fr.torn) { this.drawSuckedIn(x, y, i, age, [C.dgScale, C.dgDark, C.dgMem], K); return; }
    if (a < 0) { const p = age / DEATH_POP; g.push(x, y, 0, (4 + 8 * p) * K, (4 + 8 * p) * K, 1, alpha2(C.fbBody, 0.5 * p)); return; }
    const m = this._m, F = m && m.fighter, f = E.dF && F ? E.dF[i] : -1;
    const lite = DG.len * K * 1.1 < 46 * minW;
    const R = f >= 0 ? this.dragonRig(m, f, F.tB[f] + DEATH_POP, 1, K, x - E.x[i], y - E.y[i], lite) : null;
    const X = R ? R.cx : x, Y = R ? R.cy : y, sq = (v) => Math.sqrt(Math.max(0, v)), cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const u = age / DRAGON_DEATH, endF = Math.min(1, (DRAGON_DEATH - age) / 12);
    // the blast at its heart
    if (a < 10) { const v = a / 10; g.push(X, Y, 0, (3 + 10 * v) * K, (3 + 10 * v) * K, 1, alpha2(C.fbCore, 1 - v)); }
    if (a < 26) { const v = a / 26; g.push(X, Y, 0, (6 + 18 * sq(v)) * K, (6 + 18 * sq(v)) * K, 1, alpha2(C.fbBody, 0.85 * (1 - v))); }
    if (a < 45) { const v = a / 45; g.push(X, Y, 0, (9 + 26 * sq(v)) * K, (9 + 26 * sq(v)) * K, 1, alpha2(C.fbGlow, 0.6 * (1 - v))); }
    g.push(X, Y, 0, (16 + 20 * sq(u)) * K, (16 + 20 * sq(u)) * K, 1, alpha2(C.dgGlow, 0.25 * (1 - u) * (1 - u)));
    if (a < 14) { const v = a / 14, r = (4 + 60 * v ** 0.6) * K; g.push(X, Y, 0, r, r, 5, alpha2(C.fbBody, 0.65 * (1 - v))); }
    if (a < 22) for (let j = 0; j < 12; j++) { // tongues of fire shooting out
      const d = h(j) * 6.283 + Math.sin(a * 0.5 + j) * 0.12, v = a / 22, len = (4 + 9 * h(j + 12)) * K * Math.sin(Math.min(1, v * 1.6) * 1.5708);
      g.push(X + Math.cos(d) * len * 0.5, Y + Math.sin(d) * len * 0.5, d + Math.PI, len * 0.5, Math.max(1.7 * K, minW) * (1 - 0.4 * v), 2, alpha2(j % 2 ? C.fbBody : C.fbGlow, 1 - v));
    }
    if (!R) { // a replay that can't say which dragon it was: fire, embers and smoke only
      for (let j = 0; j < 30; j++) { const life = 30 + 60 * h(j + 150), b = a - 10 * h(j + 151); if (b < 0 || b > life) continue; const v = b / life, d = h(j + 152) * 6.283, r = (3 + 30 * h(j + 153)) * K * (1 - Math.exp(-b / 20)), es = Math.max(0.25 * K, minW * 0.6); g.push(x + Math.cos(d) * r, y + Math.sin(d) * r, 0, es, es, 1, alpha2(C.fbBody, 0.9 * (1 - v))); }
      return;
    }
    const n = DG.st.length;
    // A part d blocks from its heart: the fire reaches it at d × 0.9 ticks, its hide is gone 9 ticks later, its bones crumble at `kk`.
    const P = this._dgp || (this._dgp = { la: 0, fl: 0, heat: 0, cr: 0, z: 0 });
    const part = (d, kk) => { P.la = a - d * 0.9; P.fl = cl(P.la / 9); P.heat = P.la < 0 ? 1 : Math.exp(-P.la / 32); P.cr = cl((a - kk) / 9); P.z = cl(P.la / 5) * (1 - P.cr); return P; };
    const kSpine = (d) => 60 + (18 - d) * 1.3, wob = (j, la) => (la > 15 ? (h(j) - 0.5) * 0.03 * (la - 15) * K : 0);
    const limb = (ax, ay, bx, by, r0, tp, col) => sol.push((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), Math.hypot(bx - ax, by - ay) / 2 + r0, r0, 8.7, par(col, tp));
    const talon = (px, py, ang, len, wd, hook, col) => sol.push(px + Math.cos(ang) * len * 0.46, py + Math.sin(ang) * len * 0.46, ang, len * 0.5, wd, 8.8, par(col, hook));
    const flare = (px, py, r, p) => { // the fire passing over a part: bright while its hide burns off, then the bone's own glow
      if (p.la > -2 && p.fl < 1) { const v = Math.sin(cl((p.la + 2) / 11) * 3.1416); g.push(px, py, 0, r * 2.8 * K * (0.4 + v), r * 2.8 * K * (0.4 + v), 1, alpha2(C.fbBody, 0.75 * v)); }
      if (p.la > 0 && p.heat > 0.12 && p.cr < 1) g.push(px, py, 0, (r * 1.5 + 0.5) * K, (r * 1.5 + 0.5) * K, 1, alpha2(p.heat > 0.6 ? C.fbBody : C.dgGlow, 0.55 * p.heat * (1 - p.cr)));
    };
    const ash = (px, py, j, kk) => { // a bone crumbling: flecks of ash drifting off, a last few sparks
      const b = a - kk;
      if (b < 0 || b > 32 || lite) return;
      const v = b / 32;
      for (let c = 0; c < 2; c++) {
        const d = h(j * 3 + c + 300) * 6.283, r = (0.4 + 3.2 * v * (0.4 + h(j * 3 + c + 301))) * K, z = (0.34 - 0.3 * v) * K;
        sol.push(px + Math.cos(d) * r, py + Math.sin(d) * r, d + b * 0.1, z, z * 0.6, 8.93, C.dgAsh);
        if (v < 0.35) g.push(px + Math.cos(d) * r * 1.6, py + Math.sin(d) * r * 1.6, 0, Math.max(0.25 * K, minW * 0.5), Math.max(0.25 * K, minW * 0.5), 1, alpha2(C.fbBody, 1 - v / 0.35));
      }
    };
    // its wings: the membrane burning through from the flanks outward, the bones left glowing
    { const D = this._dgw || (this._dgw = { burn: [0, 0, 0, 0, 0], mem: [0, 0, 0, 0, 0], bone: [0, 0, 0, 0, 0, 0], bs: [0, 0, 0, 0, 0, 0] });
      const pd = [2, 3.2, 4.6, 6, 7.4], bd = [1.5, 4, 9, 8.5, 8, 7.5], bk = [78, 72, 60, 62, 64, 66];
      for (let j = 0; j < 5; j++) { D.burn[j] = cl((a - pd[j] * 0.9) / 55); D.mem[j] = mixCol(j === 0 ? C.dgMem2 : C.dgMem, C.dgChar, cl(D.burn[j] * 1.6)); }
      for (const sd of [1, -1]) {
        const W = R.w[sd > 0 ? 0 : 1];
        for (let j = 0; j < 6; j++) { const p = part(bd[j], bk[j] + (sd > 0 ? 0 : 3)); D.bone[j] = p.la < 0 ? (j < 2 ? C.dgScale : C.dgDark) : dgHot(p.heat); D.bs[j] = p.la < 0 ? 1 : (j < 2 ? 0.55 : 0.8) * (1 - p.cr) + (1 - p.fl) * (j < 2 ? 0.45 : 0.2); }
        this.dragonWing(R, sd, D);
        for (let j = 0; j < 4; j++) { const p = part(bd[2 + j], bk[2 + j] + (sd > 0 ? 0 : 3)); flare(W.t[j][0], W.t[j][1], 0.5, p); ash((W.w[0] + W.t[j][0]) / 2, (W.w[1] + W.t[j][1]) / 2, 40 + j + (sd > 0 ? 0 : 6), bk[2 + j] + (sd > 0 ? 0 : 3)); }
        flare(W.w[0], W.w[1], 0.9, part(bd[1], bk[1])); flare(W.e[0], W.e[1], 0.9, part(bd[0], bk[0]));
        ash(W.e[0], W.e[1], 52 + (sd > 0 ? 0 : 1), bk[0] + (sd > 0 ? 0 : 3));
        if (!lite) for (let j = 0; j < 5; j++) { // the burning skin shedding sparks
          const b = a - pd[j] * 0.9;
          if (b < 2 || b > 52) continue;
          const pp = j === 0 ? W.hp : W.t[4 - j], v = (b * 0.09 + h(j + 330 + sd)) % 1, px = W.w[0] + (pp[0] - W.w[0]) * (0.4 + 0.5 * h(j + 340 + sd)), py = W.w[1] + (pp[1] - W.w[1]) * (0.4 + 0.5 * h(j + 340 + sd));
          g.push(px + (h(j + 350) - 0.5) * 4 * v * K, py + (h(j + 351 + sd) - 0.5) * 4 * v * K, 0, Math.max(0.3 * K, minW * 0.6), Math.max(0.3 * K, minW * 0.6), 1, alpha2(C.fbCore, 0.9 * (1 - v)));
          g.push(px, py, 0, 2.4 * K, 2.4 * K, 1, alpha2(C.fbGlow, 0.3 * (1 - b / 52)));
        }
      } }
    // its heart, under the ribs: a coal that goes on beating, slower each time, and goes out last
    { const hx = X + Math.cos(R.a) * 0.6 * K, hy = Y + Math.sin(R.a) * 0.6 * K, beats = [14, 24, 36, 50, 66, 84, 104];
      let pulse = 0;
      for (const b of beats) if (a >= b) pulse += Math.exp(-(a - b) / 5);
      pulse = Math.min(1, pulse);
      const live = cl((114 - a) / 6), base = 0.3 + 0.7 * cl(1 - a / 112);
      if (a > 4 && live > 0) {
        sol.push(hx, hy, R.a, (0.75 + 0.3 * pulse) * K * live, (0.62 + 0.25 * pulse) * K * live, 8.93, dgHot(0.3 + 0.7 * pulse));
        g.push(hx, hy, 0, (2.2 + 4 * pulse) * K, (2.2 + 4 * pulse) * K, 1, alpha2(C.fbBody, (0.2 + 0.65 * pulse) * base * live));
        if (pulse > 0.5) g.push(hx, hy, 0, (4 + 10 * (1 - pulse)) * K, (4 + 10 * (1 - pulse)) * K, 5, alpha2(C.dgGlow, 0.35 * (pulse - 0.5) * 2 * base)); // a ripple of light with each beat
      }
      if (a > 110) for (let j = 0; j < 9; j++) { const v = (a - 110) / 12, d = h(j + 360) * 6.283, r = (0.5 + 7 * v * (0.4 + h(j + 361))) * K, es = Math.max(0.28 * K, minW * 0.6); if (v < 1) g.push(hx + Math.cos(d) * r, hy + Math.sin(d) * r, 0, es, es, 1, alpha2(j % 3 ? C.fbBody : C.fbCore, 1 - v)); } }
    // its back and tail: hide burning off behind the fire, then a vertebra, its spine, and ribs round the chest
    for (let j = n - 1; j >= 0; j--) {
      if (R.hid[j]) continue;
      const d = DG.st[j], kk = kSpine(d), p = part(d, kk), r = DG.rad[Math.min(j, n - 2)], px = R.sx[j] + wob(j + 400, p.la), py = R.sy[j] + wob(j + 420, p.la), ta = R.sa[j];
      if (j < n - 1 && p.fl < 1 && !R.hid[j + 1]) { const rr = r * K * (1 - p.fl); sol.push((R.sx[j] + R.sx[j + 1]) / 2, (R.sy[j] + R.sy[j + 1]) / 2, Math.atan2(R.sy[j] - R.sy[j + 1], R.sx[j] - R.sx[j + 1]), Math.hypot(R.sx[j] - R.sx[j + 1], R.sy[j] - R.sy[j + 1]) / 2 + rr * 0.85, rr, 3.6, par(mixCol(C.dgScale, C.dgChar, p.fl * 0.8), 1)); }
      if (p.z > 0.03) {
        const col = dgHot(p.heat), z = p.z;
        if (j < 4 && !lite) for (const sd of [1, -1]) talon(px, py, ta + sd * (1.5708 + 0.25) + wob(j + 440, p.la) * 0.3, (r * 1.5 + 0.2) * K * z, 0.3 * K * z, 0.5 - sd * 0.34, col); // ribs, curving back
        if (j < n - 1 && !R.hid[j + 1]) { const gx = R.sx[j + 1] - R.sx[j], gy = R.sy[j + 1] - R.sy[j]; limb(px + gx * 0.08, py + gy * 0.08, px + gx * 0.8, py + gy * 0.8, (0.17 * r + 0.13) * K * z, 0.75, col); } // the backbone
        sol.push(px, py, ta + 1.5708, (r * 0.42 + 0.2) * K * z, 0.2 * K * z, 8.93, col);
        if (!lite && j < 6) talon(px, py, ta + Math.PI, (0.4 * r + 0.4) * K * z, 0.18 * K * z, 0.5, col);
      }
      flare(px, py, r, p); ash(px, py, j, kk);
      if (!lite && p.la > 0 && p.la < 60) for (const sd of [1, -1]) { // scales flung off red-hot, cooling to black
        const c = j * 2 + (sd > 0 ? 0 : 1), life = 34 + 26 * h(c + 500), v = p.la / life;
        if (v >= 1) continue;
        const dd = (1.5 + 9 * h(c + 501)) * (1 - Math.exp(-p.la / 10)) * K, ang = ta + sd * 1.5708 + (h(c + 502) - 0.5) * 1.6, hot = Math.max(0, 1 - p.la / (14 + 14 * h(c + 503))), z = (0.34 + 0.22 * h(c + 504)) * K * (1 - v * v);
        const cx2 = px + Math.cos(ang) * dd, cy2 = py + Math.sin(ang) * dd;
        sol.push(cx2, cy2, ang + p.la * 0.16 * sd, z, z * 0.62, 8.93, mixCol(C.dgDark, C.fbBody, hot));
        if (hot > 0) g.push(cx2, cy2, 0, z * 2, z * 2, 1, alpha2(C.fbBody, 0.6 * hot));
      }
    }
    // its neck and skull: the skull is the last of it to go
    for (let j = 0; j < DG.nn - 1; j++) {
      const d = DG.neck0 + j * 1.1, kk = 84 + j * 3, p = part(d, kk), px = (R.nx[j] + R.nx[j + 1]) / 2 + wob(j + 460, p.la), py = (R.ny[j] + R.ny[j + 1]) / 2 + wob(j + 470, p.la), na = Math.atan2(R.ny[j + 1] - R.ny[j], R.nx[j + 1] - R.nx[j]);
      if (p.fl < 1) { const rr = (1.5 - 0.17 * j) * K * (1 - p.fl); sol.push(px, py, na, Math.hypot(R.nx[j + 1] - R.nx[j], R.ny[j + 1] - R.ny[j]) / 2 + rr * 0.85, rr, 3.6, par(mixCol(C.dgScale, C.dgChar, p.fl * 0.8), 1)); }
      if (p.z > 0.03) { const gx = (R.nx[j + 1] - R.nx[j]) * 0.42, gy = (R.ny[j + 1] - R.ny[j]) * 0.42; limb(px - gx, py - gy, px + gx, py + gy, 0.36 * K * p.z, 0.85, dgHot(p.heat)); sol.push(px, py, na + 1.5708, 0.66 * K * p.z, 0.2 * K * p.z, 8.93, dgHot(p.heat)); }
      flare(px, py, 1.2, p); ash(px, py, 60 + j, kk);
    }
    { const p = part(8, 100), hc = Math.cos(R.ah), hs = Math.sin(R.ah), z = 1 - p.cr;
      const hp = (fw, lf) => [R.hx + (hc * fw - hs * lf) * K, R.hy + (hs * fw + hc * lf) * K];
      if (p.la < 3) this.dragonHead(R, F.tB[f] + DEATH_POP, minW, 1); // still in its hide until the fire reaches it
      else if (z > 0.03) {
        const col = dgHot(p.heat), horn = mixCol(C.dgHorn, C.dgChar, cl(a / 95) * 0.8), [jx, jy] = hp(-0.5, 0), [kx, ky] = hp(DG.skull - 0.3, 0);
        limb(jx, jy, kx, ky, 0.62 * K * z, 0.45, dgHot(p.heat * 0.8)); // its jaw, hanging open
        for (const sd of [1, -1]) { const [rx, ry] = hp(-0.75, sd * 0.62); talon(rx, ry, R.ah + Math.PI - sd * 0.36, 3.2 * K * z, 0.5 * K * z, 0.5 + sd * 0.2, horn); if (!lite) { const [qx, qy] = hp(-0.15, sd * 0.8); talon(qx, qy, R.ah + Math.PI - sd * 1.0, 1.4 * K * z, 0.34 * K * z, 0.5 + sd * 0.15, horn); } }
        const [sx, sy] = hp(-0.3, 0), [tx, ty] = hp(DG.skull - 1.0, 0);
        limb(sx, sy, tx, ty, 0.86 * K * z, 0.5, col);
        const eye = Math.max(0, 1 - a / 52) * (0.55 + 0.45 * Math.sin(a * 1.3)) * (a > 40 ? (Math.sin(a * 2.9) > -0.3 ? 1 : 0.2) : 1); // its eyes guttering out
        for (const sd of [1, -1]) {
          const [ex, ey] = hp(0.3, sd * 0.46);
          sol.push(ex, ey, R.ah + sd * 0.4, 0.3 * K * z, 0.2 * K * z, 8.93, C.dgChar); // the sockets
          if (eye > 0) g.push(ex, ey, 0, Math.max(0.5 * K, minW * 0.7), Math.max(0.5 * K, minW * 0.7), 1, alpha2(C.dgEye, eye));
        }
      }
      flare(R.hx, R.hy, 1.5, p); ash(R.hx, R.hy, 70, 100); ash(R.mx, R.my, 71, 102); }
    for (let j = 0; j < (lite ? 14 : 44); j++) { // embers drifting up off the bones and flickering
      const sj = Math.floor(h(j + 600) * n), t0 = DG.st[sj] * 0.9 + 3 + 62 * h(j + 601), life = 24 + 30 * h(j + 602), b = a - t0;
      if (b < 0 || b > life || R.hid[sj]) continue;
      const v = b / life, d = R.a + Math.PI + (h(j + 603) - 0.5) * 2.6 + Math.sin(b * 0.07 + j) * 0.5, r = (1 + 12 * h(j + 604)) * K * (1 - Math.exp(-b / 16));
      const es = Math.max(0.26 * K, minW * 0.6), fl = 0.5 + 0.5 * Math.sin(b * 0.9 + j * 2.3);
      g.push(R.sx[sj] + Math.cos(d) * r, R.sy[sj] + Math.sin(d) * r, 0, es, es, 1, alpha2(j % 4 ? C.fbBody : C.fbCore, 0.9 * (1 - v) * fl * endF));
    }
    for (let j = 0; j < 12; j++) { // smoke rolling off it and thinning
      const sj = Math.floor(h(j + 650) * n), st0 = DG.st[sj] * 0.9 + 6 + 20 * h(j + 651), b = a - st0;
      if (b < 0 || R.hid[sj]) continue;
      const v = b / (DRAGON_DEATH - DEATH_POP - st0), d = h(j + 652) * 6.283 + b * 0.004, r = (1 + 9 * h(j + 653)) * K * Math.sqrt(Math.min(1, b / 50)), sz = (2.5 + 8 * v + 2.5 * h(j + 654)) * K;
      g.push(R.sx[sj] + Math.cos(d) * r, R.sy[sj] + Math.sin(d) * r, 0, sz, sz, 1, alpha2(C.fbSmoke, 0.24 * (1 - v) * Math.min(1, b / 6)));
    }
  }

  /**
   * Explosion 23: a witch horror dying (sixth round, owner, 13 Dec 2026: "improve her… death animation to look more professional";
   * he liked the first one's lingering eyes, 12 Dec 2026, and they stay). She breaks like the mirror she came through. After her
   * throes (witchBody: rearing back, arms flung wide, cracks of light running over her) her skeleton as it was in that last moment
   * (witchRig) comes apart piece by piece, each from where it was: a pale flash and one thin ring; her body in slivers of glass that
   * tumble outward, flashing as they turn; the petals of her gown let go tier by tier and drift out like a flower shedding, turning
   * over, burning away from the tip into violet embers; her two hands hang where they were, open once more and snap shut, then
   * crumble; her hair drifts back and thins; her diadem turns slowly away, whole, the last solid thing; and her eyes stay where her
   * head was, blink once, narrow, and go out last. About 11 s. Dark and quiet, not bright.
   */
  drawWitchDeath(E, i, t, vis, minW) {
    const age = t - E.t[i];
    if (age > WITCH_DEATH) return;
    const fr = this.deathFrame(E, i, age, minW), { x, y, A, K } = fr;
    if (!vis(x, y, 90 * K)) return;
    const g = this.glow, sol = this.solid, h = (j) => hash01(i * 61 + 29, j), a = age - DEATH_POP;
    if (fr.torn) { this.drawSuckedIn(x, y, i, age, [C.wcInk2, C.wcRoyal, C.wcSkin], K); return; }
    if (a < 0) return; // her throes: drawWitch
    const m = this._m, f = E.dF ? E.dF[i] : -1;
    const R = f >= 0 && m && m.fighter ? this.witchRig(m, f, E.t[i] + DEATH_POP, 1, K, x - E.x[i], y - E.y[i]) : null;
    if (!R) { // nobody to put this death down to (it can't happen in a replay made today): a flash and shards
      if (a < 30) for (let j = 0; j < 14; j++) { const b = h(j) * 6.283, r = (2 + 14 * h(j + 20)) * K * (1 - Math.exp(-a / 9)), s2 = (0.3 + 0.4 * h(j + 40)) * K * (1 - a / 30); sol.push(x + Math.cos(b) * r, y + Math.sin(b) * r, b + a * 0.2, s2, s2 * 0.42, 8.9, par(C.wcMirror, 0)); }
      return;
    }
    const endF = Math.min(1, (WITCH_DEATH - age) / 15), fid = E.dF[i] * 7 + 3, C0 = R.C, Hp = R.Hp, Hd = R.Hd;
    const mx = (C0[0] + Hp[0]) / 2, my = (C0[1] + Hp[1]) / 2;
    const gone = (a0, d) => 1 - sm01((a - a0) / d); // 1 until a0, 0 by a0 + d
    // the break: a pale flash at her heart, one thin ring, cracks running out and gone
    if (a < 5) { const f2 = 1 - a / 5; g.push(mx, my, 0, (3 + 6 * (1 - f2)) * K, (3 + 6 * (1 - f2)) * K, 1, alpha2(C.wcCore, 0.7 * f2)); g.push(mx, my, 0, (7 + 9 * (1 - f2)) * K, (7 + 9 * (1 - f2)) * K, 1, alpha2(C.wcGlow, 0.4 * f2)); }
    if (a < 20) { const f2 = a / 20, r = (2 + 17 * Math.sqrt(f2)) * K; g.push(mx, my, 0, r, r, 5, alpha2(C.wcTrim, 0.45 * (1 - f2))); }
    if (a < 12) for (let j = 0; j < 9; j++) {
      let px = mx, py = my;
      const grow = Math.min(1, a / 2.5), al = 0.9 * (1 - a / 12);
      for (let n = 0; n < 3; n++) {
        const d = j * 0.7 + h(j) * 0.5 + (h(j * 3 + n + 20) - 0.5) * 0.9, len = (2 + 3 * h(j * 3 + n + 50)) * K * grow, qx = px + Math.cos(d) * len, qy = py + Math.sin(d) * len;
        g.push((px + qx) / 2, (py + qy) / 2, d, len / 2, Math.max(0.1 * K, minW * 0.4), 4, alpha2(C.wcScratch, al));
        px = qx; py = qy;
      }
    }
    g.push(mx, my, 0, (8 + 5 * age / WITCH_DEATH) * K, (8 + 5 * age / WITCH_DEATH) * K, 1, alpha2(C.wcGlow, 0.1 * (1 - age / WITCH_DEATH) * Math.min(1, a / 5))); // a violet dusk hanging where she was
    // the petals of her gown let go, the train first, and drift out turning over; each burns away from its tip into embers
    this.witchPetals(R, E.t[i] + DEATH_POP, fid, (bx, by, dir, len, hw, col, hem, n, tr) => {
      const hh = h(n + 100), t0 = 2 + (3 - tr) * 5 + 8 * hh, b = a - t0;
      let px = bx, py = by, d2 = dir, l2 = len, w2 = hw;
      if (b > 0) {
        const fly = (2.5 + 7 * h(n + 130) + 1.5 * tr) * K * (1 - Math.exp(-b / 30)), burn = sm01((b - 18 - 30 * h(n + 160)) / 26);
        d2 = dir + (h(n + 190) - 0.5) * 0.03 * b + Math.sin(b * 0.09 + hh * 6.283) * 0.25;
        px += Math.cos(dir) * fly; py += Math.sin(dir) * fly;
        l2 = len * (1 - burn) * endF; w2 = hw * (0.3 + 0.7 * Math.abs(Math.cos(b * 0.11 + hh * 6.283)));
        if (burn > 0 && burn < 1) { // its burning tip
          const tx = px + Math.cos(d2) * l2, ty = py + Math.sin(d2) * l2, fl = 0.6 + 0.4 * Math.sin(b * 1.7 + n);
          g.push(tx, ty, 0, Math.max(0.45 * K, minW), Math.max(0.45 * K, minW), 1, alpha2(C.wcPink, 0.6 * fl * endF));
          for (let e = 0; e < 2; e++) { const life = 14, v = ((b + e * 7 + hh * life) % life) / life, ea = d2 + Math.PI + (h(n * 2 + e + 220) - 0.5) * 2; g.push(tx + Math.cos(ea) * v * 2.2 * K, ty + Math.sin(ea) * v * 2.2 * K, 0, Math.max(0.13 * K, minW * 0.5), Math.max(0.13 * K, minW * 0.5), 1, alpha2(C.wcGlow, 0.8 * (1 - v) * endF)); }
        }
      }
      if (l2 > 0.08 * K) sol.push(px + Math.cos(d2) * l2 * 0.5, py + Math.sin(d2) * l2 * 0.5, d2, l2 * 0.5, w2, 8.6, par(col, hem));
    });
    // her hair drifts loose and thins away
    { const fadeH = gone(34, 34) * endF;
      if (fadeH > 0.02) { R.amp = 0.6; this.witchTail(R, E.t[i] + DEATH_POP + a * 0.5, fid, fadeH, 1.8); R.amp = 0; } }
    // her body, in slivers of glass
    { const src = [C0, Hp, Hd, R.S[0], R.S[1], R.El[0], R.El[1], [mx, my], R.N], cols = [C.wcSkin, C.wcMirror, C.wcBodice, C.wcFace, C.wcRoyal, C.wcMirror, C.wcSkin2];
      for (let j = 0; j < 30; j++) {
        const s0 = src[j % src.length], hh = h(j + 400), fade = gone(26 + 40 * hh, 16) * endF;
        if (fade <= 0.03) continue;
        const ox = s0[0] + (h(j + 430) - 0.5) * 1.2 * K, oy = s0[1] + (h(j + 460) - 0.5) * 1.2 * K;
        const d = Math.atan2(oy - my, ox - mx) + (h(j + 490) - 0.5) * 1.3, fly = (2.5 + 15 * h(j + 520)) * K * (1 - Math.exp(-a / (9 + 12 * hh)));
        const px = ox + Math.cos(d) * fly, py = oy + Math.sin(d) * fly, spin = hh * 6.283 + a * (0.1 + 0.28 * h(j + 550)) * (j & 1 ? 1 : -1) * (0.4 + 0.6 * Math.exp(-a / 40));
        const fl = Math.max(0, Math.sin(a * (0.22 + 0.3 * h(j + 580)) + hh * 6.283)) ** 9, s2 = (0.32 + 0.55 * h(j + 610)) * K * fade;
        sol.push(px, py, spin, s2, s2 * 0.42, 8.9, par(cols[j % cols.length], fl));
        if (fl > 0.45) { const gl = (fl - 0.45) * 1.8 * fade; g.push(px, py, spin, s2 * 2.6, Math.max(0.07 * K, minW * 0.35), 4, alpha2(C.wcCore, gl)); g.push(px, py, spin + 1.5708, s2 * 1.5, Math.max(0.07 * K, minW * 0.35), 4, alpha2(C.wcCore, 0.7 * gl)); }
      } }
    // her two bony appendages come apart at the knee and drift off, turning, the last of her bones
    { const fadeA = gone(40, 24) * endF;
      if (fadeA > 0.02) for (let a2 = 0; a2 < 2; a2++) {
        const A = R.Ap[a2], sd = a2 ? -1 : 1, da = Math.atan2(A.k[1] - C0[1], A.k[0] - C0[0]), fly = (3 + 5 * h(a2 + 880)) * K * (1 - Math.exp(-a / 26));
        const ox = Math.cos(da) * fly, oy = Math.sin(da) * fly, sp2 = a * 0.012 * sd, c2 = Math.cos(sp2), s2 = Math.sin(sp2);
        const rot = (p, cx, cy) => [cx + (p[0] - cx) * c2 - (p[1] - cy) * s2, cy + (p[0] - cx) * s2 + (p[1] - cy) * c2];
        const r1 = rot(A.r, A.k[0], A.k[1]), t1 = rot(A.t, A.k[0], A.k[1]), gap = 0.6 * K * (1 - Math.exp(-a / 10)), ta = Math.atan2(t1[1] - A.k[1], t1[0] - A.k[0]);
        this.witchLimb(r1[0] + ox, r1[1] + oy, A.k[0] + ox, A.k[1] + oy, t1[0] + ox + Math.cos(ta) * gap, t1[1] + oy + Math.sin(ta) * gap, sd, K, fadeA, false);
      } }
    // her hands: they hang where they were, open wide once more, snap shut and crumble
    { const fadeC = gone(44, 18) * endF;
      if (fadeC > 0.02) for (let a2 = 0; a2 < 2; a2++) {
        const sd = a2 ? -1 : 1, Hn = R.Hn[a2], El = R.El[a2], da = Math.atan2(Hn[1] - C0[1], Hn[0] - C0[0]), fly = 3.2 * K * (1 - Math.exp(-a / 22));
        const px = Hn[0] + Math.cos(da) * fly, py = Hn[1] + Math.sin(da) * fly, hA = R.hA[a2] + sd * 0.012 * a;
        const grasp = a < 14 ? 0.5 : a < 19 ? 0.5 + 0.18 * (a - 14) / 5 : Math.max(0.04, 0.68 - 0.64 * sm01((a - 19) / 3.5)), curl = sm01((a - 19) / 4);
        const stump = gone(4, 22);
        if (stump > 0.03) { const ba = Math.atan2(El[1] - Hn[1], El[0] - Hn[0]), bl = WR.L2 * K * stump; sol.push(px + Math.cos(ba) * bl * 0.5, py + Math.sin(ba) * bl * 0.5, ba + Math.PI, bl * 0.5 + 0.19 * K, 0.19 * K * fadeC, 8.7, par(C.wcSkin, 0.6)); }
        const hx = px + Math.cos(hA) * 0.22 * K, hy = py + Math.sin(hA) * 0.22 * K;
        for (let j = 0; j < 4; j++) {
          const ca = hA + (j - 1.5) * grasp * sd, fl2 = 0.66 * K * fadeC, tl = 1.36 * K * fadeC, fx = hx + Math.cos(ca) * fl2, fy = hy + Math.sin(ca) * fl2;
          sol.push((hx + fx) / 2, (hy + fy) / 2, ca, fl2 / 2 + 0.075 * K * fadeC, 0.075 * K * fadeC, 8.7, par(C.wcSkin2, 0.8));
          const tc = ca - sd * (0.12 + 0.9 * curl);
          sol.push(fx + Math.cos(tc) * tl * 0.46, fy + Math.sin(tc) * tl * 0.46, tc, tl * 0.5, 0.34 * K * fadeC, 8.8, par(C.wcTalon, 0.5 - sd * (0.36 + 0.14 * curl)));
        }
        sol.push(hx, hy, hA, 0.3 * K * fadeC, 0.2 * K * fadeC, 8.93, C.wcSkin);
      } }
    // her diadem, whole, turning slowly away: the last solid thing, a glint running round its points
    { const fadeD = gone(66, 22) * endF, fly = 6 * K * (1 - Math.exp(-a / 34)), da = R.aHd + 0.5, cx = Hd[0] + Math.cos(da) * fly, cy = Hd[1] + Math.sin(da) * fly, ca0 = R.aHd + a * 0.03;
      if (fadeD > 0.02) {
        this.witchCrown(cx, cy, ca0, K, fadeD);
        const gj = Math.floor(a / 7) % 6, gl = Math.sin(Math.PI * ((a / 7) % 1)) ** 3, ga = ca0 + (gj < 3 ? 1 : -1) * (0.95 + 0.52 * (gj % 3));
        g.push(cx + Math.cos(ga) * 1.1 * K * fadeD, cy + Math.sin(ga) * 1.1 * K * fadeD, 0, 0.45 * K, 0.45 * K, 1, alpha2(C.wcCore, 0.5 * gl * fadeD));
      } }
    // her eyes stay where her head was: they blink once, narrow, and go out last
    { const end = WITCH_DEATH - DEATH_POP, lid = a > 36 && a < 42 ? Math.abs(a - 39) / 3 : 1, narrow = 1 - 0.75 * sm01((a - 60) / 28);
      const out = a > end - 16 ? Math.max(0, (end - 4 - a) / 12) * (0.55 + 0.45 * Math.sin(a * 2.7)) : 1, on = lid * out;
      const dc = Math.cos(R.aHd), ds = Math.sin(R.aHd), sink = 1.2 * K * (1 - Math.exp(-a / 40));
      if (on > 0.01) for (const sd of [-1, 1]) {
        const ex = Hd[0] + (dc * (0.4 - sink / K) - ds * sd * 0.34) * K, ey = Hd[1] + (ds * (0.4 - sink / K) + dc * sd * 0.34) * K, es = Math.max(0.17 * K, minW * 0.7);
        g.push(ex, ey, R.aHd + 1.5708 + sd * 0.35, es * 1.15, es * (0.3 + 0.7 * narrow * lid), 4, alpha2(C.wcCore, on)); // a slanted slit
        g.push(ex, ey, 0, es * narrow * lid, es * narrow * lid, 1, alpha2(C.wcCore, on));
        g.push(ex, ey, 0, es * 3.2, es * 3.2, 1, alpha2(C.wcPink, 0.4 * on * (0.4 + 0.6 * narrow)));
      }
      if (a > end - 5 && a < end - 1) { const f2 = 1 - Math.abs(a - (end - 3)) / 2; g.push(Hd[0] + dc * (0.36 * K - sink), Hd[1] + ds * (0.36 * K - sink), 0, 0.5 * K, 0.5 * K, 1, alpha2(C.wcCore, 0.5 * f2)); } }
  }

  /**
   * Explosion 25 (11 Dec 2026, horrors second round): a summoned horror torn back where it came from because its ship's summoning unit
   * broke. A white-violet tear opens where it was and snaps shut over 2 s, streaks of light drawn into it.
   */
  drawTornBack(E, i, t, vis, minW) {
    const g = this.glow, age = t - E.t[i], x = E.x[i], y = E.y[i], life = 20;
    if (age > life || !vis(x, y, 30)) return;
    const u = age / life, k = 1 - u, open = u < 0.25 ? u / 0.25 : 1 - (u - 0.25) / 0.75, a = hash01(i, 1) * 6.283;
    g.push(x, y, a, 9 * open + 0.5, Math.max(0.6, minW) * (0.5 + 1.5 * open), 4, alpha2(C.wcCore, 0.95 * k));
    g.push(x, y, a, 11 * open + 1, Math.max(2.4, minW * 3) * open, 4, alpha2(C.wcGlow, 0.6 * k));
    for (let j = 0; j < 10; j++) { // light pulled in from round it
      const b = hash01(i, j + 3) * 6.283, r = (4 + 18 * hash01(i, j + 20)) * (1 - u) ** 1.5;
      g.push(x + Math.cos(b) * r, y + Math.sin(b) * r, b, 1.4 * k, Math.max(0.25, minW * 0.6), 4, alpha2(C.anWhite, 0.8 * k));
    }
    if (age > 18) g.push(x, y, 0, 6, 6, 1, alpha2(C.wcCore, (20 - age) / 2));
  }

  /** A horror's claws (beam kind 5): a writhing green tentacle (old replays) lashing out to where it strikes, a burst there. */
  drawLash(m, L, i, t, vis, minW) {
    const g = this.glow, life = 7, age = t - L.t[i];
    if (age < 0 || age > life) return;
    const B = m.beamAt(i, t, this._beam || (this._beam = { x0: 0, y0: 0, x1: 0, y1: 0 }));
    const x0 = B.x0, y0 = B.y0, x1 = B.x1, y1 = B.y1;
    if (!vis((x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2 + 20)) return;
    const u = age / life, reach = Math.min(1, age / 2), k = 1 - u;
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    let px = x0, py = y0;
    for (let n = 1; n <= 6; n++) {
      const f = (n / 6) * reach, w = Math.sin(f * Math.PI) * Math.sin(i * 1.3 + f * 7 + age * 0.6) * len * 0.18;
      const qx = x0 + dx * f + nx * w, qy = y0 + dy * f + ny * w;
      const sl = Math.hypot(qx - px, qy - py) / 2 + 0.2, sa = Math.atan2(qy - py, qx - px);
      g.push((px + qx) / 2, (py + qy) / 2, sa, sl, Math.max(1.6, minW * 2) * (1.3 - f * 0.6), 4, alpha2(C.hrAura, 0.4 * k));
      g.push((px + qx) / 2, (py + qy) / 2, sa, sl, Math.max(0.6, minW) * (1.2 - f * 0.6), 4, alpha2(C.hrTent, 0.95 * k));
      px = qx; py = qy;
    }
    if (reach >= 1 && L.hit[i]) {
      const r = 2.5 + 5 * u;
      g.push(x1, y1, 0, r * 1.6, r * 1.6, 1, alpha2(C.hrAura, 0.8 * k));
      g.push(x1, y1, 0, r * 0.6, r * 0.6, 1, alpha2(C.hrTip, k));
    }
  }

  /** Explosion 14: a horror dying (green burst, flung tentacle streaks). 15: a horror coming through (a green tear opening). 16: a horror pod bursting. */
  drawHorrorBoom(E, i, t, vis, minW) {
    const g = this.glow, age = t - E.t[i], x = E.x[i], y = E.y[i], sz = E.s[i];
    const life = sz === 15 ? 25 : sz === 16 ? 30 : HORROR_BOOM;
    if (age > life || !vis(x, y, 80)) return;
    const u = age / life, k = 1 - u;
    if (sz === 14) { // a horror dying (fourth round): it bloats, then bursts into flesh, severed tentacles, ichor and green mist
      const a = age - HORROR_POP, h = (j) => hash01(i, j), sol = this.solid;
      if (a < 0) { // swelling: light building up inside it
        const f = age / HORROR_POP;
        g.push(x, y, 0, 6 + 10 * f, 6 + 10 * f, 1, alpha2(C.hrAura, 0.6 * f));
        g.push(x, y, 0, 1 + 3 * f, 1 + 3 * f, 1, alpha2(C.hrCore, f));
        return;
      }
      const u = a / (HORROR_BOOM - HORROR_POP), k = 1 - u;
      if (a < 7) { // the flash as it splits open
        const f = 1 - a / 7;
        g.push(x, y, 0, 4 + 10 * f, 4 + 10 * f, 1, alpha2(C.hrCore, 0.75 * f));
        g.push(x, y, 0, 12 + 20 * f, 12 + 20 * f, 1, alpha2(C.rfGlow, 0.45 * f));
      }
      if (a < 20) { const f = 1 - a / 20; g.push(x, y, 0.6 + h(1), 2 + 5 * f, 14 * f + 3, 1, alpha2(C.rfCore, 0.8 * f)); } // the tear it came through, closing
      g.push(x, y, 0, 9 + 16 * Math.sqrt(u), 9 + 16 * Math.sqrt(u), 1, alpha2(C.hrAura, 0.45 * k * k));
      for (let j = 0; j < 9; j++) { // green mist drifting out and thinning
        const ang = h(j) * 6.283, d = (5 + 20 * h(j + 20)) * Math.sqrt(u), s = 5 + 9 * u + 3 * h(j + 40);
        g.push(x + Math.cos(ang) * d, y + Math.sin(ang) * d, 0, s, s, 1, alpha2(C.hrMist, 0.3 * k));
      }
      const fly = 1 - Math.exp(-a / 10); // pieces fly out fast and slow down
      for (let j = 0; j < 12; j++) { // lumps of flesh tumbling away, shrinking, dripping
        const ang = h(j + 60) * 6.283, D = 14 + 34 * h(j + 80), d = D * fly, sz0 = 0.6 + 1.3 * h(j + 100), s = sz0 * Math.sqrt(Math.max(0, 1 - u * 1.2));
        if (s < 0.08) continue;
        const cx = x + Math.cos(ang) * d, cy = y + Math.sin(ang) * d, spin = (h(j + 120) - 0.5) * 0.4 * a;
        const b = ang + spin, c = Math.cos(b), sn = Math.sin(b); // a ragged chunk: a lump with a torn, darker piece hanging off it
        sol.push(cx, cy, b, s * 1.2, s, 6, j % 3 ? C.hrFlesh : C.hrBody);
        sol.push(cx - c * s * 0.8 + sn * s * 0.4, cy - sn * s * 0.8 - c * s * 0.4, b + 0.9, s * 0.7, s * 0.5, 6, C.hrDark);
        for (let q = 1; q <= 3; q++) { // drips of ichor falling behind it
          const dd = s * (1 + q * 1.1) + q * 1.5 * fly;
          g.push(cx - Math.cos(ang) * dd, cy - Math.sin(ang) * dd, 0, 0.5 * (1.2 - q * 0.25), 0.5 * (1.2 - q * 0.25), 1, alpha2(C.hrIchor, 0.7 * k * (1 - q * 0.25)));
        }
      }
      for (let j = 0; j < 5; j++) { // severed tentacles spinning off, curling as they go
        const ang = h(j + 140) * 6.283, D = 16 + 26 * h(j + 150), d = D * fly, fade = Math.max(0, 1 - u * 1.4);
        if (fade <= 0) continue;
        let px = x + Math.cos(ang) * d, py = y + Math.sin(ang) * d, dir = ang + (h(j + 160) - 0.5) * 6 + a * 0.15 * (j % 2 ? 1 : -1);
        for (let n = 0; n < 4; n++) {
          const len = (0.9 - n * 0.15) * fade, w = (0.55 - n * 0.1) * fade;
          dir += (0.5 + 0.4 * u) * (j % 2 ? 1 : -1);
          const qx = px + Math.cos(dir) * len, qy = py + Math.sin(dir) * len;
          sol.push((px + qx) / 2, (py + qy) / 2, dir, len / 2 + w * 0.7, w, 8, C.hrTentS);
          px = qx; py = qy;
        }
      }
      for (let j = 0; j < 22; j++) { // drops of glowing ichor flung far
        const ang = h(j + 200) * 6.283, d = (20 + 55 * h(j + 230)) * fly, s = 0.4 + 0.6 * h(j + 260);
        g.push(x + Math.cos(ang) * d, y + Math.sin(ang) * d, 0, s * 1.6, s * 1.6, 1, alpha2(C.hrIchor, 0.8 * k));
      }
      for (let j = 0; j < 3; j++) { // a few eyes still glowing as they fly, then going out
        const ang = h(j + 300) * 6.283, d = (10 + 20 * h(j + 310)) * fly, on = Math.max(0, 1 - u * 2.5);
        g.push(x + Math.cos(ang) * d, y + Math.sin(ang) * d, 0, 0.8, 0.8, 1, alpha2(C.hrEye, on));
      }
      return;
    }
    if (sz === 15) { // a slit of light that opens, flares and closes, motes drawn in
      const open = Math.sin(Math.min(1, u * 1.4) * Math.PI);
      g.push(x, y, 0.6, 3 + 5 * open, 16 + 10 * open, 1, alpha2(C.rfGlow, 0.7 * open));
      g.push(x, y, 0.6, 1 + 1.5 * open, 12 * open + 2, 1, alpha2(C.rfCore, open));
      g.push(x, y, 0, 18 * open + 4, 18 * open + 4, 1, alpha2(C.hrAura, 0.5 * open));
      for (let j = 0; j < 8; j++) { const ang = j * 0.785 + u * 3, d = 22 * (1 - u); g.push(x + Math.cos(ang) * d, y + Math.sin(ang) * d, 0, 0.9, 0.9, 1, alpha2(C.rfCore, open)); }
      return;
    }
    // 16: a pod bursting: a green flash and shock
    const R = 10 + 50 * Math.sqrt(u);
    g.push(x, y, 0, R, R, 1, alpha2(C.rfGlow, 0.7 * k));
    g.push(x, y, 0, R * 0.7, R * 0.7, 1, alpha2(C.hrAura, 0.6 * k));
    if (u < 0.3) g.push(x, y, 0, 16 * (1 - u / 0.3) + 4, 16 * (1 - u / 0.3) + 4, 1, alpha2(C.rfCore, 1 - u / 0.3));
  }

  /**
   * A shot-down fighter (rework, Nov 2026, owner: they should look cool as they die): it breaks in
   * two and the pieces tumble on along its last heading, slowing, spinning apart, on fire, trailing
   * smoke, and burn out over FIGHTER_DEATH ticks (1.2 s). A pure function
   * of time, like everything else drawn.
   */
  drawFighterDeath(P, f0, fid, team, t, vis, minW) { // P = its last piece (fighterAt), fid = its shot index
    const g = this.glow, sol = this.solid, dt = t - P.t1, f = dt / FIGHTER_DEATH;
    const vx = P.vx, vy = P.vy, piece = P.t1 - P.t0;
    // Where it was hit, then drifting on with its speed bleeding away (distance = v·(1-e^-kt)/k).
    const k = 0.25, drift = (1 - Math.exp(-k * dt)) / k;
    const x0 = P.x + vx * (piece + drift), y0 = P.y + vy * (piece + drift);
    if (!vis(x0, y0, 12)) return;
    const a0 = Math.atan2(vy, vx), size = Math.max(1.9, minW / 0.35);
    const spin = (fid & 1 ? 1 : -1) * (0.5 + (fid % 7) * 0.08); // rad per tick, each wreck its own
    const fade = 1 - f, hot = Math.max(0, 1 - f * 2.5);
    for (const side of [-1, 1]) { // two halves flying apart
      const sep = (0.4 + dt * 0.3) * size * 0.5, px = x0 - Math.sin(a0) * side * sep, py = y0 + Math.cos(a0) * side * sep;
      const ang = a0 + spin * dt * side;
      sol.push(px, py, ang, 0.55 * size, 0.17 * size, 0, fadeCol(C.fBody, 0.35 + 0.65 * fade));
      sol.push(px - Math.cos(ang) * 0.3 * size, py - Math.sin(ang) * 0.3 * size, ang + side * 1.05, 0.4 * size, 0.13 * size, 0, fadeCol(C.mTip[team], 0.3 + 0.7 * fade));
      // flames licking off each half, flickering
      const fl = 0.6 + 0.4 * Math.sin(dt * 2.3 + side * 1.7 + fid);
      g.push(px, py, 0, (1 + 1.4 * hot) * size * fl, (1 + 1.4 * hot) * size * fl, 1, alpha2(C.mFlame, fade));
      g.push(px, py, 0, 2.2 * size * fl, 2.2 * size * fl, 1, alpha2(C.mGlow[team], 0.35 * fade)); // and a wider glow round it
      // smoke trail back along its path
      const tl = Math.min(drift, 14) * Math.hypot(vx, vy) * 0.08 + 1;
      g.push(px - Math.cos(a0) * tl, py - Math.sin(a0) * tl, a0, tl, Math.max(0.35, minW * 0.8) * (1 + f), 2, alpha2(C.smoke, 0.45 * fade));
    }
    if (dt < 3) g.push(x0, y0, 0, (2 + dt) * size * 0.9, (2 + dt) * size * 0.9, 1, alpha2(C.mGlow[team], 0.9 * (1 - dt / 3))); // the hit flash
  }

  /** Shells and heavy missiles: straight-line flight, so position is launch + velocity * age. */
  /** Flak shells: a small hot amber shell with a short bright trail, and a muzzle flash at the battery. */
  drawFlak(S, t, vis, minW) {
    const g = this.glow;
    const [la, lb] = S.live(t);
    for (let q = la; q < lb; q++) {
      const i = S.liveIdx[q];
      if (S.t0[i] > t) continue;
      if (t > S.t1[i]) continue;
      const age = t - S.t0[i], vx = S.vx[i], vy = S.vy[i];
      if (age < 3 && vis(S.x[i], S.y[i], 12)) {
        const f = 1 - age / 3;
        g.push(S.x[i], S.y[i], 0, 4 + 4 * f, 4 + 4 * f, 1, alpha2(C.flGlow, 0.8 * f));
        g.push(S.x[i], S.y[i], 0, 1.5 + 1.5 * f, 1.5 + 1.5 * f, 1, alpha2(C.flFlash, f));
      }
      const x = S.x[i] + vx * age, y = S.y[i] + vy * age;
      if (!vis(x, y, 10)) continue;
      const a = Math.atan2(vy, vx), c = Math.cos(a), s = Math.sin(a);
      g.push(x - c * 4, y - s * 4, a, 4, Math.max(0.6, minW), 2, C.flTrail);
      g.push(x, y, 0, Math.max(1.1, minW * 1.8), Math.max(1.1, minW * 1.8), 1, C.flShell);
    }
  }

  /**
   * Flak shrapnel: each piece a small hot streak flying straight from the burst until it hits
   * something (a tiny flash there) or burns out (fades over its last second).
   */
  /**
   * Auto gun bullets (shot kind 7). Second look (owner, 20 Nov 2026: "visually more impactful"):
   * a muzzle flash where each leaves the gun, a long hot tracer in an orange glow, and on a hit a
   * flash plus a few sparks kicked back off the hull. All pure functions of time (ticks).
   */
  drawTracers(S, t, vis, minW) {
    const g = this.glow, FLASH = 1.5, HIT = 5;
    const [la, lb] = S.live(t);
    for (let q = la; q < lb; q++) {
      const i = S.liveIdx[q];
      if (S.t0[i] > t) continue;
      const age = t - S.t0[i], vx = S.vx[i], vy = S.vy[i];
      const a = Math.atan2(vy, vx), c = Math.cos(a), s = Math.sin(a), sp = Math.hypot(vx, vy);
      if (age < FLASH && vis(S.x[i], S.y[i], 6)) { // muzzle flash: a burst and a short tongue of flame forward
        const k = 1 - age / FLASH, r = Math.max(0.7 + 1.6 * k, minW * 2);
        g.push(S.x[i], S.y[i], 0, r, r, 1, alpha2(C.autoFlash, 0.9 * k));
        g.push(S.x[i] + c * 1.4, S.y[i] + s * 1.4, a, 1.8 * k + 0.4, Math.max(0.55 * k, minW), 2, alpha2(C.tracerHot, k));
      }
      if (t > S.t1[i]) {
        const since = t - S.t1[i];
        if (S.hit[i] && since < HIT) {
          const f = S.t1[i] - S.t0[i], x = S.x[i] + vx * f, y = S.y[i] + vy * f, k = 1 - since / HIT;
          if (!vis(x, y, 8)) continue;
          const r = Math.max(1.0 + 2.6 * (1 - k * k), minW * 2);
          g.push(x, y, 0, r, r, 1, alpha2(C.autoHalo, 0.8 * k));
          if (since < 1.5) g.push(x, y, 0, Math.max(1.5, minW * 2.5), Math.max(1.5, minW * 2.5), 1, alpha2(C.tracerHot, 1 - since / 1.5));
          for (let j = 0; j < 5; j++) { // sparks thrown back off the hull, fanned out
            const sa = a + Math.PI + (hash01(i, j) - 0.5) * 2.4, v = 0.5 + hash01(i, j + 9) * 0.9, d = v * since;
            g.push(x + Math.cos(sa) * d, y + Math.sin(sa) * d, sa, 0.7 + v * 0.7, Math.max(0.16, minW * 0.7), 2, alpha2(C.autoSpark, k));
          }
        }
        continue;
      }
      const x = S.x[i] + vx * age, y = S.y[i] + vy * age;
      if (!vis(x, y, 10)) continue;
      const fade = S.hit[i] ? 1 : Math.min(1, (S.t1[i] - t) / 6);
      // Streak grows with bullet speed (owner, 24 Nov 2026: bullets twice as fast): 4.5 / 3.2 blocks at the old
      // 15 blocks a tick, so replays recorded before keep exactly their old look; capped at 14 so very fast bullets don't read as beams.
      const len = Math.min(Math.min(14, Math.max(4.5, sp * 0.3)), age * sp * 0.5 + 0.4), core = Math.min(Math.min(10, Math.max(3.2, sp * 0.213)), age * sp * 0.4 + 0.3);
      g.push(x - c * len, y - s * len, a, len, Math.max(0.6, minW * 1.6), 4, alpha2(C.autoHalo, 0.35 * fade));
      g.push(x - c * core, y - s * core, a, core, Math.max(0.24, minW * 0.8), 4, alpha2(C.tracer, fade));
      g.push(x, y, 0, Math.max(0.5, minW * 1.1), Math.max(0.5, minW * 1.1), 1, alpha2(C.tracerHot, fade));
    }
  }

  drawShrapnel(S, t, vis, minW) {
    const g = this.glow;
    const [la, lb] = S.live(t);
    for (let q = la; q < lb; q++) {
      const i = S.liveIdx[q];
      if (S.t0[i] > t) continue;
      const age = t - S.t0[i];
      if (t > S.t1[i]) {
        if (S.hit[i] && t - S.t1[i] < 3) { // impact spark
          const f = S.t1[i] - S.t0[i], x = S.x[i] + S.vx[i] * f, y = S.y[i] + S.vy[i] * f, k = 1 - (t - S.t1[i]) / 3;
          if (vis(x, y, 4)) g.push(x, y, 0, Math.max(0.7, minW * 1.5), Math.max(0.7, minW * 1.5), 1, alpha2(C.flShrap, k));
        }
        continue;
      }
      const vx = S.vx[i], vy = S.vy[i], x = S.x[i] + vx * age, y = S.y[i] + vy * age;
      if (!vis(x, y, 6)) continue;
      const fade = S.hit[i] ? 1 : Math.min(1, (S.t1[i] - t) / 10);
      const a = Math.atan2(vy, vx), c = Math.cos(a), s = Math.sin(a), len = Math.min(1.1, age * Math.hypot(vx, vy) * 0.3 + 0.3);
      g.push(x - c * len, y - s * len, a, len, Math.max(0.16, minW * 0.6), 4, alpha2(C.flShrap, 0.85 * fade));
      g.push(x, y, 0, Math.max(0.25, minW * 0.8), Math.max(0.25, minW * 0.8), 1, alpha2(C.flShell, 0.9 * fade));
    }
  }

  /**
   * Flak burst (explosion size 6). Since 21 Nov 2026 shrapnel isn't drawn as projectiles: the burst
   * is the show. A white-hot flash, a shockwave ring racing out, an amber fireball with a hot core,
   * a spray of fast shrapnel streaks, glowing embers drifting out and burning down, and smoke that
   * lingers and spreads for 4 s. Everything comes from a hash of the explosion's index, so it's a
   * pure function of time. Replays from 14-21 Nov 2026 have real shrapnel (shot kind 6): those keep
   * the old smaller burst so the pieces aren't drawn twice.
   */
  drawFlakBurst(E, i, t, vis, minW) {
    const g = this.glow, age = t - E.t[i], x = E.x[i], y = E.y[i];
    if (this._hasFrag) {
      const LIFE = 16;
      if (age > LIFE || !vis(x, y, 34)) return;
      const u = age / LIFE;
      if (age < 2) g.push(x, y, 0, 5 + age * 3, 5 + age * 3, 1, alpha2(C.flFlash, 1 - age / 2));
      if (age < 7) g.push(x, y, 0, 2.5 + age * 1.2, 2.5 + age * 1.2, 1, alpha2(C.flGlow, 0.85 * (1 - age / 7)));
      g.push(x, y, 0, 3 + u * 9, 3 + u * 9, 1, alpha2(C.flSmoke, 0.35 * (1 - u)));
      return;
    }
    if (age > FLAK_LIFE || !vis(x, y, 40)) return;
    const h = (j) => hash01(i, j);
    // Smoke: three puffs, slightly apart, drifting and swelling, fading over the whole life.
    const us = age / FLAK_LIFE;
    for (let j = 0; j < 3; j++) {
      const ang = h(40 + j) * 6.283, off = 1.5 + 3.5 * h(50 + j) + age * 0.06;
      const r = 3 + 9 * Math.sqrt(us) + 2 * h(60 + j);
      g.push(x + Math.cos(ang) * off, y + Math.sin(ang) * off, 0, r, r, 1, alpha2(C.flSmoke, 0.32 * (1 - us) * Math.min(1, age / 3)));
    }
    // Flash: blinding for a moment.
    if (age < 2.5) {
      const k = 1 - age / 2.5, r = 6 + age * 4;
      g.push(x, y, 0, r, r, 1, alpha2(C.flFlash, k));
      g.push(x, y, 0, Math.max(2, minW * 3), Math.max(2, minW * 3), 1, alpha2(C.flFlash, k));
    }
    // Fireball: swells fast, then burns down from amber to dull red.
    if (age < 10) {
      const k = age / 10, r = 3 + 5 * Math.sqrt(k);
      g.push(x, y, 0, r * 1.5, r * 1.5, 1, alpha2(C.flGlow, 0.55 * (1 - k)));
      g.push(x, y, 0, r, r, 1, alpha2(k < 0.4 ? C.flCore : C.flGlow, 0.9 * (1 - k)));
    }
    // Shrapnel streaks: fast and gone in 0.4 s, the pieces themselves are too quick to follow.
    if (age < 4) {
      const k = 1 - age / 4;
      for (let j = 0; j < 14; j++) {
        const ang = h(j) * 6.283, r = (6 + 26 * h(j + 31)) * Math.min(1, (age + 0.5) / 3), len = 1.5 + 2.5 * k;
        g.push(x + Math.cos(ang) * (r - len), y + Math.sin(ang) * (r - len), ang, len, Math.max(0.22, minW * 0.7), 4, alpha2(C.flShrap, k));
      }
    }
    // Embers: hot specks thrown out, slowing, flickering and burning down over ~2.5 s.
    if (age < 25) {
      for (let j = 0; j < 9; j++) {
        const life = 12 + 13 * h(j + 70);
        if (age > life) continue;
        const k = age / life, ang = h(j + 80) * 6.283, sp = 0.8 + 1.6 * h(j + 90);
        const d = sp * life * (1 - (1 - k) * (1 - k)) * 0.5 + 2;
        const fl = 0.75 + 0.25 * Math.sin(age * 1.7 + j * 2.1);
        const r = Math.max(0.35 * (1 - k) + 0.15, minW * 0.8);
        g.push(x + Math.cos(ang) * d, y + Math.sin(ang) * d, 0, r, r, 1, alpha2(k < 0.5 ? C.flShrap : C.flGlow, (1 - k) * fl));
      }
    }
  }

  /**
   * A flak gun firing (explosion size 10, recorded at the gun's centre in the same tick as its burst,
   * size 6, which gives the aim). Second look, 22 Nov 2026 (owner: "looks cheap"; it used to be one
   * big glow over the turret and a fan of five identical jets): the turret has turned to aim
   * (ReplayModel.aimAt), so each of its four barrels fires in turn from its own muzzle (the same
   * ripple the shader uses for the recoil): a white-hot flash, a short tongue of flame, two jets out
   * of the sides of the muzzle brake, a glow, then smoke puffs that drift on; spent casings tumble out
   * of the sides of the turret. About 2 s in all.
   */
  drawFlakFire(E, i, t, vis, minW) {
    const g = this.glow, age = t - E.t[i], gx = E.x[i], gy = E.y[i];
    if (age > 20 || age < 0 || !vis(gx, gy, 40)) return;
    let a = hash01(i, 99) * 6.283;
    for (let k = i + 1; k < E.n && k < i + 40 && E.t[k] === E.t[i]; k++)
      if (E.s[k] === 6) { a = Math.atan2(E.y[k] - gy, E.x[k] - gx); break; }
    const c = Math.cos(a), s = Math.sin(a), px = -s, py = c; // forward and across the barrels
    for (let b = 0; b < 4; b++) {
      const ab = age - FLAK_RIPPLE[b];
      if (ab < 0) continue;
      const off = (b - 1.5) * 0.9, kick = ab < 6 ? 0.6 * (1 - ab / 6) ** 2 : 0, tip = 4.85 - kick;
      const mx = gx + c * tip + px * off, my = gy + s * tip + py * off;
      if (ab < 3) { // glow round the muzzle
        const k = 1 - ab / 3;
        g.push(mx + c * 1.2, my + s * 1.2, 0, 3.2 + 1.5 * ab, 3.2 + 1.5 * ab, 1, alpha2(C.flGlow, 0.45 * k));
      }
      if (ab < 1.6) { // white-hot flash
        const k = 1 - ab / 1.6, r = Math.max(1.1 + 0.8 * k, minW * 1.5);
        g.push(mx + c * 0.4, my + s * 0.4, 0, r, r, 1, alpha2(C.flFlash, k));
      }
      if (ab < 2.6) { // tongue of flame out of the barrel, and the muzzle brake venting to both sides
        const k = 1 - ab / 2.6, L = 1.6 + 1.6 * k + hash01(i, b + 40) * 0.6, wd = Math.max(0.35 + 0.35 * k, minW * 1.1);
        g.push(mx + c * L, my + s * L, a, L, wd, 2, alpha2(C.flCore, 0.95 * k));
        const V = 0.7 + 0.5 * k, bx = mx - c * 0.4, by = my - s * 0.4, vw = Math.max(0.22 + 0.2 * k, minW);
        g.push(bx + px * V, by + py * V, a + Math.PI / 2, V, vw, 2, alpha2(C.flShrap, 0.8 * k));
        g.push(bx - px * V, by - py * V, a - Math.PI / 2, V, vw, 2, alpha2(C.flShrap, 0.8 * k));
      }
      for (let p = 0; p < 2; p++) { // smoke puffs drifting on
        const life = 14 + 6 * hash01(i, b * 2 + p + 50), u = ab / life;
        if (u >= 1) continue;
        const d = 1 + p * 1.4 + ab * (0.18 + 0.12 * hash01(i, b * 2 + p + 60)), side = (hash01(i, b * 2 + p + 70) - 0.5) * (0.6 + ab * 0.12);
        const r = 0.7 + ab * 0.2 + p * 0.3;
        g.push(mx + c * d + px * side, my + s * d + py * side, 0, r, r, 1, alpha2(C.flSmoke, 0.28 * (1 - u) * Math.min(1, ab / 1.5)));
      }
      if (ab < 9) { // a spent casing thrown out of the side of the turret
        const side = b < 2 ? -1 : 1, sp = 0.6 + 0.35 * hash01(i, b + 80), u = ab / 9;
        const ex = gx + px * side * (1.8 + ab * sp) - c * (0.5 + ab * 0.15), ey = gy + py * side * (1.8 + ab * sp) - s * (0.5 + ab * 0.15);
        const r = Math.max(0.26, minW * 0.8);
        g.push(ex, ey, a + ab * 0.9 * side, r * 1.5, r * 0.6, 1, alpha2(C.flShrap, 0.85 * (1 - u)));
      }
    }
  }

  /** Where a piece of flak shrapnel hit something (explosion size 9): a hot spark and a few sparks kicked off. */
  drawFlakHit(E, i, t, vis, minW) {
    const g = this.glow, age = t - E.t[i], x = E.x[i], y = E.y[i];
    if (age > 6 || !vis(x, y, 6)) return;
    const k = 1 - age / 6;
    if (age < 2.5) {
      const r = Math.max(1.4 * (1 - age / 2.5) + 0.5, minW * 1.5);
      g.push(x, y, 0, r, r, 1, alpha2(C.flShrap, 1 - age / 2.5));
    }
    for (let j = 0; j < 3; j++) {
      const ang = hash01(i, j) * 6.283, d = age * (0.4 + 0.5 * hash01(i, j + 5));
      const r = Math.max(0.25 * k + 0.1, minW * 0.7);
      g.push(x + Math.cos(ang) * d, y + Math.sin(ang) * d, 0, r, r, 1, alpha2(C.flShell, k));
    }
  }

  drawStraight(S, t, vis, minW, heavy) {
    const g = this.glow, sol = this.solid;
    const [la, lb] = S.live(t);
    for (let q = la; q < lb; q++) {
      const i = S.liveIdx[q];
      if (S.t0[i] > t) continue;
      if (t > S.t1[i]) continue;
      const age = t - S.t0[i], vx = S.vx[i], vy = S.vy[i];
      const x = S.x[i] + vx * age, y = S.y[i] + vy * age;
      if (!vis(x, y, heavy ? 40 : 6)) continue;
      const a = Math.atan2(vy, vx), c = Math.cos(a), s = Math.sin(a);
      // A shot that ran out of flight time (hit 0) fades over its last 2 s instead of vanishing.
      const fade = S.hit[i] ? 1 : Math.min(1, (S.t1[i] - t) / 20);
      if (!heavy) {
        g.push(x - c * 3, y - s * 3, a, 3.2, Math.max(0.45, minW), 2, fade < 1 ? fadeCol(C.trail, fade) : C.trail);
        g.push(x, y, 0, Math.max(0.7, minW * 1.5), Math.max(0.7, minW * 1.5), 1, fade < 1 ? fadeCol(C.missile, fade) : C.missile);
        continue;
      }
      if (fade < 1) { // burnt-out missile: just a fading glow
        g.push(x, y, 0, Math.max(3, minW * 4), Math.max(3, minW * 4), 1, alpha2(C.mGlow[S.team[i]], 0.5 * fade));
        continue;
      }
      // Heavy missile: solid body, hot exhaust plume, and a smoke trail back toward the launcher.
      sol.push(x, y, a, Math.max(1.4, minW * 2), Math.max(0.55, minW), 0, C.mBody);
      sol.push(x + c * 1.5, y + s * 1.5, a, 0.4, 0.4, 0, C.mTip[S.team[i]]);
      g.push(x - c * 3.2, y - s * 3.2, a, 2.2, Math.max(0.9, minW * 1.5), 2, C.mFlame);
      g.push(x, y, 0, Math.max(3, minW * 4), Math.max(3, minW * 4), 1, alpha2(C.mGlow[S.team[i]], 0.5));
      const trail = Math.min((age + (S.a0 ? S.a0[i] : 0)) * Math.hypot(vx, vy), 40) / 2;
      if (trail > 0.5) g.push(x - c * (trail + 3), y - s * (trail + 3), a, trail, Math.max(0.7, minW), 2, alpha2(C.smoke, 0.5));
    }
  }
}
