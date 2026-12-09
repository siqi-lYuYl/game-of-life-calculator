// viewer.js: draw a running circuit on a canvas, and the "bench" around it
// (play/pause, speed, step, restart, skip to the result, pan and zoom).
//
// Cells are coloured by the wire they sit on: every line of the circuit
// paints a band along its lane into a colour map once, and each live cell
// takes the colour under it. The simulation itself knows nothing of this.
import { Machine } from './runtime.js';

export const COLORS = {
  x: '#38bdf8', y: '#f472b6', a: '#38bdf8', b: '#f472b6',
  c1: '#fbbf24', c0: '#fb923c', gate: '#a78bfa', sum: '#4ade80',
  eater: '#8a8579', switch: '#f43f5e', other: '#e8e6e0',
};
const GROUPS = ['x', 'y', 'a', 'b', 'c1', 'c0', 'gate', 'sum'];
const BG = '#0f0f0e'; // the website's warm dark neutrals, so only the signals are neon
const R = Math.SQRT1_2;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgba = (hex, a) => `rgba(${rgb(hex).join(',')},${a})`;
const pack = ([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;

// Palette: 0 debris, 1 eater, 2 switch, then a stream and a gun shade per group.
const PALETTE = new Uint32Array(3 + 2 * GROUPS.length);
PALETTE[0] = pack(rgb(COLORS.other));
PALETTE[1] = pack(rgb(COLORS.eater));
PALETTE[2] = pack(rgb(COLORS.switch));
GROUPS.forEach((g, i) => {
  const c = rgb(COLORS[g]);
  PALETTE[3 + 2 * i] = pack(c);
  PALETTE[4 + 2 * i] = pack(c.map((v) => Math.round(v * 0.55 + 12)));
});

function boxOf(cells, m = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of cells) {
    if (x < x0) x0 = x; if (y < y0) y0 = y;
    if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  return [x0 - m, y0 - m, x1 + m, y1 + m];
}

const maps = new Map();
function colorMap(circuit) {
  if (maps.has(circuit.key)) return maps.get(circuit.key);
  const [W, H] = circuit.size;
  const map = new Uint8Array(W * H);
  const put = (x, y, v) => { if (x >= 0 && y >= 0 && x < W && y < H) map[y * W + x] = v; };
  const group = {};
  for (const l of circuit.lines) {
    const gi = Math.max(0, GROUPS.indexOf(l.color));
    group[l.id] = gi;
    const [sx, sy] = l.start, [ex, ey] = l.end;
    // Rows (SE) keep x - y fixed; columns (NE/SW) keep x + y fixed.
    const row = l.axis === 'row';
    const lane = row ? sx - sy : sx + sy;
    const a0 = Math.min(row ? sx + sy : sx - sy, row ? ex + ey : ex - ey) - 10;
    const a1 = Math.max(row ? sx + sy : sx - sy, row ? ex + ey : ex - ey) + 10;
    for (let t = a0; t <= a1; t++) {
      for (let d = lane - 4; d <= lane + 4; d++) {
        if ((t + d) & 1) continue;
        const s = row ? t : d, v = row ? d : t;   // s = x + y, v = x - y
        put((s + v) / 2, (s - v) / 2, 3 + 2 * gi);
      }
    }
  }
  for (const p of circuit.parts) {
    const v = p.role === 'switch' ? 2 : p.kind === 'eater' ? 1 : 4 + 2 * (group[p.line] ?? 6);
    const [x0, y0, x1, y1] = boxOf(p.cells, p.kind === 'gun' ? 3 : 1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, v);
  }
  maps.set(circuit.key, map);
  return map;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

export class Viewer {
  constructor(canvas, circuit, { only = null, highlight = null, labels = true, outputNames = {}, tags = [], rotated = 'auto' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.buf = document.createElement('canvas');
    this.bctx = this.buf.getContext('2d');
    this.circuit = circuit;
    this.map = colorMap(circuit);
    this.only = only;
    this.highlight = highlight;
    this.labels = labels;
    this.outputNames = outputNames;
    this.tags = tags;
    this.cam = { z: 1, ox: 0, oy: 0 };
    // Rotated 45°: south-east rows run left to right and the columns run
    // up and down, so a circuit reads like a schematic. Cells become diamonds.
    // 'auto' picks it for landscape canvases; portrait ones keep the Life grid.
    this.rot = rotated;
    this.userMoved = false;
    this.dirty = true;
    this.hover = null;
    this.glow = 'filter' in this.ctx;
    this.contentPts = circuit.parts.flatMap((p) => p.cells).concat(circuit.lines.flatMap((l) => [l.start, l.end]));
    this.lineById = Object.fromEntries(circuit.lines.map((l) => [l.id, l]));
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.bindPointer();
  }

  setBuild(only, highlight) {
    this.only = only;
    this.highlight = highlight;
    this.dirty = true;
  }

  has(id) { return !this.only || this.only.has(id); }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // Full device resolution, but at most ~2.5 M pixels: every frame rewrites them all.
    this.dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.5e6 / (r.width * r.height))));
    const W = Math.round(r.width * this.dpr), H = Math.round(r.height * this.dpr);
    if (W === this.canvas.width && H === this.canvas.height && this.img) return;
    const old = this.canvas.width ? [this.canvas.width, this.canvas.height] : null;
    this.canvas.width = this.buf.width = W;
    this.canvas.height = this.buf.height = H;
    this.img = this.bctx.createImageData(W, H);
    if (this.rot === 'auto') { this.rot = W >= H * 0.9; this.onRotate?.(this.rot); }
    this.u32 = new Uint32Array(this.img.data.buffer);
    if (!this.userMoved || !old) this.fit();
    else { this.cam.ox += (W - old[0]) / 2; this.cam.oy += (H - old[1]) / 2; }
    this.dirty = true;
  }

  fit() {
    let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
    for (const [x, y] of this.contentPts) {
      const a = this.rot ? (x + y + 1) * R : x + 0.5, b = this.rot ? (y - x) * R : y + 0.5;
      if (a < a0) a0 = a; if (a > a1) a1 = a;
      if (b < b0) b0 = b; if (b > b1) b1 = b;
    }
    // Leave room on the right for the probes' LED tags.
    const W = this.canvas.width, H = this.canvas.height, d = this.dpr;
    const [l, r, t, b] = [14 * d, (Object.keys(this.circuit.probes).length ? 92 : 14) * d, 14 * d, 14 * d];
    const z = Math.min((W - l - r) / (a1 - a0), (H - t - b) / (b1 - b0));
    this.cam = { z, ox: l + (W - l - r - (a1 - a0) * z) / 2 - a0 * z, oy: t + (H - t - b - (b1 - b0) * z) / 2 - b0 * z };
    this.userMoved = false;
    this.dirty = true;
  }

  // Board coordinates (continuous; a cell spans [x, x+1)) to screen pixels and back.
  raw(X, Y) {
    const { z, ox, oy } = this.cam;
    return this.rot ? [ox + (X + Y) * z * R, oy + (Y - X) * z * R] : [ox + X * z, oy + Y * z];
  }

  unraw(sx, sy) {
    const { z, ox, oy } = this.cam;
    if (!this.rot) return [(sx - ox) / z, (sy - oy) / z];
    const u = (sx - ox) / (z * R), w = (sy - oy) / (z * R);
    return [(u - w) / 2, (u + w) / 2];
  }

  setRotated(r) {
    this.rot = r;
    this.onRotate?.(r);
    this.fit();
  }

  zoomAt(factor, px, py) {
    const { z, ox, oy } = this.cam;
    const nz = Math.max(0.15, Math.min(48 * this.dpr, z * factor));
    const f = nz / z;
    this.cam = { z: nz, ox: px - (px - ox) * f, oy: py - (py - oy) * f };
    this.userMoved = true;
    this.dirty = true;
  }

  zoomBy(factor) { this.zoomAt(factor, this.canvas.width / 2, this.canvas.height / 2); }

  bindPointer() {
    const c = this.canvas;
    const pts = new Map();
    let pinch = null;
    const pos = (e) => {
      const r = c.getBoundingClientRect();
      return [(e.clientX - r.left) * this.dpr, (e.clientY - r.top) * this.dpr];
    };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, pos(e));
      c.classList.add('grabbing');
      if (pts.size === 2) {
        const [p, q] = [...pts.values()];
        pinch = { d: Math.hypot(p[0] - q[0], p[1] - q[1]) };
      }
    });
    c.addEventListener('pointermove', (e) => {
      const p = pos(e);
      if (!pts.has(e.pointerId)) { this.updateHover(p); return; }
      const prev = pts.get(e.pointerId);
      pts.set(e.pointerId, p);
      if (pts.size === 1) {
        this.cam.ox += p[0] - prev[0];
        this.cam.oy += p[1] - prev[1];
        this.userMoved = true;
        this.dirty = true;
      } else if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        this.zoomAt(d / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        pinch.d = d;
      }
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!pts.size) c.classList.remove('grabbing');
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { if (this.hover) { this.hover = null; this.dirty = true; } });
    c.addEventListener('dblclick', () => this.fit());
    c.addEventListener('wheel', (e) => {
      // Plain scrolling keeps scrolling the page; pinch (ctrl) or cmd zooms.
      if (!e.ctrlKey && !e.metaKey) { this.onPlainWheel?.(); return; }
      e.preventDefault();
      const [px, py] = pos(e);
      this.zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), px, py);
    }, { passive: false });
  }

  toScreen([x, y]) { return this.raw(x + 0.5, y + 0.5); }

  updateHover([px, py]) {
    let best = null, bd = 9 * this.dpr;
    for (const x of this.circuit.crossings) {
      if (!this.has(x.row) || !this.has(x.col)) continue;
      const [sx, sy] = this.toScreen(x.at);
      const d = Math.hypot(px - sx, py - sy);
      if (d < Math.max(bd, 7 * this.cam.z)) { best = { crossing: x }; bd = d; }
    }
    if (!best) {
      for (const l of this.circuit.lines) {
        if (!this.has(l.id)) continue;
        const [ax, ay] = this.toScreen(l.start), [bx, by] = this.toScreen(l.end);
        const d = distToSegment(px, py, ax, ay, bx, by);
        if (d < bd) { best = { line: l }; bd = d; }
      }
    }
    const key = best ? (best.line?.id || `${best.crossing.row}x${best.crossing.col}`) : null;
    if (key !== (this.hover?.key ?? null) || best) {
      this.hover = best ? { ...best, key, at: [px, py] } : null;
      this.dirty = true;
    }
  }

  // ---------- drawing ----------

  render(machine) {
    if (!this.img) return;
    const { ctx } = this;
    const W = this.canvas.width, H = this.canvas.height;
    const { z, ox, oy } = this.cam;
    const life = machine.life;
    const a = life.cells, stride = life.stride, mapW = this.circuit.size[0];
    // Visible cells: the board-space bounding box of the screen's corners.
    const cs = [[0, 0], [W, 0], [0, H], [W, H]].map(([sx, sy]) => this.unraw(sx, sy));
    const cx0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[0]))) - 1), cx1 = Math.min(life.w, Math.ceil(Math.max(...cs.map((c) => c[0]))) + 1);
    const cy0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[1]))) - 1), cy1 = Math.min(life.h, Math.ceil(Math.max(...cs.map((c) => c[1]))) + 1);
    const u32 = this.u32, map = this.map;
    u32.fill(0);
    const rot = this.rot, k = z * R;
    const gap = z >= 5 ? Math.max(1, Math.floor(z * 0.14)) : 0;
    const rad = k - (k >= 3 ? Math.max(0.8, k * 0.14) : 0);
    if (cx1 > cx0) {
      for (let y = cy0; y < cy1; y++) {
        let py0 = 0, py1 = 0;
        if (!rot) {
          py0 = Math.floor(oy + y * z);
          py1 = Math.floor(oy + (y + 1) * z) - gap;
          if (py1 <= py0) py1 = py0 + 1;
          py0 = Math.max(py0, 0); py1 = Math.min(py1, H);
          if (py0 >= py1) continue;
        }
        const row = (y + 1) * stride + 1;
        for (let k32 = cx0 >> 5; k32 <= (cx1 - 1) >> 5; k32++) {
          let v = a[row + k32];
          while (v !== 0) {
            const t = v & -v;
            v ^= t;
            const x = (k32 << 5) | (31 - Math.clz32(t));
            if (x < cx0 || x >= cx1) continue;
            const col = PALETTE[map[y * mapW + x]];
            if (!rot) {
              const px0 = Math.floor(ox + x * z);
              let px1 = Math.floor(ox + (x + 1) * z) - gap;
              if (px1 <= px0) px1 = px0 + 1;
              const xa = Math.max(px0, 0), xb = Math.min(px1, W);
              if (xa < xb) for (let yy = py0; yy < py1; yy++) u32.fill(col, yy * W + xa, yy * W + xb);
              continue;
            }
            // A diamond centred on the cell.
            const cx = ox + (x + y + 1) * k, cy = oy + (y - x) * k;
            if (k < 0.8) {
              const px = Math.floor(cx), py = Math.floor(cy);
              if (px >= 0 && py >= 0 && px < W && py < H) u32[py * W + px] = col;
              continue;
            }
            const ya = Math.max(0, Math.ceil(cy - rad - 0.5)), yb = Math.min(H - 1, Math.floor(cy + rad - 0.5));
            for (let py = ya; py <= yb; py++) {
              const hw = rad - Math.abs(py + 0.5 - cy);
              let xa = Math.round(cx - hw), xb = Math.round(cx + hw);
              if (xb <= xa) xb = xa + 1;
              if (xa < 0) xa = 0;
              if (xb > W) xb = W;
              if (xa < xb) u32.fill(col, py * W + xa, py * W + xb);
            }
          }
        }
      }
    }
    this.bctx.putImageData(this.img, 0, 0);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    this.drawGrid();
    this.drawGuides();
    if (this.glow) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.filter = `blur(${Math.max(2.5 * this.dpr, Math.min(10 * this.dpr, z * 1.4))}px)`;
      ctx.globalAlpha = 0.85;
      ctx.drawImage(this.buf, 0, 0);
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.buf, 0, 0);
    this.drawOverlay(machine);
    this.dirty = false;
  }

  drawGrid() {
    const { ctx } = this, { z } = this.cam;
    const [w, h] = this.circuit.size;
    // The board's edge (cells beyond it are always dead).
    const poly = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
    poly([this.raw(0, 0), this.raw(w, 0), this.raw(w, h), this.raw(0, h)]);
    ctx.strokeStyle = 'rgba(232,230,224,0.09)';
    ctx.lineWidth = this.dpr;
    ctx.stroke();
    if (z < 6 * this.dpr) return;
    const W = this.canvas.width, H = this.canvas.height;
    const cs = [[0, 0], [W, 0], [0, H], [W, H]].map(([sx, sy]) => this.unraw(sx, sy));
    const x0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[0])))), x1 = Math.min(w, Math.ceil(Math.max(...cs.map((c) => c[0]))));
    const y0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[1])))), y1 = Math.min(h, Math.ceil(Math.max(...cs.map((c) => c[1]))));
    ctx.beginPath();
    for (let x = x0; x <= x1; x++) { ctx.moveTo(...this.raw(x, y0)); ctx.lineTo(...this.raw(x, y1)); }
    for (let y = y0; y <= y1; y++) { ctx.moveTo(...this.raw(x0, y)); ctx.lineTo(...this.raw(x1, y)); }
    ctx.strokeStyle = `rgba(232,230,224,${Math.min(0.08, (z / this.dpr - 6) * 0.01 + 0.03)})`;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  drawGuides() {
    const { ctx } = this, { z } = this.cam, dpr = this.dpr;
    ctx.lineCap = 'round';
    for (const l of this.circuit.lines) {
      if (!this.has(l.id)) continue;
      const [ax, ay] = this.toScreen(l.start), [bx, by] = this.toScreen(l.end);
      const hi = this.highlight?.has(l.id), hov = this.hover?.line?.id === l.id;
      ctx.strokeStyle = rgba(COLORS[l.color] || COLORS.gate, hov ? 0.42 : hi ? 0.3 : 0.13);
      ctx.lineWidth = Math.max(1.5 * dpr, z * (hi || hov ? 4.5 : 3));
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
  }

  drawOverlay(machine) {
    const { ctx } = this, { z } = this.cam, dpr = this.dpr;
    const css = z / dpr;
    const mono = (px, w = 600) => `${w} ${px * dpr}px ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace`;

    // Crossings: where two streams meet (every crossing is a gate).
    for (const x of this.circuit.crossings) {
      if (!this.has(x.row) || !this.has(x.col)) continue;
      const [sx, sy] = this.toScreen(x.at);
      const hi = this.highlight && (this.highlight.has(x.row) || this.highlight.has(x.col));
      const hov = this.hover?.crossing === x;
      const r = Math.max(3 * dpr, 7 * z);
      ctx.beginPath();
      if (x.type === 'H') {
        ctx.moveTo(sx, sy - r); ctx.lineTo(sx + r, sy); ctx.lineTo(sx, sy + r); ctx.lineTo(sx - r, sy); ctx.closePath();
      } else ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.setLineDash(r > 8 * dpr ? [3 * dpr, 3 * dpr] : []);
      ctx.strokeStyle = hov ? 'rgba(245,243,238,0.9)' : hi ? 'rgba(232,230,224,0.6)' : 'rgba(232,230,224,0.28)';
      ctx.lineWidth = (hov ? 1.6 : 1) * dpr;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Line labels, along each wire just past its gun.
    // Zoomed out, only the highlighted (newly built) wires keep their labels.
    if (this.labels && (css >= 0.85 || this.highlight)) {
      ctx.font = mono(10.5);
      ctx.textBaseline = 'middle';
      for (const l of this.circuit.lines) {
        if (!this.has(l.id)) continue;
        if (css < 0.85 && !this.highlight.has(l.id)) continue;
        const [ax, ay] = this.toScreen(l.start), [bx, by] = this.toScreen(l.end);
        let ang = Math.atan2(by - ay, bx - ax);
        const len = Math.hypot(bx - ax, by - ay);
        const off = Math.min(len * 0.5, 26 * z);
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        let px = ax + ux * off, py = ay + uy * off;
        // Sit beside the lane, on the upper side.
        const nx = uy, ny = -ux, side = ny < 0 ? 1 : -1;
        px += nx * side * 7 * Math.max(z, dpr); py += ny * side * 7 * Math.max(z, dpr);
        let align = 'left';
        if (Math.abs(ang) > Math.PI / 2) { ang += Math.PI; align = 'right'; }
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.textAlign = align;
        const hi = this.highlight?.has(l.id);
        ctx.fillStyle = rgba(COLORS[l.color] || COLORS.gate, hi || !this.highlight ? 0.95 : 0.55);
        ctx.fillText(l.label, 0, 0);
        ctx.restore();
      }
    }

    // Free-floating tags (e.g. "bit 2" on the big adder).
    if (css < 0.85) {
      ctx.font = mono(11, 700);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const t of this.tags) {
        if (t.line && !this.has(t.line)) continue;
        const [sx, sy] = this.toScreen(t.at);
        ctx.fillStyle = 'rgba(232,230,224,0.5)';
        ctx.fillText(t.text, sx - 10 * dpr, sy);
      }
    }

    // Output probes: a box on the lane and an LED tag.
    const out = machine.outputs();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const [name, b] of Object.entries(this.circuit.probes)) {
      if (!this.has(b.line)) continue;
      const corners = [this.raw(b.x0, b.y0), this.raw(b.x1, b.y0), this.raw(b.x1, b.y1), this.raw(b.x0, b.y1)];
      const on = out[name] === 1;
      ctx.beginPath();
      corners.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.strokeStyle = on ? 'rgba(74,222,128,0.9)' : 'rgba(232,230,224,0.4)';
      ctx.lineWidth = dpr;
      ctx.stroke();
      const x1 = Math.max(...corners.map((c) => c[0]));
      const y0 = Math.min(...corners.map((c) => c[1])), y1 = Math.max(...corners.map((c) => c[1]));
      const label = this.outputNames[name] ?? name;
      ctx.font = mono(11, 700);
      const tw = ctx.measureText(label).width;
      const tx = x1 + 6 * dpr, ty = (y0 + y1) / 2;
      const w = tw + 26 * dpr, h = 18 * dpr;
      ctx.fillStyle = 'rgba(15,15,14,0.85)';
      ctx.strokeStyle = on ? 'rgba(74,222,128,0.6)' : 'rgba(232,230,224,0.25)';
      roundRect(ctx, tx, ty - h / 2, w, h, 5 * dpr);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tx + 9 * dpr, ty, 4 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = on ? '#4ade80' : '#2a2926';
      if (on) { ctx.shadowColor = '#4ade80'; ctx.shadowBlur = 10 * dpr; }
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = on ? '#dcfce7' : '#a19e96';
      ctx.fillText(label, tx + 18 * dpr, ty + 0.5 * dpr);
    }

    if (this.hover) this.drawTooltip();
  }

  drawTooltip() {
    const { ctx } = this, dpr = this.dpr;
    const h = this.hover;
    let lines;
    if (h.line) {
      lines = [h.line.label, h.line.input ? `input wire · gun ${h.line.dir}` : `${h.line.dir}-bound stream`];
    } else {
      const x = h.crossing, r = this.lineById[x.row], c = this.lineById[x.col];
      lines = x.type === 'H'
        ? [`${c.label} × ${r.label}`, `halving collision: ${c.label} survives at half rate, ${r.label} is wiped out`]
        : [`${r.label} × ${c.label}`, 'annihilation: each passes only where the other is empty'];
    }
    ctx.font = `600 ${11.5 * dpr}px Inter, ui-sans-serif, system-ui, -apple-system, sans-serif`;
    const w = Math.max(...lines.map((s) => ctx.measureText(s).width)) + 20 * dpr;
    const hgt = lines.length * 17 * dpr + 10 * dpr;
    let [x, y] = h.at;
    x = Math.min(x + 14 * dpr, this.canvas.width - w - 6 * dpr);
    y = Math.min(y + 14 * dpr, this.canvas.height - hgt - 6 * dpr);
    ctx.fillStyle = 'rgba(28,28,26,0.95)';
    ctx.strokeStyle = 'rgba(232,230,224,0.22)';
    ctx.lineWidth = dpr;
    roundRect(ctx, x, y, w, hgt, 6 * dpr);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((s, i) => {
      ctx.fillStyle = i ? '#a19e96' : '#e8e6e0';
      ctx.font = `${i ? 500 : 650} ${11.5 * dpr}px Inter, ui-sans-serif, system-ui, -apple-system, sans-serif`;
      ctx.fillText(s, x + 10 * dpr, y + 7 * dpr + i * 17 * dpr);
    });
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- the bench: a viewer plus controls and a run loop ----------

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, Infinity];
const speedLabel = (s) => (s === Infinity ? 'max' : s < 1 ? `1/${1 / s}` : `${s}`);

const ICONS = {
  play: '<path d="M7 5.5v13l11-6.5z"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>',
  step: '<path d="M6 5.5v13l9-6.5zM16 5h2.5v14H16z"/>',
  skip: '<path d="M4 5.5v13l8-6.5zM12 5.5v13l8-6.5z"/>',
  restart: '<path d="M12 5a7 7 0 1 1-6.6 4.7l1.9.6A5 5 0 1 0 12 7v3L7.5 6 12 2z"/>',
  fit: '<path d="M4 9V4h5v2H6v3zM15 4h5v5h-2V6h-3zM4 15h2v3h3v2H4zM18 15h2v5h-5v-2h3z"/>',
  plus: '<path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/>',
  minus: '<path d="M5 11h14v2H5z"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8zM7.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/>',
  rotate: '<path d="M12 2.5 21.5 12 12 21.5 2.5 12zm0 3.3L5.8 12l6.2 6.2 6.2-6.2z"/>',
};
export const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

export const benches = new Set();   // every bench on the page (handy from the console)
let looping = false;
function loop() {
  for (const b of benches) if (b.visible) b.frame();
  requestAnimationFrame(loop);
}

export class Bench {
  constructor(el, circuit, { inputs, only = null, highlight = null, speed = 4, labels = true, outputNames = {}, tags = [], onUpdate = null, budget = 9 } = {}) {
    this.el = el;
    this.circuit = circuit;
    this.only = only;
    this.onUpdate = onUpdate;
    this.speed = speed;
    this.playing = true;
    this.skipping = false;
    this.acc = 0;
    this.budget = budget;
    el.classList.add('bench');
    el.innerHTML = `
      <div class="viewport">
        <canvas aria-label="${circuit.name}: live Game of Life simulation"></canvas>
        <div class="zoomctl">
          <button data-act="zin" title="Zoom in">${icon('plus')}</button>
          <button data-act="zout" title="Zoom out">${icon('minus')}</button>
          <button data-act="fit" title="Fit to view (or double-click)">${icon('fit')}</button>
          <button data-act="labels" title="Show labels" aria-pressed="${labels}">${icon('tag')}</button>
          <button data-act="rotate" title="Rotate 45°: schematic view or the plain Life grid" aria-pressed="true">${icon('rotate')}</button>
        </div>
        <div class="hint">drag to pan · pinch or ⌘/ctrl + scroll to zoom · hover a wire or crossing</div>
      </div>
      <div class="toolbar">
        <button data-act="play" class="primary" title="Play / pause">${icon('pause')}</button>
        <button data-act="step" title="Advance one generation">${icon('step')}</button>
        <button data-act="skip" title="Run at full speed until the outputs are final">${icon('skip')}<span>result</span></button>
        <button data-act="restart" title="Restart from generation 0">${icon('restart')}</button>
        <label class="speed" title="Generations per frame">
          <input type="range" min="0" max="${SPEEDS.length - 1}" step="1" value="${speed}">
          <span class="speedval"></span>
        </label>
        <div class="status">
          <div class="statusline"><span class="gen"></span><span class="state"></span></div>
          <div class="bar"><i></i></div>
        </div>
      </div>`;
    this.canvas = el.querySelector('canvas');
    this.viewer = new Viewer(this.canvas, circuit, { only, highlight, labels, outputNames, tags });
    this.machine = new Machine(circuit, inputs, { only });
    this.$ = (s) => el.querySelector(s);
    const rotBtn = this.$('[data-act="rotate"]');
    this.viewer.onRotate = (r) => rotBtn.setAttribute('aria-pressed', r);
    if (this.viewer.rot !== 'auto') rotBtn.setAttribute('aria-pressed', this.viewer.rot);
    this.viewer.onPlainWheel = () => {
      const h = this.$('.hint');
      h.classList.add('show');
      clearTimeout(this.hintTimer);
      this.hintTimer = setTimeout(() => h.classList.remove('show'), 1400);
    };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (b) this.act(b.dataset.act, b);
    });
    const range = this.$('.speed input');
    range.addEventListener('input', () => { this.speed = +range.value; this.skipping = false; this.updateStatus(); });
    this.visible = false;
    new IntersectionObserver((es) => { for (const e of es) this.visible = e.isIntersecting; }, { rootMargin: '80px' }).observe(el);
    benches.add(this);
    if (!looping) { looping = true; requestAnimationFrame(loop); }
    this.updateStatus();
  }

  act(a, b) {
    const v = this.viewer;
    if (a === 'play') this.setPlaying(!this.playing);
    else if (a === 'step') { this.setPlaying(false); this.machine.step(1); this.changed(); }
    else if (a === 'skip') { this.skipping = true; this.setPlaying(true); }
    else if (a === 'restart') this.rebuild({});
    else if (a === 'zin') v.zoomBy(1.5);
    else if (a === 'zout') v.zoomBy(1 / 1.5);
    else if (a === 'fit') v.fit();
    else if (a === 'labels') { v.labels = !v.labels; b.setAttribute('aria-pressed', v.labels); v.dirty = true; }
    else if (a === 'rotate') v.setRotated(!v.rot);
  }

  setPlaying(p) {
    this.playing = p;
    if (!p) this.skipping = false;
    this.$('[data-act="play"]').innerHTML = icon(p ? 'pause' : 'play');
  }

  set(name, value) { this.machine.set(name, value); this.changed(); }
  setAll(inputs) { for (const [k, v] of Object.entries(inputs)) this.machine.set(k, v); this.changed(); }

  // Start over from generation 0 (optionally with a different partial build).
  rebuild({ only = this.only, highlight = this.viewer.highlight, inputs = this.machine.target() }) {
    this.only = only;
    this.machine = new Machine(this.circuit, inputs, { only });
    this.viewer.setBuild(only, highlight);
    this.acc = 0;
    this.changed();
  }

  frame() {
    const m = this.machine;
    let stepped = false;
    if (this.playing) {
      const s = this.skipping ? Infinity : SPEEDS[this.speed];
      const t0 = performance.now();
      if (s === Infinity) {
        const budget = this.skipping ? 14 : 12;
        while (performance.now() - t0 < budget) {
          m.step(8);
          stepped = true;
          if (this.skipping && m.settled) { this.skipping = false; break; }
        }
      } else {
        this.acc += s;
        let n = Math.floor(this.acc);
        this.acc -= n;
        while (n > 0) {
          const k = Math.min(n, 8);
          m.step(k);
          n -= k;
          stepped = true;
          if (performance.now() - t0 > this.budget) { this.acc = 0; break; }
        }
      }
    }
    if (stepped) this.changed(false);
    if (this.viewer.dirty) this.viewer.render(m);
  }

  changed(render = true) {
    this.viewer.dirty = true;
    if (render && !this.visible) this.viewer.render(this.machine);
    this.updateStatus();
    this.onUpdate?.(this.machine, this);
  }

  updateStatus() {
    const m = this.machine;
    this.$('.speedval').textContent = `${speedLabel(SPEEDS[this.speed])} gen/frame`;
    this.$('.gen').textContent = `gen ${m.generation.toLocaleString('en-US')}`;
    const done = m.settled;
    const frac = m.pending ? 0 : Math.min(1, (m.generation - m.changedAt) / this.circuit.settle);
    this.$('.bar i').style.width = `${(frac * 100).toFixed(1)}%`;
    this.el.classList.toggle('settled', done);
    this.$('.state').textContent = m.pending ? 'flipping a switch…'
      : done ? 'outputs final' : this.skipping ? 'fast-forwarding…' : 'gliders in flight';
  }
}
