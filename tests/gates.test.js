// Every small gate, simulated cell by cell in Life, over all of its inputs.
// Expected values come from plain Boolean definitions, not from the circuit model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import circuits from '../docs/js/circuits.js';
import { runCompiled, newBoard, assemble } from '../src/runtime.js';

const SPEC = {
  wire: ({ x }) => ({ x }),
  cross: ({ x, y }) => ({ xNotY: x & !y, yNotX: y & !x }),
  not: ({ x }) => ({ out: !x }),
  and: ({ x, y }) => ({ out: x & y }),
  or: ({ x, y }) => ({ out: x | y }),
  fanout: ({ x }) => ({ copy1: !x, copy2: !x }),
};

for (const [key, spec] of Object.entries(SPEC)) {
  test(`${key} gate is correct for every input`, () => {
    const c = circuits[key];
    const names = c.inputs;
    for (let m = 0; m < 1 << names.length; m++) {
      const inputs = Object.fromEntries(names.map((n, i) => [n, (m >> i) & 1]));
      const got = runCompiled(c, inputs);
      const want = Object.fromEntries(Object.entries(spec(inputs)).map(([k, v]) => [k, v ? 1 : 0]));
      assert.deepEqual(got, want, `${key} ${JSON.stringify(inputs)}`);
    }
  });
}

test('full adder: sum and carry for all 8 inputs', () => {
  const c = circuits.fulladder;
  for (let m = 0; m < 8; m++) {
    const a = m & 1, b = (m >> 1) & 1, cin = (m >> 2) & 1;
    const got = runCompiled(c, { a1_0: a, a0_0: 1 - a, b1_0: b, b0_0: 1 - b, cin1: cin, cin0: 1 - cin });
    assert.deepEqual(got, { s0: a ^ b ^ cin, cout: (a + b + cin) >= 2 ? 1 : 0 }, `a=${a} b=${b} cin=${cin}`);
  }
});

test('every stream that leaves the full adder is accounted for', () => {
  // After settling, nothing may be left but guns, eaters and gliders in flight,
  // so the whole board must repeat exactly. The period is 60, not 30, because
  // the fanout thins one stream to every other glider.
  const c = circuits.fulladder;
  for (let m = 0; m < 8; m++) {
    const a = m & 1, b = (m >> 1) & 1, cin = (m >> 2) & 1;
    const inputs = { a1_0: a, a0_0: 1 - a, b1_0: b, b0_0: 1 - b, cin1: cin, cin0: 1 - cin };
    const life = runAndGet(c, inputs);
    const snapshot = life.cells.slice();
    for (let k = 1; k <= 3; k++) {
      life.step(60);
      assert.ok(life.cells.every((v, i) => v === snapshot[i]), `${JSON.stringify(inputs)}: not periodic after ${60 * k} more generations`);
    }
  }
});

function runAndGet(c, inputs) {
  const life = newBoard(c);
  life.place(assemble(c, inputs));
  life.step(c.settle + 1200);
  return life;
}
