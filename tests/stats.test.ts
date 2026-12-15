import { test } from "node:test";
import assert from "node:assert/strict";
import { EARTH_RADIUS_MEAN, haversine } from "../shared/geo/mercator.js";
import { elevationChange, ELEVATION_THRESHOLD_M, journeyStats, lineDistance } from "../shared/geo/stats.js";
import { formatDistance, formatDuration, formatElevation, formatCoordinates, formatDms, formatDate, formatScale } from "../shared/geo/format.js";

const close = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b}`);

test("haversine against hand-computed values", () => {
  // One degree of latitude along a meridian: 2πR/360 with R = 6 371 008.8 m = 111 195.08 m.
  close(haversine({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }), (2 * Math.PI * EARTH_RADIUS_MEAN) / 360, 1e-6);
  close((2 * Math.PI * EARTH_RADIUS_MEAN) / 360, 111195.08, 0.01);
  // One degree of longitude at 60° N is half that (cos 60° = 0.5), up to the great-circle vs parallel difference:
  // exact great-circle value 2R·asin(cos60°·sin(0.5°)) = 55 597.01 m (hand-computed).
  close(haversine({ lat: 60, lon: 0 }, { lat: 60, lon: 1 }), 2 * EARTH_RADIUS_MEAN * Math.asin(0.5 * Math.sin(Math.PI / 360)), 1e-6);
  close(haversine({ lat: 60, lon: 0 }, { lat: 60, lon: 1 }), 55597.01, 0.01);
  // Antipodes: πR.
  close(haversine({ lat: 0, lon: 0 }, { lat: 0, lon: 180 }), Math.PI * EARTH_RADIUS_MEAN, 1e-6);
  // Symmetric, zero for the same point.
  assert.equal(haversine({ lat: 12.3, lon: 45.6 }, { lat: 12.3, lon: 45.6 }), 0);
});

test("distance sums segments and ignores gaps between segments", () => {
  const deg = (2 * Math.PI * EARTH_RADIUS_MEAN) / 360;
  close(lineDistance([{ lat: 0, lon: 0 }, { lat: 0.5, lon: 0 }, { lat: 1, lon: 0 }]), deg, 1e-6);
  const s = journeyStats([[{ lat: 0, lon: 0 }, { lat: 0.001, lon: 0 }], [{ lat: 0.01, lon: 0 }, { lat: 0.011, lon: 0 }]]);
  close(s.distanceM, 2 * deg * 0.001, 1e-6, "the 0.009° gap between segments is not counted");
});

test("elevation gain with a 3 m hysteresis, hand-computed", () => {
  assert.equal(ELEVATION_THRESHOLD_M, 3);
  // 100 → 110 (gain 10) → 100 (loss 10), with 1–2 m wobbles that must not count.
  assert.deepEqual(elevationChange([100, 101, 102, 105, 104, 110, 106, 100]), { gain: 10, loss: 10 });
  // Pure noise of ±2 m around 50: nothing.
  assert.deepEqual(elevationChange([50, 52, 50, 48, 50, 52, 50, 48, 50]), { gain: 0, loss: 0 });
  // Monotonic climb 0..30 in 1 m steps: 30 m.
  assert.deepEqual(elevationChange(Array.from({ length: 31 }, (_, i) => i)), { gain: 30, loss: 0 });
  // Two hills: 0→20→5→25→0: gain 20 + 20 = 40, loss 15 + 25 = 40.
  assert.deepEqual(elevationChange([0, 10, 20, 12, 5, 15, 25, 10, 0]), { gain: 40, loss: 40 });
  // A final rise of exactly the threshold counts; below it does not.
  assert.deepEqual(elevationChange([0, 3]), { gain: 3, loss: 0 });
  assert.deepEqual(elevationChange([0, 2.9]), { gain: 0, loss: 0 });
});

test("journey stats: no elevation → unknown, not zero; duration from timestamps", () => {
  const s = journeyStats([[{ lat: 0, lon: 0, time: "2026-01-01T10:00:00Z" }, { lat: 0, lon: 0.01, time: "2026-01-01T10:42:30Z" }]]);
  assert.equal(s.gainM, null);
  assert.equal(s.lossM, null);
  assert.equal(s.durationS, 42 * 60 + 30);
  assert.equal(s.startTime, "2026-01-01T10:00:00.000Z");
  const n = journeyStats([[{ lat: 0, lon: 0 }, { lat: 0, lon: 0.01 }]]);
  assert.equal(n.durationS, null);
  const e = journeyStats([[{ lat: 0, lon: 0, ele: 10 }, { lat: 0, lon: 0.01, ele: 20 }, { lat: 0, lon: 0.02 }]]);
  assert.equal(e.gainM, 10);
  assert.equal(e.maxEleM, 20);
});

test("printed figures are locale-independent", () => {
  assert.equal(formatDistance(21097.5, "km"), "21.1 km");
  assert.equal(formatDistance(5000, "km"), "5.00 km");
  assert.equal(formatDistance(42195, "mi"), "26.2 mi");
  assert.equal(formatDistance(1234567, "km"), "1 235 km");
  assert.equal(formatElevation(1234.4, "km"), "1 234 m");
  assert.equal(formatElevation(100, "mi"), "328 ft");
  assert.equal(formatDuration(3725), "1:02:05");
  assert.equal(formatDuration(59.6), "1:00");
  assert.equal(formatCoordinates(40.78309, -73.97117), "40.7831° N · 73.9712° W");
  assert.equal(formatDms(-33.9249, 18.4241), "33°55′30″S 18°25′27″E");
  assert.equal(formatDate("2026-05-01T06:00:00Z"), "1 May 2026");
  assert.equal(formatScale(24987), "1:25 000");
});
