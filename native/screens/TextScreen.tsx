/** The words on the artwork. Only text the person writes (and their place's coordinates) is ever printed. */
import { StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { coordinatesText } from "../../shared/geo/composition";
import { TYPOGRAPHY, type TypographyId } from "../../shared/geo/styles";
import { useDesktop } from "../layout";
import { Poster, posterWidth } from "../MapView";
import { useNav } from "../nav";
import { updateDraft, useArea, useDraft } from "../state";
import { C } from "../theme";
import { Chip, Header, Note, PrimaryButton, Screen, Section } from "../ui";

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange(v: string): void; placeholder?: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} style={styles.input} accessibilityLabel={label} maxLength={120} />
    </View>
  );
}

export function TextScreen() {
  const nav = useNav();
  const c = useDraft();
  const a = useArea();
  const desktop = useDesktop();
  if (!c) return null;
  const set = (k: keyof typeof c.text) => (v: string) => updateDraft((d) => ({ ...d, text: { ...d.text, [k]: v } }));
  return (
    <View style={{ flex: 1 }}>
      <Header title="Text" subtitle={c.text.title} />
      <Screen visual={desktop ? (size) => <Poster c={c} geo={a.geo} width={posterWidth(c, size)} /> : undefined} footer={<PrimaryButton label="Preview" onPress={() => nav.push({ name: "preview" })} />}>
        <Section title="Words">
          <Field label="Title" value={c.text.title} onChange={set("title")} />
          <Field label="Subtitle" value={c.text.subtitle} onChange={set("subtitle")} placeholder={c.mode === "place" ? "e.g. the country" : "e.g. Sunday long run"} />
          {c.mode === "place" ? <Field label="Country" value={c.text.country} onChange={set("country")} /> : null}
          <Field label="Date (YYYY-MM-DD)" value={c.text.date} onChange={set("date")} placeholder="optional" />
          <Field label="Dedication" value={c.text.dedication} onChange={set("dedication")} placeholder="optional, e.g. Where we met" />
        </Section>
        {c.mode === "place" ? (
          <Section title="Coordinates">
            <View style={styles.row}>
              <Text style={{ flex: 1, color: C.ink }}>Show the coordinates</Text>
              <Switch value={c.show.coordinates} onValueChange={(v) => updateDraft((d) => ({ ...d, show: { ...d.show, coordinates: v } }))} />
            </View>
            <Field label="Coordinates text" value={c.text.coordinates ?? ""} onChange={(v) => updateDraft((d) => ({ ...d, text: { ...d.text, coordinates: v.trim() ? v : null } }))} placeholder={coordinatesText({ ...c, text: { ...c.text, coordinates: null } })} />
            <Note>Leave empty to print the map centre's coordinates.</Note>
          </Section>
        ) : null}
        <Section title="Typography">
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {(Object.keys(TYPOGRAPHY) as TypographyId[]).map((t) => (
              <Chip key={t} label={TYPOGRAPHY[t].name} selected={c.typography === t} onPress={() => updateDraft((d) => ({ ...d, typography: t }))} />
            ))}
          </View>
          <Note>Typefaces: Montserrat, Playfair Display, Cormorant Garamond, Space Mono (SIL Open Font License). Latin scripts only.</Note>
        </Section>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, color: C.muted, marginBottom: 4 },
  input: { backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.ink },
  row: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
});
