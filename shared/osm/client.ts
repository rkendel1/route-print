/**
 * Talking to OpenStreetMap's public services, politely. Used by the server (with FeltKit's egress-checked ctx.fetch)
 * and by the real-data evidence script (with Node's fetch through a proxy). Never from the phone directly.
 *
 * Nominatim usage policy (https://operations.osmfoundation.org/policies/nominatim/): an identifying User-Agent, at
 * most 1 request per second, results cached, no bulk/systematic queries, no client-side autocomplete. This client
 * serialises Nominatim requests per process with a 1.1 s spacing and never retries automatically. Overpass
 * (https://dev.overpass-api.de/overpass-doc/en/preface/commons.html): one request at a time per process, 429/504
 * reported to the caller (no hammering). Caching is the caller's job (FeltDB on the server).
 */
import type { BBox } from "../geo/bbox.js";
import type { PlaceRef } from "../geo/composition.js";
import type { OverpassJson } from "../geo/osm.js";

export const USER_AGENT = "RoutePrint/0.1 (+https://github.com/rkendel1/route-print)";
export const NOMINATIM_URL = "https://nominatim.openstreetmap.org";
export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
export const NOMINATIM_SPACING_MS = 1100;

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; maxResponseBytes?: number; timeoutMs?: number; signal?: AbortSignal }) => Promise<Response>;

export class OsmError extends Error {
  constructor(message: string, readonly code: "rate_limited" | "upstream" | "timeout" | "bad_response" | "too_large", readonly status?: number) {
    super(message);
    this.name = "OsmError";
  }
}

// Per-process queues: shared by every client instance, so concurrent requests still respect the limits.
let nominatimChain: Promise<unknown> = Promise.resolve();
let nominatimLast = 0;
let overpassChain: Promise<unknown> = Promise.resolve();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function queue<T>(which: "nominatim" | "overpass", run: () => Promise<T>): Promise<T> {
  const prev = which === "nominatim" ? nominatimChain : overpassChain;
  const next = prev.catch(() => {}).then(async () => {
    if (which === "nominatim") {
      const wait = nominatimLast + NOMINATIM_SPACING_MS - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        return await run();
      } finally {
        nominatimLast = Date.now();
      }
    }
    return run();
  });
  if (which === "nominatim") nominatimChain = next;
  else overpassChain = next;
  return next;
}

interface NominatimPlace {
  osm_type?: string;
  osm_id?: number;
  display_name?: string;
  lat?: string;
  lon?: string;
  boundingbox?: [string, string, string, string];
  category?: string;
  class?: string;
  type?: string;
  address?: { country?: string; country_code?: string };
}

export function placeFromNominatim(p: NominatimPlace): PlaceRef | null {
  const lat = Number(p.lat), lon = Number(p.lon);
  if (!p.osm_type || !p.osm_id || !Number.isFinite(lat) || !Number.isFinite(lon) || !["node", "way", "relation"].includes(p.osm_type)) return null;
  const bb = p.boundingbox?.map(Number);
  return {
    osmType: p.osm_type as PlaceRef["osmType"],
    osmId: p.osm_id,
    displayName: p.display_name ?? "",
    lat,
    lon,
    ...(bb && bb.every(Number.isFinite) ? { bbox: { south: bb[0]!, north: bb[1]!, west: bb[2]!, east: bb[3]! } } : {}),
    ...(p.category ?? p.class ? { category: p.category ?? p.class } : {}),
    ...(p.type ? { type: p.type } : {}),
    ...(p.address?.country ? { country: p.address.country } : {}),
    ...(p.address?.country_code ? { countryCode: p.address.country_code.toUpperCase() } : {}),
  };
}

export class OsmClient {
  readonly nominatimUrl: string;
  readonly overpassUrl: string;
  constructor(private readonly fetch: FetchLike, opts: { nominatimUrl?: string; overpassUrl?: string } = {}) {
    this.nominatimUrl = (opts.nominatimUrl ?? NOMINATIM_URL).replace(/\/$/, "");
    this.overpassUrl = opts.overpassUrl ?? OVERPASS_URL;
  }

  private async json(url: string, init: Parameters<FetchLike>[1]): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetch(url, { ...init, headers: { "user-agent": USER_AGENT, accept: "application/json", ...init?.headers } });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/too large|PAYLOAD_TOO_LARGE/i.test(msg)) throw new OsmError("The map data for this area is too large to fetch. Zoom in or choose less detail.", "too_large");
      if (/timeout|timed out|abort/i.test(msg)) throw new OsmError("OpenStreetMap took too long to answer.", "timeout");
      throw new OsmError(`OpenStreetMap could not be reached: ${msg}`, "upstream");
    }
    if (res.status === 429) throw new OsmError("OpenStreetMap asked us to slow down. Try again in a minute.", "rate_limited", 429);
    if (res.status === 504) throw new OsmError("OpenStreetMap's server is busy (timeout). Try again shortly.", "timeout", 504);
    if (!res.ok) throw new OsmError(`OpenStreetMap answered ${res.status}.`, "upstream", res.status);
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new OsmError("OpenStreetMap sent something that is not JSON.", "bad_response", res.status);
    }
  }

  /** Forward geocoding: places matching `q`. */
  search(q: string, opts: { limit?: number; language?: string } = {}): Promise<PlaceRef[]> {
    const url = `${this.nominatimUrl}/search?${new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: String(opts.limit ?? 8), "accept-language": opts.language ?? "en" })}`;
    return queue("nominatim", async () => ((await this.json(url, { timeoutMs: 15_000 })) as NominatimPlace[]).map(placeFromNominatim).filter((p): p is PlaceRef => p !== null));
  }

  /** Reverse geocoding: the place at a point (`zoom` 3 = country … 18 = building). */
  reverse(lat: number, lon: number, opts: { zoom?: number; language?: string } = {}): Promise<PlaceRef | null> {
    const url = `${this.nominatimUrl}/reverse?${new URLSearchParams({ lat: lat.toFixed(6), lon: lon.toFixed(6), zoom: String(opts.zoom ?? 14), format: "jsonv2", addressdetails: "1", "accept-language": opts.language ?? "en" })}`;
    return queue("nominatim", async () => {
      const r = (await this.json(url, { timeoutMs: 15_000 })) as NominatimPlace & { error?: string };
      return r.error ? null : placeFromNominatim(r);
    });
  }

  /** Run an Overpass QL query (POST, form-encoded, as Overpass expects). */
  overpass(query: string, opts: { maxResponseBytes?: number; timeoutMs?: number } = {}): Promise<OverpassJson> {
    return queue("overpass", async () => {
      const json = (await this.json(this.overpassUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: new URLSearchParams({ data: query }).toString(),
        maxResponseBytes: opts.maxResponseBytes ?? 200 * 1024 * 1024,
        timeoutMs: opts.timeoutMs ?? 180_000,
      })) as OverpassJson;
      if (!json || !Array.isArray(json.elements)) throw new OsmError("Overpass answered without elements.", "bad_response");
      if (json.remark && /runtime error|out of memory|timed out/i.test(json.remark)) throw new OsmError(`Overpass could not finish: ${json.remark}`, json.remark.includes("timed out") ? "timeout" : "too_large");
      return json;
    });
  }
}

/** A cache key for a geocoding request. */
export const searchKey = (q: string, limit: number, language: string) => `search:${language}:${limit}:${q.trim().toLowerCase().replace(/\s+/g, " ")}`;
export const reverseKey = (lat: number, lon: number, zoom: number, language: string) => `reverse:${language}:${zoom}:${lat.toFixed(5)},${lon.toFixed(5)}`;
export type { BBox };
