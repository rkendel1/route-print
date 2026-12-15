/**
 * GPX 1.0 / 1.1 import: tracks (with segments), routes and waypoints, with optional elevation and time.
 *
 * Limits (refused with GpxError, never silently truncated): at most MAX_GPX_BYTES of text and MAX_GPX_POINTS points.
 * A file with no usable points (no track/route points and no waypoints) is refused. Points with a missing or
 * out-of-range latitude/longitude are refused (a GPS file with such points is damaged; guessing would draw a wrong
 * route). Elevation and time are kept only when present and valid on a point.
 */
import { child, childText, parseXml, XmlError, type XmlElement } from "./xml.js";

export const MAX_GPX_BYTES = 25 * 1024 * 1024;
export const MAX_GPX_POINTS = 250_000;

export interface GpxPoint {
  lat: number;
  lon: number;
  /** Metres, when the file has it. */
  ele?: number;
  /** ISO 8601, when the file has it (normalised through Date). */
  time?: string;
}
export interface GpxWaypoint extends GpxPoint {
  name?: string;
}
export interface GpxTrack {
  name?: string;
  type?: string;
  segments: GpxPoint[][];
}
export interface GpxRoute {
  name?: string;
  type?: string;
  points: GpxPoint[];
}
export interface Gpx {
  name?: string;
  creator?: string;
  time?: string;
  tracks: GpxTrack[];
  routes: GpxRoute[];
  waypoints: GpxWaypoint[];
  pointCount: number;
}

export class GpxError extends Error {
  constructor(message: string, readonly code: "too_large" | "invalid_xml" | "not_gpx" | "empty" | "bad_point" | "too_many_points") {
    super(message);
    this.name = "GpxError";
  }
}

function point(el: XmlElement): GpxPoint {
  const lat = Number(el.attrs.lat);
  const lon = Number(el.attrs.lon);
  if (el.attrs.lat === undefined || el.attrs.lon === undefined || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    throw new GpxError(`A <${el.name}> has no valid lat/lon (lat="${el.attrs.lat ?? ""}", lon="${el.attrs.lon ?? ""}").`, "bad_point");
  const p: GpxPoint = { lat, lon };
  const ele = childText(el, "ele");
  if (ele !== undefined && ele !== "" && Number.isFinite(Number(ele))) p.ele = Number(ele);
  const time = childText(el, "time");
  if (time) {
    const t = Date.parse(time);
    if (Number.isFinite(t)) p.time = new Date(t).toISOString();
  }
  return p;
}

const opt = (v: string | undefined) => (v ? v : undefined);

export function parseGpx(text: string): Gpx {
  // UTF-16 length is an upper bound on characters; bytes are at least that many.
  if (text.length > MAX_GPX_BYTES) throw new GpxError(`This file is larger than ${MAX_GPX_BYTES / 1024 / 1024} MB.`, "too_large");
  if (!text.trim()) throw new GpxError("The file is empty.", "empty");
  let root: XmlElement;
  try {
    root = parseXml(text);
  } catch (e) {
    if (e instanceof XmlError) throw new GpxError(`This is not valid XML: ${e.message}`, "invalid_xml");
    throw e;
  }
  if (root.name !== "gpx") throw new GpxError(`This is XML, but not GPX (its root is <${root.name}>).`, "not_gpx");
  let count = 0;
  const counted = (p: GpxPoint) => {
    if (++count > MAX_GPX_POINTS) throw new GpxError(`This file has more than ${MAX_GPX_POINTS} points.`, "too_many_points");
    return p;
  };
  const meta = child(root, "metadata");
  const gpx: Gpx = {
    name: opt(meta ? childText(meta, "name") : childText(root, "name")),
    creator: opt(root.attrs.creator),
    time: opt(meta ? childText(meta, "time") : childText(root, "time")),
    tracks: [],
    routes: [],
    waypoints: [],
    pointCount: 0,
  };
  for (const el of root.children) {
    if (el.name === "trk") {
      const segments = el.children.filter((c) => c.name === "trkseg").map((s) => s.children.filter((c) => c.name === "trkpt").map((p) => counted(point(p)))).filter((s) => s.length > 0);
      if (segments.length) gpx.tracks.push({ name: opt(childText(el, "name")), type: opt(childText(el, "type")), segments });
    } else if (el.name === "rte") {
      const points = el.children.filter((c) => c.name === "rtept").map((p) => counted(point(p)));
      if (points.length) gpx.routes.push({ name: opt(childText(el, "name")), type: opt(childText(el, "type")), points });
    } else if (el.name === "wpt") {
      const w: GpxWaypoint = counted(point(el));
      const name = childText(el, "name");
      if (name) w.name = name;
      gpx.waypoints.push(w);
    }
  }
  gpx.pointCount = count;
  if (count === 0) throw new GpxError("This GPX file has no track, route or waypoint.", "empty");
  return gpx;
}

/**
 * The lines a journey draws: each track segment, each route; or, for a waypoints-only file, the waypoints in file
 * order joined as one line (a GPX with only waypoints is often a planned route exported that way).
 */
export function journeyLines(gpx: Gpx): GpxPoint[][] {
  const lines = [...gpx.tracks.flatMap((t) => t.segments), ...gpx.routes.map((r) => r.points)];
  if (lines.length) return lines;
  return gpx.waypoints.length >= 2 ? [gpx.waypoints.map(({ lat, lon, ele, time }) => ({ lat, lon, ...(ele !== undefined ? { ele } : {}), ...(time ? { time } : {}) }))] : [];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Write a GPX 1.1 track (used for the evidence routes and for exporting a drawn journey). Deterministic. */
export function writeGpx(input: { name: string; desc?: string; type?: string; segments: GpxPoint[][]; creator?: string }): string {
  const pt = (p: GpxPoint) => `      <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${p.ele !== undefined ? `<ele>${p.ele.toFixed(1)}</ele>` : ""}${p.time ? `<time>${p.time}</time>` : ""}</trkpt>`;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<gpx version="1.1" creator="${esc(input.creator ?? "RoutePrint")}" xmlns="http://www.topografix.com/GPX/1/1">`,
    `  <metadata><name>${esc(input.name)}</name>${input.desc ? `<desc>${esc(input.desc)}</desc>` : ""}</metadata>`,
    `  <trk><name>${esc(input.name)}</name>${input.type ? `<type>${esc(input.type)}</type>` : ""}`,
    ...input.segments.map((s) => `    <trkseg>\n${s.map(pt).join("\n")}\n    </trkseg>`),
    `  </trk>`,
    `</gpx>`,
    ``,
  ].join("\n");
}
