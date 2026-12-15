import { test } from "node:test";
import assert from "node:assert/strict";
import { assembleRings, geoFromOverpass, overpassQuery, packGeo, suggestDetail, unpackGeo, MAX_SPAN_M, type OverpassJson } from "../shared/geo/osm.js";

const bbox = { south: 40.75, west: -74.0, north: 40.76, east: -73.98 };

test("the Overpass query is deterministic, bounded to the bbox, and widens with detail", () => {
  const low = overpassQuery(bbox, "low");
  assert.equal(low, overpassQuery({ ...bbox }, "low"));
  assert.ok(low.startsWith("[out:json][timeout:120]"));
  assert.ok(low.includes("(40.75,-74,40.76,-73.98)"));
  assert.ok(low.endsWith("out geom qt;"));
  assert.ok(!low.includes("residential") && overpassQuery(bbox, "medium").includes("residential"));
  assert.ok(!overpassQuery(bbox, "medium").includes("footway") && overpassQuery(bbox, "high").includes("footway"));
  assert.ok(overpassQuery(bbox, "high").includes(`["footway"!~"^(sidewalk|crossing)$"]`), "sidewalks and crossings are not fetched");
  assert.ok(low.includes('way["natural"="coastline"]'));
  assert.equal(suggestDetail(2000), "high");
  assert.equal(suggestDetail(10_000), "medium");
  assert.equal(suggestDetail(50_000), "low");
  assert.ok(MAX_SPAN_M.high < MAX_SPAN_M.medium && MAX_SPAN_M.medium < MAX_SPAN_M.low);
});

const g = (pts: number[][]) => pts.map(([lon, lat]) => ({ lat: lat!, lon: lon! }));

const sample: OverpassJson = {
  osm3s: { timestamp_osm_base: "2026-12-14T23:00:00Z" },
  elements: [
    { type: "way", id: 5, tags: { highway: "residential", name: "West 42nd Street" }, geometry: g([[-73.99, 40.755], [-73.985, 40.757]]) } as never,
    { type: "way", id: 3, tags: { highway: "motorway_link" }, geometry: g([[-73.99, 40.751], [-73.989, 40.752]]) } as never,
    { type: "way", id: 4, tags: { highway: "bus_stop" }, geometry: g([[-73.99, 40.751], [-73.989, 40.752]]) } as never,
    { type: "way", id: 6, tags: { railway: "subway", tunnel: "yes" }, geometry: g([[-73.99, 40.751], [-73.989, 40.752]]) } as never,
    { type: "way", id: 7, tags: { leisure: "park", name: "Bryant Park" }, geometry: g([[-73.98, 40.75], [-73.981, 40.75], [-73.981, 40.751], [-73.98, 40.75]]) } as never,
    { type: "way", id: 8, tags: { natural: "coastline" }, geometry: g([[-74.0, 40.75], [-74.0, 40.76]]) } as never,
    { type: "way", id: 9, tags: { highway: "footway", area: "yes" }, geometry: g([[-73.99, 40.751], [-73.989, 40.752]]) } as never,
    {
      type: "relation",
      id: 100,
      tags: { type: "multipolygon", natural: "water" },
      members: [
        { type: "way", ref: 1, role: "outer", geometry: g([[0, 0], [1, 0], [1, 1]]) },
        { type: "way", ref: 2, role: "outer", geometry: g([[0, 0], [0, 1], [1, 1]]) }, // reversed: joins at (1,1)
        { type: "way", ref: 3, role: "inner", geometry: g([[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.4]]) },
        { type: "way", ref: 4, role: "outer", geometry: g([[5, 5], [6, 6]]) }, // cannot close: dropped
      ],
    } as never,
    { type: "relation", id: 101, tags: { type: "route", route: "bus" }, members: [] } as never,
  ],
};

test("Overpass JSON → geometry: classes from tags only, OSM ids kept, stable order", () => {
  const geo = geoFromOverpass(sample, { bbox, detail: "medium", fetchedAt: "2026-12-14T23:01:00Z", query: "q" });
  assert.deepEqual(geo.lines.map((l) => [l.id, l.kind, l.name]), [[3, "motorway", undefined], [5, "residential", "West 42nd Street"]]);
  assert.deepEqual(geo.areas.map((a) => [a.id, a.kind, a.rings.length]), [["r100", "water", 2], ["w7", "park", 1]]);
  assert.deepEqual(geo.coastlines.map((c) => c.id), [8]);
  assert.equal(geo.osmBase, "2026-12-14T23:00:00Z");
  assert.equal(geo.query, "q");
});

test("multipolygon rings are assembled from member ways, open leftovers dropped", () => {
  const rings = assembleRings([[0, 0, 1, 0, 1, 1], [0, 0, 0, 1, 1, 1], [5, 5, 6, 6]]);
  assert.equal(rings.length, 1);
  assert.deepEqual(rings[0], [0, 0, 1, 0, 1, 1, 0, 1, 0, 0]);
});

test("packing for transport round-trips exactly at 1e-7°", () => {
  const geo = geoFromOverpass(sample, { bbox, detail: "medium", fetchedAt: "t", query: "q" });
  const back = unpackGeo(JSON.parse(JSON.stringify(packGeo(geo))));
  assert.deepEqual(back, geo);
  assert.ok(JSON.stringify(packGeo(geo)).length < JSON.stringify(geo).length);
});
