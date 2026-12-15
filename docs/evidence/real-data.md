# Real-data evidence

Generated 2026-12-15T01:49:13.839Z by `npm run evidence` (scripts/real-data.mts) on Node v22.23.5. Place search: live Nominatim. Map geometry: OpenStreetMap-derived Overture Maps release 2026-11-18.0 (ODbL), read directly from its public GeoParquet (18 area reads, 286 row groups). Nominatim: 0 live requests, 12 replayed from .feltkit/osm-replay. Raw numbers: [real-data.json](real-data.json).

## Places

| Place | OSM | Extent | Detail | Data (lines/areas/coast) | Known streets | Corners | Quality | Render |
|---|---|---|---|---|---|---|---|---|
| manhattan (dense city) | relation 8398124 | close, 3.5 km | high | 5587/1166/0 | ✓ Broadway, ✓ Park Avenue, ✓ Lexington Avenue | ✓ (2.8e-14°) | good 1:8 700, ink 0.0996 | [png](../../docs/samples/manhattan-close.png) · [svg](../../docs/samples/manhattan-close.svg) |
| manhattan (dense city) | relation 8398124 | wide, 12.0 km | medium | 19793/11668/0 | ✓ Broadway, ✓ Park Avenue, ✓ Lexington Avenue | ✓ (5.7e-14°) | good 1:30 000, ink 0.1486 | [png](../../docs/samples/manhattan-wide.png) · [svg](../../docs/samples/manhattan-wide.svg) |
| le-marais (neighbourhood) | relation 15537328 | close, 1.8 km | high | 3643/324/0 | ✓ Rue des Rosiers, ✓ Rue de Rivoli, ✓ Rue Vieille du Temple | ✓ (1.4e-14°) | good 1:4 500, ink 0.0664 | [png](../../docs/samples/le-marais-close.png) · [svg](../../docs/samples/le-marais-close.svg) |
| le-marais (neighbourhood) | relation 15537328 | wide, 5.0 km | medium | 6792/2506/0 | ✓ Rue des Rosiers, ✓ Rue de Rivoli, ✓ Rue Vieille du Temple | ✓ (7.1e-15°) | good 1:12 500, ink 0.0896 | [png](../../docs/samples/le-marais-wide.png) · [svg](../../docs/samples/le-marais-wide.svg) |
| san-francisco (coastal city) | relation 111968 | close, 5.0 km | medium | 4242/1026/0 | ✓ Market Street, ✓ Lombard Street, ✓ Van Ness Avenue | ✓ (3.6e-14°) | good 1:12 500, ink 0.0652 | [png](../../docs/samples/san-francisco-close.png) · [svg](../../docs/samples/san-francisco-close.svg) |
| san-francisco (coastal city) | relation 111968 | wide, 13.0 km | medium | 14125/4005/0 | ✓ Market Street, ✓ Lombard Street, ✓ Van Ness Avenue | ✓ (4.3e-14°) | good 1:32 500, ink 0.0612 | [png](../../docs/samples/san-francisco-wide.png) · [svg](../../docs/samples/san-francisco-wide.svg) |
| pienza (rural) | relation 42271 | close, 3.5 km | high | 532/38/0 | ✓ Corso il Rossellino | ✓ (1.4e-14°) | good 1:8 700, ink 0.0141 | [png](../../docs/samples/pienza-close.png) · [svg](../../docs/samples/pienza-close.svg) |
| pienza (rural) | relation 42271 | wide, 14.0 km | medium | 2326/678/0 | ✓ Corso il Rossellino | ✓ (1.4e-14°) | good 1:35 000, ink 0.0214 | [png](../../docs/samples/pienza-wide.png) · [svg](../../docs/samples/pienza-wide.svg) |
| venice (complex network) | relation 44741 | close, 1.6 km | high | 3573/229/0 | ✓ Strada Nova, ✓ Canal Grande | ✓ (2.8e-14°) | good 1:3 500, ink 0.0628 | [png](../../docs/samples/venice-close.png) · [svg](../../docs/samples/venice-close.svg) |
| venice (complex network) | relation 44741 | wide, 4.5 km | medium | 4118/721/0 | ✓ Strada Nova, ✓ Canal Grande | ✓ (3.6e-14°) | good 1:9 800, ink 0.0463 | [png](../../docs/samples/venice-wide.png) · [svg](../../docs/samples/venice-wide.svg) |
| boston (complex network) | relation 4033671 | close, 1.5 km | high | 1780/246/0 | ✓ Washington Street, ✓ Tremont Street, ✓ Congress Street | ✓ (2.1e-14°) | good 1:4 000, ink 0.0838 | [png](../../docs/samples/boston-close.png) · [svg](../../docs/samples/boston-close.svg) |
| boston (complex network) | relation 4033671 | wide, 4.0 km | high | 8738/1056/0 | ✓ Washington Street, ✓ Tremont Street, ✓ Congress Street | ✓ (7.1e-15°) | good 1:10 700, ink 0.1492 | [png](../../docs/samples/boston-wide.png) · [svg](../../docs/samples/boston-wide.svg) |

### Coastline check (San Francisco)

- close: sea shaded false, broken chains 0; pixel probes: (37.812, -122.44) want water got outside n/a; (37.788, -122.42) want land got #f1ede4 ✓; (37.8125, -122.39) want water got outside n/a
- wide: sea shaded false, broken chains 0; pixel probes: (37.812, -122.44) want water got #1e4a66 ✓; (37.788, -122.42) want land got #f1ede4 ✓; (37.8125, -122.39) want water got #1e4a66 ✓

## Journeys

- **Central Park Loop** ([gpx](gpx/central-park-loop.gpx), [png](../../docs/samples/journey-central-park-loop.png)): 9.77 km, 945 points, gain n/a, duration n/a s. Source: osm ways via Overture 2026-11-18.0. 236 dead-end nodes pruned; 0 junction nodes in the 2-core; walk closed after 945 nodes
- **Dipsea Trail** ([gpx](gpx/dipsea-trail.gpx), [png](../../docs/samples/journey-dipsea-trail.png)): 10.08 km, 807 points, gain n/a, duration n/a s. Source: osm ways named "Dipsea Trail" via Overture 2026-11-18.0, 5 gaps joined on mapped ways. 

## Print-ready files

Re-laid out for a real product and rendered at the product's exact Prodigi print area. Files in docs/samples/print/.

| Role | Artwork | Product (SKU) | Pixels | ppi | Size | Render | Quality |
|---|---|---|---|---|---|---|---|
| city | San Francisco, California | fineart-16x24 (GLOBAL-FAP-16X24), portrait | 4800 × 7200 | 300 | 4.6 MB | 5.9 s, peak RSS 1123 MB | good 1:36 500 |
| neighbourhood | Le Marais, Paris | poster-18x24 (GLOBAL-BLP-18X24), portrait | 5400 × 7200 | 300 | 6.6 MB | 5.9 s, peak RSS 1133 MB | good 1:4 500 |
| running route | Central Park Loop | fineart-12x16 (GLOBAL-FAP-12X16), portrait | 3600 × 4800 | 300 | 2.6 MB | 2.6 s, peak RSS 1144 MB | good 1:15 100 |
| hiking route | Dipsea Trail | canvas-16x20 (GLOBAL-CAN-16X20), landscape | 6054 × 4854 | 302.7 | 1.9 MB | 3.9 s, peak RSS 1121 MB | good 1:26 900 |

## Failures

- none
