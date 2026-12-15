/**
 * The entry points other code uses: render a composition at an exact print area (what the commerce layer calls),
 * or at a product size and ppi.
 */
import type { Composition } from "./composition.js";
import { pageInches, printArea, printSize, type PrintArea } from "./print.js";
import type { GeoData } from "./osm.js";
import { checkQuality, type QualityReport } from "./quality.js";
import { compose, type RenderOptions, type Scene } from "./scene.js";
import { sceneToSvg } from "./svg.js";

/** The print area for a composition's own size and orientation at `ppi`. */
export function areaFor(c: Composition, ppi = 300): PrintArea {
  return printArea(printSize(c.sizeId), c.orientation, ppi);
}

/**
 * Render exactly `area` (pixels and inches). The inches must match the composition's page (same aspect, ±1%):
 * pass the composition with the product's sizeId/orientation set.
 */
export function renderArea(c: Composition, geo: GeoData, area: PrintArea, opts?: RenderOptions): { scene: Scene; svg: string; quality: QualityReport } {
  const page = pageInches(printSize(c.sizeId), c.orientation);
  if (Math.abs(page.widthIn / page.heightIn - area.widthIn / area.heightIn) > 0.01 * (page.widthIn / page.heightIn))
    throw new RangeError(`The area ${area.widthIn}×${area.heightIn} in does not match the composition's ${page.widthIn.toFixed(2)}×${page.heightIn.toFixed(2)} in page.`);
  const scene = compose(c, geo, area, opts);
  return { scene, svg: sceneToSvg(scene, { physical: { widthIn: area.widthIn, heightIn: area.heightIn }, title: c.text.title || "RoutePrint" }), quality: checkQuality(c, scene, area) };
}
