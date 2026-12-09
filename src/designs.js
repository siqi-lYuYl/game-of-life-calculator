// designs.js: every circuit on the page, written in the crossbar model of circuit.js.
//
// Coordinates are lane coordinates: rows (south-east streams) sit at a level
// v = x - y and run along u = x + y; columns (north-east "up" or south-west
// "down" streams) sit at u = x + y and run along v = x - y. `from` is where a
// stream leaves its gun, `to` is where it ends.

// ---------- single gates (for the step-by-step tour) ----------
// `color` names a colour group on the page; `label` is the annotation.

export function wireDesign() {
  // An input: a gun whose stream an eater can block (bit 0) or let through (bit 1).
  return {
    name: 'A wire carrying one bit',
    inputs: ['x'],
    lines: [{ id: 'x', axis: 'row', lane: 0, from: 0, to: 400, source: { input: 'x' }, end: 'probe',
      probe: { name: 'x', at: 340 }, label: 'x', color: 'x' }],
  };
}

export function crossDesign() {
  // Two streams crossing in an annihilating class: each one switches the other off.
  return {
    name: 'Two streams crossing',
    inputs: ['x', 'y'],
    lines: [
      { id: 'x', axis: 'row', lane: 0, from: 0, to: 400, source: { input: 'x' }, end: 'probe',
        probe: { name: 'xNotY', at: 340 }, label: 'x', color: 'x' },
      { id: 'y', axis: 'up', lane: 220, from: -150, to: 150, source: { input: 'y' }, end: 'probe',
        probe: { name: 'yNotX', at: 100 }, label: 'y', color: 'y' },
    ],
  };
}

export function notDesign() {
  return {
    name: 'NOT',
    inputs: ['x'],
    lines: [
      { id: 'x', axis: 'row', lane: 0, from: 0, to: 230, source: { input: 'x' }, end: 'consumed', label: 'x', color: 'x' },
      { id: 'g', axis: 'up', lane: 200, from: -70, to: 170, source: 'gun', end: 'probe',
        probe: { name: 'out', at: 120 }, label: 'gun', color: 'gate' },
    ],
  };
}

export function andDesign() {
  // The gun turns x into NOT x, which then deletes y's gliders unless x was 1.
  return {
    name: 'AND',
    inputs: ['x', 'y'],
    lines: [
      { id: 'x', axis: 'row', lane: 0, from: 0, to: 250, source: { input: 'x' }, end: 'consumed', label: 'x', color: 'x' },
      { id: 'y', axis: 'row', lane: 56, from: 40, to: 440, source: { input: 'y' }, end: 'probe',
        probe: { name: 'out', at: 380 }, label: 'y', color: 'y' },
      { id: 'g', axis: 'up', lane: 220, from: -60, to: 110, source: 'gun', end: 'eater', label: 'gun', color: 'gate' },
    ],
  };
}

export function orDesign() {
  // A gun crossing x then y carries NOR(x, y); a second gun inverts it into OR.
  return {
    name: 'OR',
    inputs: ['x', 'y'],
    lines: [
      { id: 'x', axis: 'row', lane: 0, from: 0, to: 250, source: { input: 'x' }, end: 'consumed', label: 'x', color: 'x' },
      // After the gun, y carries x AND y (a free AND output), so it needs an eater.
      { id: 'y', axis: 'row', lane: 56, from: 40, to: 262, source: { input: 'y' }, end: 'eater', label: 'y', color: 'y' },
      { id: 'g', axis: 'up', lane: 220, from: -60, to: 156, source: 'gun', end: 'consumed', label: 'NOR', color: 'gate' },
      { id: 'h', axis: 'row', lane: 130, from: 150, to: 460, source: 'gun', end: 'probe',
        probe: { name: 'out', at: 400 }, label: 'gun', color: 'gate' },
    ],
  };
}

export function fanoutDesign() {
  // One input, two inverted copies: the input crosses two guns with the
  // halving reaction, deleting two gun gliders for each glider it carries.
  return {
    name: 'Fanout',
    inputs: ['x'],
    lines: [
      { id: 'x', axis: 'up', lane: 200, from: -70, to: 140, source: { input: 'x' }, end: 'eater', label: 'x', color: 'x' },
      { id: 'g1', axis: 'row', lane: 0, from: 60, to: 420, source: 'gun', end: 'probe',
        probe: { name: 'copy1', at: 360 }, label: 'gun 1', color: 'gate' },
      { id: 'g2', axis: 'row', lane: 60, from: 100, to: 460, source: 'gun', end: 'probe',
        probe: { name: 'copy2', at: 400 }, label: 'gun 2', color: 'gate' },
    ],
    halves: [{ survivor: 'x', consumed: 'g1' }, { survivor: 'x', consumed: 'g2' }],
  };
}

// ---------- the dual-rail ripple-carry adder ----------
//
// Glider gates are "inhibition" gates: a stream can only switch another one
// off. Such circuits are monotone, so XOR is impossible with one wire per bit.
// The fix is dual-rail logic: every bit x travels on two wires, x1 (gliders
// iff x = 1) and x0 (gliders iff x = 0). NOT becomes free (swap the wires),
// and a full adder needs only monotone functions of the rails:
//
//   carry1 = maj(a1, b1, c1)             carry0 = maj(a0, b0, c0)
//   sum1   = a1 b1 c1 + (a1 + b1 + c1) * carry0
//
// Rows, bottom to top (v relative to this slice's C1 row):
//   K1 -112  carry1 out (becomes the next slice's C1)
//   A1  -72  input a1
//   B1  -36  input b1    -> a1 b1 after V1 -> a1 b1 c1 after V2
//   C1    0  carry1 in   -> c1 (a1 + b1) after V1
//   MB   60  copy of carry0 out -> (a1 + b1 + c1) carry0 after V1
//   S    96  sum output
//   MA  132  carry0 out (becomes the next slice's C0)
//   A0  170  input a0
//   B0  207  input b0    -> a0 b0 after V3 -> a0 b0 c0 after V4
//   C0  244  carry0 in   -> c0 (a0 + b0) after V3
// Columns, west to east:
//   V3 up   sweeps A0, B0, C0
//   V4 down sweeps C0, B0 -> NOT carry0, then copies it onto MA and MB (fanout)
//   V1 up   sweeps A1, B1, C1, MB
//   V2 down sweeps C1, B1 -> NOT carry1, inverted onto K1
//   V5 up   NOR of the two sum terms, inverted onto S
export const SLICE = {
  K1: -112, A1: -72, B1: -36, C1: 0, MB: 60, S: 96, MA: 132, A0: 170, B0: 207, C0: 244,
  width: 720,
};
SLICE.shift = SLICE.K1 - SLICE.C1; // each slice sits this much lower than the last

export function adderDesign(bits = 4) {
  const lines = [];
  const halves = [];
  const L = SLICE;
  for (let i = 0; i < bits; i++) {
    const U = i * L.width;
    const vc = i * L.shift;               // this slice's C1 level
    const lv = (k) => vc + L[k];
    const last = i === bits - 1;
    const nextU = U + L.width;
    // Carry-in rails for bit 0 come from input guns; later bits use the
    // previous slice's K1 and MA rows.
    if (i === 0) {
      lines.push({ id: 'c1_0', axis: 'row', lane: lv('C1'), from: U - 40, to: U + 545, source: { input: 'cin1' }, end: 'consumed' });
      lines.push({ id: 'c0_0', axis: 'row', lane: lv('C0'), from: U - 80, to: U + 295, source: { input: 'cin0' }, end: 'consumed' });
    }
    // Inputs.
    lines.push({ id: `a0_${i}`, axis: 'row', lane: lv('A0'), from: U + 30, to: U + 145, source: { input: `a0_${i}` }, end: 'consumed', group: i });
    lines.push({ id: `b0_${i}`, axis: 'row', lane: lv('B0'), from: U + 92, to: U + 320, source: { input: `b0_${i}` }, end: 'eater', group: i });
    lines.push({ id: `a1_${i}`, axis: 'row', lane: lv('A1'), from: U + 320, to: U + 435, source: { input: `a1_${i}` }, end: 'consumed', group: i });
    lines.push({ id: `b1_${i}`, axis: 'row', lane: lv('B1'), from: U + 380, to: U + 645, source: { input: `b1_${i}` }, end: 'consumed', group: i });
    // False-rail half: V3 and V4.
    lines.push({ id: `v3_${i}`, axis: 'up', lane: U + 130, from: lv('A0') - 12, to: lv('C0') + 16, source: 'gun', end: 'eater', group: i });
    lines.push({ id: `v4_${i}`, axis: 'down', lane: U + 280, from: lv('C0') + 12, to: lv('MB') - 16, source: 'gun', end: 'eater', group: i });
    lines.push({ id: `mb_${i}`, axis: 'row', lane: lv('MB'), from: U + 190, to: U + 670, source: 'gun', end: 'eater', group: i });
    lines.push({ id: `ma_${i}`, axis: 'row', lane: lv('MA'), from: U + 230,
      to: last ? U + 330 : nextU + 295, source: 'gun', end: last ? 'eater' : 'consumed', group: i });
    halves.push({ survivor: `v4_${i}`, consumed: `ma_${i}` }, { survivor: `v4_${i}`, consumed: `mb_${i}` });
    // True-rail half: V1 and V2.
    lines.push({ id: `v1_${i}`, axis: 'up', lane: U + 420, from: lv('A1') - 14, to: lv('MB') + 16, source: 'gun', end: 'eater', group: i });
    lines.push({ id: `k1_${i}`, axis: 'row', lane: lv('K1'), from: U + 480,
      to: last ? U + 700 : nextU + 545, source: 'gun', end: last ? 'probe' : 'consumed',
      probe: last ? { name: 'cout', at: U + 660 } : undefined, group: i });
    lines.push({ id: `v2_${i}`, axis: 'down', lane: U + 530, from: lv('C1') + 14, to: lv('K1') - 22, source: 'gun', end: 'consumed', group: i });
    // Sum.
    lines.push({ id: `s_${i}`, axis: 'row', lane: lv('S'), from: U + 580, to: U + 700, source: 'gun', end: 'probe', probe: { name: `s${i}`, at: U + 660 }, group: i });
    lines.push({ id: `v5_${i}`, axis: 'up', lane: U + 630, from: lv('B1') - 14, to: lv('S') + 20, source: 'gun', end: 'consumed', group: i });
  }
  const inputs = ['cin1', 'cin0'];
  for (let i = 0; i < bits; i++) inputs.push(`a1_${i}`, `a0_${i}`, `b1_${i}`, `b0_${i}`);
  for (const l of lines) Object.assign(l, lineMeta(l.id));
  return { name: `${bits}-bit adder`, bits, inputs, lines, halves };
}

// Labels and colour groups for the adder's lines.
function lineMeta(id) {
  const [kind, n] = id.split('_');
  const i = Number(n);
  const m = {
    a1: [`a${i} = 1`, 'a'], a0: [`a${i} = 0`, 'a'],
    b1: [`b${i} = 1`, 'b'], b0: [`b${i} = 0`, 'b'],
    c1: ['carry in = 1', 'c1'], c0: ['carry in = 0', 'c0'],
    k1: [`carry ${i + 1} = 1`, 'c1'], ma: [`carry ${i + 1} = 0`, 'c0'], mb: [`copy: carry ${i + 1} = 0`, 'c0'],
    v1: ['V1 sweep', 'gate'], v2: ['V2 NOT carry', 'gate'], v3: ['V3 sweep', 'gate'],
    v4: ['V4 NOT carry, fanout', 'gate'], v5: ['V5 sum NOR', 'gate'],
    s: [`sum ${i}`, 'sum'],
  }[kind];
  return m ? { label: m[0], color: m[1] } : {};
}

// The order in which the page assembles the one-bit full adder, block by block.
export const FULL_ADDER_STEPS = [
  { lines: ['a1_0', 'a0_0', 'b1_0', 'b0_0', 'c1_0', 'c0_0'], title: 'Six input wires',
    text: 'Each input bit (a, b and carry-in) gets two wires, a "=1" rail and a "=0" rail. Exactly one rail of each pair carries gliders. Every wire runs into an eater for now.' },
  { lines: ['v3_0'], title: 'V3: sweep the =0 rails',
    text: 'A gun fires up across a=0, b=0 and carry=0. The first wire it meets is switched off completely. Behind it, the b=0 wire is left carrying a0 AND b0, and the carry=0 wire carries c0 AND (a0 OR b0).' },
  { lines: ['v4_0'], title: 'V4: NOT carry, false rail',
    text: 'A second gun fires down across those two products. Whatever survives is NOR of them: NOT (carry-out = 0). The b=0 wire is left with a0 AND b0 AND c0, which nothing needs, so an eater takes it.' },
  { lines: ['ma_0', 'mb_0'], title: 'Fanout: copy the carry',
    text: 'Two guns cross V4 using the halving reaction, so V4 switches both of them off. Each now carries NOT V4 = (carry-out = 0): two full-strength copies. One becomes the next bit\'s carry-in, the other feeds the sum.' },
  { lines: ['v1_0'], title: 'V1: sweep the =1 rails',
    text: 'A gun fires up across a=1, b=1 and carry=1, then across the carry copy. Afterwards b=1 carries a1 AND b1, carry=1 carries c1 AND (a1 OR b1), and the copy carries (a1 OR b1 OR c1) AND carry0: "exactly one input is 1".' },
  { lines: ['v2_0', 'k1_0'], title: 'V2 + K1: carry-out',
    text: 'V2 fires down: what survives is NOT carry1 = NOT majority(a, b, c). Gun K1 inverts it onto a row, which is the carry-out = 1 rail. On its way V2 leaves a1 AND b1 AND c1 on the b=1 wire: "all three inputs are 1".' },
  { lines: ['v5_0', 's_0'], title: 'V5 + S: the sum bit',
    text: 'V5 crosses the two sum terms and is switched off if either is present (NOR). Gun S inverts that onto the sum wire: sum = (exactly one is 1) OR (all three are 1), the odd-parity function.' },
];

// Dual-rail input encoding for the calculator. Subtraction is A + NOT B + 1:
// in dual-rail NOT B is just swapping each b bit's two wires, and the +1 is
// the carry-in.
// Input bits for A op B (op '+' or '-'); shared with the web page.
export { adderInputs } from './runtime.js';

export function fullAdderDesign() {
  return { ...adderDesign(1), name: 'full adder' };
}
