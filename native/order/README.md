# native/order — ordering a print

Implemented on the shared physical-commerce service; see docs/ordering.md. RoutePrint implements no checkout, payment,
vendor or order lifecycle.

| File | What |
|---|---|
| `OrderScreen.tsx` → `OrderScreen({ compositionId })` | Product and size, country, live price, RoutePrint's map-quality check per size, Pay (start → upload the composition → checkout → Stripe in the browser) |
| `OrderScreen.tsx` → `OrdersTab()` | The orders this phone placed: status, next step, tracking, finish payment, cancel |
| `orders.ts` | The phone's list of its orders (id, token, label), the client key, the composition upload |
| `artwork.ts` | Display info and the per-size print targets and quality report (shared engine) |

Server side: `feltkit/orders.ts` (`api.orders.*`), the shared service with RoutePrint's catalog (`shared/catalog.ts`)
and its map source kind, rendered by `feltkit/render/composition.ts`.
