import { test } from "node:test";
import assert from "node:assert/strict";
import { latFromY, lonFromX, mercX, mercY, MAX_LAT, spanForZoom, WORLD_WIDTH, zoomForSpan, groundScale } from "../shared/geo/mercator.js";
import { bboxOfMerc, extentBox, extentMerc, fitBox, mercBoxOf } from "../shared/geo/bbox.js";

test("Web Mercator round-trips to well under a millimetre", () => {
  for (const lat of [-85, -60, -33.9249, 0, 1e-9, 40.7831, 51.5, 64.1466, 85])
    for (const lon of [-180, -73.9712, 0, 2.3522, 18.4241, 139.6917, 180]) {
      assert.ok(Math.abs(latFromY(mercY(lat)) - lat) < 1e-9, `lat ${lat}`);
      assert.ok(Math.abs(lonFromX(mercX(lon)) - lon) < 1e-9, `lon ${lon}`);
    }
});

test("known Mercator values (EPSG:3857)", () => {
  assert.ok(Math.abs(mercX(180) - 20037508.342789244) < 1e-6);
  assert.ok(Math.abs(mercY(MAX_LAT) - 20037508.342789244) < 1e-3);
  assert.ok(Math.abs(mercY(0)) < 1e-6);
  // Beyond 85.0511° latitudes are clamped.
  assert.equal(mercY(89), mercY(MAX_LAT));
  assert.ok(Math.abs(groundScale(60) - 0.5) < 1e-12);
});

test("zoom and span are inverse; zoom 0 spans the world", () => {
  assert.equal(spanForZoom(0), WORLD_WIDTH);
  for (const z of [0, 3.5, 12, 15.25, 18]) assert.ok(Math.abs(zoomForSpan(spanForZoom(z)) - z) < 1e-12);
});

test("an extent has the requested width, aspect and centre", () => {
  const c = { lat: 48.8566, lon: 2.3522 };
  const m = extentMerc(c, 5000, 1.25);
  assert.ok(Math.abs(m.maxX - m.minX - 5000) < 1e-6);
  assert.ok(Math.abs((m.maxY - m.minY) / (m.maxX - m.minX) - 1.25) < 1e-12);
  const b = extentBox(c, 5000, 1.25);
  const back = mercBoxOf(b);
  for (const k of ["minX", "minY", "maxX", "maxY"] as const) assert.ok(Math.abs(back[k] - m[k]) < 1e-6, k);
  assert.deepEqual(bboxOfMerc(m), b);
  assert.ok(Math.abs(lonFromX((m.minX + m.maxX) / 2) - c.lon) < 1e-12);
});

test("extents crossing the antimeridian or the Mercator limit are refused", () => {
  assert.throws(() => extentMerc({ lat: 0, lon: 179.99 }, 50_000, 1), /antimeridian/);
  assert.throws(() => extentMerc({ lat: 85.05, lon: 0 }, 50_000, 1), /85°/);
});

test("fitBox contains the box with padding at any aspect", () => {
  const b = { south: 40.70, west: -74.02, north: 40.88, east: -73.91 };
  for (const aspect of [0.5, 1, 1.333, 2]) {
    const { center, span } = fitBox(b, aspect, 0.05);
    const e = extentBox(center, span, aspect);
    assert.ok(e.south < b.south && e.north > b.north && e.west < b.west && e.east > b.east, `aspect ${aspect}`);
  }
});
