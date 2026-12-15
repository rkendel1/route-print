# Ordering prints (RoutePrint)

RoutePrint sells posters, fine art prints, canvases and framed prints of a person's map. **It owns none of the
ordering infrastructure.** Every order runs through the shared physical-commerce service that Color Anything also
uses:

| Concern | Where it lives |
|---|---|
| Order records, event trail, access tokens, storage, quality and margin checks, Stripe Checkout, submission with idempotency and settlement, tracking, cancellation, refunds, reconciliation | `defineOrderService` in `@feltdb/commerce/feltkit` (feltkit repo, `packages/commerce`) |
| Prodigi API (HTTP, key header, vocabulary, idempotency at Prodigi, status mapping) | `@appport/prodigi` (appport-services repo, `providers/prodigi`) |
| Provider-independent fulfilment contract, pricing arithmetic, order state machine | `@feltdb/commerce` |
| **RoutePrint's own:** products and retail prices, how a map becomes a print file, the wording, the order screens | `shared/catalog.ts`, `feltkit/orders.ts` (kind `map`), `feltkit/commerce/config.ts` (composition only), `native/order/` |

A test enforces the boundary: RoutePrint's code contains no Prodigi or Stripe endpoint, header or key
(`tests/orders.test.ts`, last test).

## How a map order works

1. The phone shows the products (`orders:catalog`), and a price for the chosen product and country (`orders:offer`, a
   live vendor quote, our retail, shipping at cost rounded up). RoutePrint's own map-quality check per size
   (`shared/geo/quality.ts`) is shown beside it.
2. **Pay** → `orders:start` (one order per tap, idempotent on a client key; the token is saved on the phone first),
   the **composition** (the artwork's JSON document, never pixels and never geometry) is uploaded to a one-time URL,
   `orders:checkout`.
3. At checkout the server re-lays the map out for the product ordered, in the person's orientation, and renders it
   with the shared deterministic renderer (`feltkit/render/composition.ts`) at **exactly the vendor's print-area
   pixels**, from OpenStreetMap geometry it loads itself through RoutePrint's OSM cache. The OSM attribution is
   printed in the map. Then a fresh vendor quote; the sale is refused if the gross margin is under the floor.
4. Stripe Checkout in the browser (card, and Apple Pay where Stripe offers it). Apple in-app purchase is not used:
   App Store guideline 3.1.3(e) requires another payment method for physical goods.
5. After payment (read from Stripe, never assumed) the order goes to Prodigi with the order id as idempotency key; the
   Orders tab shows status and tracking (`orders:refresh`) and can cancel while that is still possible (`orders:cancel`,
   refunded automatically). Operators run `orders:reconcile` on a schedule.

## Evidence

| What | Result |
|---|---|
| Automated, on a real FeltDB through the real HTTP path, against stand-ins (Prodigi simulator served over HTTP, Stripe and storage from `@feltdb/commerce/testing`, OSM stand-in) | `tests/orders.test.ts` 7/7: catalog; a map ordered, paid, submitted once, the file exactly the print area (330×420 at the test's 30 ppi) with matching MD5, drawn from server-loaded OSM, shipped with tracking; landscape canvas (600×480, MirrorWrap) and metric frame (354×472); a damaged artwork refused before payment; vendor answer lost → found by lookup, one vendor order; ownership fields, wrong token, operator-only reconcile; margin floor; no vendor or payment code in RoutePrint. Full suite 60/60. |
| Prodigi **sandbox**, 2026-12-15, through the same provider path the server uses (`scripts/prodigi-sandbox.mts`) | All 10 products: product details read, print areas within 0.5 % of RoutePrint's page shapes (renderer tolerance 1 %); quotes to all 8 countries, every combination sellable at our retail (US margins $18–69 gross). 110 calls, 0 failed, median 0.77 s. One order per product kind (`ord_1221803`–`ord_1221806`): created, replay `already-exists`, found by reference, cancelled, second cancel refused. `docs/evidence/prodigi-sandbox.json`. |
| Not yet verified | A sandbox order **with a rendered map as its asset**: the sandbox orders used Prodigi's sample image, because Overpass was unreachable from this environment (docs/evidence/real-data.md) and there is no public storage bucket configured. Stripe: no test key was provided, so checkout ran only against the stand-in. No device run. No physical sample. |

## Running

Server secrets (never in the app): `PRINT_ORDER_SECRET`, `PRODIGI_API_KEY`, `PRODIGI_ENV`, `STRIPE_SECRET_KEY`,
`PRINT_STORAGE_*`, `PRINT_RETURN_URL` (see `feltkit/commerce/config.ts` and `@feltdb/commerce`'s README). Live mode is
refused unless both Prodigi and Stripe keys are live.

```bash
npm test                                                   # includes tests/orders.test.ts
PRODIGI_API_KEY=… node --import tsx scripts/prodigi-sandbox.mts            # read-only sandbox check
PRODIGI_API_KEY=… node --import tsx scripts/prodigi-sandbox.mts --order --asset https://…/file.png
```
