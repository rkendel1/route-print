# Licensing and data sources

What RoutePrint may do with map data when it sells physical prints, which services it may call, and what has to change
before it can run in production. Researched 15 December 2026.

**How this was researched.** Web searches, quoting the source pages as the search results excerpted them. The pages
could not be opened directly from this environment: osmfoundation.org, operations.osmfoundation.org and
wiki.openstreetmap.org did not resolve from the sandbox. So every quote below is an excerpt as returned by search,
not checked against the live page. Check the linked pages before relying on a quote in a legal context. This is an
engineering summary, not legal advice.

## 1. OpenStreetMap data and the ODbL

RoutePrint draws only OpenStreetMap (OSM) data. OSM is licensed under the Open Database License 1.0 (ODbL).

### Commercial use and "Produced Work"

- A poster made from OSM data is a **Produced Work**. The OSMF's Produced Work guideline describes a Produced Work as
  "a work (such as an image, audiovisual material, text, or sounds) resulting from using the whole or a Substantial
  part of the contents of the database". It lists "PNG, JPG, PDF, SVG images, any raster image" and "a map in a
  physically printed work" as usually being Produced Works.
  ([OSMF: Produced Work guideline](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Produced_Work_-_Guideline))
- The OSMF community guidelines say a Produced Work "often means a map, but could be something else (a mug, a data
  visualisation...)". ([OSMF: Community Guidelines](https://osmfoundation.org/wiki/License/Community_Guidelines))
- Licensing the poster: the OSMF FAQ says "you can license a Produced Work under any terms you like". Attribution is
  still required. ([OSMF: Licence and Legal FAQ](https://osmfoundation.org/wiki/Licence/Licence_and_Legal_FAQ))
- Commercial use is allowed. The ODbL has no non-commercial clause, and selling prints is an ordinary Produced Work use.
  Third-party summaries say the same, but I did not find the FAQ's own wording on this in the search excerpts.

### Share-alike: what it covers here

- Share-alike applies to **databases**, not to the poster. The guideline says that if a published result "is intended
  for extraction of the original data, it is a database and not a Produced Work"
  ([Produced Work guideline](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Produced_Work_-_Guideline)).
- If RoutePrint makes a Produced Work from a Derivative Database, it must "upon request offer recipients a copy of
  your data and any Derivative Databases under the ODbL, or the means of creating them"
  ([Licence and Legal FAQ](https://osmfoundation.org/wiki/Licence/Licence_and_Legal_FAQ)).
- **RoutePrint's position.** Its cache (`osmcache`/`osmchunks`) and the packed geometry saved with each artwork are
  extracts of OSM. They are reprojected and filtered, but not mixed with any other data. For each artwork the saved
  composition keeps the exact Overpass query, the box fetched, the time fetched and the OSM base timestamp. That is
  "the means of creating" the data. A request can be answered by rerunning that query, or by sending the stored
  geometry under the ODbL. The SVG export has the geometry in it as path data. It is published as an image, not for
  extracting data, and it carries the credit.
- A GPX file the person imports is their own data, not OSM. Routes derived from OSM in `docs/evidence/gpx/` are
  marked as © OpenStreetMap contributors, ODbL, inside each file.

### Attribution: wording and placement

- **Printed maps must carry the copyright URL.** OSMF attribution guidelines, section "Books, magazines, and printed
  maps": the URL to openstreetmap.org/copyright "must be printed out". The OSM copyright page says: "in media where
  links are not possible (e.g. printed works), please include the full URL on the page, e.g.
  https://www.openstreetmap.org/copyright".
  ([OSMF: Attribution Guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines),
  [openstreetmap.org/copyright](https://www.openstreetmap.org/copyright))
- **Wording.** The 2021 guideline accepts the historical forms "© OpenStreetMap contributors" and "© OpenStreetMap".
  The FAQ suggests "Map data from OpenStreetMap" or "©OpenStreetMap" together with the URL.
  ([Attribution Guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines),
  [Licence and Legal FAQ](https://osmfoundation.org/wiki/Licence/Licence_and_Legal_FAQ))
- **Placement.** The credit goes next to the map where credits normally appear. In a publication it may go in the
  acknowledgements section. ([OSM wiki: Legal FAQ](https://wiki.openstreetmap.org/wiki/Legal_FAQ),
  [Community attribution advice](https://wiki.openstreetmap.org/wiki/Attribution))
- Community advice adds: for non-interactive uses such as a printed map, "you must also inform the user that the data
  is available under the ODbL" ([Community attribution advice](https://wiki.openstreetmap.org/wiki/Attribution)).

**What RoutePrint prints.** `shared/geo/scene.ts` sets `ATTRIBUTION`:

> © OpenStreetMap contributors · openstreetmap.org/copyright

- It is set in outlines on every artwork, at the bottom right of the page or band: 10.5 pt on an 18 × 24 in print,
  never below 6 pt on the smallest size. Tests check this.
- The SVG also has a `<desc>` saying "Map data © OpenStreetMap contributors · openstreetmap.org/copyright, ODbL".
- In the app, "Map data © OpenStreetMap contributors" sits under every map view. Tapping it opens Data and licences. Search results add "Search by
  Nominatim · Data © OpenStreetMap contributors, ODbL 1.0".
- Settings → Data and licences explains the ODbL and links to openstreetmap.org/copyright.

The printed credit names the URL, which the printed-map rule asks for. The ODbL mention is in the app, the SVG and
any product page, not on the print.

## 2. The public OSM services RoutePrint calls

### Nominatim (search and reverse geocoding), nominatim.openstreetmap.org

Policy page: [Nominatim Usage Policy](https://operations.osmfoundation.org/policies/nominatim/).

- Limit: "an absolute maximum of 1 request per second". The limit applies to the whole application, summed over all its
  users. A 2013 notice says "the usage limits stated in the usage policy apply on an application base". The search
  excerpts put the "absolute maximum" wording in older copies; the current page says to stay well below the limits.
  ([OSM wiki: Nominatim](https://wiki.openstreetmap.org/wiki/Nominatim),
  [geocoding list 2013](https://lists.openstreetmap.org/pipermail/geocoding/2013-June/000825.html))
- Identification: a custom User-Agent or HTTP Referer is required. Results should be cached.
- Apps: periodic requests count as bulk geocoding. The policy says use from an app "may be okay if your app has very
  few users and applies appropriate caching of results". For more, it says "you may be able to use commercial
  third-party providers" or self-host.
- **What RoutePrint does.** Only RoutePrint's server calls Nominatim, never the phone. Requests go through one queue
  per process, spaced ≥ 1.1 s apart. The User-Agent is "RoutePrint/0.1 (+https://github.com/rkendel1/route-print)".
  Results are cached for 30 days, keyed on the normalised query. Search runs on a button press, not as you type.

### Overpass API (map geometry), overpass-api.de

- Public instance limits: "no more than 10,000 queries per day" and "no more than 1 GB data per day". The wiki says
  "less than 100 queries fetching less 10 MB of data per day is considered fine".
  ([OSM wiki: Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API))
- Commercial use: a community answer says "if you use the service in a commercial setting, please look for
  alternatives (self-installation or commercial providers)". The manual says heavy users "easily can set up their own
  instance". ([community forum](https://community.openstreetmap.org/t/blocked-ip-on-overpass-api/146883),
  [Overpass manual](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html))
- **What RoutePrint does.**
  - Overpass is called from the server only, one request at a time.
  - Each query is limited in area by detail level: 8 km for high, 30 km for medium, 120 km for low.
  - Responses are cached for 30 days, keyed on the exact query text.
  - The app asks for a margin around the frame, so small pans do not trigger a new fetch.
  - A city poster is typically 1–40 MB of JSON.
  - Measured figures are in `docs/evidence/real-data.json`, when Overpass was reachable.

### Overture Maps (map geometry, production default since 2026-12-15)

RoutePrint's server now reads its map geometry from [Overture Maps](https://overturemaps.org) by default
(`ROUTEPRINT_MAPDATA=overture`; `overpass` remains available). Overture publishes OpenStreetMap-derived data as
GeoParquet on public cloud storage (`overturemaps-us-west-2.s3.us-west-2.amazonaws.com`, AWS Open Data). RoutePrint
reads byte ranges of it directly. Implementation: `shared/mapdata/overture.ts`; index: `scripts/overture/index.mts`.

What was verified, from the data itself (release `2026-11-18.0`):
- Every transportation segment, water, land-use and land row has a `sources` entry with `dataset: "OpenStreetMap"`
  and `license: "ODbL-1.0"`, and keeps the OSM way or relation id (`record_id`, e.g. `w4039350@12`). RoutePrint keeps
  that id on every line and area, as on the Overpass path.
- Ocean polygons carry no `sources`. They are derived from OSM's coastline, but the row does not say so. That is
  **unverified** from the data alone. Overture's documentation should be checked (below).

Why this source is used for production:
- **Capacity.** There is no query server and no usage policy to stay under. The files are served by the storage
  provider at whatever rate is needed. The public Overpass instance is not for commercial use (above), and it was
  unreachable from this build environment.
- **Reproducibility.** A release is immutable. An artwork records `overture:<release> bbox=… detail=…`, so the same
  print can be drawn again from the same data. Cached areas never go stale.
- **Cost.** Reads are public and free of charge to the reader. A city area touches 4–5 files and about 14 row groups
  (`docs/evidence/real-data.json`, `mapData.reads`). Each file's ~2 MB footer is read once and kept.

Obligations:
- **Attribution.** The OSM credit stays exactly as below, because the data is OSM's under the ODbL. Overture asks to
  be credited as well. Its exact requested wording was **not** checked: docs.overturemaps.org could not be opened
  from this environment. Before launch, read Overture's attribution page and add its line ("© Overture Maps
  Foundation" or as specified) to the print and the product page, if required.
- **Share-alike.** As for Overpass: the stored release, box and geometry per artwork answer a request for the data
  behind a print.
- **Upgrades.** Changing `OVERTURE_RELEASE` is a data upgrade. Rebuild the index (`scripts/overture/index.mts`), run
  `npm run evidence` and compare. Overture removes old releases after some months, so a pinned release must be moved
  forward on a schedule.

### Raster tiles (tile.openstreetmap.org): not used

- The [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) says: "Offline use is not permitted on
  tile.openstreetmap.org. Features such as 'Download city/country for offline use' or 'Save area for later' rely on
  prefetch/bulk downloading and are therefore prohibited". It also says heavy use may be blocked without notice.
- RoutePrint's map view draws the OSM geometry itself, with the same engine and the same style as the print. A
  "map tile" view would differ from the artwork, could not be used in the print, and would be a tile-policy risk for
  a commercial app that saves artwork offline. So the native "map view" is vector, from Overpass data, with the
  same attribution.

### Production requirements

Both public services are run by volunteers for light use. A commercial app with real users needs its own capacity:

- **Self-host.** Overpass is AGPL-3.0 software and can run on a planet or regional extract. Nominatim is GPL-2.0.
  Regional extracts updated daily are free from [Geofabrik's download server](https://download.geofabrik.de); its
  "OpenStreetMap derived data … is licensed under the Open Database License 1.0"
  ([Geofabrik](https://www.geofabrik.de/data/download.html)). Geofabrik also sells hosted Overpass and Nominatim-based
  geocoding.
- **Commercial geocoders built on OSM.** The OSM wiki lists, among others, Geofabrik, OpenCage and Stadia Maps
  ([OSM wiki: Nominatim](https://wiki.openstreetmap.org/wiki/Nominatim)).
- **Protomaps / PMTiles.** A free downloadable OSM basemap; its tilesets are "Produced Works of the OpenStreetMap
  dataset under the Open Database License" and need "© OpenStreetMap" credit ([Protomaps FAQ](https://protomaps.com/faq),
  [Protomaps](https://protomaps.com/)). It is an option if a raster/vector *preview* map is wanted later. The vector
  tiles are generalised, so they suit previews better than prints.
- **Overture Maps** (above) replaces Overpass for geometry with no server to run. It is the default.
- RoutePrint's server reads both base URLs from `ROUTEPRINT_NOMINATIM_URL` and `ROUTEPRINT_OVERPASS_URL`, so
  pointing it at a self-hosted or paid instance needs no code change.

## 3. Commercial map providers, for comparison (none are used)

| Provider | Print / merchandise position (as found) | Source |
|---|---|---|
| Mapbox | Static Images page: "Printing of static images is only permitted for personal, non-commercial use … for a commercial use case, contact us". Product Terms (2022 version): no print or static use of map content other than (i) promoting the customer's apps or (ii) "make and offer for sale to End Users custom depictions of the map features (excluding Japanese Map Data)" through an interface using Mapbox APIs. The 2020 Service Terms capped this at 500 depictions a year. Later terms: 100 high-res static copies for Studio users; more print rights "through an Order". Credit to Mapbox and OpenStreetMap on prints. | [mapbox.com/static-maps](https://www.mapbox.com/static-maps), [Product Terms 2022-11](https://assets.website-files.com/5d4296d7a839ea49599adba1/6387fee5e1468f04bc69c29e_Mapbox%20Product%20Terms%20(2022.11.30).pdf), [Service Terms 2020-12](https://assets.website-files.com/5d4296d7a839ea49599adba1/5fcecda63ecd27e5a5ab18ef_Mapbox%20Service%20Terms.pdf), [attribution](https://docs.mapbox.com/help/dive-deeper/attribution/) |
| MapTiler | The free plan is non-commercial. The Cloud terms' print carve-out covers "printed maps for internal purposes, such as company flyers, with a maximum size of A4 at 300 DPI". Commercial print-on-demand needs a custom agreement. | [MapTiler Cloud terms](https://www.maptiler.com/terms/cloud/), [data licence](https://www.maptiler.com/data/license) |
| Stadia Maps | Print is possible on paid plans: a paid subscription allows "up to 5,000 copies per image". Enterprise lists "perpetual licensing for video and print". Attribution is required on print. | [pricing](https://stadiamaps.com/pricing/), [FAQ](https://stadiamaps.com/faqs/), [attribution](https://docs.stadiamaps.com/attribution/) |
| Google Maps Platform | The geo guidelines allow printing for personal or non-commercial use. Printed promotional items are allowed up to 5k copies for navigational use. Consumer goods such as posters and mugs are a separate category; I could not confirm from the excerpt whether they are prohibited, and they are not allowed in the permitted lists. "Street View imagery may not be used for print purposes". | [Google geo guidelines](https://about.google/brand-resource-center/products-and-services/geo-guidelines/), [Map Tiles API policies](https://developers.google.com/maps/documentation/tile/policies) |
| Apple MapKit | No public grant for commercial print found. The Apple Maps terms say the service "does not transfer any commercial or promotional use rights to you". Developer-forum questions about printing MKMapSnapshotter output have no official answer. | [Apple Maps terms](https://www.apple.com/legal/internet-services/maps/terms-en.html), [developer forum](https://developer.apple.com/forums/thread/854613) |

High-resolution export (≥ 5000 px) for sale is the hard case for every tile or imagery vendor: it needs a print licence
and usually per-copy caps. OSM data rendered by RoutePrint's own engine has no such cap. The ODbL asks only for
attribution, plus share-alike for databases.

## 4. Elevation data (not used yet)

RoutePrint shows elevation only from the GPX file itself. It has no elevation model, so there are no topo styles and no
elevation for drawn routes. If one is added:

- **SRTM** (NASA/USGS): "a public domain dataset". USGS "does request that proper credit be given when used for
  redistribution, resale, presentation or publication". The usual credit is "SRTM data courtesy of the U.S. Geological
  Survey". The USGS Quick Guide mentions older licence limits on 1-arc-second release, so check the current policy for
  30 m data. ([USGS data catalog](https://data.usgs.gov/datacatalog/data/USGS:EROS5e83a3ee1af480c5),
  [SRTM Quick Guide](https://LPDAAC.USGS.GOV/documents/13/SRTM_Quick_Guide.pdf))
- **Copernicus DEM GLO-30/GLO-90.** The licence is free of charge, worldwide and without time limit. When distributing,
  "the User shall inform the General Public of the source". Modified data needs the notice "produced using Copernicus
  WorldDEM-30 © DLR e.V. … provided under COPERNICUS by the European Union and ESA". The licence includes an indemnity
  clause. ([licence PDF](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf),
  [Copernicus Data Space](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM))

## 5. Fonts

Montserrat, Playfair Display, Cormorant Garamond and Space Mono are all under the SIL Open Font License 1.1 (licence
texts in `assets/fonts/`). The OFL allows embedding in documents and products. Prints contain the glyphs as outlines.

## Conclusion

**RoutePrint uses** OpenStreetMap data only:

- Nominatim for search and reverse.
- Geometry from Overture Maps' OSM-derived release (default), or from Overpass.
- Both are called from RoutePrint's server only, with an identifying User-Agent, ≥ 1.1 s spacing for Nominatim,
  serial Overpass requests, and 30-day caches.
- Rendering uses its own engine: no tiles, no third-party map styles, no imagery, no elevation model.

**Exact attribution on every print:** `© OpenStreetMap contributors · openstreetmap.org/copyright`. In the app:
"Map data © OpenStreetMap contributors" under every map. It opens Data and licences, which names the ODbL and links
to openstreetmap.org/copyright.
Product pages selling a print should say "Map data © OpenStreetMap contributors, available under the Open Database
License (openstreetmap.org/copyright)".

**Production blockers:**

1. **Geometry capacity: resolved.** Overture Maps is the default geometry source. Remaining items:
   - confirm Overture's attribution wording;
   - confirm the ocean polygons' provenance;
   - schedule release upgrades.

   Overpass is needed only if `ROUTEPRINT_MAPDATA=overpass` is chosen.
2. **Geocoding capacity.** The public Nominatim allows at most 1 request per second for the whole app, and only for
   light use. Use a commercial OSM geocoder or a self-hosted Nominatim, then set `ROUTEPRINT_NOMINATIM_URL`.
3. **ODbL share-alike requests.** Have a documented way to answer a request for the data behind a print: the stored
   query and geometry per artwork. Keep the stored geometry free of any non-OSM data.
4. **Legal review.** These quotes came from search excerpts, because the OSMF pages could not be opened from this
   environment. Have the OSMF Attribution Guidelines and Produced Work guideline read in full before launch.
5. **No elevation model.** If topo styles are wanted, add SRTM or Copernicus with the credits above.
