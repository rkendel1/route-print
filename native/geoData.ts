/**
 * Getting OpenStreetMap data for the draft from RoutePrint's server (geo:features), which fetches it from Overpass
 * once and caches it for everyone. Asks for more than the frame (half again on each side), so panning a little does
 * not fetch again, and drops to a lighter detail level when the area is too large for the one chosen.
 */
import { useCallback, useEffect, useRef } from "react";
import { useAction } from "@feltdb/feltkit/native";
import { api } from "../feltkit/_generated/api";
import { contains, expand, type BBox } from "../shared/geo/bbox";
import { compositionExtent, type Composition } from "../shared/geo/composition";
import { haversine } from "../shared/geo/mercator";
import { MAX_SPAN_M, unpackGeo, type Detail, type PackedGeo } from "../shared/geo/osm";
import { area } from "./state";

export function groundSize(b: BBox): number {
  const midLat = (b.south + b.north) / 2;
  return Math.max(haversine({ lat: midLat, lon: b.west }, { lat: midLat, lon: b.east }), haversine({ lat: b.south, lon: b.west }, { lat: b.north, lon: b.west }));
}

/** The box to request for a composition, and the detail that box allows. */
export function requestFor(c: Composition): { bbox: BBox; detail: Detail } {
  const needed = compositionExtent(c).bbox;
  let detail: Detail = c.detail;
  const order: Detail[] = ["high", "medium", "low"];
  while (groundSize(needed) > MAX_SPAN_M[detail] * 1.5 && detail !== "low") detail = order[order.indexOf(detail) + 1]!;
  for (const grow of [0.5, 0.25, 0.05]) {
    const b = expand(needed, grow);
    if (groundSize(b) <= MAX_SPAN_M[detail] * 1.55) return { bbox: b, detail };
  }
  return { bbox: needed, detail };
}

/** Keeps `area` (state.ts) loaded for `c`. Call from the screens that show the map. */
export function useAreaData(c: Composition | null): { reload(): void } {
  const features = useAction(api.geo.features);
  const inflight = useRef<string | null>(null);
  const load = useCallback(
    async (force = false) => {
      if (!c) return;
      const cur = area.get();
      const needed = compositionExtent(c).bbox;
      const { bbox, detail } = requestFor(c);
      if (!force && cur.geo && cur.geo.detail === detail && contains(cur.geo.bbox, needed)) return;
      const key = JSON.stringify([bbox, detail]);
      if (inflight.current === key) return;
      inflight.current = key;
      area.set({ ...cur, loading: true, error: null });
      try {
        const r = await features.run({ bbox, detail });
        const packed = JSON.parse(r.geo) as PackedGeo;
        area.set({ geo: unpackGeo(packed), packed, loading: false, error: null });
      } catch (e) {
        area.set({ ...area.get(), loading: false, error: e instanceof Error ? e.message : String(e) });
      } finally {
        inflight.current = null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [c?.view.center.lat, c?.view.center.lon, c?.view.span, c?.detail, c?.sizeId, c?.orientation, c?.style],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);
  return { reload: () => void load(true) };
}

/** Put saved map data in place (reopening an artwork). */
export function setStoredArea(packed: PackedGeo | null) {
  area.set(packed ? { geo: unpackGeo(packed), packed, loading: false, error: null } : { geo: null, packed: null, loading: false, error: null });
}
