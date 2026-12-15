/**
 * Scene → SVG text. Deterministic: numbers are rounded to 1/100 px, paths written as a first absolute point and then
 * integer-exact relative steps, attributes in a fixed order. No fonts are referenced (text is outlines).
 */
import type { Scene, SceneOp } from "./scene.js";
import { ATTRIBUTION } from "./scene.js";

const q = (v: number) => Math.round(v * 100);
const f = (n: number) => {
  const s = (n / 100).toString();
  return s === "-0" ? "0" : s;
};
const num = (v: number) => f(q(v));

/** Polyline(s) as compact path data. `close` appends Z to each. */
export function pathData(lines: number[][], close = false): string {
  let d = "";
  for (const l of lines) {
    if (l.length < 4) continue;
    let px = q(l[0]!), py = q(l[1]!);
    d += `M${f(px)} ${f(py)}`;
    let first = true;
    for (let i = 2; i < l.length; i += 2) {
      const x = q(l[i]!), y = q(l[i + 1]!);
      const dx = x - px, dy = y - py;
      if (dx === 0 && dy === 0) continue;
      d += `${first ? "l" : " "}${f(dx)} ${f(dy)}`;
      first = false;
      px = x;
      py = y;
    }
    if (close) d += "z";
  }
  return d;
}

function opSvg(op: SceneOp): string {
  const id = ` data-layer="${op.layer}"`;
  switch (op.t) {
    case "rect":
      return `<rect${id} x="${num(op.x)}" y="${num(op.y)}" width="${num(op.w)}" height="${num(op.h)}" fill="${op.fill}"/>`;
    case "fill":
      return `<path${id} d="${pathData(op.rings, true)}" fill="${op.fill}" fill-rule="evenodd"/>`;
    case "stroke":
      return `<path${id} d="${pathData(op.lines)}" fill="none" stroke="${op.color}" stroke-width="${num(op.width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "path":
      return `<path${id} d="${op.d}" fill="${op.fill}"/>`;
    case "circle":
      return `<circle${id} cx="${num(op.cx)}" cy="${num(op.cy)}" r="${num(op.r)}" fill="${op.fill ?? "none"}"${op.stroke ? ` stroke="${op.stroke}" stroke-width="${num(op.width)}"` : ""}/>`;
    case "circleMask": {
      const d = `M${num(op.x)} ${num(op.y)}h${num(op.w)}v${num(op.h)}h${num(-op.w)}z M${num(op.cx - op.r)} ${num(op.cy)}a${num(op.r)} ${num(op.r)} 0 1 0 ${num(2 * op.r)} 0a${num(op.r)} ${num(op.r)} 0 1 0 ${num(-2 * op.r)} 0z`;
      return `<path${id} d="${d}" fill="${op.fill}" fill-rule="evenodd"/>`;
    }
  }
}

export interface SvgOptions {
  /** Physical size, e.g. { widthIn: 18, heightIn: 24 } → width="18in". Default: pixel size. */
  physical?: { widthIn: number; heightIn: number };
  title?: string;
}

export function sceneToSvg(scene: Scene, opts: SvgOptions = {}): string {
  const w = opts.physical ? `${+opts.physical.widthIn.toFixed(4)}in` : `${scene.width}`;
  const h = opts.physical ? `${+opts.physical.heightIn.toFixed(4)}in` : `${scene.height}`;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${scene.width} ${scene.height}">`,
    `<title>${esc(opts.title ?? "RoutePrint")}</title>`,
    `<desc>Map data ${esc(ATTRIBUTION)}, ODbL. Extent S ${scene.extent.south.toFixed(6)} W ${scene.extent.west.toFixed(6)} N ${scene.extent.north.toFixed(6)} E ${scene.extent.east.toFixed(6)} (Web Mercator).</desc>`,
    ...scene.ops.map(opSvg),
    `</svg>`,
    ``,
  ].join("\n");
}
