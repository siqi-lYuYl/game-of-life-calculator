// life.js: a bit-packed Conway's Game of Life engine (B3/S23).
//
// Each row of the board is stored as 32-bit words, one bit per cell, so one
// pass of bitwise operations updates 32 cells at once. The neighbour count is
// done with a bit-sliced adder (half adders and full adders on whole words),
// the same idea as a ripple-carry adder: every bit position is its own column.
//
// The board is finite with a dead border: cells outside it are always 0.
// One padding word sits on each side of every row and one padding row above
// and below, so the inner loop never needs a bounds check.

export class Life {
  constructor(width, height) {
    this.w = Math.ceil(width / 32) * 32;
    this.h = height;
    this.wpr = this.w >>> 5;          // words per row (without padding)
    this.stride = this.wpr + 2;        // words per row (with padding)
    this.size = this.stride * (this.h + 2);
    this.cells = new Int32Array(this.size);
    this.next = new Int32Array(this.size);
    this.generation = 0;
  }

  index(x, y) {
    return (y + 1) * this.stride + (x >>> 5) + 1;
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  get(x, y) {
    if (!this.inBounds(x, y)) return 0;
    return (this.cells[this.index(x, y)] >>> (x & 31)) & 1;
  }

  set(x, y, v = 1) {
    if (!this.inBounds(x, y)) return;
    const i = this.index(x, y);
    const m = 1 << (x & 31);
    if (v) this.cells[i] |= m;
    else this.cells[i] &= ~m;
  }

  clear() {
    this.cells.fill(0);
    this.generation = 0;
  }

  // Place a list of [x, y] cells offset by (dx, dy).
  place(cells, dx = 0, dy = 0) {
    for (const [x, y] of cells) this.set(x + dx, y + dy, 1);
    return this;
  }

  // Clear every cell inside the rectangle [x0, x1) x [y0, y1).
  clearRect(x0, y0, x1, y1) {
    for (let y = Math.max(0, y0); y < Math.min(this.h, y1); y++)
      for (let x = Math.max(0, x0); x < Math.min(this.w, x1); x++) this.set(x, y, 0);
  }

  step(n = 1) {
    const S = this.stride, H = this.h, WPR = this.wpr;
    for (let g = 0; g < n; g++) {
      const a = this.cells, b = this.next;
      for (let y = 1; y <= H; y++) {
        let i = y * S + 1;
        const end = i + WPR;
        for (; i < end; i++) {
          const u = a[i - S], c = a[i], d = a[i + S];
          // Skip the common case of an empty 3x3 block of words.
          if ((u | c | d | a[i - S - 1] | a[i - 1] | a[i + S - 1] | a[i - S + 1] | a[i + 1] | a[i + S + 1]) === 0) {
            b[i] = 0;
            continue;
          }
          // West neighbour of bit j is bit j-1: shift left, pull bit 31 from the word on the left.
          const uw = (u << 1) | (a[i - S - 1] >>> 31), ue = (u >>> 1) | (a[i - S + 1] << 31);
          const cw = (c << 1) | (a[i - 1] >>> 31), ce = (c >>> 1) | (a[i + 1] << 31);
          const dw = (d << 1) | (a[i + S - 1] >>> 31), de = (d >>> 1) | (a[i + S + 1] << 31);
          // Row above: full adder of three bits -> (s1, c1).
          const s1 = uw ^ u ^ ue, c1 = (uw & u) | (ue & (uw ^ u));
          // Row below: full adder -> (s2, c2).
          const s2 = dw ^ d ^ de, c2 = (dw & d) | (de & (dw ^ d));
          // Own row (two neighbours): half adder -> (s3, c3).
          const s3 = cw ^ ce, c3 = cw & ce;
          // Add the three ones-bits: x0 is the ones bit of the total, x1 a carry.
          const x0 = s1 ^ s2 ^ s3, x1 = (s1 & s2) | (s3 & (s1 ^ s2));
          // Total = x0 + 2*(c1 + c2 + c3 + x1). Count is 2 or 3 iff exactly one twos-bit is set.
          const p = c1 ^ c2, q = c3 ^ x1;
          const twoOrThree = (p ^ q) & ~((c1 & c2) | (c3 & x1));
          // 3 neighbours -> born or survives; 2 neighbours -> survives only if alive.
          b[i] = twoOrThree & (x0 | c);
        }
      }
      this.next = a;
      this.cells = b;
      this.generation++;
    }
    return this;
  }

  population() {
    let n = 0;
    const a = this.cells;
    for (let i = 0; i < a.length; i++) {
      let v = a[i];
      if (v === 0) continue;
      v = v - ((v >>> 1) & 0x55555555);
      v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
      n += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
    }
    return n;
  }

  // Live cells inside [x0, x1) x [y0, y1).
  countRect(x0, y0, x1, y1) {
    let n = 0;
    for (let y = Math.max(0, y0); y < Math.min(this.h, y1); y++)
      for (let x = Math.max(0, x0); x < Math.min(this.w, x1); x++) n += this.get(x, y);
    return n;
  }

  // All live cells as [x, y] pairs (optionally restricted to a rectangle).
  liveCells(x0 = 0, y0 = 0, x1 = this.w, y1 = this.h) {
    const out = [];
    const a = this.cells;
    for (let y = Math.max(0, y0); y < Math.min(this.h, y1); y++) {
      const row = (y + 1) * this.stride + 1;
      for (let k = Math.max(0, x0 >> 5); k <= Math.min(this.wpr - 1, (x1 - 1) >> 5); k++) {
        let v = a[row + k];
        while (v !== 0) {
          const bit = 31 - Math.clz32(v & -v);
          const x = (k << 5) + bit;
          if (x >= x0 && x < x1) out.push([x, y]);
          v &= v - 1;
        }
      }
    }
    return out;
  }

  clone() {
    const c = new Life(this.w, this.h);
    c.cells.set(this.cells);
    c.generation = this.generation;
    return c;
  }

  equals(other) {
    if (other.size !== this.size) return false;
    for (let i = 0; i < this.size; i++) if (this.cells[i] !== other.cells[i]) return false;
    return true;
  }
}

// ---------- RLE and cell-list helpers ----------

export function parseRLE(text) {
  const cells = [];
  let x = 0, y = 0, count = '';
  const body = text
    .split('\n')
    .filter((l) => !l.startsWith('#') && !/^\s*x\s*=/.test(l))
    .join('');
  for (const ch of body) {
    if (ch >= '0' && ch <= '9') { count += ch; continue; }
    const n = count === '' ? 1 : parseInt(count, 10);
    count = '';
    if (ch === 'b' || ch === '.') x += n;
    else if (ch === 'o' || ch === 'A') { for (let i = 0; i < n; i++) cells.push([x + i, y]); x += n; }
    else if (ch === '$') { y += n; x = 0; }
    else if (ch === '!') break;
  }
  return cells;
}

export function toRLE(cells) {
  if (cells.length === 0) return 'x = 0, y = 0, rule = B3/S23\n!';
  const b = bounds(cells);
  const set = new Set(cells.map(([x, y]) => `${x - b.x0},${y - b.y0}`));
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
  const rows = [];
  for (let y = 0; y < h; y++) {
    let row = '', run = 0, cur = null;
    const flush = () => { if (run > 0) row += (run > 1 ? run : '') + cur; };
    for (let x = 0; x < w; x++) {
      const c = set.has(`${x},${y}`) ? 'o' : 'b';
      if (c === cur) run++;
      else { flush(); cur = c; run = 1; }
    }
    if (cur === 'o') flush();
    rows.push(row);
  }
  // Merge empty rows into $ counts.
  let out = '', blank = 0;
  rows.forEach((r, i) => {
    if (i > 0) blank++;
    if (r !== '' || i === rows.length - 1) {
      if (i > 0) out += (blank > 1 ? blank : '') + '$';
      out += r;
      blank = 0;
    }
  });
  const lines = [];
  for (let i = 0; i < out.length; i += 70) lines.push(out.slice(i, i + 70));
  return `x = ${w}, y = ${h}, rule = B3/S23\n${lines.join('\n')}!`;
}

export function bounds(cells) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of cells) {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

export function translate(cells, dx, dy) {
  return cells.map(([x, y]) => [x + dx, y + dy]);
}

// Orientation transforms about the origin. Combine with normalize() to re-anchor.
export const transforms = {
  id: ([x, y]) => [x, y],
  flipX: ([x, y]) => [-x, y],
  flipY: ([x, y]) => [x, -y],
  rot180: ([x, y]) => [-x, -y],
  swap: ([x, y]) => [y, x],          // reflect in the main diagonal
  rot90: ([x, y]) => [-y, x],
  rot270: ([x, y]) => [y, -x],
  antiswap: ([x, y]) => [-y, -x],    // reflect in the anti-diagonal
};

export function transform(cells, name) {
  return cells.map(transforms[name]);
}

export function normalize(cells) {
  const b = bounds(cells);
  return translate(cells, -b.x0, -b.y0);
}

// Run a pattern in isolation for n generations and return its cells.
export function evolve(cells, n, margin = 8) {
  const b = bounds(cells);
  const pad = margin + Math.ceil(n / 2) + 2;
  const w = b.x1 - b.x0 + 1 + 2 * pad, h = b.y1 - b.y0 + 1 + 2 * pad;
  const L = new Life(w, h);
  L.place(cells, pad - b.x0, pad - b.y0);
  L.step(n);
  return translate(L.liveCells(), b.x0 - pad, b.y0 - pad);
}
