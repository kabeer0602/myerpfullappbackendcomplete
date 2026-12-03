import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api, useAccount } from "../../core/api";
import { Action, Body, ErrorText, Field, font, glassShadow, Icon, usePalette, useText, type IconName, type WorkspaceColors } from "../../components/ui";
import { GlassSurface } from "../../components/welcome-art";

export type WorkspaceProfile = { key: string; medicine_catalogue: boolean; drug_licence_required: boolean; expiry_required: boolean };
export type Category = { code: string; name: string; name_hi: string; workspace: WorkspaceProfile };
type Copy = readonly [english: string, hindi: string];
type Layout = "clinical" | "counter" | "fresh" | "shop" | "workshop" | "studio";
type Design = WorkspaceColors & { icon: IconName; layout: Layout; catalogue: Copy; inventory: Copy; title: Copy };

const designs: Record<string, Design> = Object.fromEntries(([
  ["pharmacy", "clinical", "medkit-outline", "#177A54", "#0B4533", "#E2F5EB", "#83E1B5", "Pharmacy", "फ़ार्मेसी", "Medicine catalogue", "दवा सूची", "Batches & expiry", "बैच और एक्सपायरी"],
  ["restaurant", "counter", "restaurant-outline", "#B72D3C", "#6E192E", "#FFEBED", "#FFB8C0", "Restaurant", "रेस्टोरेंट", "Menu & ingredients", "मेनू और सामग्री", "Kitchen stock", "रसोई का स्टॉक"],
  ["meat", "fresh", "fish-outline", "#9F2637", "#591623", "#FFE7EB", "#FFAEB7", "Meat & seafood", "मांस और समुद्री खाद्य", "Cuts & products", "कट्स और उत्पाद", "Fresh stock", "ताज़ा स्टॉक"],
  ["grocery", "shop", "basket-outline", "#A2570E", "#633602", "#FFF0D8", "#FFCE89", "Grocery", "किराना", "Grocery items", "किराना सामान", "Shelf stock", "शेल्फ़ स्टॉक"],
  ["garage", "workshop", "construct-outline", "#354FBB", "#20316E", "#E7EBFF", "#AEBBFF", "Garage", "गैरेज", "Parts catalogue", "पुर्ज़ों की सूची", "Parts stock", "पुर्ज़ों का स्टॉक"],
  ["bakery", "counter", "cafe-outline", "#A44B19", "#6B2D16", "#FFEDE0", "#FFC19B", "Bakery & sweets", "बेकरी और मिठाई", "Bakes & ingredients", "बेकरी और सामग्री", "Bakery stock", "बेकरी का स्टॉक"],
  ["produce", "fresh", "leaf-outline", "#487222", "#294811", "#EDF5D8", "#C4E799", "Fruit & vegetables", "फल और सब्ज़ियाँ", "Produce list", "फलों और सब्ज़ियों की सूची", "Fresh stock", "ताज़ा स्टॉक"],
  ["dairy", "fresh", "water-outline", "#2375A0", "#12445F", "#E4F3FD", "#A5DEFC", "Dairy", "डेयरी", "Dairy products", "डेयरी उत्पाद", "Dairy stock", "डेयरी स्टॉक"],
  ["fashion", "studio", "shirt-outline", "#A02D70", "#601947", "#FCE9F6", "#F4AED8", "Fashion", "फ़ैशन", "Collections", "कलेक्शन", "Style stock", "कपड़ों का स्टॉक"],
  ["electronics", "workshop", "phone-portrait-outline", "#155E9F", "#123B6D", "#E2F1FF", "#A6D4FF", "Electronics", "इलेक्ट्रॉनिक्स", "Devices & accessories", "डिवाइस और एक्सेसरीज़", "Device stock", "डिवाइस स्टॉक"],
  ["hardware", "workshop", "hammer-outline", "#885114", "#533211", "#F9ECD9", "#EBC78D", "Hardware", "हार्डवेयर", "Tools & supplies", "औज़ार और सामग्री", "Supplies stock", "सामग्री का स्टॉक"],
  ["salon", "studio", "cut-outline", "#7543A8", "#46266A", "#F1E9FD", "#D9BCFF", "Salon & beauty", "सैलून और ब्यूटी", "Products & supplies", "उत्पाद और सामग्री", "Salon stock", "सैलून स्टॉक"],
  ["stationery", "shop", "book-outline", "#3F6595", "#244364", "#E8F0FB", "#B5D5F7", "Books & stationery", "किताबें और स्टेशनरी", "Book & stationery list", "किताबों और स्टेशनरी की सूची", "Shelf stock", "शेल्फ़ स्टॉक"],
  ["general", "shop", "storefront-outline", "#137381", "#0B4651", "#E1F5F6", "#A4E6ED", "General store", "जनरल स्टोर", "Product catalogue", "उत्पाद सूची", "Store stock", "दुकान का स्टॉक"],
  ["services", "studio", "briefcase-outline", "#47657A", "#283F54", "#E8F0F5", "#B9DBEB", "Local services", "स्थानीय सेवाएँ", "Supplies catalogue", "सामग्री की सूची", "Materials stock", "सामग्री का स्टॉक"],
  ["pet", "shop", "paw-outline", "#496E36", "#2C4723", "#E9F4E2", "#C1E5AC", "Pet supplies", "पालतू जानवरों का सामान", "Pet products", "पालतू जानवरों के उत्पाद", "Store stock", "दुकान का स्टॉक"],
  ["furniture", "studio", "home-outline", "#875C43", "#503729", "#F7EEE9", "#EDC7B1", "Furniture", "फ़र्नीचर", "Furniture catalogue", "फ़र्नीचर की सूची", "Showroom stock", "शोरूम का स्टॉक"],
  ["jewellery", "studio", "diamond-outline", "#785809", "#4A350B", "#FFF1CD", "#F9D479", "Jewellery", "आभूषण", "Jewellery catalogue", "आभूषण सूची", "Showroom stock", "शोरूम का स्टॉक"],
  ["distributor", "workshop", "layers-outline", "#146C63", "#104A42", "#DFF6F1", "#91E0CD", "Medicine distributor", "दवा वितरक", "Medicine catalogue", "दवा सूची", "Warehouse batches", "गोदाम के बैच"],
  ["wholesale", "shop", "file-tray-stacked-outline", "#327149", "#224E35", "#E6F3E8", "#ABDFBB", "Pharma wholesale", "दवा थोक व्यवसाय", "Medicine catalogue", "दवा सूची", "Wholesale batches", "थोक के बैच"],
  ["healthcare", "clinical", "heart-outline", "#187775", "#14504E", "#DFF5F2", "#9FE1D9", "Healthcare products", "स्वास्थ्य उत्पाद", "Health products", "स्वास्थ्य उत्पाद", "Health stock", "स्वास्थ्य उत्पाद स्टॉक"],
  ["equipment", "workshop", "pulse-outline", "#276C78", "#194653", "#E0F3F7", "#9DDEEA", "Medical equipment", "चिकित्सा उपकरण", "Equipment catalogue", "उपकरण सूची", "Equipment stock", "उपकरण स्टॉक"],
  ["other", "shop", "grid-outline", "#214DD8", "#102458", "#E8EEFF", "#9BC5FF", "Small business", "छोटा व्यवसाय", "Product catalogue", "उत्पाद सूची", "Stock", "स्टॉक"],
] as const).map(([key, layout, icon, accent, deep, tint, highlight, title, titleHi, items, itemsHi, stock, stockHi]) => [
  key, { layout, icon, accent, deep, tint, highlight, title: [title, titleHi], catalogue: [items, itemsHi], inventory: [stock, stockHi] },
]));

export function categoryDesign(key?: string | null) {
  return key && Object.hasOwn(designs, key) ? designs[key] : designs.other;
}

export function useCategories(enabled = true) {
  return useQuery({ queryKey: ["categories"], enabled,
    queryFn: ({ signal }) => api<Category[]>("/business-categories", { signal }) });
}

const popular = ["pharmacy", "grocery", "restaurant", "meat", "garage", "fashion", "salon", "electronics"];
const priority = new Map(popular.map((key, index) => [key, index]));

export function CategoryPicker({ selected, onSelect }: { selected?: string; onSelect: (category: Category) => void }) {
  const query = useCategories();
  const [search, setSearch] = useState("");
  const t = useText();
  const p = usePalette();
  const language = useAccount(state => state.language);
  const term = search.trim().toLocaleLowerCase();
  const results = query.data?.filter(item => [item.name, item.name_hi, item.code].some(value => value.toLocaleLowerCase().includes(term)))
    .sort((a, b) => (priority.get(a.code) ?? popular.length) - (priority.get(b.code) ?? popular.length));
  return <>
    <Field icon="search-outline" label={t("Find your category", "अपनी श्रेणी खोजें")} placeholder={t("Search business categories", "व्यवसाय श्रेणियाँ खोजें")}
      value={search} onChangeText={setSearch} />
    <ErrorText value={query.error} />
    {query.isLoading && <Body>{t("Loading categories…", "श्रेणियाँ लोड हो रही हैं…")}</Body>}
    {query.isError && <Action quiet label={t("Retry loading categories", "श्रेणियाँ फिर लोड करें")} onPress={() => void query.refetch()} />}
    <View style={styles.grid}>{results?.map(item => {
      const design = categoryDesign(item.workspace?.key ?? item.code);
      const name = language === "hi" ? item.name_hi : item.name;
      return <Pressable key={item.code} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: selected === item.code }}
        onPress={() => onSelect(item)} style={({ pressed }) => [styles.option, { backgroundColor: p.card,
          borderColor: selected === item.code ? design.accent : p.line, opacity: pressed ? 0.78 : 1 }]}>
        <GlassSurface dark={p.dark} tint={p.dark ? design.deep : design.tint} />
        <View style={styles.optionTop}>
          <View style={[styles.icon, { backgroundColor: design.tint }]}><Icon name={design.icon} color={design.accent} size={20} /></View>
          <Icon name={selected === item.code ? "checkmark-circle" : "chevron-forward"} color={p.muted} size={15} />
        </View>
        <Text style={[styles.label, { color: p.ink }]}>{name}</Text>
      </Pressable>;
    })}</View>
    {results?.length === 0 && <Body>{t("No matching categories. Try a different search.", "कोई श्रेणी नहीं मिली। दूसरी खोज आज़माएँ।")}</Body>}
  </>;
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  option: { flexBasis: "47%", flexGrow: 1, minHeight: 91, padding: 12, borderWidth: 1, borderRadius: 16, gap: 8,
    overflow: "hidden", boxShadow: glassShadow },
  optionTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  icon: { width: 34, height: 34, borderRadius: 10, justifyContent: "center", alignItems: "center" },
  label: { fontFamily: font.bold, fontSize: 13, lineHeight: 18 },
});
