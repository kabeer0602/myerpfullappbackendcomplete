import { memo, useId, type PropsWithChildren } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";

export const WelcomeBackdrop = memo(function WelcomeBackdrop({ quiet = false, dark = false }: { quiet?: boolean; dark?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const fill = (part: string) => `url(#${id}${part})`;
  return <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%"
    viewBox="0 0 393 830" preserveAspectRatio="none" accessible={false}>
    <Defs>
      <LinearGradient id={id + "paper"} x1="0" y1="0" x2="0.64" y2="1">
        <Stop stopColor={dark ? "#101b38" : "#f8faff"} />
        <Stop offset="0.43" stopColor={dark ? "#131d38" : "#eff4fe"} />
        <Stop offset="0.74" stopColor={dark ? "#121b33" : "#e5eeff"} />
        <Stop offset="1" stopColor={dark ? "#192e53" : "#c4dcfb"} />
      </LinearGradient>
      <RadialGradient id={id + "sky"} cx="96%" cy="2%" rx="80%" ry="38%">
        <Stop stopColor="#4683eb" stopOpacity={quiet ? 0.35 : 0.84} />
        <Stop offset="0.5" stopColor="#78a7ee" stopOpacity={quiet ? 0.21 : 0.5} />
        <Stop offset="1" stopColor="#a9c7ef" stopOpacity="0" />
      </RadialGradient>
      <RadialGradient id={id + "glow"} cx="24%" cy="35%" rx="92%" ry="54%">
        <Stop stopColor="#ffffff" stopOpacity={dark ? 0.025 : 0.88} />
        <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
      </RadialGradient>
      <LinearGradient id={id + "sweep"} x1="0" y1="1" x2="0.86" y2="0">
        <Stop stopColor="#ffffff" stopOpacity="0" />
        <Stop offset="0.78" stopColor="#ffffff" stopOpacity="0.12" />
        <Stop offset="1" stopColor="#ffffff" stopOpacity="0.37" />
      </LinearGradient>
      <LinearGradient id={id + "haze"} x1="0.12" y1="1" x2="1" y2="0">
        <Stop stopColor="#c6dbff" stopOpacity="0" />
        <Stop offset="1" stopColor="#c6dbff" stopOpacity={dark ? 0.11 : 0.48} />
      </LinearGradient>
      <LinearGradient id={id + "ocean"} x1="0.1" y1="0" x2="0.8" y2="1">
        <Stop stopColor="#72caff" />
        <Stop offset="0.47" stopColor="#236cdb" />
        <Stop offset="1" stopColor="#153f9d" />
      </LinearGradient>
      <LinearGradient id={id + "tide"} x1="0" y1="0.83" x2="1" y2="0">
        <Stop stopColor="#032075" />
        <Stop offset="0.7" stopColor="#1755cb" />
        <Stop offset="1" stopColor="#45d0ff" />
      </LinearGradient>
      <LinearGradient id={id + "surf"} x1="0" y1="1" x2="1" y2="0">
        <Stop stopColor="#0945cc" />
        <Stop offset="0.59" stopColor="#1484ed" />
        <Stop offset="1" stopColor="#7de2ff" />
      </LinearGradient>
    </Defs>
    <Rect width="393" height="830" fill={fill("paper")} />
    <Rect width="393" height="830" fill={fill("sky")} />
    <Rect width="393" height="830" fill={fill("glow")} />
    <Path d="M235 -3 H280 C224 47 190 84 160 104 C198 63 210 38 235 -3Z" fill={fill("sweep")} />
    <Path d="M235 -3 C214 33 202 59 183 78 M281 -3 C232 40 212 60 187 79"
      stroke="#ffffff" strokeOpacity={quiet ? 0.42 : 0.76} strokeWidth="0.7" fill="none" />
    <Path d="M393 396 C312 459 259 518 212 564 C299 499 343 493 393 488Z"
      fill={fill("haze")} />
    <Path d="M0 781 C133 752 255 790 393 766 V830 H0Z" fill="#a8c9fb" fillOpacity={quiet ? 0.11 : 0.3} />
    <Path d="M0 810 C101 739 209 826 321 812 C348 809 370 802 393 793 V830 H0Z"
      fill={fill("ocean")} opacity={quiet ? 0.19 : 1} stroke="#effbff" strokeOpacity="0.84" strokeWidth="0.7" />
    <Path d="M1 830 C111 758 190 810 259 815 C307 816 348 801 393 789 V830Z" fill={fill("tide")} opacity={quiet ? 0.17 : 1} />
    <Path d="M272 831 C328 805 357 781 394 770 L394 831Z"
      fill={fill("surf")} opacity={quiet ? 0.22 : 1} stroke="#d1faff" strokeOpacity="0.78" strokeWidth="0.7" />
  </Svg>;
});

export const PhotoRibbon = memo(function PhotoRibbon() {
  return <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%"
    viewBox="0 0 360 230" preserveAspectRatio="none" accessible={false}>
    <Defs>
      <LinearGradient id="heroFilm" x1="0" y1="1" x2="1" y2="0">
        <Stop stopColor="#4de3ff" stopOpacity="0.18" />
        <Stop offset="0.64" stopColor="#155bf1" stopOpacity="0.75" />
        <Stop offset="1" stopColor="#e8f6ff" stopOpacity="0.53" />
      </LinearGradient>
      <LinearGradient id="heroRiver" x1="0" y1="1" x2="1" y2="0">
        <Stop stopColor="#006bff" stopOpacity="0.13" />
        <Stop offset="0.64" stopColor="#0558f0" />
        <Stop offset="1" stopColor="#37d8ff" />
      </LinearGradient>
      <LinearGradient id="heroLip" x1="0" y1="0.43" x2="1" y2="1">
        <Stop stopColor="#ffffff" stopOpacity="0" />
        <Stop offset="0.72" stopColor="#c6efff" />
        <Stop offset="1" stopColor="#35d7fe" />
      </LinearGradient>
    </Defs>
    <Path d="M163 230 C238 221 301 218 360 125 L360 230Z" fill="url(#heroFilm)"
      stroke="#f6fcff" strokeOpacity="0.84" strokeWidth="0.75" />
    <Path d="M164 230 C234 219 280 207 360 160 L360 230Z" fill="url(#heroRiver)"
      stroke="#a5edff" strokeOpacity="0.9" strokeWidth="0.85" />
    <Path d="M274 230 C305 211 327 196 360 187 V230Z" fill="#0340d7" fillOpacity="0.63" />
    <Path d="M162 229.1 H333 Q354 229 359 209" fill="none" stroke="url(#heroLip)" strokeWidth="1.8" />
  </Svg>;
});

function SurfaceLayer({ children }: PropsWithChildren) {
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}
    accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{children}</View>;
}

type SurfaceTone = { accent: string; deep: string; highlight: string };

export const BlueSurface = memo(function BlueSurface({ badge = false, tone }: { badge?: boolean; tone?: SurfaceTone }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  return <SurfaceLayer><Svg width="100%" height="100%"
    viewBox="0 0 360 55" preserveAspectRatio="none" accessible={false}>
    <Defs>
      <LinearGradient id={id + "Base"} x1="0.18" y1="1" x2="0.86" y2="0">
        <Stop stopColor={tone?.deep ?? "#001370"} />
        <Stop offset="0.55" stopColor={tone?.accent ?? "#0043db"} />
        <Stop offset="0.83" stopColor={tone?.accent ?? "#006bfc"} />
        <Stop offset="1" stopColor={tone?.highlight ?? "#30dfff"} />
      </LinearGradient>
      <LinearGradient id={id + "Shine"} x1="0" y1="1" x2="1" y2="0">
        <Stop stopColor={tone?.accent ?? "#0046e9"} stopOpacity="0.16" />
        <Stop offset="1" stopColor={tone?.highlight ?? "#22d9ff"} stopOpacity="0.91" />
      </LinearGradient>
    </Defs>
    <Rect width="360" height="55" fill={`url(#${id}Base)`} />
    <Path d={badge ? "M-40 39 C86 15 147 6 280 0 H0Z" : "M0 0 H87 C53 11 17 31 0 53Z"}
      fill={tone?.highlight ?? "#39caff"} fillOpacity={badge ? 0.33 : 0.18} />
    <Path d="M221 56 C274 48 318 18 360 8 V56Z" fill={`url(#${id}Shine)`} />
  </Svg></SurfaceLayer>;
});

export const GlassSurface = memo(function GlassSurface({ tint, dark = false }: { tint?: string; dark?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  return <SurfaceLayer><Svg width="100%" height="100%"
    viewBox="0 0 100 100" preserveAspectRatio="none" accessible={false}>
    <Defs>
      <LinearGradient id={id} x1="0.05" y1="0.02" x2="0.96" y2="0.98">
        <Stop stopColor={dark ? "#293b5e" : "#ffffff"} stopOpacity="0.97" />
        <Stop offset="0.45" stopColor={dark ? "#203151" : "#f3f7ff"} stopOpacity="0.88" />
        <Stop offset="0.86" stopColor={tint ?? (dark ? "#172b50" : "#c7dcfb")} stopOpacity="0.78" />
        <Stop offset="1" stopColor={dark ? "#29446a" : "#e7faff"} stopOpacity="0.99" />
      </LinearGradient>
    </Defs>
    <Rect width="100" height="100" fill={`url(#${id})`} />
  </Svg></SurfaceLayer>;
});

export const AccentLine = memo(function AccentLine({ tone }: { tone?: SurfaceTone }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  return <Svg width={44} height={5} viewBox="0 0 44 5" accessible={false}>
    <Defs><LinearGradient id={id}><Stop stopColor={tone?.accent ?? "#0535ff"} />
      <Stop offset="1" stopColor={tone?.highlight ?? "#39c9f1"} /></LinearGradient></Defs>
    <Rect width={44} height={5} rx={2.5} fill={`url(#${id})`} />
  </Svg>;
});

export const StockGlyph = memo(function StockGlyph() {
  const lines = "M12 1 22 6.7 V18.3 L12 24 2 18.3 V6.7Z M2 6.7 12 12.5 22 6.7 M12 12.5 V24";
  return <Svg width={30} height={30} viewBox="0 0 35 35" accessible={false}>
    <Path d={lines} transform="translate(1 14) scale(.72)" fill="#e8f5ff" stroke="#0642e7" strokeWidth={2.5} strokeLinejoin="round" />
    <Path d={lines} transform="translate(16 14) scale(.72)" fill="#d7eaff" stroke="#0642e7" strokeWidth={2.5} strokeLinejoin="round" />
    <Path d={lines} transform="translate(8.5 1) scale(.72)" fill="#dcedff" stroke="#0642e7" strokeWidth={2.5} strokeLinejoin="round" />
  </Svg>;
});
