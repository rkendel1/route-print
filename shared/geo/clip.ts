/**
 * Clipping to an axis-aligned rectangle (the map frame), in frame pixel coordinates.
 *
 * Lines: Liang–Barsky per segment, joined into runs. Polygons: Sutherland–Hodgman per ring (correct for even-odd
 * filling; a ring that leaves and re-enters may gain zero-width edges along the frame, which fill nothing).
 * Plus a deterministic decimation that drops points closer than a tolerance to the last kept one.
 */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Clip a polyline (flat [x, y, ...]) to `r`; returns the inside runs (each >= 2 points). */
export function clipLine(c: ArrayLike<number>, r: Rect): number[][] {
  const out: number[][] = [];
  let run: number[] | null = null;
  for (let i = 0; i + 3 < c.length; i += 2) {
    const ax = c[i]!, ay = c[i + 1]!, bx = c[i + 2]!, by = c[i + 3]!;
    const dx = bx - ax, dy = by - ay;
    let t0 = 0, t1 = 1;
    const p = [-dx, dx, -dy, dy];
    const q = [ax - r.x0, r.x1 - ax, ay - r.y0, r.y1 - ay];
    let visible = true;
    for (let k = 0; k < 4; k++) {
      const pk = p[k]!, qk = q[k]!;
      if (pk === 0) {
        if (qk < 0) {
          visible = false;
          break;
        }
      } else {
        const t = qk / pk;
        if (pk < 0) {
          if (t > t1) {
            visible = false;
            break;
          }
          if (t > t0) t0 = t;
        } else {
          if (t < t0) {
            visible = false;
            break;
          }
          if (t < t1) t1 = t;
        }
      }
    }
    if (!visible) {
      if (run) out.push(run), (run = null);
      continue;
    }
    const sx = ax + t0 * dx, sy = ay + t0 * dy, ex = ax + t1 * dx, ey = ay + t1 * dy;
    if (!run || t0 > 0) {
      if (run) out.push(run);
      run = [sx, sy];
    }
    run.push(ex, ey);
    if (t1 < 1) out.push(run), (run = null);
  }
  if (run) out.push(run);
  return out.filter((r) => r.length >= 4);
}

function clipEdge(pts: number[], inside: (x: number, y: number) => boolean, cut: (ax: number, ay: number, bx: number, by: number) => [number, number]): number[] {
  const out: number[] = [];
  const n = pts.length / 2;
  if (!n) return out;
  let px = pts[(n - 1) * 2]!, py = pts[(n - 1) * 2 + 1]!;
  let pin = inside(px, py);
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2]!, y = pts[i * 2 + 1]!;
    const cin = inside(x, y);
    if (cin) {
      if (!pin) out.push(...cut(px, py, x, y));
      out.push(x, y);
    } else if (pin) out.push(...cut(px, py, x, y));
    px = x;
    py = y;
    pin = cin;
  }
  return out;
}

/** Clip one closed ring (flat, first point not repeated or repeated: either works) to `r`. */
export function clipRing(ring: ArrayLike<number>, r: Rect): number[] {
  let pts = Array.from(ring);
  if (pts.length >= 4 && pts[0] === pts[pts.length - 2] && pts[1] === pts[pts.length - 1]) pts = pts.slice(0, -2);
  // Quick accept: entirely inside.
  let allIn = true;
  for (let i = 0; i < pts.length; i += 2) if (pts[i]! < r.x0 || pts[i]! > r.x1 || pts[i + 1]! < r.y0 || pts[i + 1]! > r.y1) {
    allIn = false;
    break;
  }
  if (allIn) return pts;
  const lerpX = (ax: number, ay: number, bx: number, by: number, x: number): [number, number] => [x, ay + ((by - ay) * (x - ax)) / (bx - ax)];
  const lerpY = (ax: number, ay: number, bx: number, by: number, y: number): [number, number] => [ax + ((bx - ax) * (y - ay)) / (by - ay), y];
  pts = clipEdge(pts, (x) => x >= r.x0, (ax, ay, bx, by) => lerpX(ax, ay, bx, by, r.x0));
  pts = clipEdge(pts, (x) => x <= r.x1, (ax, ay, bx, by) => lerpX(ax, ay, bx, by, r.x1));
  pts = clipEdge(pts, (_x, y) => y >= r.y0, (ax, ay, bx, by) => lerpY(ax, ay, bx, by, r.y0));
  pts = clipEdge(pts, (_x, y) => y <= r.y1, (ax, ay, bx, by) => lerpY(ax, ay, bx, by, r.y1));
  return pts.length >= 6 ? pts : [];
}

/** Drop points closer than `tol` to the previous kept point (the last point is always kept). */
export function decimate(c: number[], tol: number): number[] {
  if (c.length <= 4 || tol <= 0) return c;
  const out = [c[0]!, c[1]!];
  const t2 = tol * tol;
  for (let i = 2; i < c.length - 2; i += 2) {
    const dx = c[i]! - out[out.length - 2]!, dy = c[i + 1]! - out[out.length - 1]!;
    if (dx * dx + dy * dy >= t2) out.push(c[i]!, c[i + 1]!);
  }
  out.push(c[c.length - 2]!, c[c.length - 1]!);
  return out;
}

/** Signed area (shoelace); in y-down coordinates, positive = clockwise as seen on screen. */
export function signedArea(c: ArrayLike<number>): number {
  let a = 0;
  const n = c.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    a += c[i]! * c[j + 1]! - c[j]! * c[i + 1]!;
  }
  return a / 2;
}
