# Real-data evidence

Generated 2026-12-15T00:36:25.906Z by `npm run evidence` (scripts/real-data.mts) on Node v22.23.5. Live OpenStreetMap: Nominatim (search, reverse) and Overpass. 0 live requests, 13 replayed from .feltkit/osm-replay. Raw numbers: [real-data.json](real-data.json).

## Places

| Place | OSM | Extent | Detail | Data (lines/areas/coast) | Known streets | Corners | Quality | Render |
|---|---|---|---|---|---|---|---|---|
| manhattan | FAILED: OpenStreetMap could not be reached: fetch failed | | | | | | | |
| le-marais | FAILED: OpenStreetMap could not be reached: fetch failed | | | | | | | |
| san-francisco | FAILED: OpenStreetMap could not be reached: fetch failed | | | | | | | |
| pienza | FAILED: OpenStreetMap could not be reached: fetch failed | | | | | | | |
| venice | FAILED: OpenStreetMap could not be reached: fetch failed | | | | | | | |
| boston | FAILED: OpenStreetMap could not be reached: fetch failed | | | | | | | |

### Coastline check (San Francisco)


## Journeys


## Full-resolution print

- not produced

## Failures

- manhattan: OpenStreetMap could not be reached: fetch failed
- le-marais: OpenStreetMap could not be reached: fetch failed
- san-francisco: OpenStreetMap could not be reached: fetch failed
- pienza: OpenStreetMap could not be reached: fetch failed
- venice: OpenStreetMap could not be reached: fetch failed
- boston: OpenStreetMap could not be reached: fetch failed
- running loop: OpenStreetMap could not be reached: fetch failed
- hiking route: OpenStreetMap could not be reached: fetch failed
- full render: OpenStreetMap could not be reached: fetch failed
## Status: BLOCKED on Overpass

**BLOCKED.** No map geometry could be fetched in this environment, so no renders, extent checks, street-name checks,
coastline probes, OSM-derived GPX or full-resolution timing were produced.

- **What failed:** every request to `overpass-api.de`, from both `curl` and Node `fetch` through the sandbox's HTTPS
  proxy.
- **The exact error:** `curl: (35) Recv failure: Connection reset by peer` (HTTP code `000`). Node reports
  `TypeError: fetch failed`. Earlier, the proxy's own log line named the cause: `overpass-api.de:443 — ws_closed_mid_exchange`.
- **When:**
  - The first failure was before 2026-12-15T00:06Z.
  - 19 probes of `https://overpass-api.de/api/status` every ~90 s, from 00:06:56Z to 00:35:26Z, all failed.
  - A final `POST /api/interpreter` at 2026-12-15T00:36:15Z failed the same way.
- **What worked:** Nominatim (`nominatim.openstreetmap.org`) answered 200 throughout. The place and reverse results
  below are real and live, recorded this session, and replayed on rerun from `.feltkit/osm-replay`.
- **To finish:** run `npm run evidence` from a network that reaches overpass-api.de. It replays the Nominatim responses and fetches the rest.

### Nominatim results (real)

| Query | OSM | Name | Centre | Reverse at centre |
|---|---|---|---|---|
| Manhattan, New York | relation 8398124 | Manhattan, New York County, New York, United States | 40.75796, -73.98553 | relation 7340060: Manhattan Community Board 5, Manhattan, New York County, New York, United States |
| Le Marais, Paris | relation 15537328 | Le Marais, Paris, Ile-de-France, Metropolitan France, France | 48.86038, 2.36074 | relation 2189886: Quartier des Archives, 3rd Arrondissement, Paris, Ile-de-France, Metropolitan France, 75003, France |
| San Francisco, California | relation 111968 | San Francisco, California, United States | 37.78794, -122.40752 | node 4609282250: Tenderloin, San Francisco, California, 94102, United States |
| Pienza, Siena, Italy | relation 42271 | Pienza, Unione dei Comuni Valdichiana Senese, Siena, Tuscany, Italy | 43.07655, 11.67891 | node 13068219096: Podere San Giuseppe, Pienza, Unione dei Comuni Valdichiana Senese, Siena, Tuscany, 53026, Italy |
| Venezia, Veneto, Italy | relation 44741 | Venice, Venezia, Veneto, 30121-30176, Italy | 45.43719, 12.33459 | relation 6628638: Venezia-Murano-Burano, Burano, Venice, Venezia, Veneto, 30142, Italy |
| Downtown Boston, Massachusetts | relation 4033671 | Downtown, Boston, Suffolk County, Massachusetts, United States | 42.35584, -71.05562 | relation 4033671: Downtown, Boston, Suffolk County, Massachusetts, United States |
