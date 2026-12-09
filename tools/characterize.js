// characterize.js: decide which crossing classes are safe building blocks.
//
// For each of the 60 classes (relative timing mod 30 x lane parity) of a
// south-east stream crossing a north-east stream, run many trials with random
// glider patterns and staggered starts, and compare against two ideal models:
//
//   annihilate: in each time slot, two gliders that meet both vanish;
//               a glider with no partner passes untouched.
//   halve:      the SE glider (survivor role) and NE glider (consumed role)
//               meet and leave a small still life on the NE lane; the next NE
//               glider deletes it, while the next SE glider passes. Only used
//               with a full NE gun stream.
//
// A class is accepted only if every trial matches its model exactly and
// leaves no debris. Results go to src/crossings.json.
import { writeFileSync } from 'node:fs';
import { Life, evolve } from '../src/life.js';
import { glider } from '../src/patterns.js';
import { census } from '../src/analyze.js';
import { streamGlider, crossingClass, PERIOD } from '../src/streams.js';

const N = 640, C = 300, BACK = 24, K = 24;
const seBase = glider('SE').map(([x, y]) => [x + C - BACK, y + C - BACK]);

// Find an NE base glider for every class.
const ncfg = new Map();
for (let bx = C - 30; bx <= C + 30; bx++)
  for (let by = C + 2; by <= C + 7; by++)
    for (let ph = 0; ph < 4; ph++) {
      const base = evolve(glider('NE'), ph).map(([x, y]) => [x + bx - BACK, y + by + BACK]);
      const key = crossingClass(seBase, 'SE', base, 'NE');
      // Prefer the representative whose first glider arrives closest to the
      // SE stream's first glider, so neither stream starts inside the crossing.
      const score = Math.abs(bx - C) + Math.abs(by - C - 4);
      if (!ncfg.has(key) || ncfg.get(key).score > score) ncfg.set(key, { base, score });
    }

let seed = 12345;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

function run(neBase, mSE, mNE) {
  const L = new Life(N, N);
  for (let k = 0; k < K; k++) if (mSE[k]) L.place(streamGlider(seBase, 'SE', k));
  for (let k = 0; k < K; k++) if (mNE[k]) L.place(streamGlider(neBase, 'NE', k));
  L.step(4 * (BACK + 8 * K) + 160);
  const c = census(L, { x0: 4, y0: 4, x1: N - 4, y1: N - 4 });
  return c;
}

const t0SE = census((() => { const L = new Life(N, N); L.place(seBase); return L; })()).gliders[0].time;
function slotsOf(c, dir, t0) {
  return c.gliders.filter((g) => g.dir === dir).map((g) => (t0 - g.time) / PERIOD).sort((a, b) => a - b);
}

const results = { annihilate: [], halve: [] };
const keys = [...ncfg.keys()].sort((a, b) => { const [x1, y1] = a.split(',').map(Number), [x2, y2] = b.split(',').map(Number); return x1 - x2 || y1 - y2; });
for (const key of keys) {
  const neBase = ncfg.get(key).base;
  const t0NE = census((() => { const L = new Life(N, N); L.place(neBase); return L; })()).gliders[0].time;
  // Slot alignment: one SE glider (slot 12) against a full NE stream.
  const one = Array(K).fill(0); one[12] = 1;
  const c1 = run(neBase, one, Array(K).fill(1));
  const neSurv = new Set(slotsOf(c1, 'NE', t0NE));
  const killed = [...Array(K).keys()].filter((k) => !neSurv.has(k));
  if (c1.debrisCells || killed.length === 0 || killed.length > 2) continue;
  const off = killed[0] - 12;
  const otherGliders = (c) => c.gliders.some((g) => g.dir !== 'SE' && g.dir !== 'NE');

  // --- annihilate model ---
  let okA = killed.length === 1 && slotsOf(c1, 'SE', t0SE).length === 0;
  for (let trial = 0; okA && trial < 14; trial++) {
    const mSE = Array.from({ length: K }, () => (rand() < 0.6 ? 1 : 0));
    const mNE = Array.from({ length: K }, () => (rand() < 0.6 ? 1 : 0));
    const c = run(neBase, mSE, mNE);
    const expSE = [], expNE = [];
    for (let k = 0; k < K; k++) {
      if (mSE[k] && !(mNE[k + off] ?? 0)) expSE.push(k);
      if (mNE[k] && !(mSE[k - off] ?? 0)) expNE.push(k);
    }
    okA = !c.debrisCells && !otherGliders(c) &&
      slotsOf(c, 'SE', t0SE).join() === expSE.join() && slotsOf(c, 'NE', t0NE).join() === expNE.join();
  }
  if (okA) results.annihilate.push({ key, offset: off });

  // --- halve model (NE = consumed gun stream, full from a random start) ---
  let okH = killed.length === 2 && killed[1] === killed[0] + 1;
  for (let trial = 0; okH && trial < 16; trial++) {
    const start = Math.floor(rand() * 8);
    const mNE = Array.from({ length: K }, (_, k) => (k >= start ? 1 : 0));
    const p60 = trial % 4 === 3;
    const mSE = Array.from({ length: K }, (_, k) => (p60 ? (k % 2 === 0 ? 1 : 0) : rand() < 0.6 ? 1 : 0));
    // Ideal model, slot by slot in time order.
    const expSE = [], deadNE = new Set();
    let debris = false;
    for (let k = 0; k < K; k++) {
      const j = k + off;               // NE slot that meets SE slot k
      const neHere = (mNE[j] ?? 0) && !deadNE.has(j);
      if (debris) {                    // this NE glider deletes the still life
        if (mNE[j]) { deadNE.add(j); debris = false; }
        if (mSE[k]) expSE.push(k);
        continue;
      }
      if (mSE[k] && neHere) { deadNE.add(j); debris = true; }
      else if (mSE[k]) expSE.push(k);
    }
    const expNE = [...Array(K).keys()].filter((j) => mNE[j] && !deadNE.has(j));
    const c = run(neBase, mSE, mNE);
    // A still life left by the last SE glider (no NE glider after it) is an
    // artefact of the finite test stream, not of the gate.
    okH = !otherGliders(c) && (c.debrisCells === 0 || debris) &&
      slotsOf(c, 'SE', t0SE).join() === expSE.join() && slotsOf(c, 'NE', t0NE).join() === expNE.join();
  }
  if (okH) results.halve.push({ key, offset: off });
}

console.log('annihilate classes:', results.annihilate.map((r) => r.key).join('  '));
console.log('halve classes:     ', results.halve.map((r) => r.key).join('  '));
writeFileSync(new URL('../src/crossings.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
writeFileSync(new URL('../src/crossings.js', import.meta.url),
  '// Generated by tools/characterize.js: crossing classes verified by random trials.\nexport default ' +
  JSON.stringify(results, null, 2) + ';\n');
