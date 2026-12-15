/** Where OpenStreetMap is reached. Tests point these at local stand-ins; production uses the public servers. */
export const osmEndpoints = () => ({
  nominatimUrl: process.env.ROUTEPRINT_NOMINATIM_URL || undefined,
  overpassUrl: process.env.ROUTEPRINT_OVERPASS_URL || undefined,
});
export const DAY = 24 * 3600_000;
export const GEOCODE_TTL = 30 * DAY;
export const OVERPASS_TTL = 30 * DAY;
export const CHUNK = 512 * 1024;
/**
 * Where map geometry comes from. "overture" (default): OSM-derived Overture Maps GeoParquet, a pinned release read from
 * public cloud storage (shared/mapdata/overture.ts). "overpass": an Overpass API server (ROUTEPRINT_OVERPASS_URL;
 * the public one by default, which is not for commercial volume). Place search and reverse geocoding use Nominatim
 * either way (ROUTEPRINT_NOMINATIM_URL).
 */
export const mapDataSource = (): "overture" | "overpass" => (process.env.ROUTEPRINT_MAPDATA === "overpass" ? "overpass" : "overture");
