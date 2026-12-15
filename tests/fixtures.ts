/**
 * Synthetic test geometry. It is NOT a real place and is never shown as one: it exists to test the engine (clipping,
 * coastlines, determinism) with known shapes. Real places are tested by scripts/real-data.mts against live OSM data.
 */
import { placeComposition, type Composition } from "../shared/geo/composition.js";
import type { GeoData } from "../shared/geo/osm.js";

export const CENTER = { lat: 40.0, lon: -74.0 };

/** A 21 × 21 street grid ~2.2 km square, a river, a park, a lake with an island, and a coastline cutting the east side. */
export function syntheticGeo(): GeoData {
  const lines: GeoData["lines"] = [];
  let id = 1;
  const step = 0.001;
  for (let i = -10; i <= 10; i++) {
    const kind = i % 5 === 0 ? "primary" : "residential";
    lines.push({ id: id++, kind, coords: [CENTER.lon - 0.012, CENTER.lat + i * step, CENTER.lon + 0.012, CENTER.lat + i * step], name: `Street ${i}` });
    lines.push({ id: id++, kind, coords: [CENTER.lon + i * step, CENTER.lat - 0.012, CENTER.lon + i * step, CENTER.lat + 0.012], name: `Avenue ${i}` });
  }
  lines.push({ id: id++, kind: "river", coords: [CENTER.lon - 0.02, CENTER.lat - 0.003, CENTER.lon - 0.005, CENTER.lat + 0.001, CENTER.lon + 0.02, CENTER.lat + 0.004] });
  lines.push({ id: id++, kind: "rail", coords: [CENTER.lon - 0.02, CENTER.lat + 0.006, CENTER.lon + 0.02, CENTER.lat + 0.0065] });
  const sq = (x0: number, y0: number, x1: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0];
  const areas: GeoData["areas"] = [
    { id: "w9001", kind: "park", rings: [sq(CENTER.lon - 0.006, CENTER.lat - 0.006, CENTER.lon - 0.002, CENTER.lat - 0.002)] },
    // A lake with an island (even-odd).
    { id: "r9002", kind: "water", rings: [sq(CENTER.lon + 0.001, CENTER.lat - 0.008, CENTER.lon + 0.005, CENTER.lat - 0.004), sq(CENTER.lon + 0.0025, CENTER.lat - 0.0065, CENTER.lon + 0.0035, CENTER.lat - 0.0055)] },
  ];
  // A coastline running north to south at lon -73.992: land on the LEFT of travel (going south, left is east)...
  // so to put land in the WEST, the line runs from south to north (travelling north, left is west).
  const coastlines = [
    { id: 7001, coords: [CENTER.lon + 0.008, CENTER.lat - 0.05, CENTER.lon + 0.0085, CENTER.lat - 0.0] },
    { id: 7002, coords: [CENTER.lon + 0.0085, CENTER.lat - 0.0, CENTER.lon + 0.008, CENTER.lat + 0.05] },
  ];
  return { v: 1, bbox: { south: CENTER.lat - 0.02, west: CENTER.lon - 0.02, north: CENTER.lat + 0.02, east: CENTER.lon + 0.02 }, detail: "medium", fetchedAt: "2026-12-14T00:00:00Z", query: "synthetic", lines, areas, coastlines };
}

export function syntheticComposition(over: Partial<Composition> = {}): Composition {
  const c = placeComposition({ osmType: "node", osmId: 1, displayName: "Testville, Nowhere", lat: CENTER.lat, lon: CENTER.lon, country: "Nowhere" }, "testville", "2026-12-14T00:00:00Z", "test1");
  return { ...c, view: { center: CENTER, span: 2600 }, ...over };
}
