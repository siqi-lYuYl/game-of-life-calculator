// streams.js: glider streams, their trajectories, and crossing "classes".
//
// A P30 stream is a row of gliders 30 generations apart on one lane. Where two
// perpendicular streams cross, what happens depends only on their relative
// timing (mod 30 generations) and the parity of their lanes: the "class" of the
// crossing. Some classes annihilate glider pairs, some halve a stream, most
// make a mess. This module computes classes; tools/characterize.js decides
// which ones are safe to build with.
import { evolve, transform, bounds } from './life.js';
import { glider, DIRS } from './patterns.js';
import { identifyGlider, trajectory } from './analyze.js';

export const PERIOD = 30;

export const SYMMETRIES = ['id', 'flipX', 'flipY', 'rot180', 'swap', 'rot90', 'rot270', 'antiswap'];
const T = {
  id: ([x, y]) => [x, y],
  flipX: ([x, y]) => [-x, y],
  flipY: ([x, y]) => [x, -y],
  rot180: ([x, y]) => [-x, -y],
  swap: ([x, y]) => [y, x],
  rot90: ([x, y]) => [-y, x],
  rot270: ([x, y]) => [y, -x],
  antiswap: ([x, y]) => [-y, -x],
};

export function dirName([dx, dy]) {
  return (dy < 0 ? 'N' : 'S') + (dx < 0 ? 'W' : 'E');
}

export function applyToDir(sym, dir) {
  return dirName(T[sym](DIRS[dir]));
}

// The symmetry that maps heading a to SE and heading b to NE (they must be perpendicular).
export function canonicalSymmetry(a, b) {
  for (const s of SYMMETRIES) if (applyToDir(s, a) === 'SE' && applyToDir(s, b) === 'NE') return s;
  throw new Error(`no symmetry maps ${a},${b} to SE,NE`);
}

// Glider number k of a stream: the base glider delayed by 30k generations.
// `base` is the stream's glider at generation 0 (any phase), heading `dir`.
export function streamGlider(base, dir, k) {
  const [dx, dy] = DIRS[dir];
  // 30k generations back = 8k cells back, then 2k generations forward.
  return evolve(base, 2 * k).map(([x, y]) => [x - 8 * k * dx, y - 8 * k * dy]);
}

// Trajectory {dir, lane, time} of a single glider given as cells at `generation`.
export function trajectoryOf(cells, generation = 0) {
  const g = identifyGlider(cells);
  if (!g) throw new Error('not a glider');
  return trajectory(g, generation);
}

// Class of the crossing between stream P (base cells pBase, heading pDir) and
// stream Q. For annihilating crossings the order does not matter for the
// physics but does for the key; the halving crossing uses P = survivor.
export function crossingClass(pBase, pDir, qBase, qDir) {
  const s = canonicalSymmetry(pDir, qDir);
  const tp = trajectoryOf(transform(pBase, s));
  const tq = trajectoryOf(transform(qBase, s));
  const dt = (((tq.time - tp.time) % PERIOD) + PERIOD) % PERIOD;
  const par = (((tp.lane + tq.lane) % 2) + 2) % 2;
  return `${dt},${par}`;
}

export { glider, bounds };
