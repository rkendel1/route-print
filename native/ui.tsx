/** Small pieces shared by RoutePrint's screens. */
import { useState, type ReactNode } from "react";
import { useDesktop } from "./layout";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
// @ts-ignore FeltKit's build typecheck cannot see native.json modules; `npm run typecheck:native` checks them.
import { useSafeAreaInsets } from "react-native-safe-area-context";
// @ts-ignore see above
import Svg, { Path } from "react-native-svg";
import { useNav } from "./nav";
import { C } from "./theme";

export function Header({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
      <View style={styles.headerRow}>
        {nav.depth > 1 ? <IconButton label="Back" path="m15 5-7 7 7 7" onPress={nav.back} /> : <View style={{ width: 44 }} />}
        <View style={styles.fill}>
          <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.headerSub} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right ?? <View style={{ width: 44 }} />}
      </View>
    </View>
  );
}

export function IconButton({ label, path, onPress, disabled, filled }: { label: string; path: string; onPress(): void; disabled?: boolean; filled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} style={({ pressed }) => [styles.iconButton, filled && styles.iconFilled, pressed && styles.pressed, disabled && styles.disabled]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}>
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Path d={path} stroke={C.ink} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Pressable>
  );
}

export function PrimaryButton({ label, onPress, disabled, secondary }: { label: string; onPress(): void; disabled?: boolean; secondary?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.primary, secondary && styles.secondary, pressed && styles.pressed, disabled && styles.disabled]} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}>
      <Text style={[styles.primaryText, secondary && styles.secondaryText]}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress(): void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ selected: !!selected }}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title.toUpperCase()}</Text>
      {children}
    </View>
  );
}

type Size = { width: number; height: number };

/**
 * A screen's scrolling body and footer. `visual` is the screen's map or poster, drawn to fit the size it is given: on a
 * phone it is the first thing in the body (at `visualWidth`); on a desktop it fills the left and the rest is a sidebar.
 */
export function Screen({ children, footer, visual, visualWidth = 0 }: { children: ReactNode; footer?: ReactNode; visual?: (size: Size) => ReactNode; visualWidth?: number }) {
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const [pane, setPane] = useState<Size | null>(null);
  if (desktop && visual)
    return (
      <View style={[styles.fill, { flexDirection: "row" }]}>
        <View style={styles.stage}>
          <View style={styles.stageInner} onLayout={(e) => setPane({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
            {pane ? visual(pane) : null}
          </View>
        </View>
        <View style={styles.sidebar}>
          <ScrollView style={styles.fill} contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </View>
    );
  if (desktop)
    return (
      <View style={styles.fill}>
        <ScrollView style={styles.fill} contentContainerStyle={[styles.column, { padding: 32 }]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? (
          <View style={styles.footer}>
            <View style={[styles.column, { flexDirection: "row", gap: 10, paddingHorizontal: 32 }]}>{footer}</View>
          </View>
        ) : null}
      </View>
    );
  return (
    <View style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={{ padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        {visual?.({ width: visualWidth, height: Infinity })}
        {children}
      </ScrollView>
      {footer ? <View style={[styles.footer, { paddingBottom: insets.bottom + 10 }]}>{footer}</View> : null}
    </View>
  );
}

export function Note({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "warn" | "bad" | "good" }) {
  return <Text style={[styles.note, { color: tone === "muted" ? C.muted : C[tone] }]}>{children}</Text>;
}

/** "© OpenStreetMap contributors", shown under every map in the app (as on the prints). */
export function Attribution() {
  const nav = useNav();
  return (
    <Pressable onPress={() => nav.push({ name: "attribution" })} accessibilityRole="link" hitSlop={6}>
      <Text style={styles.attribution}>Map data © OpenStreetMap contributors</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  fill: { flex: 1 },
  stage: { flex: 1, padding: 32, backgroundColor: "#ece8de" },
  stageInner: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  sidebar: { width: 400, backgroundColor: C.paper, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: C.line },
  column: { width: "100%", maxWidth: 680, alignSelf: "center" },
  header: { backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingBottom: 6 },
  headerTitle: { fontSize: 17, fontWeight: "600", color: C.ink, textAlign: "center" },
  headerSub: { fontSize: 13, color: C.muted, textAlign: "center" },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  iconFilled: { backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.35 },
  primary: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 15, paddingHorizontal: 20, alignItems: "center", flexGrow: 1 },
  secondary: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  primaryText: { color: C.accentInk, fontWeight: "700", fontSize: 16 },
  secondaryText: { color: C.ink },
  chip: { paddingVertical: 8, paddingHorizontal: 13, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, marginRight: 8, marginBottom: 8 },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  chipText: { color: C.ink, fontSize: 14 },
  chipTextOn: { color: C.accentInk, fontWeight: "600" },
  section: { marginBottom: 18 },
  sectionTitle: { fontSize: 12, letterSpacing: 1.2, color: C.muted, marginBottom: 8, fontWeight: "600" },
  footer: { paddingHorizontal: 16, paddingTop: 10, backgroundColor: C.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, flexDirection: "row", gap: 10 },
  note: { fontSize: 13, lineHeight: 18, marginTop: 6 },
  attribution: { fontSize: 11, color: C.muted, textAlign: "right", marginTop: 4, textDecorationLine: "underline" },
});
