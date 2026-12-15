import { test } from "node:test";
import assert from "node:assert/strict";
import { GpxError, journeyLines, MAX_GPX_BYTES, MAX_GPX_POINTS, parseGpx, writeGpx } from "../shared/geo/gpx.js";
import { parseXml, XmlError } from "../shared/geo/xml.js";

const wrap = (body: string, attrs = 'version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"') => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx ${attrs}>${body}</gpx>`;

test("a track with two segments, elevation and time", () => {
  const g = parseGpx(
    wrap(`<metadata><name>Morning run</name><time>2026-05-01T06:00:00Z</time></metadata>
<trk><name>Run</name><type>running</type>
 <trkseg><trkpt lat="51.5" lon="-0.1"><ele>10.5</ele><time>2026-05-01T06:00:00Z</time></trkpt><trkpt lat="51.501" lon="-0.1"><ele>12</ele><time>2026-05-01T06:00:30Z</time></trkpt></trkseg>
 <trkseg><trkpt lat="51.502" lon="-0.1"><ele>13</ele><time>2026-05-01T06:05:00Z</time></trkpt></trkseg>
</trk>`),
  );
  assert.equal(g.name, "Morning run");
  assert.equal(g.tracks.length, 1);
  assert.equal(g.tracks[0]!.type, "running");
  assert.equal(g.tracks[0]!.segments.length, 2);
  assert.deepEqual(g.tracks[0]!.segments[0]![0], { lat: 51.5, lon: -0.1, ele: 10.5, time: "2026-05-01T06:00:00.000Z" });
  assert.equal(g.pointCount, 3);
  assert.equal(journeyLines(g).length, 2);
});

test("routes, namespaced (GPX 1.0 prefixed) elements, entities and CDATA", () => {
  const g = parseGpx(
    wrap(
      `<g:rte><g:name><![CDATA[Café & <co>]]></g:name><g:rtept lat="48.85" lon="2.35"/><g:rtept lat="48.86" lon="2.36"></g:rtept></g:rte>`,
      'xmlns:g="http://www.topografix.com/GPX/1/0" version="1.0"',
    ).replace("<gpx ", "<g:gpx ").replace("</gpx>", "</g:gpx>"),
  );
  assert.equal(g.routes.length, 1);
  assert.equal(g.routes[0]!.name, "Café & <co>");
  assert.equal(g.routes[0]!.points.length, 2);
  assert.equal(g.routes[0]!.points[0]!.ele, undefined);
  assert.equal(g.routes[0]!.points[0]!.time, undefined);
});

test("waypoints only: kept as waypoints, and joined in order as the journey line", () => {
  const g = parseGpx(wrap(`<wpt lat="1" lon="2"><name>A &amp; B</name></wpt><wpt lat="1.1" lon="2.1"/><wpt lat="1.2" lon="2.2"/>`));
  assert.equal(g.waypoints.length, 3);
  assert.equal(g.waypoints[0]!.name, "A & B");
  assert.equal(g.tracks.length + g.routes.length, 0);
  assert.deepEqual(journeyLines(g)[0]!.map((p) => p.lat), [1, 1.1, 1.2]);
});

test("missing or broken elevation and time are left out, not invented", () => {
  const g = parseGpx(wrap(`<trk><trkseg><trkpt lat="1" lon="1"><ele></ele><time>not a time</time></trkpt><trkpt lat="1" lon="1.001"><ele>abc</ele></trkpt></trkseg></trk>`));
  const [a, b] = g.tracks[0]!.segments[0]!;
  assert.deepEqual(a, { lat: 1, lon: 1 });
  assert.deepEqual(b, { lat: 1, lon: 1.001 });
});

test("invalid XML is refused with a reason", () => {
  for (const bad of [wrap("<trk><trkseg></trk>"), "<gpx><trk></gpx>", "<gpx>", "<gpx a=1></gpx>", wrap("<wpt lat='1' lon='1'>&nbsp;</wpt>"), `<!DOCTYPE gpx [<!ENTITY x SYSTEM "file:///etc/passwd">]><gpx>&x;</gpx>`]) {
    assert.throws(() => parseGpx(bad), (e: unknown) => e instanceof GpxError && e.code === "invalid_xml", bad);
  }
});

test("empty, not GPX, or no points", () => {
  assert.throws(() => parseGpx(""), (e: unknown) => e instanceof GpxError && e.code === "empty");
  assert.throws(() => parseGpx("   \n"), (e: unknown) => e instanceof GpxError && e.code === "empty");
  assert.throws(() => parseGpx("<kml></kml>"), (e: unknown) => e instanceof GpxError && e.code === "not_gpx");
  assert.throws(() => parseGpx(wrap("<trk><trkseg></trkseg></trk>")), (e: unknown) => e instanceof GpxError && e.code === "empty");
});

test("points without valid coordinates are refused", () => {
  assert.throws(() => parseGpx(wrap(`<trk><trkseg><trkpt lat="95" lon="1"/></trkseg></trk>`)), (e: unknown) => e instanceof GpxError && e.code === "bad_point");
  assert.throws(() => parseGpx(wrap(`<trk><trkseg><trkpt lon="1"/></trkseg></trk>`)), (e: unknown) => e instanceof GpxError && e.code === "bad_point");
});

test("huge files are refused: over the byte limit, and over the point limit", () => {
  assert.throws(() => parseGpx("x".repeat(MAX_GPX_BYTES + 1)), (e: unknown) => e instanceof GpxError && e.code === "too_large");
  const pt = `<trkpt lat="1" lon="1"/>`;
  const body = `<trk><trkseg>${pt.repeat(MAX_GPX_POINTS + 1)}</trkseg></trk>`;
  assert.throws(() => parseGpx(wrap(body)), (e: unknown) => e instanceof GpxError && e.code === "too_many_points");
});

test("writeGpx output parses back to the same points", () => {
  const seg = [{ lat: 40.1234567, lon: -73.7654321, ele: 12.3, time: "2026-01-01T00:00:00.000Z" }, { lat: 40.2, lon: -73.8 }];
  const g = parseGpx(writeGpx({ name: "A < B", segments: [seg], type: "run" }));
  assert.equal(g.tracks[0]!.name, "A < B");
  assert.deepEqual(g.tracks[0]!.segments[0], seg);
});

test("the XML reader rejects mismatches and accepts comments and processing instructions", () => {
  assert.equal(parseXml("<?xml version='1.0'?><!-- hi --><a><b x='1'/>t&#65;&#x42;</a>").text, "tAB");
  assert.throws(() => parseXml("<a></b>"), XmlError);
  assert.throws(() => parseXml("<a/><b/>"), XmlError);
  assert.throws(() => parseXml("text<a/>"), XmlError);
});
