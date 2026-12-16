/** Choose the look: style, size and orientation, colours, and (for journeys) the route's colour and weight. */
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { type Composition } from "../../shared/geo/composition";
import { PRINT_SIZES } from "../../shared/geo/print";
import { STYLES, STYLE_IDS, type StyleId } from "../../shared/geo/styles";
import { useAreaData } from "../geoData";
import { useDesktop } from "../layout";
import { Poster, posterWidth } from "../MapView";
import { useNav } from "../nav";
import { updateDraft, useArea, useDraft } from "../state";
import { C } from "../theme";
import { Attribution, Chip, Header, PrimaryButton, Screen, Section } from "../ui";

const SWATCHES: Record<string, string[]> = {
  background: ["#ffffff", "#f3ecdf", "#fbf6ee", "#0f0f10", "#1e2a3a", "#e9efe9"],
  ink: ["#141414", "#1f3354", "#7a2e2e", "#2f4f3a", "#f4f4f2", "#b07d2b"],
  water: ["#d9dde0", "#c4d5da", "#8ec5e6", "#1e4a66", "#2a2c30", "#e8e1d3"],
  route: ["#e4572e", "#a8322d", "#ff6a3d", "#f2a541", "#2b6cb0", "#1c1c1c"],
};

function Swatches({ k, c }: { k: keyof typeof SWATCHES; c: Composition }) {
  const current = (c.colors as Record<string, string | undefined>)[k] ?? (k === "route" ? c.journey?.color : undefined);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
      <Pressable onPress={() => updateDraft((d) => (k === "route" && d.journey ? { ...d, journey: { ...d.journey, color: undefined } } : { ...d, colors: { ...d.colors, [k]: undefined } }))} style={[styles.swatch, styles.auto, !current && styles.swatchOn]} accessibilityLabel={`${k}: style default`}>
        <Text style={{ fontSize: 10, color: C.muted }}>Style</Text>
      </Pressable>
      {SWATCHES[k]!.map((hex) => (
        <Pressable key={hex} onPress={() => updateDraft((d) => (k === "route" && d.journey ? { ...d, journey: { ...d.journey, color: hex } } : { ...d, colors: { ...d.colors, [k]: hex } }))} style={[styles.swatch, { backgroundColor: hex }, current === hex && styles.swatchOn]} accessibilityLabel={`${k} ${hex}`} />
      ))}
    </View>
  );
}

export function StyleScreen() {
  const nav = useNav();
  const c = useDraft();
  const a = useArea();
  const { width } = useWindowDimensions();
  const desktop = useDesktop();
  useAreaData(c);
  if (!c) return null;
  const cardW = desktop ? (400 - 52 - 12) / 2 : (width - 32 - 12) / 2;
  const pick = (id: StyleId) => updateDraft((d) => ({ ...d, style: id, typography: STYLES[id].typography, colors: {} }));
  return (
    <View style={{ flex: 1 }}>
      <Header title="Style" subtitle={c.text.title} />
      <Screen visual={desktop ? (size) => <Poster c={c} geo={a.geo} width={posterWidth(c, size)} /> : undefined} footer={<PrimaryButton label="Next: text" onPress={() => nav.push({ name: "text" })} />}>
        <Section title="Style">
          <View style={styles.grid}>
            {STYLE_IDS.map((id) => (
              <Pressable key={id} onPress={() => pick(id)} style={[styles.styleCard, { width: cardW }, c.style === id && styles.styleOn]} accessibilityRole="button" accessibilityLabel={STYLES[id].name} accessibilityState={{ selected: c.style === id }}>
                <Poster c={{ ...c, style: id, typography: STYLES[id].typography, colors: c.style === id ? c.colors : {} }} geo={a.geo} width={cardW - 16} />
                <Text style={styles.styleName}>{STYLES[id].name}</Text>
                <Text style={styles.styleDesc} numberOfLines={2}>
                  {STYLES[id].description}
                </Text>
              </Pressable>
            ))}
          </View>
          <Attribution />
        </Section>
        <Section title="Print size">
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {PRINT_SIZES.filter((s, i, all) => all.findIndex((o) => o.label === s.label) === i).map((s) => (
              <Chip key={s.id} label={s.label} selected={PRINT_SIZES.find((p) => p.id === c.sizeId)?.label === s.label} onPress={() => updateDraft((d) => ({ ...d, sizeId: s.id }))} />
            ))}
          </View>
          <View style={{ flexDirection: "row" }}>
            <Chip label="Portrait" selected={c.orientation === "portrait"} onPress={() => updateDraft((d) => ({ ...d, orientation: "portrait" }))} />
            <Chip label="Landscape" selected={c.orientation === "landscape"} onPress={() => updateDraft((d) => ({ ...d, orientation: "landscape" }))} />
          </View>
        </Section>
        <Section title="Background">
          <Swatches k="background" c={c} />
        </Section>
        <Section title="Streets">
          <Swatches k="ink" c={c} />
        </Section>
        <Section title="Water">
          <Swatches k="water" c={c} />
        </Section>
        {c.mode === "journey" && c.journey ? (
          <Section title="Route">
            <Swatches k="route" c={c} />
            <View style={{ flexDirection: "row" }}>
              {[
                { w: 2, label: "Fine" },
                { w: 3, label: "Medium" },
                { w: 4.5, label: "Bold" },
              ].map((o) => (
                <Chip key={o.w} label={o.label} selected={c.journey!.width === o.w} onPress={() => updateDraft((d) => ({ ...d, journey: { ...d.journey!, width: o.w } }))} />
              ))}
              <Chip label={c.journey.markers ? "Start/end markers: on" : "Start/end markers: off"} selected={c.journey.markers} onPress={() => updateDraft((d) => ({ ...d, journey: { ...d.journey!, markers: !d.journey!.markers } }))} />
            </View>
          </Section>
        ) : null}
        <Section title="Layers">
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {(["water", "parks", "rail", "paths"] as const).map((k) => (
              <Chip key={k} label={`${k[0]!.toUpperCase()}${k.slice(1)}`} selected={c.show[k]} onPress={() => updateDraft((d) => ({ ...d, show: { ...d.show, [k]: !d.show[k] } }))} />
            ))}
          </View>
        </Section>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  styleCard: { backgroundColor: C.card, borderRadius: 14, padding: 8, borderWidth: 2, borderColor: "transparent" },
  styleOn: { borderColor: C.accent },
  styleName: { fontSize: 15, fontWeight: "600", color: C.ink, marginTop: 8 },
  styleDesc: { fontSize: 12, color: C.muted, marginTop: 2 },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: C.line },
  swatchOn: { borderWidth: 3, borderColor: C.accent },
  auto: { alignItems: "center", justifyContent: "center", backgroundColor: C.card },
});
