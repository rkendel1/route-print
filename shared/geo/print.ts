/**
 * The print products RoutePrint's artwork is laid out for. Sizes and aspects must match what the commerce layer
 * (@feltdb/commerce) sells; this module only knows the physical sizes, never prices or vendors.
 *
 * Sizes are stored portrait (width <= height); `orientation` turns them.
 */
export type ProductKind = "fine-art" | "poster" | "canvas" | "framed";
export type Orientation = "portrait" | "landscape";

export interface PrintSize {
  id: string;
  kind: ProductKind;
  label: string;
  /** Inches, portrait. Metric sizes are converted exactly (1 in = 25.4 mm). */
  widthIn: number;
  heightIn: number;
  metric?: { widthCm: number; heightCm: number };
}

const cm = (id: string, kind: ProductKind, w: number, h: number): PrintSize => ({ id, kind, label: `${w} × ${h} cm`, widthIn: (w * 10) / 25.4, heightIn: (h * 10) / 25.4, metric: { widthCm: w, heightCm: h } });
const inch = (id: string, kind: ProductKind, w: number, h: number): PrintSize => ({ id, kind, label: `${w} × ${h} in`, widthIn: w, heightIn: h });

export const PRINT_SIZES: readonly PrintSize[] = [
  inch("fineart-11x14", "fine-art", 11, 14),
  inch("fineart-12x16", "fine-art", 12, 16),
  inch("fineart-16x24", "fine-art", 16, 24),
  inch("poster-18x24", "poster", 18, 24),
  inch("poster-11x14", "poster", 11, 14),
  inch("canvas-12x16", "canvas", 12, 16),
  inch("canvas-16x20", "canvas", 16, 20),
  inch("framed-11x14", "framed", 11, 14),
  cm("framed-30x40cm", "framed", 30, 40),
  cm("framed-45x60cm", "framed", 45, 60),
];

export const DEFAULT_SIZE_ID = "poster-18x24";

export function printSize(id: string): PrintSize {
  const s = PRINT_SIZES.find((p) => p.id === id);
  if (!s) throw new RangeError(`Unknown print size ${id}`);
  return s;
}

/** Physical page in inches after orientation. */
export function pageInches(size: PrintSize, orientation: Orientation): { widthIn: number; heightIn: number } {
  return orientation === "landscape" ? { widthIn: size.heightIn, heightIn: size.widthIn } : { widthIn: size.widthIn, heightIn: size.heightIn };
}

/** A target print area: what the commerce layer asks the renderer for. */
export interface PrintArea {
  widthPx: number;
  heightPx: number;
  widthIn: number;
  heightIn: number;
}

/** The pixel area for a page at `ppi` (rounded to whole pixels). 18 × 24 in at 300 ppi = 5400 × 7200. */
export function printArea(size: PrintSize, orientation: Orientation, ppi = 300): PrintArea {
  const { widthIn, heightIn } = pageInches(size, orientation);
  return { widthPx: Math.round(widthIn * ppi), heightPx: Math.round(heightIn * ppi), widthIn, heightIn };
}
