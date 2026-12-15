/**
 * Land and sea from OSM coastlines, inside a rectangular frame.
 *
 * OSM draws natural=coastline ways with LAND ON THE LEFT and water on the right (https://wiki.openstreetmap.org/wiki/Tag:natural%3Dcoastline).
 * In a frame (pixel coordinates, y down, north up on the page) we:
 *  1. join coastline ways head-to-tail into chains (their direction is kept: it carries the land side);
 *  2. clip each chain to the frame: a chain crossing the frame gives pieces that enter and leave through its edge;
 *     a closed chain entirely inside is an island;
 *  3. close land polygons by walking the frame's edge counter-clockwise (as seen on the page: down the left side,
 *     right along the bottom, up the right, left along the top) from each piece's exit to the next entry. Walking
 *     counter-clockwise keeps the land on the left, as on the coastline itself.
 * The frame is then painted sea, and the land polygons and islands on top.
 *
 * When NO coastline touches the frame, the frame is all land or all sea and the data cannot say which (OSM has no
 * "sea" polygon): RoutePrint treats it as land, unless islands lie inside (then the frame is sea around them).
 * A frame far out at sea with no island therefore renders as land: documented in docs/rendering.md.
 * A chain that ends INSIDE the frame (broken or partly fetched coastline) cannot be closed truthfully: such frames
 * report `broken` and are drawn without sea (land only) rather than guessing a shoreline.
 */
import { clipLine, signedArea, type Rect } from "./clip.js";

export interface LandResult {
  /** Whether the frame's base is sea (then `land` rings are painted over it). */
  sea: boolean;
  /** Land rings (flat x, y), to fill with the land colour. */
  land: number[][];
  /** Rings of water enclosed by coastline inside the frame (clockwise closed chains), painted after land. */
  water: number[][];
  /** Coastline chains that end inside the frame, which were therefore not used. */
  broken: number;
  /** The coastline chains clipped to the frame, for drawing the shoreline itself. */
  shore: number[][];
}

/** Join ways head-to-tail (end of A == start of B). Input/output: flat coordinate arrays in any planar system. */
export function mergeChains(ways: number[][]): number[][] {
  const chains = ways.map((w) => w.slice());
  const key = (c: number[], i: number) => `${c[i]},${c[i + 1]}`;
  let merged = true;
  while (merged) {
    merged = false;
    const byStart = new Map<string, number>();
    chains.forEach((c, i) => byStart.set(key(c, 0), i));
    for (let i = 0; i < chains.length; i++) {
      const c = chains[i]!;
      if (c.length < 4) continue;
      const endKey = key(c, c.length - 2);
      if (endKey === key(c, 0)) continue; // closed
      const j = byStart.get(endKey);
      if (j === undefined || j === i || chains[j]!.length < 4) continue;
      chains[i] = c.concat(chains[j]!.slice(2));
      chains[j] = [];
      merged = true;
      break;
    }
  }
  return chains.filter((c) => c.length >= 4);
}

const EPS = 1e-6;

/** Position of a point on the frame's edge, counter-clockwise as seen on the page, starting at the top-left corner. */
function perimeterT(x: number, y: number, r: Rect): number {
  const W = r.x1 - r.x0, H = r.y1 - r.y0;
  if (Math.abs(x - r.x0) < EPS) return y - r.y0; // left edge, going down
  if (Math.abs(y - r.y1) < EPS) return H + (x - r.x0); // bottom, going right
  if (Math.abs(x - r.x1) < EPS) return H + W + (r.y1 - y); // right, going up
  return 2 * H + W + (r.x1 - x); // top, going left
}

function pointAt(t: number, r: Rect): [number, number] {
  const W = r.x1 - r.x0, H = r.y1 - r.y0;
  if (t <= H) return [r.x0, r.y0 + t];
  if (t <= H + W) return [r.x0 + (t - H), r.y1];
  if (t <= 2 * H + W) return [r.x1, r.y1 - (t - H - W)];
  return [r.x1 - (t - 2 * H - W), r.y0];
}

const onEdge = (x: number, y: number, r: Rect) => Math.abs(x - r.x0) < EPS || Math.abs(x - r.x1) < EPS || Math.abs(y - r.y0) < EPS || Math.abs(y - r.y1) < EPS;

/** Land/sea for the frame `r`. `chains` are coastline chains already projected to frame coordinates. */
export function landAndSea(chainsIn: number[][], r: Rect): LandResult {
  const chains = mergeChains(chainsIn);
  const W = r.x1 - r.x0, H = r.y1 - r.y0;
  const P = 2 * (W + H);
  const islands: number[][] = [];
  const water: number[][] = [];
  const pieces: Array<{ pts: number[]; tIn: number; tOut: number }> = [];
  const shore: number[][] = [];
  let broken = 0;
  for (const c of chains) {
    const isClosed = c[0] === c[c.length - 2] && c[1] === c[c.length - 1];
    const runs = clipLine(c, r);
    shore.push(...runs);
    if (isClosed && runs.length === 1 && runs[0]!.length === c.length && !onEdge(runs[0]![0]!, runs[0]![1]!, r)) {
      // Entirely inside. Visually counter-clockwise (negative signed area in y-down) = land on the left = island.
      (signedArea(c) < 0 ? islands : water).push(c);
      continue;
    }
    for (const run of runs) {
      const sx = run[0]!, sy = run[1]!, ex = run[run.length - 2]!, ey = run[run.length - 1]!;
      if (!onEdge(sx, sy, r) || !onEdge(ex, ey, r)) {
        broken++;
        continue;
      }
      pieces.push({ pts: run, tIn: perimeterT(sx, sy, r), tOut: perimeterT(ex, ey, r) });
    }
  }
  if (broken > 0) return { sea: false, land: [], water: [], broken, shore };
  const corners = [H, H + W, 2 * H + W, P];
  const land: number[][] = [];
  const used = new Set<number>();
  for (let start = 0; start < pieces.length; start++) {
    if (used.has(start)) continue;
    const ring: number[] = [];
    let cur = start;
    for (let guard = 0; guard <= pieces.length; guard++) {
      used.add(cur);
      const p = pieces[cur]!;
      ring.push(...p.pts);
      // Next entry counter-clockwise from this exit.
      let best = -1, bestD = Infinity;
      for (let j = 0; j < pieces.length; j++) {
        let d = pieces[j]!.tIn - p.tOut;
        if (d < 0) d += P;
        if (d < bestD) (bestD = d), (best = j);
      }
      // Corners passed on the way.
      const passed = corners.flatMap((c) => [c, c + P]).filter((k) => k > p.tOut + EPS && k < p.tOut + bestD - EPS).sort((a, b) => a - b);
      for (const k of passed) ring.push(...pointAt(k % P === 0 ? P : k % P, r));
      if (best === start || used.has(best)) break;
      cur = best;
    }
    if (ring.length >= 6) land.push(ring);
  }
  const sea = pieces.length > 0 || islands.length > 0;
  return { sea, land: [...land, ...islands], water, broken: 0, shore };
}
