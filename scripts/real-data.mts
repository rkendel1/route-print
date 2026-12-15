// Real-data evidence: geocode real places with Nominatim, fetch their streets/water/parks/coastline from Overpass,
// render them with the engine at two extents each, and check the geography (known streets present, the rendered
// extent's corners equal the requested ones, sea/land pixels where they should be). Also derives a running loop from
// OSM ways in Central Park and a hiking route from an OSM route=hiking relation, writes them as GPX, and renders them.
//
// NOT part of `npm test` (it calls OpenStreetMap). Run: npm run evidence. Responses are kept in .feltkit/osm-replay,
// so a rerun replays them (REPLAY_ONLY=1 forbids the network). Writes docs/evidence/real-data.{json,md},
// docs/samples/*.png|svg, docs/evidence/gpx/*.gpx. Full-resolution renders go to docs/samples/full/ (not committed).
import { createHash } from "node:crypto";
import { createWriteStream, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { expand, roundBox, type BBox } from "../shared/geo/bbox.ts";
import { compositionExtent, fitJourney, frameAspect, groundSpan, journeyComposition, placeComposition, type Composition, type PlaceRef } from "../shared/geo/composition.ts";
import { journeyLines, parseGpx, writeGpx, type GpxPoint } from "../shared/geo/gpx.ts";
import { EARTH_RADIUS_MERCATOR, groundScale, haversine } from "../shared/geo/mercator.ts";
import { geoFromOverpass, MAX_SPAN_M, overpassQuery, suggestDetail, type Detail, type GeoData } from "../shared/geo/osm.ts";
import { printArea, printSize } from "../shared/geo/print.ts";
import { renderArea } from "../shared/geo/render.ts";
import { STYLES, type StyleId } from "../shared/geo/styles.ts";
import { journeyStats } from "../shared/geo/stats.ts";
import { renderPng } from "../feltkit/render/png.ts";
import { log, osm, ROOT } from "./lib/osm-live.mts";

const EVIDENCE = join(ROOT, "docs/evidence");
const SAMPLES = join(ROOT, "docs/samples");
mkdirSync(join(EVIDENCE, "gpx"), { recursive: true });
mkdirSync(join(SAMPLES, "full"), { recursive: true });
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
    probes: [[37.8065, -122.4400, "water"], [37.7880, -122.4200, "land"], [37.8125, -122.3900, "water"]],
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
      const cornerErr = Math.max(Math.abs(r.scene.extent.south - want.south), Math.abs(r.scene.extent.north - want.north), Math.abs(r.scene.extent.west - want.west), Math.abs(r.scene.extent.east - want.east));
      const inFrame = f.geo.lines.filter((l) => {
        for (let k = 0; k < l.coords.length; k += 2) if (l.coords[k]! >= bbox.west && l.coords[k]! <= bbox.east && l.coords[k + 1]! >= bbox.south && l.coords[k + 1]! <= bbox.north) return true;
        return false;
      });
      const names = new Set(inFrame.map((l) => l.name).filter(Boolean));
      const found = spec.expect.map((n) => ({ name: n, found: names.has(n), ways: inFrame.filter((l) => l.name === n).map((l) => l.id).slice(0, 5) }));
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
  const stats = journeyStats(lines);
  journeys.push({ slug, title, gpx: gpxFile, ...gpxMeta, stats, overpassQuery: f.geo.query, fetchedAt: f.geo.fetchedAt, counts: { lines: f.geo.lines.length, areas: f.geo.areas.length }, quality: r.quality, png: r.png, svg: r.svg });
  console.log(`journey ${slug}: ${(stats.distanceM / 1000).toFixed(2)} km, ${lines[0]!.length} points; ${r.quality.level}`);
}

try {
  // Running loop: Central Park's drive loop, traced from OSM ways named East Drive / West Drive / Center Drive.
  const cpBox = { south: 40.764, west: -73.982, north: 40.8005, east: -73.9485 };
  const q = `[out:json][timeout:60];\nway["highway"]["name"~"^(East Drive|West Drive|Center Drive)$"](${cpBox.south},${cpBox.west},${cpBox.north},${cpBox.east});\nout geom qt;`;
  const json = await osm.overpass(q);
  const ways = json.elements.filter((e) => e.type === "way").map((e) => {
    const w = e as unknown as { id: number; tags?: Record<string, string>; geometry: Array<{ lat: number; lon: number }> };
    return { id: w.id, name: w.tags?.name, coords: w.geometry.flatMap((p) => [p.lon, p.lat]) };
  });
  const { loop, note } = traceLoop(ways);
  if (loop.length < 8) throw new Error(`could not trace a loop: ${note}`);
  // Times: SYNTHETIC, a constant 5:30 per km from 07:00 UTC, so duration can be shown; said so in the GPX itself.
  const pts: GpxPoint[] = [];
  let d = 0;
  const t0 = Date.UTC(2026, 9, 4, 7, 0, 0);
  for (let i = 0; i < loop.length; i += 2) {
    if (i) d += haversine({ lat: loop[i - 1]!, lon: loop[i - 2]! }, { lat: loop[i + 1]!, lon: loop[i]! });
    pts.push({ lat: loop[i + 1]!, lon: loop[i]!, time: new Date(t0 + Math.round(d * 0.33) * 1000).toISOString() });
  }
  const desc = `Traced from OpenStreetMap (© OpenStreetMap contributors, ODbL): the 2-core of the graph of highway ways named East Drive, West Drive and Center Drive in Central Park (Overpass, ${now.slice(0, 10)}), walked from its southernmost node. ${note}. Way ids: ${ways.map((w) => w.id).join(",")}. Times are SYNTHETIC (constant 5:30/km pace), not a recorded run. No elevation: OSM has none.`;
  await journey("central-park-loop", "Central Park Loop", "run", writeGpx({ name: "Central Park Loop", desc, type: "running", segments: [pts] }), "minimal", { source: "osm ways", overpassQuery: q, wayIds: ways.map((w) => w.id), trace: note, syntheticTimes: true });
} catch (e) {
  failures.push(`running loop: ${e instanceof Error ? e.message : String(e)}`);
  console.log(`running loop FAILED: ${e instanceof Error ? e.message : String(e)}`);
}

try {
  // Hiking: an OSM route=hiking relation (Dipsea Trail, Mill Valley to Stinson Beach), member ways joined end to end.
  const find = `[out:json][timeout:60];\nrelation["route"="hiking"]["name"~"Dipsea"](37.85,-122.70,37.93,-122.50);\nout tags;`;
  const rels = (await osm.overpass(find)).elements as unknown as Array<{ id: number; tags?: Record<string, string> }>;
  const rel = rels.find((r) => /^Dipsea Trail$/i.test(r.tags?.name ?? "")) ?? rels[0];
  if (!rel) throw new Error("no route=hiking relation named Dipsea found");
  const q = `[out:json][timeout:90];\nrelation(${rel.id});\nway(r);\nout geom;`;
  const ways = ((await osm.overpass(q)).elements as unknown as Array<{ id: number; type: string; geometry?: Array<{ lat: number; lon: number }> }>).filter((e) => e.type === "way" && e.geometry);
  const path = joinWays(ways.map((w) => w.geometry!.flatMap((p) => [p.lon, p.lat])));
  const pts: GpxPoint[] = [];
  for (let i = 0; i < path.length; i += 2) pts.push({ lat: path[i + 1]!, lon: path[i]! });
  const total = ways.reduce((s, w) => s + w.geometry!.length, 0);
  const desc = `OpenStreetMap relation ${rel.id} (route=hiking, "${rel.tags?.name}"), © OpenStreetMap contributors, ODbL. ${ways.length} member ways joined end to end; the longest connected chain is kept (${pts.length} of ${total} member points). No times, no elevation: OSM has neither.`;
  await journey("dipsea-trail", rel.tags?.name ?? "Dipsea Trail", "hike", writeGpx({ name: rel.tags?.name ?? "Dipsea Trail", desc, type: "hiking", segments: [pts] }), "classic", { source: `osm relation ${rel.id}`, relationTags: rel.tags, overpassQuery: q, memberWays: ways.length, keptPoints: pts.length, memberPoints: total });
} catch (e) {
  failures.push(`hiking route: ${e instanceof Error ? e.message : String(e)}`);
  console.log(`hiking route FAILED: ${e instanceof Error ? e.message : String(e)}`);
}

// ---------------------------------------------------------------- one full-resolution print
let full: Record<string, unknown> | null = null;
try {
  const spec = PLACES.find((p) => p.slug === "le-marais")!;
  const place = (await osm.search(spec.q, { limit: 5 }))[0]!;
  let c = placeComposition(place, spec.q, now, "le-marais-full");
  c = { ...c, style: "classic", typography: "classic", sizeId: SIZE, view: { center: { lat: place.lat, lon: place.lon }, span: spec.spans[0] / groundScale(place.lat) } };
  const { bbox } = compositionExtent(c);
  c.detail = detailFor(spec.spans[0], expand(bbox, 0.03));
  const f = await fetchGeo(expand(bbox, 0.03), c.detail);
  const area = printArea(printSize(SIZE), "portrait", 300);
  const rss0 = process.memoryUsage().rss;
  let peak = rss0;
  const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 20);
  const t0 = performance.now();
  const { scene, quality } = renderArea(c, f.geo, area);
  const composeMs = Math.round(performance.now() - t0);
  const file = join(SAMPLES, "full/le-marais-classic-18x24in-300ppi.png");
  const out = createWriteStream(file);
  const r = await renderPng(scene, { ppi: 300, out });
  await new Promise<void>((res) => out.end(res));
  clearInterval(timer);
  full = { file: "docs/samples/full/le-marais-classic-18x24in-300ppi.png", committed: false, widthPx: r.width, heightPx: r.height, bytes: statSync(file).size, composeMs, rasterAndEncodeMs: r.ms, peakRssMB: Math.round(peak / 1048576), rssGrowthMB: Math.round((peak - rss0) / 1048576), quality, node: process.version };
  console.log(`full render: ${r.width}×${r.height}, ${(statSync(file).size / 1048576).toFixed(1)} MB, ${r.ms} ms, peak RSS ${Math.round(peak / 1048576)} MB`);
} catch (e) {
  failures.push(`full render: ${e instanceof Error ? e.message : String(e)}`);
}

const report = { generatedAt: now, node: process.version, userAgent: "RoutePrint/0.1 (+https://github.com/rkendel1/route-print)", places: results, journeys, fullResolution: full, requests: log, failures };
writeFileSync(join(EVIDENCE, "real-data.json"), JSON.stringify(report, null, 2) + "\n");

// ---------------------------------------------------------------- markdown summary
const md: string[] = [`# Real-data evidence`, ``, `Generated ${now} by \`npm run evidence\` (scripts/real-data.mts) on Node ${process.version}. Live OpenStreetMap: Nominatim (search, reverse) and Overpass. ${log.filter((l) => !l.cached).length} live requests, ${log.filter((l) => l.cached).length} replayed from .feltkit/osm-replay. Raw numbers: [real-data.json](real-data.json).`, ``];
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
md.push(``, `## Full-resolution print`, ``, full ? `- ${full.widthPx} × ${full.heightPx} px (18 × 24 in at 300 ppi), ${((full.bytes as number) / 1048576).toFixed(1)} MB PNG, compose ${full.composeMs} ms, rasterise + encode ${full.rasterAndEncodeMs} ms, peak RSS ${full.peakRssMB} MB (growth ${full.rssGrowthMB} MB). Not committed (${full.file}).` : "- not produced", ``);
md.push(`## Failures`, ``, ...(failures.length ? failures.map((f) => `- ${f}`) : ["- none"]), ``);
writeFileSync(join(EVIDENCE, "real-data.md"), md.join("\n"));
console.log(failures.length ? `FAILURES:\n${failures.join("\n")}` : "all checks passed");
