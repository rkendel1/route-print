/**
 * Ordering a print of a map, and the Orders tab. Every price, payment and order state comes from the shared order
 * service (feltkit/orders.ts → @feltdb/commerce/feltkit); this file is presentation only. Payment is Stripe Checkout in
 * the browser (Apple Pay where Stripe offers it); Apple's in-app purchase is not used, as App Store guideline
 * 3.1.3(e) requires for physical goods.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useAction, useQueryState, type ResultOf } from "@feltdb/feltkit/native";
import { api } from "../../feltkit/_generated/api";
import { useDesktop } from "../layout";
import { Poster, posterWidth } from "../MapView";
import { useArea, useDraft } from "../state";
import { C } from "../theme";
import { Chip, Header, Note, PrimaryButton, Screen, Section } from "../ui";
import { describeArtwork, printTargets } from "./artwork";
import { newClientKey, rememberOrder, uploadComposition, useLocalOrders, type LocalOrder } from "./orders";

type Offer = ResultOf<typeof api.orders.offer>;
type OrderView = ResultOf<typeof api.orders.refresh>;

const KINDS: Array<{ id: string; title: string }> = [
  { id: "poster", title: "Poster" },
  { id: "fine-art", title: "Fine art" },
  { id: "framed", title: "Framed" },
  { id: "canvas", title: "Canvas" },
];

export function OrderScreen({ compositionId }: { compositionId: string }) {
  const c = useDraft();
  const a = useArea();
  const { width } = useWindowDimensions();
  const desktop = useDesktop();
  const catalog = useQueryState(api.orders.catalog);
  const offer = useAction(api.orders.offer);
  const start = useAction(api.orders.start);
  const checkout = useAction(api.orders.checkout);
  const [kind, setKind] = useState("poster");
  const [productId, setProductId] = useState<string | null>(null);
  const [country, setCountry] = useState("US");
  const [quote, setQuote] = useState<Offer | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cat = catalog.data;
  const products = (cat?.products ?? []).filter((p) => p.kind === kind);
  const product = products.find((p) => p.id === productId) ?? products[0] ?? null;
  // RoutePrint's own check of how the map reads at each size (detail, empty areas, thin lines), on the phone.
  const targets = useMemo(() => (c ? printTargets(c, a.geo) : []), [c, a.geo]);
  const target = targets.find((t) => t.size.id === product?.id) ?? null;

  useEffect(() => {
    if (!product || !c || !cat?.open) return;
    let live = true;
    setQuote(null);
    setQuoteError(null);
    // The size is the map's own vector layout, so any pixel size reads as sharp; the server re-checks at checkout.
    void offer
      .run({ variantId: product.id, countryCode: country, source: "map", width: 1000, height: 1000 })
      .then((q) => live && setQuote(q))
      .catch((e: Error) => live && setQuoteError(e.message));
    return () => void (live = false);
  }, [product?.id, country, cat?.open, c?.id]);

  if (!c || c.id !== compositionId) return null;
  const info = describeArtwork(c);

  const pay = async () => {
    if (!product || !quote?.available) return;
    setError(null);
    try {
      setBusy("Starting your order…");
      const started = await start.run({ clientKey: newClientKey(), variantId: product.id, countryCode: country, source: "map", contentType: "application/json", acknowledgeLowQuality: false });
      await rememberOrder({ orderId: started.orderId, token: started.token, label: `${info.title} · ${product.title}`, compositionId: c.id, createdAt: new Date().toISOString() });
      setBusy("Sending your map…");
      await uploadComposition(c, started.uploadUrl, started.uploadHeaders);
      setBusy("Drawing your print…");
      const { checkoutUrl } = await checkout.run({ orderId: started.orderId, token: started.token });
      setBusy(null);
      await Linking.openURL(checkoutUrl);
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <Header title="Order a print" subtitle={info.title} />
      <Screen
        visual={desktop ? (size) => <Poster c={c} geo={a.geo} width={posterWidth(c, size)} /> : undefined}
        footer={
          cat?.open ? (
            <PrimaryButton label={busy ?? (quote?.total ? `Pay ${quote.total}` : "Pay")} disabled={!!busy || !quote?.available} onPress={() => void pay()} />
          ) : null
        }
      >
        {desktop ? null : (
          <View style={{ alignItems: "center", marginVertical: 12 }}>
            <Poster c={c} geo={a.geo} width={width * 0.5} />
          </View>
        )}
        {catalog.data && !cat?.open ? <Note tone="warn">Ordering isn't available right now. Your artwork is saved.</Note> : null}
        {cat?.test ? <Note tone="warn">Test mode: no real charge is made and nothing is printed.</Note> : null}
        <Section title="Product">
          <View style={styles.chips}>
            {KINDS.map((k) => (
              <Chip key={k.id} label={k.title} selected={kind === k.id} onPress={() => (setKind(k.id), setProductId(null))} />
            ))}
          </View>
          {products.map((p) => (
            <Pressable key={p.id} onPress={() => setProductId(p.id)} style={[styles.row, product?.id === p.id && styles.rowOn]}>
              <Text style={styles.size}>
                {p.label} {p.detail ? <Text style={styles.kind}>{p.detail}</Text> : null}
              </Text>
              <Text style={styles.px}>from {p.from}</Text>
            </Pressable>
          ))}
        </Section>
        <Section title="Ship to">
          <View style={styles.chips}>
            {(cat?.countries ?? []).map((k) => (
              <Chip key={k.code} label={k.name} selected={country === k.code} onPress={() => setCountry(k.code)} />
            ))}
          </View>
        </Section>
        {target ? (
          <Note tone={target.quality.level === "good" ? "good" : target.quality.level === "warn" ? "warn" : "bad"}>
            {target.quality.level === "good" ? `Laid out for ${target.size.label}: sharp, good detail (${target.quality.scale}).` : (target.quality.warnings[0]?.message ?? target.quality.level)}
          </Note>
        ) : null}
        {quote ? (
          <View style={styles.price}>
            <Line label="Print" value={quote.item} />
            <Line label="Shipping" value={quote.shipping} />
            <Line label="Total" value={quote.total} bold />
            {quote.productionDays ? <Text style={styles.px}>Made in {quote.productionDays[0]}–{quote.productionDays[1]} working days, then shipped.</Text> : null}
            {!quote.taxIncluded ? <Text style={styles.px}>Any sales tax or import duty due is not included.</Text> : null}
            {!quote.available ? <Note tone="warn">{quote.message}</Note> : null}
          </View>
        ) : quoteError ? (
          <Note tone="bad">{quoteError}</Note>
        ) : cat?.open ? (
          <ActivityIndicator style={{ marginTop: 12 }} />
        ) : null}
        {error ? <Note tone="bad">{error}</Note> : null}
        <Note>You pay securely with Stripe (card or Apple Pay where available). Your map is sent to the printer only after you pay. Map data © OpenStreetMap contributors, ODbL.</Note>
      </Screen>
    </View>
  );
}

function Line({ label, value, bold }: { label: string; value: string | null; bold?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={[styles.lineText, bold && { fontWeight: "700" }]}>{label}</Text>
      <Text style={[styles.lineText, bold && { fontWeight: "700" }]}>{value ?? "—"}</Text>
    </View>
  );
}

export function OrdersTab() {
  const orders = useLocalOrders();
  return (
    <View style={{ flex: 1 }}>
      <Header title="Orders" />
      <Screen>
        {orders.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No orders yet</Text>
            <Text style={styles.emptyBody}>When you order a print of your artwork, it appears here with its status and tracking.</Text>
          </View>
        ) : (
          orders.map((o) => <OrderCard key={o.orderId} order={o} />)
        )}
      </Screen>
    </View>
  );
}

function OrderCard({ order }: { order: LocalOrder }) {
  const refresh = useAction(api.orders.refresh);
  const cancel = useAction(api.orders.cancel);
  const [view, setView] = useState<OrderView | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(() => {
    void refresh
      .run({ orderId: order.orderId, token: order.token })
      .then(setView)
      .catch((e: Error) => setMessage(e.message));
  }, [order.orderId]);
  useEffect(load, [load]);

  return (
    <View style={styles.row}>
      <Text style={styles.size}>{order.label}</Text>
      {view ? (
        <>
          <Text style={[styles.q, { color: C.accent }]}>{view.title}</Text>
          <Text style={styles.px}>{view.detail}</Text>
          {view.next ? <Text style={styles.px}>{view.next}</Text> : null}
          {view.total ? <Text style={styles.px}>{view.total}{view.test ? " · test" : ""}</Text> : null}
          {view.shipments.map((s, i) => (
            <View key={i} style={{ marginTop: 6 }}>
              <Text style={styles.px}>
                {s.carrier ?? "Carrier"} {s.trackingNumber ?? ""}
              </Text>
              {s.trackingUrl ? <PrimaryButton secondary label="Track it" onPress={() => void Linking.openURL(s.trackingUrl!)} /> : null}
            </View>
          ))}
          {view.checkoutUrl ? <PrimaryButton label="Finish payment" onPress={() => void Linking.openURL(view.checkoutUrl!)} /> : null}
          {view.canCancel ? (
            <PrimaryButton
              secondary
              label="Cancel order"
              onPress={() =>
                void cancel
                  .run({ orderId: order.orderId, token: order.token })
                  .then((r) => (setView(r.order), setMessage(r.message)))
                  .catch((e: Error) => setMessage(e.message))
              }
            />
          ) : null}
          <PrimaryButton secondary label="Refresh" onPress={load} />
        </>
      ) : (
        <ActivityIndicator style={{ marginTop: 8 }} />
      )}
      {message ? <Note>{message}</Note> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  row: { backgroundColor: C.card, borderRadius: 10, padding: 12, marginBottom: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  rowOn: { borderColor: C.accent, borderWidth: 2 },
  size: { fontSize: 16, fontWeight: "600", color: C.ink },
  kind: { fontSize: 13, fontWeight: "400", color: C.muted },
  q: { fontSize: 14, marginTop: 4, fontWeight: "600" },
  px: { fontSize: 12, color: C.muted, marginTop: 2 },
  price: { backgroundColor: C.card, borderRadius: 10, padding: 12, marginTop: 8 },
  line: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  lineText: { fontSize: 15, color: C.ink },
  empty: { alignItems: "center", paddingVertical: 60 },
  emptyTitle: { fontSize: 20, fontWeight: "600", color: C.ink },
  emptyBody: { fontSize: 15, color: C.muted, textAlign: "center", marginTop: 8, lineHeight: 21, maxWidth: 300 },
});
