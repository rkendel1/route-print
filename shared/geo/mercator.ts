/**
 * Web Mercator (EPSG:3857) and great-circle distance. Pure functions, no state.
 *
 * Mercator x/y here are metres on the spherical projection (radius 6378137 m), with y pointing NORTH (as in GIS).
 * Screen/print coordinates (y pointing down) are made from these by the composer, never here.
 */
export const EARTH_RADIUS_MERCATOR = 6378137;
/** Mean Earth radius (IUGG), used for haversine distances. */
export const EARTH_RADIUS_MEAN = 6371008.8;
/** Web Mercator is undefined at the poles; tiles stop here. */
export const MAX_LAT = 85.05112877980659;
/** Width of the whole world in Mercator metres. */
export const WORLD_WIDTH = 2 * Math.PI * EARTH_RADIUS_MERCATOR;

const RAD = Math.PI / 180;

export interface LatLon {
  lat: number;
  lon: number;
}

export const clampLat = (lat: number): number => Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));

export function mercX(lon: number): number {
  return EARTH_RADIUS_MERCATOR * lon * RAD;
}

export function mercY(lat: number): number {
  const phi = clampLat(lat) * RAD;
  return EARTH_RADIUS_MERCATOR * Math.log(Math.tan(Math.PI / 4 + phi / 2));
}

export function lonFromX(x: number): number {
  return x / EARTH_RADIUS_MERCATOR / RAD;
}

export function latFromY(y: number): number {
  return (2 * Math.atan(Math.exp(y / EARTH_RADIUS_MERCATOR)) - Math.PI / 2) / RAD;
}

export function project(p: LatLon): { x: number; y: number } {
  return { x: mercX(p.lon), y: mercY(p.lat) };
}

export function unproject(x: number, y: number): LatLon {
  return { lat: latFromY(y), lon: lonFromX(x) };
}

/** Ground metres per Mercator metre at a latitude (the projection stretches by 1/cos(lat)). */
export function groundScale(lat: number): number {
  return Math.cos(clampLat(lat) * RAD);
}

/** Great-circle distance in metres (haversine, mean Earth radius). */
export function haversine(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MEAN * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Continuous "web map zoom" for a frame `span` Mercator metres wide, relative to a 256 px world: span = WORLD_WIDTH / 2^zoom. */
export const zoomForSpan = (span: number): number => Math.log2(WORLD_WIDTH / span);
export const spanForZoom = (zoom: number): number => WORLD_WIDTH / 2 ** zoom;
