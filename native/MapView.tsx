/**
 * The map on screen, drawn by the same engine as the prints: the composer's Scene (shared/geo/scene.ts) rendered with
 * react-native-svg. No map SDK and no tiles: what you see while adjusting is the artwork's own geometry.
 *
 * InteractiveMap: drag to move, pinch (or +/−) to zoom, arrows to nudge; in draw mode, a tap adds a route point.
 */
import { memo, useMemo, useRef, useState, type Ref } from "react";
import { PanResponder, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
// @ts-ignore FeltKit's build typecheck cannot see native.json modules; `npm run typecheck:native` checks them.
import Svg, { Circle, G, Path, Rect } from "react-native-svg";
import { compositionExtent, pageLayout, type Composition } from "../shared/geo/composition";
import { latFromY, lonFromX, mercX, mercY, type LatLon } from "../shared/geo/mercator";
import { emptyGeo, type GeoData } from "../shared/geo/osm";
import { pageInches, printSize } from "../shared/geo/print";
import { compose, type Scene, type SceneOp } from "../shared/geo/scene";
import { pathData } from "../shared/geo/svg";
import { IconButton } from "./ui";
import { C } from "./theme";

function OpView({ op }: { op: SceneOp }) {
  switch (op.t) {
    case "rect":
      return <Rect x={op.x} y={op.y} width={op.w} height={op.h} fill={op.fill} />;
    case "fill":
      return <Path d={pathData(op.rings, true)} fill={op.fill} fillRule="evenodd" />;
    case "stroke":
      return <Path d={pathData(op.lines)} fill="none" stroke={op.color} strokeWidth={op.width} strokeLinecap="round" strokeLinejoin="round" />;
    case "path":
      return <Path d={op.d} fill={op.fill} />;
    case "circle":
      return <Circle cx={op.cx} cy={op.cy} r={op.r} fill={op.fill ?? "none"} stroke={op.stroke ?? undefined} strokeWidth={op.stroke ? op.width : 0} />;
    case "circleMask":
      return <Path d={`M${op.x} ${op.y}h${op.w}v${op.h}h${-op.w}z M${op.cx - op.r} ${op.cy}a${op.r} ${op.r} 0 1 0 ${2 * op.r} 0a${op.r} ${op.r} 0 1 0 ${-2 * op.r} 0z`} fill={op.fill} fillRule="evenodd" />;
  }
}

/** A composed scene as react-native-svg elements. `crop` shows only part of the page (e.g. the map frame). */
export const SceneView = memo(function SceneView({ scene, width, crop, svgRef }: { scene: Scene; width: number; crop?: { x: number; y: number; w: number; h: number }; svgRef?: Ref<SvgHandle> }) {
  const vb = crop ?? { x: 0, y: 0, w: scene.width, h: scene.height };
  return (
    <Svg ref={svgRef as never} width={width} height={(width * vb.h) / vb.w} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}>
      {scene.ops.map((op, i) => (
        <OpView key={i} op={op} />
      ))}
    </Svg>
  );
});

/** Compose `c` for a screen `width` px wide (the whole page). Strokes are kept visible (≥ 0.45 px) on screen. */
export function useScene(c: Composition | null, geo: GeoData | null, width: number): Scene | null {
  return useMemo(() => {
    if (!c) return null;
    const page = pageInches(printSize(c.sizeId), c.orientation);
    const w = Math.round(width);
    const h = Math.round((w * page.heightIn) / page.widthIn);
    try {
      return compose(c, geo ?? emptyGeo(compositionExtent(c).bbox), { widthPx: w, heightPx: h, widthIn: page.widthIn, heightIn: page.heightIn }, { minStrokePx: 0.45, tolerancePx: 0.5 });
    } catch {
      return null;
    }
  }, [c, geo, width]);
}

/** What react-native-svg's Svg ref offers for exporting: a PNG of the drawing, base64, at a chosen size. */
export interface SvgHandle {
  toDataURL(callback: (base64: string) => void, options?: { width: number; height: number }): void;
}

/** The width at which `c`'s whole page fits inside `size`. */
export function posterWidth(c: Composition, size: { width: number; height: number }): number {
  const page = pageInches(printSize(c.sizeId), c.orientation);
  return Math.floor(Math.min(size.width, (size.height * page.widthIn) / page.heightIn));
}

export function Poster({ c, geo, width, svgRef }: { c: Composition; geo: GeoData | null; width: number; svgRef?: Ref<SvgHandle> }) {
  const scene = useScene(c, geo, width);
  if (!scene) return <View style={{ width, height: width * 1.33, backgroundColor: C.line }} />;
  return (
    <View style={styles.poster}>
      <SceneView scene={scene} width={width} svgRef={svgRef} />
    </View>
  );
}

interface Props {
  c: Composition;
  geo: GeoData | null;
  width: number;
  onChange(view: Composition["view"]): void;
  /** Draw mode: taps add points. */
  onTap?(p: LatLon): void;
  loading?: boolean;
}

const dist = (e: GestureResponderEvent) => {
  const t = e.nativeEvent.touches;
  return t.length >= 2 ? Math.hypot(t[0]!.pageX - t[1]!.pageX, t[0]!.pageY - t[1]!.pageY) : 0;
};

/** The map frame of the composition, large, with gestures. Commits the new view when a gesture ends. */
export function InteractiveMap({ c, geo, width, onChange, onTap, loading }: Props) {
  const L = pageLayout(c);
  // Render the whole page at a scale where the frame is `width` wide, and show only the frame.
  const pageW = (width * L.page.w) / L.frame.w;
  const scene = useScene(c, geo, pageW);
  const [drag, setDrag] = useState({ dx: 0, dy: 0, k: 1 });
  const g = useRef({ startDist: 0, moved: false, k: 1, dx: 0, dy: 0 });
  const live = useRef({ c, onChange, onTap });
  live.current = { c, onChange, onTap };
  const frameH = (width * L.frame.h) / L.frame.w;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          g.current = { startDist: dist(e), moved: false, k: 1, dx: 0, dy: 0 };
        },
        onPanResponderMove: (e, s) => {
          const d = dist(e);
          if (d && !g.current.startDist) g.current.startDist = d;
          const k = d && g.current.startDist ? d / g.current.startDist : g.current.k;
          if (Math.abs(s.dx) + Math.abs(s.dy) > 4 || k !== 1) g.current.moved = true;
          g.current = { ...g.current, k, dx: s.dx, dy: s.dy };
          setDrag({ dx: s.dx, dy: s.dy, k });
        },
        onPanResponderRelease: (e) => {
          const { c, onChange, onTap } = live.current;
          const { merc } = compositionExtent(c);
          const mpp = (merc.maxX - merc.minX) / width; // Mercator metres per screen pixel
          if (!g.current.moved) {
            if (onTap) {
              const x = merc.minX + e.nativeEvent.locationX * mpp;
              const y = merc.maxY - e.nativeEvent.locationY * mpp;
              onTap({ lat: latFromY(y), lon: lonFromX(x) });
            }
          } else {
            const cx = mercX(c.view.center.lon) - g.current.dx * mpp;
            const cy = mercY(c.view.center.lat) + g.current.dy * mpp;
            const span = Math.min(Math.max(c.view.span / g.current.k, 150), 400_000);
            onChange({ center: { lat: latFromY(cy), lon: lonFromX(cx) }, span });
          }
          setDrag({ dx: 0, dy: 0, k: 1 });
        },
        onPanResponderTerminate: () => setDrag({ dx: 0, dy: 0, k: 1 }),
      }),
    [width],
  );

  const zoom = (f: number) => onChange({ ...c.view, span: Math.min(Math.max(c.view.span / f, 150), 400_000) });
  const nudge = (fx: number, fy: number) => {
    const s = c.view.span * 0.15;
    onChange({ ...c.view, center: { lat: latFromY(mercY(c.view.center.lat) + fy * s), lon: lonFromX(mercX(c.view.center.lon) + fx * s) } });
  };
  const unit = pageW / L.page.w;
  const crop = { x: L.frame.x * unit, y: L.frame.y * unit, w: L.frame.w * unit, h: L.frame.h * unit };
  return (
    <View>
      <View style={[styles.mapBox, { width, height: frameH }]} {...responder.panHandlers}>
        <View style={{ transform: [{ translateX: drag.dx }, { translateY: drag.dy }, { scale: drag.k }] }} pointerEvents="none">
          {scene ? <SceneView scene={scene} width={width} crop={crop} /> : null}
        </View>
        {loading ? (
          <View style={styles.loading} pointerEvents="none">
            <Text style={styles.loadingText}>Loading OpenStreetMap data…</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.controls}>
        <IconButton label="Zoom out" path="M5 12h14" onPress={() => zoom(1 / 1.3)} filled />
        <IconButton label="Zoom in" path="M12 5v14M5 12h14" onPress={() => zoom(1.3)} filled />
        <View style={{ flex: 1 }} />
        <IconButton label="Move west" path="m15 5-7 7 7 7" onPress={() => nudge(-1, 0)} filled />
        <IconButton label="Move north" path="m5 15 7-7 7 7" onPress={() => nudge(0, 1)} filled />
        <IconButton label="Move south" path="m5 9 7 7 7-7" onPress={() => nudge(0, -1)} filled />
        <IconButton label="Move east" path="m9 5 7 7-7 7" onPress={() => nudge(1, 0)} filled />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  poster: { shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4, alignSelf: "center", backgroundColor: "#fff" },
  mapBox: { overflow: "hidden", borderRadius: 6, backgroundColor: C.line, alignSelf: "center" },
  loading: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 8, backgroundColor: "rgba(255,255,255,0.85)" },
  loadingText: { textAlign: "center", color: C.muted, fontSize: 13 },
  controls: { flexDirection: "row", gap: 6, marginTop: 8, alignItems: "center" },
});
