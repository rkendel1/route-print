import { test } from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { landAndSea, mergeChains } from "../shared/geo/coastline.js";
import { signedArea } from "../shared/geo/clip.js";
import { areaFor, compose } from "../shared/geo/index.js";
import { renderPng } from "../feltkit/render/png.js";
import { CENTER, syntheticComposition, syntheticGeo } from "./fixtures.js";

const R = { x0: 0, y0: 0, x1: 100, y1: 100 };
const areaOf = (rings: number[][]) => rings.reduce((s, r) => s + Math.abs(signedArea(r)), 0);

test("chains merge head to tail and keep their direction", () => {
  const m = mergeChains([[2, 2, 3, 3], [0, 0, 1, 1], [1, 1, 2, 2]]);
  assert.deepEqual(m, [[0, 0, 1, 1, 2, 2, 3, 3]]);
});

test("a coastline crossing the frame: land on its left (OSM convention)", () => {
  // Page coordinates, y down. Travelling up the page (north) at x = 60: left is west, so land is x < 60.
  const north = landAndSea([[60, 150, 60, -50]], R);
  assert.equal(north.sea, true);
  assert.equal(north.land.length, 1);
  assert.ok(Math.abs(areaOf(north.land) - 6000) < 1e-6, `land area ${areaOf(north.land)}`);
  // The same line drawn southward: land is east, x > 60.
  const south = landAndSea([[60, -50, 60, 150]], R);
  assert.ok(Math.abs(areaOf(south.land) - 4000) < 1e-6);
});

test("a coastline entering and leaving through adjacent sides (a cape) and with several pieces", () => {
  // Enters from the top at x=20, leaves at the right at y=80, travelling so land is to the lower-left... check area.
  const cape = landAndSea([[20, -10, 20, 80, 110, 80]], R);
  // Travelling down then right: left of "down" is east (x > 20), left of "right" is up (y < 80): land is the top-right block 80 × 80.
  assert.ok(Math.abs(areaOf(cape.land) - 80 * 80) < 1e-6, String(areaOf(cape.land)));
  // Two peninsulas reaching up from the bottom edge (drawn up the east side, down the west: land on the left).
  const two = landAndSea([[30, 110, 30, 50, 10, 50, 10, 110], [80, 110, 80, 50, 60, 50, 60, 110]], R);
  assert.equal(two.land.length, 2);
  assert.ok(Math.abs(areaOf(two.land) - 2 * 20 * 50) < 1e-6);
  // The same shapes drawn the other way round are two bays cut into one coast: the land is everything else.
  const bays = landAndSea([[10, 110, 10, 50, 30, 50, 30, 110], [60, 110, 60, 50, 80, 50, 80, 110]], R);
  assert.equal(bays.land.length, 1);
  assert.ok(Math.abs(areaOf(bays.land) - (100 * 100 - 2 * 20 * 50)) < 1e-6);
});

test("islands inside the frame make the frame sea; a frame with no coastline is land", () => {
  // Counter-clockwise as seen on the page (y down): negative shoelace area.
  const island = [40, 40, 40, 60, 60, 60, 60, 40, 40, 40];
  assert.ok(signedArea(island) < 0);
  const r = landAndSea([island], R);
  assert.equal(r.sea, true);
  assert.equal(r.land.length, 1);
  assert.deepEqual(landAndSea([], R), { sea: false, land: [], water: [], broken: 0, shore: [] });
});

test("a coastline that ends inside the frame is reported, not guessed", () => {
  const r = landAndSea([[50, -10, 50, 50]], R);
  assert.equal(r.broken, 1);
  assert.equal(r.sea, false);
});

test("rendered: the synthetic coast puts sea east of the shoreline and land west, in the pixels", async () => {
  const c = syntheticComposition({ style: "coastal", typography: "elegant", show: { coordinates: true, water: true, parks: true, rail: true, paths: true } });
  const geo = syntheticGeo();
  geo.lines = [];
  geo.areas = [];
  const scene = compose(c, geo, areaFor(c, 30));
  assert.equal(scene.coast.sea, true);
  const png = PNG.sync.read((await renderPng(scene)).buffer!);
  const px = (lon: number, lat: number) => {
    const { x0, y0, x1, y1 } = scene.frame;
    const e = scene.extent;
    const x = Math.round(x0 + ((lon - e.west) / (e.east - e.west)) * (x1 - x0));
    const y = Math.round(y0 + ((e.north - lat) / (e.north - e.south)) * (y1 - y0)); // fine at this scale for a test
    const i = (y * png.width + x) * 4;
    return `#${[png.data[i]!, png.data[i + 1]!, png.data[i + 2]!].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  };
  assert.equal(px(CENTER.lon + 0.0115, CENTER.lat), "#1e4a66"); // sea (coastal style water)
  assert.equal(px(CENTER.lon - 0.005, CENTER.lat), "#f1ede4"); // land
});
