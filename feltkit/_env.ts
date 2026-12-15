/** Where OpenStreetMap is reached. Tests point these at local stand-ins; production uses the public servers. */
export const osmEndpoints = () => ({
  nominatimUrl: process.env.ROUTEPRINT_NOMINATIM_URL || undefined,
  overpassUrl: process.env.ROUTEPRINT_OVERPASS_URL || undefined,
});
export const DAY = 24 * 3600_000;
export const GEOCODE_TTL = 30 * DAY;
export const OVERPASS_TTL = 30 * DAY;
export const CHUNK = 512 * 1024;
