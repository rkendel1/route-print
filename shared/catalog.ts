/**
 * What RoutePrint sells: its retail prices and, for each size the artwork is laid out for (shared/geo/print.ts), the
 * vendor product that makes it. RoutePrint owns the prices (and so the margin); the order lifecycle, payment and
 * fulfilment are the shared commerce service's (feltkit/orders.ts, @feltdb/commerce/feltkit).
 *
 * Every SKU and attribute here was read from Prodigi's sandbox (product details and quotes, 2026-12-14/15; the same
 * products Color Anything verified, docs/ordering.md). Retail prices are a starting point: the service refuses any
 * sale whose gross margin, after the vendor's cost, shipping and the payment fee, is under the floor (PRINT_MIN_MARGIN).
 */
import { PRINT_SIZES, type PrintSize, type ProductKind } from "./geo/print.js";

export const STORE_CURRENCY = "USD";

/** Countries sold to at launch. A country here still needs the product to ship there (checked per quote). */
export const SELL_TO: readonly { code: string; name: string }[] = [
  { code: "US", name: "United States" },
  { code: "CA", name: "Canada" },
  { code: "GB", name: "United Kingdom" },
  { code: "AU", name: "Australia" },
  { code: "IE", name: "Ireland" },
  { code: "DE", name: "Germany" },
  { code: "FR", name: "France" },
  { code: "NL", name: "Netherlands" },
];

export const KIND_TITLES: Record<ProductKind, string> = {
  "fine-art": "Fine art print",
  poster: "Poster",
  canvas: "Canvas",
  framed: "Framed print",
};

export interface Product {
  /** The print size id (shared/geo/print.ts), which is also the variant id the order service uses. */
  id: string;
  size: PrintSize;
  detail?: string;
  /** Retail, US cents. Shipping is charged at cost (rounded up) on top. */
  retailUsd: number;
  productionDays: [number, number];
  source: { provider: "prodigi"; sku: string; attributes: Record<string, string> };
}

const prodigi = (sku: string, attributes: Record<string, string> = {}) => ({ provider: "prodigi" as const, sku, attributes });
const size = (id: string) => PRINT_SIZES.find((s) => s.id === id)!;

export const PRODUCTS: readonly Product[] = [
  // Enhanced matte fine art paper.
  { id: "fineart-11x14", size: size("fineart-11x14"), retailUsd: 3900, productionDays: [1, 3], source: prodigi("GLOBAL-FAP-11X14") },
  { id: "fineart-12x16", size: size("fineart-12x16"), retailUsd: 4500, productionDays: [1, 3], source: prodigi("GLOBAL-FAP-12X16") },
  { id: "fineart-16x24", size: size("fineart-16x24"), retailUsd: 6500, productionDays: [1, 3], source: prodigi("GLOBAL-FAP-16X24") },
  // Budget poster paper.
  { id: "poster-11x14", size: size("poster-11x14"), retailUsd: 2400, productionDays: [1, 4], source: prodigi("GLOBAL-BLP-11X14") },
  { id: "poster-18x24", size: size("poster-18x24"), retailUsd: 3400, productionDays: [1, 4], source: prodigi("GLOBAL-BLP-18X24") },
  // Stretched canvas; MirrorWrap keeps the whole map on the front.
  { id: "canvas-12x16", size: size("canvas-12x16"), detail: "Mirrored edges", retailUsd: 6900, productionDays: [3, 5], source: prodigi("GLOBAL-CAN-12X16", { wrap: "MirrorWrap" }) },
  { id: "canvas-16x20", size: size("canvas-16x20"), detail: "Mirrored edges", retailUsd: 8500, productionDays: [3, 5], source: prodigi("GLOBAL-CAN-16X20", { wrap: "MirrorWrap" }) },
  // Classic frames. Prodigi's 12x16 and 18x24 frames are metric: 30 × 40 cm and 45 × 60 cm (sandbox product details).
  { id: "framed-11x14", size: size("framed-11x14"), detail: "Black frame", retailUsd: 7900, productionDays: [4, 4], source: prodigi("GLOBAL-CFP-11X14", { color: "black" }) },
  { id: "framed-30x40cm", size: size("framed-30x40cm"), detail: "Black frame", retailUsd: 8900, productionDays: [4, 4], source: prodigi("GLOBAL-CFP-12X16", { color: "black" }) },
  { id: "framed-45x60cm", size: size("framed-45x60cm"), detail: "Black frame", retailUsd: 12900, productionDays: [4, 4], source: prodigi("GLOBAL-CFP-18X24", { color: "black" }) },
];

export const productById = (id: string): Product | undefined => PRODUCTS.find((p) => p.id === id);
export const productTitle = (p: Product): string => `${KIND_TITLES[p.size.kind]}, ${p.size.label}${p.detail ? `, ${p.detail}` : ""}`;
