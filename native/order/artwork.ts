/**
 * INTEGRATION POINT (1/2) — what RoutePrint hands to the shared commerce module (@feltdb/commerce).
 *
 * RoutePrint does not sell, price, pay or fulfil anything. The commerce layer (built by the parent session in the
 * feltkit repo) fills native/order/OrderScreen.tsx and native/order/OrdersTab.tsx and uses only what this file exports:
 *
 *   - describeArtwork(c)        display info for the order screen (title, subtitle, size, style, extent, attribution)
 *   - printTargets(c, geo)      every product size RoutePrint lays out, with its exact pixel area at 300 ppi and the
 *                               print-quality check for that size (computed on the phone with the shared engine)
 *   - usePrintFile()            renders the composition to a print file at an exact area, on RoutePrint's server
 *                               (artwork:save, then render:print), returning a URL to the file and its SHA-256
 *
 * The composition is the source of truth: the commerce layer must not alter it, and must order the size/orientation it
 * was rendered for. The file is a PNG (or SVG) with "© OpenStreetMap contributors · openstreetmap.org/copyright" printed in it.
 */
import { useAction, useMutation } from "@feltdb/feltkit/native";
import { api } from "../../feltkit/_generated/api";
import { compositionExtent, type Composition } from "../../shared/geo/composition";
import { emptyGeo, type GeoData } from "../../shared/geo/osm";
import { PRINT_SIZES, pageInches, printArea, type PrintArea, type PrintSize } from "../../shared/geo/print";
import { checkQuality, type QualityReport } from "../../shared/geo/quality";
import { ATTRIBUTION, compose } from "../../shared/geo/scene";
import { STYLES } from "../../shared/geo/styles";

export interface ArtworkDisplay {
  compositionId: string;
  title: string;
  subtitle: string;
  mode: "place" | "journey";
  styleName: string;
  sizeId: string;
  orientation: "portrait" | "landscape";
  /** The geographic extent printed (south, west, north, east). */
  extent: { south: number; west: number; north: number; east: number };
  attribution: string;
}

export function describeArtwork(c: Composition): ArtworkDisplay {
  return {
    compositionId: c.id,
    title: c.text.title,
    subtitle: c.text.subtitle,
    mode: c.mode,
    styleName: STYLES[c.style].name,
    sizeId: c.sizeId,
    orientation: c.orientation,
    extent: compositionExtent(c).bbox,
    attribution: ATTRIBUTION,
  };
}

export interface PrintTarget {
  size: PrintSize;
  orientation: "portrait" | "landscape";
  /** Exact pixel area at 300 ppi for this size and orientation. */
  area: PrintArea;
  quality: QualityReport;
}

/** Every size RoutePrint lays out, for this composition's orientation, with the quality check at 300 ppi. */
export function printTargets(c: Composition, geo: GeoData | null): PrintTarget[] {
  return PRINT_SIZES.map((size) => {
    const variant = { ...c, sizeId: size.id };
    const area = printArea(size, c.orientation, 300);
    const scene = compose(variant, geo ?? emptyGeo(compositionExtent(variant).bbox), area, { tolerancePx: 2 });
    return { size, orientation: c.orientation, area, quality: checkQuality(variant, scene, area) };
  });
}

export interface PrintFile {
  fileId: string;
  /** Relative to the RoutePrint instance; valid for an hour. */
  url: string;
  sha256: string;
  bytes: number;
  widthPx: number;
  heightPx: number;
  widthIn: number;
  heightIn: number;
  quality: QualityReport;
}

/**
 * Render `c` at exactly `area` (pixels + inches; the inches must match `sizeId`'s page). Needs a signed-in member
 * (artwork:save and render:print are member functions): the commerce flow signs the person in first.
 */
export function usePrintFile(): { render(c: Composition, sizeId: string, area: PrintArea, format?: "png" | "svg"): Promise<PrintFile>; running: boolean } {
  const save = useMutation(api.artwork.save);
  const print = useAction(api.render.print);
  return {
    running: print.running,
    async render(c, sizeId, area, format = "png") {
      const page = pageInches(PRINT_SIZES.find((s) => s.id === sizeId)!, c.orientation);
      if (Math.abs(page.widthIn / page.heightIn - area.widthIn / area.heightIn) > 0.01) throw new RangeError("The area does not match the product's page.");
      const { id } = await save({ doc: JSON.stringify(c) });
      const r = await print.run({ compositionId: id, format, sizeId, orientation: c.orientation, area });
      return { fileId: r.fileId, url: r.url, sha256: r.sha256, bytes: r.bytes, widthPx: r.widthPx, heightPx: r.heightPx, widthIn: r.widthIn, heightIn: r.heightIn, quality: r.quality };
    },
  };
}
