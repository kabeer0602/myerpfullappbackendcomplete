import { useQuery } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api, useAccount } from "../../core/api";
import { Body, confirmSignOut, ErrorText, font, glassShadow, Icon, Screen, TextAction, usePalette, useText, type IconName } from "../../components/ui";
import { BlueSurface, GlassSurface } from "../../components/welcome-art";
import { businessPath, designFor, requiresExpiry, type Branch, type Routes } from "./workspace";

type Shortcut = { key: "catalogue" | "inventory" | "purchases" | "team"; icon: IconName; label: string; open: () => void };
type Overview = { stock_items?: number; expiring_lots?: number; purchase_invoices?: number };
type Design = ReturnType<typeof designFor>;

const shortcutsByLayout: Record<Design["layout"], Shortcut["key"][]> = {
  clinical: ["inventory", "catalogue", "purchases", "team"],
  counter: ["catalogue", "inventory", "purchases", "team"],
  fresh: ["inventory", "catalogue", "purchases", "team"],
  shop: ["catalogue", "inventory", "purchases", "team"],
  workshop: ["inventory", "purchases", "catalogue", "team"],
  studio: ["catalogue", "team", "inventory", "purchases"],
};

function WorkspaceHero({ design, category, branch }: { design: Design; category: string; branch: Branch }) {
  const light = ["counter", "shop", "studio"].includes(design.layout);
  const foreground = light ? design.deep : "#FFFFFF";
  const muted = light ? design.deep : design.highlight;
  return <View style={[styles.hero, {
    backgroundColor: light ? design.tint : design.deep,
    borderColor: light ? "#FFFFFF" : design.highlight,
    borderRadius: design.layout === "workshop" ? 15 : 24,
  }, design.layout === "studio" && styles.studioHero]}>
    {light ? <GlassSurface tint={design.tint} /> : <BlueSurface tone={design} />}
    <View pointerEvents="none" style={[styles.art, { borderColor: design.highlight, opacity: light ? 0.56 : 0.42 },
      design.layout === "workshop" && styles.workshopArt, design.layout === "fresh" && styles.freshArt,
      design.layout === "studio" && styles.studioArt]} />
    <Icon name={design.icon} size={77} color={light ? design.accent : design.highlight} style={[
      styles.heroArtIcon, design.layout === "studio" && styles.studioIcon,
    ]} />
    <View style={styles.heroContent}>
      <View style={[styles.tag, { backgroundColor: light ? "#FFFFFFBB" : "#FFFFFF20" }]}>
        <Icon name={design.icon} size={14} color={muted} />
        <Text style={[styles.tagText, { color: muted }]}>{category}</Text>
      </View>
      <Text accessibilityRole="header" style={[styles.heroTitle, { color: foreground }]}>{branch.name}</Text>
      <View style={styles.addressLine}>
        <Icon name="location-outline" size={15} color={light ? design.accent : design.highlight} />
        <Text style={[styles.address, { color: light ? design.deep : "#F3F8FF" }]}>{branch.address}</Text>
      </View>
    </View>
  </View>;
}

function ShortcutCard({ item, design, variant }: { item: Shortcut; design: Design; variant: "tile" | "row" | "feature" }) {
  const p = usePalette();
  const feature = variant === "feature";
  const flat = variant === "row";
  const ink = feature ? "#FFFFFF" : p.ink;
  return <Pressable accessibilityRole="button" accessibilityLabel={item.label} onPress={item.open}
    style={({ pressed }) => [styles.shortcut, flat ? styles.row : feature ? styles.feature : styles.tile,
      { backgroundColor: feature ? design.deep : p.card, borderColor: feature ? design.highlight : p.line, opacity: pressed ? 0.76 : 1 }]}>
    {feature ? <BlueSurface tone={design} /> : <GlassSurface dark={p.dark} tint={p.wash} />}
    <View style={[styles.shortcutIcon, { backgroundColor: feature ? "#FFFFFF20" : p.wash }]}>
      <Icon name={item.icon} size={21} color={feature ? design.highlight : p.accent} />
    </View>
    <Text style={[styles.shortcutLabel, flat && styles.rowLabel, { color: ink }]}>{item.label}</Text>
    <Icon name={flat ? "chevron-forward" : "arrow-forward-outline"} size={17}
      color={feature ? design.highlight : p.accent} style={!flat && !feature ? styles.tileArrow : undefined} />
  </Pressable>;
}

export function Workspace({ route, navigation }: NativeStackScreenProps<Routes, "Workspace">) {
  const { business, branch } = route.params;
  const design = designFor(business);
  const p = usePalette();
  const t = useText();
  const language = useAccount(state => state.language);
  const location = businessPath(business) + "/branches";
  const branches = useQuery({ queryKey: ["branches", business.id], queryFn: ({ signal }) => api<Branch[]>(location, { signal }) });
  const overview = useQuery({ queryKey: ["branch-overview", business.id, branch.id],
    queryFn: ({ signal }) => api<Overview>(`${location}/${branch.id}/overview`, { signal }) });
  const all: Shortcut[] = [];
  if (branch.permissions.includes("products.view")) all.push({ key: "catalogue", icon: design.icon, label: t(...design.catalogue),
    open: () => navigation.navigate("Medicines", { business, branch }) });
  if (branch.permissions.includes("inventory.view")) all.push({ key: "inventory", icon: "cube-outline", label: t(...design.inventory),
    open: () => navigation.navigate("Inventory", { business, branch }) });
  if (branch.permissions.includes("purchases.view")) all.push({ key: "purchases", icon: "receipt-outline", label: t("Supplier purchases", "आपूर्तिकर्ता से खरीद"),
    open: () => navigation.navigate("Purchases", { business, branch }) });
  if (business.registration) all.push({ key: "team", icon: "people-outline", label: t("Manage team", "टीम प्रबंधित करें"),
    open: () => navigation.navigate("Staff", { business }) });
  const order = shortcutsByLayout[design.layout];
  all.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const { stock_items, expiring_lots, purchase_invoices } = overview.data ?? {};
  const metrics: { label: string; value: number | undefined; icon: IconName }[] = [
    { label: t("In-stock items", "स्टॉक में आइटम"), value: stock_items, icon: "cube-outline" },
    { label: t("Purchase invoices", "खरीद चालान"), value: purchase_invoices, icon: "receipt-outline" },
  ];
  if (requiresExpiry(business) || design.layout === "fresh" || design.layout === "counter") {
    metrics.unshift({ label: t("Expiring in 30 days", "30 दिनों में समाप्ति"), value: expiring_lots, icon: "time-outline" });
  }
  const visibleMetrics = metrics.filter(metric => metric.value !== undefined);
  const featuredLayout = ["counter", "fresh", "studio"].includes(design.layout);
  const rowLayout = ["fresh", "workshop", "studio"].includes(design.layout);
  const metricsFirst = ["clinical", "shop", "workshop"].includes(design.layout);
  const locale = language === "hi" ? "hi-IN" : "en-IN";
  const metricStrip = visibleMetrics.length > 0 && <View style={[styles.metrics, { backgroundColor: p.card, borderColor: p.line }]}>
    <GlassSurface dark={p.dark} tint={p.wash} />
    {visibleMetrics.map((metric, index) => <View key={metric.label} style={[styles.metric,
      index > 0 && { borderStartWidth: 1, borderColor: p.line }]}>
      <Icon name={metric.icon} size={17} color={p.accent} />
      <Text style={[styles.metricNumber, { color: p.ink }]}>{metric.value?.toLocaleString(locale)}</Text>
      <Text style={[styles.metricLabel, { color: p.muted }]}>{metric.label}</Text>
    </View>)}
  </View>;
  return <Screen title={business.name}>
    <WorkspaceHero design={design} category={t(...design.title)} branch={branch} />
    <View style={styles.switcher}>
      <View style={styles.sectionHeading}>
        <Body title>{t("Locations", "शाखाएँ")}</Body>
        <TextAction label={t("All locations", "सभी शाखाएँ")} onPress={() => navigation.goBack()} />
      </View>
      {branches.data && branches.data.length <= 5 && <View style={styles.chips}>{branches.data.map(item => {
        const active = item.id === branch.id;
        return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.name} accessibilityState={{ selected: active }}
          onPress={() => navigation.setParams({ branch: item })} style={({ pressed }) => [styles.chip, {
            backgroundColor: active ? design.accent : p.card, borderColor: active ? design.highlight : p.line, opacity: pressed ? 0.76 : 1,
          }]}>
          {active ? <BlueSurface tone={design} /> : <GlassSurface dark={p.dark} tint={p.wash} />}
          <Icon name={active ? "checkmark-circle" : "location-outline"} size={15} color={active ? "#FFFFFF" : p.muted} />
          <Text numberOfLines={1} style={[styles.chipText, { color: active ? "#FFFFFF" : p.ink }]}>{item.name}</Text>
        </Pressable>;
      })}</View>}
    </View>
    <ErrorText value={overview.error || branches.error} />
    {metricsFirst && metricStrip}
    <Body title>{t("Workspace", "कार्यस्थल")}</Body>
    {all.length === 0 && <Body>{t("Your role has no workspace tools at this location.", "इस शाखा पर आपकी भूमिका को कोई कार्यस्थल टूल नहीं दिया गया है।")}</Body>}
    {featuredLayout && all[0] && <ShortcutCard design={design} item={all[0]} variant="feature" />}
    <View style={rowLayout ? styles.rows : styles.grid}>
      {all.slice(featuredLayout ? 1 : 0).map(item => <ShortcutCard key={item.key} design={design} item={item} variant={rowLayout ? "row" : "tile"} />)}
    </View>
    {!metricsFirst && metricStrip}
    <TextAction label={t("Switch business", "व्यवसाय बदलें")} onPress={() => navigation.popToTop()} />
    <TextAction icon="log-out-outline" label={t("Log out", "लॉग आउट")} onPress={() => confirmSignOut()} />
  </Screen>;
}

const styles = StyleSheet.create({
  hero: { minHeight: 158, padding: 19, justifyContent: "center", position: "relative",
    overflow: "hidden", borderWidth: 1, boxShadow: glassShadow },
  heroContent: { alignItems: "flex-start", gap: 8, maxWidth: "84%" },
  studioHero: { minHeight: 176, paddingTop: 29 },
  art: { position: "absolute", top: -48, right: -32, width: 219, height: 219, borderRadius: 110, borderWidth: 1 },
  workshopArt: { borderRadius: 28, transform: [{ rotate: "27deg" }] },
  freshArt: { width: 238, height: 139, top: 19, right: -66, transform: [{ rotate: "-28deg" }] },
  studioArt: { width: 212, height: 290, top: -110, right: -88, transform: [{ rotate: "25deg" }] },
  heroArtIcon: { position: "absolute", opacity: 0.24, right: 18, bottom: 24 },
  studioIcon: { top: 20, bottom: "auto" },
  tag: { flexDirection: "row", gap: 5, alignItems: "center", paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8 },
  tagText: { fontFamily: font.bold, fontSize: 11, flexShrink: 1 },
  heroTitle: { fontFamily: font.display, fontSize: 28, lineHeight: 33, letterSpacing: -0.85 },
  addressLine: { flexDirection: "row", alignItems: "flex-start", gap: 5 },
  address: { fontSize: 13, lineHeight: 18, flexShrink: 1 },
  switcher: { gap: 1 },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { flexDirection: "row", gap: 5, alignItems: "center", minHeight: 38, paddingHorizontal: 10,
    borderWidth: 1, borderRadius: 13, maxWidth: "100%", overflow: "hidden" },
  chipText: { fontSize: 12, fontFamily: font.bold, flexShrink: 1 },
  metrics: { flexDirection: "row", borderWidth: 1, borderRadius: 16, overflow: "hidden", boxShadow: glassShadow },
  metric: { flex: 1, minWidth: 0, gap: 3, padding: 11 },
  metricNumber: { fontFamily: font.display, fontSize: 23, letterSpacing: -0.6 },
  metricLabel: { fontSize: 11, lineHeight: 15 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  rows: { gap: 7 },
  shortcut: { borderWidth: 1, gap: 9, borderRadius: 16, overflow: "hidden", boxShadow: glassShadow },
  row: { flexDirection: "row", alignItems: "center", minHeight: 62, padding: 10 },
  feature: { flexDirection: "row", alignItems: "center", minHeight: 80, padding: 13, justifyContent: "space-between" },
  tile: { flexBasis: "47%", flexGrow: 1, minHeight: 89, padding: 10, justifyContent: "space-between" },
  shortcutIcon: { width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  shortcutLabel: { fontFamily: font.display, fontSize: 13, lineHeight: 19, flexShrink: 1 },
  rowLabel: { flex: 1 },
  tileArrow: { position: "absolute", right: 11, top: 14 },
});
