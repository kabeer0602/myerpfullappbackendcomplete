import Ionicons from "@expo/vector-icons/Ionicons";
import { createContext, useCallback, useContext, useMemo, useState, type ComponentProps, type PropsWithChildren } from "react";
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet,
  Text, TextInput, View, useColorScheme, type AlertButton, type TextInputProps, type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { signOut, useAccount } from "../core/api";
import { AccentLine, BlueSurface, GlassSurface, WelcomeBackdrop } from "./welcome-art";

export const font = { bold: "ManropeBold", display: "ManropeExtraBold" } as const;
export const brand = { deep: "#102458", blue: "#063BF0", bright: "#9BC5FF", white: "#FFFFFF" };
export const glassShadow = "0px 7px 17px rgba(37, 94, 177, 0.14)";
export type IconName = ComponentProps<typeof Ionicons>["name"];

export type WorkspaceColors = { accent: string; deep: string; tint: string; highlight: string };
const WorkspaceColorsContext = createContext<WorkspaceColors | null>(null);

export function WorkspaceTheme({ colors, children }: PropsWithChildren<{ colors: WorkspaceColors }>) {
  return <WorkspaceColorsContext.Provider value={colors}>{children}</WorkspaceColorsContext.Provider>;
}

export function confirmAction(title: string, message: string, buttons: [AlertButton, AlertButton]) {
  if (Platform.OS === "web") {
    if (globalThis.confirm([title, message].filter(Boolean).join("\n\n"))) buttons[1].onPress?.();
    return;
  }
  Alert.alert(title, message, buttons);
}

export function confirmSignOut(english = "Log out?", hindi = "लॉग आउट करें?") {
  const language = useAccount.getState().language;
  const isHi = language === "hi";
  confirmAction(
    isHi ? hindi : english,
    isHi ? "क्या आप इस डिवाइस से लॉग आउट करना चाहते हैं?" : "Sign out of this device?",
    [
      { text: isHi ? "रद्द करें" : "Cancel", style: "cancel" },
      { text: isHi ? "लॉग आउट" : "Log out", style: "destructive", onPress: () => void signOut() },
    ],
  );
}

export function HeaderAccountActions({ onProfile }: { onProfile?: () => void }) {
  const p = usePalette();
  const t = useText();
  return <View style={styles.headerActions}>
    {onProfile && <Pressable accessibilityRole="button" accessibilityLabel={t("Profile and devices", "प्रोफ़ाइल और डिवाइस")}
      onPress={onProfile} hitSlop={6} style={({ pressed }) => [styles.headerIcon, { borderColor: p.line, backgroundColor: p.card, opacity: pressed ? 0.72 : 1 }]}>
      <Icon name="person-circle-outline" size={20} color={p.ink} />
    </Pressable>}
    <Pressable accessibilityRole="button" accessibilityLabel={t("Log out", "लॉग आउट")}
      onPress={() => confirmSignOut()} hitSlop={6}
      style={({ pressed }) => [styles.headerLogout, { borderColor: p.line, backgroundColor: p.card, opacity: pressed ? 0.72 : 1 }]}>
      <Icon name="log-out-outline" size={16} color={p.accent} />
      <Text style={[styles.headerLogoutText, { color: p.accent }]}>{t("Log out", "लॉग आउट")}</Text>
    </Pressable>
  </View>;
}

export function useText() {
  const language = useAccount(state => state.language);
  return useCallback((english: string, hindi: string) => language === "hi" ? hindi : english, [language]);
}

export function usePalette() {
  const dark = useColorScheme() === "dark";
  const tone = useContext(WorkspaceColorsContext) ?? undefined;
  return useMemo(() => dark
    ? { dark, tone, bg: "#10182A", card: "#19243C", ink: "#F1F5FF", muted: "#B0BCD6", line: "#405179",
        accent: tone?.highlight ?? brand.bright, inverse: "#111B36", wash: tone?.deep ?? "#223665",
        error: "#FFC1B5", errorBg: "#3F252B" }
    : { dark, tone, bg: "#EDF3FF", card: "#F8FBFF", ink: "#070F43", muted: "#3F4D7C", line: "#C9DAF3",
        accent: tone?.accent ?? brand.blue, inverse: "#FFFFFF", wash: tone?.tint ?? "#DFEAFF",
        error: "#9B3031", errorBg: "#FCECEB" }, [dark, tone]);
}

export function Icon(props: ComponentProps<typeof Ionicons>) {
  return <Ionicons {...props} />;
}

export function BrandMark({ size = 44 }: { size?: number }) {
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.brandMark, { width: size, height: size, borderRadius: size * 0.28 }]}>
    <BlueSurface badge />
    <View style={styles.brandBars}>
      {[0.28, 0.46, 0.28].map((height, index) => <View key={index} style={{ width: size * 0.15,
        height: size * height, borderRadius: size * 0.08, backgroundColor: brand.white }} />)}
    </View>
  </View>;
}

export function IconTile({ name, size = 46 }: { name: IconName; size?: number }) {
  const p = usePalette();
  return <View style={[styles.iconTile, { width: size, height: size, borderRadius: size * 0.32,
    borderColor: p.line, backgroundColor: p.wash }]}>
    <GlassSurface dark={p.dark} tint={p.wash} />
    <Icon name={name} size={Math.round(size * 0.49)} color={p.accent} />
  </View>;
}

export function EntryRow({ icon, title, detail, onPress, actionLabel, selected }: {
  icon: IconName; title: string; detail?: string; onPress?: () => void; actionLabel?: string; selected?: boolean;
}) {
  const p = usePalette();
  const content = <>
    <GlassSurface dark={p.dark} tint={p.wash} />
    <IconTile name={icon} />
    <View style={styles.entryCopy}>
      <Text style={[styles.entryTitle, { color: p.ink }]}>{title}</Text>
      {detail && <Text style={[styles.entryDetail, { color: p.muted }]}>{detail}</Text>}
    </View>
    {onPress && <Icon name={selected ? "checkmark-circle" : "chevron-forward"} size={17} color={p.accent} />}
  </>;
  const colors = { backgroundColor: selected ? p.wash : p.card, borderColor: selected ? p.accent : p.line };
  if (!onPress) return <View style={[styles.entry, colors]}>{content}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={[actionLabel, title, detail].filter(Boolean).join(", ")}
    accessibilityState={{ selected }}
    onPress={onPress} style={({ pressed }) => [styles.entry, colors, { opacity: pressed ? 0.75 : 1 }]}>{content}</Pressable>;
}

export function Screen({ title, subtitle, children }: PropsWithChildren<{ title: string; subtitle?: string }>) {
  const p = usePalette();
  return <View style={[styles.fill, { backgroundColor: p.bg }]}>
    <WelcomeBackdrop quiet dark={p.dark} />
    <SafeAreaView edges={["bottom", "left", "right"]} style={styles.fill}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.screen}>
          <View style={styles.pageHeader}>
            <Text accessibilityRole="header" style={[styles.heading, { color: p.ink }]}>{title}</Text>
            <AccentLine tone={p.tone} />
            {subtitle && <Text style={[styles.body, { color: p.muted }]}>{subtitle}</Text>}
          </View>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </View>;
}

export function Card({ children }: PropsWithChildren) {
  const p = usePalette();
  return <View style={[styles.card, { backgroundColor: p.card, borderColor: p.line }]}>
    <GlassSurface dark={p.dark} tint={p.tone ? p.wash : "#e2ecfb"} />
    {children}
  </View>;
}

export function Body({ children, title = false }: PropsWithChildren<{ title?: boolean }>) {
  const p = usePalette();
  return <Text style={[styles.body, { color: title ? p.ink : p.muted }, title && styles.bodyTitle]}>{children}</Text>;
}

export function Action({ label, onPress, quiet = false, disabled = false, busy = false, compact = false, icon, trailingIcon }: {
  label: string; onPress: () => void; quiet?: boolean; disabled?: boolean; busy?: boolean; compact?: boolean;
  icon?: IconName; trailingIcon?: IconName;
}) {
  const p = usePalette();
  const inactive = disabled || busy;
  const color = quiet ? p.ink : brand.white;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: inactive, busy }}
    disabled={inactive} onPress={onPress} style={({ pressed }) => [styles.action, compact && { minHeight: 44, paddingHorizontal: 12 }, {
      backgroundColor: quiet ? p.card : p.tone?.accent ?? brand.blue,
      borderColor: quiet ? p.accent : p.tone?.highlight ?? "#84dcff",
      opacity: disabled && !busy ? 0.48 : pressed ? 0.82 : 1,
    }]}>
    {quiet ? <GlassSurface dark={p.dark} tint={p.wash} /> : <BlueSurface tone={p.tone} />}
    {busy ? <ActivityIndicator color={color} /> : icon ? <Icon name={icon} size={19} color={color} /> : null}
    <Text style={[styles.actionText, { color }]}>{label}</Text>
    {trailingIcon && !busy && <Icon name={trailingIcon} size={19} color={color} />}
  </Pressable>;
}

export function TextAction({ label, onPress, disabled = false, icon, style }: {
  label: string; onPress: () => void; disabled?: boolean; icon?: IconName; style?: ViewStyle;
}) {
  const p = usePalette();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [styles.textAction, style, { opacity: disabled ? 0.45 : pressed ? 0.65 : 1 }]}>
    {icon && <Icon name={icon} color={p.accent} size={18} />}
    <Text style={[styles.textActionLabel, { color: p.accent }]}>{label}</Text>
  </Pressable>;
}

export function Field({ label, icon, revealable = false, secureTextEntry, onFocus, onBlur, style, ...props }: TextInputProps & {
  label: string; icon?: IconName; revealable?: boolean;
}) {
  const p = usePalette();
  const t = useText();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  return <View style={styles.field}>
    <Text style={[styles.fieldLabel, { color: p.ink }]}>{label}</Text>
    <View style={[styles.fieldChrome, { borderColor: focused ? p.accent : p.line, backgroundColor: p.card }]}>
      <GlassSurface dark={p.dark} tint={p.dark ? undefined : "#e6efff"} />
      {icon && <Icon name={icon} size={19} color={focused ? p.accent : p.muted} />}
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        placeholderTextColor={p.muted}
        {...props}
        secureTextEntry={secureTextEntry && !visible}
        onFocus={event => { setFocused(true); onFocus?.(event); }}
        onBlur={event => { setFocused(false); onBlur?.(event); }}
        style={[styles.input, { color: p.ink }, style]}
      />
      {secureTextEntry && revealable && <Pressable
        accessibilityRole="button"
        accessibilityLabel={visible ? t("Hide password", "पासवर्ड छिपाएँ") : t("Show password", "पासवर्ड दिखाएँ")}
        onPress={() => setVisible(value => !value)} style={styles.reveal}>
        <Icon name={visible ? "eye-off-outline" : "eye-outline"} size={20} color={p.muted} />
      </Pressable>}
    </View>
  </View>;
}

export function ErrorText({ value }: { value: unknown }) {
  const p = usePalette();
  return value ? <View style={[styles.error, { backgroundColor: p.errorBg }]}>
    <Icon name="alert-circle-outline" size={20} color={p.error} />
    <Text accessibilityRole="alert" style={{ flex: 1, color: p.error, fontSize: 14, lineHeight: 20 }}>
      {value instanceof Error ? value.message : String(value)}
    </Text>
  </View> : null;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  brandMark: { borderWidth: 1, borderColor: "#438dff", overflow: "hidden", backgroundColor: brand.blue,
    alignItems: "center", justifyContent: "center", boxShadow: glassShadow },
  brandBars: { flexDirection: "row", alignItems: "flex-end", gap: 2.5 },
  iconTile: { alignItems: "center", justifyContent: "center", overflow: "hidden", borderWidth: 1 },
  screen: { width: "100%", maxWidth: 600, alignSelf: "center", paddingHorizontal: 22, paddingTop: 22, paddingBottom: 42, gap: 14 },
  pageHeader: { gap: 5, marginBottom: 5 },
  heading: { fontFamily: font.display, fontSize: 32, lineHeight: 40, letterSpacing: -1.1 },
  body: { fontSize: 15, lineHeight: 23 },
  bodyTitle: { fontFamily: font.bold },
  card: { borderWidth: 1, borderRadius: 21, padding: 17, gap: 11, overflow: "hidden", boxShadow: glassShadow },
  entry: { flexDirection: "row", alignItems: "center", minHeight: 69, padding: 11, gap: 12,
    borderWidth: 1, borderRadius: 17, overflow: "hidden", boxShadow: glassShadow },
  entryCopy: { flex: 1, gap: 3, minWidth: 0 },
  entryTitle: { fontFamily: font.display, fontSize: 15, lineHeight: 21 },
  entryDetail: { fontSize: 13, lineHeight: 19 },
  action: { minHeight: 54, paddingVertical: 10, paddingHorizontal: 14, borderWidth: 1, borderRadius: 24,
    flexDirection: "row", gap: 9, justifyContent: "center", alignItems: "center", overflow: "hidden", boxShadow: glassShadow },
  actionText: { fontFamily: font.display, fontSize: 15, textAlign: "center", flexShrink: 1 },
  textAction: { minHeight: 42, alignSelf: "center", justifyContent: "center", alignItems: "center", flexDirection: "row", gap: 7 },
  textActionLabel: { fontFamily: font.display, fontSize: 13, textAlign: "center", flexShrink: 1 },
  field: { gap: 6 },
  fieldLabel: { fontFamily: font.bold, fontSize: 13, lineHeight: 19 },
  fieldChrome: { borderWidth: 1, borderRadius: 15, minHeight: 54, flexDirection: "row", alignItems: "center",
    paddingLeft: 13, paddingRight: 7, gap: 10, overflow: "hidden" },
  input: { flex: 1, minWidth: 0, minHeight: 52, paddingRight: 5, paddingVertical: 10, fontSize: 16 },
  reveal: { minHeight: 44, width: 39, justifyContent: "center", alignItems: "center" },
  error: { flexDirection: "row", alignItems: "flex-start", gap: 9, borderRadius: 13, padding: 11 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerIcon: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  headerLogout: { flexDirection: "row", alignItems: "center", gap: 5, height: 34, paddingHorizontal: 10, borderRadius: 17, borderWidth: 1 },
  headerLogoutText: { fontFamily: font.display, fontSize: 12 },
});
