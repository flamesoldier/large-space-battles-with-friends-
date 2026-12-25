// The functions a run spent its time in, from a V8 profile (node --cpu-prof --cpu-prof-dir=/tmp/prof tools/…):
//   node tools/prof-top.mjs /tmp/prof/x.cpuprofile [rows=30]
// self: time in the function's own lines; total: with everything it called.
import { readFileSync } from 'node:fs';
const p = JSON.parse(readFileSync(process.argv[2], 'utf8')), rows = Number(process.argv[3] || 30);
const byId = new Map(p.nodes.map((n) => [n.id, n])), self = new Map();
const dt = p.timeDeltas, all = dt.reduce((a, b) => a + b, 0);
p.samples.forEach((id, i) => self.set(id, (self.get(id) || 0) + dt[i]));
const name = (n) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`;
const selfBy = new Map(), totalBy = new Map();
(function walk(n, stack) {
  const k = name(n), s = self.get(n.id) || 0, fresh = !stack.has(k);
  selfBy.set(k, (selfBy.get(k) || 0) + s);
  if (fresh) stack.add(k);
  let sum = s;
  for (const c of n.children || []) sum += walk(byId.get(c), stack);
  if (fresh) { stack.delete(k); totalBy.set(k, (totalBy.get(k) || 0) + sum); }
  return sum;
})(p.nodes[0], new Set());
console.log(`${(all / 1e6).toFixed(1)} s sampled`);
for (const [k, s] of [...selfBy].sort((a, b) => b[1] - a[1]).slice(0, rows)) console.log(`${(100 * s / all).toFixed(1).padStart(5)}% self ${(100 * (totalBy.get(k) || 0) / all).toFixed(1).padStart(5)}% total  ${k}`);
