# RoutePrint

**Turn the places that matter into art.** RoutePrint is a web app (the default) and a React Native app (iOS and Android,
built with FeltKit and Expo), from one set of screens. It makes print-ready map artwork:

- **Places.** A city, neighbourhood, landmark or address, drawn from its real streets, water, parks and coastline.
- **Journeys.** A run, ride, hike or trip from a GPX file, or drawn by tapping points, laid over its real map.

All geography comes from **OpenStreetMap**. Places are found with Nominatim. Map geometry comes from Overture Maps'
OSM-derived release (pinned, read directly from public GeoParquet; `shared/mapdata/overture.ts`), or from the Overpass
API with `ROUTEPRINT_MAPDATA=overpass`.
RoutePrint draws everything with its own deterministic engine. There are no map tiles, no third-party map styles, and
no AI.

Map data © OpenStreetMap contributors, available under the Open Database License (openstreetmap.org/copyright).

## Layout

| Path | What |
|---|---|
| `native/` | **The app**, for web, iOS and Android. React Native screens (`App.tsx`), tabs Create · My Artwork · Orders · Settings. `native.json` declares the native modules (react-native-svg, safe-area, expo-file-system, expo-document-picker, expo-sharing). |
| `native/screens/` | Create; Place flow (search → results → adjust → style → text → preview); Journey flow (GPX import via the document picker, or draw → details and stats → style → preview); My Artwork; Settings and Data & licences. |
| `native/MapView.tsx` | The map view: the engine's scene drawn with react-native-svg, with pan, pinch, +/−, nudge buttons and tap-to-draw. |
| `native/order/` | Order a print and the Orders tab, on the shared order service (docs/ordering.md). |
| `shared/geo/` | The engine. Platform-independent: Web Mercator, bbox/extent, print sizes, GPX parsing, journey stats, Overpass query and parsing, clipping, coastline land/sea, styles, layout, text as outlines, scene, SVG, quality check. |
| `shared/mapdata/overture.ts` | Overture Maps reader: the release's row-group index (`assets/overture/`, built by `scripts/overture/index.mts`), byte-range reads with retries, classification matching the Overpass path, polygons cut to the area. |
| `shared/osm/client.ts` | Nominatim and Overpass client: identifying User-Agent, ≥ 1.1 s Nominatim spacing, serial Overpass requests. |
| `feltkit/` | RoutePrint's FeltKit server and FeltDB: cached `geo:search`, `geo:reverse` and `geo:features`; `artwork:*`; and `render:print`, which produces full-resolution PNG or SVG print files through a streaming rasteriser with bounded memory. |
| `tests/` | `feltkit test` suites. |
| `scripts/real-data.mts` | Real-data evidence against live OSM (`npm run evidence`), not part of `npm test`. |
| `scripts/screens/` | Screenshot harness: the real native screens on react-native-web, against the real server (`npm run screenshots`). |
| `docs/` | `licensing.md`, `rendering.md`, `evidence/`, `samples/`, `screenshots/`. |
| `src/`, `index.html`, `vite.config.ts` | The web target: the host for `native/App.tsx` on react-native-web, and browser versions of the native modules in `src/web/` (IndexedDB for saved files, the file dialog, downloads). Platform-specific code in `native/` uses `.web.ts` files. |

## Running

```sh
npm install
npm test                  # feltkit test: engine, GPX, stats, projection, rendering, coastline, quality, server
npm run typecheck         # server, engine, scripts
npm run typecheck:native  # native screens, with native.json modules
npm run dev               # the web app and FeltKit server at localhost:3000 (the iOS simulator connects here too)
npm run build             # production: the web app (dist/client) and the server
npm start                 # serve the production build
npm run build:ios         # React Native, iOS: generates the Expo project, typechecks, bundles Hermes
npm run build:android     # React Native, Android
```

Optional checks:

- `npm run evidence` calls live OpenStreetMap at 1 request/s and keeps the responses in `.feltkit/osm-replay`.
- `npm run screenshots` replays those responses; it never calls OSM.

## How it works

- The phone composes and previews with the same engine the server uses for print files.
- A composition stores its source data, so an artwork can be reproduced and its OSM data supplied on request:
  - the search query and OSM place id;
  - the bbox;
  - the GPX or drawn points;
  - the Overpass query, the fetched box, the fetch time, and the OSM base timestamp.
- Artwork is saved on the phone with its geometry, so it reopens offline.
- `render:print` renders the exact pixel area a print needs, e.g. 5400 × 7200 px for 18 × 24 in at 300 ppi.
  Identical inputs give identical bytes.
- Every artwork carries `© OpenStreetMap contributors · openstreetmap.org/copyright`.

See [docs/rendering.md](docs/rendering.md) for the engine, the coastline rules and their limits.

### Why the map view is not a tile map

The app's map view draws the OpenStreetMap geometry itself, from the server's map data, in the artwork's own style. It is not a
raster tile layer from tile.openstreetmap.org, for four reasons:

- the preview is then exactly what prints;
- no tile provider's licence is involved in the artwork;
- the OSM tile policy forbids offline and prefetch use, which a saved-artwork app needs;
- the brief for this project excludes tiles.

It still pans, zooms and shows the OSM attribution. See [docs/licensing.md](docs/licensing.md).

### Not included

- **No routing service.** Drawn journeys join points with straight lines.
- **No elevation model.** Elevation and time come only from the GPX file; there are no topographic styles.
- **Latin scripts only** in the bundled fonts.

## Data and licensing

[docs/licensing.md](docs/licensing.md) covers:

- the ODbL: commercial use, Produced Work, share-alike, and the exact attribution;
- the Nominatim and Overpass usage policies and what production needs (self-hosted or commercial OSM services,
  configured with `ROUTEPRINT_NOMINATIM_URL` and `ROUTEPRINT_OVERPASS_URL`);
- commercial map providers compared;
- elevation datasets.

Fonts are under the SIL Open Font License 1.1 (`assets/fonts/`).

## Ordering: the shared physical-commerce service

RoutePrint sells posters, fine art prints, canvases and framed prints of a map. It contains no checkout, payment, print
vendor or order lifecycle: orders run through `defineOrderService` from `@feltdb/commerce/feltkit` (the same service
Color Anything uses), and Prodigi is reached only through `@appport/prodigi`. RoutePrint supplies its products and
prices (`shared/catalog.ts`), the map source kind rendered by the shared renderer (`feltkit/orders.ts`,
`feltkit/render/composition.ts`) and the screens (`native/order/`).

Details, evidence (automated tests and the Prodigi sandbox run) and what is not yet verified: [docs/ordering.md](docs/ordering.md).

