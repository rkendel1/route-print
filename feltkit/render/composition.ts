/// <reference types="node" />
/**
 * The one server-side entry point for print files: a saved composition (the JSON RoutePrint stores and uploads) →
 * PNG (or SVG) bytes at an exact pixel size. Deterministic: the same composition, the same OSM geometry and the same
 * size give the same bytes. `render:print` uses it, and so can an order service (source kind "map").
 *
 * Geometry: pass `geo` (the PackedGeo the app saved with the artwork) to render with exactly that data and no network;
 * otherwise it is loaded for the composition's extent (+2 %) through RoutePrint's OSM cache (Overpass on a miss, so
 * after the 30-day cache expires the data, and so the bytes, may differ: pass `geo` for byte-stable reprints).
 */
import { createHash } from "node:crypto";
import { PassThrough, type Writable } from "node:stream";
import { expand, type BBox } from "../../shared/geo/bbox.js";
import { compositionExtent, invalidComposition, type Composition } from "../../shared/geo/composition.js";
import { unpackGeo, type PackedGeo } from "../../shared/geo/osm.js";
import { pageInches, printSize, type PrintArea } from "../../shared/geo/print.js";
import { renderArea } from "../../shared/geo/render.js";
import type { QualityReport } from "../../shared/geo/quality.js";
import { loadArea, type ActionCtx } from "../geo.js";
import { renderPng } from "@feltdb/raster";

export interface RenderCompositionOptions {
  /** Exact output pixels. Their aspect must match the page (±1 %); inches default to the composition's page size. */
  widthPx: number;
  heightPx: number;
  /** Physical size, when the product's differs from the composition's sizeId (same aspect). Sets stroke/text scale and the PNG's ppi. */
  widthIn?: number;
  heightIn?: number;
  format?: "png" | "svg";
  /** Override the composition's size/orientation (the product chosen at checkout). */
  sizeId?: string;
  orientation?: "portrait" | "landscape";
  /** The artwork's saved geometry; without it, geometry is loaded through the OSM cache (needs an action ctx). */
  geo?: PackedGeo;
  /** Stream the PNG here instead of returning it in memory (memory stays bounded by one 128-row strip). */
  out?: Writable;
}

export interface RenderedComposition {
  /** The file (empty when `out` was given). */
  bytes: Buffer;
  byteLength: number;
  sha256: string | null;
  contentType: "image/png" | "image/svg+xml";
  widthPx: number;
  heightPx: number;
  widthIn: number;
  heightIn: number;
  quality: QualityReport;
  extent: BBox;
  osmFetchedAt: string;
}

export async function renderComposition(ctx: ActionCtx | null, composition: Composition | string, o: RenderCompositionOptions): Promise<RenderedComposition> {
  const c: Composition = { ...(typeof composition === "string" ? (JSON.parse(composition) as Composition) : composition) };
  const bad = invalidComposition(c);
  if (bad) throw new RangeError(`The composition is not valid: ${bad}.`);
  if (o.sizeId) c.sizeId = o.sizeId;
  if (o.orientation) c.orientation = o.orientation;
  const page = pageInches(printSize(c.sizeId), c.orientation);
  const area: PrintArea = { widthPx: o.widthPx, heightPx: o.heightPx, widthIn: o.widthIn ?? page.widthIn, heightIn: o.heightIn ?? page.heightIn };
  if (Math.abs(area.widthPx / area.heightPx - page.widthIn / page.heightIn) > 0.01 * (page.widthIn / page.heightIn))
    throw new RangeError(`${area.widthPx}×${area.heightPx} px does not have the ${page.widthIn}×${page.heightIn} in page's aspect.`);
  let packed = o.geo;
  if (!packed) {
    if (!ctx) throw new Error("renderComposition: pass `geo` or an action ctx to load it.");
    packed = (await loadArea(ctx, expand(compositionExtent(c).bbox, 0.02), c.detail)).geo;
  }
  const { scene, svg, quality } = renderArea(c, unpackGeo(packed), area);
  const base = { widthPx: area.widthPx, heightPx: area.heightPx, widthIn: area.widthIn, heightIn: area.heightIn, quality, extent: scene.extent, osmFetchedAt: packed.fetchedAt };
  if (o.format === "svg") {
    const bytes = Buffer.from(svg, "utf8");
    return { ...base, bytes, byteLength: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), contentType: "image/svg+xml" };
  }
  const ppi = area.widthPx / area.widthIn;
  if (o.out) {
    const r = await renderPng(scene, { ppi, out: o.out });
    return { ...base, bytes: Buffer.alloc(0), byteLength: r.bytes, sha256: null, contentType: "image/png" };
  }
  const sink = new PassThrough();
  const parts: Buffer[] = [];
  sink.on("data", (d: Buffer) => parts.push(d));
  await renderPng(scene, { ppi, out: sink });
  sink.end();
  const bytes = Buffer.concat(parts);
  return { ...base, bytes, byteLength: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), contentType: "image/png" };
}
