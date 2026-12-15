# Rendering

The engine lives in `shared/geo/`. It is pure TypeScript with no platform APIs, so the phone (previews, through
react-native-svg) and the server (print files) run the same code. Given the same composition, the same OSM data and the
same pixel area, it produces the same scene, the same SVG text and the same PNG bytes. Tests check this.

## Pipeline

1. **Composition** (`composition.ts`). A saved document holds:
   - the view: centre, plus span in Web Mercator metres across the frame;
   - the size and orientation, style, typography, text and journey;
   - the source: the search query, the OSM place (type, id, bbox), the GPX lines or drawn points, the Overpass query,
     the fetched box, the fetch time, and the OSM base time.
2. **Layout** (`pageLayout`). The page is laid out in units where the short side is 1000.
   - The map frame's aspect comes from the layout: poster, band or circle, plus the text block.
   - The geographic extent is the frame aspect × span around the centre, so it always matches the paper exactly.
3. **Data** (`osm.ts`).
   - Overpass JSON becomes lines (roads by class, rail, waterways), areas (water, parks, woods, beaches; multipolygon
     rings assembled) and coastline ways.
   - It is packed as delta-encoded 1e-7° integers for caching and for storing with the artwork.
4. **Projection and clipping** (`mercator.ts`, `clip.ts`). Coordinates are projected to Web Mercator and scaled to the
   frame.
   - Lines are clipped to the frame with Liang–Barsky.
   - Polygons are clipped with Sutherland–Hodgman.
   - Paths are decimated to a tolerance in output pixels, so a 300 ppi file keeps detail a preview drops.
5. **Scene** (`scene.ts`). An ordered list of drawing operations (fill, stroke, path, circle, mask), each with a layer
   name. Widths are in points at print size, so a print at 11 × 14 in and one at 18 × 24 in look alike. Text is drawn
   as glyph outlines from the bundled OFL fonts (`shared/geo/fonts/`, built by `npm run fonts`), so no font is needed
   where the file is printed.
6. **Output.**
   - SVG (`svg.ts`): physical inches, integer-exact relative path data, and the extent in `<desc>`.
   - PNG (`@feltdb/raster`, extracted from this app into FeltKit's packages/raster): a signed-area accumulation rasteriser with exact coverage
     anti-aliasing and nonzero/even-odd fills. Strokes are drawn as unions of quads and round joins.
     - It works in strips of 128 rows, streamed into zlib with fixed 64 KiB IDAT chunks and a pHYs chunk carrying the
       print ppi.
     - Memory is bounded by strip width × 128, not by image size. A test renders 5400 × 7200 px with under 60 MB of
       RSS growth.

## Coastline, land and sea

OSM has no sea polygons. The sea is whatever lies to the right of `natural=coastline` ways, which are drawn with land
on the left (see <https://wiki.openstreetmap.org/wiki/Tag:natural%3Dcoastline>). `coastline.ts`:

1. joins coastline ways head to tail into chains, keeping their direction;
2. clips each chain to the frame. A chain crossing the frame becomes pieces that enter and leave through its edge. A
   closed chain inside the frame is an island (or, if it runs clockwise, a lake of sea);
3. closes land polygons by walking the frame edge counter-clockwise from each exit to the next entry, which keeps land
   on the left;
4. paints the frame as sea, then the land on top.

Limits, chosen to avoid inventing shorelines:

- **No coastline in the frame.** The frame is drawn as land, unless an island lies inside it, in which case it is sea.
  The data cannot tell open sea from inland. So a frame entirely out at sea with no island renders as land. RoutePrint's
  searches and journeys are on land, so this is rare. Lakes and rivers are separate water areas and render correctly.
- **Broken or partly fetched coastline.** A chain that ends inside the frame (because the fetched box was too small
  or the OSM data is broken) cannot be closed honestly. Such frames get no sea fill: land only, with the shoreline
  stroke drawn. The quality check reports `coastline_incomplete`. The server fetches 2 % beyond the frame to make this
  unlikely.
- Fetches are limited in area by detail level (see `MAX_SPAN_M`), so a coastline that leaves the fetched box but
  re-enters further away is still closed along the frame. That stays correct inside the frame.

## Print sizes and quality

`print.ts` lists the sizes:

| Product | Sizes |
|---|---|
| Fine art | 11×14, 12×16, 16×24 in |
| Poster | 18×24, 11×14 in |
| Canvas | 12×16, 16×20 in |
| Framed | 11×14 in, 30×40 cm, 45×60 cm |

`printArea(size, orientation, ppi)` gives the exact pixel and inch area.

`quality.ts` checks, with tested thresholds:

- **Ink coverage.** Over 70 % is too dense; over 45 % is dense; under 0.6 % with fewer than 12 features is sparse.
- **Thinnest stroke** in points: under 0.25 pt is a thin-line warning.
- **Missing glyphs** in the text.
- **Incomplete coastline.**

Because the output is vector, it is sharp at every size. Quality is about legibility at that size and scale.

## Known limits

- Latin and Latin Extended glyphs only, because of the bundled font subsets. Other scripts are reported as missing
  glyphs and are not drawn.
- Kerning is applied only where the font subset carries kerning (Cormorant). The others are set with their advance
  widths.
- No routing: a drawn journey joins the points with straight lines.
- No elevation model: elevation comes only from the GPX file.
- No terrain or hillshade.
- Web Mercator only. Extents crossing the antimeridian or beyond ±85° are refused.
