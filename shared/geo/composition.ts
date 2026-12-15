/**
 * The composition document: everything needed to re-render or re-edit an artwork later, including where its
 * geography came from (search, chosen OSM place, GPX file / drawn points, the Overpass query and when it ran).
 * It holds no fetched geometry: that is re-fetched (or read from a cache) with `source.overpassQuery`.
 */
import { extentBox, extentMerc, fitBox, type BBox, type MercBox } from "./bbox.js";
import { formatCoordinates, type Units } from "./format.js";
import { groundScale, spanForZoom, zoomForSpan, type LatLon } from "./mercator.js";
import { suggestDetail, type Detail } from "./osm.js";
import { DEFAULT_SIZE_ID, pageInches, printSize, type Orientation } from "./print.js";
import type { StatPoint } from "./stats.js";
import { STYLES, type Layout, type Palette, type StyleId, type TypographyId } from "./styles.js";

export const COMPOSITION_VERSION = 1;

export interface PlaceRef {
  /** OSM element the person chose (from Nominatim). */
  osmType: "node" | "way" | "relation";
  osmId: number;
  displayName: string;
  lat: number;
  lon: number;
  /** Nominatim's bounding box for the place. */
  bbox?: BBox;
  category?: string;
  type?: string;
  countryCode?: string;
  country?: string;
}

export type Activity = "run" | "ride" | "hike" | "walk" | "swim" | "ski" | "drive" | "other";

export interface JourneySource {
  origin: "gpx" | "drawn";
  fileName?: string;
  /** Lines exactly as imported/drawn (lat, lon, optional ele/time). */
  lines: StatPoint[][];
  /** Waypoints from the GPX file, kept as source (not drawn unless asked). */
  waypoints?: Array<StatPoint & { name?: string }>;
}

export interface Composition {
  v: 1;
  id: string;
  mode: "place" | "journey";
  createdAt: string;
  updatedAt: string;
  source: {
    query?: string;
    place?: PlaceRef;
    journey?: JourneySource;
    /** The Overpass QL of the last fetch, its bbox and time. */
    overpassQuery?: string;
    fetchedBBox?: BBox;
    fetchedAt?: string;
    osmBase?: string;
  };
  /** Centre of the map frame and its width in Web Mercator metres. */
  view: { center: LatLon; span: number };
  style: StyleId;
  detail: Detail;
  sizeId: string;
  orientation: Orientation;
  typography: TypographyId;
  colors: Partial<Pick<Palette, "background" | "ink" | "minor" | "water" | "park" | "text" | "route">>;
  text: {
    title: string;
    subtitle: string;
    /** null = the frame centre's coordinates, computed. */
    coordinates: string | null;
    country: string;
    date: string;
    dedication: string;
  };
  show: { coordinates: boolean; water: boolean; parks: boolean; rail: boolean; paths: boolean };
  journey?: {
    activity: Activity;
    color?: string;
    /** Route stroke, points at an 18 in short side. */
    width: number;
    markers: boolean;
    stats: boolean;
    units: Units;
  };
}

/** A fresh id: time + randomness, URL-safe. Only used when creating, never during rendering. */
export function newId(now = Date.now(), rand = Math.random): string {
  return `${now.toString(36)}${Math.floor(rand() * 2 ** 40).toString(36).padStart(8, "0")}`;
}

export function placeComposition(place: PlaceRef, query: string, now: string, id: string): Composition {
  const size = printSize(DEFAULT_SIZE_ID);
  const base: Composition = {
    v: 1,
    id,
    mode: "place",
    createdAt: now,
    updatedAt: now,
    source: { query, place },
    view: { center: { lat: place.lat, lon: place.lon }, span: 6000 },
    style: "minimal",
    detail: "medium",
    sizeId: size.id,
    orientation: "portrait",
    typography: STYLES.minimal.typography,
    colors: {},
    text: { title: shortName(place.displayName), subtitle: place.country ?? lastPart(place.displayName), coordinates: null, country: place.country ?? "", date: "", dedication: "" },
    show: { coordinates: true, water: true, parks: true, rail: true, paths: true },
  };
  // Frame the place's own bounding box when it has a sensible one (a city or a neighbourhood), else ~4 km across.
  if (place.bbox) {
    const fit = fitBox(place.bbox, frameAspect(base), 0.04);
    const ground = fit.span * groundScale(fit.center.lat);
    if (ground >= 600 && ground <= 40_000) base.view = { center: { lat: place.lat, lon: place.lon }, span: fit.span };
    else base.view.span = Math.min(Math.max(fit.span, 600 / groundScale(place.lat)), 40_000 / groundScale(place.lat));
  } else base.view.span = 4000 / groundScale(place.lat);
  base.detail = suggestDetail(base.view.span * groundScale(place.lat));
  return base;
}

export function journeyComposition(journey: JourneySource, title: string, activity: Activity, now: string, id: string): Composition {
  const pts = journey.lines.flat();
  const c: Composition = {
    v: 1,
    id,
    mode: "journey",
    createdAt: now,
    updatedAt: now,
    source: { journey },
    view: { center: { lat: pts[0]?.lat ?? 0, lon: pts[0]?.lon ?? 0 }, span: 4000 },
    style: "minimal",
    detail: "medium",
    sizeId: DEFAULT_SIZE_ID,
    orientation: "portrait",
    typography: "modern",
    colors: {},
    text: { title, subtitle: "", coordinates: null, country: "", date: pts.find((p) => p.time)?.time?.slice(0, 10) ?? "", dedication: "" },
    show: { coordinates: false, water: true, parks: true, rail: true, paths: true },
    journey: { activity, width: 3, markers: true, stats: true, units: "km" },
  };
  fitJourney(c);
  return c;
}

/** Centre and span so the whole route fits the frame with a margin. */
export function fitJourney(c: Composition): void {
  const pts = c.source.journey?.lines.flat() ?? [];
  if (!pts.length) return;
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
  for (const p of pts) (s = Math.min(s, p.lat)), (n = Math.max(n, p.lat)), (w = Math.min(w, p.lon)), (e = Math.max(e, p.lon));
  const fit = fitBox({ south: s, west: w, north: n, east: e }, frameAspect(c), 0.1);
  const minSpan = 800 / groundScale(fit.center.lat);
  c.view = { center: fit.center, span: Math.max(fit.span, minSpan) };
  c.detail = suggestDetail(c.view.span * groundScale(fit.center.lat));
}

const lastPart = (s: string) => s.split(",").at(-1)?.trim() ?? "";
const shortName = (s: string) => s.split(",")[0]?.trim() ?? s;

// ---------------------------------------------------------------- layout

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageLayout {
  layout: Layout;
  /** Page size in layout units (the page's short side = 1000). */
  page: { w: number; h: number };
  /** The map frame (for "circle", the square that holds the circle). */
  frame: Box;
  /** The title block area. */
  block: Box;
  margin: number;
}

/** Layout in units where the page's short side is 1000, so every print size is the same design. */
export function pageLayout(c: Pick<Composition, "style" | "sizeId" | "orientation">): PageLayout {
  const { widthIn, heightIn } = pageInches(printSize(c.sizeId), c.orientation);
  const short = Math.min(widthIn, heightIn);
  const w = (widthIn / short) * 1000;
  const h = (heightIn / short) * 1000;
  const layout = STYLES[c.style].layout;
  const margin = 62;
  const landscape = w > h;
  if (layout === "band") {
    // The map fills the page; the title sits in a solid band across the lower part.
    const bandH = landscape ? 0.24 * h : 0.2 * h;
    return { layout, page: { w, h }, frame: { x: 0, y: 0, w, h }, block: { x: 0, y: h - bandH, w, h: bandH }, margin };
  }
  if (layout === "circle") {
    if (landscape) {
      const d = h - 2 * margin - 40;
      return { layout, page: { w, h }, frame: { x: margin + 20, y: (h - d) / 2, w: d, h: d }, block: { x: margin + d + 80, y: margin, w: w - d - 2 * margin - 100, h: h - 2 * margin }, margin };
    }
    const d = w - 2 * margin - 60;
    return { layout, page: { w, h }, frame: { x: (w - d) / 2, y: margin + 30, w: d, h: d }, block: { x: margin, y: margin + 30 + d + 30, w: w - 2 * margin, h: h - (margin + 30 + d + 30) - margin }, margin };
  }
  // poster: map on top, title block below (landscape: block to the right).
  if (landscape) {
    const blockW = 0.3 * w;
    return { layout, page: { w, h }, frame: { x: margin, y: margin, w: w - 2 * margin - blockW, h: h - 2 * margin }, block: { x: w - margin - blockW + 40, y: margin, w: blockW - 40, h: h - 2 * margin }, margin };
  }
  const blockH = 0.2 * h;
  return { layout, page: { w, h }, frame: { x: margin, y: margin, w: w - 2 * margin, h: h - 2 * margin - blockH }, block: { x: margin, y: h - margin - blockH, w: w - 2 * margin, h: blockH }, margin };
}

/** Height / width of the map frame for this composition. */
export function frameAspect(c: Pick<Composition, "style" | "sizeId" | "orientation">): number {
  const l = pageLayout(c);
  return l.frame.h / l.frame.w;
}

/** The exact geographic extent of the map frame. */
export function compositionExtent(c: Composition): { merc: MercBox; bbox: BBox } {
  const aspect = frameAspect(c);
  return { merc: extentMerc(c.view.center, c.view.span, aspect), bbox: extentBox(c.view.center, c.view.span, aspect) };
}

export const groundSpan = (c: Composition): number => c.view.span * groundScale(c.view.center.lat);
export const zoomOf = (c: Composition): number => zoomForSpan(c.view.span);
export const withZoom = (c: Composition, zoom: number): Composition => ({ ...c, view: { ...c.view, span: spanForZoom(zoom) } });

export function coordinatesText(c: Composition): string {
  return c.text.coordinates ?? formatCoordinates(c.view.center.lat, c.view.center.lon);
}

/** Structural check for documents coming from storage or the network. Returns a reason, or null when valid. */
export function invalidComposition(x: unknown): string | null {
  const c = x as Composition;
  if (!c || typeof c !== "object") return "not an object";
  if (c.v !== COMPOSITION_VERSION) return `unsupported version ${String(c.v)}`;
  if (c.mode !== "place" && c.mode !== "journey") return "bad mode";
  if (!c.view || !Number.isFinite(c.view.center?.lat) || !Number.isFinite(c.view.center?.lon) || !(c.view.span > 0)) return "bad view";
  if (!(c.style in STYLES)) return `unknown style ${String(c.style)}`;
  try {
    printSize(c.sizeId);
  } catch {
    return `unknown size ${String(c.sizeId)}`;
  }
  if (c.orientation !== "portrait" && c.orientation !== "landscape") return "bad orientation";
  if (!c.text || typeof c.text.title !== "string") return "bad text";
  if (c.mode === "journey" && !c.source?.journey?.lines?.length) return "journey without points";
  return null;
}
