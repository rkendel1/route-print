/** The Create tab: two ways to make an artwork. */
import { Pressable, StyleSheet, Text, View } from "react-native";
// @ts-ignore FeltKit's build typecheck cannot see native.json modules; `npm run typecheck:native` checks them.
import Svg, { Circle, Path } from "react-native-svg";
import { useDesktop } from "../layout";
import { useNav } from "../nav";
import { C } from "../theme";
import { Header, Screen } from "../ui";

function Choice({ title, body, icon, onPress }: { title: string; body: string; icon: "place" | "journey"; onPress(): void }) {
  const desktop = useDesktop();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, desktop && styles.cardWide, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={title}>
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
      <View style={desktop ? null : { flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
      </View>
    </Pressable>
  );
}

export function CreateTab() {
  const nav = useNav();
  const desktop = useDesktop();
  const choices = (
    <>
        <Choice title="Places" icon="place" body="Your hometown, your first apartment, where you got married. Turn it into a poster for your wall." onPress={() => nav.push({ name: "placeSearch" })} />
        <Choice title="Journeys" icon="journey" body="Your first marathon, a hike you loved, the road trip you still talk about. Keep it as a poster." onPress={() => nav.push({ name: "journeyStart" })} />
    </>
  );
  const foot = <Text style={styles.foot}>Map data © OpenStreetMap contributors</Text>;
  if (desktop)
    return (
      <View style={styles.landing}>
        <Text style={styles.headline} accessibilityRole="header">
          Turn the places that matter into art
        </Text>
        <Text style={styles.lead}>Make a map poster of somewhere that means something to you. It takes a couple of minutes.</Text>
        <View style={styles.choices}>{choices}</View>
        {foot}
      </View>
    );
  return (
    <View style={{ flex: 1 }}>
      <Header title="RoutePrint" subtitle="Turn the places that matter into art" />
      <Screen>
        {choices}
        {foot}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 18, padding: 20, marginBottom: 16, flexDirection: "row", gap: 16, alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderColor: C.line, minHeight: 150 },
  cardWide: { flex: 1, flexDirection: "column", alignItems: "flex-start", padding: 32, marginBottom: 0, minHeight: 240 },
  landing: { flex: 1, width: "100%", maxWidth: 920, alignSelf: "center", justifyContent: "center", padding: 32 },
  headline: { fontSize: 46, lineHeight: 54, fontWeight: "700", color: C.ink, textAlign: "center", letterSpacing: -0.5 },
  lead: { fontSize: 19, lineHeight: 28, color: C.muted, textAlign: "center", marginTop: 14, marginBottom: 40 },
  choices: { flexDirection: "row", gap: 20, marginBottom: 28 },
  title: { fontSize: 24, fontWeight: "700", color: C.ink, marginBottom: 6, letterSpacing: 0.5 },
  body: { fontSize: 15, lineHeight: 21, color: C.muted },
  foot: { fontSize: 12, color: C.muted, textAlign: "center", marginTop: 8 },
});
