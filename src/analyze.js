// analyze.js: find gliders and debris in a Life board.
import { Life, evolve, normalize, bounds } from './life.js';
import { glider, DIRS } from './patterns.js';

// All 16 glider images (4 headings x 4 phases), keyed by normalized shape.
const GLIDER_SHAPES = new Map();
for (const dir of Object.keys(DIRS)) {
  let g = glider(dir);
  for (let phase = 0; phase < 4; phase++) {
    const n = normalize(g);
    GLIDER_SHAPES.set(shapeKey(n), { dir, phase });
    g = evolve(g, 1);
  }
}

function shapeKey(cells) {
  return cells.map(([x, y]) => `${x},${y}`).sort().join(';');
}

// Group live cells into clusters: cells within Chebyshev distance `gap` share a cluster.
export function clusters(cells, gap = 2) {
  const key = (x, y) => `${x},${y}`;
  const set = new Map(cells.map((c) => [key(c[0], c[1]), c]));
  const seen = new Set();
  const out = [];
  for (const c of cells) {
    const k0 = key(c[0], c[1]);
    if (seen.has(k0)) continue;
    seen.add(k0);
    const comp = [c];
    for (let i = 0; i < comp.length; i++) {
      const [x, y] = comp[i];
      for (let dy = -gap; dy <= gap; dy++)
        for (let dx = -gap; dx <= gap; dx++) {
          const k = key(x + dx, y + dy);
          if (!seen.has(k) && set.has(k)) { seen.add(k); comp.push(set.get(k)); }
        }
    }
    out.push(comp);
  }
  return out;
}

// If `cells` is one glider, return {dir, phase, x0, y0}. Otherwise null.
export function identifyGlider(cells) {
  if (cells.length !== 5) return null;
  const b = bounds(cells);
  if (b.x1 - b.x0 !== 2 || b.y1 - b.y0 !== 2) return null;
  const info = GLIDER_SHAPES.get(shapeKey(normalize(cells)));
  return info ? { ...info, x0: b.x0, y0: b.y0 } : null;
}

// A glider's whole trajectory as integers: heading, lane, and a timing value.
// lane: x - y for SE/NW movers, x + y for NE/SW movers (bounding-box corner,
//       measured in phase 0). time: position along the lane at generation 0,
//       in quarter cells, so two gliders on the same lane and time are the same.
export function trajectory(g, generation) {
  // Roll forward to the next phase-0 image (a glider repeats every 4 generations, shifted by 1).
  const [dx, dy] = DIRS[g.dir];
  const back = (4 - g.phase) % 4;
  const b = bounds(evolve(cellsOfGlider(g), back));
  const t = generation + back;
  const lane = dx === dy ? b.x0 - b.y0 : b.x0 + b.y0;
  // Along-lane coordinate: x0 advances dx every 4 generations.
  const along = 4 * b.x0 * dx - t;       // invariant along the trajectory
  return { dir: g.dir, lane, time: along };
}

function cellsOfGlider(g) {
  // Rebuild the actual glider image from its heading, phase and corner.
  let cells = glider(g.dir);
  for (let i = 0; i < g.phase; i++) cells = evolve(cells, 1);
  cells = normalize(cells);
  return cells.map(([x, y]) => [x + g.x0, y + g.y0]);
}

// Describe what is on a board: gliders (with trajectories) and everything else.
export function census(life, region) {
  const cells = region ? life.liveCells(region.x0, region.y0, region.x1, region.y1) : life.liveCells();
  const gliders = [];
  const debris = [];
  for (const comp of clusters(cells)) {
    const g = identifyGlider(comp);
    if (g) gliders.push({ ...g, ...trajectory(g, life.generation) });
    else debris.push(comp);
  }
  return { gliders, debris, debrisCells: debris.reduce((n, d) => n + d.length, 0) };
}
