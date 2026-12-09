// search-collisions.js: enumerate 90-degree collisions between a south-east
// glider A and a north-east glider B, and classify what comes out.
// Both gliders start 24 cells back along their own paths, so every collision
// is one that can really happen between gliders arriving from far away.
import { Life, evolve } from '../src/life.js';
import { glider } from '../src/patterns.js';
import { census } from '../src/analyze.js';

const N = 320, BACK = 24, T = 4 * BACK + 140;
const trajOf = (cells) => { const L = new Life(N, N); L.place(cells); return census(L).gliders[0]; };
const aCells = glider('SE').map(([x, y]) => [x + 140 - BACK, y + 140 - BACK]);
const aT = trajOf(aCells);
const seen = new Set();
const results = new Map();
for (let bx = 118; bx <= 152; bx++)
  for (let by = 144; by <= 178; by++)
    for (let ph = 0; ph < 4; ph++) {
      const bCells = evolve(glider('NE'), ph).map(([x, y]) => [x + bx - BACK, y + by + BACK]);
      const bT = trajOf(bCells);
      const id = `${bT.lane},${bT.time}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const L = new Life(N, N);
      L.place(aCells); L.place(bCells);
      L.step(T);
      const c = census(L, { x0: 2, y0: 2, x1: N - 2, y1: N - 2 });
      const outs = c.gliders.map((g) => `${g.dir}:${g.lane}:${g.time}`).sort();
      const ins = [`SE:${aT.lane}:${aT.time}`, `NE:${bT.lane}:${bT.time}`].sort();
      if (outs.join() === ins.join()) continue;
      const rel = c.gliders.map((g) => {
        const ref = g.dir === 'SE' || g.dir === 'NW' ? aT : bT;
        return `${g.dir}(dl=${g.lane - ref.lane},dt=${g.time - ref.time})`;
      }).sort().join(' ');
      const key = `${c.gliders.length}g ${rel} debris=${c.debrisCells}`;
      if (!results.has(key)) results.set(key, []);
      results.get(key).push({ bx, by, ph, lane: bT.lane - aT.lane, time: bT.time - aT.time });
    }
const sorted = [...results.entries()].sort((a, b) => a[1].length - b[1].length);
for (const [k, v] of sorted) console.log(k.padEnd(64), v.length, v.slice(0, 3).map((o) => `[b=${o.bx},${o.by},p${o.ph} dl=${o.lane} dt=${o.time}]`).join(' '));
console.log('distinct interacting configs:', [...results.values()].reduce((n, v) => n + v.length, 0));
