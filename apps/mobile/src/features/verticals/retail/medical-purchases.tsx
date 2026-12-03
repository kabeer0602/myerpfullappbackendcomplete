import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { api } from "../../../core/api";
import { branchParams, branchPath, displayUnits, has, isGarage, isGoods, isGrocery, locationKey, parseStock, refreshMedical, stockLabel, totalQuantity, unitLabel,
  useMedicalSync, useWriteKey, vehicleParams, type MedicalLocation, type StockUnit } from "./medical-data";
import { useSearch } from "./medical-sales";
import {
  Chip, Chips, dateLabel, Glyph, HeaderArt, IconButton, indiaDay, MButton, medical, MField, money, MShell, ms, MStatus, MText,
  number, Panel, ProductIcon, Section, Tag, useRetailPalette,
} from "./medical-ui";
import { draftLine, purchaseItems, type FormLine, type PurchaseProduct, type Supplier } from "../../businesses/purchase-model";
import { confirmAction, Icon } from "../../../components/ui";

type Purchase = {
  id: string; supplier_id: string; supplier_name: string; invoice_number: string; invoice_date: string; total: string;
  status?: "RECEIVED" | "PENDING";
};
type PurchaseRegister = { items: Purchase[]; pending: number; received: number; monthly_total: string; pending_total: string };
type PurchaseDetail = Purchase & { notes?: string | null; items: {
  product_name: string; batch_number: string; expiry_date: string | null; quantity: number; base_units: number | null; purchase_rate: string;
  stock_unit?: StockUnit;
}[] };
const tabs = ["all", "received", "pending"] as const;
const moneyField = /^\d{1,10}(\.\d{1,2})?$/;

function paise(value: string) {
  const [whole, cents = ""] = value.split(".");
  return Number(whole || 0) * 100 + Number(cents.padEnd(2, "0"));
}

function valuesFor(line: FormLine) {
  const quantity = parseStock(line.quantity, line.product?.stock_unit);
  const free = parseStock(line.free_quantity, line.product?.stock_unit);
  const rate = paise(line.purchase_rate);
  const discount = paise(line.discount_amount);
  const tax = paise(line.tax_amount);
  const basis = displayUnits(line.product?.stock_unit);
  const subtotal = Math.floor(quantity / basis) * rate + Math.round(quantity % basis * rate / basis);
  return { quantity, free, discount, amount: subtotal - discount + tax, subtotal };
}

export function MedicalPurchases({ location, onBack, initiallyAdding = false, initialProduct }: {
  location: MedicalLocation; onBack: () => void; initiallyAdding?: boolean; initialProduct?: PurchaseProduct;
}) {
  const goods = isGoods(location.business);
  const grocery = isGrocery(location.business);
  const garage = isGarage(location.business);
  const palette = useRetailPalette();
  const client = useQueryClient();
  const keys = useWriteKey();
  const write = has(location, "purchases.create");
  const path = branchPath(location);
  const params = branchParams(location);
  const base = locationKey(location);
  const [adding, setAdding] = useState(initiallyAdding);
  const [invoice, setInvoice] = useState<string>();
  const [supplier, setSupplier] = useState<Supplier>();
  const [filter, setFilter] = useState<Supplier>();
  const [status, setStatus] = useState<(typeof tabs)[number]>("all");
  const limit = 20;
  const [picker, showPicker] = useState(false);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState("");
  const [supplierSearch, setSupplierSearch] = useState("");
  const [newSupplier, setNewSupplier] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [notes, setNotes] = useState("");
  const [date, setDate] = useState(indiaDay());
  const [lines, setLines] = useState(() => [draftLine(initialProduct)]);
  const [productSearch, setProductSearch] = useState("");
  const [picking, setPicking] = useState<string>();
  const [advanced, setAdvanced] = useState<string>();
  const supplierTerm = useSearch(supplierSearch);
  const productTerm = useSearch(productSearch);
  const term = useSearch(search);
  const sync = useMedicalSync(location);
  const summary = useInfiniteQuery({
    queryKey: ["medical-purchases", ...base, filter?.id, status, term],
    initialPageParam: 0,
    enabled: !adding && !invoice,
    refetchInterval: sync,
    queryFn: ({ signal, pageParam }) => api<PurchaseRegister>(path + "/purchase-register" + params + "&status=" + status
      + "&limit=" + limit + "&offset=" + pageParam + (filter ? "&supplier_id=" + filter.id : "") + "&q=" + encodeURIComponent(term), { signal }),
    getNextPageParam: (last, _, offset) => {
      const count = status === "all" ? last.pending + last.received : last[status];
      return offset + limit < count ? offset + limit : undefined;
    },
  });
  const detail = useQuery({ queryKey: ["medical-purchase", ...base, invoice], enabled: !!invoice,
    queryFn: ({ signal }) => api<PurchaseDetail>(path + "/purchases/" + invoice + params, { signal }) });
  const suppliers = useQuery({ queryKey: ["medical-suppliers", ...base, supplierTerm], enabled: picker,
    queryFn: ({ signal }) => api<Supplier[]>(path + "/suppliers" + params + "&q=" + encodeURIComponent(supplierTerm), { signal }) });
  const catalogue = useQuery({ queryKey: ["medical-purchase-products", ...base, productTerm, location.workshopVehicle], enabled: !!picking,
    queryFn: ({ signal }) => api<PurchaseProduct[]>(path + "/products" + params + "&medical=true&q=" + encodeURIComponent(productTerm) + vehicleParams(location), { signal }) });
  const createSupplier = useMutation({
    mutationFn: () => api<Supplier>(path + "/suppliers" + params, { method: "POST", data: { name: newSupplier.trim() } }),
    onSuccess: item => { setNewSupplier(""); setSupplier(item); showPicker(false); void refreshMedical(client, location); },
  });
  const totals = lines.map(valuesFor);
  const amount = totals.reduce((sum, line) => sum + line.amount, 0);
  const quantity = totals.reduce((sum, line) => sum + line.quantity, 0);
  const quantities = lines.reduce<Partial<Record<StockUnit, number>>>((result, line, index) => {
    const unit = line.product?.stock_unit ?? "unit";
    if (Number.isFinite(totals[index].quantity)) result[unit] = (result[unit] ?? 0) + totals[index].quantity;
    return result;
  }, {});
  const complete = !!supplier && !!invoiceNo.trim() && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= indiaDay() &&
    lines.length > 0 && lines.every((line, index) => (
      !!line.product && !!line.batch_number.trim() && (((grocery || garage) && !line.expiry_date.trim()) || /^\d{4}-\d{2}-\d{2}$/.test(line.expiry_date)) &&
      totals[index].quantity > 0 && totals[index].quantity <= 999_999 &&
      totals[index].free >= 0 && totals[index].free <= 999_999 &&
      [line.purchase_rate, line.mrp_per_base_unit, line.discount_amount, line.tax_amount].every(value => moneyField.test(value)) &&
      totals[index].discount <= totals[index].subtotal
    )) && Number.isSafeInteger(amount) && amount <= 99_999_999_999_999;
  const post = useMutation({
    mutationFn: (pending: boolean) => {
      const items = purchaseItems(lines, true, invoiceNo).map((item, index) => ({
        ...item, quantity: totals[index].quantity, free_quantity: totals[index].free,
        ...(displayUnits(lines[index].product?.stock_unit) > 1 && { weighed: true }),
      }));
      const input = { branch_id: location.branch.id, supplier_id: supplier?.id, invoice_number: invoiceNo.trim(), invoice_date: date,
        total: (amount / 100).toFixed(2), items, ...(garage && notes.trim() && { notes: notes.trim() }) };
      return api<Purchase>(path + "/purchases" + (pending ? "?pending=true" : ""),
        { method: "POST", data: input, idempotency: keys.create({ input, pending }) });
    },
    onSuccess: result => {
      setAdding(false); setInvoice(result.id); keys.reset(); setSupplier(undefined); setInvoiceNo(""); setDate(indiaDay());
      setLines([draftLine()]); setNotes(""); setPicking(undefined); setAdvanced(undefined); showPicker(false);
      void refreshMedical(client, location);
    },
  });
  const receive = useMutation({
    mutationFn: () => api<Purchase>(path + "/purchases/" + invoice + "/receive" + params, { method: "POST" }),
    onSuccess: () => void refreshMedical(client, location),
  });
  function back() {
    if (post.isPending || receive.isPending) return;
    if (invoice) { setInvoice(undefined); receive.reset(); }
    else if (adding && !initiallyAdding) { setAdding(false); showPicker(false); }
    else onBack();
  }
  function field(line: FormLine, key: Exclude<keyof FormLine, "id" | "product">, label: string, numeric = false) {
    return <MField label={label} value={line[key]} keyboardType={numeric ? "decimal-pad" : "default"}
      maxLength={key === "expiry_date" ? 10 : undefined}
      onChangeText={value => setLines(rows => rows.map(row => row.id === line.id ? { ...row, [key]: value } : row))} />;
  }
  const chooseSupplier = <Panel>
    <MField icon="search-outline" placeholder="Search supplier" value={supplierSearch} onChangeText={setSupplierSearch} />
    <MStatus error={suppliers.error || createSupplier.error} loading={suppliers.isLoading} />
    <Chips>
      {!adding && <Chip label="All suppliers" active={!filter} onPress={() => { setFilter(undefined); showPicker(false); }} />}
      {suppliers.data?.map(item => <Chip key={item.id} label={item.name} active={(adding ? supplier : filter)?.id === item.id} onPress={() => {
        if (adding) setSupplier(item);
        else setFilter(item);
        showPicker(false);
      }} />)}
    </Chips>
    {adding && <><MField label="New supplier name" value={newSupplier} onChangeText={setNewSupplier} maxLength={160} />
      <MButton quiet mini label="Add Supplier" icon="add" disabled={newSupplier.trim().length < 2} busy={createSupplier.isPending}
        onPress={() => createSupplier.mutate()} /></>}
  </Panel>;
  if (invoice) {
    const data = detail.data;
    return <MShell title={data?.invoice_number ?? "Purchase Invoice"} subtitle={data?.supplier_name} onBack={back}
      footer={write && data?.status === "PENDING" && <MButton label="Receive Stock" icon="checkmark-circle" busy={receive.isPending}
        onPress={() => confirmAction("Receive this invoice?", "Confirm the goods have arrived. Receiving updates inventory and the supplier balance.", [
          { text: "Cancel", style: "cancel" }, { text: "Receive", onPress: () => receive.mutate() },
        ])} />}>
      <MStatus error={detail.error || receive.error} loading={detail.isLoading} />
      {data && <>
        <Panel tone={data.status === "PENDING" ? "warning" : "green"} style={ms.row}>
          <Glyph name="clipboard-outline" />
          <View style={ms.fill}><MText bold>{data.invoice_number}</MText><MText size={11} tone="muted">{dateLabel(data.invoice_date)}</MText></View>
          <View style={styles.right}><Tag tone={data.status === "PENDING" ? "yellow" : "green"}>{data.status === "PENDING" ? "Pending" : "Received"}</Tag>
            <MText bold>{money(data.total, true)}</MText></View>
        </Panel>
        {!!data.notes && <Panel><Section title="Purchase Notes" /><MText size={12}>{data.notes}</MText></Panel>}
        <Section title={garage ? "Spare Parts" : goods ? "Stock Items" : "Medicines"} />
        <View style={ms.list}>{data.items.map((item, index) => <Panel key={item.batch_number + index} style={ms.row}>
          <View style={ms.fill}><MText bold size={12}>{item.product_name}</MText>
            <MText size={11} tone="muted">{item.batch_number} · {dateLabel(item.expiry_date)}</MText></View>
          <MText size={11}>{stockLabel(item.base_units ?? item.quantity, goods ? item.stock_unit ?? "unit" : undefined)}{goods ? "" : " units"}</MText>
          <MText bold size={11}>{money(item.purchase_rate, true)}{goods && item.stock_unit ? "/" + unitLabel(item.stock_unit) : ""}</MText>
        </Panel>)}</View>
      </>}
    </MShell>;
  }
  if (adding && write) return <MShell title={goods ? "Add Stock / Purchase Entry" : "Add Stock"}
    subtitle={garage ? "Add incoming spare parts to inventory" : grocery ? "Record supplier purchase & update inventory" :
      goods ? "Record incoming meat stock & update inventory" : "Purchase / GRN (Goods Receipt)"} onBack={back}
    headerAction={<IconButton name="clipboard-outline" label="Purchase register" onPress={() => {
      if (!post.isPending) { setAdding(false); showPicker(false); }
    }} />}
    footer={<MButton label="Save Stock (Update Inventory)" icon="checkmark-circle" disabled={!complete} busy={post.isPending}
      onPress={() => confirmAction("Save incoming stock?", "This receives the invoice and updates the inventory and supplier balance.", [
        { text: "Cancel", style: "cancel" }, { text: "Save Stock", onPress: () => post.mutate(false) },
      ])} />}>
    <Panel tone="green" style={ms.row}><Glyph name="cube-outline" size={38} /><View style={ms.fill}>
      <MText bold size={14}>Add Incoming Stock</MText>
      <MText tone="muted" size={11}>{garage ? "Record a supplier invoice and receive parts." : grocery ? "Add items in bulk and update stock." :
        goods ? "Record purchase, add stock items and track freshness." : "Record purchase, batch and expiry to update inventory."}</MText>
    </View></Panel>
    <MStatus error={post.error} />
    <Panel>
      {garage && <Section title="Supplier Details" />}
      <MText size={11} tone="muted">Supplier *</MText>
      <Panel label="Choose supplier" onPress={() => { setSupplierSearch(""); showPicker(!picker); }} style={[ms.between, styles.selector]}>
        <MText size={12} style={ms.fill}>{supplier?.name ?? "Choose supplier"}</MText><Icon name="chevron-down" size={15} color={medical.text} />
      </Panel>
      {picker && chooseSupplier}
      <View style={ms.row}>
        <View style={ms.fill}><MField label="Invoice No. *" value={invoiceNo} onChangeText={setInvoiceNo} maxLength={64} /></View>
        <View style={ms.fill}><MField label="Purchase date * (YYYY-MM-DD)" value={date} onChangeText={setDate} maxLength={10} /></View>
      </View>
    </Panel>
    <View style={ms.between}><Section title={garage ? "Purchase Items" : goods ? "Add Stock Items" : "Add Medicines"} />
      <MButton quiet={!goods} mini label={goods ? "Add Item" : "Add Medicine"} icon="add" disabled={lines.length >= 100 || post.isPending} onPress={() => {
        const line = draftLine(); setLines([...lines, line]); setPicking(line.id); setProductSearch("");
      }} />
    </View>
    <MStatus error={catalogue.error} loading={!!picking && catalogue.isLoading} />
    <View style={ms.list}>{lines.map((line, index) => <Panel key={line.id} style={styles.formLine}>
      <View style={ms.between}>
        {goods && line.product && <ProductIcon product={line.product} size={28} />}
        <MText size={12} bold style={ms.fill}>{line.product?.name ?? (goods ? "Item " : "Medicine ") + (index + 1)}</MText>
        <IconButton name="search-outline" label={(goods ? "Choose item " : "Choose medicine ") + (index + 1)} onPress={() => {
          setPicking(picking === line.id ? undefined : line.id); setProductSearch("");
        }} />
        {lines.length > 1 && <IconButton name="trash-outline" label={(goods ? "Remove item " : "Remove medicine ") + (index + 1)} color={medical.red}
          onPress={() => setLines(rows => rows.filter(row => row.id !== line.id))} />}
      </View>
      {picking === line.id && <>
        <MField icon="search-outline" placeholder={goods ? "Find a saved product" : "Find a saved medicine"} value={productSearch} onChangeText={setProductSearch} autoFocus />
        <Chips>{catalogue.data?.map(item => <Chip key={item.id} label={item.name} onPress={() => {
          setLines(rows => rows.map(row => row.id === line.id ? { ...row, product: item } : row));
          setPicking(undefined);
        }} />)}</Chips>
        {catalogue.data?.length === 0 && <MText size={11} tone="muted">{goods ? "Add the product from Inventory first." : "Add the medicine from Inventory first."}</MText>}
      </>}
      {line.product && <>
        <View style={ms.row}>
          <View style={ms.fill}>{field(line, "batch_number", goods ? "Batch / Lot" : "Batch No.")}</View>
          <View style={ms.fill}>{field(line, "expiry_date", grocery || garage ? "Expiry (optional)" : goods ? "Freshness date" : "Expiry (YYYY-MM-DD)")}</View>
          <View style={styles.quantity}>{field(line, "quantity", goods ? "Qty (" + unitLabel(line.product.stock_unit) + ")" : "Qty", true)}</View>
        </View>
        <View style={ms.row}>
          <View style={ms.fill}>{field(line, "purchase_rate", goods ? "Purchase ₹ / " + unitLabel(line.product.stock_unit) : "Purchase price (₹)", true)}</View>
          <View style={ms.fill}>{field(line, "mrp_per_base_unit", goods ? "Selling ₹ / " + unitLabel(line.product.stock_unit) : "MRP per unit (₹)", true)}</View>
          <IconButton name={advanced === line.id ? "chevron-up" : "options-outline"} label="Additional purchase line options"
            onPress={() => setAdvanced(advanced === line.id ? undefined : line.id)} />
        </View>
        {advanced === line.id && <>
          <View style={ms.row}><View style={ms.fill}>{field(line, "free_quantity", "Free quantity", true)}</View>
            {!goods && <View style={ms.fill}>{field(line, "unit", "Configured unit (optional)")}</View>}</View>
          <View style={ms.row}><View style={ms.fill}>{field(line, "discount_amount", "Discount (₹)", true)}</View>
            <View style={ms.fill}>{field(line, "tax_amount", "Tax on invoice (₹)", true)}</View></View>
        </>}
      </>}
    </Panel>)}</View>
    <Panel style={ms.between}>
      <View style={[ms.row, ms.fill]}><Icon name="cube-outline" size={18} color={palette.green} />
        <MText size={11} bold style={ms.fill}>{lines.length} Items · Total Qty: {goods ? totalQuantity(quantities) : number(Number.isFinite(quantity) ? quantity : 0)}</MText></View>
      <View style={styles.right}><MText tone="muted" size={10}>Purchase Value</MText>
        <MText bold>{money(Number.isFinite(amount) ? amount / 100 : 0, true)}</MText></View>
    </Panel>
    {garage && <MField label="Notes (optional)" value={notes} onChangeText={setNotes} maxLength={300} multiline />}
    <MButton quiet mini label="Save as Pending" icon="time-outline" disabled={!complete || post.isPending} onPress={() => post.mutate(true)} />
  </MShell>;
  const data = summary.data?.pages[0];
  const invoices = summary.data?.pages.flatMap(page => page.items);
  return <MShell title={garage ? "My Garage" : grocery ? "My Grocery" : goods ? location.business.name : "My Medical"} branded onBack={back}
    headerAction={<IconButton name="search-outline" label="Search purchases" onPress={() => {
      if (searching) setSearch("");
      setSearching(!searching);
    }} />}
    footer={write && <MButton label={goods && !grocery ? "New Purchase / GRN" : "New Purchase"} icon="add" onPress={() => {
      showPicker(false); setSupplier(filter); setAdding(true); post.reset();
    }} />}>
    <View style={ms.between}><View style={ms.fill}><MText bold size={24}>Purchases</MText>
      <MText tone="muted" size={12}>{goods ? "Manage supplier purchases, GRNs & invoices" : "Supplier purchases & invoice history"}</MText></View><HeaderArt kind="purchases" /></View>
    <Panel tone={garage ? "card" : "green"} style={ms.row} onPress={() => { setSupplierSearch(""); showPicker(!picker); }}>
      <Glyph name={garage ? "cube-outline" : "storefront-outline"} size={43} />
      <View style={ms.fill}><MText bold size={14}>{filter?.name ?? (garage ? "Supplier Summary" : "All Suppliers")}</MText>
        <View style={[ms.row, styles.balance]}>
          <View style={ms.fill}><MText size={10}>Pending Amount</MText><MText size={13} bold tone="yellow">{money(data?.pending_total, true)}</MText></View>
          <View style={ms.fill}><MText size={10}>Purchases (This Month)</MText><MText size={13} bold>{money(data?.monthly_total, true)}</MText></View>
        </View>
      </View>
      <Icon name="chevron-forward" size={14} color={medical.text} />
    </Panel>
    <Panel style={[ms.between, styles.selector]} onPress={() => { setSupplierSearch(""); showPicker(!picker); }}>
      <MText size={12}>Supplier: {filter?.name ?? "All suppliers"}</MText><Icon name="chevron-down" size={15} color={medical.text} />
    </Panel>
    {picker && chooseSupplier}
    {searching && <MField icon="search-outline" placeholder="Search invoice or supplier" value={search} onChangeText={setSearch} autoFocus maxLength={160} />}
    <Chips>{tabs.map(key => <Chip key={key} active={status === key}
      label={key[0].toUpperCase() + key.slice(1) + ` (${number(key === "all" ? (data?.received ?? 0) + (data?.pending ?? 0) : data?.[key])})`}
      icon={key === "received" ? "checkmark-circle-outline" : key === "pending" ? "time-outline" : undefined}
      color={key === "pending" ? medical.yellow : medical.green} onPress={() => setStatus(key)} />)}</Chips>
    <MStatus error={summary.error} loading={summary.isLoading} empty={invoices?.length === 0 && "No invoices match this filter."} />
    <View style={ms.list}>{invoices?.map(item => <Panel key={item.id} style={[ms.row, styles.invoice]}
      onPress={() => { showPicker(false); setInvoice(item.id); }} label={item.invoice_number}>
      <Glyph name="clipboard-outline" tone="muted" size={33} />
      <View style={ms.fill}><MText bold size={12}>{item.invoice_number}</MText>
        <MText size={10} tone="muted" lines={1}>{item.supplier_name}</MText>
        <View style={ms.row}><Icon name="calendar-outline" size={12} color={medical.muted} /><MText size={10}>{dateLabel(item.invoice_date)}</MText></View>
      </View>
      <View style={styles.right}>
        <MText bold size={12}>{money(item.total, true)}</MText>
        <Tag tone={item.status === "PENDING" ? "yellow" : "green"} icon={item.status === "PENDING" ? "time-outline" : "checkmark-circle"}>
          {item.status === "PENDING" ? "Pending" : "Received"}
        </Tag>
      </View>
      <Icon name="chevron-forward" size={15} color={medical.text} />
    </Panel>)}</View>
    {summary.hasNextPage && <MButton quiet mini label="Load more invoices" busy={summary.isFetchingNextPage} onPress={() => void summary.fetchNextPage()} />}
  </MShell>;
}

const styles = StyleSheet.create({
  right: { alignItems: "flex-end", gap: 3 },
  selector: { paddingVertical: 7 },
  invoice: { minHeight: 57, padding: 7 },
  balance: { marginTop: 4 },
  formLine: { gap: 5, paddingVertical: 5 },
  quantity: { width: 54 },
});
