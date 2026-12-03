import { randomUUID } from "expo-crypto";
import { requireOptionalNativeModule } from "expo";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ComponentProps, type PropsWithChildren } from "react";
import { Image, Linking, StyleSheet, Switch, View } from "react-native";

import { api, useAccount } from "../../../core/api";
import { refreshMedical } from "./medical-data";
import { useBarcode } from "./medical-sales";
import { MButton, MField as Field, MShell, MStatus, MText, Panel as Card } from "./medical-ui";
import { useText } from "../../../components/ui";
import type { Branch, Business } from "../../businesses/workspace";

type Capture = { photo?: string | null; lines: string[] };
const capture = requireOptionalNativeModule<{
  photo(camera: boolean): Promise<Capture | null>;
  speak(language: string): Promise<string[] | null>;
}>("MedicineCapture");

type Kind = "medicine" | "medical_supply";
type StockFilter = "all" | "available" | "low" | "expiring" | "out";
type Product = {
  id: string; master_medicine_id?: string | null; name: string; manufacturer?: string; strength?: string;
  description?: string; composition?: string; dosage_form?: string; pack_size?: string; barcode?: string;
  image?: string | null; reference_mrp?: string; item_type?: Kind; source_reference?: string;
  stock?: { units: number; next_expiry?: string | null; max_batch_mrp?: string | null; reorder_point?: number | null };
};
type Selection = { product: Product; shared: boolean };
const emptyDraft = { name: "", manufacturer: "", composition: "", strength: "", dosage_form: "", pack_size: "",
  barcode: "", description: "", reference_mrp: "" };
const emptyBatch = { batch_number: "", expiry_date: "", quantity: "", purchase_price: "", mrp: "" };

function Action({ compact, ...props }: Omit<ComponentProps<typeof MButton>, "mini"> & { compact?: boolean }) {
  return <MButton mini={compact} {...props} />;
}

function Body({ title, children }: PropsWithChildren<{ title?: boolean }>) {
  return <MText bold={title} tone={title ? "text" : "muted"}>{children}</MText>;
}

const ErrorText = ({ value }: { value: unknown }) => <MStatus error={value} />;
const TextAction = (props: Pick<ComponentProps<typeof MButton>, "label" | "onPress">) => <MButton quiet mini {...props} />;

function ProductInfo({ product, advanced = false }: { product: Product; advanced?: boolean }) {
  const t = useText();
  const details = [product.strength, product.dosage_form, product.pack_size, product.manufacturer].filter(Boolean);
  const source = product.source_reference;
  return <>
    <View style={styles.product}>
      {product.image && <Image accessibilityLabel={t("Product photo", "उत्पाद की फ़ोटो")} source={{ uri: product.image }}
        style={styles.photo} resizeMode="contain" />}
      <View style={styles.productText}>
        <Body title>{product.name}</Body>
        {!!details.length && <Body>{details.join(" · ")}</Body>}
        {product.stock && <Body>{t(`${product.stock.units} units available`, `${product.stock.units} इकाइयाँ उपलब्ध`)}</Body>}
        {!!(product.stock?.max_batch_mrp || product.reference_mrp) && <Body>{
          product.stock?.max_batch_mrp ? t(`Batch MRP up to ₹${product.stock.max_batch_mrp}`, `बैच MRP ₹${product.stock.max_batch_mrp} तक`)
            : t(`Reference MRP ₹${product.reference_mrp}`, `संदर्भ MRP ₹${product.reference_mrp}`)
        }</Body>}
      </View>
    </View>
    {advanced && <>
      {!!product.description && <Body>{product.description}</Body>}
      {source?.startsWith("https://") && <TextAction label={t("View catalogue source", "सूची का स्रोत देखें")}
        onPress={() => void Linking.openURL(source).catch(() => undefined)} />}
      {!!product.composition && <Body>{product.composition}</Body>}
      {!!product.barcode && <Body>{t(`Barcode ${product.barcode}`, `बारकोड ${product.barcode}`)}</Body>}
      {!!product.stock?.next_expiry && <Body>{t(`Next expiry ${product.stock.next_expiry}`, `अगली समाप्ति ${product.stock.next_expiry}`)}</Body>}
      {product.stock?.reorder_point != null && <Body>{t(`Reorder level ${product.stock.reorder_point}`, `रीऑर्डर स्तर ${product.stock.reorder_point}`)}</Body>}
    </>}
  </>;
}

export function MedicalCatalogue({ business, branch, initialMode, onBack }: {
  business: Business; branch: Branch; initialMode?: "add" | "scan"; onBack: () => void;
}) {
  const t = useText();
  const language = useAccount(account => account.language);
  const client = useQueryClient();
  const path = "/businesses/" + business.id;
  const canCreate = branch.permissions.includes("products.create");
  const canStock = branch.permissions.includes("inventory.manage");
  const canReadStock = branch.permissions.includes("inventory.view");
  const [advanced, setAdvanced] = useState(false);
  const [filter, setFilter] = useState<StockFilter>("all");
  const [kindFilter, setKindFilter] = useState<Kind>();
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [alternatives, setAlternatives] = useState<string[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState(false);
  const [lookupError, setLookupError] = useState<unknown>();
  const [manual, setManual] = useState(initialMode === "add" && canCreate);
  const barcode = useBarcode();
  const [draft, setDraft] = useState(emptyDraft);
  const [kind, setKind] = useState<Kind>("medicine");
  const [share, setShare] = useState(false);
  const [selection, setSelection] = useState<Selection>();
  const [stockItem, setStockItem] = useState<Product>();
  const [batch, setBatch] = useState(emptyBatch);
  const [notice, setNotice] = useState("");
  const keys = useRef<{ product?: { payload: string; key: string }; stock?: { payload: string; key: string } }>({});
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim().slice(0, 160)), 220);
    return () => clearTimeout(timer);
  }, [text]);

  const local = useQuery({
    queryKey: ["products", business.id, branch.id, term, advanced ? filter : "all", advanced ? kindFilter : undefined],
    queryFn: ({ signal }) => api<Product[]>(`${path}/products?branch_id=${branch.id}&q=${encodeURIComponent(term)}` +
      (advanced ? `&stock_filter=${filter}${kindFilter ? "&item_type=" + kindFilter : ""}` : ""), { signal }),
  });
  const queries = [...new Set([term, ...alternatives])].filter(value => value.length >= 2).slice(0, 6);
  const shared = useQuery({
    queryKey: ["master", "capture", queries],
    enabled: queries.length > 0 && !stockItem,
    queryFn: async ({ signal }) => {
      const responses = await Promise.all(queries.map(q =>
        api<Product[]>("/medicines/search?limit=6&q=" + encodeURIComponent(q), { signal })));
      return Array.from(new Map(responses.flat().map(item => [item.id, item])).values()).slice(0, 10);
    },
  });
  const matchingLocal = local.data?.find(item => item.master_medicine_id === selection?.product.id);

  function token(operation: "product" | "stock", data: object) {
    const payload = JSON.stringify(data);
    const previous = keys.current[operation];
    if (previous?.payload === payload) return previous.key;
    const key = randomUUID();
    keys.current[operation] = { payload, key };
    return key;
  }
  function openStock(product: Product) {
    setStockItem(product);
    setBatch(emptyBatch);
    setNotice("");
  }
  const add = useMutation({
    mutationFn: (data: object) => api<Product>(path + "/products", { method: "POST", data, idempotency: token("product", data) }),
    onSuccess: product => {
      keys.current.product = undefined;
      void refreshMedical(client, { business, branch });
      setSelection(undefined);
      setManual(false);
      setDraft(emptyDraft);
      setShare(false);
      if (product.image) setPhoto(null);
      if (canStock) openStock(product);
      else setNotice(t("Product added to this business.", "उत्पाद इस व्यवसाय में जोड़ दिया गया।"));
    },
  });
  const stock = useMutation({
    mutationFn: (data: object) => api(path + "/batches", { method: "POST", data, idempotency: token("stock", data) }),
    onSuccess: () => {
      keys.current.stock = undefined;
      setStockItem(undefined);
      setNotice(t("Stock added to this branch.", "स्टॉक इस शाखा में जोड़ दिया गया।"));
      void refreshMedical(client, { business, branch });
    },
  });
  const savePhoto = useMutation({
    mutationFn: ({ product, image }: { product: Product; image: string }) =>
      api<Product>(`${path}/products/${product.id}/photo`, { method: "PUT", data: { branch_id: branch.id, image } }),
    onSuccess: product => {
      setStockItem(current => current?.id === product.id ? { ...current, image: product.image } : current);
      setPhoto(null);
      void refreshMedical(client, { business, branch });
    },
  });
  function editText(value: string) {
    setText(value);
    setAlternatives([]);
    setSelection(undefined);
  }
  async function captureProduct(source: "camera" | "gallery" | "voice") {
    if (!capture || captureMode) return;
    setCaptureMode(true);
    setLookupError(undefined);
    try {
      if (source === "voice") {
        const words = await capture.speak(language === "hi" ? "hi-IN" : "en-IN");
        if (words?.length) {
          editText(words[0]);
          setAlternatives(words.slice(1, 4).map(word => word.trim().slice(0, 160)));
          if (manual) setDraft(current => ({ ...current, name: words[0].slice(0, 160) }));
        }
      } else {
        const scanned = await capture.photo(source === "camera");
        if (!scanned) return;
        setPhoto(scanned.photo ?? null);
        const lines = scanned.lines.map(line => line.trim()).filter(line =>
          line.length >= 3 && /\p{L}/u.test(line) && !/^(batch|mfg|expiry|exp\b|mrp|₹|price|net qty|for sale)/i.test(line));
        if (lines.length) {
          editText(lines[0]);
          setAlternatives(lines.slice(1, 6).map(line => line.slice(0, 160)));
          if (manual) setDraft(current => ({ ...current, name: lines[0].slice(0, 160) }));
        } else setLookupError(t("No product name read from the photo. Type the name to search.", "फ़ोटो से नाम नहीं मिला। खोजने के लिए नाम लिखें।"));
      }
    } catch (error) { setLookupError(error); }
    finally { setCaptureMode(false); }
  }
  function startManual() {
    setSelection(undefined);
    const scanned = /^\d{8,14}$/.test(text.trim());
    setDraft({ ...emptyDraft, name: scanned ? "" : text.trim().slice(0, 160), barcode: scanned ? text.trim() : "" });
    setManual(true);
  }

  const actions: [StockFilter, string, string][] = [
    ["all", "All stock", "सभी स्टॉक"], ["available", "In stock", "स्टॉक में"], ["low", "Low stock", "कम स्टॉक"],
    ["expiring", "Expiring in 30 days", "30 दिनों में समाप्त"], ["out", "Out of stock", "स्टॉक समाप्त"],
  ];
  const draftFields = [
    ["name", "Product name", "उत्पाद का नाम", 160], ["manufacturer", "Manufacturer", "निर्माता", 120],
    ["composition", "Composition", "संरचना", 280], ["strength", "Strength", "शक्ति", 80],
    ["dosage_form", "Dosage form", "दवा का रूप", 80], ["pack_size", "Pack size", "पैक का आकार", 80],
    ["barcode", "Barcode", "बारकोड", 14], ["description", "Description", "विवरण", 600],
    ["reference_mrp", "Reference MRP", "संदर्भ MRP", 12],
  ] as const;
  return <MShell key={stockItem?.id ?? (selection ? "confirm-" + selection.product.id : "catalogue")}
    title={initialMode === "add" ? t("Add Medicine", "दवा जोड़ें") : initialMode === "scan" ? t("Scan & Add", "स्कैन करके जोड़ें") : t("Medicine catalogue", "दवा सूची")}
    subtitle={branch.name} onBack={onBack}>
    {notice && <Body>{notice}</Body>}
    {stockItem ? <Card>
      <Body title>{t("Add branch stock", "शाखा का स्टॉक जोड़ें")}</Body>
      <ProductInfo product={stockItem} advanced />
      {canCreate && capture && <Action compact quiet icon="image-outline" disabled={captureMode}
        label={t("Pick a product photo", "उत्पाद की फ़ोटो चुनें")} onPress={() => void captureProduct("gallery")} />}
      {canCreate && photo && <>
        <Image accessibilityLabel={t("Scanned pack", "स्कैन किया गया पैक")} source={{ uri: photo }} style={styles.preview} resizeMode="contain" />
        <Action compact quiet busy={savePhoto.isPending} label={t("Save photo to this product", "इस उत्पाद में फ़ोटो सहेजें")}
          onPress={() => savePhoto.mutate({ product: stockItem, image: photo })} />
      </>}
      <ErrorText value={savePhoto.error || lookupError} />
      <Field label={t("Batch number", "बैच नंबर")} value={batch.batch_number} maxLength={64}
        onChangeText={batch_number => setBatch(current => ({ ...current, batch_number }))} />
      <Field label={t("Expiry date (YYYY-MM-DD)", "समाप्ति (YYYY-MM-DD)")} value={batch.expiry_date} maxLength={10}
        onChangeText={expiry_date => setBatch(current => ({ ...current, expiry_date }))} />
      <Field label={t("Quantity in units", "इकाइयों में मात्रा")} value={batch.quantity} keyboardType="number-pad" maxLength={9}
        onChangeText={quantity => setBatch(current => ({ ...current, quantity }))} />
      <Field label={t("Purchase price per unit", "प्रति इकाई खरीद मूल्य")} value={batch.purchase_price} keyboardType="decimal-pad"
        onChangeText={purchase_price => setBatch(current => ({ ...current, purchase_price }))} />
      <Field label={t("MRP per unit", "प्रति इकाई MRP")} value={batch.mrp} keyboardType="decimal-pad"
        onChangeText={mrp => setBatch(current => ({ ...current, mrp }))} />
      <ErrorText value={stock.error} />
      <Action label={t("Confirm and add stock", "पुष्टि करके स्टॉक जोड़ें")} busy={stock.isPending}
        disabled={!batch.batch_number.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(batch.expiry_date) ||
          !/^\d{1,9}$/.test(batch.quantity) || Number(batch.quantity) < 1 ||
          !/^\d+(\.\d{1,2})?$/.test(batch.purchase_price) || !/^\d+(\.\d{1,2})?$/.test(batch.mrp)}
        onPress={() => stock.mutate({ branch_id: branch.id, product_id: stockItem.id, batch_number: batch.batch_number.trim(),
          expiry_date: batch.expiry_date, opening_base_units: Number(batch.quantity), purchase_price: batch.purchase_price, mrp: batch.mrp })} />
      <Action quiet disabled={stock.isPending} label={t("Back to catalogue", "सूची पर वापस")}
        onPress={() => { stock.reset(); setStockItem(undefined); }} />
    </Card> : <>
      {canReadStock && !manual && <View style={styles.options}>
        <Action quiet={advanced} label={t("Easy mode", "आसान मोड")} onPress={() => setAdvanced(false)} />
        <Action quiet={!advanced} label={t("Advanced mode", "उन्नत मोड")} onPress={() => setAdvanced(true)} />
      </View>}
      {!manual && <Field icon="search-outline" label={t("Search medicine or barcode", "दवा या बारकोड खोजें")}
        value={text} onChangeText={editText} maxLength={160} />}
      {!manual && <Action compact quiet icon="barcode-outline" label={t("Scan barcode", "बारकोड स्कैन करें")}
        onPress={() => void barcode.scan(editText)} />}
      {!manual && barcode.field(editText)}
      {capture && <View style={styles.options}>
        <Action compact quiet icon="camera-outline" disabled={captureMode} label={t("Scan pack", "पैक स्कैन करें")} onPress={() => void captureProduct("camera")} />
        <Action compact quiet icon="image-outline" disabled={captureMode} label={t("Pick photo", "फ़ोटो चुनें")} onPress={() => void captureProduct("gallery")} />
        <Action compact quiet icon="mic-outline" disabled={captureMode} label={t("Speak name", "नाम बोलें")} onPress={() => void captureProduct("voice")} />
      </View>}
      <ErrorText value={lookupError || add.error} />
      {photo && <Card><Image accessibilityLabel={t("Scanned pack", "स्कैन किया गया पैक")} source={{ uri: photo }} style={styles.preview} resizeMode="contain" />
        <Action compact quiet label={t("Remove photo", "फ़ोटो हटाएँ")} onPress={() => setPhoto(null)} /></Card>}
      {selection && <Card>
        <Body title>{t("Is this the product?", "क्या यही उत्पाद है?")}</Body>
        <ProductInfo product={selection.product} advanced />
        <Action label={selection.shared ? t("Yes, use this product", "हाँ, यह उत्पाद चुनें") : t("Yes, add stock", "हाँ, स्टॉक जोड़ें")}
          busy={add.isPending} onPress={() => {
            if (!selection.shared || matchingLocal) {
              openStock(matchingLocal ?? selection.product);
              setSelection(undefined);
            } else add.mutate({ branch_id: branch.id, master_medicine_id: selection.product.id });
          }} />
        <Action quiet disabled={add.isPending} label={t("Choose another", "दूसरा चुनें")} onPress={() => setSelection(undefined)} />
        {canCreate && <Action quiet label={t("Add a different product", "अलग उत्पाद जोड़ें")} onPress={startManual} />}
      </Card>}
      {!selection && queries.length > 0 && <>
        <Body title>{t("Shared catalogue matches", "साझा सूची में मिले उत्पाद")}</Body>
        <ErrorText value={shared.error} />
        {shared.isFetching && <Body>{t("Looking for matches…", "मिलते उत्पाद खोज रहे हैं…")}</Body>}
        {shared.data?.length === 0 && <Body>{t("No shared match found.", "साझा सूची में उत्पाद नहीं मिला।")}</Body>}
        {shared.data?.map(product => <Card key={product.id}>
          <ProductInfo product={product} advanced={advanced} />
          {canCreate && <Action quiet label={t("Review match", "मिलान देखें")} onPress={() => setSelection({ product, shared: true })} />}
        </Card>)}
      </>}
      {manual ? <Card>
        <Body title>{t("Add a new catalogue item", "नया उत्पाद जोड़ें")}</Body>
        <View style={styles.options}>
          <Action compact quiet={kind !== "medicine"} label={t("Medicine", "दवा")} onPress={() => setKind("medicine")} />
          <Action compact quiet={kind !== "medical_supply"} label={t("Medical supply", "चिकित्सा सामग्री")} onPress={() => setKind("medical_supply")} />
        </View>
        {draftFields.map(([key, english, hindi, maxLength]) => <Field key={key} label={t(english, hindi)} maxLength={maxLength} value={draft[key]}
          onChangeText={value => {
            setDraft(current => ({ ...current, [key]: value }));
            if (key === "name") editText(value);
          }} />)}
        <Body>{t("Submit to shared catalogue for review", "साझा सूची की समीक्षा के लिए भेजें")}</Body>
        <Switch accessibilityLabel={t("Share for catalogue review", "सूची समीक्षा के लिए साझा करें")} value={share} onValueChange={setShare} />
        <ErrorText value={add.error} />
        <Action label={t("Confirm new product", "नए उत्पाद की पुष्टि करें")} busy={add.isPending} disabled={draft.name.trim().length < 2}
          onPress={() => add.mutate({ branch_id: branch.id, private: !share, identity: {
            ...Object.fromEntries(Object.entries(draft).filter(([, value]) => value.trim()).map(([key, value]) => [key, value.trim()])),
            item_type: kind, image: photo,
          } })} />
        <Action quiet disabled={add.isPending} label={t("Cancel", "रद्द करें")} onPress={() => { add.reset(); setManual(false); }} />
      </Card> : <>
        {canCreate && <Action icon="add-circle-outline" label={t("Add a new product", "नया उत्पाद जोड़ें")} onPress={startManual} />}
        {advanced && <Card>
          <Body title>{t("Filter branch stock", "शाखा स्टॉक फ़िल्टर करें")}</Body>
          <View style={styles.options}>
            {actions.map(([value, english, hindi]) => <Action compact key={value} quiet={filter !== value}
              label={t(english, hindi)} onPress={() => setFilter(value)} />)}
          </View>
          <View style={styles.options}>
            <Action compact quiet={kindFilter !== undefined} label={t("All products", "सभी उत्पाद")} onPress={() => setKindFilter(undefined)} />
            <Action compact quiet={kindFilter !== "medicine"} label={t("Medicines", "दवाएँ")} onPress={() => setKindFilter("medicine")} />
            <Action compact quiet={kindFilter !== "medical_supply"} label={t("Medical supplies", "चिकित्सा सामग्री")} onPress={() => setKindFilter("medical_supply")} />
          </View>
        </Card>}
        <Body title>{t("Branch products", "शाखा के उत्पाद")}</Body>
        <ErrorText value={local.error} />
        {local.isFetching && <Body>{t("Loading branch stock…", "शाखा स्टॉक लोड हो रहा है…")}</Body>}
        {local.data?.length === 0 && <Body>{t("No branch products match.", "शाखा में मिलता उत्पाद नहीं है।")}</Body>}
        {local.data?.map(product => <Card key={product.id}>
          <ProductInfo product={product} advanced={advanced} />
          {canStock && <Action compact quiet label={t("Add stock", "स्टॉक जोड़ें")} onPress={() => setSelection({ product, shared: false })} />}
        </Card>)}
      </>}
    </>}
  </MShell>;
}

const styles = StyleSheet.create({
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  product: { flexDirection: "row", gap: 12, alignItems: "center" },
  productText: { flex: 1, gap: 4 },
  photo: { width: 68, height: 68, borderRadius: 10 },
  preview: { width: "100%", height: 155, borderRadius: 12 },
});
