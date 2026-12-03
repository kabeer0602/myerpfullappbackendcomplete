import { StatusBar } from "expo-status-bar";
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { useAccount } from "../../core/api";
import { BrandMark, font, Icon, useText, type IconName } from "../../components/ui";
import { AccentLine, BlueSurface, GlassSurface, PhotoRibbon, StockGlyph, WelcomeBackdrop } from "../../components/welcome-art";

const navy = "#070F43";
const blue = "#063BF0";

const features: { name: string; hindi: string; icon: IconName }[] = [
  { name: "Stock", hindi: "स्टॉक", icon: "cube-outline" },
  { name: "Purchases", hindi: "खरीद", icon: "cart-outline" },
  { name: "People", hindi: "टीम", icon: "people-outline" },
  { name: "Locations", hindi: "शाखाएँ", icon: "location-outline" },
];

export function Welcome({ showStatusBar, onLogin, onSignup, onLanguage, onSettings }: {
  showStatusBar: boolean;
  onLogin: () => void; onSignup: () => void; onLanguage: () => void; onSettings: () => void;
}) {
  const t = useText();
  const language = useAccount(state => state.language);
  const { width } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const desktop = width >= 780;
  const scale = desktop ? 1 : Math.max(0.77, Math.min(1.11, width / 393));
  const headerPadding = desktop ? 37 : Platform.OS === "web" ? 31 * scale : Math.max(6, 56 * scale - top);
  const signIn = t("Sign in", "साइन इन करें");
  const signup = t("Create account", "खाता बनाएँ");

  return <View style={styles.page}>
    {showStatusBar && <StatusBar style="dark" />}
    <WelcomeBackdrop />
    <SafeAreaView edges={["top", "left", "right"]} style={styles.safe}>
      <ScrollView style={styles.safe} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={[styles.frame, desktop && styles.desktopFrame, {
          paddingTop: headerPadding,
          paddingBottom: bottom + (desktop ? 75 : 55) * scale,
        }]}>
          <View style={styles.topBar}>
            <View style={styles.wordmark}>
              <BrandMark size={43} />
              <Text style={[styles.brand, { fontSize: 23 * scale }]}>My ERP</Text>
            </View>
            <View style={styles.tools}>
              <Pressable accessibilityRole="button" accessibilityLabel={t("Language", "भाषा")} onPress={onLanguage}
                style={({ pressed }) => [styles.glassButton, styles.language, pressed && styles.pressed]}>
                <GlassSurface />
                <Icon name="globe-outline" size={18} color={blue} />
                <Text style={styles.languageText}>{language === "hi" ? "हि" : "EN"}</Text>
                <Icon name="chevron-down" size={14} color={navy} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t("Settings", "सेटिंग्स")} onPress={onSettings}
                style={({ pressed }) => [styles.glassButton, styles.settings, pressed && styles.pressed]}>
                <GlassSurface />
                <Icon name="settings-outline" size={23} color={navy} />
              </Pressable>
            </View>
          </View>

          <View style={[styles.content, desktop && styles.desktopContent, { marginTop: 24 * scale }]}>
            <View style={[styles.hero, desktop && styles.desktopHero]}>
              <View style={styles.photoFrame}>
                <Image source={require("../../../assets/my-erp-welcome.jpg")} resizeMode="cover" style={styles.photo}
                  accessibilityIgnoresInvertColors />
                <PhotoRibbon />
              </View>
            </View>

            <View style={[styles.details, desktop && styles.desktopDetails]}>
              <View style={[styles.copy, { marginTop: desktop ? 0 : 22 * scale }]}>
                <Text accessibilityRole="header" style={[styles.heading, { fontSize: 45 * scale, lineHeight: 42 * scale }]}>
                  {t("Your business.", "आपका व्यवसाय।")}{"\n"}
                  <Text style={styles.headingBlue}>{t("In one place.", "एक ही जगह।")}</Text>
                </Text>
                <View style={{ marginTop: 12 * scale }}><AccentLine /></View>
                <Text style={[styles.subtitle, { fontSize: 15.5 * scale, lineHeight: 19.5 * scale, marginTop: 8 * scale }]}>
                  {t("Manage stock, purchases, and people across locations.", "अपनी सभी शाखाओं का स्टॉक, खरीद और टीम एक जगह संभालें।")}
                </Text>
              </View>

              <View style={[styles.features, { marginTop: 20 * scale }]}>
                {features.map(feature => <View key={feature.name} style={[styles.feature, { minHeight: 72 * scale }]}>
                  <GlassSurface />
                  <View style={styles.featureIcon}>
                    {feature.name === "Stock" ? <StockGlyph /> : <Icon name={feature.icon} size={27} color={blue} />}
                  </View>
                  <Text style={[styles.featureLabel, { fontSize: 12 * scale }]}>{t(feature.name, feature.hindi)}</Text>
                </View>)}
              </View>

              <View style={styles.actions}>
                <Pressable accessibilityRole="button" accessibilityLabel={signIn} onPress={onLogin}
                  style={({ pressed }) => [styles.primary, { minHeight: 54 * scale }, pressed && styles.pressed]}>
                  <BlueSurface />
                  <Text style={[styles.primaryLabel, { fontSize: 19 * scale }]}>{signIn}</Text>
                  <Icon name="arrow-forward-outline" color="#ffffff" size={26} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={signup} onPress={onSignup}
                  style={({ pressed }) => [styles.secondary, { minHeight: 44 * scale }, pressed && styles.pressed]}>
                  <GlassSurface />
                  <Text style={[styles.secondaryLabel, { fontSize: 17 * scale }]}>{signup}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#e6efff" },
  safe: { flex: 1 },
  scroll: { flexGrow: 1, alignItems: "center" },
  frame: { flexGrow: 1, width: "100%", maxWidth: 510, paddingHorizontal: "4.6%" },
  desktopFrame: { flexGrow: 0, maxWidth: 1050, paddingHorizontal: 32 },
  topBar: { marginHorizontal: 6, minHeight: 43, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  wordmark: { flexDirection: "row", alignItems: "center", gap: 9, flexShrink: 1 },
  brand: { color: navy, fontFamily: font.display, letterSpacing: -0.65, flexShrink: 1 },
  tools: { flexDirection: "row", alignItems: "center", gap: 10 },
  glassButton: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", overflow: "hidden",
    borderWidth: 1, borderColor: "#ffffff", backgroundColor: "#eaf2ff",
    boxShadow: "0px 7px 15px rgba(42, 100, 192, 0.19)",
  },
  language: { minWidth: 79, minHeight: 38, borderRadius: 14, paddingHorizontal: 7, gap: 5, borderColor: "#f5faff" },
  languageText: { fontFamily: font.display, color: navy, fontSize: 13 },
  settings: { width: 39, minHeight: 38, borderRadius: 12 },
  pressed: { opacity: 0.76 },
  content: { flexGrow: 1 },
  desktopContent: { flexDirection: "row", alignItems: "center", gap: 36, flexGrow: 0 },
  hero: { width: "100%", aspectRatio: 1.56, borderRadius: 28, boxShadow: "0px 12px 26px rgba(21, 84, 179, 0.31)" },
  desktopHero: { flex: 1.24, width: "auto", aspectRatio: 1.14 },
  photoFrame: { flex: 1, backgroundColor: "#dceaff", borderWidth: 1.6, borderColor: "#f9fcff", borderRadius: 28, overflow: "hidden" },
  photo: { width: "100%", height: "100%" },
  details: { flexGrow: 1 },
  desktopDetails: { flex: 1, minWidth: 0 },
  copy: { marginHorizontal: 9 },
  heading: { color: navy, fontFamily: font.display, letterSpacing: -1.85, includeFontPadding: false },
  headingBlue: { color: blue },
  subtitle: { maxWidth: 301, color: "#3f4d7c", letterSpacing: -0.15, includeFontPadding: false },
  features: { flexDirection: "row", gap: 10, marginHorizontal: 4 },
  feature: {
    flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center", paddingHorizontal: 2, paddingVertical: 9, gap: 6,
    borderWidth: 1.2, borderColor: "#ffffff", borderBottomColor: "#edfaff", borderRadius: 16,
    backgroundColor: "#e7f0ff", overflow: "hidden", boxShadow: "0px 9px 18px rgba(38, 101, 194, 0.22)",
  },
  featureIcon: { height: 30, justifyContent: "center", zIndex: 1 },
  featureLabel: { fontFamily: font.display, color: navy, textAlign: "center", letterSpacing: -0.3 },
  actions: { marginHorizontal: 3, marginTop: "auto", paddingTop: 37, gap: 14 },
  primary: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 4,
    backgroundColor: "#0647df", borderRadius: 25, borderWidth: 1.1, borderColor: "#85e4ff", overflow: "hidden",
    boxShadow: "0px 10px 23px rgba(18, 93, 225, 0.47)",
  },
  primaryLabel: { fontFamily: font.display, color: "#ffffff", letterSpacing: -0.3 },
  secondary: {
    alignItems: "center", justifyContent: "center", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 25,
    borderWidth: 1, borderColor: "#073adb", backgroundColor: "#eaf2ff", overflow: "hidden",
    boxShadow: "0px 8px 18px rgba(45, 109, 199, 0.24)",
  },
  secondaryLabel: { color: "#071b7a", fontFamily: font.display, letterSpacing: -0.3 },
});
