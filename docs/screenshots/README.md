# RoutePrint screens

Produced by `npm run screenshots` (`scripts/screens/run.mts`). The real native
screens (`native/`) are rendered in Chromium through react-native-web at
iPhone size (390×844 @2x). The real dev server runs in the same process. This is
not a run on a device; `screens.json` records what each step did.

## What is real and what is a stand-in

| Part | In these screens |
|---|---|
| Map geometry | Real OpenStreetMap data (ODbL), read live by the server from Overture Maps release 2026-11-18.0, which is the production data path (`shared/mapdata/overture.ts`). OSM way ids are kept. Nothing is drawn that is not in the data. |
| Renderer | The production deterministic renderer (`shared/geo`, `feltkit/render`). |
| Journey | `docs/evidence/gpx/central-park-loop.gpx`: traced from the OSM ways named East, West and Center Drive (via Overture). It has no times or elevations, so no pace or climb is shown. |
| Ordering | Test mode. The order service is the shared `@feltdb/commerce` service. Behind it is the `@appport/prodigi` simulator, configured with print areas and US costs read from the real Prodigi sandbox. Stripe and file storage are local stand-ins. No money moved, nothing was printed, and the "On its way" tracking is simulated. |

## Screens

| # | Screen | Shows |
|---|---|---|
| 01 | Create | Choose a place or a journey |
| 02 | Place results | Place search: real Nominatim answers, recorded live and replayed |
| 03 | Choose the area | Vector map of Le Marais; zoom/pan; map detail level |
| 04–05 | Style | Style picker; Classic style |
| 06 | Text | Title, subtitle, coordinates |
| 07–08 | Preview | Print preview and honest print-quality check (scale, feature count) |
| 09 | Order | Product chips, sizes, ship-to, test-mode banner |
| 10 | Order price | Print + shipping = total; tax/duty not included; map sent only after payment |
| 11 | Framed | Framed sizes and prices |
| 12 | My Artwork | Saved designs |
| 13 | Orders (paid) | Order placed after the Stripe stand-in payment |
| 14 | Orders (shipped) | Shipment with carrier tracking (simulated) |
| 15–17 | Journey | `docs/evidence/gpx/central-park-loop.gpx`: traced from the OSM ways named East, West and Center Drive (via Overture). It has no times or elevations, so no pace or climb is shown. |
| 18 | Journey preview | Route over the Central Park map |
| 19–20 | Settings, Attribution | OSM/ODbL attribution and licensing |
