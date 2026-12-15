/**
 * Print-quality check. The artwork is vector (outlines and strokes), so it is sharp at any size: resolution is never
 * the problem. What can go wrong is DETAIL: an extent so large that streets merge into grey texture, or so small (or
 * so empty) that there is almost nothing to see, and strokes too thin to print. These checks are deterministic
 * measurements of the composed scene; the thresholds are fixed constants, tested in tests/quality.test.ts.
 */
import type { Composition } from "./composition.js";
import { groundSpan } from "./composition.js";
import { formatScale } from "./format.js";
import type { PrintArea } from "./print.js";
import type { Scene } from "./scene.js";

export const THRESHOLDS = {
  /** Fraction of the map frame covered by street ink above which streets merge into texture. */
  denseCoverage: 0.45,
  /** ...and above which the map is mostly ink. */
  saturatedCoverage: 0.7,
  /** Fewer drawn lines + areas than this: "almost nothing here". */
  sparseFeatures: 12,
  /** Below this coverage the map reads as nearly empty. */
  sparseCoverage: 0.006,
  /** Thinnest stroke a printer reproduces reliably, in points. */
  minPrintablePt: 0.25,
} as const;

export type QualityLevel = "good" | "warn" | "poor";

export interface QualityReport {
  level: QualityLevel;
  /** Always true: vector artwork is sharp at any print size. */
  sharp: true;
  ppi: number;
  /** Map scale on paper, e.g. "1:25 000". */
  scale: string;
  scaleDenominator: number;
  groundSpanM: number;
  /** Ground metres represented by one printed millimetre. */
  metresPerMm: number;
  /** Fraction of the map frame covered by street/rail/river strokes (estimated: length × width / area). */
  inkCoverage: number;
  features: number;
  thinnestStrokePt: number;
  warnings: Array<{ code: string; message: string }>;
}

export function checkQuality(c: Composition, scene: Scene, area: PrintArea): QualityReport {
  const ppi = area.widthPx / area.widthIn;
  const frameWpx = scene.frame.x1 - scene.frame.x0;
  const frameHpx = scene.frame.y1 - scene.frame.y0;
  const frameMm = (frameWpx / ppi) * 25.4;
  const ground = groundSpan(c);
  const scaleDenominator = (ground * 1000) / frameMm;
  let ink = 0;
  let thinnest = Infinity;
  for (const op of scene.ops) {
    if (op.t !== "stroke" || !op.layer.startsWith("line:")) continue;
    let len = 0;
    for (const l of op.lines) for (let i = 2; i < l.length; i += 2) len += Math.hypot(l[i]! - l[i - 2]!, l[i + 1]! - l[i - 1]!);
    ink += len * op.width;
    thinnest = Math.min(thinnest, (op.width / ppi) * 72);
  }
  const inkCoverage = ink / (frameWpx * frameHpx);
  const features = scene.drawn.lines + scene.drawn.areas;
  const warnings: QualityReport["warnings"] = [];
  let level: QualityLevel = "good";
  const raise = (l: QualityLevel) => {
    if (l === "poor" || (l === "warn" && level === "good")) level = l;
  };
  if (inkCoverage >= THRESHOLDS.saturatedCoverage) {
    raise("poor");
    warnings.push({ code: "too_dense", message: "So much of the map is streets that it prints as a solid mass. Zoom in, or choose less detail." });
  } else if (inkCoverage >= THRESHOLDS.denseCoverage) {
    raise("warn");
    warnings.push({ code: "dense", message: "Streets are close enough to merge into texture in places. Zoom in or lower the detail for crisper streets." });
  }
  if (features === 0 && !scene.coast.sea) {
    raise("poor");
    warnings.push({ code: "empty", message: "There is no map data in this area: the print would be blank." });
  } else if (features < THRESHOLDS.sparseFeatures || inkCoverage < THRESHOLDS.sparseCoverage) {
    raise("warn");
    warnings.push({ code: "sparse", message: "There is very little here at this extent. Zoom out or choose more detail." });
  }
  if (Number.isFinite(thinnest) && thinnest < THRESHOLDS.minPrintablePt) {
    raise("warn");
    warnings.push({ code: "thin_lines", message: `The finest lines are ${thinnest.toFixed(2)} pt, thinner than prints reliably (${THRESHOLDS.minPrintablePt} pt).` });
  }
  if (scene.missingGlyphs.length) {
    raise("warn");
    warnings.push({ code: "missing_glyphs", message: `These characters aren't in the typeface and are left out: ${scene.missingGlyphs.join(" ")}` });
  }
  if (scene.coast.broken) {
    raise("warn");
    warnings.push({ code: "coastline_incomplete", message: "The coastline data here is incomplete, so the sea is not shaded." });
  }
  return {
    level,
    sharp: true,
    ppi: Math.round(ppi * 100) / 100,
    scale: formatScale(scaleDenominator),
    scaleDenominator: Math.round(scaleDenominator),
    groundSpanM: Math.round(ground),
    metresPerMm: Math.round((ground / frameMm) * 100) / 100,
    inkCoverage: Math.round(inkCoverage * 10000) / 10000,
    features,
    thinnestStrokePt: Number.isFinite(thinnest) ? Math.round(thinnest * 1000) / 1000 : 0,
    warnings,
  };
}
