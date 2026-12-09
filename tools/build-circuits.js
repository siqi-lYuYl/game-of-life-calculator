// build-circuits.js: compile every design into ready-to-run Life patterns.
//
//   node tools/build-circuits.js
//
// For each design: check the logic over all inputs, solve the gun timings,
// place every gun, eater and input switch, check the geometry, measure how
// long the circuit takes to settle, and write docs/js/circuits.js (used by
// both the web page and the tests). Also copies the engine into docs/js/.
import { writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { Life, bounds } from '../src/life.js';
import { analyse, checkLogic, solveTiming, build, checkGeometry, evaluate, toXY } from '../src/circuit.js';
import { placeEater } from '../src/components.js';
import { assemble, newBoard, probeSnapshot } from '../src/runtime.js';
import * as D from '../src/designs.js';

const DOCS = new URL('../docs/', import.meta.url);
const MARGIN = 40;
const WINDOW = 120;

function allCombos(names) {
  const out = [];
  for (let m = 0; m < 1 << names.length; m++) out.push(Object.fromEntries(names.map((n, i) => [n, (m >> i) & 1])));
  return out;
}

// Dual-rail combos for a full adder: a, b, carry-in each 0/1 on two rails.
function fullAdderCombos() {
  const out = [];
  for (let m = 0; m < 8; m++) {
    const a = m & 1, b = (m >> 1) & 1, c = (m >> 2) & 1;
    out.push({ a1_0: a, a0_0: 1 - a, b1_0: b, b0_0: 1 - b, cin1: c, cin0: 1 - c });
  }
  return out;
}

function compile(key, design, { logicCases, settleCases, truthCases, steps, seedStart = 1 }) {
  const t0 = Date.now();
  const an = analyse(design);
  const logicIssues = checkLogic(an, logicCases);
  if (logicIssues.length) throw new Error(`${key}: logic issues\n${logicIssues.slice(0, 5).join('\n')}`);
  let timing, seed = seedStart;
  for (;; seed++) {
    try { timing = solveTiming(an, { seed }); break; } catch (e) { if (seed > seedStart + 20) throw e; }
  }
  const allOn = Object.fromEntries((design.inputs || []).map((k) => [k, 1]));
  const allOff = Object.fromEntries((design.inputs || []).map((k) => [k, 0]));
  const built = build(design, allOn, timing, an);
  for (const inp of [allOn, allOff]) {
    const g = checkGeometry(an, build(design, inp, timing, an), timing);
    if (g.length) throw new Error(`${key}: geometry\n${g.slice(0, 5).join('\n')}`);
  }
  // Switch eaters for every input line (placed only when that bit is 0).
  const switches = [];
  for (const l of an.lines.values()) {
    if (!l.source?.input) continue;
    const lane = l.lane + timing.q.get(l.id);
    const e = placeEater({ dir: l.ax.dir, lane, along: l.from + l.ax.fwd * (l.switchAt ?? 14) });
    switches.push({ line: l.id, role: 'switch', input: l.source.input, kind: 'eater', cells: e.cells });
  }
  const parts = [...built.parts, ...switches];
  const b = bounds(parts.flatMap((p) => p.cells));
  const ox = MARGIN - b.x0, oy = MARGIN - b.y0;
  const sh = ([x, y]) => [x + ox, y + oy];
  const size = [Math.ceil((b.x1 - b.x0 + 1 + 2 * MARGIN) / 32) * 32, b.y1 - b.y0 + 1 + 2 * MARGIN];

  const lines = [...an.lines.values()].map((l) => {
    const lane = l.lane + timing.q.get(l.id);
    const p = (along) => sh(toXY(l.axis, lane, along).map(Math.round));
    return {
      id: l.id, axis: l.axis, dir: l.ax.dir, label: l.label || l.id, color: l.color || 'gate',
      input: l.source?.input || null, start: p(l.from), end: p(l.to),
      probe: l.probe ? { name: l.probe.name, at: p(l.probe.at) } : null,
    };
  });
  const crossings = an.crossings.map((x) => ({
    row: x.row, col: x.col, type: x.type,
    at: sh([(x.u + x.v) / 2, (x.u - x.v) / 2].map(Math.round)),
  }));
  const probes = {};
  for (const l of an.lines.values()) {
    if (!l.probe) continue;
    const lane = l.lane + timing.q.get(l.id);
    const [x, y] = sh(toXY(l.axis, lane, l.probe.at).map(Math.round));
    probes[l.probe.name] = { x0: x - 5, y0: y - 5, x1: x + 6, y1: y + 6, line: l.id };
  }
  const circuit = {
    key, name: design.name, inputs: design.inputs || [], outputs: Object.keys(probes), size,
    parts: parts.map((p) => ({ line: p.line, role: p.role, input: p.input || null, kind: p.kind, dir: p.dir, cells: p.cells.map(sh) })),
    lines, crossings, probes, window: WINDOW, bits: design.bits || null,
  };

  // Settle time: run the chosen cases and find the last generation at which
  // any probe's reading (over the detection window) still changed.
  let settle = 0;
  for (const inputs of settleCases) {
    const expect = evaluate(an, inputs).probes;
    const life = newBoard(circuit);
    life.place(assemble(circuit, inputs));
    const last = Object.fromEntries(Object.keys(probes).map((k) => [k, -1e9]));
    const horizon = circuit.horizon || 9000;
    let lastWrong = 0;
    for (let g = 0; g <= horizon; g += 2) {
      const snap = probeSnapshot(life, circuit);
      for (const k in snap) if (snap[k]) last[k] = g;
      if (g > WINDOW) {
        const wrong = Object.keys(probes).some((k) => (g - last[k] <= WINDOW ? 1 : 0) !== (expect[k] ? 1 : 0));
        if (wrong) lastWrong = g;
      }
      life.step(2);
    }
    if (lastWrong > horizon - 600) throw new Error(`${key}: ${JSON.stringify(inputs)} never settled to the right answer`);
    settle = Math.max(settle, lastWrong);
  }
  circuit.settle = Math.ceil((settle + 240) / 30) * 30;
  circuit.truth = truthCases.map((inputs) => ({ in: inputs, out: evaluate(an, inputs).probes }));
  if (steps) circuit.steps = steps;
  switchPhases(circuit);
  circuit.stats = {
    guns: parts.filter((p) => p.kind === 'gun').length,
    eaters: parts.filter((p) => p.kind === 'eater' && p.role !== 'switch').length,
    crossings: crossings.length, timingSeed: seed,
  };
  console.log(`${key.padEnd(10)} ${String(size[0]).padStart(5)} x ${String(size[1]).padEnd(5)} guns ${String(circuit.stats.guns).padStart(3)}  crossings ${String(crossings.length).padStart(3)}  settle ${circuit.settle}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  return circuit;
}

// When can an input switch flip while the circuit runs? Removing the eater
// is clean at any moment. Adding one into a live stream is clean only if no
// glider is in the way: clear a small box around it first, and only at the
// phases (generation mod 30) where that leaves exactly the state of a switch
// that had always been there. Measured on a small board holding just the
// input gun and its switch, compared with that reference after 300 more
// generations.
const CLEAR = 2;
function boxOf(cells, m) {
  const b = bounds(cells);
  return [b.x0 - m, b.y0 - m, b.x1 + 1 + m, b.y1 + 1 + m];
}
function switchPhases(circuit) {
  for (const sw of circuit.parts.filter((p) => p.role === 'switch')) {
    const clear = boxOf(sw.cells, CLEAR);
    const inClear = ([x, y]) => x >= clear[0] && x < clear[2] && y >= clear[1] && y < clear[3];
    for (const p of circuit.parts) {
      if (p !== sw && p.cells.some(inClear)) throw new Error(`${circuit.key}: switch ${sw.input}: clear box touches ${p.line} ${p.role}`);
    }
    const gun = circuit.parts.find((p) => p.line === sw.line && p.kind === 'gun');
    const b = bounds(gun.cells.concat(sw.cells));
    const ox = 300 - b.x0, oy = 300 - b.y0;
    const T = (cells) => cells.map(([x, y]) => [x + ox, y + oy]);
    const G = T(gun.cells), E = T(sw.cells);
    const box = boxOf(G.concat(E), 30);
    const local = clear.map((v, i) => v + (i % 2 ? oy : ox));
    const board = (withEater) => {
      const l = new Life(b.x1 - b.x0 + 600, b.y1 - b.y0 + 600);
      l.place(G);
      if (withEater) l.place(E);
      return l;
    };
    const same = (p, q) => {
      for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) if (p.get(x, y) !== q.get(x, y)) return false;
      return true;
    };
    // Warm both boards up once; keep reference snapshots for every phase.
    const warm = [board(false), board(true)].map((l) => l.step(600) || l);
    const refs = warm.map((l) => {
      const r = l.clone(), out = [];
      r.step(300);
      for (let phi = 0; phi < 30; phi++) { out.push(r.clone()); r.step(1); }
      return out;
    });
    const addPhases = [];
    for (let phi = 0; phi < 30; phi++) {
      const add = warm[0].clone();
      add.step(phi); add.clearRect(...local); add.place(E); add.step(300);
      if (same(add, refs[1][phi])) addPhases.push(phi);
      const rem = warm[1].clone();
      rem.step(phi); for (const [x, y] of E) rem.set(x, y, 0); rem.step(300);
      if (!same(rem, refs[0][phi])) throw new Error(`${circuit.key}: switch ${sw.input}: removing at phase ${phi} is not clean`);
    }
    if (addPhases.length < 5) throw new Error(`${circuit.key}: switch ${sw.input}: only ${addPhases.length} safe phases`);
    sw.clear = clear;
    sw.addPhases = addPhases;
  }
}

const small = (d) => {
  const combos = allCombos(d.inputs);
  return { logicCases: combos, settleCases: combos, truthCases: combos };
};

const circuits = {};
circuits.wire = compile('wire', D.wireDesign(), small(D.wireDesign()));
circuits.cross = compile('cross', D.crossDesign(), small(D.crossDesign()));
circuits.not = compile('not', D.notDesign(), small(D.notDesign()));
circuits.and = compile('and', D.andDesign(), small(D.andDesign()));
circuits.or = compile('or', D.orDesign(), small(D.orDesign()));
circuits.fanout = compile('fanout', D.fanoutDesign(), small(D.fanoutDesign()));
{
  const fa = fullAdderCombos();
  circuits.fulladder = compile('fulladder', D.fullAdderDesign(), {
    logicCases: fa, settleCases: fa, truthCases: fa, steps: D.FULL_ADDER_STEPS,
  });
}
{
  const bits = 4;
  const logicCases = [];
  for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) for (const op of ['+', '-']) logicCases.push(D.adderInputs(bits, a, b, op));
  // Cases that ripple a carry the whole way, on either rail, plus a few others.
  const settleCases = [[15, 1, '+'], [1, 15, '+'], [15, 0, '+'], [0, 15, '+'], [0, 0, '+'], [15, 15, '+'],
    [8, 8, '+'], [7, 9, '+'], [0, 1, '-'], [15, 15, '-'], [0, 0, '-'], [5, 3, '-']].map(([a, b, op]) => D.adderInputs(bits, a, b, op));
  circuits.adder4 = compile('adder4', D.adderDesign(bits), { logicCases, settleCases, truthCases: [], seedStart: 1 });
}

mkdirSync(new URL('js/', DOCS), { recursive: true });
writeFileSync(new URL('js/circuits.js', DOCS),
  '// Generated by tools/build-circuits.js. Do not edit by hand.\nexport default ' + JSON.stringify(circuits) + ';\n');
copyFileSync(new URL('../src/life.js', import.meta.url), new URL('js/life.js', DOCS));
copyFileSync(new URL('../src/runtime.js', import.meta.url), new URL('js/runtime.js', DOCS));
console.log('wrote docs/js/circuits.js');
