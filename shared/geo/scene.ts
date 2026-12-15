/**
 * The composer: composition + OSM geometry + print area → a Scene (a flat list of drawing operations in page pixels).
 * Pure and deterministic: no DOM, no network, no clock, no randomness, no locale. The SVG writer (svg.ts) and the PNG
 * rasteriser (feltkit/render) both draw the same Scene, so a preview, an SVG and a print file agree.
 */
import { clipLine, clipRing, decimate, type Rect } from "./clip.js";
import { landAndSea } from "./coastline.js";
import { compositionExtent, coordinatesText, groundSpan, pageLayout, type Composition, type PageLayout } from "./composition.js";
import { formatDate, formatDistance, formatDuration, formatElevation } from "./format.js";
import { FONTS } from "./fonts/index.js";
import { mercX, mercY } from "./mercator.js";
import type { AreaKind, GeoData, LineKind } from "./osm.js";
import type { PrintArea } from "./print.js";
import { journeyStats, type JourneyStats } from "./stats.js";
import { STYLES, TYPOGRAPHY, type Palette } from "./styles.js";
import { setText, type FontData } from "./text.js";

/**
 * Printed on every artwork. The OSMF attribution guidelines ask printed maps to carry the copyright URL in full
 * (links cannot be followed on paper), so the credit names the URL as well as the contributors. See docs/licensing.md.
 */
export const ATTRIBUTION = "© OpenStreetMap contributors · openstreetmap.org/copyright";

export type SceneOp =
  | { t: "rect"; x: number; y: number; w: number; h: number; fill: string; layer: string }
  | { t: "fill"; rings: number[][]; fill: string; layer: string }
  | { t: "stroke"; lines: number[][]; width: number; color: string; layer: string }
  | { t: "path"; d: string; fill: string; layer: string }
  | { t: "circle"; cx: number; cy: number; r: number; fill: string | null; stroke: string | null; width: number; layer: string }
  /** Everything in the rectangle except a circle, filled: the circular frame's mask. */
  | { t: "circleMask"; x: number; y: number; w: number; h: number; cx: number; cy: number; r: number; fill: string; layer: string };

export interface Scene {
  width: number;
  height: number;
  ops: SceneOp[];
  /** The map frame in page pixels and the geographic extent it shows (exactly). */
  frame: Rect;
  extent: { south: number; west: number; north: number; east: number };
  /** Text the person wrote that the typeface cannot set (left out of the artwork). */
  missingGlyphs: string[];
  coast: { sea: boolean; broken: number };
  stats: JourneyStats | null;
  /** Counts of drawn features, for the quality check. */
  drawn: { lines: number; areas: number; inkLengthPx: Record<string, number> };
}

export interface RenderOptions {
  /** Strokes thinner than this many pixels are drawn this wide (screen previews); 0 for print. */
  minStrokePx?: number;
  /** Drop points closer than this (px) to the previous one. Default 0.25. */
  tolerancePx?: number;
}

const LINE_ORDER: LineKind[] = ["stream", "river", "path", "service", "residential", "rail", "tertiary", "secondary", "primary", "trunk", "motorway"];
const AREA_ORDER: AreaKind[] = ["beach", "wood", "park", "water"];

/** Pixels per design point: the design is drawn for an 18-inch short side (1000 layout units = 1296 pt). */
const ptToUnits = 1000 / (18 * 72);

function palette(c: Composition): Palette {
  const p = { ...STYLES[c.style].palette };
  for (const [k, v] of Object.entries(c.colors)) if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) (p as Record<string, string>)[k] = v.toLowerCase();
  if (c.colors.background) p.land = p.background;
  if (c.colors.ink && !c.colors.minor) p.minor = p.ink;
  return p;
}

export function compose(c: Composition, geo: GeoData, area: PrintArea, opts: RenderOptions = {}): Scene {
  const L: PageLayout = pageLayout(c);
  const unit = area.widthPx / L.page.w;
  const unitY = area.heightPx / L.page.h;
  if (Math.abs(unit - unitY) / unit > 0.01) throw new RangeError(`The print area ${area.widthPx}×${area.heightPx} does not have this layout's aspect (${(L.page.w / L.page.h).toFixed(4)}).`);
  const style = STYLES[c.style];
  const pal = palette(c);
  const typo = TYPOGRAPHY[c.typography] ?? TYPOGRAPHY[style.typography];
  const pt = (v: number) => v * ptToUnits * unit;
  const minStroke = opts.minStrokePx ?? 0;
  const tol = opts.tolerancePx ?? 0.25;
  const ops: SceneOp[] = [];
  const W = area.widthPx;
  const H = area.heightPx;
  const F: Rect = { x0: L.frame.x * unit, y0: L.frame.y * unit, x1: (L.frame.x + L.frame.w) * unit, y1: (L.frame.y + L.frame.h) * unit };
  const { merc, bbox } = compositionExtent(c);
  const sx = (F.x1 - F.x0) / (merc.maxX - merc.minX);
  const sy = (F.y1 - F.y0) / (merc.maxY - merc.minY);
  const proj = (flat: number[]): number[] => {
    const out = new Array<number>(flat.length);
    for (let i = 0; i < flat.length; i += 2) {
      out[i] = F.x0 + (mercX(flat[i]!) - merc.minX) * sx;
      out[i + 1] = F.y0 + (merc.maxY - mercY(flat[i + 1]!)) * sy;
    }
    return out;
  };

  ops.push({ t: "rect", x: 0, y: 0, w: W, h: H, fill: pal.background, layer: "background" });
  ops.push({ t: "rect", x: F.x0, y: F.y0, w: F.x1 - F.x0, h: F.y1 - F.y0, fill: pal.land, layer: "land" });

  // Coastline: sea under the land.
  const coast = landAndSea(geo.coastlines.map((cl) => proj(cl.coords)), F);
  if (coast.sea && c.show.water) {
    ops.push({ t: "rect", x: F.x0, y: F.y0, w: F.x1 - F.x0, h: F.y1 - F.y0, fill: pal.water, layer: "sea" });
    if (coast.land.length) ops.push({ t: "fill", rings: coast.land.map((r) => clipRing(r, F)).filter((r) => r.length), fill: pal.land, layer: "land" });
    if (coast.water.length) ops.push({ t: "fill", rings: coast.water.map((r) => clipRing(r, F)).filter((r) => r.length), fill: pal.water, layer: "sea" });
  }

  // Areas.
  let areaCount = 0;
  for (const kind of AREA_ORDER) {
    const colorKey = style.areas[kind];
    if (!colorKey) continue;
    if (kind === "water" ? !c.show.water : !c.show.parks) continue;
    const rings: number[][] = [];
    for (const a of geo.areas) {
      if (a.kind !== kind) continue;
      let any = false;
      for (const r of a.rings) {
        const clipped = clipRing(decimate(proj(r), tol), F);
        if (clipped.length) rings.push(clipped), (any = true);
      }
      if (any) areaCount++;
    }
    if (rings.length) ops.push({ t: "fill", rings, fill: pal[colorKey], layer: `area:${kind}` });
  }

  // Lines, minor to major.
  const groundM = groundSpan(c);
  const density = Math.min(1.35, Math.max(0.5, (5000 / groundM) ** 0.3));
  const inkLengthPx: Record<string, number> = {};
  let lineCount = 0;
  for (const kind of LINE_ORDER) {
    const w = style.widths[kind] * (kind === "river" || kind === "stream" ? Math.max(density, 0.8) : density);
    if (!w) continue;
    if ((kind === "river" || kind === "stream") && !c.show.water) continue;
    if (kind === "rail" && !c.show.rail) continue;
    if ((kind === "path" || kind === "service") && !c.show.paths) continue;
    const lines: number[][] = [];
    let len = 0;
    for (const l of geo.lines) {
      if (l.kind !== kind) continue;
      const runs = clipLine(decimate(proj(l.coords), tol), F);
      if (runs.length) lineCount++;
      for (const r of runs) {
        lines.push(r);
        for (let i = 2; i < r.length; i += 2) len += Math.hypot(r[i]! - r[i - 2]!, r[i + 1]! - r[i - 1]!);
      }
    }
    if (!lines.length) continue;
    const widthPx = Math.max(pt(w), minStroke);
    inkLengthPx[kind] = len;
    ops.push({ t: "stroke", lines, width: widthPx, color: pal[style.lineColor[kind]], layer: `line:${kind}` });
  }
  if (style.shoreline > 0 && coast.shore.length && c.show.water) ops.push({ t: "stroke", lines: coast.shore.map((s) => decimate(s, tol)), width: Math.max(pt(style.shoreline), minStroke), color: pal.shoreline, layer: "shoreline" });

  // The journey.
  let stats: JourneyStats | null = null;
  if (c.mode === "journey" && c.source.journey && c.journey) {
    stats = journeyStats(c.source.journey.lines);
    const runs = c.source.journey.lines.flatMap((line) => clipLine(decimate(proj(line.flatMap((p) => [p.lon, p.lat])), tol / 2), F));
    const rw = Math.max(pt(c.journey.width), minStroke * 2);
    const color = c.journey.color ?? pal.route;
    if (runs.length) {
      ops.push({ t: "stroke", lines: runs, width: rw + 2 * Math.max(pt(1.2), minStroke), color: pal.background, layer: "route:halo" });
      ops.push({ t: "stroke", lines: runs, width: rw, color, layer: "route" });
    }
    if (c.journey.markers && stats.start && stats.end) {
      const [s, e] = [proj([stats.start.lon, stats.start.lat]), proj([stats.end.lon, stats.end.lat])];
      const inside = (p: number[]) => p[0]! >= F.x0 && p[0]! <= F.x1 && p[1]! >= F.y0 && p[1]! <= F.y1;
      if (inside(e)) ops.push({ t: "circle", cx: e[0]!, cy: e[1]!, r: rw * 1.5, fill: pal.background, stroke: color, width: rw * 0.75, layer: "marker:end" });
      if (inside(s)) ops.push({ t: "circle", cx: s[0]!, cy: s[1]!, r: rw * 1.3, fill: color, stroke: pal.background, width: rw * 0.4, layer: "marker:start" });
    }
  }

  // Frame treatments.
  if (L.layout === "circle") {
    const r = (F.x1 - F.x0) / 2;
    const cx = (F.x0 + F.x1) / 2, cy = (F.y0 + F.y1) / 2;
    ops.push({ t: "circleMask", x: F.x0 - 1, y: F.y0 - 1, w: F.x1 - F.x0 + 2, h: F.y1 - F.y0 + 2, cx, cy, r, fill: pal.background, layer: "mask" });
    ops.push({ t: "circle", cx, cy, r, fill: null, stroke: pal.border, width: Math.max(pt(0.8), minStroke), layer: "border" });
  } else if (style.border === "double") {
    const g = pt(5);
    ops.push({ t: "stroke", lines: [rectLine(F, 0)], width: Math.max(pt(1.4), minStroke), color: pal.border, layer: "border" });
    ops.push({ t: "stroke", lines: [rectLine(F, -g)], width: Math.max(pt(0.5), minStroke), color: pal.border, layer: "border" });
  } else if (style.border === "thin") {
    ops.push({ t: "stroke", lines: [rectLine(F, 0)], width: Math.max(pt(0.8), minStroke), color: pal.border, layer: "border" });
  }

  // Text block.
  const missing = new Set<string>();
  const put = (font: FontData, text: string, x: number, y: number, size: number, o: { tracking?: number; align?: "left" | "center" | "right"; maxWidth?: number; color?: string; layer: string }) => {
    if (!text) return 0;
    const set = setText(font, text, { x, y, size, tracking: o.tracking, align: o.align, maxWidth: o.maxWidth });
    for (const m of set.missing) missing.add(m);
    if (set.d) ops.push({ t: "path", d: set.d, fill: o.color ?? pal.text, layer: o.layer });
    return set.size;
  };
  const B = { x: L.block.x * unit, y: L.block.y * unit, w: L.block.w * unit, h: L.block.h * unit };
  if (L.layout === "band") ops.push({ t: "rect", x: B.x, y: B.y, w: B.w, h: B.h, fill: pal.background, layer: "band" });
  const fTitle = FONTS[typo.title], fSub = FONTS[typo.subtitle], fBody = FONTS[typo.body];
  const title = typo.titleUpper ? c.text.title.toUpperCase() : c.text.title;
  const landscapePoster = L.layout === "poster" && L.page.w > L.page.h;
  const centred = !landscapePoster && !(L.layout === "circle" && L.page.w > L.page.h);
  const cx = centred ? B.x + B.w / 2 : B.x;
  const align = centred ? "center" : "left";
  const u = unit;
  const lines: Array<{ kind: "title" | "rule" | "sub" | "small" | "stats"; text?: string }> = [];
  if (c.mode === "journey") {
    lines.push({ kind: "title", text: title });
    const sub = [c.text.subtitle, c.text.date ? formatDate(c.text.date) : ""].filter(Boolean).join("  ·  ");
    if (sub) lines.push({ kind: "sub", text: typo.titleUpper ? sub.toUpperCase() : sub });
    if (c.journey?.stats && stats) lines.push({ kind: "stats" });
    if (c.text.dedication) lines.push({ kind: "small", text: c.text.dedication });
  } else {
    if (L.layout === "circle") {
      lines.push({ kind: "title", text: coordinatesText(c) });
      lines.push({ kind: "sub", text: title });
      if (c.text.subtitle) lines.push({ kind: "small", text: typo.titleUpper ? c.text.subtitle.toUpperCase() : c.text.subtitle });
    } else {
      lines.push({ kind: "title", text: title });
      lines.push({ kind: "rule" });
      if (c.text.subtitle) lines.push({ kind: "sub", text: typo.titleUpper ? c.text.subtitle.toUpperCase() : c.text.subtitle });
      if (c.show.coordinates) lines.push({ kind: "small", text: coordinatesText(c) });
    }
    const extra = [c.text.date ? formatDate(c.text.date) : "", c.text.dedication].filter(Boolean).join("  ·  ");
    if (extra) lines.push({ kind: "small", text: extra });
  }
  // Sizes in layout units, then fitted into the block's height.
  const sizes = { title: L.layout === "circle" ? 46 : 78, rule: 18, sub: 24, small: 16, stats: 62 };
  const gaps = { title: 0.32, rule: 0.2, sub: 0.6, small: 0.75, stats: 0.3 };
  const total = lines.reduce((s, l) => s + sizes[l.kind] * (1 + gaps[l.kind]), 0);
  const fit = Math.min(1, (L.block.h * 0.86) / total);
  let y = B.y + (L.layout === "band" ? (B.h - total * fit * u) / 2 : landscapePoster ? B.h * 0.55 : 0.07 * B.h);
  const maxW = B.w * 0.94;
  for (const l of lines) {
    const size = sizes[l.kind] * fit * u;
    if (l.kind === "rule") {
      const rw = 64 * u * fit;
      const x0 = centred ? cx - rw / 2 : cx;
      ops.push({ t: "stroke", lines: [[x0, y + size * 0.5, x0 + rw, y + size * 0.5]], width: Math.max(pt(0.9), minStroke), color: pal.text, layer: "text:rule" });
    } else if (l.kind === "stats" && stats && c.journey) {
      const cells = statCells(stats, c.journey.units);
      const colW = Math.min(maxW / cells.length, 300 * u);
      const left = centred ? cx - (colW * cells.length) / 2 : cx;
      cells.forEach((cell, i) => {
        const ccx = left + colW * (i + 0.5);
        put(fTitle, cell.value, ccx, y + size * 0.62, size * 0.62, { align: "center", maxWidth: colW * 0.92, layer: "text:stat" });
        put(fBody, cell.label, ccx, y + size * 0.98, size * 0.22, { align: "center", tracking: 0.22, color: pal.muted, maxWidth: colW * 0.92, layer: "text:stat" });
      });
    } else {
      const font = l.kind === "title" ? fTitle : l.kind === "sub" ? fSub : fBody;
      const tracking = l.kind === "title" ? (L.layout === "circle" ? 0.04 : typo.titleTracking) : l.kind === "sub" ? (typo.titleUpper ? 0.28 : 0.04) : 0.12;
      put(font, l.text ?? "", cx, y + size * 0.78, size, { align, tracking, maxWidth: maxW, color: l.kind === "small" ? pal.muted : pal.text, layer: `text:${l.kind}` });
    }
    y += size * (1 + gaps[l.kind]);
  }

  // Attribution: always printed, small and legible (about 6.5 pt on the smallest size, 10 pt on 18 × 24 in).
  const attrSize = 10.5 * ptToUnits * u;
  const ay = L.layout === "band" ? B.y + B.h - 0.012 * L.page.h * u : H - L.margin * 0.42 * u;
  const ax = L.layout === "band" ? W - 0.03 * L.page.w * u : W - L.margin * u;
  put(fBody, ATTRIBUTION, ax, ay, attrSize, { align: "right", color: pal.muted, tracking: 0.04, layer: "attribution" });

  return {
    width: W,
    height: H,
    ops,
    frame: F,
    extent: bbox,
    missingGlyphs: [...missing].sort(),
    coast: { sea: coast.sea, broken: coast.broken },
    stats,
    drawn: { lines: lineCount, areas: areaCount, inkLengthPx },
  };
}

function rectLine(F: Rect, inset: number): number[] {
  return [F.x0 - inset, F.y0 - inset, F.x1 + inset, F.y0 - inset, F.x1 + inset, F.y1 + inset, F.x0 - inset, F.y1 + inset, F.x0 - inset, F.y0 - inset];
}

export function statCells(s: JourneyStats, units: "km" | "mi"): Array<{ value: string; label: string }> {
  const cells = [{ value: formatDistance(s.distanceM, units), label: "DISTANCE" }];
  if (s.gainM !== null) cells.push({ value: `+${formatElevation(s.gainM, units)}`, label: "ELEVATION GAIN" });
  if (s.durationS !== null && s.durationS > 0) cells.push({ value: formatDuration(s.durationS), label: "TIME" });
  return cells;
}
