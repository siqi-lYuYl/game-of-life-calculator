// circuit.js: compile a glider-logic circuit description into a Life pattern.
//
// The model is a "crossbar". Every signal is a straight glider stream fired by
// a Gosper gun:
//   row   streams head south-east; lane v = x - y, position u = x + y (increasing)
//   up    streams head north-east; lane u = x + y, position v = x - y (increasing)
//   down  streams head south-west; lane u = x + y, position v = x - y (decreasing)
// A row and a column that overlap cross, and every crossing is a gate:
//   'A' (annihilate): each glider kills the glider it meets.
//       out_row = row AND NOT col,  out_col = col AND NOT row
//   'H' (halve): the survivor's glider and the consumed stream's glider leave a
//       small still life that the consumed stream's next glider deletes.
//       out_consumed = consumed AND NOT survivor
//       out_survivor = survivor, thinned to every other glider.
// Lines end in an eater, at a probe (an eater after a detector), or by being
// consumed: crossing a stream that is always full, so nothing gets past.
import { Life, bounds } from './life.js';
import { placeGun, placeEater, placeGlider, gunInfo, variantsFor, mod } from './components.js';
import { crossingClass, PERIOD } from './streams.js';
import CROSSINGS from './crossings.js';

export const AXES = {
  row: { dir: 'SE', fwd: 1, laneIsDiff: true },
  up: { dir: 'NE', fwd: 1, laneIsDiff: false },
  down: { dir: 'SW', fwd: -1, laneIsDiff: false },
};

const GUN_SPAN = 34;      // body length along the direction of travel
const ALLOWED = {
  A: new Set(CROSSINGS.annihilate.map((c) => c.key)),
  H: new Set(CROSSINGS.halve.map((c) => c.key)),
};

// Cell coordinates of a (lane, along) point on an axis.
export function toXY(axis, lane, along) {
  // row: lane = x - y, along = x + y ; columns: lane = x + y, along = x - y
  if (AXES[axis].laneIsDiff) return [(along + lane) / 2, (along - lane) / 2];
  return [(lane + along) / 2, (lane - along) / 2];
}

export function analyse(design) {
  const lines = new Map(design.lines.map((l) => [l.id, { ...l, ax: AXES[l.axis] }]));
  for (const l of lines.values()) {
    if (!l.ax) throw new Error(`line ${l.id}: unknown axis ${l.axis}`);
    l.lo = Math.min(l.from, l.to);
    l.hi = Math.max(l.from, l.to);
    l.crossings = [];
  }
  const halves = new Map((design.halves || []).map((h) => [`${h.survivor}|${h.consumed}`, h]));
  const crossings = [];
  const rows = [...lines.values()].filter((l) => l.axis === 'row');
  const cols = [...lines.values()].filter((l) => l.axis !== 'row');
  for (const r of rows)
    for (const c of cols) {
      if (!(c.lane > r.lo && c.lane < r.hi && r.lane > c.lo && r.lane < c.hi)) continue;
      let type = 'A', first = r, second = c;
      if (halves.has(`${c.id}|${r.id}`)) { type = 'H'; first = c; second = r; }
      else if (halves.has(`${r.id}|${c.id}`)) { type = 'H'; first = r; second = c; }
      const x = { type, first: first.id, second: second.id, row: r.id, col: c.id, u: c.lane, v: r.lane };
      crossings.push(x);
      r.crossings.push(x);
      c.crossings.push(x);
    }
  // Order each line's crossings in its direction of travel.
  for (const l of lines.values()) {
    const pos = (x) => (l.axis === 'row' ? x.u : x.v);
    l.crossings.sort((a, b) => l.ax.fwd * (pos(a) - pos(b)));
  }
  for (const h of halves.values())
    if (!crossings.some((x) => x.type === 'H' && x.first === h.survivor && x.second === h.consumed))
      throw new Error(`declared halving crossing ${h.survivor}/${h.consumed} does not exist`);
  return { lines, crossings };
}

// ---------- logic ----------
// Stream values: 0 (empty), 1 (full P30 stream), 'h' (every other glider).
function crossOut(type, mine, other, iAmFirst) {
  if (type === 'A') {
    if ((mine === 'h' && other !== 0) || (other === 'h' && mine !== 0)) return { bad: 'half-rate stream in an annihilating crossing' };
    return { v: mine && !other ? mine : 0 };
  }
  // H: first = survivor, second = consumed.
  if (iAmFirst) {
    if (other === 'h') return { bad: 'half-rate consumed stream' };
    if (!mine) return { v: 0 };
    if (!other) return { v: mine };
    return { v: mine === 1 ? 'h' : 0 };
  }
  if (mine === 'h') return { bad: 'half-rate consumed stream' };
  return { v: other ? 0 : mine };
}

export function evaluate(an, inputs) {
  const { lines } = an;
  const memo = new Map();
  const visiting = new Set();
  const problems = [];
  // Value of line `id` just after its crossing number i (i = -1: at the gun).
  function after(id, i) {
    const key = `${id}#${i}`;
    if (memo.has(key)) return memo.get(key);
    if (visiting.has(key)) throw new Error(`combinational loop at ${key}`);
    visiting.add(key);
    const l = lines.get(id);
    let v;
    if (i < 0) {
      if (l.source === 'gun') v = 1;
      else if (l.source?.input) {
        if (!(l.source.input in inputs)) throw new Error(`missing input ${l.source.input}`);
        v = inputs[l.source.input] ? 1 : 0;
      } else throw new Error(`line ${id}: bad source`);
    } else {
      const x = l.crossings[i];
      const otherId = x.row === id ? x.col : x.row;
      const other = lines.get(otherId);
      const j = other.crossings.indexOf(x);
      const mine = after(id, i - 1), theirs = after(otherId, j - 1);
      const r = crossOut(x.type, mine, theirs, x.first === id);
      if (r.bad) { problems.push(`${r.bad} at ${x.row} x ${x.col}`); v = 0; }
      else v = r.v;
    }
    visiting.delete(key);
    memo.set(key, v);
    return v;
  }
  const probes = {};
  const ends = {};
  for (const l of lines.values()) {
    // Value where the line ends (after all its crossings), and at its probe.
    ends[l.id] = after(l.id, l.crossings.length - 1);
    if (l.probe) {
      const pos = (x) => (l.axis === 'row' ? x.u : x.v);
      let k = -1;
      l.crossings.forEach((x, i) => { if (l.ax.fwd * (pos(x) - l.probe.at) < 0) k = i; });
      probes[l.probe.name] = after(l.id, k);
    }
  }
  return { probes, ends, problems, valueAfter: after };
}

// Check that lines declared as consumed really carry nothing past their end.
export function checkLogic(an, allInputs) {
  const issues = [];
  for (const inputs of allInputs) {
    const ev = evaluate(an, inputs);
    for (const p of ev.problems) issues.push(`${JSON.stringify(inputs)}: ${p}`);
    for (const l of an.lines.values()) {
      if (l.end === 'consumed' && ev.ends[l.id]) issues.push(`${JSON.stringify(inputs)}: ${l.id} declared consumed but carries ${ev.ends[l.id]}`);
      if (l.end === 'open' && ev.ends[l.id]) issues.push(`${JSON.stringify(inputs)}: ${l.id} runs off the edge carrying ${ev.ends[l.id]}`);
    }
  }
  return issues;
}

// ---------- timing ----------
// Choose for every line a timing t (mod 30) and lane parity q (0/1) so every
// crossing lands in a verified class.
export function solveTiming(an, { seed = 1 } = {}) {
  const { lines, crossings } = an;
  const ids = [...lines.keys()];
  // Class offsets for each crossing and each (q_first, q_second).
  for (const x of crossings) {
    const f = lines.get(x.first), s = lines.get(x.second);
    x.table = [];
    for (let qf = 0; qf < 2; qf++)
      for (let qs = 0; qs < 2; qs++) {
        const gf = placeGlider({ dir: f.ax.dir, lane: f.lane + qf, time: 0, along: s.lane });
        const gs = placeGlider({ dir: s.ax.dir, lane: s.lane + qs, time: 0, along: f.lane });
        const [dt, par] = crossingClass(gf, f.ax.dir, gs, s.ax.dir).split(',').map(Number);
        const ok = [];
        for (let d = 0; d < PERIOD; d++) if (ALLOWED[x.type].has(`${mod(dt + d, PERIOD)},${par}`)) ok.push(d);
        x.table.push({ qf, qs, ok: new Set(ok) }); // allowed values of t_second - t_first
      }
  }
  // Fixed choices from the design (e.g. lanes that must keep parity).
  const order = [];
  const seen = new Set();
  // Breadth-first from the most connected line, so constraints bite early.
  const deg = (id) => lines.get(id).crossings.length;
  const pending = [...ids].sort((a, b) => deg(b) - deg(a));
  while (pending.length) {
    const start = pending.find((id) => !seen.has(id));
    if (!start) break;
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const id = queue.shift();
      order.push(id);
      for (const x of lines.get(id).crossings) {
        const o = x.row === id ? x.col : x.row;
        if (!seen.has(o)) { seen.add(o); queue.push(o); }
      }
    }
    pending.splice(0, pending.length, ...pending.filter((id) => !seen.has(id)));
  }
  const t = new Map(), q = new Map();
  let rnd = seed;
  const rand = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let steps = 0;
  function consistent(id) {
    for (const x of lines.get(id).crossings) {
      if (!t.has(x.first) || !t.has(x.second)) continue;
      const row = x.table.find((e) => e.qf === q.get(x.first) && e.qs === q.get(x.second));
      if (!row.ok.has(mod(t.get(x.second) - t.get(x.first), PERIOD))) return false;
    }
    return true;
  }
  function search(k) {
    if (k === order.length) return true;
    if (++steps > 2e6) throw new Error('timing search gave up');
    const id = order[k];
    const l = lines.get(id);
    const qs = l.fixedParity !== undefined ? [l.fixedParity] : rand() < 0.5 ? [0, 1] : [1, 0];
    const offset = Math.floor(rand() * PERIOD);
    for (const qq of qs)
      for (let d = 0; d < PERIOD; d++) {
        const tt = k === 0 ? 0 : (d + offset) % PERIOD;
        q.set(id, qq); t.set(id, tt);
        if (consistent(id) && search(k + 1)) return true;
        if (k === 0) break;
      }
    t.delete(id); q.delete(id);
    return false;
  }
  if (!search(0)) throw new Error('no consistent timing exists for this layout');
  return { t, q, steps };
}

// ---------- build ----------
export function build(design, inputs, timing, an = analyse(design)) {
  const parts = [];
  for (const l of an.lines.values()) {
    const lane = l.lane + timing.q.get(l.id);
    const time = timing.t.get(l.id);
    // `from` is where the stream leaves the gun: the body sits behind it.
    const alongMin = l.ax.fwd > 0 ? l.from - GUN_SPAN : l.from;
    const gun = placeGun({ dir: l.ax.dir, lane, time, along: alongMin, variant: l.variant ?? 0 });
    parts.push({ line: l.id, role: l.source === 'gun' ? 'gun' : 'input', ...gun });
    if (l.source?.input && !inputs[l.source.input]) {
      // Input switch: an eater just in front of the gun blocks the stream (bit = 0).
      parts.push({ line: l.id, role: 'switch', ...placeEater({ dir: l.ax.dir, lane, along: l.from + l.ax.fwd * (l.switchAt ?? 14) }) });
    }
    // Every stream ends in an eater. For a consumed stream it only catches
    // stray gliders from start-up, and it keeps partial builds tidy.
    parts.push({ line: l.id, role: 'eater', ...placeEater({ dir: l.ax.dir, lane, along: l.to }) });
  }
  const cells = parts.flatMap((p) => p.cells);
  return { parts, cells };
}

// Geometry check: no stream may run into a gun or eater other than its own.
export function checkGeometry(an, built, timing) {
  const issues = [];
  const margin = 3;
  for (const l of an.lines.values()) {
    const lane = l.lane + timing.q.get(l.id);
    for (const p of built.parts) {
      if (p.line === l.id) continue;
      for (const [x, y] of p.cells) {
        const cl = l.ax.laneIsDiff ? x - y : x + y;
        const ca = l.ax.laneIsDiff ? x + y : x - y;
        if (Math.abs(cl - lane) <= 4 + margin && ca >= l.lo - margin && ca <= l.hi + margin) {
          issues.push(`line ${l.id} runs into ${p.role} of ${p.line} near (${x},${y})`);
          break;
        }
      }
    }
  }
  // Bodies of different parts must not touch each other.
  const owner = new Map();
  built.parts.forEach((p, i) => {
    for (const [x, y] of p.cells) owner.set(`${x},${y}`, i);
  });
  const reported = new Set();
  built.parts.forEach((p, i) => {
    for (const [x, y] of p.cells)
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const j = owner.get(`${x + dx},${y + dy}`);
          if (j === undefined || j === i) continue;
          const q = built.parts[j];
          if (p.line === q.line && (p.role === 'switch' || q.role === 'switch')) continue;
          const key = i < j ? `${i}|${j}` : `${j}|${i}`;
          if (reported.has(key)) continue;
          reported.add(key);
          issues.push(`${p.role} of ${p.line} touches ${q.role} of ${q.line} near (${x},${y})`);
        }
  });
  return issues;
}

// Probe regions in cell coordinates.
export function probeBoxes(an, timing) {
  const out = {};
  for (const l of an.lines.values()) {
    if (!l.probe) continue;
    const lane = l.lane + timing.q.get(l.id);
    const [x, y] = toXY(l.axis, lane, l.probe.at);
    out[l.probe.name] = { x0: Math.floor(x) - 5, y0: Math.floor(y) - 5, x1: Math.floor(x) + 6, y1: Math.floor(y) + 6, line: l.id };
  }
  return out;
}

// Generations until every stream has settled: the longest chain of stream
// segments, at 2 generations per lane unit, plus slack.
export function settleTime(an) {
  const { lines } = an;
  const memo = new Map();
  function arrive(id, i) {
    // Time for line id's front to reach its crossing i, counting upstream delays.
    const key = `${id}#${i}`;
    if (memo.has(key)) return memo.get(key);
    memo.set(key, 0);
    const l = lines.get(id);
    const pos = (x) => (l.axis === 'row' ? x.u : x.v);
    const at = i < 0 ? l.from : pos(l.crossings[i]);
    let best = 2 * Math.abs(at - l.from) + 60;
    for (let k = 0; k < Math.min(i + 1, l.crossings.length); k++) {
      const x = l.crossings[k];
      const o = x.row === id ? x.col : x.row;
      const ol = lines.get(o);
      const j = ol.crossings.indexOf(x);
      best = Math.max(best, arrive(o, j) + 2 * Math.abs(at - pos(x)) + 40);
    }
    memo.set(key, best);
    return best;
  }
  let worst = 0;
  for (const l of lines.values()) {
    const end = l.probe ? l.probe.at : l.to;
    const pos = (x) => (l.axis === 'row' ? x.u : x.v);
    let i = -1;
    l.crossings.forEach((x, k) => { if (l.ax.fwd * (pos(x) - end) < 0) i = k; });
    const lastPos = i < 0 ? l.from : pos(l.crossings[i]);
    worst = Math.max(worst, arrive(l.id, i) + 2 * Math.abs(end - lastPos));
  }
  return worst + 120;
}

// Run a compiled circuit and read every probe: 1 if any glider crosses the
// probe box during a 120-generation window after the circuit has settled.
export function runCircuit(built, probes, { settle, window = 120, pad = 40 } = {}) {
  const b = bounds(built.cells);
  const w = b.x1 - b.x0 + 1 + 2 * pad, h = b.y1 - b.y0 + 1 + 2 * pad;
  const L = new Life(w, h);
  L.place(built.cells, pad - b.x0, pad - b.y0);
  L.step(settle);
  const seen = Object.fromEntries(Object.keys(probes).map((k) => [k, 0]));
  for (let g = 0; g < window; g += 2) {
    for (const [k, p] of Object.entries(probes)) {
      if (seen[k]) continue;
      if (L.countRect(p.x0 + pad - b.x0, p.y0 + pad - b.y0, p.x1 + pad - b.x0, p.y1 + pad - b.y0) > 0) seen[k] = 1;
    }
    L.step(2);
  }
  return { probes: seen, life: L, offset: [pad - b.x0, pad - b.y0] };
}
