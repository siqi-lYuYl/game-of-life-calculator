// patterns.js: the small set of standard Life objects the circuits are built from.
import { parseRLE, transform, normalize, translate } from './life.js';

// Glider moving south-east (+1, +1 every 4 generations), in its standard phase.
//   .O.
//   ..O
//   OOO
export const GLIDER_SE = parseRLE('bo$2bo$3o!');

// Bill Gosper's glider gun (1970): period 30, fires one south-east glider per period.
export const GOSPER_GUN = parseRLE(`x = 36, y = 9
24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4bobo$10bo5bo7bo$11bo3bo$12b2o!`);

// Eater 1 (fishhook): a still life that absorbs a glider and repairs itself.
//   OO..
//   O.O.
//   ..O.
//   ..OO
export const EATER = parseRLE('2o$obo$2bo$2b2o!');

export const BLOCK = parseRLE('2o$2o!');

// Direction vectors for the four diagonal headings (x right, y down).
export const DIRS = {
  SE: [1, 1],
  SW: [-1, 1],
  NE: [1, -1],
  NW: [-1, -1],
};

// Which transform turns a south-east mover into a mover heading `dir`.
export const DIR_TRANSFORM = { SE: 'id', SW: 'flipX', NE: 'flipY', NW: 'rot180' };

export function glider(dir = 'SE') {
  return normalize(transform(GLIDER_SE, DIR_TRANSFORM[dir]));
}

export { translate };
