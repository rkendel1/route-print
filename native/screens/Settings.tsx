/** Settings: units, and the data and licences behind every artwork. */
import { Linking, StyleSheet, Text, View } from "react-native";
import { useNav } from "../nav";
import { setSettings, useSettings } from "../state";
import { C } from "../theme";
import { Chip, Header, Note, PrimaryButton, Screen, Section } from "../ui";

export function SettingsTab() {
  const nav = useNav();
  const { units } = useSettings();
  return (
    <View style={{ flex: 1 }}>
      <Header title="Settings" />
      <Screen>
        <Section title="Units">
          <View style={{ flexDirection: "row" }}>
            <Chip label="Kilometres" selected={units === "km"} onPress={() => setSettings({ units: "km" })} />
            <Chip label="Miles" selected={units === "mi"} onPress={() => setSettings({ units: "mi" })} />
          </View>
          <Note>Used for distances and elevation in the app and as the default on journey prints.</Note>
        </Section>
        <Section title="Data and licences">
          <PrimaryButton secondary label="Map data, attribution and licences" onPress={() => nav.push({ name: "attribution" })} />
        </Section>
        <Section title="About">
          <Text style={styles.p}>RoutePrint turns the places that matter into art. Every map is drawn from real OpenStreetMap data; nothing on a print is invented, and no AI is used.</Text>
        </Section>
      </Screen>
    </View>
  );
}

const LINKS: Array<[string, string]> = [
  ["OpenStreetMap copyright and licence", "https://www.openstreetmap.org/copyright"],
  ["Open Database License (ODbL) 1.0", "https://opendatacommons.org/licenses/odbl/1-0/"],
  ["Nominatim usage policy", "https://operations.osmfoundation.org/policies/nominatim/"],
  ["SIL Open Font License 1.1", "https://openfontlicense.org/"],
];

export function AttributionScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Data and licences" />
      <Screen>
        <Section title="Map data">
          <Text style={styles.big}>© OpenStreetMap contributors</Text>
          <Text style={styles.p}>
            Every street, river, coastline, park and railway in RoutePrint comes from OpenStreetMap, made by volunteers and available under the Open Database License (ODbL) 1.0. Every artwork carries
            “© OpenStreetMap contributors · openstreetmap.org/copyright” on the print itself: on paper the copyright address has to be written out.
          </Text>
          <Text style={styles.p}>Place search and names: Nominatim. Map geometry: the Overpass API. Both are run on OpenStreetMap's public servers; RoutePrint's server asks them once and keeps a copy, so your phone never calls them directly.</Text>
          <Text style={styles.p}>A print is a “Produced Work” under the ODbL: you may sell and share it, and it must credit OpenStreetMap, as it does.</Text>
        </Section>
        <Section title="Not included">
          <Text style={styles.p}>No routing service: a drawn journey joins your points with straight lines. No elevation model: topographic styles and elevation for drawn routes are not available. Elevation and time come only from an activity you recorded.</Text>
        </Section>
        <Section title="Typefaces">
          <Text style={styles.p}>Montserrat, Playfair Display, Cormorant Garamond and Space Mono, under the SIL Open Font License 1.1.</Text>
        </Section>
        <Section title="Links">
          {LINKS.map(([label, url]) => (
            <Text key={url} style={styles.link} onPress={() => void Linking.openURL(url)} accessibilityRole="link">
              {label}
            </Text>
          ))}
        </Section>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  big: { fontSize: 20, fontWeight: "700", color: C.ink, marginBottom: 8 },
  p: { fontSize: 15, lineHeight: 22, color: C.ink, marginBottom: 10 },
  link: { fontSize: 15, color: C.accent, textDecorationLine: "underline", marginBottom: 10 },
});
