/**
 * RoutePrint's products against Prodigi's real sandbox, through the same path the server uses (@appport/prodigi's
 * localInvoker behind @feltdb/commerce's appportFulfillment). Read-only unless --order: product details and quotes
 * for every product and country; checks that each print area has the page shape RoutePrint lays out (the renderer
 * refuses more than 1 % difference); the margin at RoutePrint's retail.
 *
 * --order: creates one sandbox order per product kind (asset: --asset <public https URL of a PNG>), replays it
 * (idempotency), finds it, cancels it. Sandbox orders are never made or shipped.
 *
 *   PRODIGI_API_KEY=… node --import tsx scripts/prodigi-sandbox.mts [--order --asset https://…]
 * Writes docs/evidence/prodigi-sandbox.json.
 */
import { writeFileSync } from "node:fs";
import { appportFulfillment, chooseShipping, price, money, formatMoney, type CapabilityInvoker } from "@feltdb/commerce";
import { localInvoker, PRODIGI_EVIDENCE } from "@appport/prodigi";
import { PRODUCTS, SELL_TO, productTitle } from "../shared/catalog.js";
import { pageInches } from "../shared/geo/print.js";

const apiKey = process.env.PRODIGI_API_KEY;
if (!apiKey) throw new Error("PRODIGI_API_KEY is not set");
const ordering = process.argv.includes("--order");
const asset = process.argv[process.argv.indexOf("--asset") + 1];
if (ordering && !asset?.startsWith("https://")) throw new Error("--order needs --asset https://…");

const calls: Array<{ capability: string; ms: number; ok: boolean }> = [];
const http = async (r: { url: string; method?: string; headers?: Record<string, string>; body?: unknown; signal?: AbortSignal }) => {
  const res = await fetch(r.url, { method: r.method ?? "GET", headers: r.headers, body: r.body as string | undefined, signal: r.signal });
  const text = await res.text();
  return { status: res.status, ok: res.ok, headers: { get: (n: string) => res.headers.get(n) }, text: async () => text, json: async () => JSON.parse(text) };
};
let current = "";
const inner = await localInvoker({ apiKey, fetch: http, applicationId: "routeprint", config: { environment: "sandbox" } });
const invoke: CapabilityInvoker = async (capability, input, options) => {
  const t0 = performance.now();
  current = capability;
  try {
    const r = await (inner as CapabilityInvoker)(capability, input, options);
    calls.push({ capability, ms: Math.round(performance.now() - t0), ok: true });
    return r;
  } catch (e) {
    calls.push({ capability, ms: Math.round(performance.now() - t0), ok: false });
    throw e;
  }
};
const prodigi = appportFulfillment({ name: "prodigi", invoke, capabilities: PRODIGI_EVIDENCE, metadata: { source: "routeprint" } });

const results: unknown[] = [];
for (const p of PRODUCTS) {
  const d = await prodigi.productDetails(p.source.sku, p.source.attributes);
  const area = d.printAreas?.find((a) => a.name === "default");
  const portrait = pageInches(p.size, "portrait");
  const areaAspect = area ? Math.min(area.width, area.height) / Math.max(area.width, area.height) : NaN;
  const pageAspect = portrait.widthIn / portrait.heightIn;
  const aspectDiff = Math.abs(areaAspect - pageAspect) / pageAspect;
  const quotes: Record<string, unknown> = {};
  for (const c of SELL_TO) {
    if (d.shipsTo.length && !d.shipsTo.includes(c.code)) {
      quotes[c.code] = "does not ship";
      continue;
    }
    try {
      const q = chooseShipping(await prodigi.quote({ sku: p.source.sku, copies: 1, attributes: p.source.attributes }, c.code, "USD"), c.code);
      if (!q) {
        quotes[c.code] = "no method";
        continue;
      }
      const b = price(money(p.retailUsd, "USD"), q, { shippingRoundTo: 50, feePercent: 2.9, feeFixed: 30, minMargin: 300 });
      quotes[c.code] = { method: q.shippingMethod, vendor: formatMoney(b.vendorCost), customer: formatMoney(b.subtotal), grossMargin: formatMoney(b.grossMargin), sellable: b.sellable, from: q.fulfillmentCountry };
    } catch (e) {
      quotes[c.code] = `error: ${(e as Error).message}`;
    }
  }
  const row = { product: p.id, title: productTitle(p), sku: p.source.sku, attributes: p.source.attributes, sizeIn: [d.widthIn, d.heightIn], printArea: area ? [area.width, area.height] : null, pageIn: [portrait.widthIn, portrait.heightIn], aspectDiffPct: Math.round(aspectDiff * 10000) / 100, renderable: aspectDiff <= 0.01, quotes };
  results.push(row);
  console.log(`${p.id.padEnd(16)} ${p.source.sku.padEnd(18)} area ${area ? `${area.width}×${area.height}` : "none"}  aspect Δ ${row.aspectDiffPct}%  ${row.renderable ? "OK" : "MISMATCH"}  US: ${JSON.stringify(quotes.US)}`);
}

const orders: unknown[] = [];
if (ordering) {
  const kinds = new Map<string, (typeof PRODUCTS)[number]>();
  for (const p of PRODUCTS) if (!kinds.has(p.size.kind)) kinds.set(p.size.kind, p);
  for (const p of kinds.values()) {
    const orderId = `rp_sandbox_${p.id}_${Date.now().toString(36)}`;
    const submit = { orderId, shippingMethod: "Budget" as const, recipient: { name: "RoutePrint Sandbox", address: { line1: "1 Main St", townOrCity: "Springfield", stateOrCounty: "IL", postalOrZipCode: "62701", countryCode: "US" } }, item: { sku: p.source.sku, copies: 1, attributes: p.source.attributes }, assetUrl: asset! };
    const first = await prodigi.submitOrder(submit as never);
    const again = await prodigi.submitOrder(submit as never);
    const found = await prodigi.findOrder(orderId);
    const vendorOrderId = first.kind === "on-hold" ? first.vendorOrderId : first.order.vendorOrderId;
    const cancelled = await prodigi.cancelOrder(vendorOrderId);
    const cancelledAgain = await prodigi.cancelOrder(vendorOrderId);
    const row = { product: p.id, orderId, vendorOrderId, first: first.kind, replay: again.kind, found: found?.vendorOrderId === vendorOrderId, cancel: cancelled, cancelAgain: cancelledAgain };
    orders.push(row);
    console.log(JSON.stringify(row));
  }
}

const ms = calls.map((c) => c.ms).sort((a, b) => a - b);
const summary = { at: new Date().toISOString(), environment: "sandbox", calls: calls.length, failedCalls: calls.filter((c) => !c.ok).length, medianMs: ms[Math.floor(ms.length / 2)], maxMs: ms.at(-1), products: results, orders };
writeFileSync("docs/evidence/prodigi-sandbox.json", JSON.stringify(summary, null, 2) + "\n");
console.log(`calls ${summary.calls}, failed ${summary.failedCalls}, median ${summary.medianMs} ms, max ${summary.maxMs} ms`);
void current;
