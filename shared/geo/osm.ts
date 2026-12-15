/**
 * OpenStreetMap data for an artwork: the Overpass query that fetches it, and the conversion of Overpass JSON
 * (`out geom`) into RoutePrint's geometry (`GeoData`).
 *
 * Nothing here invents geography: every line and area is an OSM way or relation, with its OSM id kept. Ways are
 * classified only by their own tags; untagged or unknown classes are dropped, never guessed.
 */
import type { BBox } from "./bbox.js";
import { r7 } from "./bbox.js";

export type Detail = "low" | "medium" | "high";

export type LineKind =
  | "motorway"
  | "trunk"
  | "primary"
  | "secondary"
  | "tertiary"
  | "residential"
  | "service"
  | "path"
  | "rail"
  | "river"
  | "stream";
export type AreaKind = "water" | "park" | "wood" | "beach";

export const LINE_KINDS: readonly LineKind[] = ["motorway", "trunk", "primary", "secondary", "tertiary", "residential", "service", "path", "rail", "river", "stream"];
export const AREA_KINDS: readonly AreaKind[] = ["water", "park", "wood", "beach"];

export interface GeoLine {
  /** OSM way id. */
  id: number;
  kind: LineKind;
  /** Flat [lon, lat, lon, lat, ...], 7 decimals. */
  coords: number[];
  /** The way's name tag, kept for verification and for the person's reference; never drawn on the map. */
  name?: string;
}
export interface GeoArea {
  /** "w123" or "r456". */
  id: string;
  kind: AreaKind;
  /** Closed rings, flat [lon, lat, ...]; outer and inner rings together, filled even-odd. */
  rings: number[][];
}
export interface GeoData {
  v: 1;
  /** What was asked of Overpass (the area fetched, larger than the frame). */
  bbox: BBox;
  detail: Detail;
  /** ISO time the data was fetched from Overpass. */
  fetchedAt: string;
  /** The exact Overpass QL sent, so the data can be fetched again. */
  query: string;
  lines: GeoLine[];
  areas: GeoArea[];
  /** natural=coastline ways (land on the left), unmerged. */
  coastlines: Array<{ id: number; coords: number[] }>;
  /** OSM's own timestamp of the data (osm3s.timestamp_osm_base), when Overpass gave one. */
  osmBase?: string;
}

/** Road classes per detail level. Links (motorway_link, ...) go with their class. */
export const HIGHWAYS: Record<Detail, string[]> = {
  low: ["motorway", "trunk", "primary", "secondary", "motorway_link", "trunk_link", "primary_link"],
  medium: ["motorway", "trunk", "primary", "secondary", "tertiary", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "residential", "unclassified", "living_street", "pedestrian", "road"],
  high: [
    "motorway", "trunk", "primary", "secondary", "tertiary", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link",
    "residential", "unclassified", "living_street", "pedestrian", "road", "service", "footway", "path", "cycleway", "track", "steps", "bridleway",
  ],
};

/** Largest frame (ground metres across the longer side) each detail level may fetch: protects Overpass and the print. */
export const MAX_SPAN_M: Record<Detail, number> = { low: 120_000, medium: 30_000, high: 8_000 };

/** The detail a span suggests: dense enough to read, light enough not to turn into noise. */
export function suggestDetail(groundSpanM: number): Detail {
  if (groundSpanM <= 4_000) return "high";
  if (groundSpanM <= 20_000) return "medium";
  return "low";
}

const b = (x: BBox) => `${r7(x.south)},${r7(x.west)},${r7(x.north)},${r7(x.east)}`;

/**
 * The Overpass QL for an area. Deterministic: the same bbox and detail give the same text (it is the cache key).
 * Underground railways (tunnel=yes, subway) are left out: a print shows what is on the surface. So are sidewalks and
 * crossings (footway=sidewalk|crossing): drawn beside every street they double it.
 */
export function overpassQuery(bbox: BBox, detail: Detail): string {
  const q = b(bbox);
  const hw = HIGHWAYS[detail].join("|");
  const parts = [
    `way["highway"~"^(${hw})$"]${detail === "high" ? `["footway"!~"^(sidewalk|crossing)$"]` : ""}(${q});`,
    `way["railway"~"^(rail|light_rail|tram|narrow_gauge)$"]["tunnel"!="yes"](${q});`,
    `way["waterway"~"^(river|canal${detail === "low" ? "" : "|stream"})$"]["tunnel"!~"^(yes|culvert)$"](${q});`,
    `way["natural"="water"](${q});`,
    `relation["natural"="water"](${q});`,
    `way["waterway"="riverbank"](${q});`,
    `relation["waterway"="riverbank"](${q});`,
    `way["landuse"~"^(reservoir|basin)$"](${q});`,
    `way["natural"="coastline"](${q});`,
    `way["leisure"~"^(park|garden|nature_reserve|golf_course|pitch)$"](${q});`,
    `relation["leisure"~"^(park|garden|nature_reserve)$"](${q});`,
    `way["landuse"~"^(forest|grass|meadow|recreation_ground|cemetery|village_green)$"](${q});`,
    `way["natural"~"^(wood|beach|sand)$"](${q});`,
    `relation["natural"~"^(wood|beach)$"](${q});`,
    `relation["landuse"="forest"](${q});`,
  ];
  return `[out:json][timeout:120][maxsize:536870912];\n(\n${parts.map((p) => `  ${p}`).join("\n")}\n);\nout geom qt;`;
}

// ---------------------------------------------------------------- Overpass JSON → GeoData

interface OsmGeomPoint {
  lat: number;
  lon: number;
}
interface OsmWay {
  type: "way";
  id: number;
  tags?: Record<string, string>;
  geometry?: (OsmGeomPoint | null)[];
}
interface OsmMember {
  type: string;
  ref: number;
  role: string;
  geometry?: (OsmGeomPoint | null)[];
}
interface OsmRelation {
  type: "relation";
  id: number;
  tags?: Record<string, string>;
  members?: OsmMember[];
}
export interface OverpassJson {
  osm3s?: { timestamp_osm_base?: string };
  elements: Array<OsmWay | OsmRelation | { type: "node"; id: number }>;
  remark?: string;
}

function lineKind(t: Record<string, string>): LineKind | null {
  const h = t.highway;
  if (h) {
    if (t.area === "yes") return null;
    if (h === "motorway" || h === "motorway_link") return "motorway";
    if (h === "trunk" || h === "trunk_link") return "trunk";
    if (h === "primary" || h === "primary_link") return "primary";
    if (h === "secondary" || h === "secondary_link") return "secondary";
    if (h === "tertiary" || h === "tertiary_link") return "tertiary";
    if (["residential", "unclassified", "living_street", "pedestrian", "road"].includes(h)) return "residential";
    if (h === "service") return "service";
    if (["footway", "path", "cycleway", "track", "steps", "bridleway"].includes(h)) return "path";
    return null;
  }
  if (t.railway && ["rail", "light_rail", "tram", "narrow_gauge"].includes(t.railway) && t.tunnel !== "yes") return "rail";
  if (t.waterway === "river" || t.waterway === "canal") return "river";
  if (t.waterway === "stream") return "stream";
  return null;
}

function areaKind(t: Record<string, string>): AreaKind | null {
  if (t.natural === "water" || t.waterway === "riverbank" || t.landuse === "reservoir" || t.landuse === "basin") return "water";
  if (t.natural === "beach" || t.natural === "sand") return "beach";
  if (t.natural === "wood" || t.landuse === "forest") return "wood";
  if (["park", "garden", "nature_reserve", "golf_course", "pitch"].includes(t.leisure ?? "")) return "park";
  if (["grass", "meadow", "recreation_ground", "cemetery", "village_green"].includes(t.landuse ?? "")) return "park";
  return null;
}

/** Flat coords from Overpass geometry. `null` entries (nodes outside a clipped output) split the line. */
function pieces(geometry: (OsmGeomPoint | null)[] | undefined): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  for (const p of geometry ?? []) {
    if (!p) {
      if (cur.length >= 4) out.push(cur);
      cur = [];
      continue;
    }
    cur.push(r7(p.lon), r7(p.lat));
  }
  if (cur.length >= 4) out.push(cur);
  return out;
}

const closed = (c: number[]) => c.length >= 8 && c[0] === c[c.length - 2] && c[1] === c[c.length - 1];

/**
 * Join open member ways into closed rings by matching endpoints (as a multipolygon's members are drawn). A piece
 * that cannot be closed is dropped: drawing it as an area would fill a wrong shape.
 */
export function assembleRings(parts: number[][]): number[][] {
  const rings: number[][] = [];
  const open: number[][] = [];
  for (const p of parts) (closed(p) ? rings : open).push(p);
  const key = (c: number[], i: number) => `${c[i]},${c[i + 1]}`;
  while (open.length) {
    let cur = open.shift()!;
    let grown = true;
    while (!closed(cur) && grown) {
      grown = false;
      const end = key(cur, cur.length - 2);
      for (let i = 0; i < open.length; i++) {
        const o = open[i]!;
        if (key(o, 0) === end) cur = cur.concat(o.slice(2));
        else if (key(o, o.length - 2) === end) cur = cur.concat(reverseFlat(o).slice(2));
        else continue;
        open.splice(i, 1);
        grown = true;
        break;
      }
    }
    if (closed(cur)) rings.push(cur);
  }
  return rings;
}

export function reverseFlat(c: number[]): number[] {
  const out = new Array<number>(c.length);
  for (let i = 0; i < c.length; i += 2) {
    out[c.length - 2 - i] = c[i]!;
    out[c.length - 1 - i] = c[i + 1]!;
  }
  return out;
}

export function geoFromOverpass(json: OverpassJson, meta: { bbox: BBox; detail: Detail; fetchedAt: string; query: string }): GeoData {
  const lines: GeoLine[] = [];
  const areas: GeoArea[] = [];
  const coastlines: GeoData["coastlines"] = [];
  const seenWays = new Set<number>();
  for (const el of json.elements) {
    if (el.type === "way") {
      const w = el as OsmWay;
      if (seenWays.has(w.id)) continue;
      seenWays.add(w.id);
      const t = w.tags ?? {};
      const ps = pieces(w.geometry);
      if (t.natural === "coastline") {
        for (const c of ps) coastlines.push({ id: w.id, coords: c });
        continue;
      }
      const ak = areaKind(t);
      if (ak && !t.highway) {
        const rings = ps.filter(closed);
        if (rings.length) areas.push({ id: `w${w.id}`, kind: ak, rings });
        continue;
      }
      const lk = lineKind(t);
      if (lk) for (const c of ps) lines.push({ id: w.id, kind: lk, coords: c, ...(t.name ? { name: t.name } : {}) });
    } else if (el.type === "relation") {
      const r = el as OsmRelation;
      const t = r.tags ?? {};
      if (t.type !== "multipolygon") continue;
      const ak = areaKind(t);
      if (!ak) continue;
      const parts = (r.members ?? []).filter((m) => m.type === "way" && (m.role === "outer" || m.role === "inner" || m.role === "")).flatMap((m) => pieces(m.geometry));
      const rings = assembleRings(parts);
      if (rings.length) areas.push({ id: `r${r.id}`, kind: ak, rings });
    }
  }
  // A stable order, whatever order Overpass returned (`qt` sorts by quadtile; this makes it independent of that too).
  lines.sort((a, b) => a.id - b.id || a.coords[0]! - b.coords[0]! || a.coords[1]! - b.coords[1]!);
  areas.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  coastlines.sort((a, b) => a.id - b.id || a.coords[0]! - b.coords[0]!);
  return { v: 1, bbox: meta.bbox, detail: meta.detail, fetchedAt: meta.fetchedAt, query: meta.query, lines, areas, coastlines, ...(json.osm3s?.timestamp_osm_base ? { osmBase: json.osm3s.timestamp_osm_base } : {}) };
}

// ---------------------------------------------------------------- compact transport

/** Coordinates as integers of 1e-7 degrees, delta-encoded per line: a third of the JSON size. */
export interface PackedGeo extends Omit<GeoData, "lines" | "areas" | "coastlines"> {
  packed: 1;
  lines: Array<[number, LineKind, number[], string?]>;
  areas: Array<[string, AreaKind, number[][]]>;
  coastlines: Array<[number, number[]]>;
}

function pack(c: number[]): number[] {
  const out = new Array<number>(c.length);
  let px = 0;
  let py = 0;
  for (let i = 0; i < c.length; i += 2) {
    const x = Math.round(c[i]! * 1e7);
    const y = Math.round(c[i + 1]! * 1e7);
    out[i] = x - px;
    out[i + 1] = y - py;
    px = x;
    py = y;
  }
  return out;
}
function unpack(c: number[]): number[] {
  const out = new Array<number>(c.length);
  let x = 0;
  let y = 0;
  for (let i = 0; i < c.length; i += 2) {
    x += c[i]!;
    y += c[i + 1]!;
    out[i] = x / 1e7;
    out[i + 1] = y / 1e7;
  }
  return out;
}

export function packGeo(g: GeoData): PackedGeo {
  const { lines, areas, coastlines, ...rest } = g;
  return {
    ...rest,
    packed: 1,
    lines: lines.map((l) => (l.name ? [l.id, l.kind, pack(l.coords), l.name] : [l.id, l.kind, pack(l.coords)])),
    areas: areas.map((a) => [a.id, a.kind, a.rings.map(pack)]),
    coastlines: coastlines.map((c) => [c.id, pack(c.coords)]),
  };
}

export function unpackGeo(p: PackedGeo): GeoData {
  const { lines, areas, coastlines, packed: _packed, ...rest } = p;
  return {
    ...rest,
    lines: lines.map(([id, kind, c, name]) => ({ id, kind, coords: unpack(c), ...(name ? { name } : {}) })),
    areas: areas.map(([id, kind, rings]) => ({ id, kind, rings: rings.map(unpack) })),
    coastlines: coastlines.map(([id, c]) => ({ id, coords: unpack(c) })),
  };
}

/** An empty dataset (a journey drawn with no map, or before the map arrives). */
export function emptyGeo(bbox: BBox): GeoData {
  return { v: 1, bbox, detail: "low", fetchedAt: "", query: "", lines: [], areas: [], coastlines: [] };
}
