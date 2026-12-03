import { useEffect, useId, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";

import { BrandMark, brand, useText } from "./ui";
import { GlassSurface } from "./welcome-art";

export const launchBackground = "#F3F7FF";
const nativeDriver = Platform.OS !== "web";

function LaunchBackdrop() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const color = (part: string) => `url(#${id}${part})`;
  return <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%"
    viewBox="0 0 393 852" preserveAspectRatio="none" accessible={false}>
    <Defs>
      <LinearGradient id={id + "paper"} x1="0" y1="0" x2="0.95" y2="1">
        <Stop stopColor="#FCFDFF" />
        <Stop offset="0.56" stopColor="#F1F6FF" />
        <Stop offset="1" stopColor="#DCEAFF" />
      </LinearGradient>
      <RadialGradient id={id + "glow"} cx="50%" cy="48%" rx="50%" ry="30%">
        <Stop stopColor="#D4E5FF" stopOpacity={0.92} />
        <Stop offset="0.62" stopColor="#DAE8FF" stopOpacity={0.5} />
        <Stop offset="1" stopColor="#ECF3FF" stopOpacity={0} />
      </RadialGradient>
      <LinearGradient id={id + "ribbon"} x1="0" y1="1" x2="1" y2="0">
        <Stop stopColor="#B7D5FC" stopOpacity={0.26} />
        <Stop offset="1" stopColor="#6B9FF0" stopOpacity={0.49} />
      </LinearGradient>
      <LinearGradient id={id + "fold"} x1="0" y1="1" x2="1" y2="0">
        <Stop stopColor="#D7E7FF" stopOpacity={0} />
        <Stop offset="1" stopColor="#A9C9FB" stopOpacity={0.55} />
      </LinearGradient>
    </Defs>
    <Rect width="393" height="852" fill={color("paper")} />
    <Rect width="393" height="852" fill={color("glow")} />
    <Path d="M278 -3 H395 V198 C348 153 280 118 159 145 C216 107 250 47 278 -3Z" fill={color("fold")} />
    <Path d="M278 0 C251 51 223 101 171 135" stroke="#FFFFFF" strokeWidth={1.4} fill="none" />
    <Path d="M-3 815 C112 731 241 867 396 750 V853 H-3Z" fill={color("ribbon")}
      stroke="#FFFFFF" strokeWidth={1.25} />
    <Path d="M-3 843 C137 785 245 887 395 789 V853 H-3Z" fill="#80ADF2" fillOpacity={0.24} />
  </Svg>;
}

export function LaunchScreen({ readyToReveal, onLayout, onIntroComplete, onComplete }: {
  readyToReveal: boolean;
  onLayout: () => void;
  onIntroComplete: () => void;
  onComplete: () => void;
}) {
  const t = useText();
  const entrance = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const [laidOut, setLaidOut] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);

  useEffect(() => {
    let subscribed = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (subscribed) setReduceMotion(enabled);
    }, () => {
      if (subscribed) setReduceMotion(false);
    });
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => { subscribed = false; listener?.remove(); };
  }, []);

  useEffect(() => {
    if (!laidOut || reduceMotion === null) return;
    if (reduceMotion) {
      entrance.setValue(1);
      onIntroComplete();
      return;
    }
    const reveal = Animated.timing(entrance, {
      toValue: 1, duration: 680, easing: Easing.bezier(0.24, 0.62, 0.32, 1),
      useNativeDriver: nativeDriver, isInteraction: false,
    });
    reveal.start(({ finished }) => { if (finished) onIntroComplete(); });
    return () => reveal.stop();
  }, [entrance, laidOut, onIntroComplete, reduceMotion]);

  useEffect(() => {
    if (!readyToReveal || reduceMotion === null) return;
    if (reduceMotion) {
      onComplete();
      return;
    }
    const exit = Animated.timing(fade, {
      toValue: 0, duration: 260, easing: Easing.inOut(Easing.quad), useNativeDriver: nativeDriver, isInteraction: false,
    });
    const frame = requestAnimationFrame(() => exit.start(({ finished }) => {
      if (finished) onComplete();
    }));
    return () => { cancelAnimationFrame(frame); exit.stop(); };
  }, [fade, onComplete, readyToReveal, reduceMotion]);

  const logoScale = entrance.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });
  const copyOpacity = entrance.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0, 1] });
  const copyOffset = entrance.interpolate({ inputRange: [0, 0.35, 1], outputRange: [8, 8, 0] });

  return <Animated.View testID="my-erp-launch" style={[styles.screen, { opacity: fade }]} onLayout={() => {
    if (laidOut) return;
    setLaidOut(true);
    onLayout();
  }} accessibilityLabel="My ERP" accessibilityState={{ busy: true }}>
    <LaunchBackdrop />
    <View style={styles.identity}>
      <Animated.View testID="my-erp-launch-logo" style={[styles.mark, { transform: [{ scale: logoScale }] }]}>
        <GlassSurface tint="#DDEBFF" />
        <BrandMark size={87} />
      </Animated.View>
      <Animated.View testID="my-erp-launch-copy" style={[styles.copy, {
        opacity: copyOpacity, transform: [{ translateY: copyOffset }],
      }]}>
        <Text accessibilityRole="header" style={styles.title}>My ERP</Text>
        <View style={styles.rule} />
        <Text style={styles.caption}>{t("Getting your workspace ready", "आपका कार्यस्थल तैयार हो रहा है")}</Text>
      </Animated.View>
    </View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, zIndex: 1, backgroundColor: launchBackground,
    alignItems: "center", justifyContent: "center", overflow: "hidden" },
  identity: { width: "100%", alignItems: "center" },
  mark: { width: 110, height: 110, borderRadius: 31, borderWidth: 1.4, borderColor: "#FFFFFF",
    backgroundColor: "#E7F0FF", alignItems: "center", justifyContent: "center", overflow: "hidden",
    boxShadow: "0px 15px 32px rgba(40, 95, 181, 0.20)" },
  copy: { position: "absolute", top: 133, alignItems: "center", width: "100%", paddingHorizontal: 18, gap: 10 },
  title: { color: "#070F43", fontSize: 37, lineHeight: 43, fontWeight: "800", letterSpacing: -1.25, textAlign: "center" },
  rule: { width: 26, height: 2.5, borderRadius: 2, backgroundColor: brand.blue },
  caption: { color: "#405584", fontSize: 14, lineHeight: 21, textAlign: "center" },
});
