import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Image, Pressable, StyleSheet, Switch, View } from "react-native";
import { api } from "../../../core/api";
import {
  branchParams, branchPath, categoryField, categoryLabel, displayUnits, goodsCategories, has, isGarage, isGoods, isGrocery, isService,
  locationKey, parseStock, recentDates, refreshMedical, shopCategories, stockLabel, unitLabel as displayUnit, useStockSummary, useWriteKey,
  type Batch, type GarageMode, type MedicalLocation, type Movement, type Product,
} from "./medical-data";
import { useBarcode, useMedicalProducts, useSearch } from "./medical-sales";
import {
  Bars, Chip, Chips, dateLabel, Glyph, HeaderArt, IconButton, indiaDay, MButton, medical, MField, money, MShell, ms, MStatus,
  GoodsArt, MText, number, Panel, PillIcon, ProductIcon, Section, Tag, timeLabel,
} from "./medical-ui";
import { Icon, type IconName } from "../../../components/ui";

export type MedicineAction = "return" | "adjust" | "batch" | "edit" | "reserve";
export type AlertFilter = "expiring" | "expired" | "low" | "out" | "critical" | "urgent";
const monthYear: Intl.DateTimeFormatOptions = { month: "short", year: "numeric" };

export function MedicalInventory({ location, onBack, onMedicine, onCatalogue, onAlerts, onProfile }: {
  location: MedicalLocation; onBack: () => void; onMedicine: (id: string) => void; onCatalogue: (mode: "add" | "scan") => void;
  onAlerts?: () => void; onProfile?: () => void;
}) {
  const goods = isGoods(location.business);
  const grocery = isGrocery(location.business);
  const garage = isGarage(location.business);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [partCategory, setPartCategory] = useState("");
  const summary = useStockSummary(location);
  const products = useMedicalProducts(location, useSearch(search), filter, partCategory);
  const scanner = useBarcode();
  const rows = products.data?.pages.flat();
  const counts = summary.data;
  const canAdd = has(location, "products.create");
  const applyCode = (code: string) => { setSearch(code); setFilter("all"); };
  const filters = [
    { key: "all", label: "All", value: counts?.products },
    { key: "low", label: "Low Stock", value: counts?.low_in_stock, icon: "warning-outline" as const },
    { key: "expiring", label: goods && !grocery && !garage ? "Expiring / Freshness" : "Expiry Soon", value: counts?.expiring_products, icon: "calendar-outline" as const },
    { key: "available", label: "In Stock", value: counts?.in_stock },
  ];
  const scan = <IconButton name="scan-outline" label="Scan barcode" highlight color={medical.green} onPress={() => void scanner.scan(applyCode)} />;
  const searchField = <MField icon="search-outline" placeholder={garage ? "Search part (e.g., oil, brake, filter)" : grocery ? "Search product (e.g., Rice, Atta, Oil)" :
    goods ? "Search product (e.g., Chicken, Mutton, Eggs…)" : "Search medicine (e.g., Paracetamol)"}
    value={search} onChangeText={setSearch} maxLength={160} />;
  return <MShell title={garage ? "My Garage" : grocery ? "My Grocery" : goods ? location.business.name : "Inventory"} branded={goods}
    subtitle={goods ? undefined : "Manage current stock and availability"} onBack={onBack}
    headerAction={grocery || garage ? <View style={ms.row}>
      {onAlerts && <IconButton name="notifications-outline" label="Alerts" onPress={onAlerts} />}
      {onProfile && <IconButton name="person-circle-outline" label="Profile and devices" onPress={onProfile} />}
    </View> : scan}
    footer={<View style={ms.group}>
      {!garage && <Panel style={ms.between}><View style={ms.row}><Icon name="cube-outline" color={medical.green} size={16} />
        <MText size={11}>{goods ? "Total Products: " : "Total Medicines: "}<MText bold size={12}>{number(counts?.products)}</MText></MText></View>
        <MText size={11}>{goods ? "Total Stock Value: " : "Total Stock: "}
          <MText bold size={12}>{goods ? money(counts?.value) : number(counts?.units)}</MText></MText>
      </Panel>}
      {canAdd && <View style={ms.row}>
        <MButton quiet={garage} label={garage ? "Add Part" : goods ? "Add Product" : "Add Medicine"} icon="add" style={styles.mainAction} onPress={() => onCatalogue("add")} />
        <MButton quiet={!garage} label="Scan & Add" icon="scan-outline" style={ms.fill} onPress={() => onCatalogue("scan")} />
      </View>}
    </View>}>
    {goods && <View style={ms.between}><View style={ms.fill}><MText bold size={24}>Inventory</MText>
      <MText size={12} tone="muted">{garage ? "Spare parts stock, availability & value" : "Manage product stock and availability"}</MText></View>
      {!garage && <GoodsArt kind="hero" size={106} />}</View>}
    {grocery || garage ? <View style={ms.row}><View style={ms.fill}>{searchField}</View>{scan}</View> : searchField}
    {scanner.field(applyCode)}
    {garage && <Chips><Chip label="All Parts" active={!partCategory} onPress={() => setPartCategory("")} />
      {goodsCategories(location.business).filter(([key]) => key !== "services").map(([key, label]) => <Chip key={key} label={label}
        active={partCategory === key} onPress={() => setPartCategory(key)} />)}
    </Chips>}
    <Chips>{filters.map(item => <Chip key={item.key} label={item.label + (garage || item.value === undefined || item.key === "available" ? "" : ` (${number(item.value)})`)}
      active={filter === item.key} icon={item.icon} color={medical.yellow} onPress={() => setFilter(item.key)} />)}</Chips>
    {garage && <Panel tone="green" style={ms.row}><Glyph name="cube-outline" />
      <View style={ms.fill}><MText size={11}>Branch Stock Value</MText><MText bold size={20}>{money(counts?.value)}</MText></View>
      <View><MText size={11}>Total Parts</MText><MText bold>{number(counts?.products)}</MText></View>
      <View><MText size={11}>Low Stock</MText><MText bold tone="yellow">{number(counts?.low)}</MText></View>
    </Panel>}
    <MStatus error={products.error || summary.error} loading={products.isLoading} empty={rows?.length === 0 &&
      (garage ? "No parts match this filter." : goods ? "No products match this filter." : "No medicines match this filter.")} />
    <View style={ms.list}>
      {!goods && <Panel style={[ms.row, styles.inventoryHeading]}>
        <MText bold size={10} style={styles.medicineColumn}>Medicine & Company</MText>
        <MText bold size={10} style={styles.batchColumn}>Batch / Expiry</MText>
        <MText bold size={10} style={styles.stockColumn}>Stock</MText>
        <MText bold size={10} style={styles.mrpColumn}>MRP (₹)</MText>
      </Panel>}
      {rows?.map(item => {
        const available = item.stock?.units ?? 0;
        const low = item.stock?.reorder_point != null && available <= item.stock.reorder_point;
        const status = !available ? "Out of Stock" : low ? "Low Stock" : "In Stock";
        const tone = !available ? "red" : low ? "yellow" : "green";
        if (goods) return <Panel key={item.id} style={[ms.row, styles.meatInventoryRow]} onPress={() => onMedicine(item.id)} label={item.name}>
          <ProductIcon product={item} size={43} />
          <View style={ms.fill}><MText bold size={13} lines={2}>{item.name}</MText>
            <MText tone="muted" size={10} lines={2}>
              {(grocery ? [item.manufacturer ?? item.pack_size, categoryLabel(item, location.business)] :
                [categoryLabel(item, location.business), item.dosage_form]).filter(Boolean).join(" · ")}
            </MText>
          </View>
          <View style={styles.meatStock}><Tag tone={tone}>{stockLabel(available, item.stock_unit ?? "unit")}</Tag>
            <MText size={10} tone="muted">{item.batch ? `Sell: ${money(item.batch.price, true)}/${displayUnit(item.stock_unit)}` : "—"}</MText>
          </View>
          <Tag tone={tone} icon={tone === "green" ? "checkmark" : "warning-outline"}>{status}</Tag>
          <Icon name="chevron-forward" color={medical.text} size={14} />
        </Panel>;
        return <Panel key={item.id} style={[ms.row, styles.inventoryRow]} onPress={() => onMedicine(item.id)} label={item.name}>
          <View style={[ms.row, styles.medicineColumn]}>
            <PillIcon size={34} />
            <View style={ms.fill}><MText bold size={11} lines={2}>{item.name}</MText>
              {!!item.manufacturer && <MText tone="muted" size={9} lines={2}>{item.manufacturer}</MText>}</View>
          </View>
          <View style={styles.batchColumn}><MText size={10} lines={1}>{item.batch?.number ?? "—"}</MText>
            <MText size={10} tone="muted">{dateLabel(item.batch?.expiry, monthYear)}</MText></View>
          <View style={[styles.stockColumn, styles.stockCell]}>
            <MText size={13} bold tone={!available ? "red" : low ? "yellow" : "green"}>{number(available)}</MText>
            <Tag tone={tone}>{status}</Tag>
          </View>
          <MText bold size={11} style={styles.mrpColumn}>{item.batch ? money(item.batch.mrp, true) : "—"}</MText>
        </Panel>;
      })}
    </View>
    {products.hasNextPage && <MButton quiet mini label={garage ? "Load more parts" : goods ? "Load more products" : "Load more medicines"} busy={products.isFetchingNextPage} onPress={() => void products.fetchNextPage()} />}
  </MShell>;
}

const emptyBatch = { number: "", expiration: "", quantity: "", purchase: "", mrp: "", retail: "" };
const emptyEdit = { name: "", manufacturer: "", strength: "", dosage_form: "", pack_size: "", barcode: "", shop_category: "",
  goods_category: "", critical_stock: false, vehicle_type: "both" as GarageMode, service_rate: "" };
type Operation = "COUNT_CORRECTION" | "DAMAGED" | "EXPIRED" | "SUPPLIER_RETURN";
const operations: Record<Operation, string> = {
  COUNT_CORRECTION: "Count correction", DAMAGED: "Damaged", EXPIRED: "Expired", SUPPLIER_RETURN: "Supplier return",
};

export function MedicineDetails({ location, id, initialAction, initialBatch, onBack }: {
  location: MedicalLocation; id: string; initialAction?: MedicineAction; initialBatch?: string; onBack: () => void;
}) {
  const goods = isGoods(location.business);
  const grocery = isGrocery(location.business);
  const garage = isGarage(location.business);
  const path = branchPath(location);
  const params = branchParams(location);
  const base = locationKey(location);
  const client = useQueryClient();
  const writeKey = useWriteKey();
  const canManage = has(location, "inventory.manage");
  const canEdit = has(location, "products.create");
  const [mode, setMode] = useState<MedicineAction | "config" | undefined>(initialAction);
  const [selected, setSelected] = useState(initialBatch);
  const [draft, setDraft] = useState(emptyBatch);
  const [identity, setIdentity] = useState(emptyEdit);
  const [delta, setDelta] = useState("");
  const [operation, setOperation] = useState<Operation>(initialAction === "return" ? "SUPPLIER_RETURN" : "COUNT_CORRECTION");
  const [reason, setReason] = useState("");
  const [unitLabel, setUnitLabel] = useState("");
  const [multiplier, setMultiplier] = useState("");
  const [reorder, setReorder] = useState("");
  const [reserved, setReserved] = useState("");
  const [showMovement, setShowMovement] = useState(false);
  const [notice, setNotice] = useState("");
  const product = useQuery({ queryKey: ["medical-medicine", ...base, id], queryFn: async ({ signal }) =>
    (await api<Product[]>(path + "/products" + params + "&medical=true&product_id=" + id, { signal }))[0] ?? null });
  const batchLimit = 35;
  const batches = useInfiniteQuery({
    queryKey: ["medical-batches", ...base, id], initialPageParam: 0,
    queryFn: ({ signal, pageParam }) => api<Batch[]>(path + "/batches" + params + "&product_id=" + id
      + "&limit=" + batchLimit + "&offset=" + pageParam, { signal }),
    getNextPageParam: (last, _, offset) => last.length === batchLimit ? offset + batchLimit : undefined,
  });
  const movements = useQuery({ queryKey: ["medical-movements", ...base, id, showMovement], queryFn: ({ signal }) =>
    api<Movement[]>(path + "/inventory/products/" + id + "/movements" + params + "&limit=" + (showMovement ? 100 : 1), { signal }) });
  const trend = useQuery({ queryKey: ["medical-medicine-sales", ...base, id], enabled: has(location, "sales.view"),
    queryFn: ({ signal }) => api<{ daily: { date: string; units: number }[] }>(path + "/sales-report" + params + "&product_id=" + id, { signal }) });
  const list = batches.data?.pages.flat() ?? [];
  const data = product.data;
  const service = !!data && garage && isService(data);
  const editLabel = garage ? (service ? "Edit Service" : "Edit Part") : grocery ? "Edit Product" : goods ? "Edit Item" : "Edit Medicine";
  const stockUnit = data?.stock_unit ?? (goods ? "unit" : undefined);
  const stockUnitName = displayUnit(stockUnit);
  const stockLabelFor = (value = 0) => stockLabel(value, stockUnit);
  const change = useMutation({
    mutationFn: (action: "batch" | "adjust" | "edit" | "point" | "unit" | "reserve") => {
      if (action === "edit") return api(path + "/products/" + id, {
        method: "PATCH", data: { branch_id: location.branch.id, identity: {
          name: identity.name.trim(), manufacturer: identity.manufacturer || null, strength: identity.strength || null,
          dosage_form: identity.dosage_form || null, pack_size: identity.pack_size || null, barcode: identity.barcode || null,
          ...(goods ? { [categoryField(location.business)]: identity.goods_category || "other", critical_stock: identity.critical_stock } :
            { shop_category: identity.shop_category || null }),
          ...(garage && { vehicle_type: identity.vehicle_type }),
          ...(service && { service_rate: identity.service_rate }),
        } },
      });
      if (action === "point") return api(path + "/inventory/reorder-points", { method: "PUT",
        data: { branch_id: location.branch.id, product_id: id, reorder_point: parseStock(reorder, stockUnit) } });
      if (action === "unit") return api(path + "/products/" + id + "/units" + params, { method: "PUT",
        data: { label: unitLabel.trim(), base_units: Number(multiplier) } });
      const branch_id = location.branch.id;
      if (action === "reserve") return api(path + "/batches/" + selected + "/reservation", { method: "PUT",
        data: { branch_id, reserved_base_units: parseStock(reserved, stockUnit) } });
      if (action === "batch") {
        const input = { branch_id, product_id: id, batch_number: draft.number.trim(), expiry_date: draft.expiration.trim() || null,
          opening_base_units: parseStock(draft.quantity, stockUnit), purchase_price: draft.purchase, mrp: draft.mrp,
          ...(draft.retail ? { retail_price: draft.retail } : {}) };
        return api(path + "/batches", { method: "POST", data: input, idempotency: writeKey.create(input) });
      }
      const quantity = parseStock(delta, stockUnit);
      const input = { branch_id, quantity_delta: operation === "COUNT_CORRECTION" ? quantity : -Math.abs(quantity),
        reason: reason.trim(), operation };
      const adjustment = path + "/batches/" + selected + "/adjustments";
      return api(adjustment, { method: "POST", data: input, idempotency: writeKey.create({ adjustment, ...input }) });
    },
    onSuccess: (_, action) => {
      writeKey.reset();
      setNotice(action === "edit" ? (goods ? "Product details saved." : "Medicine details saved.") :
        action === "unit" || action === "point" ? "Stock settings saved." : action === "reserve" ? "Reservation saved." : "Stock updated.");
      if (action !== "unit" && action !== "point") setMode(undefined);
      setDraft(emptyBatch); setDelta(""); setReason("");
      void refreshMedical(client, location);
    },
  });
  function toggle(action: typeof mode) {
    if (change.isPending) return;
    change.reset(); setNotice("");
    setMode(mode === action ? undefined : action);
    if (action === "edit" && data) setIdentity({
      name: data.name, manufacturer: data.manufacturer ?? "", strength: data.strength ?? "", dosage_form: data.dosage_form ?? "",
      pack_size: data.pack_size ?? "", barcode: data.barcode ?? "", shop_category: data.shop_category ?? "",
      goods_category: data[categoryField(location.business)] ?? "other", critical_stock: !!data.critical_stock,
      vehicle_type: data.vehicle_type ?? "both", service_rate: data.service_rate ?? "",
    });
    if (action === "config") setReorder(data?.stock?.reorder_point != null
      ? String(data.stock.reorder_point / displayUnits(stockUnit)) : "");
  }
  const dates = recentDates(7);
  const points = new Map(trend.data?.daily.map(item => [item.date, item.units]));
  const expiry = ((grocery || garage) && !draft.expiration.trim()) || /^\d{4}-\d{2}-\d{2}$/.test(draft.expiration);
  return <MShell title={garage ? "My Garage" : grocery ? "My Grocery" : goods ? location.business.name : "Medicine Details"} branded={goods} onBack={onBack} headerAction={<View style={ms.row}>
    {canEdit && <IconButton name="create-outline" label={editLabel} onPress={() => toggle("edit")} />}
    {canManage && !service && <IconButton name="ellipsis-vertical" label="Stock settings" onPress={() => toggle("config")} />}
  </View>}>
    {goods && <View style={ms.between}><View style={ms.fill}><MText bold size={24}>{garage ? (service ? "Service Details" : "Part Details") : "Product Details"}</MText>
      <MText size={12} tone="muted">{garage ? (service ? "Manage the service and its labour rate" : "Selling price, reservations & batch stock") :
        "View and manage product information"}</MText></View>{!garage && <ProductIcon product={data ?? undefined} size={82} />}</View>}
    <MStatus error={product.error || batches.error || movements.error || change.error || trend.error}
      loading={product.isLoading || batches.isLoading} empty={product.data === null && (goods ? "Product not found." : "Medicine not found.")} />
    {!!notice && <MText size={12} tone="green">{notice}</MText>}
    {data && <>
      <Panel tone="green" style={[ms.row, styles.detailsHero]}>
        {data.image ? <Image source={{ uri: data.image }} style={styles.productImage} resizeMode="contain" /> : <ProductIcon product={data} size={52} />}
        <View style={ms.fill}>
          <View style={ms.between}><MText bold size={16} style={ms.fill}>{data.name}</MText><Tag icon="checkmark">Active</Tag></View>
          {!!(goods && !grocery ? data.dosage_form : data.manufacturer) &&
            <MText size={11}>{goods && !grocery ? data.dosage_form : data.manufacturer}</MText>}
          <View style={[ms.row, styles.detailFacts]}>
            <View style={ms.fill}><MText size={9} tone="muted">{goods ? "Category" : "Type"}</MText><MText bold size={10}>{goods ?
              categoryLabel(data, location.business) : data.dosage_form || "—"}</MText></View>
            <View style={ms.fill}><MText size={9} tone="muted">{goods ? "Unit" : "Pack Size"}</MText><MText bold size={10}>
              {goods ? stockUnitName + (grocery && data.pack_size ? ` (${data.pack_size})` : "") : data.pack_size || "—"}</MText></View>
            <View style={ms.fill}><MText size={9} tone="muted">{service ? "Labour Rate" : goods ? "Selling Price" : "Total Stock"}</MText><MText bold size={11} tone="green">
              {service ? money(data.service_rate ?? undefined, true) : goods ? data.batch ? money(data.batch.price, true) : "—" : number(data.stock?.units) + " Units"}</MText></View>
          </View>
        </View>
      </Panel>
      {goods && !service && <View style={ms.row}>{[
        ["Total Stock", (data.stock?.units ?? 0) + (data.stock?.reserved ?? 0), "cube-outline"],
        ["Reserved", data.stock?.reserved ?? 0, "lock-closed-outline"], ["Available", data.stock?.units ?? 0, "checkmark-circle-outline"],
      ].map(([label, value, icon]) => <Panel key={label} tone={label === "Reserved" ? "card" : "green"} style={[ms.fill, ms.row]}>
        <Icon name={icon as IconName} size={15} color={label === "Reserved" ? "#67DDF5" : medical.green} />
        <View style={ms.fill}><MText size={10}>{label}</MText><MText bold size={11}>{stockLabelFor(Number(value))}</MText></View>
      </Panel>)}</View>}
      {!service && <View style={ms.list}>
        <Section title="Batch-wise Stock" detail={`(${list.length}${batches.hasNextPage ? "+" : ""} Batches)`} />
        {!list.length && !batches.isLoading && <MText tone="muted" size={12}>{goods ? "No batches recorded for this product." : "No batches recorded for this medicine."}</MText>}
        {list.map(batch => <Panel key={batch.id} style={[ms.row, styles.batchCard]}>
          <Glyph name="cube-outline" size={30} tone="muted" />
          <View style={ms.fill}>
            <View style={ms.between}><MText size={11} lines={1} style={ms.fill}>Batch No. <MText bold size={11}>{batch.batch_number}</MText></MText>
              <MText size={10}>{goods && !grocery && !garage ? "Freshness " : "Expiry "}<MText bold size={10}>{dateLabel(batch.expiry_date, goods ? undefined : monthYear)}</MText></MText></View>
            <View style={[ms.between, styles.batchAmounts]}>
              <Tag tone={batch.expiry_date && batch.expiry_date < indiaDay() ? "red" : "green"}>{goods ? stockLabelFor(batch.base_units) : "Units: " + number(batch.base_units)}</Tag>
              <MText size={10}>Purchase: <MText bold size={10}>{money(batch.purchase_price, true)}{goods ? "/" + stockUnitName : ""}</MText></MText>
              {goods ? !!batch.reserved_base_units && <MText size={10}>Reserved: {stockLabelFor(batch.reserved_base_units)}</MText> :
                <MText size={10}>MRP: <MText bold size={10}>{money(batch.mrp, true)}</MText></MText>}
            </View>
          </View>
          {canManage && <IconButton name="ellipsis-vertical" label={"Adjust batch " + batch.batch_number} onPress={() => {
            setSelected(batch.id); setOperation("COUNT_CORRECTION"); setMode("adjust"); change.reset();
          }} />}
          {canManage && goods && <IconButton name="lock-closed-outline" label={"Reserve batch " + batch.batch_number} onPress={() => {
            setSelected(batch.id); setReserved(String((batch.reserved_base_units ?? 0) / displayUnits(stockUnit))); toggle("reserve");
          }} />}
        </Panel>)}
        {batches.hasNextPage && <MButton quiet mini label="Load more batches" busy={batches.isFetchingNextPage} onPress={() => void batches.fetchNextPage()} />}
      </View>}
      {(canEdit || (canManage && !service)) && <><Section title="Quick Actions" /><View style={ms.row}>
        {canEdit && <MButton quiet mini label={editLabel} icon="pencil-outline" style={ms.fill} onPress={() => toggle("edit")} />}
        {canManage && !service && <><MButton mini label="Add Batch" icon="add" style={ms.fill} onPress={() => toggle("batch")} />
          <MButton quiet mini label="Adjust Stock" icon="swap-vertical-outline" style={ms.fill} disabled={!list.length}
            onPress={() => { setSelected(selected ?? list[0]?.id); setOperation("COUNT_CORRECTION"); toggle("adjust"); }} /></>}
      </View></>}
      {mode === "batch" && canManage && !service && <Panel>
        <Section title="Add Batch" />
        {([
          ["number", "Batch number"], ["expiration", grocery || garage ? "Expiry (YYYY-MM-DD, optional)" : goods ? "Freshness date (YYYY-MM-DD)" : "Expiry (YYYY-MM-DD)"],
          ["quantity", goods ? `Opening quantity (${stockUnitName})` : "Opening units"],
          ["purchase", goods ? `Purchase cost per ${stockUnitName} (₹)` : "Purchase cost per unit (₹)"],
          ["mrp", goods ? `Selling price per ${stockUnitName} (₹)` : "MRP per unit (₹)"], ["retail", "Selling price per unit (optional, ₹)"],
        ] as const).map(([key, label]) => <MField key={key} label={label} value={draft[key]}
          onChangeText={value => setDraft(current => ({ ...current, [key]: value }))} keyboardType={key === "number" || key === "expiration" ? "default" : "decimal-pad"} />)}
        <MButton label="Save Batch" icon="checkmark-circle" busy={change.isPending} disabled={!draft.number.trim() || !expiry ||
          !(parseStock(draft.quantity, stockUnit) >= 0) || !draft.purchase || !draft.mrp} onPress={() => change.mutate("batch")} />
      </Panel>}
      {(mode === "adjust" || mode === "return") && canManage && !service && <Panel>
        <Section title={mode === "return" ? "Mark Supplier Return" : "Adjust Stock"} />
        <Chips>{list.map(batch => <Chip key={batch.id} active={selected === batch.id} label={batch.batch_number} onPress={() => setSelected(batch.id)} />)}</Chips>
        {mode === "adjust" && <Chips>{(Object.keys(operations) as Operation[]).map(key => <Chip key={key} label={operations[key]}
          active={operation === key} onPress={() => setOperation(key)} />)}</Chips>}
        <MField label={(operation === "COUNT_CORRECTION" ? "Quantity to add or remove (−)" : "Quantity to remove") + (goods ? ` in ${stockUnitName}` : "")}
          value={delta} onChangeText={setDelta} keyboardType="numbers-and-punctuation" />
        <MField label="Reason" value={reason} onChangeText={setReason} maxLength={300} />
        <MButton label={mode === "return" ? "Record Return" : "Save Adjustment"} icon="checkmark-circle" busy={change.isPending}
          disabled={!selected || !parseStock(delta, stockUnit) || reason.trim().length < 4} onPress={() => change.mutate("adjust")} />
      </Panel>}
      {mode === "edit" && canEdit && <Panel>
        <Section title={editLabel} />
        {(garage ? ([
          ["name", service ? "Service name" : "Part name"], ["dosage_form", "Description"], ["barcode", "Barcode"],
        ] as const) : grocery ? ([
          ["name", "Product name"], ["manufacturer", "Brand / company"], ["dosage_form", "Variant"], ["pack_size", "Pack size"], ["barcode", "Barcode"],
        ] as const) : goods ? ([
          ["name", "Product name"], ["dosage_form", "Cut / description"], ["barcode", "Barcode"],
        ] as const) : ([
          ["name", "Medicine name"], ["manufacturer", "Company"], ["strength", "Strength"], ["dosage_form", "Type"],
          ["pack_size", "Pack size"], ["barcode", "Barcode"],
        ] as const)).map(([key, label]) => <MField key={key} label={label} value={identity[key]}
          onChangeText={value => setIdentity(current => ({ ...current, [key]: value }))} />)}
        {!service && <><MText size={11}>{garage ? "Part category" : "Shop category"}</MText>
        <Chips>{(goods ? goodsCategories(location.business) : shopCategories).filter(([key]) => key !== "services").map(([key, label]) => <Chip key={key} label={label}
          active={identity[goods ? "goods_category" : "shop_category"] === key}
          onPress={() => setIdentity(current => ({ ...current, [goods ? "goods_category" : "shop_category"]: key }))} />)}</Chips></>}
        {garage && <><MText size={11}>Vehicle compatibility</MText><Chips>
          {([["bike", "Bike"], ["car", "Car"], ["both", "Both"]] as const).map(([key, label]) => <Chip key={key} label={label}
            active={identity.vehicle_type === key} onPress={() => setIdentity(current => ({ ...current, vehicle_type: key }))} />)}
        </Chips>{service && <MField label="Labour rate (₹)" value={identity.service_rate} keyboardType="decimal-pad"
          onChangeText={value => setIdentity(current => ({ ...current, service_rate: value }))} />}</>}
        {goods && !grocery && !garage && <View style={ms.between}><MText>Mark as a critical item</MText><Switch accessibilityLabel="Critical item"
          value={identity.critical_stock} onValueChange={value => setIdentity(current => ({ ...current, critical_stock: value }))} /></View>}
        <MButton label={garage ? (service ? "Save Service" : "Save Part") : goods ? "Save Product" : "Save Medicine"} icon="checkmark-circle"
          busy={change.isPending} disabled={identity.name.trim().length < 2 || (service && (!/^\d{1,10}(\.\d{1,2})?$/.test(identity.service_rate) || Number(identity.service_rate) <= 0))}
          onPress={() => change.mutate("edit")} />
      </Panel>}
      {mode === "config" && canManage && !service && <Panel>
        <Section title="Stock Settings" />
        <MField label={goods ? `Reorder point (${stockUnitName})` : "Reorder point (base units)"} value={reorder} onChangeText={setReorder} keyboardType="decimal-pad" />
        <MButton quiet mini label="Save reorder point" busy={change.isPending} disabled={!(parseStock(reorder, stockUnit) >= 0)} onPress={() => change.mutate("point")} />
        {!goods && <><View style={ms.row}><View style={ms.fill}><MField label="Unit label" value={unitLabel} onChangeText={setUnitLabel} /></View>
          <View style={ms.fill}><MField label="Base units per pack" value={multiplier} onChangeText={setMultiplier} keyboardType="number-pad" /></View></View>
        <MButton quiet mini label="Save unit" busy={change.isPending} disabled={!unitLabel.trim() || !/^[1-9]\d*$/.test(multiplier)} onPress={() => change.mutate("unit")} /></>}
      </Panel>}
      {goods && mode === "reserve" && canManage && !service && <Panel>
        <Section title="Reserve Batch" detail={list.find(batch => batch.id === selected)?.batch_number} />
        <MField label={`Reserved quantity (${stockUnitName})`} value={reserved} onChangeText={setReserved} keyboardType="decimal-pad" />
        <MButton label="Save Reservation" icon="lock-closed-outline" disabled={!selected || !(parseStock(reserved, stockUnit) >= 0)}
          busy={change.isPending} onPress={() => change.mutate("reserve")} />
      </Panel>}
      {has(location, "sales.view") && <Panel>
        <View style={ms.between}><Section title="Sales Trend" detail="(Last 7 Days)" />
          <MText bold tone="green" size={10}>Total Sold: {stockLabelFor([...points.values()].reduce((a, b) => a + b, 0))}{goods ? "" : " Units"}</MText></View>
        <Bars line currency={false} labels={dates.map(date => dateLabel(date, { weekday: "short" }))}
          values={dates.map(date => (points.get(date) ?? 0) / displayUnits(stockUnit))} />
      </Panel>}
      {!service && <Panel>
        <Section title="Recent Movement" action={showMovement ? "Show Less" : "View All"} onPress={() => setShowMovement(!showMovement)} />
        {movements.data?.length === 0 && <MText size={11} tone="muted">No stock movement yet.</MText>}
        {movements.data?.map(item => <Panel key={item.id} style={[ms.row, styles.movement]}>
          <Glyph name={item.delta < 0 ? "arrow-down" : "arrow-up"} size={24} />
          <View style={ms.fill}><MText bold size={11}>{item.kind.toLowerCase().replace(/_/g, " ").replace(/^./, char => char.toUpperCase())}</MText>
            {showMovement && <MText size={10} tone="muted">{[item.batch_number, item.reason].filter(Boolean).join(" · ")}</MText>}</View>
          <MText bold size={11}>{item.delta < 0 ? "−" : "+"}{stockLabelFor(Math.abs(item.delta))}{goods ? "" : " Units"}</MText>
          <MText size={10} tone="muted">{showMovement ? dateLabel(item.created_at, { month: "short", day: "numeric" }) + ", " : ""}{timeLabel(item.created_at)}</MText>
        </Panel>)}
      </Panel>}
    </>}
  </MShell>;
}

type LowStock = { product_id: string; name: string; available: number; reorder_point: number };

export function MedicalAlerts({ location, initialFilter = "expiring", onBack, onMedicine, onReorder }: {
  location: MedicalLocation; initialFilter?: AlertFilter; onBack: () => void;
  onMedicine: (id: string, action?: MedicineAction, batch?: string) => void; onReorder: (product: { id: string; name: string }) => void;
}) {
  const [filter, setFilter] = useState<AlertFilter>(initialFilter);
  const summary = useStockSummary(location);
  const path = branchPath(location);
  const params = branchParams(location);
  const size = 30;
  const lookup = useInfiniteQuery({
    queryKey: ["medical-alerts", ...locationKey(location), filter], initialPageParam: 0,
    queryFn: async ({ signal, pageParam }) => {
      const paging = "&limit=" + size + "&offset=" + pageParam;
      if (filter === "low") return (await api<LowStock[]>(path + "/inventory/stock-alerts" + params + paging, { signal }))
        .map(row => ({ key: row.product_id, id: row.product_id, name: row.name, stock: row.available, reorder: row.reorder_point,
          batch: undefined, expiration: null }));
      return (await api<Batch[]>(path + "/batches" + params + "&filter=" + filter + "&days=30" + paging, { signal }))
        .map(row => ({ key: row.id, id: row.product_id, name: row.name, stock: row.base_units, reorder: undefined,
          batch: row.batch_number, expiration: row.expiry_date }));
    },
    getNextPageParam: (last, _, offset) => last.length === size ? offset + size : undefined,
  });
  const counts = summary.data;
  const entries = lookup.data?.pages.flat();
  const alerts: { key: AlertFilter; name: string; value?: number; icon: IconName; tone: "green" | "yellow" | "red" }[] = [
    { key: "expiring", name: "Expiring Soon", value: counts?.expiring, icon: "calendar-outline", tone: "green" },
    { key: "low", name: "Low Stock", value: counts?.low, icon: "warning-outline", tone: "yellow" },
    { key: "expired", name: "Expired", value: counts?.expired, icon: "close-circle", tone: "red" },
  ];
  const canPurchase = has(location, "purchases.create");
  const canReturn = has(location, "inventory.manage");
  return <MShell branded title="My Medical" onBack={onBack} footer={filter === "expiring" && !!counts?.expiring &&
    <Panel tone="green" style={ms.row}><Icon name="information-circle-outline" color={medical.mint} size={18} />
      <MText size={12}>Review {number(counts.expiring)} batches expiring within 30 days.</MText></Panel>}>
    <View style={ms.between}><View style={ms.fill}><MText bold size={24}>Alerts</MText>
      <MText size={12} tone="muted">Expiry, low stock & critical items</MText></View><HeaderArt kind="alerts" /></View>
    <View style={ms.row}>{alerts.map(alert => <Panel key={alert.key} onPress={() => setFilter(alert.key)} label={alert.name}
      tone={alert.tone === "yellow" ? "warning" : alert.tone === "red" ? "danger" : "green"} style={[ms.fill, ms.row, styles.alertMetric]}>
      <Icon name={alert.icon} size={20} color={medical[alert.tone]} />
      <View style={ms.fill}><MText size={17} bold tone={alert.tone === "yellow" ? "yellow" : "text"}>{number(alert.value)}</MText>
        <MText size={9} lines={2}>{alert.name}</MText></View>
    </Panel>)}</View>
    <Chips>{alerts.map(alert => <Chip key={alert.key} active={alert.key === filter}
      label={alert.name + ` (${number(alert.value)})`} onPress={() => setFilter(alert.key)} />)}</Chips>
    <MStatus error={lookup.error || summary.error} loading={lookup.isLoading} empty={entries?.length === 0 && "No alerts in this category."} />
    <View style={ms.list}>{entries?.map(row => {
      const daysLeft = row.expiration ? Math.round((Date.parse(row.expiration) - Date.parse(indiaDay())) / 86_400_000) : null;
      const tint = filter === "expired" || (daysLeft != null && daysLeft <= 7) ? "red" : daysLeft != null && daysLeft > 15 ? "green" : "yellow";
      return <Panel key={row.key} style={[ms.row, styles.alertRow, { borderLeftColor: medical[tint] }]}>
        <PillIcon size={29} />
        <Pressable accessibilityRole="button" accessibilityLabel={"View " + row.name} style={ms.fill}
          onPress={() => onMedicine(row.id)}><MText bold size={11} lines={2}>{row.name}</MText>
          <MText size={10} tone="muted" lines={1}>{row.batch ? "Batch: " + row.batch : `Reorder point: ${number(row.reorder)}`}</MText>
        </Pressable>
        <View style={styles.alertStock}>
          <Tag tone={tint}>{daysLeft !== null ? daysLeft < 0 ? "Expired" : daysLeft === 0 ? "Today" : daysLeft + " days" : "Low Stock"}</Tag>
          <MText size={10} tone="muted">Stock: {number(row.stock)}</MText>
        </View>
        {filter === "expired" && canReturn ? <MButton quiet mini icon="return-up-back-outline" label="Mark Return" style={styles.alertButton}
          onPress={() => onMedicine(row.id, "return", row.key)} />
          : canPurchase ? <MButton quiet mini icon="cart-outline" label="Reorder" style={styles.alertButton}
            onPress={() => onReorder({ id: row.id, name: row.name })} />
            : <MButton quiet mini label="View Batch" style={styles.alertButton} onPress={() => onMedicine(row.id)} />}
      </Panel>;
    })}</View>
    {lookup.hasNextPage && <MButton quiet mini label="Load more alerts" busy={lookup.isFetchingNextPage} onPress={() => void lookup.fetchNextPage()} />}
  </MShell>;
}

const styles = StyleSheet.create({
  mainAction: { flex: 1.25 },
  inventoryHeading: { padding: 7, gap: 5, minHeight: 36 },
  inventoryRow: { padding: 7, gap: 5, minHeight: 61 },
  meatInventoryRow: { padding: 7, gap: 7, minHeight: 52 },
  meatStock: { gap: 2, minWidth: 78 },
  medicineColumn: { flex: 2, minWidth: 0, gap: 6 },
  batchColumn: { flex: .9, minWidth: 0 },
  stockColumn: { flex: 1, minWidth: 0 },
  stockCell: { alignItems: "flex-start", gap: 1 },
  mrpColumn: { flex: .82, textAlign: "right", minWidth: 43 },
  detailsHero: { minHeight: 83 },
  detailFacts: { marginTop: 5 },
  productImage: { width: 52, height: 52, borderRadius: 11, backgroundColor: medical.card },
  batchCard: { padding: 6, minHeight: 50, gap: 5 },
  batchAmounts: { marginTop: 3, gap: 5, flexWrap: "wrap" },
  movement: { padding: 5, minHeight: 34 },
  alertMetric: { minHeight: 55, paddingHorizontal: 7, gap: 5 },
  alertRow: { borderLeftWidth: 3, padding: 7, minHeight: 50, gap: 5 },
  alertStock: { alignItems: "flex-start", gap: 2 },
  alertButton: { borderColor: "#24B980", paddingHorizontal: 5 },
});
