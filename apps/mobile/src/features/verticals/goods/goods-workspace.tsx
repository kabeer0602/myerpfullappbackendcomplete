import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { api } from "../../../core/api";
import {
  branchPath, categoryField, goodsCategories, has, isGarage, isGrocery, refreshMedical, stockLabel, unitLabel, useStockSummary, useWriteKey,
  type GarageMode, type MedicalLocation, type Product, type StockUnit,
} from "../retail/medical-data";
import type { AlertFilter } from "../retail/medical-inventory";
import { useBarcode, useMedicalProducts } from "../retail/medical-sales";
import {
  Chip, Chips, Glyph, HeaderArt, IconButton, indiaDay, MButton, MField, MShell, ms, MStatus, MText,
  number, Panel, ProductIcon, Section, Tag, useRetailPalette,
} from "../retail/medical-ui";
import type { PurchaseProduct } from "../../businesses/purchase-model";
import { Icon, type IconName } from "../../../components/ui";

const groceryUnits = [
  ["pack", "Packs"], ["bag", "Bags"], ["bottle", "Bottles"], ["pouch", "Pouches"], ["box", "Boxes"],
  ["pcs", "Pieces"], ["kg", "Kilograms"], ["l", "Litres"], ["tray", "Trays"],
] as const;
const meatUnits = [["kg", "Kilograms"], ["pcs", "Pieces"], ["tray", "Trays"]] as const;
const garageUnits = [["pcs", "Pieces"], ["set", "Sets"], ["bottle", "Bottles"], ["pack", "Packs"], ["box", "Boxes"], ["l", "Litres"]] as const;

export function StockProduct({ location, onBack, onSaved, scan, garageService = false }: {
  location: MedicalLocation; onBack: () => void; onSaved: (id: string) => void; scan?: boolean; garageService?: boolean;
}) {
  const grocery = isGrocery(location.business);
  const garage = isGarage(location.business);
  const categories = goodsCategories(location.business).filter(([value]) => !garage || (value === "services") === garageService);
  const field = categoryField(location.business);
  const [name, setName] = useState("");
  const [cut, setCut] = useState("");
  const [code, setCode] = useState("");
  const [category, setCategory] = useState<string>(() => categories[0][0]);
  const [packSize, setPackSize] = useState("");
  const [brand, setBrand] = useState("");
  const [rate, setRate] = useState("");
  const [vehicleType, setVehicleType] = useState<GarageMode>(location.workshopVehicle ?? "both");
  const [unit, setUnit] = useState<Exclude<StockUnit, "unit">>();
  const [critical, setCritical] = useState(false);
  const barcode = useBarcode();
  const started = useRef(false);
  const palette = useRetailPalette();
  const client = useQueryClient();
  const key = useWriteKey();
  const selectedUnit = unit ?? (garage ? "pcs" : grocery ? "pack" : category === "eggs" ? "tray" : "kg");
  useEffect(() => {
    if (scan && !started.current && has(location, "products.create")) {
      started.current = true;
      void barcode.scan(setCode);
    }
  }, [barcode, scan, location]);
  const save = useMutation({
    mutationFn: () => {
      const data = { branch_id: location.branch.id, private: true, identity: {
        name: name.trim(), dosage_form: cut.trim() || null, barcode: code.trim() || null,
        [field]: category, critical_stock: critical,
        ...(garageService ? { service_rate: rate } : { stock_unit: selectedUnit }),
        ...(garage && { vehicle_type: vehicleType }),
        ...((grocery || garage) && { pack_size: packSize.trim() || null, manufacturer: brand.trim() || null }),
      } };
      return api<Product>(branchPath(location) + "/products", { method: "POST", data, idempotency: key.create(data) });
    },
    onSuccess: product => {
      void refreshMedical(client, location);
      onSaved(product.id);
    },
  });
  const canAdd = has(location, "products.create");
  const title = scan ? "Scan & Add" : garageService ? "Add Service" : garage ? "Add Part" : "Add Product";
  return <MShell title={title} subtitle={garageService ? "Set the labour rate and vehicle compatibility" : "Set up the item, category and stock unit"} onBack={onBack}
    headerAction={canAdd && !garageService && <IconButton name="scan-outline" label="Scan barcode" highlight color={palette.green}
      onPress={() => void barcode.scan(setCode)} />}
    footer={canAdd && <MButton label={garageService ? "Save Service" : garage ? "Save Part" : "Save Product"} icon="checkmark-circle" busy={save.isPending}
      disabled={name.trim().length < 2 || (!!code && !/^\d{8,14}$/.test(code.trim())) || (garageService && !/^\d{1,10}(?:\.\d{1,2})?$/.test(rate))}
      onPress={() => save.mutate()} />}>
    <MStatus error={save.error} empty={!canAdd && "Your role cannot add products at this branch."} />
    {canAdd && <>
      {barcode.field(setCode)}
      <Panel style={ms.row} tone="green">
        <ProductIcon product={{ name, [field]: category }} size={57} />
        <View style={ms.fill}><MText bold size={15}>{name.trim() || "New Stock Item"}</MText>
          <MText size={11} tone="muted">{categories.find(([value]) => value === category)?.[1]} · {garageService ? "job" : unitLabel(selectedUnit)}</MText></View>
      </Panel>
      <Panel>
        <MField label={garageService ? "Service name" : garage ? "Part name" : "Product name"} value={name} onChangeText={setName} maxLength={160} />
        {(grocery || (garage && !garageService)) && <MField label="Brand / company (optional)" value={brand} onChangeText={setBrand} maxLength={120} />}
        <MField label={garage ? "Description (optional)" : grocery ? "Variant (optional)" : "Cut or description (optional)"}
          value={cut} onChangeText={setCut} maxLength={80}
          placeholder={garage ? (garageService ? "Inspection, fitting or labour" : "Model, size or grade") : grocery ? "Whole wheat, toned, masala" : "Boneless, curry cut, farm fresh"} />
        {grocery && <MField label="Pack size (optional)" value={packSize} onChangeText={setPackSize} maxLength={80} placeholder="10 kg, 1 L, 250 g" />}
        {!garageService && <MField label="Barcode (optional)" value={code} onChangeText={setCode} maxLength={14} keyboardType="number-pad" />}
        {garage && <><Section title="Vehicle Compatibility" />
          <Chips>{([["bike", "Bike"], ["car", "Car"], ["both", "Both"]] as const).map(([value, label]) =>
            <Chip key={value} label={label} active={vehicleType === value} onPress={() => setVehicleType(value)} />)}</Chips></>}
        {garageService ? <MField label="Service rate (₹)" keyboardType="decimal-pad" value={rate} onChangeText={setRate} /> : <>
        <Section title="Category" />
        <View style={ms.wrap}>{categories.map(([value, label]) => <Chip key={value} label={label} active={category === value}
          onPress={() => setCategory(value)} />)}</View>
        <Section title="Stock Unit" />
        <View style={ms.wrap}>{(garage ? garageUnits : grocery ? groceryUnits : meatUnits).map(([value, label]) =>
          <Chip key={value} label={label} active={selectedUnit === value} onPress={() => setUnit(value)} />)}</View></>}
        {!grocery && !garage && <View style={ms.between}><MText>Mark as a critical item</MText>
          <Switch accessibilityLabel="Critical item" value={critical} onValueChange={setCritical} trackColor={{ true: palette.green }} /></View>}
      </Panel>
    </>}
  </MShell>;
}

type StockFilter = Exclude<AlertFilter, "expired">;
const alertTabs: { id: StockFilter; label: string; icon: IconName; tone: "green" | "yellow" | "red" }[] = [
  { id: "urgent", label: "Urgent Reorder", icon: "cart-outline", tone: "red" },
  { id: "expiring", label: "Freshness", icon: "calendar-outline", tone: "red" },
  { id: "low", label: "Low Stock", icon: "warning-outline", tone: "yellow" },
  { id: "out", label: "Out of Stock", icon: "close-circle", tone: "red" },
  { id: "critical", label: "Critical Items", icon: "flame-outline", tone: "red" },
];

export function StockAlerts({ location, initialFilter, onBack, onProduct, onReorder }: {
  location: MedicalLocation; initialFilter?: AlertFilter; onBack: () => void;
  onProduct: (id: string) => void; onReorder: (product: PurchaseProduct) => void;
}) {
  const grocery = isGrocery(location.business);
  const palette = useRetailPalette();
  const [filter, setFilter] = useState<StockFilter>(initialFilter && initialFilter !== "expired" ? initialFilter : "urgent");
  const summary = useStockSummary(location);
  const entries = useMedicalProducts(location, "", filter);
  const rows = entries.data?.pages.flat();
  const counts = {
    urgent: summary.data?.urgent, expiring: summary.data?.expiring_products, low: summary.data?.low_in_stock,
    out: summary.data?.out, critical: summary.data?.critical,
  };
  const canReorder = has(location, "purchases.create");
  const tabs = grocery ? alertTabs.filter(tab => tab.id !== "critical").map(tab => ({
    ...tab, label: tab.id === "urgent" ? "Urgent Items" : tab.id === "expiring" ? "Expiring Soon" : tab.label,
  })) : alertTabs;
  return <MShell title={grocery ? "My Grocery" : location.business.name} branded onBack={onBack} footer={!!counts.urgent && <Panel tone="green" style={ms.row}>
    <Icon name="information-circle-outline" color={palette.mint} size={18} />
    <MText size={11} style={ms.fill}>{grocery ? `Review ${number(counts.urgent)} urgent items for reorder and availability.` :
      `${number(counts.urgent)} items need reorder or attention.`}</MText>
  </Panel>}>
    <View style={ms.between}>
      <View style={ms.fill}><MText bold size={24}>Alerts</MText>
        <MText tone="muted" size={12}>{grocery ? "Expiry, stock & availability" : "Freshness, stock & critical item alerts"}</MText></View>
      <HeaderArt kind="alerts" />
    </View>
    <View style={ms.row}>{tabs.slice(1).map(tab => <Panel key={tab.id} label={tab.label} onPress={() => setFilter(tab.id)}
      tone={tab.id === "expiring" || tab.id === "critical" ? "green" : grocery && tab.id === "out" ? "danger" : "card"} style={[ms.fill, styles.alertMetric]}>
      <View style={ms.row}><Icon name={tab.icon} size={16} color={tab.tone === "yellow" ? palette.yellow : tab.id === "expiring" ? palette.green : palette.red} />
        <MText bold size={15} tone={tab.tone === "yellow" ? "yellow" : "text"}>{number(counts[tab.id])}</MText></View>
      <MText size={9} lines={2}>{tab.label}</MText>
    </Panel>)}</View>
    <Chips>{tabs.map(tab => <Chip key={tab.id} label={`${tab.label} (${number(counts[tab.id])})`}
      active={tab.id === filter} onPress={() => setFilter(tab.id)} />)}</Chips>
    <MStatus error={entries.error || summary.error} loading={entries.isLoading} empty={rows?.length === 0 && "No items match this alert."} />
    <View style={ms.list}>{rows?.map(product => {
      const available = product.stock?.units ?? 0;
      const remaining = product.stock?.next_expiry
        ? Math.round((Date.parse(product.stock.next_expiry) - Date.parse(indiaDay())) / 86_400_000) : null;
      const low = product.stock?.reorder_point != null && available <= product.stock.reorder_point;
      const status = filter === "critical" ? "Critical Item" : !available ? "Out of Stock" :
        remaining != null && remaining <= (grocery ? 30 : 3) && filter !== "low" ? (remaining === 0 ? (grocery ? "Expires today" : "Freshness: today") :
          grocery ? `${remaining} ${remaining === 1 ? "day" : "days"}` : `Freshness: ${remaining}d`) :
          low ? "Low Stock" : "Critical Item";
      const warning = status === "Low Stock" || (grocery && remaining != null && remaining > 2 && remaining <= 30 && available > 0);
      return <Panel key={product.id} style={[ms.row, styles.alertRow, { borderLeftColor: warning ? palette.yellow : palette.red }]}>
        <ProductIcon product={product} size={36} />
        <Pressable accessibilityRole="button" accessibilityLabel={"View " + product.name} style={ms.fill} onPress={() => onProduct(product.id)}>
          <MText bold size={12} lines={2}>{product.name}</MText>
          {!!product.batch?.number && <MText tone="muted" size={10} lines={1}>Batch: {product.batch.number}</MText>}
        </Pressable>
        <View style={styles.alertStatus}><Tag tone={warning ? "yellow" : "red"}>{status}</Tag>
          <MText size={10} tone="muted">Stock: {stockLabel(available, product.stock_unit ?? "unit")}</MText></View>
        <MButton quiet mini icon={canReorder ? "cart-outline" : undefined} label={canReorder ? "Reorder" : "View"}
          onPress={() => canReorder ? onReorder(product) : onProduct(product.id)} />
      </Panel>;
    })}</View>
    {entries.hasNextPage && <MButton label="Load more alerts" quiet mini busy={entries.isFetchingNextPage} onPress={() => void entries.fetchNextPage()} />}
  </MShell>;
}

const styles = StyleSheet.create({
  alertMetric: { paddingHorizontal: 7, minHeight: 56, gap: 3 },
  alertRow: { borderLeftWidth: 3, padding: 6, minHeight: 53, gap: 6 },
  alertStatus: { gap: 2, minWidth: 72 },
});
