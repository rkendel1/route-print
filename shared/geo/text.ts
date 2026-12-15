/**
 * Setting text as outlines. Glyph tables come from scripts/build-fonts.mts (OFL fonts in assets/fonts), so the output
 * never depends on installed fonts. Only text the person wrote (title, subtitle, dedication...) and figures computed
 * from their data (coordinates, distance) is ever set: the renderer places no map labels.
 *
 * Characters missing from a typeface (e.g. CJK) are left out and reported in `missing`, so the app can say so.
 */
export interface FontData {
  family: string;
  unitsPerEm: number;
  ascender: number;
  descender: number;
  capHeight: number;
  /** char → [advance width, outline path in font units, y up]. */
  glyphs: Record<string, [number, string]>;
  /** "AV" → kerning adjustment in font units. */
  kern: Record<string, number>;
}

export interface SetText {
  /** SVG path data in page pixels (y down). Empty for empty text. */
  d: string;
  width: number;
  missing: string[];
}

const fmt = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};

const TOKEN = /([MLQCZ])|(-?\d+(?:\.\d+)?)/g;

/** Advance width of `text` at `size` px with `tracking` (em), kerning included. */
export function measure(font: FontData, text: string, size: number, tracking = 0): number {
  const scale = size / font.unitsPerEm;
  let w = 0;
  const chars = [...text].filter((c) => font.glyphs[c]);
  chars.forEach((c, i) => {
    w += font.glyphs[c]![0] * scale;
    if (i < chars.length - 1) w += (font.kern[c + chars[i + 1]] ?? 0) * scale + tracking * size;
  });
  return w;
}

/**
 * Outlines for `text` with its baseline at `y`; `x` is the left edge, centre or right edge per `align`.
 * If `maxWidth` is given and the text is wider, the size shrinks to fit (never grows).
 */
export function setText(font: FontData, text: string, opts: { x: number; y: number; size: number; tracking?: number; align?: "left" | "center" | "right"; maxWidth?: number }): SetText & { size: number } {
  const tracking = opts.tracking ?? 0;
  const missing = [...new Set([...text].filter((c) => !font.glyphs[c] && c !== "\n"))];
  let size = opts.size;
  let width = measure(font, text, size, tracking);
  if (opts.maxWidth && width > opts.maxWidth && width > 0) {
    size = (size * opts.maxWidth) / width;
    width = measure(font, text, size, tracking);
  }
  const scale = size / font.unitsPerEm;
  let x = opts.align === "center" ? opts.x - width / 2 : opts.align === "right" ? opts.x - width : opts.x;
  const out: string[] = [];
  const chars = [...text].filter((c) => font.glyphs[c]);
  chars.forEach((c, i) => {
    const [adv, path] = font.glyphs[c]!;
    if (path) {
      const ox = x;
      let k = 0;
      let cmd = "";
      // Transform: px = ox + fx * scale; py = y - fy * scale.
      path.replace(TOKEN, (_m, letter: string | undefined, num: string | undefined) => {
        if (letter) {
          cmd = letter;
          out.push(letter);
          k = 0;
        } else if (num !== undefined) {
          const v = Number(num);
          out.push(k % 2 === 0 ? fmt(ox + v * scale) : fmt(opts.y - v * scale));
          k++;
        }
        void cmd;
        return "";
      });
    }
    x += adv * scale;
    if (i < chars.length - 1) x += (font.kern[c + chars[i + 1]] ?? 0) * scale + tracking * size;
  });
  // Join tokens: letters directly, numbers with spaces.
  let d = "";
  let prevNum = false;
  for (const t of out) {
    const isNum = !/^[MLQCZ]$/.test(t);
    d += isNum && prevNum ? ` ${t}` : t;
    prevNum = isNum;
  }
  return { d, width, missing, size };
}
