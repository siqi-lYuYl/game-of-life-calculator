// The 4-bit calculator, simulated in Life for every pair of operands:
// all 256 additions and all 256 subtractions.
//
// Subtraction is A + NOT B + 1, so the 5-bit result is A - B + 16: bit 4
// (the carry out) is 1 exactly when there is no borrow (A >= B).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';

const cases = [];
for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) for (const op of ['+', '-']) cases.push([a, b, op]);

function runAll() {
  const n = Math.max(1, Math.min(availableParallelism(), 8));
  const chunks = Array.from({ length: n }, (_, i) => cases.filter((_, j) => j % n === i));
  return Promise.all(chunks.map((chunk) => new Promise((resolve, reject) => {
    const w = new Worker(new URL('./helpers/adder-worker.js', import.meta.url), { workerData: { cases: chunk } });
    w.once('message', resolve);
    w.once('error', reject);
  }))).then((parts) => parts.flat());
}

test('4-bit calculator: all 512 additions and subtractions', { timeout: 30 * 60 * 1000 }, async () => {
  const results = await runAll();
  assert.equal(results.length, 512);
  const wrong = results.filter(({ a, b, op, got }) => got !== (op === '+' ? a + b : a + (15 - b) + 1));
  assert.deepEqual(wrong, [], `${wrong.length} wrong results`);
  // Spot-check the decoded meaning of a subtraction.
  const r = results.find((x) => x.a === 3 && x.b === 5 && x.op === '-');
  assert.equal(r.got & 15, (3 - 5) & 15);   // two's complement -2 = 1110
  assert.equal(r.got >> 4, 0);              // borrow: carry out is 0
});
