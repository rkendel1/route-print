/**
 * Journey statistics, computed from the points alone.
 *
 * Distance: the sum of haversine (great-circle, mean Earth radius 6 371 008.8 m) distances between consecutive points
 * of each line. Gaps between segments are not counted (a GPX segment break means the recording paused).
 *
 * Elevation gain/loss with hysteresis: GPS and barometric elevations jitter by a few metres, and summing every small
 * rise counts that noise as climbing (a flat 10 km run can "gain" 100 m). We count a climb only once the elevation
 * has risen at least ELEVATION_THRESHOLD_M (3 m) above the lowest point since the last counted change, and a descent
 * likewise; the counted amount is the full rise from that low point. Points without elevation are skipped. With no
 * elevation at all, gain/loss are null (unknown), never 0.
 *
 * Duration: last timestamp minus first timestamp across all points that have one (elapsed time, pauses included).
 */
import { haversine, type LatLon } from "./mercator.js";

export const ELEVATION_THRESHOLD_M = 3;

export interface StatPoint extends LatLon {
  ele?: number;
  time?: string;
}

export interface JourneyStats {
  distanceM: number;
  gainM: number | null;
  lossM: number | null;
  minEleM: number | null;
  maxEleM: number | null;
  durationS: number | null;
  startTime: string | null;
  endTime: string | null;
  pointCount: number;
  start: LatLon | null;
  end: LatLon | null;
}

export function lineDistance(points: readonly LatLon[]): number {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += haversine(points[i - 1]!, points[i]!);
  return d;
}

/** Gain and loss with hysteresis over one sequence of elevations. */
export function elevationChange(elevations: readonly number[], threshold = ELEVATION_THRESHOLD_M): { gain: number; loss: number } {
  let gain = 0;
  let loss = 0;
  if (!elevations.length) return { gain, loss };
  let ref = elevations[0]!; // the last confirmed turning point
  let dir: 0 | 1 | -1 = 0; // the direction we are confirmed to be moving in
  let extreme = ref; // the furthest point reached in `dir` since `ref`
  for (const e of elevations) {
    if (dir >= 0 && e > extreme) extreme = e;
    if (dir <= 0 && e < extreme) extreme = e;
    if (dir === 0) {
      if (e - ref >= threshold) (dir = 1), (extreme = e);
      else if (ref - e >= threshold) (dir = -1), (extreme = e);
    } else if (dir === 1 && extreme - e >= threshold) {
      gain += extreme - ref;
      ref = extreme;
      dir = -1;
      extreme = e;
    } else if (dir === -1 && e - extreme >= threshold) {
      loss += ref - extreme;
      ref = extreme;
      dir = 1;
      extreme = e;
    }
  }
  if (dir === 1) gain += extreme - ref;
  if (dir === -1) loss += ref - extreme;
  return { gain, loss };
}

export function journeyStats(lines: readonly (readonly StatPoint[])[]): JourneyStats {
  let distanceM = 0;
  let gainM: number | null = null;
  let lossM: number | null = null;
  let minEleM: number | null = null;
  let maxEleM: number | null = null;
  let first: number | null = null;
  let last: number | null = null;
  let pointCount = 0;
  for (const line of lines) {
    distanceM += lineDistance(line);
    pointCount += line.length;
    const eles = line.filter((p) => typeof p.ele === "number" && Number.isFinite(p.ele)).map((p) => p.ele!);
    if (eles.length) {
      const { gain, loss } = elevationChange(eles);
      gainM = (gainM ?? 0) + gain;
      lossM = (lossM ?? 0) + loss;
      for (const e of eles) {
        if (minEleM === null || e < minEleM) minEleM = e;
        if (maxEleM === null || e > maxEleM) maxEleM = e;
      }
    }
    for (const p of line) {
      if (!p.time) continue;
      const t = Date.parse(p.time);
      if (!Number.isFinite(t)) continue;
      if (first === null || t < first) first = t;
      if (last === null || t > last) last = t;
    }
  }
  const all = lines.filter((l) => l.length);
  const s = all[0]?.[0];
  const e = all.at(-1)?.at(-1);
  return {
    distanceM,
    gainM,
    lossM,
    minEleM,
    maxEleM,
    durationS: first !== null && last !== null ? (last - first) / 1000 : null,
    startTime: first !== null ? new Date(first).toISOString() : null,
    endTime: last !== null ? new Date(last).toISOString() : null,
    pointCount,
    start: s ? { lat: s.lat, lon: s.lon } : null,
    end: e ? { lat: e.lat, lon: e.lon } : null,
  };
}
