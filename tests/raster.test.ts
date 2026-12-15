import { test } from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { renderPng } from "../feltkit/render/png.js";
import { flattenPath, rasterize } from "../feltkit/render/raster.js";
import type { Scene, SceneOp } from "../shared/geo/scene.js";

const scene = (w: number, h: number, ops: SceneOp[]): Scene => ({ width: w, height: h, ops, frame: { x0: 0, y0: 0, x1: w, y1: h }, extent: { south: 0, west: 0, north: 0, east: 0 }, missingGlyphs: [], coast: { sea: false, broken: 0 }, stats: null, drawn: { lines: 0, areas: 0, inkLengthPx: {} } });

function pixels(s: Scene, rows = 4): Uint8Array {
  const out = new Uint8Array(s.width * s.height * 3);
  rasterize(s, (rgb, y0, n) => out.set(rgb.subarray(0, n * s.width * 3), y0 * s.width * 3), rows);
  return out;
}

test("exact coverage: a rectangle on half pixels is anti-aliased to the half", () => {
  const px = pixels(scene(4, 4, [{ t: "rect", x: 0.5, y: 0, w: 2, h: 4, fill: "#000000", layer: "r" }]));
  // Columns: 0 half covered (255 → 128), 1 full (0), 2 half, 3 none.
  assert.deepEqual([px[0], px[3], px[6], px[9]], [128, 0, 128, 255]);
});

test("even-odd fill leaves the hole empty; the stroke union does not double-darken overlaps", () => {
  const ring = (x0: number, y0: number, x1: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1];
  const px = pixels(scene(10, 10, [{ t: "fill", rings: [ring(0, 0, 10, 10), ring(3, 3, 7, 7)], fill: "#000000", layer: "f" }]));
  assert.equal(px[(5 * 10 + 5) * 3], 255);
  assert.equal(px[(1 * 10 + 1) * 3], 0);
  const cross = pixels(scene(20, 20, [{ t: "stroke", lines: [[0, 10, 20, 10], [10, 0, 10, 20]], width: 4, color: "#000000", layer: "s" }]));
  assert.equal(cross[(10 * 20 + 10) * 3], 0);
  assert.equal(cross[(10 * 20 + 2) * 3], 0);
  assert.equal(cross[(2 * 20 + 2) * 3], 255);
});

test("text outlines (curves) flatten to closed rings", () => {
  const rings = flattenPath("M0 0L10 0Q10 10 0 10Z M2 2C3 2 3 3 2 3Z");
  assert.equal(rings.length, 2);
  assert.ok(rings[0]!.length > 6);
});

test("the PNG is valid, carries pHYs, and decodes to the drawn pixels", async () => {
  const s = scene(33, 17, [{ t: "rect", x: 0, y: 0, w: 33, h: 17, fill: "#336699", layer: "bg" }, { t: "circle", cx: 16, cy: 8, r: 5, fill: "#ff0000", stroke: "#000000", width: 1, layer: "c" }]);
  const out = await renderPng(s, { ppi: 300 });
  const png = PNG.sync.read(out.buffer!);
  assert.equal(png.width, 33);
  assert.equal(png.height, 17);
  assert.deepEqual([...png.data.subarray(0, 3)], [0x33, 0x66, 0x99]);
  const i = (8 * 33 + 16) * 4;
  assert.deepEqual([...png.data.subarray(i, i + 3)], [255, 0, 0]);
  assert.ok(out.buffer!.includes(Buffer.from("pHYs")));
});

test("memory stays bounded by the strip: a 5400 × 7200 page is encoded without holding the page", async () => {
  const s = scene(5400, 7200, [{ t: "rect", x: 0, y: 0, w: 5400, h: 7200, fill: "#f3ecdf", layer: "bg" }, { t: "stroke", lines: [[0, 0, 5400, 7200]], width: 30, color: "#1f3354", layer: "l" }]);
  const before = process.memoryUsage().rss;
  let peak = before;
  const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 5);
  const chunks: number[] = [];
  const { Writable } = await import("node:stream");
  const out = new Writable({ write(c: Buffer, _e, cb) { chunks.push(c.length); setImmediate(() => (peak = Math.max(peak, process.memoryUsage().rss), cb())); } });
  const r = await renderPng(s, { out, ppi: 300 });
  await new Promise<void>((resolve) => out.end(resolve));
  clearInterval(timer);
  assert.equal(r.width, 5400);
  assert.ok(r.bytes > 0 && r.bytes === chunks.reduce((a, b) => a + b, 0));
  // The raw page would be 5400 × 7200 × 3 = 117 MB; the encoder must stay far below that.
  assert.ok(peak - before < 60 * 1024 * 1024, `rss grew ${((peak - before) / 1048576).toFixed(1)} MB`);
});
