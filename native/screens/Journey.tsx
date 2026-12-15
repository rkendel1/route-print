/**
 * Journeys: import a GPX file (tracks, routes or waypoints) or draw the route by tapping the map. Then the journey's
 * facts: distance, elevation gain, time and date from the file itself, and the start and destination named by
 * reverse geocoding. No routing service is used (none is available under RoutePrint's data rules): a drawn route is
 * the straight lines between the points the person taps.
 */
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useAction } from "@feltdb/feltkit/native";
import { api } from "../../feltkit/_generated/api";
import { fitJourney, journeyComposition, newId, type Activity, type PlaceRef } from "../../shared/geo/composition";
import { formatDate, formatDistance, formatDuration, formatElevation } from "../../shared/geo/format";
import { GpxError, journeyLines, MAX_GPX_BYTES, parseGpx } from "../../shared/geo/gpx";
import { groundScale } from "../../shared/geo/mercator";
import { journeyStats } from "../../shared/geo/stats";
import { useNav } from "../nav";
import { area, draft, getSettings, setSettings, updateDraft, useDraft, useSettings } from "../state";
import { C } from "../theme";
import { Chip, Header, Note, PrimaryButton, Screen, Section } from "../ui";

const ACTIVITIES: Array<{ id: Activity; label: string }> = [
  { id: "run", label: "Run" },
  { id: "ride", label: "Ride" },
  { id: "hike", label: "Hike" },
  { id: "walk", label: "Walk" },
  { id: "swim", label: "Swim" },
  { id: "ski", label: "Ski" },
  { id: "drive", label: "Drive" },
  { id: "other", label: "Other" },
];

function activityFrom(type: string | undefined): Activity {
  const t = (type ?? "").toLowerCase();
  if (/run/.test(t)) return "run";
  if (/rid|cycl|bik/.test(t)) return "ride";
  if (/hik|trek/.test(t)) return "hike";
  if (/walk/.test(t)) return "walk";
  if (/swim/.test(t)) return "swim";
  if (/ski/.test(t)) return "ski";
  return "other";
}

export function JourneyStartScreen() {
  const nav = useNav();
  const search = useAction(api.geo.search);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [places, setPlaces] = useState<PlaceRef[] | null>(null);

  const importGpx = async () => {
    setError(null);
    const r = await DocumentPicker.getDocumentAsync({ type: ["application/gpx+xml", "application/xml", "text/xml", "application/octet-stream", "*/*"], copyToCacheDirectory: true, multiple: false });
    if (r.canceled || !r.assets?.[0]) return;
    const asset = r.assets[0];
    if (asset.size && asset.size > MAX_GPX_BYTES) return setError(`This file is larger than ${MAX_GPX_BYTES / 1024 / 1024} MB.`);
    setBusy(true);
    try {
      const text = await new File(asset.uri).text();
      const gpx = parseGpx(text);
      const lines = journeyLines(gpx);
      if (!lines.length || lines.every((l) => l.length < 2)) throw new GpxError("This file has fewer than two points to draw.", "empty");
      const type = gpx.tracks[0]?.type ?? gpx.routes[0]?.type;
      const title = gpx.name ?? gpx.tracks[0]?.name ?? gpx.routes[0]?.name ?? asset.name.replace(/\.gpx$/i, "");
      const c = journeyComposition({ origin: "gpx", fileName: asset.name, lines, ...(gpx.waypoints.length ? { waypoints: gpx.waypoints } : {}) }, title, activityFrom(type), new Date().toISOString(), newId());
      draft.set({ ...c, journey: { ...c.journey!, units: getSettings().units } });
      area.set({ geo: null, packed: null, loading: true, error: null });
      nav.push({ name: "journeyReview" });
    } catch (e) {
      setError(e instanceof GpxError ? e.message : `This file could not be read: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const startDrawing = (p: PlaceRef) => {
    const c = journeyComposition({ origin: "drawn", lines: [[]] }, p.displayName.split(",")[0] ?? "My route", "run", new Date().toISOString(), newId());
    draft.set({ ...c, source: { ...c.source, query: q.trim(), place: p }, view: { center: { lat: p.lat, lon: p.lon }, span: 3000 / groundScale(p.lat) }, detail: "high", journey: { ...c.journey!, units: getSettings().units } });
    area.set({ geo: null, packed: null, loading: true, error: null });
    nav.push({ name: "adjust", draw: true });
  };

  return (
    <View style={{ flex: 1 }}>
      <Header title="Journeys" subtitle="A route that matters, on its real map" />
      <Screen>
        <Section title="From a GPX file">
          <PrimaryButton label={busy ? "Reading…" : "Import GPX"} onPress={importGpx} disabled={busy} />
          <Note>From Strava, Garmin, Komoot, a watch or any app that exports GPX: tracks, routes or waypoints, with time and elevation if the file has them. Up to 25 MB.</Note>
          {error ? <Note tone="bad">{error}</Note> : null}
        </Section>
        <Section title="Or draw it">
          <View style={{ flexDirection: "row", gap: 10 }}>
            <TextInput value={q} onChangeText={setQ} placeholder="Where does it start?" onSubmitEditing={async () => setPlaces((await search.run({ q: q.trim() })).places)} style={styles.input} returnKeyType="search" accessibilityLabel="Where the route starts" />
          </View>
          {search.running ? <ActivityIndicator style={{ marginTop: 10 }} /> : null}
          {(places ?? []).slice(0, 5).map((p) => (
            <Pressable key={`${p.osmType}${p.osmId}`} onPress={() => startDrawing(p)} style={styles.place} accessibilityRole="button">
              <Text style={{ color: C.ink, fontWeight: "600" }}>{p.displayName.split(",")[0]}</Text>
              <Text style={{ color: C.muted, fontSize: 13 }} numberOfLines={1}>
                {p.displayName.split(",").slice(1).join(",")}
              </Text>
            </Pressable>
          ))}
          <Note>Tap the map to place your route's points. Lines between points are straight: RoutePrint has no routing service (see Settings → Data and licences).</Note>
        </Section>
      </Screen>
    </View>
  );
}

export function JourneyReviewScreen() {
  const nav = useNav();
  const c = useDraft();
  const { units } = useSettings();
  const reverse = useAction(api.geo.reverse);
  const [names, setNames] = useState<{ start?: string; end?: string }>({});
  const stats = c?.source.journey ? journeyStats(c.source.journey.lines) : null;
  useEffect(() => {
    if (!stats?.start || !stats.end) return;
    let live = true;
    void (async () => {
      try {
        const s = await reverse.run({ lat: stats.start!.lat, lon: stats.start!.lon, zoom: 16 });
        if (live) setNames((n) => ({ ...n, start: s.place?.displayName.split(",").slice(0, 2).join(",") }));
        const e = await reverse.run({ lat: stats.end!.lat, lon: stats.end!.lon, zoom: 16 });
        if (live) setNames((n) => ({ ...n, end: e.place?.displayName.split(",").slice(0, 2).join(",") }));
      } catch {
        // Names are a nicety: the journey works without them.
      }
    })();
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats?.start?.lat, stats?.end?.lat]);
  if (!c || !stats || !c.journey) return null;
  const row = (label: string, value: string) => (
    <View style={styles.statRow} key={label}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
  return (
    <View style={{ flex: 1 }}>
      <Header title="Your journey" subtitle={c.source.journey?.fileName ?? "Drawn route"} />
      <Screen
        footer={
          <PrimaryButton
            label="Next: style"
            onPress={() => {
              if (c.source.journey?.origin === "gpx") {
                const d = { ...c };
                fitJourney(d);
                updateDraft(() => d);
              }
              nav.push({ name: "style" });
            }}
          />
        }
      >
        <Section title="Facts from your data">
          <View style={styles.card}>
            {row("Distance", formatDistance(stats.distanceM, units))}
            {row("Elevation gain", stats.gainM === null ? "not in this file" : `+${formatElevation(stats.gainM, units)}`)}
            {row("Time", stats.durationS === null ? "not in this file" : formatDuration(stats.durationS))}
            {row("Date", stats.startTime ? formatDate(stats.startTime) : "not in this file")}
            {row("Start", names.start ?? `${stats.start!.lat.toFixed(4)}, ${stats.start!.lon.toFixed(4)}`)}
            {row("Destination", names.end ?? `${stats.end!.lat.toFixed(4)}, ${stats.end!.lon.toFixed(4)}`)}
            {row("Points", String(stats.pointCount))}
          </View>
          <Note>Distance is measured along every point of the track; elevation gain counts climbs of 3 m or more, so GPS jitter is not counted as climbing.</Note>
        </Section>
        <Section title="Title">
          <TextInput value={c.text.title} onChangeText={(v) => updateDraft((d) => ({ ...d, text: { ...d.text, title: v } }))} style={styles.input} accessibilityLabel="Title" />
        </Section>
        <Section title="Activity">
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {ACTIVITIES.map((a) => (
              <Chip key={a.id} label={a.label} selected={c.journey!.activity === a.id} onPress={() => updateDraft((d) => ({ ...d, journey: { ...d.journey!, activity: a.id }, text: { ...d.text, subtitle: d.text.subtitle || "" } }))} />
            ))}
          </View>
        </Section>
        <Section title="Units on the print">
          <View style={{ flexDirection: "row" }}>
            {(["km", "mi"] as const).map((u) => (
              <Chip key={u} label={u === "km" ? "Kilometres" : "Miles"} selected={c.journey!.units === u} onPress={() => (updateDraft((d) => ({ ...d, journey: { ...d.journey!, units: u } })), setSettings({ units: u }))} />
            ))}
          </View>
        </Section>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  input: { flex: 1, backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.ink },
  place: { backgroundColor: C.card, borderRadius: 10, padding: 12, marginTop: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  card: { backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  statRow: { flexDirection: "row", paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  statLabel: { flex: 1, color: C.muted, fontSize: 15 },
  statValue: { color: C.ink, fontSize: 15, fontWeight: "600", flexShrink: 1, textAlign: "right" },
});
