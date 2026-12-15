/**
 * A deterministic, strip-by-strip rasteriser for RoutePrint scenes (shared/geo/scene.ts). Pure TypeScript.
 *
 * Memory is bounded by the strip, not the page: a 5400 × 7200 print is drawn in strips of `stripRows` rows (default
 * 128), each strip needing one RGB buffer and one coverage buffer (W × rows), so ~5400 × 128 × 7 bytes ≈ 5 MB however
 * tall the page. Geometry is expanded into edges per strip as it is needed (stroke outlines are never stored whole).
 *
 * Anti-aliasing is exact signed-area coverage (the accumulation method of font-rs): each edge deposits the area it
 * covers into a per-row accumulation buffer; a running sum along the row gives each pixel's winding/coverage.
 *  - fills (areas, the circular mask) use the even-odd rule, as the SVG does;
 *  - strokes are unions of same-orientation pieces (a quad per segment, a disc per vertex: round caps and joins), and
 *    text outlines are non-zero: both take min(1, |winding|).
 * Colour is composited per operation in sRGB (as browsers and SVG renderers do by default).
 */
import type { Scene, SceneOp } from "../../shared/geo/scene.js";

type Rule = "nonzero" | "evenodd";

/** Edges are emitted through this callback in strip-local coordinates (y relative to the strip top). */
type EdgeSink = (x0: number, y0: number, x1: number, y1: number) => void;

class Accumulator {
  readonly stride: number;
  readonly a: Float32Array;
  minRow = Infinity;
  maxRow = -Infinity;
  minCol = Infinity;
  maxCol = -Infinity;
  constructor(readonly width: number, readonly rows: number) {
    this.stride = width + 3;
    this.a = new Float32Array(this.stride * rows);
  }
  clear() {
    if (this.maxRow >= this.minRow) {
      const c0 = Math.max(0, this.minCol), c1 = Math.min(this.stride, this.maxCol + 3);
      for (let y = this.minRow; y <= this.maxRow; y++) this.a.fill(0, y * this.stride + c0, y * this.stride + c1);
    }
    this.minRow = Infinity;
    this.maxRow = -Infinity;
    this.minCol = Infinity;
    this.maxCol = -Infinity;
  }
  /** One edge, in local coordinates; clipped to the strip rows and clamped to [0, width] in x. */
  line(ax: number, ay: number, bx: number, by: number) {
    if (ay === by) return;
    const rows = this.rows, w = this.width;
    let dir = 1;
    if (ay > by) {
      dir = -1;
      [ax, ay, bx, by] = [bx, by, ax, ay];
    }
    if (by <= 0 || ay >= rows) return;
    const dxdy = (bx - ax) / (by - ay);
    if (ay < 0) (ax += -ay * dxdy), (ay = 0);
    if (by > rows) (bx -= (by - rows) * dxdy), (by = rows);
    let x = ax;
    const yStart = Math.floor(ay), yEnd = Math.min(rows, Math.ceil(by));
    if (yStart < this.minRow) this.minRow = yStart;
    if (yEnd - 1 > this.maxRow) this.maxRow = yEnd - 1;
    const a = this.a;
    for (let y = yStart; y < yEnd; y++) {
      const dy = Math.min(y + 1, by) - Math.max(y, ay);
      const xnext = x + dxdy * dy;
      const d = dy * dir;
      let x0 = x < xnext ? x : xnext;
      let x1 = x < xnext ? xnext : x;
      // Clamp to the page: area left of 0 counts at column 0, right of width at the end.
      x0 = x0 < 0 ? 0 : x0 > w ? w : x0;
      x1 = x1 < 0 ? 0 : x1 > w ? w : x1;
      const row = y * this.stride;
      const x0f = Math.floor(x0);
      const x1c = Math.ceil(x1);
      if (x0f < this.minCol) this.minCol = x0f;
      if (x1c + 1 > this.maxCol) this.maxCol = x1c + 1;
      if (x1c <= x0f + 1) {
        const xm = 0.5 * (x0 + x1) - x0f;
        a[row + x0f] += d - d * xm;
        a[row + x0f + 1] += d * xm;
      } else {
        const s = 1 / (x1 - x0);
        const fx0 = x0 - x0f;
        const a0 = 0.5 * s * (1 - fx0) * (1 - fx0);
        const fx1 = x1 - x1c + 1;
        const am = 0.5 * s * fx1 * fx1;
        a[row + x0f] += d * a0;
        if (x1c === x0f + 2) a[row + x0f + 1] += d * (1 - a0 - am);
        else {
          const a1 = s * (1.5 - fx0);
          a[row + x0f + 1] += d * (a1 - a0);
          for (let xi = x0f + 2; xi < x1c - 1; xi++) a[row + xi] += d * s;
          const a2 = a1 + (x1c - x0f - 3) * s;
          a[row + x1c - 1] += d * (1 - a2 - am);
        }
        a[row + x1c] += d * am;
      }
      x = xnext;
    }
  }
}

function parseHex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Composite the accumulated coverage in `color` onto the strip, then clear the accumulator. */
function paint(acc: Accumulator, rgb: Uint8Array, color: string, rule: Rule) {
  if (acc.maxRow < acc.minRow) return;
  const [r, g, b] = parseHex(color);
  const w = acc.width, stride = acc.stride, a = acc.a;
  const c0 = Math.max(0, acc.minCol), c1 = Math.min(w, acc.maxCol + 2);
  for (let y = acc.minRow; y <= acc.maxRow; y++) {
    let sum = 0;
    const row = y * stride;
    const out = y * w * 3;
    for (let x = 0; x < c0; x++) sum += a[row + x]!;
    for (let x = c0; x < c1; x++) {
      sum += a[row + x]!;
      let cov = sum < 0 ? -sum : sum;
      if (rule === "evenodd") {
        cov = cov % 2;
        if (cov > 1) cov = 2 - cov;
      } else if (cov > 1) cov = 1;
      if (cov < 1 / 512) continue;
      const i = out + x * 3;
      if (cov >= 1 - 1 / 512) {
        rgb[i] = r;
        rgb[i + 1] = g;
        rgb[i + 2] = b;
      } else {
        rgb[i] = Math.round(rgb[i]! + (r - rgb[i]!) * cov);
        rgb[i + 1] = Math.round(rgb[i + 1]! + (g - rgb[i + 1]!) * cov);
        rgb[i + 2] = Math.round(rgb[i + 2]! + (b - rgb[i + 2]!) * cov);
      }
    }
  }
  acc.clear();
}

// ---------------------------------------------------------------- geometry → edges

function ring(sink: EdgeSink, pts: ArrayLike<number>) {
  const n = pts.length;
  if (n < 6) return;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    sink(pts[i]!, pts[i + 1]!, pts[j]!, pts[j + 1]!);
  }
}

function sidesFor(radius: number): number {
  if (radius <= 0.6) return 6;
  return Math.min(128, Math.max(6, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - 0.08 / radius)))));
}

/** A disc as a polygon, counter-clockwise in y-down coordinates when `sign` = 1 (same as stroke quads below). */
function disc(sink: EdgeSink, cx: number, cy: number, r: number, sign = 1) {
  const n = sidesFor(r);
  let px = cx + r, py = cy;
  for (let k = 1; k <= n; k++) {
    const t = (sign * 2 * Math.PI * k) / n;
    const x = cx + r * Math.cos(t), y = cy + r * Math.sin(t);
    sink(px, py, x, y);
    px = x;
    py = y;
  }
}

/** A round-capped, round-joined stroke as a union of positively oriented pieces, only where it meets [yMin, yMax). */
function stroke(sink: EdgeSink, line: number[], half: number, yMin: number, yMax: number) {
  const n = line.length;
  for (let i = 0; i < n; i += 2) {
    const x = line[i]!, y = line[i + 1]!;
    if (y + half >= yMin && y - half < yMax) disc(sink, x, y, half);
    if (i + 2 >= n) break;
    const x2 = line[i + 2]!, y2 = line[i + 3]!;
    if (Math.max(y, y2) + half < yMin || Math.min(y, y2) - half >= yMax) continue;
    const dx = x2 - x, dy = y2 - y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nx = (-dy / len) * half, ny = (dx / len) * half;
    // Orientation: the same sign of area as disc() with sign 1.
    sink(x - nx, y - ny, x2 - nx, y2 - ny);
    sink(x2 - nx, y2 - ny, x2 + nx, y2 + ny);
    sink(x2 + nx, y2 + ny, x + nx, y + ny);
    sink(x + nx, y + ny, x - nx, y - ny);
  }
}

/** Flatten SVG path data (absolute M L Q C Z, as text.ts writes it) into rings. */
export function flattenPath(d: string): number[][] {
  const rings: number[][] = [];
  const tok = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  let i = 0;
  let cur: number[] = [];
  let cx = 0, cy = 0;
  const nextNum = () => Number(tok[i++]);
  let cmd = "";
  while (i < tok.length) {
    const t = tok[i]!;
    if (/[MLQCZ]/.test(t)) {
      cmd = t;
      i++;
      if (cmd === "Z") {
        if (cur.length >= 6) rings.push(cur);
        cur = [];
        continue;
      }
    }
    if (cmd === "M") {
      if (cur.length >= 6) rings.push(cur);
      cx = nextNum();
      cy = nextNum();
      cur = [cx, cy];
      cmd = "L";
    } else if (cmd === "L") {
      cx = nextNum();
      cy = nextNum();
      cur.push(cx, cy);
    } else if (cmd === "Q") {
      const x1 = nextNum(), y1 = nextNum(), x = nextNum(), y = nextNum();
      const steps = Math.min(32, Math.max(2, Math.ceil(Math.sqrt(Math.hypot(x - cx, y - cy) + Math.hypot(x1 - cx, y1 - cy)) * 0.8)));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, u = 1 - t;
        cur.push(u * u * cx + 2 * u * t * x1 + t * t * x, u * u * cy + 2 * u * t * y1 + t * t * y);
      }
      cx = x;
      cy = y;
    } else if (cmd === "C") {
      const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum(), x = nextNum(), y = nextNum();
      const steps = Math.min(48, Math.max(2, Math.ceil(Math.sqrt(Math.hypot(x1 - cx, y1 - cy) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x - x2, y - y2)) * 0.8)));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, u = 1 - t;
        cur.push(u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x, u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y);
      }
      cx = x;
      cy = y;
    } else i++;
  }
  if (cur.length >= 6) rings.push(cur);
  return rings;
}

interface Prepared {
  op: SceneOp;
  yMin: number;
  yMax: number;
  rings?: number[][];
}

function bounds(op: SceneOp): [number, number] {
  switch (op.t) {
    case "rect":
    case "circleMask":
      return [op.y, op.y + op.h];
    case "circle":
      return [op.cy - op.r - op.width, op.cy + op.r + op.width];
    case "fill":
    case "stroke": {
      const pad = op.t === "stroke" ? op.width : 0;
      let lo = Infinity, hi = -Infinity;
      for (const l of op.t === "fill" ? op.rings : op.lines) for (let i = 1; i < l.length; i += 2) (lo = Math.min(lo, l[i]!)), (hi = Math.max(hi, l[i]!));
      return [lo - pad, hi + pad];
    }
    case "path":
      return [-Infinity, Infinity];
  }
}

/**
 * Draws `scene` strip by strip. `emit` gets each finished strip (RGB, `rows` × width × 3 bytes) in order; the buffer is
 * reused for the next strip, so copy it if you keep it.
 */
export function rasterize(scene: Scene, emit: (rgb: Uint8Array, y0: number, rows: number) => void, stripRows = 128): void {
  for (const s of rasterStrips(scene, stripRows)) emit(s.rgb, s.y0, s.rows);
}

/** The same, as a generator: the caller can wait (for an output stream to drain) between strips. */
export function* rasterStrips(scene: Scene, stripRows = 128): Generator<{ rgb: Uint8Array; y0: number; rows: number }> {
  const W = scene.width, H = scene.height;
  if (!(W > 0 && H > 0 && Number.isInteger(W) && Number.isInteger(H))) throw new RangeError("The page must be a whole number of pixels.");
  const prepared: Prepared[] = scene.ops.map((op) => {
    const [yMin, yMax] = bounds(op);
    return { op, yMin, yMax, ...(op.t === "path" ? { rings: flattenPath(op.d) } : {}) };
  });
  for (const p of prepared) if (p.rings) [p.yMin, p.yMax] = ringsBounds(p.rings);
  const acc = new Accumulator(W, stripRows);
  const rgb = new Uint8Array(W * stripRows * 3);
  for (let y0 = 0; y0 < H; y0 += stripRows) {
    const rows = Math.min(stripRows, H - y0);
    const y1 = y0 + rows;
    rgb.fill(255, 0, W * rows * 3);
    const sink: EdgeSink = (ax, ay, bx, by) => acc.line(ax, ay - y0, bx, by - y0);
    for (const p of prepared) {
      if (p.yMax < y0 || p.yMin > y1) continue;
      const op = p.op;
      let color: string;
      let rule: Rule = "nonzero";
      switch (op.t) {
        case "rect":
          ring(sink, [op.x, op.y, op.x + op.w, op.y, op.x + op.w, op.y + op.h, op.x, op.y + op.h]);
          color = op.fill;
          break;
        case "fill":
          for (const r of op.rings) ring(sink, r);
          color = op.fill;
          rule = "evenodd";
          break;
        case "stroke":
          for (const l of op.lines) stroke(sink, l, op.width / 2, y0, y1);
          color = op.color;
          break;
        case "path":
          for (const r of p.rings!) ring(sink, r);
          color = op.fill;
          break;
        case "circleMask":
          ring(sink, [op.x, op.y, op.x + op.w, op.y, op.x + op.w, op.y + op.h, op.x, op.y + op.h]);
          disc(sink, op.cx, op.cy, op.r);
          color = op.fill;
          rule = "evenodd";
          break;
        case "circle":
          if (op.fill) {
            disc(sink, op.cx, op.cy, op.r);
            paint(acc, rgb, op.fill, "nonzero");
          }
          if (!op.stroke) continue;
          disc(sink, op.cx, op.cy, op.r + op.width / 2);
          disc(sink, op.cx, op.cy, Math.max(0, op.r - op.width / 2));
          color = op.stroke;
          rule = "evenodd";
          break;
      }
      paint(acc, rgb, color, rule);
    }
    yield { rgb, y0, rows };
  }
}

function ringsBounds(rings: number[][]): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const l of rings) for (let i = 1; i < l.length; i += 2) (lo = Math.min(lo, l[i]!)), (hi = Math.max(hi, l[i]!));
  return [lo, hi];
}
