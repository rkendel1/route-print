/**
 * Ordering a map, end to end, on a real FeltDB (createTestApp), through the real HTTP path (FeltKit's ctx.fetch) to
 * stand-ins: Prodigi (the @appport/prodigi simulator, served over HTTP), Stripe and storage (@feltdb/commerce/testing),
 * OpenStreetMap (tests/osm-standin.ts). Stand-ins, not the vendors: the real sandbox run is in docs/ordering.md.
 *
 * What it proves: RoutePrint orders through the shared order service and the shared Prodigi provider; the print file
 * is the map re-laid out for the product ordered, at the vendor's exact print-area pixels, from OSM geometry the server
 * loads itself; one vendor order per order, even when the vendor's answer is lost; tracking reaches the customer.
 */
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { createTestApp, type TestApp } from "@feltdb/feltkit/testing";
import { ProdigiSimulator, serveSimulator, type ServedSimulator, type SimulatedProduct } from "@appport/prodigi/testing";
import { StorageStandIn, StripeStandIn, standInEnvironment, stopAll } from "@feltdb/commerce/testing";
import { api } from "../feltkit/_generated/api.js";
import { PRODUCTS } from "../shared/catalog.js";
import { startStandIn } from "./osm-standin.js";
import { CENTER, syntheticComposition } from "./fixtures.js";

/** Print areas at 30 ppi instead of 300 so renders stay fast; the frames' metric sizes as Prodigi's sandbox gives them. */
const PPI = 30;
const PRODUCTS_AT_PRODIGI: SimulatedProduct[] = PRODUCTS.map((p) => {
  const [w, h] = [p.size.widthIn, p.size.heightIn];
  const attrs = Object.fromEntries(Object.entries(p.source.attributes).map(([k, v]) => [k, [v, "other"]]));
  const combos = Object.keys(attrs).length ? [p.source.attributes, Object.fromEntries(Object.keys(attrs).map((k) => [k, "other"]))] : [{}];
  return {
    sku: p.source.sku,
    dimensions: { width: w, height: h, units: "in" as const },
    attributes: attrs,
    variants: combos.map((a) => ({ attributes: a, shipsTo: ["US", "CA", "GB"], area: [Math.round(w * PPI), Math.round(h * PPI)] as [number, number] })),
    cost: w * h * 0.08,
    fulfillmentCountry: "US",
  };
});

let osm: Awaited<ReturnType<typeof startStandIn>>;
let sim: ProdigiSimulator;
let prodigi: ServedSimulator;
let stripe: StripeStandIn;
let storage: StorageStandIn;
let t: TestApp;
const saved = { ...process.env };

before(async () => {
  osm = await startStandIn();
  sim = new ProdigiSimulator({ products: PRODUCTS_AT_PRODIGI });
  prodigi = await serveSimulator(sim);
  stripe = new StripeStandIn();
  storage = new StorageStandIn();
  await stripe.start();
  await storage.start();
  t = await createTestApp();
});

beforeEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, standInEnvironment(stripe, storage, "https://route-print.fly.dev/"), {
    PRODIGI_API_KEY: sim.apiKey,
    PRODIGI_ENV: "sandbox",
    PRODIGI_BASE_URL: prodigi.url,
    ROUTEPRINT_NOMINATIM_URL: osm.url,
    ROUTEPRINT_OVERPASS_URL: `${osm.url}/interpreter`,
    ROUTEPRINT_MAPDATA: "overpass",
  });
});

after(async () => {
  process.env = saved;
  await t.runtime.close?.();
  await prodigi.close();
  await osm.close();
  await stopAll(stripe, storage);
});

const composition = (over: Parameters<typeof syntheticComposition>[0] = {}) => syntheticComposition({ view: { center: CENTER, span: 2000 }, ...over });

/** The app's order flow: offer, start, upload the composition, checkout. */
async function order(variantId: string, c = composition()) {
  const offer = await t.action(api.orders.offer, { variantId, countryCode: "US", source: "map", width: 1000, height: 1000 });
  assert.equal(offer.available, true, offer.message);
  const started = await t.action(api.orders.start, { clientKey: `ck_${randomBytes(12).toString("hex")}`, variantId, countryCode: "US", source: "map", contentType: "application/json", acknowledgeLowQuality: false });
  const put = await fetch(started.uploadUrl, { method: "PUT", headers: started.uploadHeaders, body: JSON.stringify(c) });
  assert.equal(put.status, 200);
  const co = await t.action(api.orders.checkout, { orderId: started.orderId, token: started.token });
  return { ...started, checkoutUrl: co.checkoutUrl, total: co.total, offer };
}

const sessionOf = (url: string) => [...stripe.sessions.values()].find((s) => s.url === url)!;
const vendorOrders = (orderId: string) => [...sim.orders.values()].filter((o) => o.merchantReference === orderId);

async function printFile(orderId: string) {
  const [o] = vendorOrders(orderId);
  const item = (o!.request.items as Array<{ sku: string; attributes: Record<string, string>; assets: Array<{ url: string; md5Hash?: string }> }>)[0]!;
  const res = await fetch(item.assets[0]!.url);
  assert.equal(res.status, 200, "the vendor can download the print file");
  const bytes = Buffer.from(await res.arrayBuffer());
  return { item, bytes, png: PNG.sync.read(bytes), metadata: o!.request.metadata as Record<string, string> | undefined };
}

test("the catalog lists RoutePrint's products and says ordering is open", async () => {
  const cat = await t.query(api.orders.catalog, {});
  assert.equal(cat.open, true);
  assert.equal(cat.test, true);
  assert.deepEqual(cat.products.map((p) => p.kind).filter((k, i, a) => a.indexOf(k) === i), ["fine-art", "poster", "canvas", "framed"]);
  assert.equal(cat.products.length, 10);
  delete process.env.STRIPE_SECRET_KEY;
  assert.equal((await t.query(api.orders.catalog, {})).open, false);
});

test("a map ordered, paid, made and shipped: one vendor order, the map at the print area's pixels, tracking", async () => {
  const o = await order("fineart-11x14");
  assert.match(o.total, /^\$\d+\.\d\d$/);
  stripe.pay(sessionOf(o.checkoutUrl).id);
  const submitted = await t.action(api.orders.refresh, { orderId: o.orderId, token: o.token });
  assert.equal(submitted.state, "submitted");
  assert.equal(submitted.product, "Fine art print, 11 × 14 in");
  assert.equal(vendorOrders(o.orderId).length, 1);

  const file = await printFile(o.orderId);
  assert.equal(file.item.sku, "GLOBAL-FAP-11X14");
  assert.deepEqual([file.png.width, file.png.height], [330, 420], "exactly the vendor's print area");
  assert.equal(file.item.assets[0]!.md5Hash, createHash("md5").update(file.bytes).digest("hex"));
  assert.equal(file.metadata?.source, "routeprint");
  // Not a blank page: the map's streets are drawn (more than one colour in the file).
  const colours = new Set<number>();
  for (let i = 0; i < file.png.data.length; i += 4 * 97) colours.add(file.png.data.readUInt32BE(i));
  assert.ok(colours.size > 2, `only ${colours.size} colours`);
  // The map was drawn from OSM geometry the server fetched itself.
  assert.ok(osm.seen.some((s) => s.method === "POST"), "Overpass (stand-in) was asked");

  const [vendor] = vendorOrders(o.orderId);
  sim.advance(vendor!.id, "shipped");
  const shipped = await t.action(api.orders.refresh, { orderId: o.orderId, token: o.token });
  assert.equal(shipped.state, "shipped");
  assert.ok(shipped.shipments[0]?.trackingUrl?.startsWith("https://"));
});

test("a landscape map on canvas, and a metric frame: re-laid out for the product, never cropped", async () => {
  const wide = await order("canvas-16x20", composition({ orientation: "landscape" }));
  stripe.pay(sessionOf(wide.checkoutUrl).id);
  assert.equal((await t.action(api.orders.refresh, { orderId: wide.orderId, token: wide.token })).state, "submitted");
  const canvas = await printFile(wide.orderId);
  assert.deepEqual([canvas.png.width, canvas.png.height], [600, 480], "the 16 × 20 in area, turned to the map's landscape");
  assert.deepEqual(canvas.item.attributes, { wrap: "MirrorWrap" });

  const framed = await order("framed-30x40cm");
  stripe.pay(sessionOf(framed.checkoutUrl).id);
  await t.action(api.orders.refresh, { orderId: framed.orderId, token: framed.token });
  const frame = await printFile(framed.orderId);
  assert.equal(frame.item.sku, "GLOBAL-CFP-12X16");
  assert.deepEqual([frame.png.width, frame.png.height], [354, 472]);
});

test("a damaged artwork file is refused before payment; nothing is charged or sent", async () => {
  const sessions = stripe.sessions.size;
  const started = await t.action(api.orders.start, { clientKey: `ck_${randomBytes(12).toString("hex")}`, variantId: "poster-18x24", countryCode: "US", source: "map", contentType: "application/json", acknowledgeLowQuality: false });
  await fetch(started.uploadUrl, { method: "PUT", headers: started.uploadHeaders, body: JSON.stringify({ v: 99, nonsense: true }) });
  await assert.rejects(t.action(api.orders.checkout, { orderId: started.orderId, token: started.token }), /couldn't prepare your picture: the artwork is not valid/);
  assert.equal(stripe.sessions.size, sessions);
  assert.equal(vendorOrders(started.orderId).length, 0);
  await assert.rejects(t.action(api.orders.start, { clientKey: `ck_${randomBytes(12).toString("hex")}`, variantId: "poster-18x24", countryCode: "US", source: "map", contentType: "image/png" as never, acknowledgeLowQuality: false }));
});

test("the vendor creates the order but its answer is lost: settled by lookup, never a second vendor order", async () => {
  const o = await order("poster-11x14");
  stripe.pay(sessionOf(o.checkoutUrl).id);
  sim.fail({ kind: "lost-after-effect", match: /^POST \/v4\.0\/orders$/ });
  const first = await t.action(api.orders.refresh, { orderId: o.orderId, token: o.token });
  assert.equal(first.state, "submitted", "found at the vendor by its merchant reference in the same pass");
  assert.equal(vendorOrders(o.orderId).length, 1);
});

test("each order belongs to RoutePrint, its tenant and its customer; a wrong token reads nothing", async () => {
  // A product whose vendor cost would leave less than the margin floor is offered as unavailable (simulated cost
  // $34.56 for an 18 × 24 in poster retailing at $34).
  const losing = await t.action(api.orders.offer, { variantId: "poster-18x24", countryCode: "US", source: "map", width: 1000, height: 1000 });
  assert.equal(losing.available, false);
  const o = await order("fineart-12x16");
  const r = await t.runtime.call("orders:record", { orderId: o.orderId }, { principal: null, via: "test" as never, internal: true });
  assert.ok(r.ok, JSON.stringify(r));
  const rec = r.value as { applicationId: string; tenantId: string; customerId: string; paymentIntent?: string };
  assert.deepEqual([rec.applicationId, rec.tenantId, rec.customerId], ["routeprint", "routeprint", "guest"]);
  await assert.rejects(t.action(api.orders.refresh, { orderId: o.orderId, token: randomBytes(32).toString("base64url") }), /no such order/);
  await assert.rejects(t.action(api.orders.reconcile, {}), /./, "customers can't run operator functions");
  await assert.rejects(t.as("sam").action(api.orders.reconcile, {}), /./);
  assert.equal(typeof (await t.as("ada").action(api.orders.reconcile, {}))[o.orderId], "string");
});

test("RoutePrint contains no vendor or payment integration: no Prodigi or Stripe endpoint, header or key in its code", () => {
  const roots = ["feltkit", "shared", "native", "src"].filter((d) => { try { return statSync(d).isDirectory(); } catch { return false; } });
  const files: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== "_generated") walk(p); } else if (/\.(ts|tsx|mts)$/.test(n)) files.push(p); } };
  roots.forEach(walk);
  const offenders = files.filter((f) => /api(\.sandbox)?\.prodigi\.com|api\.stripe\.com|X-API-Key|checkout\/sessions|sk_(test|live)_/i.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
});
