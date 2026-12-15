import { test } from "node:test";
import assert from "node:assert/strict";
import { areaFor, checkQuality, compose, THRESHOLDS, type GeoData } from "../shared/geo/index.js";
import { CENTER, syntheticComposition, syntheticGeo } from "./fixtures.js";

function grid(n: number, spacingDeg: number, kind: GeoData["lines"][number]["kind"]): GeoData {
  const g = syntheticGeo();
  g.lines = [];
  g.areas = [];
  g.coastlines = [];
  let id = 1;
  for (let i = -n; i <= n; i++) {
    g.lines.push({ id: id++, kind, coords: [CENTER.lon - n * spacingDeg, CENTER.lat + i * spacingDeg, CENTER.lon + n * spacingDeg, CENTER.lat + i * spacingDeg] });
    g.lines.push({ id: id++, kind, coords: [CENTER.lon + i * spacingDeg, CENTER.lat - n * spacingDeg, CENTER.lon + i * spacingDeg, CENTER.lat + n * spacingDeg] });
  }
  return g;
}

test("the thresholds are the documented constants", () => {
  assert.deepEqual(THRESHOLDS, { denseCoverage: 0.45, saturatedCoverage: 0.7, sparseFeatures: 12, sparseCoverage: 0.006, minPrintablePt: 0.25 });
});

test("a normal city extent is good, and the artwork is always reported sharp", () => {
  const c = syntheticComposition();
  const area = areaFor(c, 300);
  const q = checkQuality(c, compose(c, syntheticGeo(), area), area);
  assert.equal(q.level, "good", JSON.stringify(q.warnings));
  assert.equal(q.sharp, true);
  assert.equal(q.ppi, 300);
  assert.ok(q.inkCoverage > 0.006 && q.inkCoverage < 0.45);
  // 2.6 km Mercator span at 40° N = 1 992 m of ground across the frame: 18 in minus two margins of 0.062 × 18 in
  // = 15.768 in = 400.5 mm, so about 1:4 973.
  assert.equal(q.groundSpanM, Math.round(2600 * Math.cos((40 * Math.PI) / 180)));
  assert.ok(Math.abs(q.scaleDenominator - (2600 * Math.cos((40 * Math.PI) / 180) * 1000) / (15.768 * 25.4)) < 1, String(q.scaleDenominator));
});

test("a street grid packed so tight it prints as a mass is poor; slightly less is a warning", () => {
  const c = syntheticComposition({ view: { center: CENTER, span: 2600 } });
  const area = areaFor(c, 100);
  // Primary roads every ~5.5 m (0.00005°): impossible in reality, sure to saturate. Residential every ~7.8 m: dense.
  const saturated = checkQuality(c, compose(c, grid(250, 0.00005, "primary"), area), area);
  assert.equal(saturated.level, "poor");
  assert.ok(saturated.warnings.some((w) => w.code === "too_dense"));
  const dense = checkQuality(c, compose(c, grid(150, 0.00007, "residential"), area), area);
  assert.ok(dense.inkCoverage >= THRESHOLDS.denseCoverage && dense.inkCoverage < THRESHOLDS.saturatedCoverage, String(dense.inkCoverage));
  assert.equal(dense.level, "warn");
  assert.ok(dense.warnings.some((w) => w.code === "dense"));
});

test("almost nothing in the frame is a warning; nothing at all is poor", () => {
  const c = syntheticComposition();
  const area = areaFor(c, 100);
  const sparse = checkQuality(c, compose(c, grid(2, 0.004, "residential"), area), area);
  assert.equal(sparse.level, "warn");
  assert.ok(sparse.warnings.some((w) => w.code === "sparse"));
  const empty = grid(0, 0, "residential");
  empty.lines = [];
  const none = checkQuality(c, compose(c, empty, area), area);
  assert.equal(none.level, "poor");
  assert.ok(none.warnings.some((w) => w.code === "empty"));
});

test("lines thinner than printable are flagged", () => {
  // A very wide extent thins strokes down to the density floor (0.5×): paths at 0.32 pt × 0.5 × (11/18 page) < 0.25 pt.
  const c = syntheticComposition({ sizeId: "poster-11x14", view: { center: CENTER, span: 60_000 } });
  const g = syntheticGeo();
  g.lines.push({ id: 99999, kind: "path", coords: [CENTER.lon - 0.01, CENTER.lat, CENTER.lon + 0.01, CENTER.lat + 0.001] });
  const area = areaFor(c, 300);
  const q = checkQuality(c, compose(c, g, area), area);
  assert.ok(q.warnings.some((w) => w.code === "thin_lines"), JSON.stringify(q.warnings));
  assert.ok(q.thinnestStrokePt < THRESHOLDS.minPrintablePt);
});
