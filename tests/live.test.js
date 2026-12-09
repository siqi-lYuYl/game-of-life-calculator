// Flipping inputs while a circuit runs (what the web page does when you
// click a bit). After random flips at random moments, the board must end up
// cell-for-cell identical to a fresh board that had the final inputs from
// generation 0, and the outputs must be right.
//
// One allowance: a stream thinned by the halving reaction (fanout) runs at
// period 60, and after a flip it may keep the other glider of each pair. So
// each region of the board must match the fresh board either now or 30
// generations later. Anything else (debris, a broken eater) fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import circuits from '../docs/js/circuits.js';
import { Machine, newBoard, assemble } from '../src/runtime.js';
import { adderInputs } from '../src/designs.js';

function rng(seed) {
  return () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
}

function randomInputs(c, rnd) {
  if (c.key === 'fulladder') {
    const [a, b, cin] = [0, 1, 2].map(() => (rnd() < 0.5 ? 1 : 0));
    return { a1_0: a, a0_0: 1 - a, b1_0: b, b0_0: 1 - b, cin1: cin, cin0: 1 - cin };
  }
  if (c.key === 'adder4') return adderInputs(c.bits, Math.floor(rnd() * 16), Math.floor(rnd() * 16), rnd() < 0.5 ? '+' : '-');
  return Object.fromEntries(c.inputs.map((k) => [k, rnd() < 0.5 ? 1 : 0]));
}

// Flip inputs a few times, wait for the circuit to settle, and compare.
function trial(c, rnd, flips) {
  const m = new Machine(c, randomInputs(c, rnd));
  for (let i = 0; i < flips; i++) {
    m.step(Math.floor(rnd() * c.settle * 0.6));
    for (const [k, v] of Object.entries(randomInputs(c, rnd))) m.set(k, v);
  }
  while (!m.settled) m.step(30);
  m.step(c.window + 30);
  const now = newBoard(c);
  now.place(assemble(c, m.inputs));
  now.step(m.generation);
  const later = now.clone().step(30);
  const a = m.life.cells;
  const same = a.every((v, i) => v === now.cells[i] || v === later.cells[i]);
  return { m, same };
}

for (const key of ['wire', 'cross', 'not', 'and', 'or', 'fanout', 'fulladder']) {
  test(`${key}: live input flips leave the same board as a fresh start`, () => {
    const c = circuits[key];
    const rnd = rng(key.length * 7919);
    for (let t = 0; t < 10; t++) {
      const { m, same } = trial(c, rnd, 4);
      assert.ok(same, `${key} trial ${t}: ${JSON.stringify(m.inputs)} differs from a fresh board`);
      const row = c.truth.find((r) => Object.keys(r.in).every((k) => r.in[k] === m.inputs[k]));
      if (row) assert.deepEqual(m.outputs(), Object.fromEntries(Object.entries(row.out).map(([k, v]) => [k, v ? 1 : 0])));
    }
  });
}

test('adder4: live flips of A, B and the operation', { timeout: 10 * 60 * 1000 }, () => {
  const c = circuits.adder4;
  const rnd = rng(2026);
  for (let t = 0; t < 2; t++) {
    const { m, same } = trial(c, rnd, 2);
    assert.ok(same, `trial ${t} differs from a fresh board`);
  }
});
