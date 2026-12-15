/**
 * Map data from Overture Maps (https://overturemaps.org): OpenStreetMap-derived geometry published as versioned
 * GeoParquet on public cloud storage, read directly with ranged requests. No query server, no usage policy to stay
 * under, and every release is immutable, so an artwork names the exact data it was drawn from and can be drawn again.
 *
 * Licence: the themes read here (transportation segments; base water, land use, land) are OSM-derived and published
 * under ODbL 1.0, with "© OpenStreetMap contributors" attribution (docs/licensing.md). Each row's `sources` keeps the
 * OSM way or relation id; RoutePrint keeps it on every line and area.
 *
 * Nothing is invented: a row is drawn only if its own class maps to a RoutePrint kind; anything else is dropped. The
 * classification mirrors the Overpass path (shared/geo/osm.ts) so both sources draw the same things.
 *
 * Server and scripts only (it fetches); the phone never imports this.
 */
import { asyncBufferFromUrl, cachedAsyncBuffer, parquetMetadataAsync, parquetReadObjects, type FileMetaData } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import type { BBox } from "../geo/bbox.js";
import { r7 } from "../geo/bbox.js";
import { clipRing, signedArea, type Rect } from "../geo/clip.js";
import { HIGHWAYS, type AreaKind, type Detail, type GeoArea, type GeoData, type GeoLine, type LineKind } from "../geo/osm.js";

export const OVERTURE_BASE = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com";
/** The pinned release. Changing it is a data upgrade: rebuild the index (scripts/overture/index.mts) and re-verify. */
export const OVERTURE_RELEASE = "2026-11-18.0";
export const OVERTURE_TYPES = ["theme=transportation/type=segment", "theme=base/type=water", "theme=base/type=land_use", "theme=base/type=land"] as const;
export type OvertureType = (typeof OVERTURE_TYPES)[number];

export interface OvertureIndex {
  release: string;
  base: string;
  built: string;
  /** Per file: its size and, per row group, [west, south, east, north, rowStart, rowEnd]. */
  files: Array<{ type: OvertureType; key: string; bytes: number; groups: Array<[number, number, number, number, number, number]> }>;
}

export type Fetch = (url: string, init?: { headers?: Record<string, string>; method?: string }) => Promise<Response>;

// ---------------------------------------------------------------- WKB

/** Geometry from (little- or big-endian) WKB: lines as flat [lon, lat, ...]; polygons as rings of the same. */
export type Geom = { kind: "line"; parts: number[][] } | { kind: "polygon"; polys: number[][][] } | { kind: "point" };

export function readWkb(buf: Uint8Array): Geom {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let o = 0;
  const lines: number[][] = [];
  const polys: number[][][] = [];
  let point = false;
  const one = (): void => {
    const le = dv.getUint8(o) === 1;
    o += 1;
    const raw = dv.getUint32(o, le);
    o += 4;
    const type = raw % 1000;
    const dims = raw >= 3000 ? 4 : raw >= 1000 ? 3 : 2;
    const u32 = () => {
      const v = dv.getUint32(o, le);
      o += 4;
      return v;
    };
    const coords = (n: number) => {
      const out = new Array<number>(n * 2);
      for (let i = 0; i < n; i++) {
        out[i * 2] = dv.getFloat64(o, le);
        out[i * 2 + 1] = dv.getFloat64(o + 8, le);
        o += 8 * dims;
      }
      return out;
    };
    if (type === 1) {
      o += 8 * dims;
      point = true;
    } else if (type === 2) lines.push(coords(u32()));
    else if (type === 3) {
      const n = u32();
      const rings: number[][] = [];
      for (let i = 0; i < n; i++) rings.push(coords(u32()));
      polys.push(rings);
    } else if (type >= 4 && type <= 7) {
      const n = u32();
      for (let i = 0; i < n; i++) one();
    } else throw new Error(`Unsupported WKB geometry type ${raw}`);
  };
  one();
  if (polys.length) return { kind: "polygon", polys };
  if (lines.length) return { kind: "line", parts: lines };
  if (point) return { kind: "point" };
  return { kind: "line", parts: [] };
}

type GeoJson =
  | { type: "Point" | "MultiPoint"; coordinates: unknown }
  | { type: "LineString"; coordinates: number[][] }
  | { type: "MultiLineString"; coordinates: number[][][] }
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] }
  | { type: "GeometryCollection"; geometries: GeoJson[] };

/** A row's geometry: hyparquet decodes GeoParquet WKB to GeoJSON; raw WKB bytes are read directly. */
export function toGeom(g: Uint8Array | GeoJson): Geom {
  if (g instanceof Uint8Array) return readWkb(g);
  const lines: number[][] = [];
  const polys: number[][][] = [];
  const flat = (cs: number[][]) => cs.flatMap((c) => [c[0]!, c[1]!]);
  const walk = (x: GeoJson): void => {
    if (x.type === "LineString") lines.push(flat(x.coordinates));
    else if (x.type === "MultiLineString") for (const l of x.coordinates) lines.push(flat(l));
    else if (x.type === "Polygon") polys.push(x.coordinates.map(flat));
    else if (x.type === "MultiPolygon") for (const p of x.coordinates) polys.push(p.map(flat));
    else if (x.type === "GeometryCollection") for (const y of x.geometries) walk(y);
  };
  walk(g);
  if (polys.length) return { kind: "polygon", polys };
  if (lines.length) return { kind: "line", parts: lines };
  return { kind: "point" };
}

// ---------------------------------------------------------------- classification

export interface OvertureRow {
  id: string;
  geometry: Uint8Array | GeoJson;
  subtype?: string | null;
  class?: string | null;
  subclass?: string | null;
  names?: { primary?: string | null } | null;
  sources?: Array<{ dataset?: string | null; record_id?: string | null; property?: string | null }> | null;
  road_flags?: Array<{ values?: string[] | null; between?: number[] | null }> | null;
  rail_flags?: Array<{ values?: string[] | null; between?: number[] | null }> | null;
  is_underground?: boolean | null;
  level?: number | null;
  bbox: { xmin: number; xmax: number; ymin: number; ymax: number };
}

/** The OSM element a row came from: [type, id], from its first OpenStreetMap geometry source. */
export function osmRef(r: OvertureRow): ["w" | "r" | "n", number] | null {
  const srcs = (r.sources ?? []).filter((s) => s.dataset === "OpenStreetMap" && s.record_id);
  const geom = srcs.find((s) => !s.property) ?? srcs[0];
  const m = geom ? /^([wrn])(\d+)/.exec(geom.record_id!) : null;
  return m ? [m[1] as "w" | "r" | "n", Number(m[2])] : null;
}

const RAIL: Record<string, true> = { standard_gauge: true, light_rail: true, tram: true, narrow_gauge: true };
const wholeFlag = (flags: OvertureRow["road_flags"], flag: string) => (flags ?? []).some((f) => !f.between && (f.values ?? []).includes(flag));

export function segmentKind(r: OvertureRow, detail: Detail): LineKind | null {
  const c = r.class ?? "";
  if (r.subtype === "road") {
    if (!HIGHWAYS[detail].includes(c)) return null;
    // Sidewalks and crossings drawn beside every street double it on a print; real footpaths stay.
    if (r.subclass === "sidewalk" || r.subclass === "crosswalk") return null;
    if (c === "motorway" || c === "trunk" || c === "primary" || c === "secondary" || c === "tertiary") return c;
    if (["residential", "unclassified", "living_street", "pedestrian", "road"].includes(c)) return "residential";
    if (c === "service") return "service";
    if (["footway", "path", "cycleway", "track", "steps", "bridleway"].includes(c)) return "path";
    return null;
  }
  if (r.subtype === "rail" && RAIL[c] && !wholeFlag(r.rail_flags, "is_tunnel") && !wholeFlag(r.rail_flags, "is_underground")) return "rail";
  return null;
}

const NOT_WATER_AREA = new Set(["swimming_pool", "fountain", "wastewater", "drain", "ditch", "moat"]);
export function waterKind(r: OvertureRow, line: boolean, detail: Detail): LineKind | AreaKind | null {
  // Underground water (a canal in a tunnel, a culverted stream: level < 0) is not on the surface, so not on the print.
  if (r.is_underground || (r.level ?? 0) < 0) return null;
  const c = r.class ?? "";
  if (line) {
    if (c === "river" || c === "canal") return "river";
    if (c === "stream" && detail !== "low") return "stream";
    return null;
  }
  // "physical" rows are named features (bay, strait, cape...) that overlap the water body itself; OSM's natural=water
  // and the coastline-derived ocean are the water. The Overpass path draws the same set.
  if (r.subtype === "physical") return null;
  return NOT_WATER_AREA.has(c) ? null : "water";
}

const PARK = new Set(["park", "garden", "golf_course", "nature_reserve", "pitch", "grass", "meadow", "recreation_ground", "cemetery", "village_green"]);
export function landUseKind(r: OvertureRow): AreaKind | null {
  const c = r.class ?? "";
  if (c === "forest") return "wood";
  return PARK.has(c) ? "park" : null;
}
export function landKind(r: OvertureRow): AreaKind | null {
  const c = r.class ?? "";
  if (c === "wood" || c === "forest") return "wood";
  if (c === "beach" || c === "sand") return "beach";
  return null;
}

// ---------------------------------------------------------------- reading

const intersects = (g: readonly number[], b: BBox) => !(g[0]! > b.east || g[2]! < b.west || g[1]! > b.north || g[3]! < b.south);
const rowIn = (r: OvertureRow, b: BBox) => !(r.bbox.xmin > b.east || r.bbox.xmax < b.west || r.bbox.ymin > b.north || r.bbox.ymax < b.south);

/** Footers are ~2 MB each and immutable per release: keep the recent ones. */
const footers = new Map<string, Promise<FileMetaData>>();
const FOOTERS_KEPT = 24;

const COLUMNS: Record<OvertureType, string[]> = {
  "theme=transportation/type=segment": ["id", "geometry", "subtype", "class", "subclass", "names", "sources", "rail_flags", "bbox"],
  "theme=base/type=water": ["id", "geometry", "subtype", "class", "names", "sources", "is_underground", "level", "bbox"],
  "theme=base/type=land_use": ["id", "geometry", "subtype", "class", "names", "sources", "bbox"],
  "theme=base/type=land": ["id", "geometry", "subtype", "class", "names", "sources", "bbox"],
};

/** The wanted columns this file has (the schema varies a little between types and releases). */
function present(md: FileMetaData, wanted: string[]): string[] {
  const top = new Set(md.schema.slice(1).filter((e, i, all) => i === 0 || isTop(all, i)).map((e) => e.name));
  return wanted.filter((c) => top.has(c));
}
/** Top-level schema elements: walk num_children from the root. */
function isTop(all: FileMetaData["schema"], i: number): boolean {
  let j = 0;
  while (j < all.length) {
    if (j === i) return true;
    j = skip(all, j);
  }
  return false;
}
function skip(all: FileMetaData["schema"], j: number): number {
  const n = all[j]!.num_children ?? 0;
  let k = j + 1;
  for (let c = 0; c < n; c++) k = skip(all, k);
  return k;
}

export interface ReadStats {
  files: number;
  rowGroups: number;
  rowsRead: number;
  rowsInBox: number;
  ms: number;
}

/**
 * Reads are idempotent GETs of immutable files, so a dropped connection or a 5xx is retried (3 attempts, 250 ms then
 * 1 s apart). A 4xx is not: it means the release or index is wrong, and retrying would not change that.
 */
export function retrying(fetchFn: Fetch, waits = [250, 1000]): Fetch {
  return async (url, init) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetchFn(url, init);
        if (res.status < 500 || attempt >= waits.length) return res;
      } catch (e) {
        if (attempt >= waits.length) throw e;
      }
      await new Promise((r) => setTimeout(r, waits[attempt]));
    }
  };
}

/** The rows of one type whose bounding boxes meet `b`, reading only the row groups that can hold them. */
export async function readRows(index: OvertureIndex, type: OvertureType, b: BBox, fetchIn: Fetch, stats?: ReadStats, columns?: string[]): Promise<OvertureRow[]> {
  const fetchFn = retrying(fetchIn);
  const out: OvertureRow[] = [];
  const files = index.files.filter((f) => f.type === type && f.groups.some((g) => intersects(g, b)));
  await Promise.all(
    files.map(async (f) => {
      const url = `${index.base}/${f.key}`;
      const file = cachedAsyncBuffer(await asyncBufferFromUrl({ url, byteLength: f.bytes, fetch: fetchFn as typeof fetch }));
      let md = footers.get(url);
      if (!md) {
        md = parquetMetadataAsync(file);
        footers.set(url, md);
        md.catch(() => footers.delete(url));
        while (footers.size > FOOTERS_KEPT) footers.delete(footers.keys().next().value!);
      }
      const metadata = await md;
      const groups = f.groups.filter((g) => intersects(g, b));
      if (stats) {
        stats.files++;
        stats.rowGroups += groups.length;
      }
      for (const g of groups) {
        const rows = (await parquetReadObjects({ file, metadata, columns: present(metadata, columns ?? COLUMNS[type]), rowStart: g[4], rowEnd: g[5], compressors, utf8: false })) as unknown as OvertureRow[];
        if (stats) stats.rowsRead += rows.length;
        for (const r of rows) if (rowIn(r, b)) out.push(r);
      }
    }),
  );
  if (stats) stats.rowsInBox += out.length;
  // Row groups are read in parallel; order by id so the result does not depend on timing.
  return out.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

/** A description of exactly what was read, kept on the artwork (GeoData.query) so the data can be fetched again. */
export const overtureQuery = (release: string, b: BBox, detail: Detail) => `overture:${release} bbox=${r7(b.south)},${r7(b.west)},${r7(b.north)},${r7(b.east)} detail=${detail}`;

/**
 * Map data for an area, from Overture, as RoutePrint geometry. Polygons are cut to the area (padded), so an ocean or a
 * national park does not carry its whole outline into every print; lines are kept whole (the renderer clips them).
 */
export async function overtureArea(index: OvertureIndex, b: BBox, detail: Detail, fetchFn: Fetch, stats?: ReadStats): Promise<GeoData> {
  const t0 = Date.now();
  const lines: GeoLine[] = [];
  const areas: GeoArea[] = [];
  const padX = (b.east - b.west) * 0.02, padY = (b.north - b.south) * 0.02;
  const rect: Rect = { x0: b.west - padX, y0: b.south - padY, x1: b.east + padX, y1: b.north + padY };
  const round = (c: number[]) => c.map(r7);
  const addArea = (r: OvertureRow, kind: AreaKind, g: Geom) => {
    if (g.kind !== "polygon") return;
    const ref = osmRef(r);
    // One area per polygon: its holes fill even-odd with it, but two polygons of a multipolygon (or two ocean pieces
    // that both cover the frame once clipped) must never cancel each other out.
    for (const poly of g.polys) {
      const rings: number[][] = [];
      for (const ring of poly) {
        const c = round(clipRing(ring, rect));
        if (c.length >= 8 && Math.abs(signedArea(c)) > 0) {
          if (c[0] !== c[c.length - 2] || c[1] !== c[c.length - 1]) c.push(c[0]!, c[1]!);
          rings.push(c);
        }
      }
      if (rings.length) areas.push({ id: ref ? `${ref[0]}${ref[1]}` : `o${r.id}`, kind, rings });
    }
  };
  const addLine = (r: OvertureRow, kind: LineKind, g: Geom) => {
    if (g.kind !== "line") return;
    const ref = osmRef(r);
    const name = r.names?.primary ?? undefined;
    for (const p of g.parts) if (p.length >= 4) lines.push({ id: ref?.[1] ?? 0, kind, coords: round(p), ...(name ? { name } : {}) });
  };
  const [segments, water, landUse, land] = await Promise.all(OVERTURE_TYPES.map((t) => readRows(index, t, b, fetchFn, stats)));
  for (const r of segments!) {
    const k = segmentKind(r, detail);
    if (k) addLine(r, k, toGeom(r.geometry));
  }
  for (const r of water!) {
    const g = toGeom(r.geometry);
    const k = waterKind(r, g.kind === "line", detail);
    if (!k) continue;
    if (g.kind === "line") addLine(r, k as LineKind, g);
    else addArea(r, k as AreaKind, g);
  }
  for (const r of landUse!) {
    const k = landUseKind(r);
    if (k) addArea(r, k, toGeom(r.geometry));
  }
  for (const r of land!) {
    const k = landKind(r);
    if (k) addArea(r, k, toGeom(r.geometry));
  }
  lines.sort((a, c) => a.id - c.id || a.coords[0]! - c.coords[0]! || a.coords[1]! - c.coords[1]!);
  areas.sort((a, c) => (a.id < c.id ? -1 : a.id > c.id ? 1 : a.rings[0]![0]! - c.rings[0]![0]!));
  if (stats) stats.ms = Date.now() - t0;
  return { v: 1, bbox: b, detail, fetchedAt: new Date().toISOString(), query: overtureQuery(index.release, b, detail), lines, areas, coastlines: [], osmBase: `Overture Maps ${index.release}` };
}
