import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { api } from "../../core/api";
import { Action, Body, Card, confirmAction, ErrorText, Field, Screen, useText } from "../../components/ui";
import { designFor, requiresExpiry, usesMedicineCatalogue, type Routes } from "./workspace";

type Batch = { id: string; product_id: string; name: string; batch_number: string; expiry_date: string | null; base_units: number };
type Movement = { id: string; kind: string; delta: number; balance: number; reason?: string };
type Product = { id: string; name: string };
type StockAlert = { product_id: string; name: string; reorder_point: number; available: number };
type Filter = "all" | "expiring" | "expired" | "low";
const opening = { batch_number: "", expiry_date: "", purchase_price: "", mrp: "", opening_base_units: "" };

export function Inventory({ route }: NativeStackScreenProps<Routes, "Inventory">) {
  const t = useText();
  const { business, branch } = route.params;
  const expiryRequired = requiresExpiry(business);
  const design = designFor(business);
  const canManage = branch.permissions.includes("inventory.manage");
  const path = "/businesses/" + business.id;
  const [filter, setFilter] = useState<Filter>("all");
  const [days, setDays] = useState(30);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(opening);
  const [item, setItem] = useState<Product>();
  const [term, setTerm] = useState("");
  const [batch, setBatch] = useState<Batch>();
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const [operation, setOperation] = useState("COUNT_CORRECTION");
  const [configuring, setConfiguring] = useState(false);
  const [reorder, setReorder] = useState("");
  const [unit, setUnit] = useState("");
  const [multiplier, setMultiplier] = useState("");
  const [adjustmentUnit, setAdjustmentUnit] = useState("");
  const [saved, setSaved] = useState("");
  const operationKey = useRef<{ payload: string; key: string } | null>(null);
  const client = useQueryClient();
  const filters: [Filter, string][] = [["all", t("All", "सभी")], ["expiring", t("Expiring soon", "जल्द समाप्त")],
    ["expired", t("Expired", "समाप्त")], ["low", t("Low stock", "कम स्टॉक")]];
  const list = useQuery({
    queryKey: ["inventory", business.id, branch.id, filter, days], enabled: filter !== "low",
    queryFn: ({ signal }) => api<Batch[]>(`${path}/batches?branch_id=${branch.id}&filter=${filter}&days=${days}`, { signal }),
  });
  const alerts = useQuery({
    queryKey: ["stock-alerts", business.id, branch.id], enabled: filter === "low",
    queryFn: ({ signal }) => api<StockAlert[]>(`${path}/inventory/stock-alerts?branch_id=${branch.id}`, { signal }),
  });
  const search = useQuery({
    queryKey: ["inventory-product-picker", business.id, branch.id, term], enabled: adding && !item && term.trim().length >= 2,
    queryFn: ({ signal }) => api<Product[]>(`${path}/products?branch_id=${branch.id}&q=${encodeURIComponent(term.trim())}`, { signal }),
  });
  const movements = useQuery({
    queryKey: ["movements", business.id, branch.id, batch?.id], enabled: !!batch,
    queryFn: ({ signal }) => api<Movement[]>(`${path}/batches/${batch?.id}/movements?branch_id=${branch.id}`, { signal }),
  });
  function mutateWithKey(suffix: string, data: object) {
    const payload = suffix + JSON.stringify(data);
    if (operationKey.current?.payload !== payload) operationKey.current = { payload, key: randomUUID() };
    return api(path + suffix, { method: "POST", data, idempotency: operationKey.current.key });
  }
  const save = useMutation({
    mutationFn: () => mutateWithKey("/batches", { ...draft, branch_id: branch.id, product_id: item?.id,
      batch_number: draft.batch_number.trim() || (expiryRequired ? "" : "STOCK"),
      expiry_date: draft.expiry_date.trim() || null,
      opening_base_units: draft.opening_base_units || "0" }),
    onSuccess: () => {
      operationKey.current = null;
      setDraft(opening); setAdding(false); setItem(undefined); setTerm("");
      void client.invalidateQueries({ queryKey: ["inventory", business.id, branch.id] });
      void client.invalidateQueries({ queryKey: ["stock-alerts", business.id, branch.id] });
      void client.invalidateQueries({ queryKey: ["branch-overview", business.id, branch.id] });
    },
  });
  const adjust = useMutation({
    mutationFn: () => mutateWithKey(`/batches/${batch?.id}/adjustments`, {
      branch_id: branch.id, quantity_delta: delta, reason: reason.trim(), operation,
      ...(adjustmentUnit.trim() ? { unit: adjustmentUnit.trim() } : {}),
    }),
    onSuccess: () => {
      operationKey.current = null;
      setDelta(""); setReason("");
      void movements.refetch();
      void client.invalidateQueries({ queryKey: ["inventory", business.id, branch.id] });
      void client.invalidateQueries({ queryKey: ["stock-alerts", business.id, branch.id] });
      void client.invalidateQueries({ queryKey: ["branch-overview", business.id, branch.id] });
    },
  });
  const saveSettings = useMutation({
    mutationFn: (kind: "unit" | "reorder") => kind === "unit" ?
      api(`${path}/products/${batch?.product_id}/units?branch_id=${branch.id}`, {
        method: "PUT", data: { label: unit.trim(), base_units: multiplier },
      }) : api(path + "/inventory/reorder-points", { method: "PUT",
        data: { branch_id: branch.id, product_id: batch?.product_id, reorder_point: reorder } }),
    onSuccess: () => {
      setSaved(t("Settings saved.", "सेटिंग सहेजी गई।"));
      void client.invalidateQueries({ queryKey: ["stock-alerts", business.id, branch.id] });
    },
  });
  const batchFields: [keyof typeof opening, string][] = [
    ["batch_number", expiryRequired ? t("Batch number", "बैच संख्या") : t("Stock reference (optional)", "स्टॉक संदर्भ (वैकल्पिक)")],
    ["expiry_date", expiryRequired ? t("Expiry date (YYYY-MM-DD)", "समाप्ति तिथि (YYYY-MM-DD)") : t("Expiry date (optional)", "समाप्ति तिथि (वैकल्पिक)")],
    ["purchase_price", t("Purchase price per base unit (₹)", "प्रति इकाई खरीद मूल्य (₹)")],
    ["mrp", t("MRP per base unit (₹)", "प्रति इकाई अधिकतम खुदरा मूल्य (₹)")],
    ["opening_base_units", t("Opening base units", "प्रारंभिक इकाइयाँ")],
  ];
  if (batch) return <Screen title={batch.name} subtitle={batch.batch_number}>
    <ErrorText value={movements.error || adjust.error || saveSettings.error} />
    {canManage && <Card><Body title>{t("Adjust stock", "स्टॉक समायोजित करें")}</Body>
      <Field label={t("Signed change in base units", "इकाइयों में बदलाव")} value={delta} onChangeText={setDelta} />
      <Field label={t("Configured unit (optional)", "निर्धारित इकाई (वैकल्पिक)")} value={adjustmentUnit} onChangeText={setAdjustmentUnit} />
      <Field label={t("Reason", "कारण")} value={reason} onChangeText={setReason} />
      {(["COUNT_CORRECTION", "DAMAGED", "EXPIRED"] as const).filter(key => key !== "EXPIRED" || batch.expiry_date).map(key =>
        <Action key={key} quiet={operation !== key} label={key === "DAMAGED" ? t("Damage", "क्षति") :
          key === "EXPIRED" ? t("Expiry", "समाप्ति") : t("Count correction", "गिनती सुधार")} onPress={() => setOperation(key)} />)}
      <Action disabled={adjust.isPending || !/^-?[0-9]+$/.test(delta) || reason.trim().length < 4}
        label={t("Save adjustment", "समायोजन सहेजें")} onPress={() => adjust.mutate()} />
    </Card>}
    <Card><Body title>{t("Stock movement history", "स्टॉक बदलाव का इतिहास")}</Body>
      {movements.data?.length === 0 && <Body>{t("No recorded movements.", "कोई स्टॉक बदलाव दर्ज नहीं है।")}</Body>}
      {movements.data?.map(row => <Body key={row.id}>{row.delta > 0 ? "+" : ""}{row.delta} · {t("Balance", "शेष")} {row.balance}{row.reason ? " · " + row.reason : ""}</Body>)}
    </Card>
    {canManage && <Action quiet label={t("Reorder level and units", "पुनः ऑर्डर स्तर और इकाइयाँ")} onPress={() => setConfiguring(!configuring)} />}
    {configuring && <Card>
      {saved && <Body>{saved}</Body>}
      <Field label={t("Reorder point in base units", "इकाइयों में पुनः ऑर्डर सीमा")} value={reorder} onChangeText={setReorder} keyboardType="number-pad" />
      <Action quiet disabled={saveSettings.isPending || !/^\d+$/.test(reorder)} label={t("Save reorder point", "पुनः ऑर्डर सीमा सहेजें")}
        onPress={() => saveSettings.mutate("reorder")} />
      <Field label={t("Unit name (for example, strip)", "इकाई का नाम (जैसे स्ट्रिप)")} value={unit} onChangeText={setUnit} />
      <Field label={t("Base units per pack", "पैक में मूल इकाइयाँ")} value={multiplier} onChangeText={setMultiplier} keyboardType="number-pad" />
      <Action quiet disabled={saveSettings.isPending || !unit.trim() || !/^[1-9]\d*$/.test(multiplier)}
        label={t("Save unit", "इकाई सहेजें")} onPress={() => saveSettings.mutate("unit")} />
    </Card>}
    <Action quiet label={t("Back to stock", "स्टॉक पर वापस")} onPress={() => {
      setBatch(undefined); setDelta(""); setReason(""); setAdjustmentUnit(""); setConfiguring(false);
      setSaved(""); setReorder(""); setUnit(""); setMultiplier(""); setOperation("COUNT_CORRECTION");
    }} />
  </Screen>;
  if (adding) return <Screen title={t("Receive opening stock", "प्रारंभिक स्टॉक जोड़ें")} subtitle={branch.name}>
    <ErrorText value={save.error || search.error} />
    {item ? <Card><Body title>{item.name}</Body><Action quiet label={t("Choose another product", "अन्य उत्पाद चुनें")} onPress={() => setItem(undefined)} /></Card> :
      <Card><Field label={t("Find a saved product", "सहेजा गया उत्पाद खोजें")} value={term} onChangeText={setTerm} />
        {search.data?.map(product => <Action quiet key={product.id} label={product.name} onPress={() => setItem(product)} />)}
      </Card>}
    {item && <>{batchFields.map(([key, label]) => <Field key={key} label={label} value={draft[key]}
      onChangeText={value => setDraft({ ...draft, [key]: value })} />)}
      <Action label={t("Save stock", "स्टॉक सहेजें")} busy={save.isPending} onPress={() => save.mutate()} /></>}
    <Action quiet label={t("Back to stock", "स्टॉक पर वापस")} onPress={() => setAdding(false)} />
  </Screen>;
  return <Screen title={t(...design.inventory)} subtitle={branch.name}>
    {canManage && <Action icon="add-circle-outline" label={t("Receive stock", "स्टॉक जोड़ें")} onPress={() => setAdding(true)} />}
    <Card>{filters.map(([value, label]) => <Action key={value} quiet={filter !== value} label={label} onPress={() => setFilter(value)} />)}
      {filter === "expiring" && [30, 60, 90].map(value => <Action key={value} quiet={days !== value}
        label={t(`${value} days`, `${value} दिन`)} onPress={() => setDays(value)} />)}</Card>
    {filter === "low" ? <>
      <ErrorText value={alerts.error} />
      {alerts.isLoading && <Body>{t("Checking stock levels…", "स्टॉक स्तर जाँचे जा रहे हैं…")}</Body>}
      {alerts.data?.length === 0 && <Body>{t("No configured products are below their reorder point.", "कोई निर्धारित उत्पाद पुनः ऑर्डर सीमा से नीचे नहीं है।")}</Body>}
      {alerts.data?.map(row => <Card key={row.product_id}><Body title>{row.name}</Body>
        <Body>{t("Available", "उपलब्ध")} {row.available} · {t("Reorder point", "पुनः ऑर्डर सीमा")} {row.reorder_point}</Body></Card>)}
    </> : <>
    <ErrorText value={list.error} />
    {list.isLoading && <Body>{t("Loading batches…", "बैच लोड हो रहे हैं…")}</Body>}
    {list.data?.length === 0 && <Body>{t("No batches match this filter.", "इस फ़िल्टर में कोई बैच नहीं है।")}</Body>}
    {list.data?.map(row => <Card key={row.id}><Body title>{row.name}</Body>
      <Body>{[row.batch_number, row.expiry_date, `${row.base_units} ${t("units", "इकाइयाँ")}`].filter(Boolean).join(" · ")}</Body>
      <Action quiet label={t("View stock entry", "स्टॉक प्रविष्टि देखें")} onPress={() => setBatch(row)} /></Card>)}
    </>}
  </Screen>;
}

type Staff = { id: string; name: string; email: string; role: string; branch_ids: string[] };
type Branch = { id: string; name: string };

export function StaffScreen({ route }: NativeStackScreenProps<Routes, "Staff">) {
  const t = useText();
  const { business } = route.params;
  const path = "/businesses/" + business.id;
  const roles: Record<string, string> = { branch_manager: t("Branch manager", "शाखा प्रबंधक"),
    pharmacist: t("Pharmacist", "फार्मासिस्ट"), cashier: t("Cashier", "कैशियर"),
    inventory_manager: t("Inventory manager", "स्टॉक प्रबंधक"), accountant: t("Accountant", "लेखाकार") };
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("cashier");
  const [assignments, setAssignments] = useState<string[]>([]);
  const directory = useQuery({ queryKey: ["staff", business.id],
    queryFn: ({ signal }) => api<Staff[]>(path + "/staff", { signal }) });
  const branches = useQuery({ queryKey: ["branches", business.id],
    queryFn: ({ signal }) => api<Branch[]>(path + "/branches", { signal }) });
  const edit = useMutation({
    mutationFn: () => api(path + "/staff", { method: "PUT", data: { email: email.trim(), role, branch_ids: assignments } }),
    onSuccess: () => { setEmail(""); setAssignments([]); void directory.refetch(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api(path + "/staff/" + id, { method: "DELETE" }),
    onSuccess: () => void directory.refetch() });
  return <Screen title={t("Staff and branch access", "कर्मचारी और शाखा पहुँच")} subtitle={business.name}>
    <ErrorText value={directory.error || branches.error || edit.error || remove.error} />
    <Card><Body title>{t("Assign a verified account", "सत्यापित खाता जोड़ें")}</Body>
      <Field label={t("Account email", "खाते का ईमेल")} value={email} onChangeText={setEmail} keyboardType="email-address" />
      {Object.entries(roles).filter(([code]) => code !== "pharmacist" || usesMedicineCatalogue(business) || role === code)
        .map(([code, label]) => <Action key={code} quiet={role !== code} onPress={() => setRole(code)} label={label} />)}
      <Body title>{t("Assigned branches", "आवंटित शाखाएँ")}</Body>
      {branches.data?.map(branch => <Action key={branch.id} label={branch.name} quiet={!assignments.includes(branch.id)}
        onPress={() => setAssignments(current => current.includes(branch.id) ? current.filter(id => id !== branch.id) : [...current, branch.id])} />)}
      <Action label={t("Save access", "पहुँच सहेजें")} disabled={!email.trim() || assignments.length === 0 || edit.isPending} onPress={() => edit.mutate()} />
    </Card>
    {directory.data?.map(user => <Card key={user.id}><Body title>{user.name}</Body><Body>{user.email} · {roles[user.role] ?? user.role}</Body>
      <Action quiet label={t("Edit access", "पहुँच बदलें")} onPress={() => { setEmail(user.email); setRole(user.role); setAssignments(user.branch_ids); }} />
      <Action quiet disabled={remove.isPending} label={t("Revoke access", "पहुँच हटाएँ")} onPress={() => confirmAction(
        t("Revoke this staff member’s access?", "इस कर्मचारी की पहुँच हटाएँ?"), user.email,
        [{ text: t("Cancel", "रद्द करें"), style: "cancel" },
          { text: t("Revoke access", "पहुँच हटाएँ"), style: "destructive", onPress: () => remove.mutate(user.id) }],
      )} />
    </Card>)}
  </Screen>;
}
