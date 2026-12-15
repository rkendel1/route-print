/** The Create tab: two ways to make an artwork. */
import { Pressable, StyleSheet, Text, View } from "react-native";
// @ts-ignore FeltKit's build typecheck cannot see native.json modules; `npm run typecheck:native` checks them.
import Svg, { Circle, Path } from "react-native-svg";
import { useNav } from "../nav";
import { C } from "../theme";
import { Header, Screen } from "../ui";

function Choice({ title, body, icon, onPress }: { title: string; body: string; icon: "place" | "journey"; onPress(): void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={title}>
      <Svg width={64} height={64} viewBox="0 0 64 64">
        {icon === "place" ? (
          <>
            <Path d="M8 20h48M8 32h48M8 44h48M20 8v48M32 8v48M44 8v48" stroke={C.line} strokeWidth={2} />
            <Path d="M14 54 50 10" stroke={C.accent} strokeWidth={3} />
            <Circle cx={32} cy={32} r={6} fill={C.accent} />
          </>
        ) : (
          <>
            <Path d="M10 50c8-2 6-16 16-18s12 10 20 6 6-20 10-26" stroke={C.bad} strokeWidth={3.5} fill="none" strokeLinecap="round" />
            <Circle cx={10} cy={50} r={5} fill={C.bad} />
            <Circle cx={56} cy={12} r={5} fill="#fff" stroke={C.bad} strokeWidth={3} />
          </>
        )}
      </Svg>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
      </View>
    </Pressable>
  );
}

export function CreateTab() {
  const nav = useNav();
  return (
    <View style={{ flex: 1 }}>
      <Header title="RoutePrint" subtitle="Turn the places that matter into art" />
      <Screen>
        <Choice title="Places" icon="place" body="A city, a neighbourhood, a landmark or an address: its real streets, water and parks, as a poster." onPress={() => nav.push({ name: "placeSearch" })} />
        <Choice title="Journeys" icon="journey" body="A run, a ride, a hike or a trip: import a GPX file or draw the route, drawn over the real map." onPress={() => nav.push({ name: "journeyStart" })} />
        <Text style={styles.foot}>Every map is drawn from OpenStreetMap data, live. © OpenStreetMap contributors.</Text>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 18, padding: 20, marginBottom: 16, flexDirection: "row", gap: 16, alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderColor: C.line, minHeight: 150 },
  title: { fontSize: 24, fontWeight: "700", color: C.ink, marginBottom: 6, letterSpacing: 0.5 },
  body: { fontSize: 15, lineHeight: 21, color: C.muted },
  foot: { fontSize: 12, color: C.muted, textAlign: "center", marginTop: 8 },
});
