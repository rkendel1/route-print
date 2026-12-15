// Real-data evidence: geocode real places with Nominatim, fetch their streets/water/parks/coastline from Overpass,
// render them with the engine at two extents each, and check the geography (known streets present, the rendered
// extent's corners equal the requested ones, sea/land pixels where they should be). Also derives a running loop from
// OSM ways in Central Park and a hiking route from an OSM route=hiking relation, writes them as GPX, and renders them.
//
// NOT part of `npm test` (it calls OpenStreetMap). Run: npm run evidence. Responses are kept in .feltkit/osm-replay,
// so a rerun replays them (REPLAY_ONLY=1 forbids the network). Writes docs/evidence/real-data.{json,md},
// docs/samples/*.png|svg, docs/evidence/gpx/*.gpx. Print-ready files at real Prodigi print areas go to docs/samples/print/.
import { createHash } from "node:crypto";
import { createWriteStream, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { expand, roundBox, type BBox } from "../shared/geo/bbox.ts";
import { compositionExtent, fitJourney, frameAspect, groundSpan, journeyComposition, placeComposition, type Composition, type PlaceRef } from "../shared/geo/composition.ts";
import { journeyLines, parseGpx, writeGpx, type GpxPoint } from "../shared/geo/gpx.ts";
import { EARTH_RADIUS_MERCATOR, groundScale, haversine } from "../shared/geo/mercator.ts";
import { reverseFlat, geoFromOverpass, MAX_SPAN_M, overpassQuery, suggestDetail, type Detail, type GeoData } from "../shared/geo/osm.ts";
import { printArea, printSize } from "../shared/geo/print.ts";
import { renderArea } from "../shared/geo/render.ts";
import { STYLES, type StyleId } from "../shared/geo/styles.ts";
import { journeyStats } from "../shared/geo/stats.ts";
import { renderPng } from "../feltkit/render/png.ts";
import { log, osm, ROOT } from "./lib/osm-live.mts";
import { OVERTURE_RELEASE, overtureArea, readRows, toGeom, type OvertureIndex, type OvertureRow, type ReadStats } from "../shared/mapdata/overture.ts";
import { readFileSync } from "node:fs";

/** Map geometry source, as on the server (feltkit/_env.ts): Overture unless ROUTEPRINT_MAPDATA=overpass. */
const SOURCE = process.env.ROUTEPRINT_MAPDATA === "overpass" ? "overpass" : "overture";
const INDEX = JSON.parse(readFileSync(new URL(`../assets/overture/${OVERTURE_RELEASE}.json`, import.meta.url), "utf8")) as OvertureIndex;
const overtureReads: Array<{ query: string } & ReadStats> = [];

const EVIDENCE = join(ROOT, "docs/evidence");
const SAMPLES = join(ROOT, "docs/samples");
mkdirSync(join(EVIDENCE, "gpx"), { recursive: true });

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const now = new Date().toISOString();

interface PlaceSpec {
  slug: string;
  q: string;
  kind: string;
  style: StyleId;
  /** Ground metres across the frame, close and wide. */
  spans: [number, number];
  /** Streets (OSM name tags) that must be in the data for this place. */
  expect: string[];
  /** Points to sample in the PNG: [lat, lon, "water" | "land"], checked when inside the extent. */
  probes?: Array<[number, number, "water" | "land"]>;
}

const PLACES: PlaceSpec[] = [
  { slug: "manhattan", q: "Manhattan, New York", kind: "dense city", style: "minimal", spans: [3500, 12000], expect: ["Broadway", "Park Avenue", "Lexington Avenue"] },
  { slug: "le-marais", q: "Le Marais, Paris", kind: "neighbourhood", style: "classic", spans: [1800, 5000], expect: ["Rue des Rosiers", "Rue de Rivoli", "Rue Vieille du Temple"] },
  {
    slug: "san-francisco",
    q: "San Francisco, California",
    kind: "coastal city",
    style: "coastal",
    spans: [5000, 13000],
    expect: ["Market Street", "Lombard Street", "Van Ness Avenue"],
    // 37.8065,-122.4400 was an earlier probe: it lies inside OSM way 16761472 (Marina Green, leisure=park), so the
    // shoreline park is drawn there, correctly; the bay probe is now 37.8120,-122.4400, in open water off the Marina.
    probes: [[37.8120, -122.4400, "water"], [37.7880, -122.4200, "land"], [37.8125, -122.3900, "water"]],
  },
  { slug: "pienza", q: "Pienza, Siena, Italy", kind: "rural", style: "modern", spans: [3500, 14000], expect: ["Corso il Rossellino"] },
  { slug: "venice", q: "Venezia, Veneto, Italy", kind: "complex network", style: "monochrome", spans: [1600, 4500], expect: ["Strada Nova", "Canal Grande"] },
  { slug: "boston", q: "Downtown Boston, Massachusetts", kind: "complex network", style: "coordinates", spans: [1500, 4000], expect: ["Washington Street", "Tremont Street", "Congress Street"] },
];

const SIZE = "poster-18x24";
const LONG_SIDE = 1600;
const ppiFor = (c: Composition) => LONG_SIDE / Math.max(printSize(c.sizeId).widthIn, printSize(c.sizeId).heightIn);

/** Independent check of the extent: centre ± span/2 in Mercator, inverse-projected by the textbook formula. */
function expectedExtent(c: Composition): BBox {
  const R = EARTH_RADIUS_MERCATOR;
  const cx = (c.view.center.lon * Math.PI) / 180 * R;
  const cy = R * Math.log(Math.tan(Math.PI / 4 + (c.view.center.lat * Math.PI) / 360));
  const h = c.view.span * frameAspect(c);
  const lat = (y: number) => (Math.atan(Math.sinh(y / R)) * 180) / Math.PI;
  const lon = (x: number) => (x / R) * (180 / Math.PI);
  return { south: lat(cy - h / 2), west: lon(cx - c.view.span / 2), north: lat(cy + h / 2), east: lon(cx + c.view.span / 2) };
}

async function fetchGeo(bbox: BBox, detail: Detail): Promise<{ geo: GeoData; bytes: number; ms: number; cached: boolean }> {
  if (SOURCE === "overture") {
    const stats: ReadStats = { files: 0, rowGroups: 0, rowsRead: 0, rowsInBox: 0, ms: 0 };
    const geo = await overtureArea(INDEX, roundBox(bbox), detail, fetch, stats);
    overtureReads.push({ query: geo.query, ...stats });
    return { geo, bytes: 0, ms: stats.ms, cached: false };
  }
  const before = log.length;
  const query = overpassQuery(roundBox(bbox), detail);
  const json = await osm.overpass(query);
  const ex = log.slice(before).find((l) => l.body);
  return { geo: geoFromOverpass(json, { bbox: roundBox(bbox), detail, fetchedAt: ex?.fetchedAt ?? now, query }), bytes: ex?.bytes ?? 0, ms: ex?.ms ?? 0, cached: ex?.cached ?? false };
}

function detailFor(groundM: number, bbox: BBox): Detail {
  let d = suggestDetail(groundM);
  const size = Math.max(haversine({ lat: bbox.south, lon: bbox.west }, { lat: bbox.south, lon: bbox.east }), haversine({ lat: bbox.south, lon: bbox.west }, { lat: bbox.north, lon: bbox.west }));
  while (size > MAX_SPAN_M[d] * 1.5 && d !== "low") d = d === "high" ? "medium" : "low";
  return d;
}

async function render(c: Composition, geo: GeoData, name: string, opts: { svg?: boolean } = {}) {
  const ppi = ppiFor(c);
  const area = printArea(printSize(c.sizeId), c.orientation, ppi);
  const t0 = performance.now();
  const { scene, svg, quality } = renderArea(c, geo, area);
  const composeMs = Math.round(performance.now() - t0);
  const png = await renderPng(scene, { ppi });
  writeFileSync(join(SAMPLES, `${name}.png`), png.buffer!);
  const svgBytes = Buffer.byteLength(svg);
  const keepSvg = opts.svg !== false && svgBytes < 4 * 1024 * 1024;
  if (keepSvg) writeFileSync(join(SAMPLES, `${name}.svg`), svg);
  return { scene, quality, area, png: { file: `docs/samples/${name}.png`, bytes: png.bytes, ms: png.ms, sha256: sha(png.buffer!) }, svg: { file: keepSvg ? `docs/samples/${name}.svg` : null, bytes: svgBytes, sha256: sha(svg), committed: keepSvg }, composeMs, pngBuffer: png.buffer! };
}

function pixelAt(pngBuf: Buffer, scene: { frame: { x0: number; y0: number; x1: number; y1: number }; extent: BBox }, lat: number, lon: number): string | null {
  const e = scene.extent;
  if (lat < e.south || lat > e.north || lon < e.west || lon > e.east) return null;
  const R = EARTH_RADIUS_MERCATOR;
  const my = (l: number) => R * Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360));
  const fx = (lon - e.west) / (e.east - e.west);
  const fy = (my(e.north) - my(lat)) / (my(e.north) - my(e.south));
  const x = Math.round(scene.frame.x0 + fx * (scene.frame.x1 - scene.frame.x0));
  const y = Math.round(scene.frame.y0 + fy * (scene.frame.y1 - scene.frame.y0));
  const png = PNG.sync.read(pngBuf);
  const i = (y * png.width + x) * 4;
  return `#${[png.data[i]!, png.data[i + 1]!, png.data[i + 2]!].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

const results: Record<string, unknown>[] = [];
/** Compositions drawn above, for the print-ready files. */
const made = new Map<string, { c: Composition; title: string }>();
const failures: string[] = [];

// ---------------------------------------------------------------- places
for (const spec of PLACES) {
  const entry: Record<string, unknown> = { slug: spec.slug, query: spec.q, kind: spec.kind, style: spec.style };
  results.push(entry);
  try {
    const places = await osm.search(spec.q, { limit: 5 });
    const place = places[0];
    if (!place) throw new Error("Nominatim found nothing");
    entry.place = { osmType: place.osmType, osmId: place.osmId, displayName: place.displayName, lat: place.lat, lon: place.lon, bbox: place.bbox };
    const rev = await osm.reverse(place.lat, place.lon, { zoom: 14 });
    entry.reverse = rev ? { osmType: rev.osmType, osmId: rev.osmId, displayName: rev.displayName } : null;
    entry.renders = [];
    for (const [i, groundM] of spec.spans.entries()) {
      const label = i === 0 ? "close" : "wide";
      let c = placeComposition(place as PlaceRef, spec.q, now, `${spec.slug}-${label}`);
      c = { ...c, style: spec.style, typography: STYLES[spec.style].typography, sizeId: SIZE, view: { center: { lat: place.lat, lon: place.lon }, span: groundM / groundScale(place.lat) } };
      const { bbox } = compositionExtent(c);
      const want = expectedExtent(c);
      const fetchBox = expand(bbox, 0.03);
      const detail = detailFor(groundM, fetchBox);
      c = { ...c, detail };
      const f = await fetchGeo(fetchBox, detail);
      const r = await render(c, f.geo, `${spec.slug}-${label}`);
      made.set(`${spec.slug}-${label}`, { c, title: spec.q });
      const cornerErr = Math.max(Math.abs(r.scene.extent.south - want.south), Math.abs(r.scene.extent.north - want.north), Math.abs(r.scene.extent.west - want.west), Math.abs(r.scene.extent.east - want.east));
      const inFrame = f.geo.lines.filter((l) => {
        for (let k = 0; k < l.coords.length; k += 2) if (l.coords[k]! >= bbox.west && l.coords[k]! <= bbox.east && l.coords[k + 1]! >= bbox.south && l.coords[k + 1]! <= bbox.north) return true;
        return false;
      });
      // Case-insensitive: OSM capitalisation changes over time ("Corso il Rossellino" is now "Corso Il Rossellino").
      const names = new Map(inFrame.filter((l) => l.name).map((l) => [l.name!.toLowerCase(), l.name!]));
      const found = spec.expect.map((n) => ({ name: n, found: names.has(n.toLowerCase()), asInData: names.get(n.toLowerCase()) ?? null, ways: inFrame.filter((l) => l.name?.toLowerCase() === n.toLowerCase()).map((l) => l.id).slice(0, 5) }));
      const probes = (spec.probes ?? []).map(([lat, lon, want]) => {
        const got = pixelAt(r.pngBuffer, r.scene, lat, lon);
        const pal = STYLES[c.style].palette;
        return { lat, lon, want, got, ok: got === null ? null : want === "water" ? got === pal.water : got !== pal.water };
      });
      const kinds: Record<string, number> = {};
      for (const l of f.geo.lines) kinds[l.kind] = (kinds[l.kind] ?? 0) + 1;
      for (const a of f.geo.areas) kinds[`area:${a.kind}`] = (kinds[`area:${a.kind}`] ?? 0) + 1;
      (entry.renders as unknown[]).push({
        label,
        groundSpanM: Math.round(groundSpan(c)),
        detail,
        overpassQuery: f.geo.query,
        fetchedBBox: f.geo.bbox,
        fetchedAt: f.geo.fetchedAt,
        osmBase: f.geo.osmBase,
        overpass: { bytes: f.bytes, ms: f.ms, replayed: f.cached },
        counts: { lines: f.geo.lines.length, areas: f.geo.areas.length, coastlines: f.geo.coastlines.length, ...kinds },
        extent: { rendered: r.scene.extent, independent: want, maxCornerErrorDeg: cornerErr, ok: cornerErr < 1e-9 },
        knownStreets: found,
        coast: r.scene.coast,
        probes,
        quality: r.quality,
        area: r.area,
        composeMs: r.composeMs,
        png: r.png,
        svg: r.svg,
      });
      if (cornerErr >= 1e-9) failures.push(`${spec.slug}/${label}: extent corner error ${cornerErr}`);
      for (const s of found) if (!s.found) failures.push(`${spec.slug}/${label}: street "${s.name}" not in data`);
      for (const p of probes) if (p.ok === false) failures.push(`${spec.slug}/${label}: probe ${p.lat},${p.lon} wanted ${p.want}, got ${p.got}`);
      console.log(`${spec.slug} ${label}: ${f.geo.lines.length} lines, ${f.geo.areas.length} areas, ${f.geo.coastlines.length} coast; ${r.quality.level}; streets ${found.filter((s) => s.found).length}/${found.length}; png ${r.png.bytes} B`);
    }
  } catch (e) {
    entry.error = e instanceof Error ? e.message : String(e);
    failures.push(`${spec.slug}: ${entry.error}`);
    console.log(`${spec.slug}: FAILED ${entry.error}`);
  }
}

// ---------------------------------------------------------------- journeys from OSM

/** Join ways into one path: greedily extend a chain at either end with a way that shares an endpoint. */
function joinWays(ways: number[][]): number[] {
  const key = (c: number[], i: number) => `${c[i]},${c[i + 1]}`;
  const rest = ways.map((w) => w.slice());
  let best: number[] = [];
  while (rest.length) {
    let chain = rest.shift()!;
    let grown = true;
    while (grown) {
      grown = false;
      for (let i = 0; i < rest.length; i++) {
        const w = rest[i]!;
        const head = key(chain, 0), tail = key(chain, chain.length - 2);
        const ws = key(w, 0), we = key(w, w.length - 2);
        const rev = () => { const o: number[] = []; for (let k = w.length - 2; k >= 0; k -= 2) o.push(w[k]!, w[k + 1]!); return o; };
        if (ws === tail) chain = chain.concat(w.slice(2));
        else if (we === tail) chain = chain.concat(rev().slice(2));
        else if (we === head) chain = w.concat(chain.slice(2));
        else if (ws === head) chain = rev().concat(chain.slice(2));
        else continue;
        rest.splice(i, 1);
        grown = true;
        break;
      }
    }
    if (chain.length > best.length) best = chain;
  }
  return best;
}

/** A loop through a graph of ways: prune dead ends (the 2-core), then walk it, preferring to stay on the same way. */
function traceLoop(ways: Array<{ id: number; name?: string; coords: number[] }>): { loop: number[]; note: string } {
  const adj = new Map<string, Array<{ to: string; way: number; edge: string }>>();
  const pos = new Map<string, [number, number]>();
  for (const w of ways)
    for (let i = 0; i + 3 < w.coords.length; i += 2) {
      const a = `${w.coords[i]},${w.coords[i + 1]}`, b = `${w.coords[i + 2]},${w.coords[i + 3]}`;
      if (a === b) continue;
      pos.set(a, [w.coords[i]!, w.coords[i + 1]!]);
      pos.set(b, [w.coords[i + 2]!, w.coords[i + 3]!]);
      const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (!adj.has(a)) adj.set(a, []);
      if (!adj.has(b)) adj.set(b, []);
      if (adj.get(a)!.some((e) => e.edge === edge)) continue;
      adj.get(a)!.push({ to: b, way: w.id, edge });
      adj.get(b)!.push({ to: a, way: w.id, edge });
    }
  // 2-core: remove nodes of degree < 2 until none remain.
  let pruned = 0;
  for (let changed = true; changed; ) {
    changed = false;
    for (const [n, es] of adj) {
      if (es.length >= 2) continue;
      for (const e of es) adj.set(e.to, adj.get(e.to)!.filter((x) => x.edge !== e.edge));
      adj.delete(n);
      pruned++;
      changed = true;
    }
  }
  if (!adj.size) return { loop: [], note: "no cycle in these ways" };
  const junctions = [...adj.values()].filter((e) => e.length > 2).length;
  // Start at the southernmost node; walk, never reusing an edge, preferring the same way, until back at the start.
  const start = [...adj.keys()].sort((a, b) => pos.get(a)![1] - pos.get(b)![1] || pos.get(a)![0] - pos.get(b)![0])[0]!;
  const used = new Set<string>();
  const path = [start];
  let cur = start;
  let way = -1;
  for (let guard = 0; guard < 100000; guard++) {
    const options = adj.get(cur)!.filter((e) => !used.has(e.edge));
    if (!options.length) break;
    const pick = options.find((e) => e.way === way) ?? options[0]!;
    used.add(pick.edge);
    way = pick.way;
    cur = pick.to;
    path.push(cur);
    if (cur === start) break;
  }
  const closed = cur === start && path.length > 3;
  return { loop: closed ? path.flatMap((k) => pos.get(k)!) : [], note: `${pruned} dead-end nodes pruned; ${junctions} junction nodes in the 2-core; walk ${closed ? "closed" : "did not close"} after ${path.length} nodes` };
}

/** Every chain of ways joined end to end (joinWays keeps only the longest). */
function chainsOf(parts: number[][]): number[][] {
  const out: number[][] = [];
  let rest = parts.map((p) => p.slice());
  while (rest.length) {
    const best = joinWays(rest);
    out.push(best);
    // Remove the parts used by `best`: a part is used if both its endpoints are on the chain.
    const on = new Set<string>();
    for (let i = 0; i < best.length; i += 2) on.add(`${best[i]},${best[i + 1]}`);
    rest = rest.filter((p) => !(on.has(`${p[0]},${p[1]}`) && on.has(`${p[p.length - 2]},${p[p.length - 1]}`)));
  }
  return out;
}

/** Shortest path between two points over a network of ways (Dijkstra on shared vertices). */
function shortestPath(network: number[][], from: string, to: string): number[] | null {
  const adj = new Map<string, Array<[string, number]>>();
  const pos = new Map<string, [number, number]>();
  for (const w of network)
    for (let i = 0; i + 3 < w.length; i += 2) {
      const a = `${w[i]},${w[i + 1]}`, b = `${w[i + 2]},${w[i + 3]}`;
      const d = haversine({ lat: w[i + 1]!, lon: w[i]! }, { lat: w[i + 3]!, lon: w[i + 2]! });
      pos.set(a, [w[i]!, w[i + 1]!]);
      pos.set(b, [w[i + 2]!, w[i + 3]!]);
      (adj.get(a) ?? adj.set(a, []).get(a)!).push([b, d]);
      (adj.get(b) ?? adj.set(b, []).get(b)!).push([a, d]);
    }
  if (!adj.has(from) || !adj.has(to)) return null;
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const open = new Set<string>([from]);
  while (open.size) {
    let u = "";
    let best = Infinity;
    for (const n of open) if (dist.get(n)! < best) [u, best] = [n, dist.get(n)!];
    open.delete(u);
    if (u === to) break;
    if (best > 3000) return null; // no join longer than 3 km
    for (const [v, d] of adj.get(u)!) if (best + d < (dist.get(v) ?? Infinity)) { dist.set(v, best + d); prev.set(v, u); open.add(v); }
  }
  if (!dist.has(to)) return null;
  const keys = [to];
  while (keys[0] !== from) keys.unshift(prev.get(keys[0]!)!);
  return keys.flatMap((k) => pos.get(k)!);
}

/** Named sections, east to west, each gap closed along the network. */
function joinAlongNetwork(chains: number[][], network: number[][]): { path: number[]; joins: Array<{ metres: number }> } {
  const end = (c: number[]) => `${c[c.length - 2]},${c[c.length - 1]}`;
  const dist = (a: string, b: string) => { const [x1, y1] = a.split(",").map(Number), [x2, y2] = b.split(",").map(Number); return haversine({ lat: y1!, lon: x1! }, { lat: y2!, lon: x2! }); };
  const rest = chains.filter((c) => c.length >= 4);
  // Start at the easternmost end (Mill Valley).
  rest.sort((a, b) => Math.max(b[0]!, b[b.length - 2]!) - Math.max(a[0]!, a[a.length - 2]!));
  let path = rest.shift()!;
  if (path[0]! < path[path.length - 2]!) path = reverseFlat(path);
  const joins: Array<{ metres: number }> = [];
  while (rest.length) {
    const here = end(path);
    let pick = -1, flip = false, d = Infinity;
    rest.forEach((c, i) => {
      const s = dist(here, `${c[0]},${c[1]}`), e = dist(here, end(c));
      if (s < d) [pick, flip, d] = [i, false, s];
      if (e < d) [pick, flip, d] = [i, true, e];
    });
    let next = rest.splice(pick, 1)[0]!;
    if (flip) next = reverseFlat(next);
    const link = shortestPath(network, here, `${next[0]},${next[1]}`);
    if (!link) continue; // cannot be joined on mapped ways: left out rather than drawn across country
    let m = 0;
    for (let i = 2; i < link.length; i += 2) m += haversine({ lat: link[i - 1]!, lon: link[i - 2]! }, { lat: link[i + 1]!, lon: link[i]! });
    if (m > 0) joins.push({ metres: m });
    path = path.concat(link.slice(2), next.slice(2));
  }
  return { path, joins };
}

let hikeJoins: Array<{ metres: number }> = [];

const journeys: Record<string, unknown>[] = [];
async function journey(slug: string, title: string, activity: "run" | "hike", gpxText: string, style: StyleId, gpxMeta: Record<string, unknown>) {
  const gpxFile = `docs/evidence/gpx/${slug}.gpx`;
  writeFileSync(join(ROOT, gpxFile), gpxText);
  const gpx = parseGpx(gpxText);
  const lines = journeyLines(gpx);
  let c = journeyComposition({ origin: "gpx", fileName: `${slug}.gpx`, lines }, title, activity, now, slug);
  c = { ...c, style, typography: STYLES[style].typography, sizeId: SIZE };
  fitJourney(c);
  const { bbox } = compositionExtent(c);
  const fetchBox = expand(bbox, 0.03);
  c.detail = detailFor(groundSpan(c), fetchBox);
  const f = await fetchGeo(fetchBox, c.detail);
  const r = await render(c, f.geo, `journey-${slug}`);
  made.set(`journey-${slug}`, { c, title });
  const stats = journeyStats(lines);
  journeys.push({ slug, title, gpx: gpxFile, ...gpxMeta, stats, overpassQuery: f.geo.query, fetchedAt: f.geo.fetchedAt, counts: { lines: f.geo.lines.length, areas: f.geo.areas.length }, quality: r.quality, png: r.png, svg: r.svg });
  console.log(`journey ${slug}: ${(stats.distanceM / 1000).toFixed(2)} km, ${lines[0]!.length} points; ${r.quality.level}`);
}

try {
  // Running loop: Central Park's drive loop, traced from OSM ways named East Drive / West Drive / Center Drive.
  const cpBox = { south: 40.764, west: -73.982, north: 40.8005, east: -73.9485 };
  let q: string;
  let ways: Array<{ id: number; name?: string; coords: number[] }>;
  if (SOURCE === "overture") {
    q = `overture:${OVERTURE_RELEASE} theme=transportation/type=segment subtype=road names.primary in (East Drive, West Drive, Center Drive) bbox=${cpBox.south},${cpBox.west},${cpBox.north},${cpBox.east}`;
    const rows = await readRows(INDEX, "theme=transportation/type=segment", cpBox, fetch);
    ways = rows.filter((r) => r.subtype === "road" && /^(East Drive|West Drive|Center Drive)$/.test(r.names?.primary ?? "")).flatMap((r) => {
      const g = toGeom(r.geometry);
      const id = Number(/^w(\d+)/.exec((r.sources ?? []).find((x) => x.dataset === "OpenStreetMap" && !x.property)?.record_id ?? "")?.[1] ?? 0);
      return g.kind === "line" ? g.parts.map((coords) => ({ id, name: r.names?.primary ?? undefined, coords })) : [];
    });
  } else {
    q = `[out:json][timeout:60];\nway["highway"]["name"~"^(East Drive|West Drive|Center Drive)$"](${cpBox.south},${cpBox.west},${cpBox.north},${cpBox.east});\nout geom qt;`;
    const json = await osm.overpass(q);
    ways = json.elements.filter((e) => e.type === "way").map((e) => {
      const w = e as unknown as { id: number; tags?: Record<string, string>; geometry: Array<{ lat: number; lon: number }> };
      return { id: w.id, name: w.tags?.name, coords: w.geometry.flatMap((p) => [p.lon, p.lat]) };
    });
  }
  const { loop, note } = traceLoop(ways);
  if (loop.length < 8) throw new Error(`could not trace a loop: ${note}`);
  // No times: none were recorded, and a poster must not show a pace nobody ran.
  const pts: GpxPoint[] = [];
  for (let i = 0; i < loop.length; i += 2) pts.push({ lat: loop[i + 1]!, lon: loop[i]! });
  const desc = `Traced from OpenStreetMap (© OpenStreetMap contributors, ODbL): the 2-core of the graph of highway ways named East Drive, West Drive and Center Drive in Central Park (${SOURCE === "overture" ? `Overture Maps ${OVERTURE_RELEASE}, OSM-derived` : `Overpass, ${now.slice(0, 10)}`}), walked from its southernmost node. ${note}. Way ids: ${[...new Set(ways.map((w) => w.id))].join(",")}. No times (none were recorded) and no elevation (OSM has none).`;
  await journey("central-park-loop", "Central Park Loop", "run", writeGpx({ name: "Central Park Loop", desc, type: "running", segments: [pts] }), "minimal", { source: SOURCE === "overture" ? `osm ways via Overture ${OVERTURE_RELEASE}` : "osm ways", overpassQuery: q, wayIds: [...new Set(ways.map((w) => w.id))], trace: note });
} catch (e) {
  failures.push(`running loop: ${e instanceof Error ? e.message : String(e)}`);
  console.log(`running loop FAILED: ${e instanceof Error ? e.message : String(e)}`);
}

try {
  // Hiking: an OSM route=hiking relation (Dipsea Trail, Mill Valley to Stinson Beach), member ways joined end to end.
  let rel: { id: number; tags?: Record<string, string> };
  let ways: Array<{ id: number; geometry?: Array<{ lat: number; lon: number }> }>;
  let q: string;
  if (SOURCE === "overture") {
    // Overture carries no Dipsea route relation here, but the trail's own ways are named "Dipsea Trail" (about 9.3 km
    // of them). Where the trail uses streets and steps under other names, the named sections do not touch: those gaps
    // are joined along the shortest connecting OSM ways (every metre a mapped way), and each join is recorded.
    const box = { south: 37.85, west: -122.70, north: 37.93, east: -122.50 };
    q = `overture:${OVERTURE_RELEASE} theme=transportation/type=segment names.primary = "Dipsea Trail", gaps joined by shortest path over subtype=road segments, bbox=${box.south},${box.west},${box.north},${box.east}`;
    const rows = await readRows(INDEX, "theme=transportation/type=segment", box, fetch);
    const lineOf = (r: OvertureRow) => { const g = toGeom(r.geometry); return g.kind === "line" ? g.parts : []; };
    const named = rows.filter((r) => /^Dipsea Trail$/i.test(r.names?.primary ?? "")).flatMap(lineOf);
    if (!named.length) throw new Error("no Overture segment named Dipsea Trail");
    const network = rows.filter((r) => r.subtype === "road").flatMap(lineOf);
    const { path, joins } = joinAlongNetwork(chainsOf(named), network);
    hikeJoins = joins;
    rel = { id: 0, tags: { name: "Dipsea Trail" } };
    ways = [{ id: 0, geometry: Array.from({ length: path.length / 2 }, (_, i) => ({ lon: path[i * 2]!, lat: path[i * 2 + 1]! })) }];
  } else {
    const find = `[out:json][timeout:60];\nrelation["route"="hiking"]["name"~"Dipsea"](37.85,-122.70,37.93,-122.50);\nout tags;`;
    const rels = (await osm.overpass(find)).elements as unknown as Array<{ id: number; tags?: Record<string, string> }>;
    const found = rels.find((r) => /^Dipsea Trail$/i.test(r.tags?.name ?? "")) ?? rels[0];
    if (!found) throw new Error("no route=hiking relation named Dipsea found");
    rel = found;
    q = `[out:json][timeout:90];\nrelation(${rel.id});\nway(r);\nout geom;`;
    ways = ((await osm.overpass(q)).elements as unknown as Array<{ id: number; type: string; geometry?: Array<{ lat: number; lon: number }> }>).filter((e) => e.type === "way" && e.geometry);
  }
  const path = joinWays(ways.map((w) => w.geometry!.flatMap((p) => [p.lon, p.lat])));
  const pts: GpxPoint[] = [];
  for (let i = 0; i < path.length; i += 2) pts.push({ lat: path[i + 1]!, lon: path[i]! });
  const total = ways.reduce((s, w) => s + w.geometry!.length, 0);
  const desc = `${SOURCE === "overture" ? `OpenStreetMap ways named "Dipsea Trail", via Overture Maps ${OVERTURE_RELEASE}; ${hikeJoins.length} gaps between named sections joined along the shortest connecting OSM ways (${hikeJoins.map((j) => `${Math.round(j.metres)} m`).join(", ")}), which may differ from the race route where it uses other streets` : `OpenStreetMap relation ${rel.id} (route=hiking, "${rel.tags?.name}")`}, © OpenStreetMap contributors, ODbL.${SOURCE === "overture" ? ` ${pts.length} points.` : ` ${ways.length} member ways joined end to end; the longest connected chain is kept (${pts.length} of ${total} member points).`} No times, no elevation: OSM has neither.`;
  await journey("dipsea-trail", rel.tags?.name ?? "Dipsea Trail", "hike", writeGpx({ name: rel.tags?.name ?? "Dipsea Trail", desc, type: "hiking", segments: [pts] }), "classic", { source: SOURCE === "overture" ? `osm ways named "Dipsea Trail" via Overture ${OVERTURE_RELEASE}, ${hikeJoins.length} gaps joined on mapped ways` : `osm relation ${rel.id}`, relationTags: rel.tags, overpassQuery: q, memberWays: ways.length, keptPoints: pts.length, memberPoints: total });
} catch (e) {
  failures.push(`hiking route: ${e instanceof Error ? e.message : String(e)}`);
  console.log(`hiking route FAILED: ${e instanceof Error ? e.message : String(e)}`);
}

// ---------------------------------------------------------------- print-ready files
// Each artwork re-laid out for a real product and rendered at that product's exact print area (pixels from the Prodigi
// sandbox, docs/evidence/prodigi-sandbox.json), as the order service does (feltkit/orders.ts). Written to
// docs/samples/print/; the PNG is what would be sent to the printer.
const SANDBOX = JSON.parse(readFileSync(join(EVIDENCE, "prodigi-sandbox.json"), "utf8")) as { products: Array<{ product: string; sku: string; printArea: [number, number] }> };
const PRINTS: Array<{ role: string; from: string; product: string; orientation: "portrait" | "landscape" }> = [
  { role: "city", from: "san-francisco-wide", product: "fineart-16x24", orientation: "portrait" },
  { role: "neighbourhood", from: "le-marais-close", product: "poster-18x24", orientation: "portrait" },
  { role: "running route", from: "journey-central-park-loop", product: "fineart-12x16", orientation: "portrait" },
  { role: "hiking route", from: "journey-dipsea-trail", product: "canvas-16x20", orientation: "landscape" },
];
const prints: Record<string, unknown>[] = [];
mkdirSync(join(SAMPLES, "print"), { recursive: true });
for (const p of PRINTS) {
  try {
    const src = made.get(p.from);
    if (!src) throw new Error(`${p.from} was not drawn`);
    const vendor = SANDBOX.products.find((x) => x.product === p.product);
    if (!vendor) throw new Error(`no sandbox print area for ${p.product}`);
    const c: Composition = structuredClone(src.c);
    c.sizeId = p.product;
    c.orientation = p.orientation;
    if (c.mode === "journey") fitJourney(c);
    const { bbox } = compositionExtent(c);
    c.detail = detailFor(groundSpan(c), expand(bbox, 0.03));
    const f = await fetchGeo(expand(bbox, 0.03), c.detail);
    const [pw, ph] = vendor.printArea;
    const size = printSize(p.product);
    const page = p.orientation === "landscape" ? { widthIn: size.heightIn, heightIn: size.widthIn } : { widthIn: size.widthIn, heightIn: size.heightIn };
    const area = p.orientation === "landscape" ? { widthPx: Math.max(pw, ph), heightPx: Math.min(pw, ph), ...page } : { widthPx: Math.min(pw, ph), heightPx: Math.max(pw, ph), ...page };
    const ppi = area.widthPx / area.widthIn;
    const rss0 = process.memoryUsage().rss;
    let peak = rss0;
    const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 20);
    const t0 = performance.now();
    const { scene, quality } = renderArea(c, f.geo, area);
    const composeMs = Math.round(performance.now() - t0);
    const name = `${p.from.replace(/^journey-/, "")}-${p.product}-${p.orientation}`;
    const file = join(SAMPLES, "print", `${name}.png`);
    const out = createWriteStream(file);
    const r = await renderPng(scene, { ppi, out });
    await new Promise<void>((res) => out.end(res));
    clearInterval(timer);
    const buf = readFileSync(file);
    const extentOk = Math.abs(scene.extent.west - compositionExtent(c).bbox.west) < 1e-9 && Math.abs(scene.extent.north - compositionExtent(c).bbox.north) < 1e-9;
    prints.push({ role: p.role, title: src.title, product: p.product, sku: vendor.sku, orientation: p.orientation, file: `docs/samples/print/${name}.png`, widthPx: r.width, heightPx: r.height, printArea: area, ppi: Math.round(ppi * 10) / 10, bytes: buf.length, sha256: sha(buf), composeMs, rasterAndEncodeMs: r.ms, peakRssMB: Math.round(peak / 1048576), extent: scene.extent, extentOk, data: f.geo.query, lines: f.geo.lines.length, areas: f.geo.areas.length, quality });
    if (r.width !== area.widthPx || r.height !== area.heightPx) failures.push(`print ${name}: ${r.width}×${r.height} is not the print area ${area.widthPx}×${area.heightPx}`);
    if (!extentOk) failures.push(`print ${name}: rendered extent differs from the composition's`);
    console.log(`print ${name}: ${r.width}×${r.height} @ ${ppi.toFixed(0)} ppi, ${(buf.length / 1048576).toFixed(1)} MB, ${r.ms} ms, ${quality.level}`);
  } catch (e) {
    failures.push(`print ${p.role}: ${e instanceof Error ? e.message : String(e)}`);
    console.log(`print ${p.role} FAILED: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const report = { generatedAt: now, node: process.version, userAgent: "RoutePrint/0.1 (+https://github.com/rkendel1/route-print)", mapData: SOURCE === "overture" ? { source: "overture", release: OVERTURE_RELEASE, licence: "ODbL 1.0 (OSM-derived themes), © OpenStreetMap contributors", reads: overtureReads } : { source: "overpass" }, places: results, journeys, prints, requests: log, failures };
writeFileSync(join(EVIDENCE, "real-data.json"), JSON.stringify(report, null, 2) + "\n");

// ---------------------------------------------------------------- markdown summary
const md: string[] = [`# Real-data evidence`, ``, `Generated ${now} by \`npm run evidence\` (scripts/real-data.mts) on Node ${process.version}. Place search: live Nominatim. Map geometry: ${SOURCE === "overture" ? `OpenStreetMap-derived Overture Maps release ${OVERTURE_RELEASE} (ODbL), read directly from its public GeoParquet (${overtureReads.length} area reads, ${overtureReads.reduce((n, r) => n + r.rowGroups, 0)} row groups)` : "Overpass"}. Nominatim: ${log.filter((l) => !l.cached).length} live requests, ${log.filter((l) => l.cached).length} replayed from .feltkit/osm-replay. Raw numbers: [real-data.json](real-data.json).`, ``];
md.push(`## Places`, ``, `| Place | OSM | Extent | Detail | Data (lines/areas/coast) | Known streets | Corners | Quality | Render |`, `|---|---|---|---|---|---|---|---|---|`);
for (const p of results) {
  const place = p.place as { osmType: string; osmId: number } | undefined;
  for (const r of (p.renders as Array<Record<string, any>>) ?? [])
    md.push(`| ${p.slug} (${p.kind}) | ${place ? `${place.osmType} ${place.osmId}` : "-"} | ${r.label}, ${(r.groundSpanM / 1000).toFixed(1)} km | ${r.detail} | ${r.counts.lines}/${r.counts.areas}/${r.counts.coastlines} | ${r.knownStreets.map((s: any) => `${s.found ? "✓" : "✗"} ${s.name}`).join(", ")} | ${r.extent.ok ? "✓" : "✗"} (${r.extent.maxCornerErrorDeg.toExponential(1)}°) | ${r.quality.level} ${r.quality.scale}, ink ${r.quality.inkCoverage}${r.quality.warnings.length ? `, ${r.quality.warnings.map((w: any) => w.code).join("+")}` : ""} | [png](../../${r.png.file})${r.svg.committed ? ` · [svg](../../${r.svg.file})` : ""} |`);
  if (p.error) md.push(`| ${p.slug} | FAILED: ${p.error} | | | | | | | |`);
}
const sf = results.find((p) => p.slug === "san-francisco") as Record<string, any> | undefined;
if (sf?.renders) {
  md.push(``, `### Coastline check (San Francisco)`, ``);
  for (const r of sf.renders) md.push(`- ${r.label}: sea shaded ${r.coast.sea}, broken chains ${r.coast.broken}; pixel probes: ${r.probes.map((q: any) => `(${q.lat}, ${q.lon}) want ${q.want} got ${q.got ?? "outside"} ${q.ok === null ? "n/a" : q.ok ? "✓" : "✗"}`).join("; ")}`);
}
md.push(``, `## Journeys`, ``);
for (const j of journeys as Array<Record<string, any>>) md.push(`- **${j.title}** ([gpx](gpx/${j.slug}.gpx), [png](../../${j.png.file})): ${(j.stats.distanceM / 1000).toFixed(2)} km, ${j.stats.pointCount} points, gain ${j.stats.gainM ?? "n/a"}, duration ${j.stats.durationS ?? "n/a"} s. Source: ${j.source}. ${j.trace ?? ""}${j.syntheticTimes ? " Times are synthetic (labelled in the GPX)." : ""}`);
md.push(``, `## Print-ready files`, ``, `Re-laid out for a real product and rendered at the product's exact Prodigi print area. Files in docs/samples/print/.`, ``, `| Role | Artwork | Product (SKU) | Pixels | ppi | Size | Render | Quality |`, `|---|---|---|---|---|---|---|---|`);
for (const p of prints as Array<Record<string, any>>) md.push(`| ${p.role} | ${p.title} | ${p.product} (${p.sku}), ${p.orientation} | ${p.widthPx} × ${p.heightPx} | ${p.ppi} | ${(p.bytes / 1048576).toFixed(1)} MB | ${(p.rasterAndEncodeMs / 1000).toFixed(1)} s, peak RSS ${p.peakRssMB} MB | ${p.quality.level} ${p.quality.scale} |`);
md.push(``);
md.push(`## Failures`, ``, ...(failures.length ? failures.map((f) => `- ${f}`) : ["- none"]), ``);
writeFileSync(join(EVIDENCE, "real-data.md"), md.join("\n"));
console.log(failures.length ? `FAILURES:\n${failures.join("\n")}` : "all checks passed");
