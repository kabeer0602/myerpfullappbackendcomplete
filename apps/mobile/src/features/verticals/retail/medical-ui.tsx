import { createContext, memo, useContext, useId, type PropsWithChildren, type ReactNode } from "react";
import { useIsFocused } from "@react-navigation/native";
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { font, Icon, type IconName } from "../../../components/ui";

export const medical = {
  bg: "#061625", card: "#112638", lightCard: "#1B3149", border: "#304A61", text: "#F4F8FE",
  muted: "#CFDCE9", dim: "#A7BACE", green: "#53F395", mint: "#8AFFC0", deepGreen: "#073D32",
  yellow: "#FFCF3E", red: "#FF7581", ink: "#021A15",
};

type RetailAppearance = "medical" | "meat-red" | "meat-green" | "grocery" | "garage-bike" | "garage-car";
const RetailAppearanceContext = createContext<RetailAppearance>("medical");
export function RetailTheme({ appearance, children }: PropsWithChildren<{ appearance: RetailAppearance }>) {
  return <RetailAppearanceContext.Provider value={appearance}>{children}</RetailAppearanceContext.Provider>;
}
const useAppearance = () => useContext(RetailAppearanceContext);
const redPalette = { ...medical, bg: "#0C0D18", border: "#583740", green: "#FF5A74", mint: "#FFA8B5" };
const garagePalette = { ...medical, bg: "#081321", border: "#3B5367", green: "#32EADA", mint: "#8BF8EB", yellow: "#FFB642" };
export function useRetailPalette() {
  const appearance = useAppearance();
  return appearance.startsWith("garage-") ? garagePalette : appearance === "meat-red" ? redPalette : medical;
}

export const ms = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  fill: { flex: 1, minWidth: 0 },
  group: { gap: 8 },
  list: { gap: 5 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  divider: { borderBottomColor: "#2A4258", borderBottomWidth: StyleSheet.hairlineWidth },
  tableRow: { minHeight: 34, paddingVertical: 6 },
  end: { textAlign: "right" },
});

type Fill = "page" | "card" | "green" | "button" | "warning" | "danger" | "ink";
const gradients: Record<Fill, [string, string]> = {
  page: ["#101B30", "#041523"], card: ["#1A3047", "#0C1D30"], green: ["#0F5443", "#042D2A"],
  button: ["#80FFC1", "#03CC6F"], warning: ["#3E3925", "#142739"], danger: ["#3E263A", "#1C2339"],
  ink: ["#365267", "#243949"],
};
const redGradients: Record<Fill, [string, string]> = {
  page: ["#161320", "#080D17"], card: ["#2C2633", "#151623"], green: ["#64172B", "#2C101D"],
  button: ["#FF5775", "#C40025"], warning: ["#3E3228", "#211A25"], danger: ["#5E1927", "#271421"],
  ink: ["#4A3945", "#2A2230"],
};
const garageGradients: Record<Fill, [string, string]> = {
  page: ["#162030", "#081321"], card: ["#24374B", "#0E1B2B"], green: ["#08565D", "#0B2B34"],
  button: ["#FF9837", "#E85000"], warning: ["#683919", "#29201F"], danger: ["#612F2D", "#2D1E28"],
  ink: ["#384C5F", "#21303F"],
};

export const Gradient = memo(function Gradient({ kind }: { kind: Fill }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const appearance = useAppearance();
  const [top, bottom] = (appearance.startsWith("garage-") ? garageGradients : appearance === "meat-red" ? redGradients : gradients)[kind];
  return <View style={StyleSheet.absoluteFill} pointerEvents="none">
    <Svg width="100%" height="100%" preserveAspectRatio="none">
      <Defs><LinearGradient id={id} x1="0%" y1="0%" x2={kind === "button" ? "0%" : "90%"} y2="100%">
        <Stop offset="0" stopColor={top} /><Stop offset="1" stopColor={bottom} />
      </LinearGradient></Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  </View>;
});

function HeaderGlow() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const appearance = useAppearance();
  const red = appearance === "meat-red";
  const garage = appearance.startsWith("garage-");
  return <View pointerEvents="none" style={styles.glow}>
    <Svg width="100%" height="100%" viewBox="0 0 440 172" preserveAspectRatio="none">
      <Defs><LinearGradient id={id} x1="10%" x2="92%" y1="82%" y2="8%">
        <Stop offset="0" stopColor="#0E3645" stopOpacity="0" />
        <Stop offset=".58" stopColor={red ? "#FF0C42" : garage ? "#38D5CB" : "#00DC81"} stopOpacity={red ? ".35" : garage ? ".07" : ".18"} />
        <Stop offset="1" stopColor={red ? "#E40036" : "#00AE88"} stopOpacity="0" />
      </LinearGradient></Defs>
      <Path d="M111 136 Q225 118 285 53 Q330 4 390 0 L438 0 Q355 22 326 62 Q261 135 111 136" fill={`url(#${id})`} />
      <Path d="M158 122 Q231 90 266 39 Q290 8 364 0 L420 0 Q343 22 310 59 Q251 120 158 122" fill={`url(#${id})`} opacity=".65" />
    </Svg>
  </View>;
}

const headerArt = require("../../../../assets/medical-header-art.png");
const artCells = { alerts: [0, 0], purchases: [1, 0], daily: [0, 1], settings: [1, 1] } as const;
const meatArt = require("../../../../assets/meat-shop-art.png");
const groceryArt = require("../../../../assets/grocery-shop-art.png");
const garageArt = require("../../../../assets/garage-shop-art.png");
const meatCells = {
  chicken: [0, 0], mutton: [1, 0], fish: [2, 0], eggs: [0, 1], marinated: [1, 1],
  hero: [2, 1], store: [0, 2], purchases: [1, 2], settings: [2, 2],
} as const;
const groceryCells = {
  store: [0, 0], hero: [1, 0], purchases: [2, 0],
  staples: [0, 1], "oils-ghee": [1, 1], snacks: [2, 1],
  dairy: [0, 2], beverages: [1, 2], settings: [2, 2],
} as const;
const garageCells = {
  bike: [0, 0], car: [1, 0], oils: [2, 0], chain: [0, 1], brakes: [1, 1], filters: [2, 1], tyres: [0, 2], batteries: [1, 2],
  services: [2, 2],
} as const;

function RetailSprite({ art, cell, size, style }: {
  art: number; cell: readonly [number, number]; size: number; style?: StyleProp<ViewStyle>;
}) {
  const [column, row] = cell;
  return <View aria-hidden pointerEvents="none" style={[{ width: size, height: size * .84, overflow: "hidden", flexShrink: 0 }, style]}>
    <Image source={art} resizeMode="stretch" fadeDuration={0}
      style={{ position: "absolute", width: size * 3, height: size * 3, left: -column * size, top: -row * size - size * .08 }} />
  </View>;
}

export function GoodsArt({ kind, size = 84, style }: {
  kind: "hero" | "store" | "purchases" | "settings"; size?: number; style?: StyleProp<ViewStyle>;
}) {
  const appearance = useAppearance();
  const grocery = appearance === "grocery";
  if (appearance.startsWith("garage-")) return <GarageArt kind={kind === "purchases" ? "filters" : "vehicle"} size={size} style={style} />;
  return <RetailSprite art={grocery ? groceryArt : meatArt} cell={grocery ? groceryCells[kind] : meatCells[kind]} size={size} style={style} />;
}

export function GarageArt({ kind = "vehicle", size = 84, style }: {
  kind?: "vehicle" | keyof typeof garageCells; size?: number; style?: StyleProp<ViewStyle>;
}) {
  const appearance = useAppearance();
  const key = kind === "vehicle" ? (appearance === "garage-car" ? "car" : "bike") : kind;
  return <RetailSprite art={garageArt} cell={garageCells[key]} size={size} style={style} />;
}

export function ProductIcon({ product, size = 37 }: {
  product?: { meat_category?: string | null; grocery_category?: string | null; garage_category?: string | null; name?: string; category?: string }; size?: number;
}) {
  const appearance = useAppearance();
  if (appearance === "medical") return <PillIcon size={size} />;
  if (appearance.startsWith("garage-")) {
    const name = product?.name?.toLowerCase() ?? "";
    const category = product?.garage_category ?? product?.category?.toLowerCase().replace("chain & drive", "chain") ?? "";
    if (Object.hasOwn(garageCells, category)) return <GarageArt kind={category as keyof typeof garageCells} size={size + 6} />;
    const key = /oil/.test(name) ? "oils" : /brake/.test(name) ? "brakes" : /(chain|sprocket)/.test(name) ? "chain" :
      /(filter|plug)/.test(name) ? "filters" : /(tyre|tire|tube)/.test(name) ? "tyres" : /battery/.test(name) ? "batteries" : "services";
    return <GarageArt kind={key} size={size + 6} />;
  }
  if (appearance === "grocery") {
    const name = product?.name?.toLowerCase() ?? "";
    const key = product?.grocery_category ?? product?.category?.toLowerCase().replace("oils & ghee", "oils-ghee") ??
      (/(atta|rice|flour|sugar|dal|salt|bread)/.test(name) ? "staples" :
      /(oil|ghee)/.test(name) ? "oils-ghee" : /(milk|curd|paneer|butter)/.test(name) ? "dairy" :
        /(juice|cola|tea|coffee|water)/.test(name) ? "beverages" :
          /(noodle|chips|biscuit|snack|maggi|lay)/.test(name) ? "snacks" : "hero");
    const cell = Object.hasOwn(groceryCells, key) ? groceryCells[key as keyof typeof groceryCells] : groceryCells.hero;
    return <RetailSprite art={groceryArt} cell={cell} size={size + 7} />;
  }
  const category = product?.meat_category ?? ["chicken", "mutton", "fish", "eggs", "marinated"]
    .find(key => product?.name?.toLowerCase().includes(key));
  const art = category && Object.hasOwn(meatCells, category) ? category as keyof typeof meatCells : "hero";
  return <RetailSprite art={meatArt} cell={meatCells[art]} size={size + 8} />;
}

export function HeaderArt({ kind }: { kind: keyof typeof artCells }) {
  const appearance = useAppearance();
  const [column, row] = artCells[kind];
  const size = 86;
  if (appearance !== "medical") return <GoodsArt kind={kind === "daily" || kind === "alerts" ? "hero" : kind}
    size={appearance === "grocery" ? 96 : 119} />;
  return <View aria-hidden pointerEvents="none" style={styles.headerArt}>
    <Image source={headerArt} resizeMode="stretch" fadeDuration={0}
      style={{ position: "absolute", width: size * 2, height: size * 2, left: -column * size, top: -row * size - 9 }} />
  </View>;
}

export function MText({ children, tone = "text", size = 13, bold = false, lines, style }: PropsWithChildren<{
  tone?: keyof typeof medical; size?: number; bold?: boolean; lines?: number; style?: StyleProp<TextStyle>;
}>) {
  const palette = useRetailPalette();
  return <Text numberOfLines={lines} style={[{ color: palette[tone], fontSize: size, lineHeight: size + 4,
    fontFamily: bold ? font.bold : undefined }, style]}>{children}</Text>;
}

export function Panel({ children, style, tone = "card", onPress, label }: PropsWithChildren<{
  style?: StyleProp<ViewStyle>; tone?: "card" | "green" | "warning" | "danger"; onPress?: () => void; label?: string;
}>) {
  const appearance = useAppearance();
  const red = appearance === "meat-red";
  const garage = appearance.startsWith("garage-");
  const frame = [styles.panel, tone === "green" && styles.greenBorder, tone === "danger" && styles.dangerBorder,
    red && { borderColor: tone === "green" || tone === "danger" ? "#9D344B" : redPalette.border },
    garage && { borderColor: tone === "green" ? "#16857F" : tone === "warning" ? "#9F602E" : tone === "danger" ? "#A64B44" : garagePalette.border }, style];
  const content = <><Gradient kind={tone} />{children}</>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [...frame, pressed && styles.pressed]}>{content}</Pressable> : <View style={frame}>{content}</View>;
}

export function Glyph({ name, tone = "green", size = 37, decorative = false }: {
  name: IconName; tone?: "green" | "muted" | "yellow" | "red"; size?: number; decorative?: boolean;
}) {
  const palette = useRetailPalette();
  return <View accessibilityElementsHidden={decorative} importantForAccessibility={decorative ? "no" : "auto"}
    style={[styles.glyph, { width: size, height: size, borderRadius: size * .24 },
      tone === "green" ? styles.greenGlyph : tone === "red" ? styles.redGlyph : tone === "yellow" ? styles.yellowGlyph : null]}>
    <Gradient kind={tone === "green" ? "green" : tone === "yellow" ? "warning" : tone === "red" ? "danger" : "ink"} />
    <Icon name={name} size={Math.round(size * .58)} color={palette[tone]} />
  </View>;
}

export function PillIcon({ size = 37 }: { size?: number }) {
  return <View style={[styles.glyph, { width: size, height: size, borderRadius: size * .24 }]}>
    <Gradient kind="ink" />
    <View style={styles.pillArt}>
      <Svg width={size * .71} height={size * .71} viewBox="0 0 32 32">
        <Rect x="1" y="9" width="30" height="14" rx="7" fill="#E4EDF0" transform="rotate(-47 16 16)" />
        <Path d="M9 9 H16 V23 H9 A7 7 0 0 1 9 9" fill="#A7B5C0" transform="rotate(-47 16 16)" />
        <Rect x="1.8" y="9.8" width="28.4" height="12.4" rx="6.2" fill="none" stroke="#F5FFFF" strokeWidth="1.2" transform="rotate(-47 16 16)" />
      </Svg>
    </View>
  </View>;
}

function MedicalMark() {
  const appearance = useAppearance();
  return <View aria-hidden style={[styles.glyph, styles.mark]}>
    <Gradient kind="button" />
    {appearance === "medical" ? <><View style={styles.markHorizontal} /><View style={styles.markVertical} /></> :
      <Icon name={appearance === "garage-car" ? "car-sport" : appearance === "garage-bike" ? "bicycle" :
        appearance === "meat-red" ? "storefront" : "cart"} size={18} color="#FFFFFF" />}
  </View>;
}

export function IconButton({ name, label, onPress, color = medical.text, highlight = false }: {
  name: IconName; label: string; onPress: () => void; color?: string; highlight?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
    style={({ pressed }) => [styles.iconButton, highlight && styles.iconHighlight, pressed && styles.pressed]}>
    <Icon name={name} color={color} size={22} />
  </Pressable>;
}

export function MButton({ label, accessibilityLabel, icon, trailing, onPress, quiet = false, mini = false, disabled = false, busy = false, style }: {
  label: string; icon?: IconName; trailing?: IconName; onPress: () => void; quiet?: boolean; mini?: boolean;
  disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle>; accessibilityLabel?: string;
}) {
  const appearance = useAppearance();
  const red = appearance === "meat-red";
  const garage = appearance.startsWith("garage-");
  const tone = quiet || red || garage ? "text" : "ink";
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ disabled: disabled || busy, busy }}
    onPress={onPress} disabled={disabled || busy} style={({ pressed }) => [styles.button, mini && styles.smallButton,
      quiet && styles.quietButton, red && { borderColor: quiet ? "#714853" : "#F44967" },
      garage && { borderColor: quiet ? "#368789" : "#FF9D49" }, style, (pressed || disabled) && styles.pressed]}>
    <Gradient kind={quiet ? garage ? "green" : "card" : "button"} />
    {busy ? <ActivityIndicator size="small" color={medical[tone]} /> : icon && <Icon name={icon} size={mini ? 16 : 20} color={medical[tone]} />}
    <MText bold size={mini ? 11 : 14} tone={tone} style={styles.centerText}>{label}</MText>
    {trailing && <Icon name={trailing} size={17} color={medical[tone]} />}
  </Pressable>;
}

export function Chip({ label, active = false, icon, color, onPress }: {
  label: string; active?: boolean; icon?: IconName; color?: string; onPress: () => void;
}) {
  const appearance = useAppearance();
  const red = appearance === "meat-red";
  const garage = appearance.startsWith("garage-");
  const activeTone = red || garage ? "text" : "ink";
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }} onPress={onPress}
    style={({ pressed }) => [styles.chip, active && styles.chipActive, red && { borderColor: active ? "#F44967" : "#734751" }, pressed && styles.pressed]}>
    <Gradient kind={active ? garage ? "green" : "button" : "card"} />
    {icon && <Icon name={icon} color={active ? medical[activeTone] : color ?? (red ? redPalette.green : medical.green)} size={15} />}
    <MText size={11} bold={active} tone={active ? activeTone : "text"} lines={1}>{label}</MText>
  </Pressable>;
}

export function Chips({ children }: PropsWithChildren) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
    contentContainerStyle={styles.chips}>{children}</ScrollView>;
}

export function Tag({ children, tone = "green", icon }: PropsWithChildren<{ tone?: "green" | "yellow" | "red"; icon?: IconName }>) {
  return <View style={[styles.tag, tone === "yellow" ? styles.tagYellow : tone === "red" ? styles.tagRed : styles.tagGreen]}>
    {icon && <Icon name={icon} size={11} color={medical[tone]} />}<MText tone={tone} bold size={10} style={{ color: medical[tone] }}>{children}</MText>
  </View>;
}

export function MField({ label, icon, style, ...props }: TextInputProps & { label?: string; icon?: IconName }) {
  const palette = useRetailPalette();
  return <View style={styles.fieldGroup}>
    {!!label && <MText size={11} tone="muted">{label}</MText>}
    <View style={[styles.field, !label && styles.search]}>
      <Gradient kind="card" />
      {icon && <Icon name={icon} size={19} color={medical.muted} />}
      <TextInput {...props} accessibilityLabel={props.accessibilityLabel ?? label ?? props.placeholder} placeholderTextColor={medical.dim}
        selectionColor={palette.green} style={[styles.input, style]} />
    </View>
  </View>;
}

export function Section({ title, detail, action, onPress }: { title: string; detail?: string; action?: string; onPress?: () => void }) {
  const palette = useRetailPalette();
  return <View style={ms.between}>
    <Text accessibilityRole="header" style={styles.section}>{title}{detail && <Text style={styles.sectionDetail}> {detail}</Text>}</Text>
    {action && onPress && <Pressable accessibilityRole="button" accessibilityLabel={action} onPress={onPress} hitSlop={6} style={ms.row}>
      <MText size={11} bold tone="green">{action}</MText><Icon name="arrow-forward" size={13} color={palette.green} />
    </Pressable>}
  </View>;
}

export function MStatus({ error, loading, empty }: { error?: unknown; loading?: boolean; empty?: string | false }) {
  const palette = useRetailPalette();
  if (error) return <MText tone="red">{error instanceof Error ? error.message : typeof error === "string" ? error : "Something went wrong. Try again."}</MText>;
  if (loading) return <ActivityIndicator color={palette.green} style={styles.loading} />;
  return empty ? <MText tone="muted" style={styles.empty}>{empty}</MText> : null;
}

export function MShell({ title, subtitle, onBack, branded, headerAction, children, footer }: PropsWithChildren<{
  title: string; subtitle?: string; onBack?: () => void; branded?: boolean; headerAction?: ReactNode; footer?: ReactNode;
}>) {
  const focused = useIsFocused();
  const appearance = useAppearance();
  const palette = useRetailPalette();
  return <View style={styles.screen}>
    {focused && <StatusBar style="light" />}
    <Gradient kind="page" />
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={[styles.workspace, appearance.startsWith("meat-") && styles.meatWorkspace]}>
        <HeaderGlow />
        <View style={styles.header}>
          {onBack && <IconButton name="arrow-back" label="Go back" onPress={onBack} />}
          {branded && <MedicalMark />}
          <View style={ms.fill}>
            <Text accessibilityRole="header" style={styles.headerTitle} numberOfLines={1}>{title}</Text>
            {subtitle && <MText tone="muted" size={12}>{subtitle}</MText>}
          </View>
          {headerAction}
        </View>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.safe}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
          {footer && <View style={[styles.footer, { backgroundColor: palette.bg }]}>{footer}</View>}
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  </View>;
}

export function Bars({ values, labels, currency = true, line = false }: { values: number[]; labels: string[]; currency?: boolean; line?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const appearance = useAppearance();
  const red = appearance === "meat-red";
  const garage = appearance.startsWith("garage-");
  const highlight = garage && !line ? values.indexOf(Math.max(0, ...values)) : -1;
  const limit = Math.max(4, Math.ceil(Math.max(0, ...values) / 4) * 4);
  const peak = limit < 100 ? limit : Math.ceil(limit / 400) * 400;
  const x = (index: number) => (index + .5) * (280 / Math.max(1, values.length));
  const y = (value: number) => 78 - (value / peak) * 72;
  const width = Math.min(25, 155 / Math.max(values.length, 1));
  const points = values.map((value, index) => `${x(index)},${y(value)}`);
  return <View>
    <View style={styles.chart}>
      <View style={styles.axis}>{[1, .75, .5, .25, 0].map(ratio => {
        const amount = peak * ratio;
        return <MText key={ratio} size={9} tone="muted">{amount >= 1000 ? `${Number((amount / 1000).toFixed(1))}K` : amount}</MText>;
      })}</View>
      <View style={ms.fill}>
        <Svg width="100%" height="82" viewBox="0 0 280 82" preserveAspectRatio="none"
          accessibilityLabel={labels.map((label, i) => `${label} ${currency ? "₹" : ""}${values[i]}`).join(", ")}>
          <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={red ? "#FF5974" : garage ? "#28F1DF" : "#51FBB2"} />
            <Stop offset="1" stopColor={red ? "#8A0A29" : garage ? "#007C84" : "#087C61"} stopOpacity={line ? .06 : 1} />
          </LinearGradient>{highlight >= 0 && <LinearGradient id={id + "Peak"} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFB648" /><Stop offset="1" stopColor="#EB6304" />
          </LinearGradient>}</Defs>
          {[6, 24, 42, 60, 78].map(offset => <Path key={offset} d={`M0 ${offset}H280`} stroke="#345167" strokeWidth=".6" />)}
          {line && values.length > 0 ? <>
            <Path d={`M${x(0)},78 L${points.join(" L")} L${x(values.length - 1)},78 Z`} fill={`url(#${id})`} opacity=".52" />
            <Path d={`M${points.join(" L")}`} stroke={garage ? garagePalette.green : "#54FFAE"} strokeWidth="2" fill="none" />
            {values.map((value, index) => <Circle key={index} cx={x(index)} cy={y(value)} r="2.8" fill={garage ? garagePalette.mint : "#A1FFD1"} />)}
          </> : values.map((value, index) => <Rect key={index} x={x(index) - width / 2} y={y(value)} width={width}
            height={Math.max(1, 78 - y(value))} rx="2" fill={`url(#${id}${index === highlight && value > 0 ? "Peak" : ""})`} opacity={value ? 1 : .35} />)}
        </Svg>
        <View style={styles.chartLabels}>{labels.map((label, index) => <MText key={index} size={9} lines={1}
          tone="muted" style={styles.chartLabel}>{label}</MText>)}</View>
      </View>
    </View>
  </View>;
}

export const chartColors = ["#51F986", "#43E7D9", "#58B9F3", "#B2EAFF"];
export function Donut({ values, label, size = 100, colors = chartColors }: { values: number[]; label: string; size?: number; colors?: string[] }) {
  const total = values.reduce((sum, value) => sum + value, 0);
  const circumference = 2 * Math.PI * 42;
  let start = 0;
  return <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
    <Svg width={size} height={size} viewBox="0 0 110 110" style={StyleSheet.absoluteFill}>
      <Circle cx="55" cy="55" r="42" stroke="#244257" strokeWidth="15" fill="none" />
      {total > 0 && values.map((value, i) => {
        if (!value) return null;
        const length = value / total * circumference;
        const offset = start;
        start += length;
        return <Circle key={i} cx="55" cy="55" r="42" stroke={colors[i % colors.length]} strokeWidth="15"
          fill="none" strokeDasharray={`${length} ${circumference}`} strokeDashoffset={-offset} transform="rotate(-90 55 55)" />;
      })}
    </Svg>
    <MText bold size={10} style={styles.centerText}>{label}</MText><MText size={9} tone="muted">Total</MText>
  </View>;
}

const moneyWholeFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const moneyPaiseFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const countFormatter = new Intl.NumberFormat("en-IN");
const defaultDateFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric",
});
const defaultTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit",
});

export const money = (value: string | number = 0, showPaise = false) =>
  (showPaise ? moneyPaiseFormatter : moneyWholeFormatter).format(Number(value));
export const number = (value = 0) => countFormatter.format(Number(value));
const indiaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});
export const indiaDay = (date = new Date()) => {
  const parts = Object.fromEntries(indiaDate.formatToParts(date).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join("-");
};
export const dateLabel = (date?: string | null, options?: Intl.DateTimeFormatOptions) => {
  if (!date) return "—";
  const parsed = new Date(date.length === 10 ? date + "T12:00:00+05:30" : date);
  if (Number.isNaN(parsed.getTime())) return date;
  return options ? parsed.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", ...options }) : defaultDateFormatter.format(parsed);
};
export const timeLabel = (date: string) => defaultTimeFormatter.format(new Date(date));

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: medical.bg },
  safe: { flex: 1 },
  workspace: { flex: 1, width: "100%", maxWidth: 520, alignSelf: "center" },
  meatWorkspace: { maxWidth: 660 },
  glow: { position: "absolute", top: -25, left: 0, right: 0, height: 172 },
  headerArt: { width: 86, height: 68, overflow: "hidden", flexShrink: 0 },
  header: { paddingHorizontal: 13, paddingTop: 8, paddingBottom: 8, minHeight: 51, flexDirection: "row", alignItems: "center", gap: 8 },
  headerTitle: { color: medical.text, fontFamily: font.display, fontSize: 18, lineHeight: 24 },
  content: { paddingHorizontal: 14, paddingTop: 6, paddingBottom: 16, gap: 10 },
  footer: { paddingHorizontal: 14, paddingTop: 7, paddingBottom: 10, backgroundColor: "#061625" },
  panel: { overflow: "hidden", borderRadius: 13, borderWidth: 1, borderColor: medical.border,
    backgroundColor: medical.card, padding: 10, gap: 6 },
  greenBorder: { borderColor: "#16845C" },
  dangerBorder: { borderColor: "#654054" },
  glyph: { overflow: "hidden", backgroundColor: "#284254", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  greenGlyph: { backgroundColor: "#0A6548" },
  yellowGlyph: { backgroundColor: "#473820" },
  redGlyph: { backgroundColor: "#542739" },
  mark: { width: 29, height: 29, borderRadius: 8, backgroundColor: "#04AC68" },
  markHorizontal: { position: "absolute", width: 17, height: 6, borderRadius: 1, backgroundColor: "#FFFFFF" },
  markVertical: { position: "absolute", width: 6, height: 17, borderRadius: 1, backgroundColor: "#FFFFFF" },
  pillArt: { position: "relative" },
  iconButton: { alignItems: "center", justifyContent: "center", minWidth: 34, height: 35, borderRadius: 11 },
  iconHighlight: { backgroundColor: "#183146", borderWidth: 1, borderColor: medical.border },
  button: { overflow: "hidden", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
    minHeight: 42, borderRadius: 14, paddingHorizontal: 8, borderColor: "#59F8A5", borderWidth: 1, backgroundColor: "#25DF8B" },
  quietButton: { borderColor: "#45627B", backgroundColor: medical.card },
  smallButton: { minHeight: 31, borderRadius: 9 },
  pressed: { opacity: .62 },
  chip: { overflow: "hidden", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5,
    paddingHorizontal: 10, minHeight: 32, borderRadius: 18, borderWidth: 1, borderColor: "#3A536B", backgroundColor: medical.card },
  chipActive: { borderColor: "#53F3A0", backgroundColor: "#4CEB9C" },
  chips: { gap: 6, alignItems: "center", paddingBottom: 1 },
  tag: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 3, paddingVertical: 2,
    paddingHorizontal: 7, minHeight: 17, borderRadius: 10 },
  tagGreen: { backgroundColor: "#08563C" },
  tagYellow: { backgroundColor: "#53421D" },
  tagRed: { backgroundColor: "#532B3A" },
  fieldGroup: { gap: 3, minWidth: 0 },
  field: { overflow: "hidden", flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10,
    minHeight: 37, borderRadius: 9, borderWidth: 1, borderColor: "#45627B", backgroundColor: medical.card },
  search: { borderRadius: 22 },
  input: { position: "relative", flex: 1, minWidth: 0, color: medical.text, fontSize: 13, minHeight: 35, paddingVertical: 5 },
  section: { color: medical.text, fontFamily: font.display, fontSize: 14, lineHeight: 19, flexShrink: 1 },
  sectionDetail: { color: medical.muted, fontWeight: "400", fontFamily: undefined, fontSize: 11 },
  centerText: { flexShrink: 1, textAlign: "center" },
  empty: { padding: 7 },
  loading: { padding: 9 },
  chart: { flexDirection: "row", gap: 4 },
  axis: { justifyContent: "space-between", alignItems: "flex-end", height: 82, paddingBottom: 0, minWidth: 22 },
  chartLabels: { flexDirection: "row", justifyContent: "space-around" },
  chartLabel: { textAlign: "center", flex: 1 },
});
