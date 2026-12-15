# native/order — the commerce integration point

RoutePrint makes the artwork. **Ordering is provided by `@feltdb/commerce`** (being built in the feltkit repo by the
parent session). RoutePrint implements no catalogue, pricing, checkout, payment (Stripe), vendor (Prodigi) or order
lifecycle, and must not.

## What the commerce layer fills

| File | Today | Commerce replaces with |
|---|---|---|
| `OrderScreen.tsx` → `OrderScreen({ compositionId })` | Shell: the artwork, RoutePrint's sizes, quality per size, "coming soon" | Product/size choice, price, checkout, order creation |
| `OrderScreen.tsx` → `OrdersTab()` | Shell: empty state | The person's orders, status and tracking |

Both are already wired: the Preview screen's **Order a print** button saves the artwork and pushes
`{ name: "order", compositionId }`; the **Orders** tab renders `OrdersTab`.

## What RoutePrint provides (`artwork.ts`)

- `describeArtwork(c): ArtworkDisplay` — title, subtitle, mode, style name, size id, orientation, printed extent,
  attribution string. Display only.
- `printTargets(c, geo): PrintTarget[]` — every size RoutePrint lays out (`shared/geo/print.ts`: 11×14, 12×16, 16×24
  fine art; 18×24 and 11×14 poster; 12×16 and 16×20 canvas; 11×14, 30×40 cm, 45×60 cm framed) with the exact
  300 ppi pixel area and the deterministic quality report (`shared/geo/quality.ts`).
- `usePrintFile().render(c, sizeId, area, format)` — the print file. Saves the composition to the signed-in person's
  account (`artwork:save`) and calls `render:print` with the exact area (pixels + inches) the vendor's template asks
  for. Returns `{ fileId, url, sha256, bytes, widthPx, heightPx, widthIn, heightIn, quality }`. Same composition and
  area → same bytes (tested in `tests/server.test.ts`).

Server side, the one function to call is `renderComposition(ctx | null, composition, { widthPx, heightPx, widthIn?, heightIn?, format?, sizeId?, orientation?, geo?, out? })` in `feltkit/render/composition.ts` (saved composition JSON → PNG/SVG bytes at exact pixels; pass the artwork's saved `geo` for byte-stable output with no network). `render:print` (feltkit/render.ts) wraps it as a member action: `{ compositionId, format: "png" | "svg", sizeId?,
orientation?, ppi?, area? }`. A commerce **server** module can call the same engine directly:
`renderArea(composition, geo, area)` from `shared/geo/render.ts` and `renderPng(scene, { out })` from
`feltkit/render/png.ts` (streams; memory bounded by the strip).

Rules the commerce layer must keep: order the size and orientation the file was rendered for; never crop or rescale
the file (the aspect is exact); keep "© OpenStreetMap contributors · openstreetmap.org/copyright" visible (it is printed in the artwork), and name the ODbL on the product page (docs/licensing.md).
