/// <reference types="node" />
/**
 * Places and map data from OpenStreetMap, for the app. Every call to OpenStreetMap goes through here, so one cache and
 * one rate limit serve every phone (see shared/osm/client.ts for the usage policies followed).
 */
import { createHash } from "node:crypto";
import { fail, s } from "@feltdb/feltkit";
import { app, geocache, osmcache, osmchunks } from "./app.js";
import { api } from "./_generated/api.js";
import { CHUNK, GEOCODE_TTL, mapDataSource, osmEndpoints, OVERPASS_TTL } from "./_env.js";
import { overtureArea, overtureQuery } from "../shared/mapdata/overture.js";
import { overtureIndex } from "./mapdata.js";
import { OsmClient, OsmError, reverseKey, searchKey } from "../shared/osm/client.js";
import { geoFromOverpass, MAX_SPAN_M, overpassQuery, packGeo, type PackedGeo } from "../shared/geo/osm.js";
import { roundBox, type BBox } from "../shared/geo/bbox.js";
import { haversine } from "../shared/geo/mercator.js";
import type { PlaceRef } from "../shared/geo/composition.js";

export type ActionCtx = Parameters<Parameters<typeof app.action>[0]["handler"]>[0];

const client = (ctx: ActionCtx) => new OsmClient((url, init) => ctx.fetch(url, init as never), osmEndpoints());

function osmFail(e: unknown): never {
  if (e instanceof OsmError) {
    if (e.code === "rate_limited") fail("RATE_LIMITED", e.message);
    if (e.code === "too_large") fail("FAILED_PRECONDITION", e.message, { reason: "too_large" });
    fail("UNAVAILABLE", e.message, { reason: e.code });
  }
  throw e;
}

const BBoxArg = s.object({ south: s.number({ minimum: -90, maximum: 90 }), west: s.number({ minimum: -180, maximum: 180 }), north: s.number({ minimum: -90, maximum: 90 }), east: s.number({ minimum: -180, maximum: 180 }) });

// ---------------------------------------------------------------- cache (internal)

export const cachedGeocode = app.query({
  access: "public",
  visibility: "internal",
  args: { key: s.string() },
  handler: async (ctx, { key }) => (await ctx.db.find(geocache, { key }))[0] ?? null,
});

export const putGeocode = app.mutation({
  access: "public",
  visibility: "internal",
  args: { key: s.string(), json: s.string(), fetchedAt: s.number() },
  handler: async (ctx, a) => {
    const old = (await ctx.db.find(geocache, { key: a.key }))[0];
    if (old) await ctx.db.patch(geocache, old.id, { json: a.json, fetchedAt: a.fetchedAt });
    else await ctx.db.insert(geocache, a);
  },
});

export const cachedArea = app.query({
  access: "public",
  visibility: "internal",
  args: { key: s.string() },
  handler: async (ctx, { key }) => {
    const head = (await ctx.db.find(osmcache, { key }))[0];
    if (!head) return null;
    const parts = await ctx.db.find(osmchunks, { key }, { orderBy: [{ field: "index", direction: "asc" }] });
    if (parts.length !== head.chunks) return null;
    return { fetchedAt: head.fetchedAt, packed: parts.map((p) => p.data).join("") };
  },
});

export const putChunk = app.mutation({
  access: "public",
  visibility: "internal",
  args: { key: s.string(), index: s.integer({ minimum: 0 }), data: s.string() },
  handler: async (ctx, a) => {
    const old = (await ctx.db.find(osmchunks, { key: a.key, index: a.index }))[0];
    if (old) await ctx.db.patch(osmchunks, old.id, { data: a.data });
    else await ctx.db.insert(osmchunks, a);
  },
});

/** Written last: an entry whose chunk count does not match is ignored (a fetch interrupted while caching). */
export const putArea = app.mutation({
  access: "public",
  visibility: "internal",
  args: { key: s.string(), query: s.string(), detail: s.enum(["low", "medium", "high"]), bbox: BBoxArg, fetchedAt: s.number(), osmBase: s.optional(s.string()), chunks: s.integer({ minimum: 0 }), bytes: s.integer({ minimum: 0 }) },
  handler: async (ctx, a) => {
    const old = (await ctx.db.find(osmcache, { key: a.key }))[0];
    const extra = await ctx.db.find(osmchunks, { key: a.key });
    for (const c of extra) if (c.index >= a.chunks) await ctx.db.delete(osmchunks, c.id);
    if (old) await ctx.db.patch(osmcache, old.id, a);
    else await ctx.db.insert(osmcache, a);
  },
});

// ---------------------------------------------------------------- public actions

async function geocodeCached<T>(ctx: ActionCtx, key: string, fetchIt: () => Promise<T>): Promise<{ value: T; cached: boolean; fetchedAt: number }> {
  const hit = await ctx.runQuery(api.geo.cachedGeocode, { key });
  if (hit && Date.now() - hit.fetchedAt < GEOCODE_TTL) return { value: JSON.parse(hit.json) as T, cached: true, fetchedAt: hit.fetchedAt };
  let value: T;
  try {
    value = await fetchIt();
  } catch (e) {
    osmFail(e);
  }
  const fetchedAt = Date.now();
  await ctx.runMutation(api.geo.putGeocode, { key, json: JSON.stringify(value), fetchedAt });
  return { value, cached: false, fetchedAt };
}

/** Find places: a city, a neighbourhood, a landmark or an address. */
export const search = app.action({
  access: "public",
  quota: [{ per: "principal", limit: 30, windowMs: 60_000 }, { per: "function", limit: 120, windowMs: 60_000 }],
  args: { q: s.string({ minLength: 2, maxLength: 200 }), language: s.optional(s.string({ pattern: "^[a-z]{2}(-[A-Z]{2})?$" })) },
  handler: async (ctx, { q, language = "en" }) => {
    const { value, cached, fetchedAt } = await geocodeCached<PlaceRef[]>(ctx, searchKey(q, 8, language), () => client(ctx).search(q, { limit: 8, language }));
    return { places: value, cached, fetchedAt: new Date(fetchedAt).toISOString(), attribution: "Data © OpenStreetMap contributors, ODbL 1.0" };
  },
});

/** What is here: the place at a point (used when the person moves the map, and for a journey's start and end). */
export const reverse = app.action({
  access: "public",
  quota: [{ per: "principal", limit: 30, windowMs: 60_000 }, { per: "function", limit: 120, windowMs: 60_000 }],
  args: { lat: s.number({ minimum: -90, maximum: 90 }), lon: s.number({ minimum: -180, maximum: 180 }), zoom: s.optional(s.integer({ minimum: 3, maximum: 18 })), language: s.optional(s.string({ pattern: "^[a-z]{2}(-[A-Z]{2})?$" })) },
  handler: async (ctx, { lat, lon, zoom = 14, language = "en" }) => {
    const { value, cached, fetchedAt } = await geocodeCached<PlaceRef | null>(ctx, reverseKey(lat, lon, zoom, language), () => client(ctx).reverse(lat, lon, { zoom, language }));
    return { place: value, cached, fetchedAt: new Date(fetchedAt).toISOString() };
  },
});

export const areaKey = (query: string) => createHash("sha256").update(query).digest("hex");

/** The ground size of a box's longer side, metres. */
export function groundSize(b: BBox): number {
  const midLat = (b.south + b.north) / 2;
  return Math.max(haversine({ lat: midLat, lon: b.west }, { lat: midLat, lon: b.east }), haversine({ lat: b.south, lon: b.west }, { lat: b.north, lon: b.west }));
}

/** Fetch (or read from cache) the map data for a box, at a detail level. Returns packed geometry. */
export async function loadArea(ctx: ActionCtx, bboxIn: BBox, detail: "low" | "medium" | "high"): Promise<{ geo: PackedGeo; cached: boolean }> {
  const bbox = roundBox(bboxIn);
  if (!(bbox.north > bbox.south && bbox.east > bbox.west)) fail("INVALID_ARGUMENT", "The area is empty.");
  const size = groundSize(bbox);
  if (size > MAX_SPAN_M[detail] * 1.6) fail("FAILED_PRECONDITION", `This area is too large for ${detail} detail (${Math.round(size / 1000)} km across). Zoom in or choose less detail.`, { reason: "area_too_large", maxSpanM: MAX_SPAN_M[detail] });
  const source = mapDataSource();
  const index = source === "overture" ? await overtureIndex() : null;
  const query = index ? overtureQuery(index.release, bbox, detail) : overpassQuery(bbox, detail);
  const key = areaKey(query);
  const hit = await ctx.runQuery(api.geo.cachedArea, { key });
  // An Overture release never changes, so its data never goes stale; Overpass data does.
  if (hit && (index || Date.now() - hit.fetchedAt < OVERPASS_TTL)) return { geo: JSON.parse(hit.packed) as PackedGeo, cached: true };
  let geo;
  try {
    geo = index
      ? await overtureArea(index, bbox, detail, (url, init) => ctx.fetch(url, init as never) as Promise<Response>)
      : geoFromOverpass(await client(ctx).overpass(query), { bbox, detail, fetchedAt: new Date().toISOString(), query });
  } catch (e) {
    if (index && !(e instanceof OsmError)) {
      console.error(`[geo] map data could not be read: ${e instanceof Error ? e.message : "unknown error"}`);
      fail("UNAVAILABLE", "Map data could not be reached. Please try again.", { reason: "unreachable" });
    }
    osmFail(e);
  }
  const fetchedAt = Date.now();
  const packed = packGeo(geo);
  const text = JSON.stringify(packed);
  const chunks = Math.ceil(text.length / CHUNK);
  for (let i = 0; i < chunks; i++) await ctx.runMutation(api.geo.putChunk, { key, index: i, data: text.slice(i * CHUNK, (i + 1) * CHUNK) });
  await ctx.runMutation(api.geo.putArea, { key, query, detail, bbox, fetchedAt, ...(packed.osmBase ? { osmBase: packed.osmBase } : {}), chunks, bytes: text.length });
  return { geo: packed, cached: false };
}

/** Streets, water, parks, rail and coastline for an area, as packed geometry for the shared renderer. */
export const features = app.action({
  access: "public",
  quota: [{ per: "principal", limit: 12, windowMs: 60_000 }, { per: "function", limit: 60, windowMs: 60_000 }],
  args: { bbox: BBoxArg, detail: s.enum(["low", "medium", "high"]) },
  handler: async (ctx, { bbox, detail }) => {
    const { geo, cached } = await loadArea(ctx, bbox, detail);
    return { geo: JSON.stringify(geo), cached };
  },
});
