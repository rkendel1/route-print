import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import { areaFor, compose, compositionExtent, frameAspect, journeyComposition, pageLayout, PRINT_SIZES, printArea, renderArea, sceneToSvg, STYLE_IDS, ATTRIBUTION, type Composition, type Orientation } from "../shared/geo/index.js";
import { latFromY, lonFromX, mercX, mercY } from "../shared/geo/mercator.js";
import { renderPng } from "../feltkit/render/png.js";
import { CENTER, syntheticComposition, syntheticGeo } from "./fixtures.js";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

test("every print size and orientation: the page is the product's exact pixel area, and the frame shows exactly the extent", () => {
  const sizes18x24 = printArea(PRINT_SIZES.find((s) => s.id === "poster-18x24")!, "portrait", 300);
  assert.deepEqual(sizes18x24, { widthPx: 5400, heightPx: 7200, widthIn: 18, heightIn: 24 });
  for (const size of PRINT_SIZES)
    for (const orientation of ["portrait", "landscape"] as Orientation[])
      for (const style of STYLE_IDS) {
        const c = syntheticComposition({ sizeId: size.id, orientation, style });
        const area = areaFor(c, 40);
        const scene = compose(c, syntheticGeo(), area);
        assert.equal(scene.width, area.widthPx);
        assert.equal(scene.height, area.heightPx);
        const fw = scene.frame.x1 - scene.frame.x0, fh = scene.frame.y1 - scene.frame.y0;
        assert.ok(Math.abs(fh / fw - frameAspect(c)) < 1e-9, `${size.id} ${orientation} ${style} frame aspect`);
        // The frame's corners, mapped back through the projection, are the requested extent's corners.
        const { merc, bbox } = compositionExtent(c);
        assert.deepEqual(scene.extent, bbox);
        assert.ok(Math.abs((merc.maxY - merc.minY) / (merc.maxX - merc.minX) - fh / fw) < 1e-9);
        assert.ok(Math.abs(lonFromX(merc.minX) - bbox.west) < 1e-12 && Math.abs(latFromY(merc.maxY) - bbox.north) < 1e-12);
        // Centred on the composition's centre.
        assert.ok(Math.abs((mercX(bbox.west) + mercX(bbox.east)) / 2 - mercX(CENTER.lon)) < 1e-6);
        assert.ok(Math.abs((mercY(bbox.south) + mercY(bbox.north)) / 2 - mercY(CENTER.lat)) < 1e-6);
        // Landscape pages are wider than tall.
        assert.equal(area.widthPx > area.heightPx, orientation === "landscape");
        // Page aspect equals the physical size's aspect.
        const L = pageLayout(c);
        assert.ok(Math.abs(L.page.w / L.page.h - area.widthIn / area.heightIn) < 1e-9);
      }
});

test("a projected point lands where the extent says it should", () => {
  const c = syntheticComposition();
  const area = areaFor(c, 50);
  const geo = syntheticGeo();
  // One known street: Avenue 0 runs north-south through the centre, so it must be drawn at the frame's horizontal middle.
  const scene = compose(c, { ...geo, lines: geo.lines.filter((l) => l.name === "Avenue 0") }, area);
  const op = scene.ops.find((o) => o.t === "stroke" && o.layer === "line:primary");
  assert.ok(op && op.t === "stroke");
  const mid = (scene.frame.x0 + scene.frame.x1) / 2;
  assert.ok(Math.abs(op.lines[0]![0]! - mid) < 1e-6);
  // Clipped exactly to the frame's top and bottom.
  const ys = op.lines[0]!.filter((_, i) => i % 2 === 1);
  assert.ok(Math.abs(Math.min(...ys) - scene.frame.y0) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - scene.frame.y1) < 1e-6);
});

test("deterministic: the same input gives byte-identical SVG and PNG", async () => {
  const run = async () => {
    const c = syntheticComposition({ style: "classic", typography: "classic" });
    const { scene, svg } = renderArea(c, syntheticGeo(), areaFor(c, 30));
    const png = await renderPng(scene, { ppi: 30 });
    return { svg: sha(svg), png: sha(png.buffer!) };
  };
  const a = await run();
  const b = await run();
  assert.deepEqual(a, b);
});

test("PNG output does not depend on the strip height (strips are an implementation detail)", async () => {
  const c = syntheticComposition({ style: "coordinates" });
  const scene = compose(c, syntheticGeo(), areaFor(c, 20));
  const a = await renderPng(scene, { stripRows: 7 });
  const b = await renderPng(scene, { stripRows: 128 });
  assert.equal(sha(a.buffer!), sha(b.buffer!));
});

test("attribution is printed in every style, in the SVG and in the PNG's pixels", async () => {
  for (const style of STYLE_IDS) {
    const c = syntheticComposition({ style });
    const area = areaFor(c, 40);
    const { scene, svg } = renderArea(c, syntheticGeo(), area);
    const op = scene.ops.find((o) => o.layer === "attribution");
    assert.ok(op && op.t === "path" && op.d.length > 100, `${style}: attribution outlines`);
    assert.ok(svg.includes('data-layer="attribution"') && svg.includes(ATTRIBUTION.replace("©", "©")), style);
    // Pixels: the attribution's bounding box is not plain background.
    const nums = op.d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
    const png = PNG.sync.read((await renderPng(scene)).buffer!);
    let inked = 0;
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++)
      for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) {
        const i = (y * png.width + x) * 4;
        const bg = scene.ops[0]!.t === "rect" ? scene.ops[0]!.fill : "#ffffff";
        const n = parseInt(bg.slice(1), 16);
        if (Math.abs(png.data[i]! - ((n >> 16) & 255)) + Math.abs(png.data[i + 1]! - ((n >> 8) & 255)) + Math.abs(png.data[i + 2]! - (n & 255)) > 30) inked++;
      }
    assert.ok(inked > 40, `${style}: ${inked} attribution pixels`);
  }
});

test("the attribution is at least 6 pt on the smallest product and stays inside the page", () => {
  for (const size of PRINT_SIZES) {
    const c = syntheticComposition({ sizeId: size.id });
    const area = areaFor(c, 300);
    const scene = compose(c, syntheticGeo(), area);
    const op = scene.ops.find((o) => o.layer === "attribution")!;
    assert.equal(op.t, "path");
    const ys = (op as { d: string }).d.match(/-?\d+(\.\d+)?/g)!.map(Number).filter((_, i) => i % 2 === 1);
    const capPx = Math.max(...ys) - Math.min(...ys);
    const pt = (capPx / 300) * 72;
    assert.ok(pt > 4.5, `${size.id}: glyph height ${pt.toFixed(2)} pt`); // ascender-to-descender of "©OpenStreetMap" ≈ 0.75 em
    assert.ok(Math.max(...ys) < area.heightPx);
  }
});

test("the composition's own SVG is valid enough to parse and carries the extent", () => {
  const c = syntheticComposition();
  const { svg } = renderArea(c, syntheticGeo(), areaFor(c, 20));
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="18in" height="24in" viewBox="0 0 360 480">/);
  assert.match(svg, /Extent S 39\.9\d+ W -74\.0\d+ N 40\.0\d+ E -73\.9\d+/);
  assert.ok(!/NaN|undefined|Infinity/.test(svg));
});

test("a render area that does not match the page is refused", () => {
  const c = syntheticComposition({ sizeId: "poster-18x24" });
  assert.throws(() => renderArea(c, syntheticGeo(), { widthPx: 1000, heightPx: 1000, widthIn: 10, heightIn: 10 }), /does not match/);
});

test("a journey draws the route over the map with markers and stats", () => {
  const line = Array.from({ length: 50 }, (_, i) => ({ lat: CENTER.lat + Math.sin(i / 8) * 0.004, lon: CENTER.lon - 0.006 + i * 0.00025, ele: 10 + i, time: new Date(Date.UTC(2026, 4, 1, 6, 0, i * 10)).toISOString() }));
  const c: Composition = journeyComposition({ origin: "gpx", fileName: "x.gpx", lines: [line] }, "Loop", "run", "2026-05-01T00:00:00Z", "j1");
  const scene = compose(c, syntheticGeo(), areaFor(c, 30));
  assert.ok(scene.ops.some((o) => o.layer === "route"));
  assert.ok(scene.ops.some((o) => o.layer === "marker:start"));
  assert.ok(scene.ops.some((o) => o.layer === "text:stat"));
  assert.equal(scene.stats!.gainM, 49);
  assert.equal(scene.stats!.durationS, 490);
  // The whole route is inside the frame (fitJourney).
  const route = scene.ops.find((o) => o.layer === "route")!;
  assert.equal(route.t === "stroke" && route.lines.length, 1);
  assert.equal(route.t === "stroke" && route.lines[0]!.length, 100);
});

test("text the typeface cannot set is reported, never replaced", () => {
  const c = syntheticComposition({ text: { ...syntheticComposition().text, title: "東京 Tokyo" } });
  const scene = compose(c, syntheticGeo(), areaFor(c, 20));
  assert.deepEqual(scene.missingGlyphs, ["京", "東"]);
  assert.ok(sceneToSvg(scene).length > 0);
});
