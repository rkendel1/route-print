/** Choose the area: move and zoom the map (or, for a drawn journey, tap the route's points). */
import { useState } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { groundSpan, type Composition } from "../../shared/geo/composition";
import { formatDistance } from "../../shared/geo/format";
import type { Detail } from "../../shared/geo/osm";
import { journeyStats } from "../../shared/geo/stats";
import { useAreaData } from "../geoData";
import { pageLayout } from "../../shared/geo/composition";
import { useDesktop } from "../layout";
import { InteractiveMap } from "../MapView";
import { useNav } from "../nav";
import { updateDraft, useArea, useDraft, useSettings } from "../state";
import { Attribution, Chip, Header, Note, PrimaryButton, Screen, Section } from "../ui";

const DETAILS: Array<{ id: Detail; label: string }> = [
  { id: "low", label: "Main roads" },
  { id: "medium", label: "All streets" },
  { id: "high", label: "Streets + paths" },
];

export function AdjustScreen({ draw }: { draw?: boolean }) {
  const nav = useNav();
  const c = useDraft();
  const a = useArea();
  const { units } = useSettings();
  const { width } = useWindowDimensions();
  const desktop = useDesktop();
  const { reload } = useAreaData(c);
  const [, force] = useState(0);
  if (!c) return null;
  const setView = (view: Composition["view"]) => updateDraft((d) => ({ ...d, view }));
  const points = c.source.journey?.lines[0] ?? [];
  const addPoint = draw ? (p: { lat: number; lon: number }) => updateDraft((d) => ({ ...d, source: { ...d.source, journey: { origin: "drawn", lines: [[...(d.source.journey?.lines[0] ?? []), { lat: p.lat, lon: p.lon }]] } } })) : undefined;
  const undo = () => updateDraft((d) => ({ ...d, source: { ...d.source, journey: { origin: "drawn", lines: [(d.source.journey?.lines[0] ?? []).slice(0, -1)] } } }));
  return (
    <View style={{ flex: 1 }}>
      <Header title={draw ? "Draw your route" : "Choose the area"} subtitle={c.text.title} />
      <Screen
        visualWidth={width - 32}
        visual={(size) => {
          const { frame } = pageLayout(c);
          // Leave room under the map for its zoom and move buttons.
          const w = Math.floor(Math.min(size.width, ((size.height - 56) * frame.w) / frame.h));
          return <InteractiveMap c={c} geo={a.geo} width={w} onChange={setView} onTap={addPoint} loading={a.loading} />;
        }}
        footer={
          <>
            {draw ? <PrimaryButton secondary label="Undo point" onPress={undo} disabled={!points.length} /> : null}
            <PrimaryButton label={draw ? "Next: details" : "Next: style"} disabled={draw ? points.length < 2 : false} onPress={() => nav.push({ name: draw ? "journeyReview" : "style" })} />
          </>
        }
      >
        <Attribution />
        {a.error ? (
          <Note tone="bad">
            {a.error} <Text onPress={reload} style={{ textDecorationLine: "underline" }}>Try again</Text>
          </Note>
        ) : null}
        <Note>
          {draw
            ? `${desktop ? "Click" : "Tap"} the map to add points along your route (${points.length} so far, ${formatDistance(journeyStats([points]).distanceM, units)}). Drag to move, ${desktop ? "" : "pinch or "}use +/− to zoom.`
            : `Drag to move, ${desktop ? "" : "pinch or "}use +/− to zoom. About ${formatDistance(groundSpan(c), units)} across.`}
        </Note>
        <Section title="Map detail">
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {DETAILS.map((d) => (
              <Chip key={d.id} label={d.label} selected={c.detail === d.id} onPress={() => (updateDraft((x) => ({ ...x, detail: d.id })), force((n) => n + 1))} />
            ))}
          </View>
          {a.geo && a.geo.detail !== c.detail ? <Note tone="warn">This area is too large for that much detail, so it shows {DETAILS.find((d) => d.id === a.geo!.detail)?.label.toLowerCase()}.</Note> : null}
        </Section>
      </Screen>
    </View>
  );
}
