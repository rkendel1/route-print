/**
 * The artwork styles. A style is a palette, a line hierarchy (widths in points at an 18-inch short side; scaled with
 * the page so every size is the same design), a layout and a typography. Colours can be overridden per composition.
 */
import type { FontId } from "./fonts/index.js";
import type { AreaKind, LineKind } from "./osm.js";

export type StyleId = "minimal" | "classic" | "monochrome" | "modern" | "coastal" | "coordinates";
export type Layout = "poster" | "band" | "circle";
export type TypographyId = "modern" | "classic" | "elegant" | "mono";

export interface Palette {
  background: string;
  land: string;
  water: string;
  park: string;
  wood: string;
  beach: string;
  /** Major roads. */
  ink: string;
  /** Minor roads and paths. */
  minor: string;
  rail: string;
  shoreline: string;
  text: string;
  muted: string;
  route: string;
  border: string;
}

export interface Style {
  id: StyleId;
  name: string;
  description: string;
  layout: Layout;
  palette: Palette;
  /** Stroke width in points at an 18 in short side, per line class. 0 = not drawn. */
  widths: Record<LineKind, number>;
  /** Which colour each line class takes. */
  lineColor: Record<LineKind, keyof Palette>;
  areas: Record<AreaKind, keyof Palette | null>;
  /** Width of the shoreline stroke (points), 0 for none. */
  shoreline: number;
  typography: TypographyId;
  /** Double rule around the map (classic). */
  border: "none" | "thin" | "double";
}

export interface Typography {
  title: FontId;
  subtitle: FontId;
  body: FontId;
  titleUpper: boolean;
  /** Letter spacing of the title, in em. */
  titleTracking: number;
}

export const TYPOGRAPHY: Record<TypographyId, Typography & { name: string }> = {
  modern: { name: "Modern sans", title: "montserratSemi", subtitle: "montserratLight", body: "montserratLight", titleUpper: true, titleTracking: 0.32 },
  classic: { name: "Classic serif", title: "playfairBold", subtitle: "playfair", body: "playfair", titleUpper: true, titleTracking: 0.18 },
  elegant: { name: "Elegant", title: "cormorant", subtitle: "cormorantItalic", body: "cormorant", titleUpper: false, titleTracking: 0.04 },
  mono: { name: "Typewriter", title: "spaceMono", subtitle: "spaceMono", body: "spaceMono", titleUpper: true, titleTracking: 0.12 },
};

const ROADS = (major: number, minor: number): Record<LineKind, number> => ({
  motorway: 2.6 * major,
  trunk: 2.3 * major,
  primary: 1.9 * major,
  secondary: 1.5 * major,
  tertiary: 1.2 * major,
  residential: 0.75 * minor,
  service: 0.45 * minor,
  path: 0.32 * minor,
  rail: 0.55,
  river: 1.8,
  stream: 0.5,
});

const COLORS: Record<LineKind, keyof Palette> = {
  motorway: "ink",
  trunk: "ink",
  primary: "ink",
  secondary: "ink",
  tertiary: "ink",
  residential: "minor",
  service: "minor",
  path: "minor",
  rail: "rail",
  river: "water",
  stream: "water",
};

const AREAS: Record<AreaKind, keyof Palette | null> = { water: "water", park: "park", wood: "wood", beach: "beach" };

export const STYLES: Record<StyleId, Style> = {
  minimal: {
    id: "minimal",
    name: "Minimal",
    description: "Black streets on white, the city's grain and nothing else.",
    layout: "poster",
    palette: { background: "#ffffff", land: "#ffffff", water: "#d9dde0", park: "#f0f0ec", wood: "#ececE6", beach: "#f4f1ea", ink: "#141414", minor: "#2b2b2b", rail: "#8a8a8a", shoreline: "#9aa3a8", text: "#141414", muted: "#6b6b6b", route: "#e4572e", border: "#141414" },
    widths: ROADS(1, 1),
    lineColor: COLORS,
    areas: { water: "water", park: null, wood: null, beach: null },
    shoreline: 0,
    typography: "modern",
    border: "none",
  },
  classic: {
    id: "classic",
    name: "Classic",
    description: "Navy ink on warm paper, serif titles, a double rule.",
    layout: "poster",
    palette: { background: "#f3ecdf", land: "#f3ecdf", water: "#c4d5da", park: "#dde2cc", wood: "#d3dbc0", beach: "#ece0c4", ink: "#1f3354", minor: "#3d5170", rail: "#7c8697", shoreline: "#8aa3ad", text: "#1f3354", muted: "#5d6b80", route: "#a8322d", border: "#1f3354" },
    widths: ROADS(1, 0.95),
    lineColor: COLORS,
    areas: AREAS,
    shoreline: 0.5,
    typography: "classic",
    border: "double",
  },
  monochrome: {
    id: "monochrome",
    name: "Monochrome",
    description: "White streets on black: the city at night.",
    layout: "band",
    palette: { background: "#0f0f10", land: "#0f0f10", water: "#2a2c30", park: "#17181a", wood: "#17181a", beach: "#1d1e20", ink: "#f4f4f2", minor: "#d6d6d2", rail: "#6f7175", shoreline: "#4a4d52", text: "#f4f4f2", muted: "#a2a39f", route: "#ff6a3d", border: "#f4f4f2" },
    widths: ROADS(0.9, 0.95),
    lineColor: COLORS,
    areas: { water: "water", park: "park", wood: "wood", beach: null },
    shoreline: 0,
    typography: "modern",
    border: "none",
  },
  modern: {
    id: "modern",
    name: "Modern colour",
    description: "Colour-coded roads, green parks, blue water.",
    layout: "poster",
    palette: { background: "#fbf6ee", land: "#fbf6ee", water: "#8ec5e6", park: "#b5d99c", wood: "#9ccb85", beach: "#f3dca2", ink: "#e4572e", minor: "#2e3a5c", rail: "#7d6b91", shoreline: "#5fa3cc", text: "#2e3a5c", muted: "#6c7590", route: "#e4572e", border: "#2e3a5c" },
    widths: ROADS(1, 0.9),
    lineColor: { ...COLORS, secondary: "ink", tertiary: "minor" },
    areas: AREAS,
    shoreline: 0,
    typography: "modern",
    border: "none",
  },
  coastal: {
    id: "coastal",
    name: "Coastal",
    description: "Deep sea, pale land: the shoreline is the subject.",
    layout: "poster",
    palette: { background: "#f1ede4", land: "#f1ede4", water: "#1e4a66", park: "#e0e2d2", wood: "#d7dcc6", beach: "#eadfc3", ink: "#56636d", minor: "#7d8a93", rail: "#9aa3a8", shoreline: "#1e4a66", text: "#1e4a66", muted: "#5b7282", route: "#f2a541", border: "#1e4a66" },
    widths: ROADS(0.75, 0.75),
    lineColor: COLORS,
    areas: AREAS,
    shoreline: 1.1,
    typography: "elegant",
    border: "thin",
  },
  coordinates: {
    id: "coordinates",
    name: "Coordinates",
    description: "A circle of streets and the place's coordinates, set large.",
    layout: "circle",
    palette: { background: "#fbfaf7", land: "#fbfaf7", water: "#d5e1e8", park: "#ecefe6", wood: "#e6eadf", beach: "#f2eee4", ink: "#1c1c1c", minor: "#303030", rail: "#8c8c8c", shoreline: "#a9bac4", text: "#1c1c1c", muted: "#777771", route: "#e4572e", border: "#1c1c1c" },
    widths: ROADS(0.95, 1),
    lineColor: COLORS,
    areas: { water: "water", park: "park", wood: "park", beach: null },
    shoreline: 0,
    typography: "mono",
    border: "none",
  },
};

export const STYLE_IDS = Object.keys(STYLES) as StyleId[];
