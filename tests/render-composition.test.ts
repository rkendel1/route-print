import { test } from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { renderComposition } from "../feltkit/render/composition.js";
import { packGeo } from "../shared/geo/osm.js";
import { syntheticComposition, syntheticGeo } from "./fixtures.js";

test("renderComposition: saved composition JSON + saved geometry → identical PNG bytes at the exact pixel size, no network", async () => {
  const c = syntheticComposition();
  const geo = packGeo(syntheticGeo());
  const a = await renderComposition(null, JSON.stringify(c), { widthPx: 600, heightPx: 800, geo });
  const b = await renderComposition(null, c, { widthPx: 600, heightPx: 800, geo });
  assert.equal(a.contentType, "image/png");
  assert.equal(a.sha256, b.sha256);
  assert.ok(a.bytes.equals(b.bytes));
  const png = PNG.sync.read(a.bytes);
  assert.deepEqual([png.width, png.height], [600, 800]);
  assert.equal(a.widthIn, 18);
  // Another product size of the same aspect, given in inches: same pixels asked, different physical scale.
  const small = await renderComposition(null, c, { widthPx: 600, heightPx: 800, widthIn: 12, heightIn: 16, sizeId: "fineart-12x16", geo });
  assert.notEqual(small.sha256, a.sha256);
  await assert.rejects(renderComposition(null, c, { widthPx: 600, heightPx: 600, geo }), RangeError);
  await assert.rejects(renderComposition(null, c, { widthPx: 600, heightPx: 800 }), /pass `geo`/);
});
