// runtime.js: run a compiled circuit (from tools/build-circuits.js).
// Shared by the web page and the tests, so both exercise the same patterns.
import { Life } from './life.js';

// Cells for a circuit with the given input bits. An input is a gun whose
// stream an eater can block: the eater ("switch") is present iff the bit is 0.
export function assemble(circuit, inputs, { only } = {}) {
  const cells = [];
  for (const p of circuit.parts) {
    if (only && !only.has(p.line)) continue;
    if (p.role === 'switch' && inputs[p.input]) continue;
    for (const c of p.cells) cells.push(c);
  }
  return cells;
}

export function newBoard(circuit) {
  return new Life(circuit.size[0], circuit.size[1]);
}

// Is any live cell inside each probe box right now?
export function probeSnapshot(life, circuit) {
  const out = {};
  for (const [name, b] of Object.entries(circuit.probes)) out[name] = life.countRect(b.x0, b.y0, b.x1, b.y1) > 0 ? 1 : 0;
  return out;
}

// A probe reads 1 if a glider passed through it at any point in the last
// `window` generations. Feed it one snapshot per generation (or per step).
export class ProbeReader {
  constructor(circuit, window = 64) {
    this.circuit = circuit;
    this.window = window;
    this.last = Object.fromEntries(Object.keys(circuit.probes).map((k) => [k, -Infinity]));
  }
  sample(life) {
    const snap = probeSnapshot(life, this.circuit);
    for (const k in snap) if (snap[k]) this.last[k] = life.generation;
    return this.values(life.generation);
  }
  values(generation) {
    const out = {};
    for (const k in this.last) out[k] = generation - this.last[k] <= this.window ? 1 : 0;
    return out;
  }
}

// Run to the settle time and read the outputs over one detection window.
export function runCompiled(circuit, inputs) {
  const life = newBoard(circuit);
  life.place(assemble(circuit, inputs));
  life.step(circuit.settle);
  const seen = Object.fromEntries(Object.keys(circuit.probes).map((k) => [k, 0]));
  for (let g = 0; g < circuit.window; g += 2) {
    const snap = probeSnapshot(life, circuit);
    for (const k in snap) seen[k] |= snap[k];
    life.step(2);
  }
  return seen;
}

// Dual-rail inputs for A op B on the adder. Subtraction is A + NOT B + 1:
// NOT B swaps each b bit's two wires, and the carry-in is set to 1.
export function adderInputs(bits, a, b, op = '+') {
  const inp = {};
  const sub = op === '-';
  inp.cin1 = sub ? 1 : 0;
  inp.cin0 = sub ? 0 : 1;
  for (let i = 0; i < bits; i++) {
    const ai = (a >> i) & 1;
    const bi = ((b >> i) & 1) ^ (sub ? 1 : 0);
    inp[`a1_${i}`] = ai; inp[`a0_${i}`] = 1 - ai;
    inp[`b1_${i}`] = bi; inp[`b0_${i}`] = 1 - bi;
  }
  return inp;
}

// Decode the adder's probes into a number: s0..s(n-1) plus carry out.
export function decodeSum(probes, bits) {
  let r = 0;
  for (let i = 0; i < bits; i++) r |= (probes[`s${i}`] ? 1 : 0) << i;
  return r | ((probes.cout ? 1 : 0) << bits);
}

// A circuit you can play with while it runs. Inputs flip live: removing a
// switch eater opens its stream at once; adding one waits for a moment when
// no glider is in the way (the safe phases measured by build-circuits.js),
// clears a small box and drops the eater in. Either way the board ends up
// exactly as if the switch had always been in its new position.
export class Machine {
  constructor(circuit, inputs, { only } = {}) {
    this.circuit = circuit;
    this.inputs = { ...inputs };
    this.wanted = {};
    this.life = newBoard(circuit);
    this.life.place(assemble(circuit, inputs, { only }));
    this.switches = {};
    for (const p of circuit.parts) {
      if (p.role === 'switch' && (!only || only.has(p.line))) (this.switches[p.input] ||= []).push(p);
    }
    this.lastFlip = {};
    this.changedAt = 0;
    this.reader = new ProbeReader(circuit, circuit.window);
    this.reader.sample(this.life);
  }

  get generation() { return this.life.generation; }

  // Ask for an input value. It takes effect at the next safe generation.
  set(name, value) {
    const v = value ? 1 : 0;
    if (v === this.inputs[name]) delete this.wanted[name];
    else this.wanted[name] = v;
  }

  // The inputs as the user set them, including flips still waiting.
  target() { return { ...this.inputs, ...this.wanted }; }

  get pending() { return Object.keys(this.wanted).length > 0; }

  // Generation from which the outputs are guaranteed correct.
  get readyAt() { return this.changedAt + this.circuit.settle; }

  get settled() { return !this.pending && this.generation >= this.readyAt; }

  outputs() { return this.reader.values(this.generation); }

  step(n = 1) {
    let left = n;
    while (left > 0) {
      if (this.pending) this.flip();
      const k = this.pending ? 1 : Math.min(left, 4);
      this.life.step(k);
      left -= k;
      this.reader.sample(this.life);
    }
  }

  flip() {
    const g = this.life.generation;
    for (const name of Object.keys(this.wanted)) {
      // Let the previous flip of this input finish before the next one.
      if (g - (this.lastFlip[name] ?? -Infinity) < 60) continue;
      const v = this.wanted[name];
      const parts = this.switches[name] || [];
      if (!v && !parts.every((p) => p.addPhases.includes(g % 30))) continue;
      for (const p of parts) {
        if (v) for (const [x, y] of p.cells) this.life.set(x, y, 0);
        else { this.life.clearRect(...p.clear); this.life.place(p.cells); }
      }
      this.inputs[name] = v;
      delete this.wanted[name];
      this.lastFlip[name] = g;
      this.changedAt = g;
    }
  }
}
