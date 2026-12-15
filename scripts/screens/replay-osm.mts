// A local OpenStreetMap replay for the screenshot harness: answers RoutePrint's server with REAL Nominatim and Overpass
// responses recorded by scripts/real-data.mts (.feltkit/osm-replay), so the screenshots show real places without the
// harness calling OSM. Point the server at it with ROUTEPRINT_NOMINATIM_URL / ROUTEPRINT_OVERPASS_URL.
//   search   the recorded search with the same text (case-insensitive), else [] (and a miss is logged)
//   reverse  the recorded reverse nearest the point, within 3 km, else Nominatim's "Unable to geocode"
//   overpass the recorded feature query (same detail preferred) whose box covers the requested box, else the one that
//            overlaps it most; the engine clips to the frame, so a larger recorded area gives the same streets.
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { haversine } from "../../shared/geo/mercator.ts";
import { HIGHWAYS, type Detail } from "../../shared/geo/osm.ts";
import { REPLAY, type Exchange } from "../lib/osm-live.mts";

type Box = { south: number; west: number; north: number; east: number };
const boxOf = (q: string): Box | null => {
  const m = /\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\)/.exec(q);
  return m ? { south: +m[1]!, west: +m[2]!, north: +m[3]!, east: +m[4]! } : null;
};
const detailOf = (q: string) => {
  const hw = /way\["highway"~"\^\(([^)]*)\)\$"\]/.exec(q)?.[1];
  return (Object.keys(HIGHWAYS) as Detail[]).find((d) => HIGHWAYS[d].join("|") === hw) ?? "custom";
};
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.north, b.north) - Math.max(a.south, b.south)) * Math.max(0, Math.min(a.east, b.east) - Math.max(a.west, b.west));

export function startReplay(): Promise<{ url: string; misses: string[]; served: string[]; close(): void }> {
  const all = readdirSync(REPLAY).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(REPLAY, f), "utf8")) as Exchange);
  const searches = all.filter((e) => e.url.includes("/search?"));
  const reverses = all.filter((e) => e.url.includes("/reverse?"));
  const features = all.filter((e) => e.body && decodeURIComponent(e.body.replace(/\+/g, " ")).includes("out geom qt")).map((e) => {
    const q = new URLSearchParams(e.body!).get("data") ?? "";
    return { e, box: boxOf(q), detail: detailOf(q) };
  }).filter((f) => f.box);
  const misses: string[] = [];
  const served: string[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const url = new URL(req.url!, "http://x");
      res.setHeader("content-type", "application/json");
      const send = (ex: Exchange | undefined, label: string, fallback: string) => {
        (ex ? served : misses).push(label);
        res.end(ex ? ex.text : fallback);
      };
      if (url.pathname === "/search") {
        const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
        return send(searches.find((s) => (new URL(s.url).searchParams.get("q") ?? "").trim().toLowerCase() === q), `search ${q}`, "[]");
      }
      if (url.pathname === "/reverse") {
        const p = { lat: Number(url.searchParams.get("lat")), lon: Number(url.searchParams.get("lon")) };
        const near = reverses
          .map((r) => ({ r, d: haversine(p, { lat: Number(new URL(r.url).searchParams.get("lat")), lon: Number(new URL(r.url).searchParams.get("lon")) }) }))
          .filter((x) => x.d < 3000)
          .sort((a, b) => a.d - b.d)[0];
        return send(near?.r, `reverse ${p.lat},${p.lon}`, '{"error":"Unable to geocode"}');
      }
      if (url.pathname === "/interpreter") {
        const q = new URLSearchParams(body).get("data") ?? "";
        const want = boxOf(q);
        const detail = detailOf(q);
        if (!want) return send(undefined, "overpass (no box)", '{"elements":[]}');
        const ranked = features
          .map((f) => ({ f, covers: f.box!.south <= want.south && f.box!.west <= want.west && f.box!.north >= want.north && f.box!.east >= want.east, o: overlap(f.box!, want) }))
          .filter((x) => x.o > 0)
          .sort((a, b) => Number(b.covers) - Number(a.covers) || Number(b.f.detail === detail) - Number(a.f.detail === detail) || b.o - a.o);
        return send(ranked[0]?.f.e, `overpass ${detail} ${JSON.stringify(want)}`, '{"elements":[]}');
      }
      res.statusCode = 404;
      res.end("{}");
    });
  });
  return new Promise((r) =>
    server.listen(0, "127.0.0.1", () => r({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, misses, served, close: () => server.close() })),
  );
}
