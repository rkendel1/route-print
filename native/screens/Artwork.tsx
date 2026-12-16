/** My Artwork: everything saved on this phone. Reopen, duplicate, delete. */
import { useMemo, useSyncExternalStore } from "react";
import { Alert, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { newId, type Composition } from "../../shared/geo/composition";
import { unpackGeo } from "../../shared/geo/osm";
import { printSize } from "../../shared/geo/print";
import { STYLES } from "../../shared/geo/styles";
import { setStoredArea } from "../geoData";
import { Poster } from "../MapView";
import { useDesktop } from "../layout";
import { useNav } from "../nav";
import { artworkVersion, deleteArtwork, listArtwork, loadGeo, saveArtwork, subscribeArtwork } from "../storage";
import { draft } from "../state";
import { C } from "../theme";
import { Header, Note } from "../ui";

function Thumb({ c, width }: { c: Composition; width: number }) {
  const geo = useMemo(() => {
    const p = loadGeo(c.id);
    return p ? unpackGeo(p) : null;
  }, [c.id, c.updatedAt]);
  return <Poster c={c} geo={geo} width={width} />;
}

export function ArtworkTab() {
  const nav = useNav();
  const version = useSyncExternalStore(subscribeArtwork, artworkVersion);
  const items = useMemo(() => listArtwork(), [version]);
  const { width } = useWindowDimensions();
  const desktop = useDesktop();
  const columns = desktop ? (width >= 1300 ? 3 : 2) : 1;
  const open = (c: Composition) => {
    draft.set(c);
    setStoredArea(loadGeo(c.id));
    nav.push({ name: "preview" });
  };
  const duplicate = async (c: Composition) => {
    const now = new Date().toISOString();
    await saveArtwork({ ...c, id: newId(), createdAt: now, updatedAt: now, text: { ...c.text, title: `${c.text.title} (copy)` } }, loadGeo(c.id));
  };
  const remove = (c: Composition) =>
    Alert.alert("Delete this artwork?", `“${c.text.title}” will be removed from ${desktop ? "this browser" : "this phone"}.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => deleteArtwork(c.id) },
    ]);
  return (
    <View style={{ flex: 1 }}>
      <Header title="My Artwork" subtitle={items.length ? `${items.length} saved${desktop ? "" : " on this phone"}` : undefined} />
      <FlatList
        key={columns}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? { gap: 12 } : undefined}
        data={items}
        keyExtractor={(c) => c.id}
        contentContainerStyle={[{ padding: 16 }, desktop && { padding: 32, width: "100%", maxWidth: 1240, alignSelf: "center" }]}
        ListEmptyComponent={<Note>Nothing saved yet. Make something in Create, then tap Save on its preview.</Note>}
        renderItem={({ item }) => (
          <View style={[styles.row, columns > 1 && { flex: 1, maxWidth: `${100 / columns}%` }]}>
            <Pressable onPress={() => open(item)} accessibilityRole="button" accessibilityLabel={`Open ${item.text.title}`}>
              <Thumb c={item} width={desktop ? 110 : Math.min(110, width * 0.28)} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.title} numberOfLines={1}>
                {item.text.title || "Untitled"}
              </Text>
              <Text style={styles.meta}>
                {item.mode === "place" ? "Place" : "Journey"} · {STYLES[item.style].name} · {printSize(item.sizeId).label}
              </Text>
              <Text style={styles.meta}>Saved {item.updatedAt.slice(0, 10)}</Text>
              <View style={styles.actions}>
                <Text style={styles.action} onPress={() => open(item)}>
                  Open
                </Text>
                <Text style={styles.action} onPress={() => void duplicate(item)}>
                  Duplicate
                </Text>
                <Text style={[styles.action, { color: C.bad }]} onPress={() => remove(item)}>
                  Delete
                </Text>
              </View>
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 14, backgroundColor: C.card, borderRadius: 14, padding: 12, marginBottom: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  title: { fontSize: 17, fontWeight: "600", color: C.ink },
  meta: { fontSize: 13, color: C.muted, marginTop: 3 },
  actions: { flexDirection: "row", gap: 18, marginTop: 12 },
  action: { fontSize: 15, color: C.accent, fontWeight: "600" },
});
