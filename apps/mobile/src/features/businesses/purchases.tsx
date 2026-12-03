import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { api } from "../../core/api";
import { draftLine, purchaseItems, type FormLine, type PurchaseProduct as Product, type Supplier } from "./purchase-model";
import { Action, Body, Card, confirmAction, ErrorText, Field, Screen, useText } from "../../components/ui";
import { requiresExpiry, type Routes } from "./workspace";

type Purchase = { id: string; supplier_name: string; invoice_number: string; invoice_date: string; total: string };
type PostedLine = { product_name: string; batch_number: string; base_units: number; purchase_rate: string };
type PurchaseDetail = Purchase & { items: PostedLine[] };

export function Purchases({ route }: NativeStackScreenProps<Routes, "Purchases">) {
  const t = useText();
  const { business, branch } = route.params;
  const expiryRequired = requiresExpiry(business);
  const canPost = branch.permissions.includes("purchases.create");
  const path = "/businesses/" + business.id;
  const branchQuery = "?branch_id=" + branch.id;
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<Purchase>();
  const [supplier, setSupplier] = useState<Supplier>();
  const [supplierSearch, setSupplierSearch] = useState("");
  const [newSupplier, setNewSupplier] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [date, setDate] = useState("");
  const [total, setTotal] = useState("");
  const [lines, setLines] = useState<FormLine[]>([]);
  const [picking, setPicking] = useState<string>();
  const [productSearch, setProductSearch] = useState("");
  const lastRequest = useRef<{ input: string; key: string } | null>(null);

  const history = useQuery({ queryKey: ["purchases", business.id, branch.id],
    queryFn: ({ signal }) => api<Purchase[]>(path + "/purchases" + branchQuery, { signal }) });
  const detail = useQuery({ queryKey: ["purchase", business.id, branch.id, selectedInvoice?.id], enabled: !!selectedInvoice,
    queryFn: ({ signal }) => api<PurchaseDetail>(path + "/purchases/" + selectedInvoice?.id + branchQuery, { signal }) });
  const suppliers = useQuery({
    queryKey: ["suppliers", business.id, branch.id, supplierSearch], enabled: adding && !supplier,
    queryFn: ({ signal }) => api<Supplier[]>(path + "/suppliers" + branchQuery + "&q=" + encodeURIComponent(supplierSearch), { signal }),
  });
  const catalogue = useQuery({
    queryKey: ["purchase-product-picker", business.id, branch.id, productSearch], enabled: !!picking && productSearch.trim().length >= 2,
    queryFn: ({ signal }) => api<Product[]>(path + "/products" + branchQuery + "&q=" + encodeURIComponent(productSearch.trim()), { signal }),
  });
  const register = useMutation({
    mutationFn: () => api<Supplier>(path + "/suppliers" + branchQuery, { method: "POST", data: { name: newSupplier.trim() } }),
    onSuccess: result => { setSupplier(result); setNewSupplier(""); },
  });
  const post = useMutation({
    mutationFn: () => {
      const input = {
        branch_id: branch.id, supplier_id: supplier?.id, invoice_number: invoiceNumber.trim(), invoice_date: date.trim(),
        total: total.trim(), items: purchaseItems(lines, expiryRequired, invoiceNumber),
      };
      const serialized = JSON.stringify(input);
      if (lastRequest.current?.input !== serialized) lastRequest.current = { input: serialized, key: randomUUID() };
      return api<Purchase>(path + "/purchases", { method: "POST", data: input, idempotency: lastRequest.current.key });
    },
    onSuccess: result => {
      lastRequest.current = null;
      setAdding(false); setSelectedInvoice(result); setSupplier(undefined); setSupplierSearch("");
      setLines([]); setInvoiceNumber(""); setDate(""); setTotal("");
      void client.invalidateQueries({ queryKey: ["purchases", business.id, branch.id] });
      void client.invalidateQueries({ queryKey: ["inventory", business.id, branch.id] });
      void client.invalidateQueries({ queryKey: ["stock-alerts", business.id, branch.id] });
      void client.invalidateQueries({ queryKey: ["branch-overview", business.id, branch.id] });
    },
  });
  const fields: [Exclude<keyof FormLine, "id" | "product">, string][] = [
    ["batch_number", expiryRequired ? t("Batch number", "बैच संख्या") : t("Stock reference (optional)", "स्टॉक संदर्भ (वैकल्पिक)")],
    ["expiry_date", expiryRequired ? t("Expiry (YYYY-MM-DD)", "समाप्ति (YYYY-MM-DD)") : t("Expiry date (optional)", "समाप्ति तिथि (वैकल्पिक)")],
    ["quantity", t("Purchased quantity", "खरीदी गई मात्रा")], ["free_quantity", t("Free quantity", "मुफ्त मात्रा")],
    ["unit", t("Configured unit (optional)", "निर्धारित इकाई (वैकल्पिक)")],
    ["purchase_rate", t("Rate per purchased unit (₹)", "प्रति खरीदी इकाई दर (₹)")],
    ["mrp_per_base_unit", t("MRP per base unit (₹)", "प्रति मूल इकाई MRP (₹)")],
    ["discount_amount", t("Discount total (₹)", "कुल छूट (₹)")], ["tax_amount", t("Tax shown on invoice (₹)", "चालान में दर्ज कर (₹)")],
  ];

  if (selectedInvoice) return <Screen title={selectedInvoice.invoice_number} subtitle={selectedInvoice.supplier_name}>
    <Card><Body title>{t("Recorded purchase", "दर्ज खरीद")}</Body>
      <Body>{selectedInvoice.invoice_date} · ₹{selectedInvoice.total}</Body>
      {detail.isLoading && <Body>{t("Loading items…", "आइटम लोड हो रहे हैं…")}</Body>}
      <ErrorText value={detail.error} />
      {detail.data?.items.map((line, index) => <Body key={index}>{line.product_name} · {line.batch_number} · {line.base_units} {t("units", "इकाइयाँ")}</Body>)}
    </Card>
    <Action quiet label={t("Back to purchases", "खरीद सूची पर वापस")} onPress={() => setSelectedInvoice(undefined)} />
  </Screen>;

  if (!adding) return <Screen title={t("Purchases", "खरीद")} subtitle={branch.name}>
    {canPost && <Action label={t("Enter purchase invoice", "खरीद चालान दर्ज करें")} onPress={() => {
      if (!lines.length) setLines([draftLine()]);
      setAdding(true);
    }} />}
    <ErrorText value={history.error} />
    {history.isLoading && <Body>{t("Loading purchases…", "खरीद लोड हो रही है…")}</Body>}
    {history.data?.length === 0 && <Body>{t("No posted purchase invoices.", "कोई खरीद चालान दर्ज नहीं है।")}</Body>}
    {history.data?.map(row => <Card key={row.id}><Body title>{row.invoice_number}</Body>
      <Body>{row.supplier_name} · {row.invoice_date} · ₹{row.total}</Body>
      <Action quiet label={t("View invoice", "चालान देखें")} onPress={() => setSelectedInvoice(row)} /></Card>)}
  </Screen>;

  return <Screen title={t("Enter purchase invoice", "खरीद चालान दर्ज करें")} subtitle={branch.name}>
    <ErrorText value={register.error || post.error || suppliers.error || catalogue.error} />
    <Card><Body title>{t("Supplier", "आपूर्तिकर्ता")}</Body>
      {supplier ? <><Body>{supplier.name}</Body><Action quiet label={t("Change supplier", "आपूर्तिकर्ता बदलें")} onPress={() => setSupplier(undefined)} /></> : <>
        <Field label={t("Find supplier", "आपूर्तिकर्ता खोजें")} value={supplierSearch} onChangeText={setSupplierSearch} />
        {suppliers.data?.map(row => <Action key={row.id} quiet label={row.name} onPress={() => setSupplier(row)} />)}
        <Field label={t("New supplier name", "नए आपूर्तिकर्ता का नाम")} value={newSupplier} onChangeText={setNewSupplier} />
        <Action quiet disabled={newSupplier.trim().length < 2 || register.isPending} label={t("Add supplier", "आपूर्तिकर्ता जोड़ें")} onPress={() => register.mutate()} />
      </>}
    </Card>
    <Field label={t("Invoice number", "चालान संख्या")} value={invoiceNumber} onChangeText={setInvoiceNumber} />
    <Field label={t("Invoice date (YYYY-MM-DD)", "चालान तिथि (YYYY-MM-DD)")} value={date} onChangeText={setDate} />
    {lines.map(line => <Card key={line.id}>
      <Body title>{line.product?.name ?? t("Purchase line", "खरीद आइटम")}</Body>
      {picking === line.id ? <>
        <Field label={t("Find saved product", "सहेजा उत्पाद खोजें")} value={productSearch} onChangeText={setProductSearch} />
        {catalogue.data?.map(product => <Action key={product.id} quiet label={product.name} onPress={() => {
          setLines(current => current.map(row => row.id === line.id ? { ...row, product } : row));
          setPicking(undefined);
        }} />)}
      </> : <Action quiet label={t("Choose product", "उत्पाद चुनें")} onPress={() => { setPicking(line.id); setProductSearch(""); }} />}
      {line.product && fields.map(([name, label]) => <Field key={name} label={label} value={line[name]}
        onChangeText={value => setLines(current => current.map(row => row.id === line.id ? { ...row, [name]: value } : row))} />)}
      {lines.length > 1 && <Action quiet label={t("Remove item", "आइटम हटाएँ")} onPress={() => setLines(current => current.filter(row => row.id !== line.id))} />}
    </Card>)}
    <Action quiet label={t("Add another item", "एक और आइटम जोड़ें")} disabled={lines.length >= 100} onPress={() => setLines(current => [...current, draftLine()])} />
    <Field label={t("Invoice total (₹)", "चालान का कुल (₹)")} value={total} onChangeText={setTotal} keyboardType="decimal-pad" />
    <Action label={t("Confirm purchase", "खरीद की पुष्टि करें")} disabled={!supplier || !invoiceNumber.trim() || !date.trim() ||
      !total.trim() || lines.some(line => !line.product) || post.isPending} onPress={() => confirmAction(
        t("Post this purchase?", "यह खरीद दर्ज करें?"),
        t("Confirm the invoice total and quantities. Posting updates stock and the supplier balance.", "राशि और मात्रा की पुष्टि करें। दर्ज करने से स्टॉक और आपूर्तिकर्ता शेष बदलेंगे।"),
        [{ text: t("Cancel", "रद्द करें"), style: "cancel" }, { text: t("Post purchase", "खरीद दर्ज करें"), onPress: () => post.mutate() }],
      )} />
    <Action quiet label={t("Back to purchases", "खरीद सूची पर वापस")} disabled={post.isPending} onPress={() => setAdding(false)} />
  </Screen>;
}
