/**
 * INTEGRATION POINT (2/2) — the "Order a print" screen and the Orders tab. SHELLS ONLY.
 *
 * The commerce layer (@feltdb/commerce) replaces the bodies of OrderScreen and OrdersTab. RoutePrint deliberately
 * implements no product catalogue, price, checkout, payment, vendor or order lifecycle: it must not own fulfilment.
 * What the shells show today is real: the artwork, the sizes RoutePrint lays out, and the print-quality check per size.
 */
import { useMemo } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Poster } from "../MapView";
import { useArea, useDraft } from "../state";
import { C } from "../theme";
import { Header, Note, Screen, Section } from "../ui";
import { describeArtwork, printTargets } from "./artwork";

export function OrderScreen({ compositionId }: { compositionId: string }) {
  const c = useDraft();
  const a = useArea();
  const { width } = useWindowDimensions();
  const targets = useMemo(() => (c ? printTargets(c, a.geo) : []), [c, a.geo]);
  if (!c || c.id !== compositionId) return null;
  const info = describeArtwork(c);
  return (
    <View style={{ flex: 1 }}>
      <Header title="Order a print" subtitle={info.title} />
      <Screen>
        <View style={styles.banner}>
          <Text style={styles.bannerTitle}>Ordering is coming soon</Text>
          <Text style={styles.bannerBody}>Prints will be ordered through FeltKit's shared commerce service. Your artwork is saved and ready.</Text>
        </View>
        <View style={{ alignItems: "center", marginVertical: 12 }}>
          <Poster c={c} geo={a.geo} width={width * 0.5} />
        </View>
        <Section title="Sizes this artwork is laid out for">
          {targets.map((t) => (
            <View key={t.size.id} style={styles.row}>
              <Text style={styles.size}>
                {t.size.label} <Text style={styles.kind}>{t.size.kind.replace("-", " ")}</Text>
              </Text>
              <Text style={[styles.q, { color: t.quality.level === "good" ? C.good : t.quality.level === "warn" ? C.warn : C.bad }]}>{t.quality.level === "good" ? "Sharp, good detail" : t.quality.warnings[0]?.message ?? t.quality.level}</Text>
              <Text style={styles.px}>
                {t.area.widthPx} × {t.area.heightPx} px at 300 ppi · {t.quality.scale}
              </Text>
            </View>
          ))}
        </Section>
        <Note>Integration point: native/order (see its README). No price, payment or shipping is handled by RoutePrint.</Note>
      </Screen>
    </View>
  );
}

export function OrdersTab() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Orders" />
      <Screen>
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>No orders yet</Text>
          <Text style={styles.emptyBody}>When you order a print of your artwork, it will appear here with its status and tracking.</Text>
        </View>
        <Note>Orders are provided by FeltKit's shared commerce service (integration point: native/order).</Note>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: "#eef1f6", borderRadius: 12, padding: 14 },
  bannerTitle: { fontSize: 16, fontWeight: "700", color: C.accent },
  bannerBody: { fontSize: 14, color: C.ink, marginTop: 4, lineHeight: 20 },
  row: { backgroundColor: C.card, borderRadius: 10, padding: 12, marginBottom: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  size: { fontSize: 16, fontWeight: "600", color: C.ink },
  kind: { fontSize: 13, fontWeight: "400", color: C.muted },
  q: { fontSize: 13, marginTop: 3 },
  px: { fontSize: 12, color: C.muted, marginTop: 2 },
  empty: { alignItems: "center", paddingVertical: 60 },
  emptyTitle: { fontSize: 20, fontWeight: "600", color: C.ink },
  emptyBody: { fontSize: 15, color: C.muted, textAlign: "center", marginTop: 8, lineHeight: 21, maxWidth: 300 },
});
