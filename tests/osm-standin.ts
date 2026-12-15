/**
 * A local stand-in for Nominatim and Overpass, for server tests (no network). It answers with fixed, hand-written
 * responses in the real services' formats and records each request (path, User-Agent, time).
 */
import { createServer, type Server } from "node:http";

export interface Seen {
  path: string;
  method: string;
  userAgent: string;
  at: number;
  body: string;
}

const PLACES = [
  {
    place_id: 1,
    licence: "Data © OpenStreetMap contributors, ODbL 1.0. http://osm.org/copyright",
    osm_type: "relation",
    osm_id: 9999001,
    lat: "40.0000000",
    lon: "-74.0000000",
    category: "place",
    type: "town",
    display_name: "Testville, Test County, Nowhere",
    boundingbox: ["39.9900000", "40.0100000", "-74.0100000", "-73.9900000"],
    address: { town: "Testville", country: "Nowhere", country_code: "xx" },
  },
];

export const OVERPASS = {
  version: 0.6,
  osm3s: { timestamp_osm_base: "2026-12-14T00:00:00Z" },
  elements: [
    { type: "way", id: 11, tags: { highway: "primary", name: "Main Street" }, geometry: [{ lat: 39.995, lon: -74.01 }, { lat: 40.005, lon: -73.99 }] },
    { type: "way", id: 12, tags: { highway: "residential", name: "Elm Street" }, geometry: [{ lat: 40.0, lon: -74.01 }, { lat: 40.0, lon: -73.99 }] },
    { type: "way", id: 13, tags: { leisure: "park", name: "Green" }, geometry: [{ lat: 39.996, lon: -74.004 }, { lat: 39.996, lon: -74.0 }, { lat: 39.999, lon: -74.0 }, { lat: 39.996, lon: -74.004 }] },
    { type: "way", id: 14, tags: { natural: "coastline" }, geometry: [{ lat: 39.9, lon: -73.995 }, { lat: 40.1, lon: -73.995 }] },
  ],
};

export async function startStandIn(): Promise<{ url: string; seen: Seen[]; server: Server; close(): Promise<void> }> {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const url = new URL(req.url!, "http://x");
      seen.push({ path: url.pathname + url.search, method: req.method!, userAgent: String(req.headers["user-agent"] ?? ""), at: Date.now(), body });
      res.setHeader("content-type", "application/json");
      if (url.pathname === "/search") return res.end(JSON.stringify(url.searchParams.get("q")?.includes("nothing") ? [] : PLACES));
      if (url.pathname === "/reverse") return res.end(JSON.stringify(PLACES[0]));
      if (url.pathname === "/interpreter" && req.method === "POST") return res.end(JSON.stringify(OVERPASS));
      res.statusCode = 404;
      res.end("{}");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}`, seen, server, close: () => new Promise((r) => server.close(() => r())) };
}
