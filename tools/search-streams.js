// search-streams.js: cross two P30 glider streams at every relative timing and
// record what survives. Finds clean annihilation (for gates), transparent
// crossings (for wiring), and anything that halves a stream.
import { Life, evolve } from '../src/life.js';
import { glider } from '../src/patterns.js';
import { census } from '../src/analyze.js';

const N = 512, BACK = 24, K = 16;
export const seStream = (x, y, k) => evolve(glider('SE'), 2 * k).map(([a, b]) => [a + x - 8 * k, b + y - 8 * k]);
export const neStream = (x, y, k, ph = 0) => evolve(glider('NE'), 2 * k + ph).map(([a, b]) => [a + x - 8 * k, b + y + 8 * k]);

const C = 200; // collision region centre
const results = [];
const seen = new Set();
for (let bx = C - 22; bx <= C + 12; bx++)
  for (let by = C + 4; by <= C + 6; by++)
    for (let ph = 0; ph < 4; ph++) {
      const L = new Life(N, N);
      for (let k = 0; k < K; k++) L.place(seStream(C - BACK, C - BACK, k));
      for (let k = 0; k < K; k++) L.place(neStream(bx - BACK, by + BACK, k, ph));
      const g0 = census(L).gliders;
      const se0 = g0.filter((g) => g.dir === 'SE').sort((a, b) => b.time - a.time)[0];
      const ne0 = g0.filter((g) => g.dir === 'NE').sort((a, b) => b.time - a.time)[0];
      // relative timing class, reduced mod the period (30 gens = 120 quarter-units shift per... keep raw)
      const key = `${(((ne0.time - se0.time) % 120) + 120) % 120},${ne0.lane & 1}`;
      if (seen.has(key)) continue;
      seen.add(key);
      L.step(4 * BACK + 30 * K + 200);
      const c = census(L);
      const se = c.gliders.filter((g) => g.dir === 'SE').length;
      const ne = c.gliders.filter((g) => g.dir === 'NE').length;
      const other = c.gliders.filter((g) => g.dir !== 'SE' && g.dir !== 'NE').map((g) => g.dir).join('');
      results.push({ key, bx, by, ph, se, ne, other, debris: c.debrisCells });
    }
results.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
for (const r of results) {
  let tag = '';
  if (r.se === K && r.ne === K && !r.other && r.debris === 0) tag = 'TRANSPARENT';
  else if (r.se === 0 && r.ne === 0 && !r.other && r.debris === 0) tag = 'ANNIHILATE';
  else if (r.debris === 0) tag = 'clean-other';
  console.log(r.key.padEnd(8), `b=${r.bx},${r.by},p${r.ph}`.padEnd(16), `SE ${r.se}/${K} NE ${r.ne}/${K}`, r.other ? 'other ' + r.other : '', 'debris', r.debris, tag);
}
