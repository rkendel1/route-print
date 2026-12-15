/**
 * Turns Overture extracts (scripts/overture/extract.py, Overpass-JSON form) into replay entries for the screenshot
 * harness (.feltkit/osm-replay), one per detail level, filtered exactly as RoutePrint's Overpass query would filter
 * them (shared/geo/osm.ts). Used when Overpass itself is unreachable (docs/evidence/real-data.md): the geometry is real
 * OpenStreetMap data, via Overture Maps' OSM-derived themes (ODbL), and each entry says so in `source`.
 *
 *   node --import tsx scripts/overture/replay.mts <extract.json> <south> <west> <north> <east>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HIGHWAYS, overpassQuery, type Detail } from "../../shared/geo/osm.ts";
import { REPLAY, replayKey } from "../lib/osm-live.mts";

const [file, ...nums] = process.argv.slice(2);
const [south, west, north, east] = nums.map(Number) as [number, number, number, number];
const data = JSON.parse(readFileSync(file!, "utf8")) as { elements: Array<{ tags: Record<string, string> }>; generator: string };
mkdirSync(REPLAY, { recursive: true });
const URL_ = "https://overpass-api.de/api/interpreter";
for (const detail of ["low", "medium", "high"] as Detail[]) {
  const hw = new Set(HIGHWAYS[detail]);
  const elements = data.elements.filter((e) => {
    const t = e.tags;
    if (t.highway) return hw.has(t.highway);
    if (t.railway) return t.tunnel !== "yes";
    if (t.waterway) return detail !== "low" || t.waterway !== "stream";
    return true;
  });
  const body = new URLSearchParams({ data: overpassQuery({ south, west, north, east }, detail) }).toString();
  const text = JSON.stringify({ ...data, elements });
  const ex = { url: URL_, body, status: 200, fetchedAt: new Date().toISOString(), ms: 0, bytes: text.length, text, source: data.generator };
  writeFileSync(join(REPLAY, `${replayKey(URL_, body)}.json`), JSON.stringify(ex));
  console.log(detail, elements.length, "ways");
}
