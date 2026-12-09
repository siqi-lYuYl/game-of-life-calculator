// app.js: wires the page together. All logic happens on the Life board; this
// file only sets input switches and reads the output probes.
import circuits from './circuits.js';
import { adderInputs, decodeSum } from './runtime.js';
import { Bench } from './viewer.js';

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) el.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined) el.append(k);
  return el;
};

// ---------- small UI parts ----------

function toggle(label, color, onFlip) {
  const val = h('span', { class: 'tv' }, '0');
  const el = h('button', { class: 'toggle', style: `--c:${color}`, 'aria-pressed': 'false', onclick: () => onFlip() },
    h('span', { class: 'tl' }, label), val);
  return {
    el,
    set(v, pending = false) {
      el.setAttribute('aria-pressed', v ? 'true' : 'false');
      el.classList.toggle('pending', pending);
      val.textContent = v ? '1' : '0';
    },
  };
}

function led(label) {
  const el = h('div', { class: 'led' }, h('i'), h('span', {}, label));
  return {
    el,
    set(v, final) {
      el.classList.toggle('on', !!v);
      el.classList.toggle('final', !!final);
    },
  };
}

// A truth table that ticks off rows the simulation has confirmed.
class Truth {
  constructor(el, inCols, outCols, rows) {
    this.rows = rows;
    this.outCols = outCols;
    this.done = new Map();
    this.tbody = h('tbody');
    this.trs = rows.map((r) => {
      const tr = h('tr', {},
        inCols.map((c) => h('td', { class: 'in' }, String(r.in[c.key]))),
        outCols.map((c) => h('td', { class: 'out' }, String(r.out[c.key]))),
        h('td', { class: 'chk' }, ''));
      this.tbody.append(tr);
      return tr;
    });
    this.count = h('p', { class: 'verified' });
    el.append(h('table', { class: 'truth' },
      h('thead', {}, h('tr', {}, inCols.map((c) => h('th', { class: 'in' }, c.label)), outCols.map((c) => h('th', { class: 'out' }, c.label)), h('th', {}, ''))),
      this.tbody), this.count);
    this.updateCount();
  }
  find(inputs) { return this.rows.findIndex((r) => Object.keys(r.in).every((k) => r.in[k] === inputs[k])); }
  update(inputs, measured, settled) {
    const i = this.find(inputs);
    this.trs.forEach((tr, j) => tr.classList.toggle('current', j === i));
    if (i < 0 || !settled || this.done.has(i)) return;
    const ok = this.outCols.every((c) => (measured[c.key] ? 1 : 0) === this.rows[i].out[c.key]);
    this.done.set(i, ok);
    const td = this.trs[i].lastChild;
    td.textContent = ok ? '✓' : '✗';
    td.className = `chk ${ok ? 'ok' : 'bad'}`;
    this.trs[i].classList.add('flash');
    this.updateCount();
  }
  reset() {
    this.done.clear();
    for (const tr of this.trs) { tr.lastChild.textContent = ''; tr.lastChild.className = 'chk'; }
    this.updateCount();
  }
  updateCount() {
    const n = [...this.done.values()].filter(Boolean).length;
    this.count.textContent = `${n} of ${this.rows.length} rows confirmed by the simulation`;
    this.count.classList.toggle('all', n === this.rows.length);
  }
}

// Seven-segment digits, drawn as SVG.
const SEGS = {
  a: [[6, 4], 'h'], b: [[42, 6], 'v'], c: [[42, 44], 'v'], d: [[6, 80], 'h'],
  e: [[4, 44], 'v'], f: [[4, 6], 'v'], g: [[6, 42], 'h'],
};
const DIGITS = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '',
};
function segPoly([x, y], dir) {
  const L = 34, T = 7;
  const p = dir === 'h'
    ? [[x, y], [x + T / 2, y - T / 2], [x + L - T / 2, y - T / 2], [x + L, y], [x + L - T / 2, y + T / 2], [x + T / 2, y + T / 2]]
    : [[x, y], [x + T / 2, y + T / 2], [x + T / 2, y + L - T / 2], [x, y + L], [x - T / 2, y + L - T / 2], [x - T / 2, y + T / 2]];
  return p.map((q) => q.join(',')).join(' ');
}
function sevenSeg(el, n) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${n * 56} 88`);
  const digits = [];
  for (let i = 0; i < n; i++) {
    const g = document.createElementNS(svgNS, 'g');
    g.setAttribute('transform', `translate(${i * 56 + 6} 2) skewX(-6)`);
    const segs = {};
    for (const [k, [p, d]] of Object.entries(SEGS)) {
      const poly = document.createElementNS(svgNS, 'polygon');
      poly.setAttribute('points', segPoly(p, d));
      g.append(poly);
      segs[k] = poly;
    }
    svg.append(g);
    digits.push(segs);
  }
  el.append(svg);
  return (text) => {
    const s = text.padStart(n, ' ').slice(-n);
    digits.forEach((segs, i) => {
      const on = DIGITS[s[i]] ?? '';
      for (const k in segs) segs[k].classList.toggle('on', on.includes(k));
    });
  };
}

const sameInputs = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);

// ---------- block cards (single gates) ----------

const GATES = {
  wire: { start: { x: 1 }, out: { x: 'out' } },
  cross: { start: { x: 1, y: 1 }, out: { xNotY: 'x ∧ ¬y', yNotX: 'y ∧ ¬x' } },
  not: { start: { x: 0 }, out: { out: '¬x' } },
  and: { start: { x: 1, y: 1 }, out: { out: 'x ∧ y' } },
  or: { start: { x: 1, y: 0 }, out: { out: 'x ∨ y' } },
  fanout: { start: { x: 0 }, out: { copy1: 'copy 1 = ¬x', copy2: 'copy 2 = ¬x' } },
};
const INPUT_COLOR = { x: 'var(--x)', y: 'var(--y)' };

function mountGate(card) {
  const key = card.dataset.gate;
  const c = circuits[key];
  const g = GATES[key];
  const io = card.querySelector('.io');
  const toggles = {};
  const ins = h('div', { class: 'io-group' }, h('h5', {}, 'inputs'));
  for (const name of c.inputs) {
    toggles[name] = toggle(name, INPUT_COLOR[name] || 'var(--a)', () => bench.set(name, 1 - bench.machine.target()[name]));
    ins.append(toggles[name].el);
  }
  const leds = {};
  const outs = h('div', { class: 'io-group' }, h('h5', {}, 'outputs'));
  for (const [name, label] of Object.entries(g.out)) { leds[name] = led(label); outs.append(leds[name].el); }
  io.append(h('div', { class: 'io-row' }, ins, outs));
  const truth = new Truth(io,
    c.inputs.map((k) => ({ key: k, label: k })),
    Object.entries(g.out).map(([k, label]) => ({ key: k, label })),
    c.truth.map((r) => ({ in: r.in, out: Object.fromEntries(Object.entries(r.out).map(([k, v]) => [k, v ? 1 : 0])) })));
  const bench = new Bench(card.querySelector('.bench-slot'), c, {
    inputs: g.start, speed: 4, outputNames: g.out,
    onUpdate(m) {
      const t = m.target();
      for (const k in toggles) toggles[k].set(t[k], k in m.wanted);
      const o = m.outputs();
      for (const k in leds) leds[k].set(o[k], m.settled);
      truth.update(m.inputs, o, m.settled);
    },
  });
  bench.changed();
}

// ---------- the full adder, built one step at a time ----------

const FA_TABLE = (c) => c.truth.map((r) => ({
  in: { a: r.in.a1_0, b: r.in.b1_0, c: r.in.cin1 },
  out: { cout: r.out.cout ? 1 : 0, s0: r.out.s0 ? 1 : 0 },
}));
const faInputs = ({ a, b, c }) => ({ a1_0: a, a0_0: 1 - a, b1_0: b, b0_0: 1 - b, cin1: c, cin0: 1 - c });

function mountFullAdder() {
  const card = document.getElementById('fa-card');
  const c = circuits.fulladder;
  const steps = c.steps;
  let step = 0;
  const builtUpTo = (i) => new Set(steps.slice(0, i + 1).flatMap((s) => s.lines));
  const stepper = document.getElementById('fa-steps');
  const dots = steps.map((s, i) => {
    const b = h('button', { class: 'dot', title: s.title, onclick: () => go(i) }, String(i + 1));
    stepper.append(b);
    return b;
  });
  const state = { a: 1, b: 1, c: 0 };
  const io = card.querySelector('.io');
  const toggles = {};
  const ins = h('div', { class: 'io-group' }, h('h5', {}, 'inputs'));
  for (const [k, label, color] of [['a', 'a', 'var(--a)'], ['b', 'b', 'var(--b)'], ['c', 'carry in', 'var(--c1)']]) {
    toggles[k] = toggle(label, color, () => { state[k] ^= 1; bench.setAll(faInputs(state)); });
    ins.append(toggles[k].el);
  }
  const leds = { cout: led('carry out'), s0: led('sum') };
  const outs = h('div', { class: 'io-group' }, h('h5', {}, 'outputs'), leds.cout.el, leds.s0.el);
  const waiting = h('p', { class: 'small waiting' }, 'Outputs appear once the last gun is in place.');
  io.append(h('div', { class: 'io-row' }, ins, outs), waiting);
  const truth = new Truth(io,
    [{ key: 'a', label: 'a' }, { key: 'b', label: 'b' }, { key: 'c', label: 'c' }],
    [{ key: 'cout', label: 'carry' }, { key: 's0', label: 'sum' }], FA_TABLE(c));
  const bench = new Bench(card.querySelector('.bench-slot'), c, {
    inputs: faInputs(state), speed: 5, only: builtUpTo(0), highlight: new Set(steps[0].lines),
    outputNames: { cout: 'carry out', s0: 'sum' },
    onUpdate(m) {
      const t = m.target();
      const bits = { a: t.a1_0, b: t.b1_0, c: t.cin1 };
      for (const k in toggles) toggles[k].set(bits[k], Object.keys(m.wanted).some((w) => w.startsWith(k === 'c' ? 'cin' : k)));
      const complete = step === steps.length - 1;
      const o = m.outputs();
      for (const k in leds) leds[k].set(complete && o[k], complete && m.settled);
      truth.update({ a: m.inputs.a1_0, b: m.inputs.b1_0, c: m.inputs.cin1 }, o, complete && m.settled);
    },
  });
  function go(i) {
    step = Math.max(0, Math.min(steps.length - 1, i));
    dots.forEach((d, j) => { d.classList.toggle('active', j === step); d.classList.toggle('past', j < step); });
    document.getElementById('fa-title').textContent = `Step ${step + 1} of ${steps.length} · ${steps[step].title}`;
    document.getElementById('fa-text').textContent = steps[step].text;
    document.getElementById('fa-prev').disabled = step === 0;
    const next = document.getElementById('fa-next');
    next.disabled = step === steps.length - 1;
    next.textContent = step === steps.length - 2 ? 'last gun →' : 'next gun →';
    card.classList.toggle('complete', step === steps.length - 1);
    waiting.hidden = step === steps.length - 1;
    bench.rebuild({ only: builtUpTo(step), highlight: new Set(steps[step].lines) });
  }
  document.getElementById('fa-prev').addEventListener('click', () => go(step - 1));
  document.getElementById('fa-next').addEventListener('click', () => go(step + 1));
  go(0);
}

// ---------- operands: 4 bit buttons plus a number ----------

function operand(el, color, onChange) {
  let value = 0;
  const bitsEl = el.querySelector('.bits');
  const out = el.querySelector('output');
  const buttons = [3, 2, 1, 0].map((i) => {
    const b = h('button', { class: 'bit', style: `--c:${color}`, title: `bit ${i} (worth ${1 << i})`, onclick: () => set(value ^ (1 << i)) },
      h('span', { class: 'bw' }, String(1 << i)), h('span', { class: 'bv' }, '0'));
    bitsEl.append(b);
    return [i, b];
  });
  el.querySelectorAll('.nudge').forEach((b) => b.addEventListener('click', () => set((value + +b.dataset.d + 16) % 16)));
  function set(v, quiet = false) {
    value = v;
    out.textContent = String(v);
    for (const [i, b] of buttons) {
      const on = (v >> i) & 1;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.querySelector('.bv').textContent = String(on);
    }
    if (!quiet) onChange(v);
  }
  return { set, get: () => value };
}

const num = (n) => (n < 0 ? `−${-n}` : String(n));   // with a real minus sign
const signed = (r, op) => (op === '+' ? r : (r & 16 ? r & 15 : (r & 15) - 16));
const bin = (v, n) => v.toString(2).padStart(n, '0');
const fmt = (n) => n.toLocaleString('en-US');

// ---------- the hero calculator ----------

function mountHero() {
  const c = circuits.adder4;
  const panel = document.getElementById('calc-panel');
  const st = { a: 7, b: 5, op: '+' };
  const A = operand(panel.querySelector('[data-operand="a"]'), 'var(--a)', (v) => { st.a = v; apply(); });
  const B = operand(panel.querySelector('[data-operand="b"]'), 'var(--b)', (v) => { st.b = v; apply(); });
  const opButtons = panel.querySelectorAll('[data-op]');
  opButtons.forEach((b) => b.addEventListener('click', () => { st.op = b.dataset.op; apply(); }));
  const showSeg = sevenSeg(document.getElementById('seg'), 3);
  const bitsBox = document.getElementById('result-bits');
  const outLeds = {};
  for (const [k, label] of [['cout', 'carry'], ['s3', '8'], ['s2', '4'], ['s1', '2'], ['s0', '1']]) {
    outLeds[k] = led(label);
    bitsBox.append(outLeds[k].el);
    if (k === 'cout') bitsBox.append(h('span', { class: 'sep' }));
  }
  const note = document.getElementById('result-note');
  const status = document.getElementById('calc-status');
  panel.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    const [a, bb, op] = b.dataset.preset.split(',');
    st.a = +a; st.b = +bb; st.op = op;
    apply();
  }));

  const tags = [0, 1, 2, 3].map((i) => ({ text: `bit ${i}`, at: c.lines.find((l) => l.id === `a1_${i}`).start, line: `a1_${i}` }));
  const bench = new Bench(document.getElementById('hero-bench'), c, {
    inputs: adderInputs(c.bits, st.a, st.b, st.op), speed: 7, budget: 11, tags,
    outputNames: { s0: 's0 · 1', s1: 's1 · 2', s2: 's2 · 4', s3: 's3 · 8', cout: 'carry out' },
    onUpdate: update,
  });

  let shownFor = null;
  function apply() {
    A.set(st.a, true);
    B.set(st.b, true);
    opButtons.forEach((b) => b.setAttribute('aria-pressed', b.dataset.op === st.op ? 'true' : 'false'));
    bench.setAll(adderInputs(c.bits, st.a, st.b, st.op));
  }

  function update(m) {
    const o = m.outputs();
    const r = decodeSum(o, c.bits);
    const done = m.settled && sameInputs(m.inputs, adderInputs(c.bits, st.a, st.b, st.op));
    for (const k in outLeds) outLeds[k].set(o[k], done);
    const v = signed(r, st.op);
    showSeg(String(v));
    document.getElementById('seg').classList.toggle('final', done);
    const sym = st.op === '+' ? '+' : '−';
    const expect = st.op === '+' ? st.a + st.b : st.a - st.b;
    if (done) {
      const ok = v === expect;
      const bits = `${o.cout ? 1 : 0} ${bin(r & 15, 4)}`;
      if (st.op === '+') {
        note.innerHTML = `${st.a} + ${st.b}: the board's output bits read <b class="mono">${bits}</b>` +
          (o.cout ? ', and the carry out is the fifth bit (16).' : '.');
      } else {
        note.innerHTML = `${st.a} − ${st.b} is computed as ${st.a} + ¬${st.b} + 1. Output <b class="mono">${bits}</b>: ` +
          (o.cout ? 'carry out 1 means no borrow, so the 4 bits are the answer.'
            : `carry out 0 means a borrow, so <span class="mono">${bin(r & 15, 4)}</span> is ${num(v)} in 4-bit two's complement.`);
      }
      status.className = `calc-status ${ok ? 'ok' : 'bad'}`;
      status.innerHTML = ok
        ? `<b>✓ ${st.a} ${sym} ${st.b} = ${num(v)}</b>, read off the board. Outputs are final ${fmt(c.settle)} generations after an input changes.`
        : `<b>✗ the board says ${num(v)}, expected ${num(expect)}</b>`;
      shownFor = { ...st };
    } else {
      note.textContent = shownFor ? '' : 'Waiting for the gliders…';
      const left = Math.max(0, m.readyAt - m.generation);
      status.className = 'calc-status busy';
      status.innerHTML = m.pending
        ? '<b>Flipping input switches</b> (each waits for a gap between gliders)…'
        : `<b>Computing ${st.a} ${sym} ${st.b}</b>: gliders in flight, final in ${fmt(left)} generations` +
          '<span class="sub">The guaranteed time is the worst case, where a carry ripples through all four slices.</span>';
      if (shownFor && !sameInputs(shownFor, st)) { note.textContent = ''; shownFor = null; }
    }
  }
  apply();
}

// ---------- ripple-carry: add slices one at a time ----------

function mountRipple() {
  const card = document.getElementById('rc-card');
  const c = circuits.adder4;
  const sliceOf = (id) => +id.split('_').pop();
  const built = (k) => new Set(c.lines.filter((l) => sliceOf(l.id) < k).map((l) => l.id));
  const st = { a: 15, b: 1, op: '+' };
  let k = 4;
  const stepper = document.getElementById('rc-steps');
  const dots = [1, 2, 3, 4].map((n) => {
    const b = h('button', { class: 'dot wide', onclick: () => go(n) }, n === 1 ? '1 slice' : `${n} slices`);
    stepper.append(b);
    return b;
  });
  const io = card.querySelector('.io');
  const mk = (name, color) => {
    const wrap = h('div', { class: 'operand mini' }, h('div', { class: 'op-name' }, name), h('div', { class: 'bits' }),
      h('div', { class: 'op-num' }, h('button', { class: 'nudge', 'data-d': '-1' }, '−'), h('output', {}, '0'), h('button', { class: 'nudge', 'data-d': '1' }, '+')));
    return wrap;
  };
  const aEl = mk('A'), bEl = mk('B');
  const opEl = h('div', { class: 'opsel mini' },
    h('button', { 'data-op': '+', 'aria-pressed': 'true' }, '+'),
    h('button', { 'data-op': '-', 'aria-pressed': 'false' }, '−'));
  const leds = {};
  const ledRow = h('div', { class: 'result-bits' });
  for (const [key, label] of [['cout', 'carry'], ['s3', '8'], ['s2', '4'], ['s1', '2'], ['s0', '1']]) {
    leds[key] = led(label);
    ledRow.append(leds[key].el);
    if (key === 'cout') ledRow.append(h('span', { class: 'sep' }));
  }
  const readout = h('p', { class: 'readout' });
  io.append(h('div', { class: 'io-group' }, h('h5', {}, 'inputs'), aEl, opEl, bEl),
    h('div', { class: 'io-group' }, h('h5', {}, 'outputs'), ledRow, readout));
  const A = operand(aEl, 'var(--a)', (v) => { st.a = v; apply(); });
  const B = operand(bEl, 'var(--b)', (v) => { st.b = v; apply(); });
  opEl.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { st.op = b.dataset.op; apply(); }));
  const tags = [0, 1, 2, 3].map((i) => ({ text: `bit ${i}`, at: c.lines.find((l) => l.id === `a1_${i}`).start, line: `a1_${i}` }));
  const bench = new Bench(card.querySelector('.bench-slot'), c, {
    inputs: adderInputs(c.bits, st.a, st.b, st.op), speed: 8, budget: 11, only: built(k), tags,
    outputNames: { s0: 's0', s1: 's1', s2: 's2', s3: 's3', cout: 'carry out' },
    onUpdate(m) {
      const o = m.outputs();
      const probes = c.probes;
      for (const key in leds) {
        const has = bench.only.has(probes[key].line);
        leds[key].el.classList.toggle('absent', !has);
        leds[key].set(has && o[key], m.settled);
      }
      if (k < 4) readout.textContent = `With ${k} slice${k > 1 ? 's' : ''}, the low ${k} sum bit${k > 1 ? 's are' : ' is'} computed; the carry runs into an eater.`;
      else if (m.settled) {
        const r = decodeSum(o, c.bits);
        readout.innerHTML = `Board result: <b class="mono">${o.cout ? 1 : 0} ${bin(r & 15, 4)}</b> = <b>${num(signed(r, st.op))}</b>`;
      } else readout.textContent = 'Carry rippling…';
    },
  });
  function apply() {
    A.set(st.a, true);
    B.set(st.b, true);
    opEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.op === st.op ? 'true' : 'false'));
    bench.setAll(adderInputs(c.bits, st.a, st.b, st.op));
  }
  function go(n) {
    k = n;
    dots.forEach((d, j) => { d.classList.toggle('active', j + 1 === k); d.classList.toggle('past', j + 1 < k); });
    const hl = new Set(c.lines.filter((l) => sliceOf(l.id) === k - 1).map((l) => l.id));
    bench.rebuild({ only: built(k), highlight: k < 4 ? hl : null });
  }
  apply();
  go(4);
}

// ---------- numbers ----------

function mountStats() {
  const c = circuits.adder4;
  const items = [
    [`${c.size[0]} × ${c.size[1]}`, 'cells on the board'],
    [String(c.stats.guns), 'glider guns'],
    [String(c.stats.crossings), 'collisions (gates)'],
    [String(c.stats.eaters + c.inputs.length), 'eaters, incl. input switches'],
    [fmt(c.settle), 'generations, worst case'],
    ['512 / 512', 'add & subtract cases pass'],
  ];
  document.getElementById('stats').append(...items.map(([n, l]) => h('div', { class: 'stat' }, h('b', {}, n), h('span', {}, l))));
}

// The nav gets its bottom rule once the page scrolls, as on the website.
function mountNav() {
  const nav = document.querySelector('nav.site');
  const onScroll = () => nav.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

mountNav();
mountHero();
document.querySelectorAll('[data-gate]').forEach(mountGate);
mountFullAdder();
mountRipple();
mountStats();
