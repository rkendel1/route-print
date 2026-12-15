import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, statSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "@feltdb/feltkit/testing";
import { api } from "../feltkit/_generated/api.js";
import { OVERTURE_RELEASE, readWkb, retrying, segmentKind, waterKind, type OvertureIndex } from "../shared/mapdata/overture.js";
import { unpackGeo } from "./server-helpers.js";

const FIXTURES = join(process.cwd(), "tests/fixtures/overture");

/** A static file server that answers HEAD and byte-range GETs, as cloud storage does. */
async function rangeServer(): Promise<{ url: string; ranges: string[]; close(): void }> {
  const ranges: string[] = [];
  const server = createServer((req, res) => {
    const file = join(FIXTURES, decodeURIComponent((req.url ?? "/").slice(1)));
    let bytes: Buffer;
    try {
      bytes = readFileSync(file);
    } catch {
      res.writeHead(404).end();
      return;
    }
    const m = /^bytes=(\d+)-(\d+)?$/.exec(req.headers.range ?? "");
    if (req.method === "HEAD") return void res.writeHead(200, { "content-length": bytes.length }).end();
    if (!m) return void res.writeHead(200, { "content-length": bytes.length }).end(bytes);
    const start = Number(m[1]);
    const end = m[2] ? Math.min(Number(m[2]), bytes.length - 1) : bytes.length - 1;
    ranges.push(`${req.url} ${start}-${end}`);
    res.writeHead(206, { "content-range": `bytes ${start}-${end}/${bytes.length}`, "content-length": end - start + 1 }).end(bytes.subarray(start, end + 1));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}`, ranges, close: () => server.close() };
}

test("WKB and classification: lines, polygons with holes; tunnels, bays and pools are not drawn", () => {
  // LineString (0,0)-(1,2), little-endian.
  const b = Buffer.alloc(1 + 4 + 4 + 32);
  b.writeUInt8(1, 0);
  b.writeUInt32LE(2, 1);
  b.writeUInt32LE(2, 5);
  [0, 0, 1, 2].forEach((v, i) => b.writeDoubleLE(v, 9 + i * 8));
  assert.deepEqual(readWkb(new Uint8Array(b)), { kind: "line", parts: [[0, 0, 1, 2]] });
  const row = (o: object) => ({ id: "x", geometry: new Uint8Array(), bbox: { xmin: 0, xmax: 0, ymin: 0, ymax: 0 }, ...o });
  assert.equal(segmentKind(row({ subtype: "road", class: "footway" }), "medium"), null, "paths only at high detail");
  assert.equal(segmentKind(row({ subtype: "road", class: "footway" }), "high"), "path");
  assert.equal(segmentKind(row({ subtype: "road", class: "footway", subclass: "sidewalk" }), "high"), null, "sidewalks would double every street");
  assert.equal(segmentKind(row({ subtype: "road", class: "footway", subclass: "crosswalk" }), "high"), null);
  assert.equal(segmentKind(row({ subtype: "rail", class: "standard_gauge", rail_flags: [{ values: ["is_tunnel"], between: null }] }), "high"), null);
  assert.equal(waterKind(row({ subtype: "physical", class: "bay" }), false, "high"), null);
  assert.equal(waterKind(row({ subtype: "human_made", class: "swimming_pool" }), false, "high"), null);
  assert.equal(waterKind(row({ subtype: "ocean", class: "ocean" }), false, "high"), "water");
});

test("map data from an Overture release: only the touched row groups are read; OSM ids, names and holes kept", async () => {
  const files = await rangeServer();
  const index: OvertureIndex = {
    release: OVERTURE_RELEASE,
    base: files.url,
    built: "test",
    files: (
      [
        ["theme=transportation/type=segment", "segment", 5],
        ["theme=base/type=water", "water", 4],
        ["theme=base/type=land_use", "land_use", 2],
        ["theme=base/type=land", "land", 1],
      ] as const
    ).map(([type, name, rows]) => ({ type, key: `${name}.parquet`, bytes: statSync(join(FIXTURES, `${name}.parquet`)).size, groups: [[-74.02, 39.99, -73.98, 40.02, 0, rows] as [number, number, number, number, number, number]] })),
  };
  const dir = mkdtempSync(join(tmpdir(), "routeprint-overture-"));
  writeFileSync(join(dir, "index.json"), JSON.stringify(index));
  Object.assign(process.env, { ROUTEPRINT_MAPDATA: "overture", ROUTEPRINT_OVERTURE_INDEX: join(dir, "index.json") });
  const t = await createTestApp();
  try {
    const bbox = { south: 39.99, west: -74.01, north: 40.01, east: -73.99 };
    const f1 = await t.action(api.geo.features, { bbox, detail: "medium" });
    const geo = unpackGeo(JSON.parse(f1.geo));
    assert.equal(f1.cached, false);
    assert.match(geo.query, new RegExp(`^overture:${OVERTURE_RELEASE.replace(/\./g, "\\.")} bbox=`));
    assert.equal(geo.osmBase, `Overture Maps ${OVERTURE_RELEASE}`);
    // Roads keep their OSM way ids and names; the footway is not at medium detail; the rail tunnel is not drawn.
    assert.deepEqual(geo.lines.map((l) => [l.id, l.kind, l.name ?? null]), [[11, "primary", "Main Street"], [12, "residential", "Elm Street"], [15, "rail", null]]);
    // Water: the lake (with its island hole) and the ocean; not the bay outline or the swimming pool.
    const water = geo.areas.filter((a) => a.kind === "water");
    assert.deepEqual(water.map((a) => [a.id, a.rings.length]), [["ow2", 1], ["w21", 2]]);
    // The park multipolygon is two areas (never filled against each other); residential land use is not drawn.
    assert.deepEqual(geo.areas.filter((a) => a.kind === "park").map((a) => a.id), ["r31", "r31"]);
    assert.deepEqual(geo.areas.filter((a) => a.kind === "wood").map((a) => a.id), ["w41"]);
    // Polygons are cut to the area (padded 2%): the ocean does not carry its outline beyond the frame.
    for (const a of geo.areas) for (const r of a.rings) for (let i = 0; i < r.length; i += 2) assert.ok(r[i]! >= -74.0105 && r[i]! <= -73.9895 && r[i + 1]! >= 39.9895 && r[i + 1]! <= 40.0105, `${a.id} point ${r[i]},${r[i + 1]}`);
    assert.ok(files.ranges.length > 0, "read with byte ranges");
    // A release never changes: the same area again comes from FeltDB, with no reads.
    const before = files.ranges.length;
    const f2 = await t.action(api.geo.features, { bbox, detail: "medium" });
    assert.equal(f2.cached, true);
    assert.equal(files.ranges.length, before);
  } finally {
    await t.close?.();
    files.close();
    delete process.env.ROUTEPRINT_OVERTURE_INDEX;
    delete process.env.ROUTEPRINT_MAPDATA;
  }
});

test("reads retry a dropped connection or a 5xx, never a 4xx", async () => {
  let calls = 0;
  const flaky = retrying(async () => {
    calls++;
    if (calls === 1) throw new TypeError("fetch failed");
    if (calls === 2) return new Response("", { status: 503 });
    return new Response("ok", { status: 206 });
  }, [1, 1]);
  assert.equal((await flaky("https://x/y")).status, 206);
  assert.equal(calls, 3);
  let n = 0;
  const missing = retrying(async () => (n++, new Response("", { status: 404 })), [1, 1]);
  assert.equal((await missing("https://x/y")).status, 404);
  assert.equal(n, 1);
  const down = retrying(async () => { throw new TypeError("fetch failed"); }, [1, 1]);
  await assert.rejects(down("https://x/y"), /fetch failed/);
});
