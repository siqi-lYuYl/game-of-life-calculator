// The bit-packed engine must be an exact B3/S23 simulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Life, bounds } from '../src/life.js';
import { glider, GOSPER_GUN, BLOCK } from '../src/patterns.js';

// Straightforward reference implementation on a dead-bordered grid.
function naiveStep(grid, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) n += grid[yy * w + xx];
        }
      out[y * w + x] = n === 3 || (n === 2 && grid[y * w + x]) ? 1 : 0;
    }
  return out;
}

test('matches a naive simulator on random soups, including borders and word edges', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (const [w, h] of [[64, 40], [96, 33], [32, 32]]) {
    const L = new Life(w, h);
    let grid = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (rand() < 0.35) { grid[i] = 1; L.set(i % w, Math.floor(i / w)); }
    for (let g = 0; g < 60; g++) {
      grid = naiveStep(grid, w, h);
      L.step();
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) assert.equal(L.get(x, y), grid[y * w + x], `gen ${g + 1} cell ${x},${y} (${w}x${h})`);
    }
  }
});

test('a glider moves one cell diagonally every 4 generations, in all four headings', () => {
  for (const [dir, dx, dy] of [['SE', 1, 1], ['SW', -1, 1], ['NE', 1, -1], ['NW', -1, -1]]) {
    const L = new Life(128, 128);
    L.place(glider(dir), 60, 60);
    const b0 = bounds(L.liveCells());
    L.step(40);
    const b1 = bounds(L.liveCells());
    assert.equal(L.population(), 5);
    assert.deepEqual([b1.x0 - b0.x0, b1.y0 - b0.y0], [10 * dx, 10 * dy], dir);
  }
});

test('still lifes stay still', () => {
  const L = new Life(32, 32);
  L.place(BLOCK, 10, 10);
  const before = L.liveCells();
  L.step(10);
  assert.deepEqual(L.liveCells(), before);
});

test('the Gosper gun has period 30 and fires one glider per period', () => {
  const L = new Life(256, 256);
  L.place(GOSPER_GUN, 4, 4);
  L.step(60);
  const p0 = L.population();
  L.step(30);
  assert.equal(L.population(), p0 + 5);
  // The gun body itself returns to the same state every 30 generations.
  const body = (life) => life.liveCells(0, 0, 44, 18).map(String).join(';');
  const b0 = body(L);
  L.step(30);
  assert.equal(body(L), b0);
});

test('the site ships the same engine and runtime that the tests use', () => {
  for (const f of ['life.js', 'runtime.js']) {
    const a = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    const b = readFileSync(new URL(`../docs/js/${f}`, import.meta.url), 'utf8');
    assert.equal(b, a, `docs/js/${f} is out of date: run npm run build`);
  }
});
