/**
 * RoutePrint's server: geocoding and map data from OpenStreetMap (cached in FeltDB), saved compositions, and print
 * renders. The phone app composes and previews on the device with the same engine (shared/geo); the server is where
 * OpenStreetMap is called (one polite, cached client for every phone) and where full-resolution print files are made.
 *
 * Ordering is NOT here: it is provided by @feltdb/commerce (native/order/README.md). RoutePrint never owns fulfilment.
 */
import { feltkit, s } from "@feltdb/feltkit";

const MB = 1024 * 1024;

export const app = feltkit({
  name: "route-print",
  description: "RoutePrint: turn the places that matter into art, from OpenStreetMap data.",
  roles: {
    // Anyone using the app may search places and fetch map data (anonymous; rate-limited per caller below).
    member: ["artwork.*", "render.*", "files.read", "files.write"],
    // Operators: order events and reconciliation (the shared order service, feltkit/orders.ts).
    admin: ["configuration.*", "feltkit.operations.*", "artwork.*", "render.*", "files.*", "orders.*"],
  },
  auth: {
    accounts: { roles: ["member"] },
    session: { cookie: process.env.ALLOW_HTTP_SIGN_IN === "1" ? "insecure" : "auto" },
  },
  dev: {
    users: [
      { id: "ada", name: "Ada Lovelace", roles: ["member", "admin"] },
      { id: "sam", name: "Sam Rivera", roles: ["member"] },
    ],
  },
  // OpenStreetMap's public servers are public addresses: no allowlist entry is needed in production. Overpass answers
  // for dense cities run to tens of MB, so responses up to 200 MB and 3 minutes are allowed.
  egress: { maxResponseBytes: 200 * MB, timeoutMs: 180_000 },
  services: {
    // Print files (PNG up to ~60 MB for 18 × 24 in at 300 ppi in dense cities; SVG similar).
    files: { maxBytes: 120 * MB },
    configuration: true,
  },
});

/** Nominatim answers, by request (search text or point), kept 30 days (Nominatim's policy asks clients to cache). */
export const geocache = app.collection(
  "geocache",
  { key: s.string({ minLength: 1, maxLength: 400 }), json: s.string(), fetchedAt: s.number() },
  { unique: [["key"]], description: "Cached Nominatim responses (OpenStreetMap data, ODbL)." },
);

/** Overpass results for an area, packed (shared/geo/osm.ts packGeo) and split into chunks. */
export const osmcache = app.collection(
  "osmcache",
  {
    key: s.string(),
    query: s.string(),
    detail: s.enum(["low", "medium", "high"]),
    bbox: s.object({ south: s.number(), west: s.number(), north: s.number(), east: s.number() }),
    fetchedAt: s.number(),
    osmBase: s.optional(s.string()),
    chunks: s.integer({ minimum: 0 }),
    bytes: s.integer({ minimum: 0 }),
  },
  { unique: [["key"]], description: "Cached Overpass results (OpenStreetMap data, ODbL), by query hash." },
);

export const osmchunks = app.collection("osmchunks", { key: s.string(), index: s.integer({ minimum: 0 }), data: s.string() }, { unique: [["key", "index"]] });

/** A person's saved compositions (the full document, shared/geo/composition.ts). */
export const compositions = app.collection(
  "compositions",
  {
    owner: s.string(),
    clientId: s.string({ minLength: 1, maxLength: 64 }),
    title: s.string({ maxLength: 200 }),
    mode: s.enum(["place", "journey"]),
    doc: s.string(),
    updatedAt: s.number(),
  },
  { unique: [["owner", "clientId"]], indexes: [{ fields: ["owner"] }] },
);

/** Print files rendered for a composition (the bytes are in the files service). */
export const renders = app.collection(
  "renders",
  {
    owner: s.string(),
    compositionId: s.string(),
    fileId: s.string(),
    format: s.enum(["png", "svg"]),
    widthPx: s.integer(),
    heightPx: s.integer(),
    widthIn: s.number(),
    heightIn: s.number(),
    bytes: s.integer(),
    sha256: s.string(),
    quality: s.string(),
    createdAt: s.number(),
  },
  { indexes: [{ fields: ["owner"] }, { fields: ["compositionId"] }] },
);
