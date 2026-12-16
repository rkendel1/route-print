/**
 * Search for a place (Nominatim, through RoutePrint's server). Searches run when the person submits, never per
 * keystroke: Nominatim's policy forbids autocomplete on its public server.
 */
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAction } from "@feltdb/feltkit/native";
import { api } from "../../feltkit/_generated/api";
import { newId, placeComposition, type PlaceRef } from "../../shared/geo/composition";
import { useDesktop } from "../layout";
import { useNav } from "../nav";
import { area, draft } from "../state";
import { C } from "../theme";
import { Header, Note, PrimaryButton } from "../ui";

export function PlaceSearchScreen() {
  const nav = useNav();
  const desktop = useDesktop();
  const search = useAction(api.geo.search);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PlaceRef[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    if (q.trim().length < 2) return;
    setError(null);
    try {
      const r = await search.run({ q: q.trim() });
      setResults(r.places);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const choose = (p: PlaceRef) => {
    draft.set(placeComposition(p, q.trim(), new Date().toISOString(), newId()));
    area.set({ geo: null, packed: null, loading: true, error: null });
    nav.push({ name: "adjust" });
  };
  return (
    <View style={{ flex: 1 }}>
      <Header title="Find a place" subtitle="City, neighbourhood, landmark or address" />
      <View style={[styles.bar, desktop && [styles.column, { paddingTop: 32 }]]}>
        <TextInput value={q} onChangeText={setQ} onSubmitEditing={run} placeholder="e.g. Le Marais, Paris" returnKeyType="search" autoFocus style={styles.input} accessibilityLabel="Place to search" />
        <PrimaryButton label="Search" onPress={run} disabled={search.running || q.trim().length < 2} />
      </View>
      {search.running ? <ActivityIndicator style={{ marginTop: 24 }} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <FlatList
        data={results ?? []}
        keyExtractor={(p) => `${p.osmType}${p.osmId}`}
        contentContainerStyle={[{ padding: 16 }, desktop && styles.column]}
        ListEmptyComponent={results && !search.running ? <Note>No places found. Try adding the city or country.</Note> : undefined}
        renderItem={({ item }) => (
          <Pressable onPress={() => choose(item)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]} accessibilityRole="button">
            <Text style={styles.name}>{item.displayName.split(",")[0]}</Text>
            <Text style={styles.detail} numberOfLines={2}>
              {item.displayName.split(",").slice(1).join(",").trim()}
            </Text>
            <Text style={styles.kind}>
              {[item.type, `OSM ${item.osmType} ${item.osmId}`].filter(Boolean).join(" · ")}
            </Text>
          </Pressable>
        )}
        ListFooterComponent={results?.length ? <Text style={styles.attr}>Search by Nominatim · Data © OpenStreetMap contributors, ODbL 1.0</Text> : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  column: { width: "100%", maxWidth: 680, alignSelf: "center" },
  bar: { flexDirection: "row", gap: 10, padding: 16, paddingBottom: 4, alignItems: "center" },
  input: { flex: 3, minWidth: 0, backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: C.ink },
  row: { backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  name: { fontSize: 17, fontWeight: "600", color: C.ink },
  detail: { fontSize: 14, color: C.muted, marginTop: 2 },
  kind: { fontSize: 12, color: C.muted, marginTop: 6 },
  error: { color: C.bad, padding: 16 },
  attr: { fontSize: 11, color: C.muted, textAlign: "center", marginTop: 8 },
});
