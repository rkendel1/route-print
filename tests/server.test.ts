import { test } from "node:test";
import assert from "node:assert/strict";
import { createTestApp } from "@feltdb/feltkit/testing";
import { api } from "../feltkit/_generated/api.js";
import { startStandIn } from "./osm-standin.js";
import { syntheticComposition, CENTER } from "./fixtures.js";
import { unpackGeo, USER_AGENT_FOR_TESTS } from "./server-helpers.js";

test("geocoding, map data, saved artwork and print renders, against a stand-in OpenStreetMap", async () => {
  const osm = await startStandIn();
  process.env.ROUTEPRINT_NOMINATIM_URL = osm.url;
  process.env.ROUTEPRINT_OVERPASS_URL = `${osm.url}/interpreter`;
  process.env.ROUTEPRINT_MAPDATA = "overpass";
  const t = await createTestApp();
  try {
    // Search: anonymous callers may search; the answer is normalised and cached.
    const first = await t.action(api.geo.search, { q: "Testville" });
    assert.equal(first.cached, false);
    assert.deepEqual(first.places[0], {
      osmType: "relation", osmId: 9999001, displayName: "Testville, Test County, Nowhere", lat: 40, lon: -74,
      bbox: { south: 39.99, north: 40.01, west: -74.01, east: -73.99 }, category: "place", type: "town", country: "Nowhere", countryCode: "XX",
    });
    const again = await t.action(api.geo.search, { q: "  testville " });
    assert.equal(again.cached, true);
    assert.equal(osm.seen.filter((s) => s.path.startsWith("/search")).length, 1, "the second search came from FeltDB");
    // Identified as the app, as Nominatim's policy requires.
    assert.equal(osm.seen[0]!.userAgent, USER_AGENT_FOR_TESTS);
    // Two uncached Nominatim requests are at least a second apart.
    await t.action(api.geo.search, { q: "nothing here" });
    await t.action(api.geo.reverse, { lat: 40, lon: -74 });
    const nom = osm.seen.filter((s) => s.path.startsWith("/search") || s.path.startsWith("/reverse"));
    for (let i = 1; i < nom.length; i++) assert.ok(nom[i]!.at - nom[i - 1]!.at >= 1000, `gap ${nom[i]!.at - nom[i - 1]!.at} ms`);

    // Map data: Overpass is asked once per area and detail; the geometry keeps OSM ids and names.
    const bbox = { south: 39.99, west: -74.01, north: 40.01, east: -73.99 };
    const f1 = await t.action(api.geo.features, { bbox, detail: "medium" });
    const geo = unpackGeo(JSON.parse(f1.geo));
    assert.equal(f1.cached, false);
    assert.deepEqual(geo.lines.map((l) => [l.id, l.kind, l.name]), [[11, "primary", "Main Street"], [12, "residential", "Elm Street"]]);
    assert.equal(geo.coastlines.length, 1);
    assert.equal(geo.osmBase, "2026-12-14T00:00:00Z");
    assert.ok(decodeURIComponent(osm.seen.find((s) => s.method === "POST")!.body).includes("(39.99,-74.01,40.01,-73.99)"));
    const f2 = await t.action(api.geo.features, { bbox, detail: "medium" });
    assert.equal(f2.cached, true);
    assert.equal(osm.seen.filter((s) => s.method === "POST").length, 1);
    // An area too large for its detail is refused before Overpass is asked.
    await assert.rejects(t.action(api.geo.features, { bbox: { south: 39, west: -75, north: 41, east: -73 }, detail: "high" }), /too large/);
    assert.equal(osm.seen.filter((s) => s.method === "POST").length, 1);

    // Saved artwork: members only, per owner.
    const c = syntheticComposition({ view: { center: CENTER, span: 2000 } });
    await assert.rejects(t.mutation(api.artwork.save, { doc: JSON.stringify(c) }));
    const { id } = await t.as("ada").mutation(api.artwork.save, { doc: JSON.stringify(c) });
    assert.deepEqual((await t.as("ada").query(api.artwork.list)).map((r) => r.title), ["Testville"]);
    assert.deepEqual(await t.as("sam").query(api.artwork.list), []);
    await assert.rejects(t.as("sam").query(api.artwork.get, { id }), /no such artwork/);
    await assert.rejects(t.as("ada").mutation(api.artwork.save, { doc: JSON.stringify({ ...c, v: 9 }) }), /not valid/);

    // A print file, at an exact area (as the commerce layer asks): 18 × 24 in at 30 ppi.
    const r = await t.as("ada").action(api.render.print, { compositionId: id, format: "png", area: { widthPx: 540, heightPx: 720, widthIn: 18, heightIn: 24 } });
    assert.equal(r.widthPx, 540);
    assert.equal(r.quality.sharp, true);
    assert.ok(r.bytes > 1000);
    assert.match(r.sha256, /^[0-9a-f]{64}$/);
    const svg = await t.as("ada").action(api.render.print, { compositionId: id, format: "svg", sizeId: "framed-30x40cm", ppi: 72 });
    assert.ok(Math.abs(svg.widthIn - 30 / 2.54) < 1e-9);
    // Rendering the same composition again gives the same bytes.
    const r2 = await t.as("ada").action(api.render.print, { compositionId: id, format: "png", area: { widthPx: 540, heightPx: 720, widthIn: 18, heightIn: 24 } });
    assert.equal(r2.sha256, r.sha256);
    // Someone else's artwork cannot be rendered.
    await assert.rejects(t.as("sam").action(api.render.print, { compositionId: id, format: "png" }), /no such artwork/);
    await t.restart();
    assert.equal((await t.as("ada").query(api.artwork.list)).length, 1, "saved artwork survives a restart");
  } finally {
    await t.close();
    await osm.close();
  }
});
