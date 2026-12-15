/**
 * Bounding boxes and fitting an extent to a print's aspect ratio.
 *
 * A composition's extent is a CENTRE and a SPAN: the width of the map frame in Web Mercator metres. The frame's height
 * follows from the frame's aspect ratio (which depends on the print size, orientation and the style's layout), so
 * changing the print size keeps the place centred and the same width of ground across, and reveals more or less
 * above and below. Extents crossing the antimeridian are not supported (refused by `extentBox`).
 */
import { latFromY, lonFromX, mercX, mercY, type LatLon, MAX_LAT, WORLD_WIDTH } from "./mercator.js";

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** A frame in Mercator metres (y north). */
export interface MercBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function mercBoxOf(b: BBox): MercBox {
  return { minX: mercX(b.west), minY: mercY(b.south), maxX: mercX(b.east), maxY: mercY(b.north) };
}

export function bboxOfMerc(m: MercBox): BBox {
  return { south: latFromY(m.minY), west: lonFromX(m.minX), north: latFromY(m.maxY), east: lonFromX(m.maxX) };
}

/** The Mercator frame `span` metres wide with `aspect` = height / width, centred on `center`. */
export function extentMerc(center: LatLon, span: number, aspect: number): MercBox {
  if (!(span > 0) || !(aspect > 0)) throw new RangeError("span and aspect must be positive");
  const cx = mercX(center.lon);
  const cy = mercY(center.lat);
  const h = span * aspect;
  const box = { minX: cx - span / 2, maxX: cx + span / 2, minY: cy - h / 2, maxY: cy + h / 2 };
  if (box.minX < -WORLD_WIDTH / 2 || box.maxX > WORLD_WIDTH / 2) throw new RangeError("The area crosses the antimeridian (180°), which RoutePrint does not support.");
  if (box.maxY > mercY(MAX_LAT) || box.minY < mercY(-MAX_LAT)) throw new RangeError("The area reaches past 85° latitude, beyond Web Mercator.");
  return box;
}

export function extentBox(center: LatLon, span: number, aspect: number): BBox {
  return bboxOfMerc(extentMerc(center, span, aspect));
}

/** The smallest span whose frame (with `aspect`) contains `b`, plus `pad` (fraction) around it; and the centre. */
export function fitBox(b: BBox, aspect: number, pad = 0.08): { center: LatLon; span: number } {
  const m = mercBoxOf(b);
  const w = Math.max(m.maxX - m.minX, 1);
  const h = Math.max(m.maxY - m.minY, 1);
  const span = Math.max(w, h / aspect) * (1 + 2 * pad);
  const cy = (m.minY + m.maxY) / 2;
  return { center: { lat: latFromY(cy), lon: lonFromX((m.minX + m.maxX) / 2) }, span };
}

export function expand(b: BBox, fraction: number): BBox {
  const dy = (b.north - b.south) * fraction;
  const dx = (b.east - b.west) * fraction;
  return { south: Math.max(-MAX_LAT, b.south - dy), north: Math.min(MAX_LAT, b.north + dy), west: Math.max(-180, b.west - dx), east: Math.min(180, b.east + dx) };
}

export function contains(outer: BBox, inner: BBox): boolean {
  return inner.south >= outer.south && inner.north <= outer.north && inner.west >= outer.west && inner.east <= outer.east;
}

export function bboxOfPoints(points: readonly LatLon[]): BBox | null {
  if (!points.length) return null;
  let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
  for (const p of points) {
    if (p.lat < south) south = p.lat;
    if (p.lat > north) north = p.lat;
    if (p.lon < west) west = p.lon;
    if (p.lon > east) east = p.lon;
  }
  return { south, west, north, east };
}

/** Round to 7 decimals (~1 cm): the precision stored in documents and cache keys. */
export const r7 = (n: number): number => Math.round(n * 1e7) / 1e7;
export const roundBox = (b: BBox): BBox => ({ south: r7(b.south), west: r7(b.west), north: r7(b.north), east: r7(b.east) });
