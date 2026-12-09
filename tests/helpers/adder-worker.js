// Worker: run a batch of calculator cases through the Life simulation.
import { parentPort, workerData } from 'node:worker_threads';
import circuits from '../../docs/js/circuits.js';
import { runCompiled, decodeSum } from '../../src/runtime.js';
import { adderInputs } from '../../src/designs.js';

const c = circuits.adder4;
const results = [];
for (const [a, b, op] of workerData.cases) {
  const probes = runCompiled(c, adderInputs(c.bits, a, b, op));
  results.push({ a, b, op, got: decodeSum(probes, c.bits) });
}
parentPort.postMessage(results);
