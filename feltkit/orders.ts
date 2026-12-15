/**
 * Ordering a map: posters, fine art prints, canvases and framed prints of a person's artwork, paid once, made and
 * shipped by the vendor. RoutePrint holds no stock and ships nothing.
 *
 * RoutePrint implements no checkout, payment, vendor integration or order lifecycle: all of that is the shared
 * physical-commerce service (`defineOrderService`, @feltdb/commerce/feltkit), the same one Color Anything runs on.
 * What is RoutePrint's own: its products and prices (shared/catalog.ts), how a map becomes a print file (the shared
 * deterministic renderer, feltkit/render/composition.ts), and its wording. Orders live in this app's FeltDB.
 *
 * The upload is the composition (the JSON the app saves: place or journey, extent, style, text). The server re-lays it
 * out for the product ordered and renders it at the vendor's print-area pixels from OpenStreetMap geometry loaded
 * through RoutePrint's own cache, never from geometry the phone sends, so what is printed is OSM data with its
 * attribution printed in it.
 */
import { fail, s, type FunctionDefinition } from "@feltdb/feltkit";
import { defineOrderService, type OrderFunctions, type SellableVariant, type SourceKindSpec } from "@feltdb/commerce/feltkit";
import { app } from "./app.js";
import { readConfig } from "./commerce/config.js";
import { renderComposition } from "./render/composition.js";
import { invalidComposition, type Composition } from "../shared/geo/composition.js";
import { pageInches, printSize } from "../shared/geo/print.js";
import { KIND_TITLES, PRODUCTS, SELL_TO, STORE_CURRENCY, productById, productTitle, type Product } from "../shared/catalog.js";
import { formatMoney, money } from "@feltdb/commerce";

/** A composition is a few kilobytes (a journey's track is simplified); generous, but bounded. */
const COMPOSITION_MAX_BYTES = 4 * 1024 * 1024;

function sellable(p: Product): SellableVariant {
  return {
    id: p.id,
    retail: p.retailUsd,
    shortIn: p.size.widthIn,
    longIn: p.size.heightIn,
    layout: "face",
    // Wall art hangs either way: the vendor's print area is turned to match the map's orientation.
    turnable: true,
    productionDays: p.productionDays,
    title: productTitle(p),
  };
}

function parseComposition(bytes: Uint8Array): Composition {
  let c: Composition;
  try {
    c = JSON.parse(new TextDecoder().decode(bytes)) as Composition;
  } catch {
    throw new Error("the artwork file is damaged");
  }
  const bad = invalidComposition(c);
  if (bad) throw new Error(`the artwork is not valid (${bad})`);
  return c;
}

const map: SourceKindSpec = {
  contentTypes: ["application/json"],
  maxBytes: COMPOSITION_MAX_BYTES,
  // Drawn from vectors at the print's own pixels: always sharp. Whether the map reads well at this size (detail,
  // empty areas, thin lines) is RoutePrint's own check, shown on the phone before ordering (shared/geo/quality.ts).
  quality: "artwork",
  label: "Your map",
  async open(bytes, ctx, order) {
    const c = parseComposition(bytes);
    // The map is laid out for the product ordered, in the orientation the person chose: its page is the source shape.
    const page = pageInches(printSize(order.variant.id), c.orientation);
    return {
      size: { width: Math.round(page.widthIn * 300), height: Math.round(page.heightIn * 300) },
      render: async (assessment) => {
        const out = assessment.output;
        const r = await renderComposition(ctx, c, { widthPx: out.width, heightPx: out.height, widthIn: page.widthIn, heightIn: page.heightIn, sizeId: order.variant.id, orientation: c.orientation, format: "png" });
        return { bytes: new Uint8Array(r.bytes), type: "image/png", ext: "png", width: r.widthPx, height: r.heightPx };
      },
    };
  },
};

const service = defineOrderService(app, {
  s,
  fail,
  module: "orders",
  applicationId: "routeprint",
  operatorAccess: "orders.operate",
  currency: STORE_CURRENCY,
  countries: SELL_TO,
  variant: (id) => {
    const p = productById(id);
    return p ? sellable(p) : undefined;
  },
  sources: (variant) => [productById(variant.id)!.source],
  kinds: { map },
  config: readConfig,
  returnPath: (id, outcome) => `/order/${id}/${outcome}`,
  checkoutItem: (variant) => {
    const p = productById(variant.id)!;
    return {
      name: `${KIND_TITLES[p.size.kind]}, ${p.size.label}`,
      description: `${p.detail ? `${p.detail}. ` : ""}Your map, printed and shipped to you. Map data © OpenStreetMap contributors, ODbL.`,
    };
  },
  paymentDescription: (id) => `RoutePrint order ${id}`,
  logPrefix: "[orders]",
  messages: {
    notConfigured: "Ordering isn't available right now.",
    unavailable: "Ordering isn't available right now. Please try again later. You haven't been charged.",
    wrongContentType: "A map is uploaded as its artwork file.",
  },
});

type Typed = { [K in keyof OrderFunctions]: FunctionDefinition<OrderFunctions[K]["kind"], OrderFunctions[K]["args"], OrderFunctions[K]["result"]> };
export const commerceOrders = service.collections.orders;
export const commerceEvents = service.collections.events;
export const { move, create, record, open, events, offer, start, checkout, refresh, cancel, reconcile } = service.functions as Typed;

/** What can be ordered, and whether ordering is open. Static: no vendor call. */
export const catalog = app.query({
  access: "public",
  args: {},
  handler: async () => {
    const { open: isOpen, test } = service.isOpen();
    return {
      open: isOpen,
      test,
      products: PRODUCTS.map((p) => ({ id: p.id, kind: p.size.kind as string, kindTitle: KIND_TITLES[p.size.kind], label: p.size.label, detail: p.detail ?? null, title: productTitle(p), from: formatMoney(money(p.retailUsd, STORE_CURRENCY)), widthIn: p.size.widthIn, heightIn: p.size.heightIn })),
      countries: SELL_TO.map((c) => ({ code: c.code, name: c.name })),
    };
  },
});
