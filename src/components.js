// components.js: put guns, eaters and gliders onto exact glider lanes.
//
// Lane coordinates. A glider heading SE or NW keeps x - y constant: that is
// its lane, and its position along the lane is u = x + y. A glider heading NE
// or SW keeps x + y constant (its lane), and moves along v = x - y.
// "time" is the timing invariant from analyze.js (mod 30 for a P30 stream).
import { Life, transform, normalize, evolve, bounds } from './life.js';
import { GOSPER_GUN, EATER, glider, DIRS } from './patterns.js';
import { census } from './analyze.js';
import { SYMMETRIES, applyToDir, PERIOD, trajectoryOf } from './streams.js';

export const laneOf = (dir, x, y) => (dir === 'SE' || dir === 'NW' ? x - y : x + y);
export const alongOf = (dir, x, y) => (dir === 'SE' || dir === 'NW' ? x + y : x - y);
const mod = (a, m) => ((a % m) + m) % m;

// The symmetries that turn a south-east emitter into a `dir` emitter.
export const variantsFor = (dir) => SYMMETRIES.filter((s) => applyToDir(s, 'SE') === dir);

// Measure a gun variant once: its cells (normalized), output lane, timing and
// where along the lane its body sits.
const gunCache = new Map();
export function gunInfo(sym) {
  if (gunCache.has(sym)) return gunCache.get(sym);
  const cells = normalize(transform(GOSPER_GUN, sym));
  const dir = applyToDir(sym, 'SE');
  const pad = 80;
  const L = new Life(220, 220);
  L.place(cells, pad, pad);
  L.step(95);
  const gl = census(L).gliders.filter((g) => g.dir === dir);
  if (gl.length === 0) throw new Error('gun produced no glider');
  // Body extent in lane/along coordinates (relative to the normalized origin).
  const lanes = cells.map(([x, y]) => laneOf(dir, x, y));
  const alongs = cells.map(([x, y]) => alongOf(dir, x, y));
  const info = {
    sym, dir, cells,
    // The gun was measured shifted by (pad, pad); undo that shift.
    lane: gl[0].lane - (dir === 'SE' || dir === 'NW' ? 0 : 2 * pad),
    time: mod(gl[0].time - 4 * pad * DIRS[dir][0], PERIOD),
    laneMin: Math.min(...lanes), laneMax: Math.max(...lanes),
    alongMin: Math.min(...alongs), alongMax: Math.max(...alongs),
  };
  gunCache.set(sym, info);
  return info;
}

// Translation (a, b) that moves a lane from lane0 to lane, and the along
// coordinate by roughly dAlong.
function solveShift(dir, dLane, dAlong) {
  if (dir === 'SE' || dir === 'NW') {
    // lane += a - b, along += a + b
    let s = Math.round(dAlong);
    if (mod(s - dLane, 2)) s += 1;
    return [(s + dLane) / 2, (s - dLane) / 2];
  }
  // lane += a + b, along += a - b
  let d = Math.round(dAlong);
  if (mod(d - dLane, 2)) d += 1;
  return [(dLane + d) / 2, (dLane - d) / 2];
}

// Place a Gosper gun whose stream heads `dir` on `lane` with timing `time`,
// with its body starting near `along` (the body extends further along the
// direction of travel; the first glider leaves the body's front end).
export function placeGun({ dir, lane, time, along, variant = 0 }) {
  const sym = variantsFor(dir)[variant];
  const g = gunInfo(sym);
  const [a, b] = solveShift(dir, lane - g.lane, along - g.alongMin);
  const dx = DIRS[dir][0];
  const p = mod(time - g.time - 4 * a * dx, PERIOD);
  const cells = evolve(g.cells, p).map(([x, y]) => [x + a, y + b]);
  return { kind: 'gun', dir, sym, lane, time: mod(time, PERIOD), phase: p, shift: [a, b], cells };
}

// Eater that absorbs a `dir` stream on `lane`, sitting near `along`.
// Canonical: SE glider corner at (0,0), eater (unrotated) corner at (6,6).
export function placeEater({ dir, lane, along }) {
  const sym = variantsFor(dir)[0];
  const gl = transform(glider('SE'), sym);
  const ea = transform(EATER.map(([x, y]) => [x + 6, y + 6]), sym);
  const t = trajectoryOf(gl);
  const eb = bounds(ea);
  const eAlong = alongOf(dir, eb.x0, eb.y0);
  const [a, b] = solveShift(dir, lane - t.lane, along - eAlong);
  return { kind: 'eater', dir, lane, cells: ea.map(([x, y]) => [x + a, y + b]) };
}

// A single glider on (lane, time) of a `dir` stream, near `along`.
export function placeGlider({ dir, lane, time, along = 0 }) {
  const base = glider(dir);
  const t = trajectoryOf(base);
  const [a, b] = solveShift(dir, lane - t.lane, along - alongOf(dir, 0, 0));
  const dx = DIRS[dir][0];
  const p = mod(time - t.time - 4 * a * dx, PERIOD);
  // Evolving by p moves the glider p/4 cells forward; that is fine for a class probe.
  return evolve(base, p).map(([x, y]) => [x + a, y + b]);
}

export { mod };
