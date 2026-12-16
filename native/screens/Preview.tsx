/**
 * The finished artwork: preview, the print-quality check for the chosen size, save, export a digital PNG, and
 * "Order a print" (handed to the commerce integration point, native/order).
 */
import { useMemo, useRef, useState } from "react";
import { Alert, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { compositionExtent, groundSpan, type Composition } from "../../shared/geo/composition";
import { formatDistance } from "../../shared/geo/format";
import { emptyGeo, type GeoData } from "../../shared/geo/osm";
import { pageInches, printArea, printSize } from "../../shared/geo/print";
import { checkQuality, type QualityReport } from "../../shared/geo/quality";
import { compose } from "../../shared/geo/scene";
import { useAreaData } from "../geoData";
import { Poster, posterWidth, type SvgHandle } from "../MapView";
import { useNav } from "../nav";
import { saveArtwork } from "../storage";
import { area, updateDraft, useArea, useDraft, useSettings } from "../state";
import { C } from "../theme";
import { Attribution, Header, Note, PrimaryButton, Screen, Section } from "../ui";

/** The quality report for a composition at its own size, 300 ppi (vector: composing is cheap at any size). */
export function qualityFor(c: Composition, geo: GeoData | null): QualityReport | null {
  try {
    const a = printArea(printSize(c.sizeId), c.orientation, 300);
    return checkQuality(c, compose(c, geo ?? emptyGeo(compositionExtent(c).bbox), a, { tolerancePx: 2 }), a);
  } catch {
    return null;
  }
}

/** Remember where the map data came from, so the artwork can be re-fetched and re-rendered later. */
export function withSource(c: Composition, geo: GeoData | null): Composition {
  if (!geo || !geo.query) return c;
  return { ...c, source: { ...c.source, overpassQuery: geo.query, fetchedBBox: geo.bbox, fetchedAt: geo.fetchedAt, ...(geo.osmBase ? { osmBase: geo.osmBase } : {}) } };
}

export function PreviewScreen() {
  const nav = useNav();
  const c = useDraft();
  const a = useArea();
  const { units } = useSettings();
  const { width } = useWindowDimensions();
  const svg = useRef<SvgHandle>(null);
  const [saved, setSaved] = useState(false);
  useAreaData(c);
  const q = useMemo(() => (c ? qualityFor(c, a.geo) : null), [c, a.geo]);
  if (!c) return null;
  const size = printSize(c.sizeId);
  const page = pageInches(size, c.orientation);
  const save = async () => {
    const doc = withSource(c, a.geo);
    updateDraft(() => doc);
    await saveArtwork(doc, area.get().packed);
    setSaved(true);
  };
  const exportPng = () => {
    const w = 2400;
    const h = Math.round((w * page.heightIn) / page.widthIn);
    if (!svg.current?.toDataURL) return Alert.alert("Export", "Exporting is not available here.");
    svg.current.toDataURL(
      async (base64) => {
        const f = new File(Paths.cache, `${(c.text.title || "routeprint").replace(/[^A-Za-z0-9]+/g, "-")}-${w}x${h}.png`);
        if (f.exists) f.delete();
        f.create();
        await f.write(base64, { encoding: "base64" });
        if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri, { mimeType: "image/png", dialogTitle: "Save or share your artwork" });
      },
      { width: w, height: h },
    );
  };
  return (
    <View style={{ flex: 1 }}>
      <Header title="Preview" subtitle={`${size.label} · ${c.orientation}`} />
      <Screen
        visualWidth={width - 64}
        visual={(area) => <Poster c={c} geo={a.geo} width={area.height === Infinity ? area.width : posterWidth(c, area)} svgRef={svg} />}
        footer={
          <>
            <PrimaryButton secondary label={saved ? "Saved ✓" : "Save"} onPress={save} />
            <PrimaryButton label="Order a print" onPress={async () => (await save(), nav.push({ name: "order", compositionId: c.id }))} />
          </>
        }
      >
        <Attribution />
        {a.loading ? <Note>Loading OpenStreetMap data…</Note> : null}
        {a.error ? <Note tone="bad">{a.error}</Note> : null}
        <Section title="Print quality">
          {q ? (
            <View style={styles.card}>
              <Text style={[styles.level, { color: q.level === "good" ? C.good : q.level === "warn" ? C.warn : C.bad }]}>{q.level === "good" ? "Good to print" : q.level === "warn" ? "Printable, with a note" : "Not recommended"}</Text>
              <Text style={styles.line}>Vector artwork: sharp at {size.label} (and any size).</Text>
              <Text style={styles.line}>
                Scale {q.scale} · {formatDistance(groundSpan(c), units)} across · {q.features} map features
              </Text>
              {q.warnings.map((w) => (
                <Text key={w.code} style={[styles.line, { color: C.warn }]}>
                  • {w.message}
                </Text>
              ))}
            </View>
          ) : null}
        </Section>
        <Section title="Digital copy">
          <PrimaryButton secondary label="Export PNG" onPress={exportPng} />
          <Note>A 2400-pixel PNG for screens and sharing. Print files are made at full resolution when you order.</Note>
        </Section>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 12, padding: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  level: { fontSize: 17, fontWeight: "700", marginBottom: 6 },
  line: { fontSize: 14, color: C.ink, marginTop: 3, lineHeight: 19 },
});
