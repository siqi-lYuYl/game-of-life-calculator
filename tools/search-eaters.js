// search-eaters.js: find where an eater must sit to absorb a P30 south-east
// stream cleanly (all orientations), including random gaps in the stream.
import { Life, transform, normalize } from '../src/life.js';
import { glider, EATER } from '../src/patterns.js';
import { census } from '../src/analyze.js';
import { streamGlider, SYMMETRIES, trajectoryOf } from '../src/streams.js';

const N = 320, C = 200, K = 14;
const base = glider('SE').map(([x, y]) => [x + C - 40, y + C - 40]);
const lane = trajectoryOf(base).lane;
const found = [];
for (const sym of SYMMETRIES) {
  const e = normalize(transform(EATER, sym));
  for (let ex = C - 6; ex <= C + 6; ex++)
    for (let ey = C - 6; ey <= C + 6; ey++) {
      const cells = e.map(([x, y]) => [x + ex, y + ey]);
      let ok = true;
      for (let trial = 0; ok && trial < 3; trial++) {
        const L = new Life(N, N);
        L.place(cells);
        for (let k = 0; k < K; k++) if (trial === 0 || (k * 7 + trial) % 3) L.place(streamGlider(base, 'SE', k));
        if (L.liveCells().length !== cells.length + 5 * (trial === 0 ? K : [...Array(K).keys()].filter((k) => (k * 7 + trial) % 3).length)) { ok = false; break; }
        L.step(4 * (40 + 8 * K) + 120);
        const live = L.liveCells().map(([x, y]) => `${x},${y}`).sort().join(';');
        ok = live === cells.map(([x, y]) => `${x},${y}`).sort().join(';');
      }
      if (ok) found.push({ sym, dx: ex - C, dy: ey - C, laneOffset: (ex - ey) - lane });
    }
}
console.log(found.length, 'placements');
const bySym = {};
for (const f of found) (bySym[f.sym] ??= []).push(`(${f.dx},${f.dy}) lo=${f.laneOffset}`);
for (const [s, v] of Object.entries(bySym)) console.log(s, v.slice(0, 6).join(' '));
