import type { PropsWithChildren } from "react";
import { useState } from "react";
import {
  KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BrandMark, font, glassShadow, Icon, IconTile, usePalette, useText, type IconName } from "../../components/ui";
import { AccentLine, GlassSurface, WelcomeBackdrop } from "../../components/welcome-art";

function Wordmark() {
  const p = usePalette();
  return <View style={styles.wordmark}>
    <BrandMark size={39} />
    <Text style={[styles.wordmarkText, { color: p.ink }]}>My ERP</Text>
  </View>;
}

function Frame({ children }: PropsWithChildren) {
  const p = usePalette();
  return <View style={[styles.safe, { backgroundColor: p.bg }]}>
    <WelcomeBackdrop quiet dark={p.dark} />
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scroll}>
          <View style={styles.frame}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </View>;
}

export function AuthPanel({ title, subtitle, onBack, icon, step, children }: PropsWithChildren<{
  title: string; subtitle?: string; onBack: () => void; icon: IconName; step?: 1 | 2 | 3;
}>) {
  const t = useText();
  const p = usePalette();
  const steps = [t("Account", "खाता"), t("Email", "ईमेल"), t("Mobile", "मोबाइल")];
  return <Frame>
    <View style={styles.formTop}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("Back", "वापस")} onPress={onBack}
        style={({ pressed }) => [styles.back, { backgroundColor: p.card, borderColor: p.line, opacity: pressed ? 0.7 : 1 }]}>
        <GlassSurface dark={p.dark} />
        <Icon name="arrow-back-outline" size={21} color={p.ink} />
      </Pressable>
      <Wordmark />
    </View>
    {step && <View style={styles.steps} accessibilityLabel={t(`Step ${step} of 3`, `चरण ${step} / 3`)}>
      {steps.map((label, index) => {
        const complete = index + 1 < step;
        const current = index + 1 === step;
        return <View key={label} style={styles.step}>
          <View style={[styles.stepBar, { backgroundColor: complete || current ? p.accent : p.line }]} />
          <Text style={[styles.stepText, { color: current ? p.ink : p.muted }]}>
            {complete && <Icon name="checkmark" size={12} color={p.accent} />}{complete ? " " : ""}{label}
          </Text>
        </View>;
      })}
    </View>}
    <View style={styles.formHeading}>
      {!step && <IconTile name={icon} size={51} />}
      <Text accessibilityRole="header" style={[styles.formTitle, { color: p.ink }]}>{title}</Text>
      <AccentLine />
      {subtitle && <Text style={[styles.formSubtitle, { color: p.muted }]}>{subtitle}</Text>}
    </View>
    <View style={styles.formBody}>{children}</View>
  </Frame>;
}

export function Consent({ label, checked, onToggle, disabled }: {
  label: string; checked: boolean; onToggle: () => void; disabled: boolean;
}) {
  const p = usePalette();
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} disabled={disabled}
    onPress={onToggle} style={({ pressed }) => [styles.consent, { opacity: pressed ? 0.68 : 1 }]}>
    <View style={[styles.checkbox, { backgroundColor: checked ? p.accent : p.card, borderColor: checked ? p.accent : p.line }]}>
      {checked && <Icon name="checkmark" size={15} color={p.inverse} />}
    </View>
    <Text style={[styles.consentText, { color: p.ink }]}>{label}</Text>
  </Pressable>;
}

export function CodeEntry({ value, onChange, disabled }: {
  value: string; onChange: (value: string) => void; disabled: boolean;
}) {
  const p = usePalette();
  const t = useText();
  const [focused, setFocused] = useState(false);
  const label = t("Six-digit code", "छह अंकों का कोड");
  return <View style={{ gap: 7 }}>
    <Text style={[styles.stepText, { color: p.ink }]}>{label}</Text>
    <View style={styles.code}>
      {Array.from({ length: 6 }, (_, index) => <View key={index}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[styles.digit, {
          backgroundColor: value[index] ? p.wash : p.card,
          borderColor: focused && index === Math.min(value.length, 5) ? p.accent : p.line,
        }]}>
        <GlassSurface dark={p.dark} tint={value[index] ? p.wash : undefined} />
        <Text style={[styles.digitText, { color: p.ink }]}>{value[index] || "·"}</Text>
      </View>)}
      <TextInput accessibilityLabel={label} value={value} onChangeText={input => onChange(input.replace(/[^0-9]/g, "").slice(0, 6))}
        style={styles.codeInput} textContentType="oneTimeCode" autoComplete="one-time-code" keyboardType="number-pad"
        maxLength={6} caretHidden editable={!disabled} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
    </View>
  </View>;
}

export function AuthNotice({ children }: PropsWithChildren) {
  const p = usePalette();
  return <View style={[styles.notice, { backgroundColor: p.wash }]}>
    <Icon name="information-circle-outline" color={p.accent} size={19} />
    <Text accessibilityLiveRegion="polite" style={[styles.noticeText, { color: p.ink }]}>{children}</Text>
  </View>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flexGrow: 1, alignItems: "center" },
  frame: { width: "100%", maxWidth: 480, paddingHorizontal: 23, paddingTop: 11, paddingBottom: 28, gap: 20 },
  wordmark: { flexDirection: "row", alignItems: "center", gap: 9, flexShrink: 1 },
  wordmarkText: { fontFamily: font.display, fontSize: 20, letterSpacing: -0.6, flexShrink: 1 },
  formTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 13 },
  back: { width: 44, height: 44, borderWidth: 1, borderRadius: 14, justifyContent: "center", alignItems: "center",
    overflow: "hidden", boxShadow: glassShadow },
  formHeading: { gap: 7 },
  formTitle: { fontFamily: font.display, fontSize: 34, lineHeight: 42, letterSpacing: -1.2 },
  formSubtitle: { fontSize: 15, lineHeight: 23 },
  formBody: { gap: 13 },
  steps: { flexDirection: "row", gap: 8 },
  step: { flex: 1, gap: 6 },
  stepBar: { height: 3, borderRadius: 9 },
  stepText: { fontFamily: font.bold, fontSize: 12, lineHeight: 19 },
  consent: { minHeight: 43, flexDirection: "row", alignItems: "center", gap: 9 },
  checkbox: { width: 22, height: 22, borderWidth: 1.25, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  consentText: { flex: 1, fontSize: 14, lineHeight: 20 },
  code: { flexDirection: "row", gap: 7, position: "relative" },
  digit: { flex: 1, minWidth: 0, height: 54, borderRadius: 13, borderWidth: 1, alignItems: "center",
    justifyContent: "center", overflow: "hidden" },
  digitText: { fontFamily: font.display, fontSize: 23 },
  codeInput: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, opacity: 0.015, fontSize: 16 },
  notice: { flexDirection: "row", gap: 8, padding: 11, alignItems: "flex-start", borderRadius: 12 },
  noticeText: { flex: 1, fontSize: 13, lineHeight: 19 },
});
