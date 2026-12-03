import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireOptionalNativeModule } from "expo";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, Share, StyleSheet, TextInput, View } from "react-native";
import { api, ApiError } from "../../../core/api";
import {
  availableQuantity, branchParams, branchPath, categoryLabel, displayUnits, goodsCategories, has, isGarage, isGoods, isGrocery, isMeat, isService,
  locationKey, parseStock, payments, paymentLabel, refreshMedical, setCart, shopCategories, stockLabel, unitLabel as displayUnit,
  useCart, useMedicalSync, useSettings, useWriteKey, vehicleParams,
  type Bill, type BillItem, type MedicalLocation, type MedicalSettings, type Payment, type Product, type Quote, type StockUnit, type Vehicle,
} from "./medical-data";
import {
  Chip, Chips, dateLabel, Glyph, Gradient, IconButton, indiaDay, MButton, medical, MField, money, MShell, ms,
  GoodsArt, MStatus, MText, number, Panel, ProductIcon, Section, Tag, timeLabel, useRetailPalette,
} from "./medical-ui";
import { confirmAction, Icon, type IconName } from "../../../components/ui";
import { useWorkshopJob } from "../garage/workshop-data";

const capture = requireOptionalNativeModule<{
  barcode?: () => Promise<string | null>;
  printReceipt?: (label: string, html: string, size: string) => Promise<void>;
}>("MedicineCapture");
const paymentIcons: Record<Payment, IconName> = { CASH: "cash-outline", UPI: "flash-outline", CARD: "card-outline" };

export function useBarcode() {
  const [manual, setManual] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<unknown>();
  async function scan(onCode: (value: string) => void) {
    setError(undefined);
    if (!capture?.barcode) {
      setManual(true);
      return;
    }
    try {
      const value = await capture.barcode();
      if (value) onCode(value);
    } catch (error) {
      setError(error);
      setManual(true);
    }
  }
  function field(onCode: (value: string) => void) {
    return manual && <Panel>
      <MStatus error={error} />
      <MField label="Enter or scan a barcode" value={code} onChangeText={setCode} maxLength={14} keyboardType="number-pad"
        autoFocus onSubmitEditing={() => submit(onCode)} />
      <MButton mini label="Find barcode" icon="barcode-outline" disabled={!/^\d{8,14}$/.test(code.trim())} onPress={() => submit(onCode)} />
    </Panel>;
  }
  function submit(onCode: (value: string) => void) {
    if (!/^\d{8,14}$/.test(code.trim())) return;
    onCode(code.trim());
    setManual(false);
    setCode("");
  }
  return { scan, field };
}

export function useSearch(value: string, limit = 160) {
  const [term, setTerm] = useState(value.trim().slice(0, limit));
  useEffect(() => {
    const timeout = setTimeout(() => setTerm(value.trim().slice(0, limit)), 200);
    return () => clearTimeout(timeout);
  }, [value, limit]);
  return term;
}

export function useMedicalProducts(location: MedicalLocation, query: string, filter = "all", category = "", includeServices = false) {
  const limit = 25;
  const sync = useMedicalSync(location);
  return useInfiniteQuery({
    queryKey: ["medical-products", ...locationKey(location), query, filter, category, location.workshopVehicle, includeServices],
    initialPageParam: 0,
    enabled: has(location, "products.view"),
    refetchInterval: sync,
    queryFn: ({ signal, pageParam }) => api<Product[]>(branchPath(location) + "/products" + branchParams(location)
      + "&medical=true&limit=" + limit + "&offset=" + pageParam + "&stock_filter=" + filter + "&q=" + encodeURIComponent(query) +
      (category ? "&category=" + category : "") + vehicleParams(location) + (includeServices ? "&include_services=true" : ""), { signal }),
    getNextPageParam: (last, _, offset) => last.length === limit ? offset + limit : undefined,
  });
}

function Stepper({ name, value, max, onChange, disabled = false, measurement }: {
  name: string; value: number; max: number; onChange: (value: number) => void; disabled?: boolean; measurement?: StockUnit;
}) {
  const [draft, setDraft] = useState<string>();
  const palette = useRetailPalette();
  const factor = displayUnits(measurement);
  const measured = factor > 1;
  const step = measured ? factor / 2 : 1;
  const label = measured ? `0.5 ${displayUnit(measurement)} of` : "one";
  function saveWeight() {
    if (draft !== undefined) {
      const next = parseStock(draft, measurement);
      if (Number.isFinite(next)) onChange(Math.max(0, Math.min(max, next)));
      setDraft(undefined);
    }
  }
  return <View style={[ms.row, styles.stepper]}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${label} ${name}`} disabled={!value || disabled}
      onPress={() => onChange(Math.max(0, value - step))} style={({ pressed }) => [styles.step, styles.minus, (!value || pressed || disabled) && styles.inactive]}>
      <Icon name="remove" color={medical.text} size={15} />
    </Pressable>
    {measured ? <TextInput value={draft ?? (value / factor).toLocaleString("en-US", { useGrouping: false, minimumFractionDigits: 1, maximumFractionDigits: 3 })}
      accessibilityLabel={`${measurement === "l" ? "Volume in L" : "Weight in kg"} for ${name}`} style={styles.weightInput} selectTextOnFocus maxLength={7}
      keyboardType="decimal-pad" editable={!disabled} onChangeText={setDraft} onBlur={saveWeight} />
      : <MText bold size={13} style={styles.stepValue}>{value}</MText>}
    <Pressable accessibilityRole="button" accessibilityLabel={`Add ${label} ${name}`} disabled={value >= max || disabled}
      onPress={() => onChange(Math.min(max, value + step))} style={({ pressed }) => [styles.step, styles.plus, (value >= max || pressed || disabled) && styles.inactive]}>
      <Gradient kind="button" /><Icon name="add" color={palette === medical ? medical.ink : medical.text} size={15} />
    </Pressable>
  </View>;
}

export function ShopMode({ location, onBack, onCheckout, onAddService, onServiceDetails }: {
  location: MedicalLocation; onBack: () => void; onCheckout: () => void; onAddService?: () => void; onServiceDetails?: (id: string) => void;
}) {
  const goods = isGoods(location.business);
  const grocery = isGrocery(location.business);
  const garage = isGarage(location.business);
  const palette = useRetailPalette();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [unitPicker, setUnitPicker] = useState<string>();
  const [packUnits, setPackUnits] = useState<Record<string, string>>({});
  const barcode = useBarcode();
  const products = useMedicalProducts(location, useSearch(search), "available", category === "parts" ? "" : category, garage && category !== "parts");
  const job = useWorkshopJob(location);
  const closed = job.data?.status === "COMPLETED" || job.data?.status === "CANCELLED";
  const cart = useCart(location);
  const quantities = new Map(cart.map(item => [item.product.id, item]));
  const total = cart.reduce((value, item) => value + item.quantity * (item.unit?.base_units ?? 1) *
    Number(item.product.service_rate ?? item.product.batch?.price ?? 0) / displayUnits(item.product.stock_unit), 0);
  const applyCode = (code: string) => { setSearch(code); setCategory(""); };
  const matches = products.data?.pages.flat();
  const categories = garage
    ? [["", "All"], ["services", "Services"], ["parts", "Spare Parts"], ...goodsCategories(location.business).filter(([code]) => code !== "services")]
    : [["", "All"], ...(goods ? goodsCategories(location.business) : shopCategories)];
  return <MShell title={garage ? "My Garage" : "Shop Mode"} branded={garage} subtitle={garage ? "Service Mode" : grocery ? "Scan, search & sell grocery items" :
    goods ? "Scan, search & sell meat products" : "Sell medicines & manage billing"} onBack={onBack}
    headerAction={<IconButton name="scan-outline" label="Scan barcode" highlight color={palette.green} onPress={() => void barcode.scan(applyCode)} />}
    footer={<Panel style={ms.row}>
      <Glyph name="cart-outline" size={38} />
      <View style={ms.fill}><MText size={11}>{cart.length} {cart.length === 1 ? "Item" : "Items"}</MText>
        <MText bold size={16}>{money(total, true)}</MText>
      </View>
      <MButton label="View Bill" trailing="arrow-forward" disabled={!cart.length || closed} onPress={onCheckout} />
    </Panel>}>
    {garage && <><MText bold size={23}>Service Mode</MText>
      <MText tone="muted" size={11}>Create repair bills with services & spare parts</MText>
      {!!job.data && <Panel tone="green" style={ms.row}><Glyph name="build-outline" size={30} /><View style={ms.fill}>
        <MText bold size={12}>{job.data.title} · {job.data.job_number}</MText>
        <MText size={10} tone="muted">{job.data.customer} · {job.data.vehicle.number}</MText>
      </View></Panel>}
      {closed && <MStatus error="This service job is closed." />}</>}
    <MField icon="search-outline" placeholder={garage ? "Search service or part (engine oil, brakes…)" : grocery ? "Search product (e.g., Atta, Oil, Sugar)" :
      goods ? "Search product (e.g., Chicken, Mutton, Keema)" : "Search medicine or barcode"} value={search} onChangeText={setSearch} maxLength={160} />
    {barcode.field(applyCode)}
    <Chips>{categories.map(([code, label]) => <Chip key={code} label={label} active={category === code} onPress={() => setCategory(code)} />)}</Chips>
    {garage && onAddService && <MButton quiet mini label="Add Service to Catalogue" icon="build-outline" onPress={onAddService} />}
    <MStatus error={products.error || job.error} loading={products.isLoading} empty={matches?.length === 0 &&
      (goods ? "No sellable products match this search." : "No sellable medicines match this search.")} />
    <View style={ms.list}>{matches?.map(product => {
      const available = product.stock?.units ?? 0;
      const service = garage && isService(product);
      const line = quantities.get(product.id);
      const count = line?.quantity ?? 0;
      const packs = goods ? [] : product.units ?? [];
      const unitLabel = line ? line.unit?.label : packUnits[product.id];
      const unit = packs.find(value => value.label === unitLabel) ?? line?.unit;
      const multiple = unit?.base_units ?? 1;
      const rate = Number(product.service_rate ?? product.batch?.price ?? 0);
      return <Panel key={product.id} style={styles.shopRow}>
        <View style={ms.row}>
          <ProductIcon product={product} size={35} />
          <View style={ms.fill}>
            {service && onServiceDetails && has(location, "products.create") ?
              <Pressable accessibilityRole="button" accessibilityLabel={"Edit service " + product.name} onPress={() => onServiceDetails(product.id)}>
                <MText bold size={12} lines={2}>{product.name}</MText>
              </Pressable> : <MText bold size={12} lines={2}>{product.name}</MText>}
            <MText size={10} tone="muted" lines={1}>{grocery
              ? [displayUnit(product.stock_unit), product.dosage_form ?? categoryLabel(product, location.business)].join(" · ")
              : garage ? product.dosage_form ?? categoryLabel(product, location.business) : goods ? categoryLabel(product, location.business)
              : [product.dosage_form, product.pack_size].filter(Boolean).join(" · ") || "Base unit"}</MText>
            {service ? <MText tone="mint" size={10}>Service / Labour</MText> : <Tag>Stock: {stockLabel(available, product.stock_unit)}</Tag>}
          </View>
          <View style={styles.price}><MText bold size={12}>{money(rate * multiple, true)}</MText>
            <MText size={9} tone="muted">{unit ? `${money(rate, true)} / unit` : "per " + (service ? "job" : displayUnit(product.stock_unit))}</MText></View>
          {garage && count === 0 ? <MButton mini label="Add" accessibilityLabel={"Add " + product.name} icon="add" disabled={closed || !availableQuantity(product)}
            onPress={() => setCart(location, product, 1)} style={styles.garageAdd} />
            : <Stepper name={product.name} value={count} max={availableQuantity(product, unit)} disabled={closed}
              measurement={product.stock_unit} onChange={quantity => setCart(location, product, quantity, unit)} />}
        </View>
        {packs.length > 0 && !count && <MButton quiet mini label={unit ? `Sell by ${unit.label}` : "Choose sale unit"}
          onPress={() => setUnitPicker(unitPicker === product.id ? undefined : product.id)} />}
        {!!count && unit && <MText tone="mint" size={10}>{unit.label} · {number(multiple)} base units</MText>}
        {unitPicker === product.id && !count && <Chips>
          <Chip label="Base unit" active={!unit} onPress={() => {
            setPackUnits(current => ({ ...current, [product.id]: "" })); setUnitPicker(undefined);
          }} />
          {packs.map(pack => <Chip key={pack.label} label={`${pack.label} (${number(pack.base_units)})`} active={unit?.label === pack.label}
            onPress={() => { setPackUnits(current => ({ ...current, [product.id]: pack.label })); setUnitPicker(undefined); }} />)}
        </Chips>}
      </Panel>;
    })}</View>
    {products.hasNextPage && <MButton quiet mini label={goods ? "Load more products" : "Load more medicines"} busy={products.isFetchingNextPage} onPress={() => void products.fetchNextPage()} />}
    <Panel tone="green" style={ms.row}>
      <Icon name="information-circle-outline" size={16} color={palette.mint} />
      <MText size={11} style={ms.fill}>{garage ? "Parts stock updates when the service is billed." : "Stock updates automatically when you make a sale."}</MText>
      <Icon name="checkmark-circle" size={17} color={palette.green} />
    </Panel>
  </MShell>;
}

function Receipt({ items, total, discount, subtotal, settings, fallback, invoice, customer, vehicle }: {
  items: BillItem[]; total: string; discount: string; subtotal: string; settings?: MedicalSettings;
  fallback: MedicalLocation; invoice?: string; customer?: string; vehicle?: Vehicle | null;
}) {
  return <View style={styles.receipt}>
    <View style={[ms.row, styles.receiptHeading]}><Icon name="receipt-outline" color="#18283A" size={16} />
      <MText bold size={11} tone="ink">{invoice ? "Customer Bill" : "Customer Bill (Preview)"}</MText>
      {!!invoice && <MText bold size={10} tone="ink">{invoice}</MText>}
    </View>
    <View style={styles.receiptBody}>
      {!!settings?.receipt_header && <MText size={10} tone="ink" style={styles.center}>{settings.receipt_header}</MText>}
      <MText bold size={17} tone="ink" style={styles.center}>{settings?.name ?? fallback.business.name}</MText>
      <MText size={11} tone="ink" style={styles.center}>{settings?.address ?? fallback.branch.address}</MText>
      {!!settings?.gstin && <MText size={10} tone="ink" style={styles.center}>GSTIN {settings.gstin}</MText>}
      {!!settings?.fssai && <MText size={10} tone="ink" style={styles.center}>FSSAI {settings.fssai}</MText>}
      {!!vehicle && <MText size={10} tone="ink">Vehicle: {[vehicle.number, vehicle.model].filter(Boolean).join(" · ") || vehicle.type}</MText>}
      {!!customer && <MText size={10} tone="ink">Customer: {customer}</MText>}
      <View style={styles.receiptLines}>{items.map((item, index) => <View key={item.product_id + index} style={ms.between}>
        <MText size={10} tone="ink" style={ms.fill}>{item.name}</MText>
        <MText size={10} tone="ink">× {stockLabel(item.quantity, item.stock_unit === "unit" ? undefined : item.stock_unit)}</MText>
        <MText size={10} tone="ink" style={styles.receiptAmount}>{money(item.amount, true)}</MText>
      </View>)}</View>
      {Number(discount) > 0 && <><View style={ms.between}><MText size={10} tone="ink">Subtotal</MText><MText size={10} tone="ink">{money(subtotal, true)}</MText></View>
        <View style={ms.between}><MText size={10} tone="ink">Discount</MText><MText size={10} tone="ink">− {money(discount, true)}</MText></View></>}
      <View style={ms.between}><MText size={14} bold tone="ink">Total</MText><MText size={14} bold tone="ink">{money(total, true)}</MText></View>
      {!!settings?.receipt_footer && <MText size={10} tone="ink" style={styles.center}>{settings.receipt_footer}</MText>}
    </View>
  </View>;
}

export function CheckoutScreen({ location, onBack, onFinished, onAddItem }: {
  location: MedicalLocation; onBack: () => void; onFinished: (id: string) => void; onAddItem?: () => void;
}) {
  const cart = useCart(location);
  const goods = isGoods(location.business);
  const grocery = isGrocery(location.business);
  const garage = isGarage(location.business);
  const palette = useRetailPalette();
  const client = useQueryClient();
  const settings = useSettings(location);
  const job = useWorkshopJob(location);
  const [discount, setDiscount] = useState("0");
  const [customer, setCustomer] = useState("");
  const [mobile, setMobile] = useState("");
  const [showCustomer, setShowCustomer] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [vehicleModel, setVehicleModel] = useState("");
  const vehicleType = location.workshopVehicle ?? "bike";
  const vehicle = job.data?.vehicle ?? (garage ? { type: vehicleType, number: vehicleNumber.trim(), model: vehicleModel.trim() } : undefined);
  const closed = job.data?.status === "COMPLETED" || job.data?.status === "CANCELLED";
  const validMobile = !mobile || /^\+?[0-9]{7,15}$/.test(mobile);
  const [selected, setSelected] = useState<Payment>("CASH");
  const key = useWriteKey();
  const enabledPayments = settings.data?.payment_methods ?? payments;
  const payment = enabledPayments.includes(selected) ? selected : enabledPayments[0];
  const validDiscount = /^(?:\d{1,3})(?:\.\d{1,2})?$/.test(discount || "0") && Number(discount) <= 100;
  const items = cart.map(line => ({ product_id: line.product.id, quantity: line.quantity, ...(line.unit && { unit: line.unit.label }) }));
  const input = { branch_id: location.branch.id, items, discount_percent: discount || "0",
    ...(garage ? { vehicle_type: vehicleType, ...(location.workshopJob ? { workshop_job_id: location.workshopJob } : {}) } : {}) };
  const attempt = useRef<(typeof input & { payment_method: Payment; customer: string; customer_mobile?: string; quote_id: string; vehicle?: Vehicle }) | null>(null);
  const preview = useQuery({
    queryKey: ["medical-quote", ...locationKey(location), items, discount || "0", location.workshopVehicle, location.workshopJob],
    enabled: validDiscount && !!items.length && !closed,
    queryFn: ({ signal }) => api<Quote>(branchPath(location) + "/sales/quote", { method: "POST", data: input, signal }),
  });
  const place = useMutation({
    mutationFn: () => {
      const data = attempt.current;
      if (!data) throw new Error("Refresh the bill before completing the sale.");
      return api<Bill>(branchPath(location) + "/sales", { method: "POST", data, idempotency: key.create(data) });
    },
    onError: error => {
      if (error instanceof ApiError && error.status < 500) attempt.current = null;
    },
    onSuccess: bill => {
      key.reset();
      client.setQueryData(["medical-bill", ...locationKey(location), bill.id], bill);
      setCart(location);
      onFinished(bill.id);
      void refreshMedical(client, location);
    },
  });
  const amounts = new Map(preview.data?.items.map(item => [item.product_id, item.amount]));
  const retrying = !!place.error && !!attempt.current;
  const locked = place.isPending || retrying;
  const complete = <MButton label={retrying ? "Retry Sale" : garage ? "Generate Bill & Complete Service" : "Generate Bill & Complete Sale"} icon="print-outline"
    disabled={!retrying && (!preview.data || !validDiscount || !validMobile || !cart.length || preview.isFetching ||
      settings.isLoading || settings.isError || job.isLoading || job.isError || closed)}
    busy={place.isPending} onPress={() => {
      if (!retrying && preview.data) attempt.current = { ...input, payment_method: payment, customer,
        ...(mobile && { customer_mobile: mobile }), ...(vehicle && { vehicle }), quote_id: preview.data.quote_id };
      place.mutate();
    }} />;
  return <MShell title={garage ? "My Garage" : "Billing / Checkout"} branded={garage}
    subtitle={garage ? "Billing / Checkout" : "Review items, apply discount and take payment"} onBack={onBack} footer={garage ? complete : undefined}>
    {garage && <Panel tone="green"><View style={ms.row}>
      <Glyph name="person-outline" size={33} /><View style={ms.fill}>
        <MText size={10} tone="mint">Customer</MText><MText bold>{job.data?.customer ?? (customer.trim() || "Walk-in Customer")}</MText>
        <MText size={10} tone="muted">{[vehicle?.number, vehicle?.model].filter(Boolean).join(" · ") || (vehicleType === "bike" ? "Bike service" : "Car service")}</MText>
      </View>
      {!location.workshopJob && <MButton quiet mini label="Edit Customer" icon="create-outline" disabled={locked} onPress={() => setShowCustomer(!showCustomer)} />}
    </View>
    {showCustomer && <><MField label="Vehicle registration" value={vehicleNumber} onChangeText={setVehicleNumber} maxLength={24} editable={!locked} />
      <MField label={vehicleType === "bike" ? "Bike model" : "Car model"} value={vehicleModel} onChangeText={setVehicleModel} maxLength={100} editable={!locked} />
      <MField label="Customer name (optional)" value={customer} onChangeText={setCustomer} maxLength={120} editable={!locked} />
      <MField label="Customer mobile (optional)" value={mobile} onChangeText={setMobile} maxLength={16} keyboardType="phone-pad" editable={!locked} /></>}
    </Panel>}
    <Panel style={styles.cart}>
      <View style={ms.between}><Section title={garage ? "Bill Items" : "Cart"} detail={garage ? "(Service / Parts)" : `(${cart.length} Items)`} />
        {garage && onAddItem ? <MButton quiet mini label="Add Item" icon="add" disabled={locked} onPress={onAddItem} /> :
          <MButton quiet mini icon="trash-outline" label="Clear Cart" disabled={locked || !cart.length} onPress={() => setCart(location)} />}
      </View>
      {!cart.length && <MText size={12} tone="muted">Your cart is empty.</MText>}
      {cart.map(line => <View key={line.product.id} style={[ms.row, styles.cartRow]}>
        <ProductIcon product={line.product} size={29} /><View style={ms.fill}>
          <MText bold size={11} lines={2}>{line.product.name}</MText>
          <MText size={10} tone="muted">{money(Number(line.product.service_rate ?? line.product.batch?.price ?? 0) * (line.unit?.base_units ?? 1), true)}
            {" per "}{isService(line.product) ? "job" : line.unit?.label ?? displayUnit(line.product.stock_unit)}</MText>
        </View>
        <Stepper name={line.product.name} value={line.quantity} max={availableQuantity(line.product, line.unit)}
          measurement={line.product.stock_unit} disabled={locked} onChange={quantity => setCart(location, line.product, quantity, line.unit)} />
        <MText size={11} bold style={styles.lineAmount}>{money(amounts.get(line.product.id) ?? 0, true)}</MText>
      </View>)}
    </Panel>
    <Panel>
      <View style={ms.between}><MText>Subtotal</MText><MText bold>{money(preview.data?.subtotal, true)}</MText></View>
      <View style={ms.between}><MText>Discount</MText><View style={styles.discountInput}>
        <MField label="Percent (%)" value={discount} onChangeText={setDiscount} editable={!locked} keyboardType="decimal-pad" maxLength={6} />
      </View><MText bold>− {money(preview.data?.discount, true)}</MText></View>
      {!validDiscount && <MText size={11} tone="red">Enter a discount from 0 to 100%.</MText>}
      <Panel tone="green" style={[ms.between, styles.total]}><MText bold size={14}>Total Payable</MText>
        <MText bold size={18}>{money(preview.data?.total, true)}</MText></Panel>
    </Panel>
    <Section title="Payment Method" />
    <View style={ms.row}>{enabledPayments.map(method => <Panel key={method} tone={payment === method ? garage ? "warning" : "green" : "card"}
      onPress={() => !locked && setSelected(method)} label={paymentLabel[method]} style={[ms.fill, styles.paymentButton]}>
      <View style={ms.between}><Icon name={paymentIcons[method]} size={18} color={payment === method ? palette.green : medical.text} />
        <Icon name={method === payment ? "checkmark-circle" : "ellipse-outline"} size={16} color={method === payment ? palette.green : medical.dim} /></View>
      <MText bold size={10}>{paymentLabel[method]}</MText>
    </Panel>)}</View>
    {grocery && <MButton quiet mini label={showCustomer ? "Hide customer details" : "Customer details (optional)"} icon="person-outline"
      onPress={() => setShowCustomer(!showCustomer)} />}
    {!garage && (!grocery || showCustomer) && <>
      <MField label="Customer name (optional)" placeholder="Walk-in Customer" value={customer} onChangeText={setCustomer}
        maxLength={120} editable={!locked} />
      {goods && <MField label="Customer mobile (optional)" value={mobile} onChangeText={setMobile} editable={!locked}
        keyboardType="phone-pad" maxLength={16} />}
    </>}
    {!validMobile && <MText size={11} tone="red">Enter a valid customer mobile number.</MText>}
    <MStatus error={place.error || preview.error || settings.error || job.error || (closed && "This service job is closed.")}
      loading={preview.isLoading && !!cart.length} />
    {!retrying && !!(place.error || preview.error) && <MButton quiet mini label="Refresh bill" onPress={() => {
      place.reset();
      void preview.refetch();
    }} />}
    {!garage && complete}
    {preview.data && <Receipt {...preview.data} fallback={location} settings={settings.data} vehicle={vehicle}
      customer={garage ? (job.data?.customer ?? customer) : undefined} />}
  </MShell>;
}

type Sales = { items: Bill[]; total: string; bills: number; average: string };
const csvCell = (value: string | number) => {
  const text = String(value);
  return '"' + (/^[\t\r\n ]*[=+@\-]/.test(text) ? "'" : "") + text.replace(/"/g, '""') + '"';
};

function shareCsv(title: string, csv: string) {
  if (Platform.OS !== "web") return Share.share({ title, message: csv });
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${title}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SalesHistory({ location, onBack, onBill }: {
  location: MedicalLocation; onBack: () => void; onBill: (bill: string) => void;
}) {
  const goods = isGoods(location.business);
  const grocery = isGrocery(location.business);
  const garage = isGarage(location.business);
  const [date, setDate] = useState(indiaDay());
  const [editDate, setEditDate] = useState(false);
  const [search, setSearch] = useState("");
  const term = useSearch(search, 120);
  const sync = useMedicalSync(location);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
  const endpoint = branchPath(location) + "/sales" + branchParams(location) + vehicleParams(location) + "&q=" + encodeURIComponent(term)
    + (day ? "&day=" + encodeURIComponent(day) : "");
  const list = useInfiniteQuery({
    queryKey: ["medical-sales", ...locationKey(location), day, term, location.workshopVehicle],
    initialPageParam: 0,
    refetchInterval: sync,
    queryFn: ({ signal, pageParam }) => api<Sales>(endpoint + "&limit=30&offset=" + pageParam, { signal }),
    getNextPageParam: (last, _, offset) => last.items.length === 30 ? offset + 30 : undefined,
  });
  const exportSales = useMutation({
    mutationFn: async () => {
      const data: Bill[] = [];
      let offset = 0;
      for (;;) {
        const page = await api<Sales>(endpoint + "&limit=100&offset=" + offset);
        data.push(...page.items);
        if (page.items.length < 100) break;
        offset += 100;
      }
      const rows = data.map(bill => [bill.invoice_number, bill.sold_on, bill.customer, paymentLabel[bill.payment_method],
        bill.status, bill.item_count, bill.status === "REFUNDED" ? -Number(bill.total) : Number(bill.total)]);
      await shareCsv((garage ? "garage" : grocery ? "grocery" : goods ? "meat" : "medical") + "-sales-" + (day || "all"),
        [["Bill", "Date", "Customer", "Payment", "Status", "Items", "Total (INR)"], ...rows]
        .map(row => row.map(csvCell).join(",")).join("\r\n"));
    },
  });
  const totals = list.data?.pages[0];
  const bills = list.data?.pages.flatMap(page => page.items);
  return <MShell title={garage ? "My Garage" : grocery ? "My Grocery" : goods ? location.business.name : "Sales History"} branded={goods}
    subtitle={goods ? undefined : "View and manage sales bills"} onBack={onBack}
    headerAction={<IconButton name="download-outline" label="Export sales" onPress={() => !exportSales.isPending && exportSales.mutate()} />}
    footer={day ? <MButton label={garage ? "View All Services" : "View All Sales"} trailing="arrow-forward" onPress={() => { setDate(""); setEditDate(false); }} /> : undefined}>
    {goods && <View style={ms.between}><View style={ms.fill}><MText bold size={24}>{garage ? "Service History" : "Sales History"}</MText>
      <MText tone="muted" size={12}>{garage ? "Service bills, repairs & transactions" : "View and manage customer bills"}</MText></View>
      {!garage && <GoodsArt kind="hero" size={104} />}</View>}
    <Panel tone="green" style={ms.row}>{([
      ["cash-outline", day === indiaDay() ? "Today's Sales" : "Total Sales", money(totals?.total)],
      ["receipt-outline", "Bills Count", number(totals?.bills)], ["bar-chart-outline", "Average Bill", money(totals?.average, true)],
    ] as const).map(([icon, label, value], index) => <View key={label} style={[ms.fill, styles.kpi, index > 0 && styles.kpiBorder]}>
      <Icon name={icon} size={20} color={medical.green} /><MText tone="muted" size={10}>{label}</MText><MText bold size={16}>{value}</MText>
    </View>)}</Panel>
    <Panel style={ms.row} onPress={() => setEditDate(!editDate)} label="Filter by date">
      <Icon name="calendar-outline" size={18} color={medical.text} />
      <MText bold size={12} style={ms.fill}>{day ? (day === indiaDay() ? "Today, " : "") + dateLabel(day) : "All dates"}</MText>
      <Icon name="chevron-down" size={16} color={medical.text} />
    </Panel>
    {editDate && <Panel><MField label="Bill date (YYYY-MM-DD)" value={date} onChangeText={setDate} maxLength={10} />
      <Chips><Chip label="Today" active={day === indiaDay()} onPress={() => { setDate(indiaDay()); setEditDate(false); }} />
        <Chip label="All dates" active={!day} onPress={() => { setDate(""); setEditDate(false); }} /></Chips></Panel>}
    <MField icon="search-outline" placeholder={garage ? "Search bill, customer or vehicle number" : goods ? "Search by bill no., customer or mobile" : "Search by bill no. or customer"} value={search} onChangeText={setSearch} maxLength={120} />
    <MStatus error={list.error || exportSales.error} loading={list.isLoading || exportSales.isPending} empty={bills?.length === 0 && "No bills match this search."} />
    <View style={ms.list}>{bills?.map(bill => <Panel key={bill.id} onPress={() => onBill(bill.id)} style={[ms.row, styles.billRow]}>
      <Glyph name={garage ? bill.vehicle?.type === "car" ? "car-outline" : "bicycle" : "receipt-outline"} tone="muted" size={32} />
      <View style={ms.fill}>
        <MText bold size={12}>{bill.invoice_number}</MText><MText tone="muted" size={10} lines={1}>
          {[bill.customer || "Walk-in Customer", bill.vehicle?.number].filter(Boolean).join(" · ")}</MText>
        <MText tone="muted" size={10}>{timeLabel(bill.created_at)} · {bill.item_count} items</MText>
      </View>
      <View style={styles.billStatus}>
        <Tag tone={bill.status === "PAID" ? "green" : "red"} icon={bill.status === "PAID" ? "checkmark-circle-outline" : "refresh"}>{bill.status === "PAID" ? "Paid" : "Refunded"}</Tag>
        <MText bold size={12}>{bill.status === "REFUNDED" ? "−" : ""}{money(bill.total, true)}</MText>
      </View>
      <Icon name="chevron-forward" size={15} color={medical.text} />
    </Panel>)}</View>
    {list.hasNextPage && <MButton quiet mini label="Load more bills" onPress={() => void list.fetchNextPage()} busy={list.isFetchingNextPage} />}
  </MShell>;
}

const escapeHtml = (value: string | number) => String(value).replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

async function printBill(bill: Bill, settings: MedicalSettings | undefined, location: MedicalLocation) {
  const title = settings?.name ?? location.business.name;
  const address = settings?.address ?? location.branch.address;
  const size = settings?.receipt_size ?? "80 mm";
  const cssSize = size === "A4" ? "A4" : size.replace(" ", "") + " 240mm";
  const items = (bill.items ?? []).map(item =>
    `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(stockLabel(item.quantity, item.stock_unit === "unit" ? undefined : item.stock_unit))}</td><td>${escapeHtml(money(item.amount, true))}</td></tr>`).join("");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(bill.invoice_number)}</title><style>
    @page{size:${cssSize};margin:4mm}body{font:12px system-ui;color:#111;max-width:48em;margin:auto}
    h2,p{text-align:center;margin:5px 0}table{width:100%;border-collapse:collapse;margin:10px 0}td,th{padding:3px 1px;text-align:left}
    td:last-child,th:last-child{text-align:right}tfoot td{border-top:1px solid #111}</style></head><body>
    <p>${escapeHtml(settings?.receipt_header ?? "")}</p><h2>${escapeHtml(title)}</h2><p>${escapeHtml(address)}</p>
    ${settings?.gstin ? "<p>GSTIN " + escapeHtml(settings.gstin) + "</p>" : ""}
    ${settings?.fssai ? "<p>FSSAI " + escapeHtml(settings.fssai) + "</p>" : ""}
    <p>${escapeHtml(bill.invoice_number)} · ${escapeHtml(dateLabel(bill.sold_on))}</p>
    <p>${escapeHtml(bill.customer || "Walk-in Customer")} · ${paymentLabel[bill.payment_method]} · ${bill.status}</p>
    ${bill.vehicle ? "<p>" + escapeHtml([bill.vehicle.number, bill.vehicle.model].filter(Boolean).join(" · ") || bill.vehicle.type) + "</p>" : ""}
    <table><thead><tr><th>Medicine</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${items}</tbody><tfoot>
    <tr><td colspan="2">Subtotal</td><td>${escapeHtml(money(bill.subtotal, true))}</td></tr>
    <tr><td colspan="2">Discount</td><td>${escapeHtml(money(bill.discount, true))}</td></tr>
    <tr><td colspan="2"><strong>Total</strong></td><td><strong>${escapeHtml(money(bill.total, true))}</strong></td></tr>
    </tfoot></table><p>${escapeHtml(settings?.receipt_footer ?? "")}</p></body></html>`;
  if (capture?.printReceipt) return capture.printReceipt(bill.invoice_number, html, size);
  if (Platform.OS === "web") {
    const popup = window.open("", "_blank", "popup");
    if (!popup) throw new Error("Allow pop-ups to print this bill.");
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.print();
    return;
  }
  await Share.share({ title: bill.invoice_number, message: [title, address, bill.invoice_number,
    ...(bill.items ?? []).map(item => `${item.name} × ${stockLabel(item.quantity, item.stock_unit === "unit" ? undefined : item.stock_unit)}   ${money(item.amount, true)}`),
    `Total ${money(bill.total, true)} · ${paymentLabel[bill.payment_method]} · ${bill.status}`].join("\n") });
}

export function BillDetail({ location, id, onBack, onHistory }: {
  location: MedicalLocation; id: string; onBack: () => void; onHistory: () => void;
}) {
  const meat = isMeat(location.business);
  const grocery = isGrocery(location.business);
  const client = useQueryClient();
  const settings = useSettings(location);
  const billKey = ["medical-bill", ...locationKey(location), id];
  const base = branchPath(location) + "/sales/" + id;
  const bill = useQuery({ queryKey: billKey, queryFn: ({ signal }) => api<Bill>(base + branchParams(location), { signal }) });
  const refund = useMutation({
    mutationFn: () => api<Bill>(base + "/refund" + branchParams(location), { method: "POST" }),
    onSuccess: updated => { client.setQueryData(billKey, updated); void refreshMedical(client, location); },
  });
  const print = useMutation({ mutationFn: (data: Bill) => printBill(data, settings.data, location) });
  const data = bill.data;
  return <MShell title={data?.invoice_number ?? "Customer Bill"} subtitle={data ? dateLabel(data.sold_on) + " · " + timeLabel(data.created_at) : undefined}
    onBack={onBack} footer={data && <MButton label={Platform.OS === "web" || capture?.printReceipt ? "Print Customer Bill" : "Share Customer Bill"}
      icon="print-outline" busy={print.isPending} onPress={() => print.mutate(data)} />}>
    <MStatus error={bill.error || refund.error || print.error} loading={bill.isLoading} />
    {data && <>
      <Panel tone={data.status === "PAID" ? "green" : "danger"} style={ms.row}>
        <Glyph name={data.status === "PAID" ? "checkmark-circle" : "refresh"} tone={data.status === "PAID" ? "green" : "red"} />
        <View style={ms.fill}><MText bold>{data.status === "PAID" ? "Sale completed" : "Sale refunded"}</MText>
          <MText tone="muted" size={11}>{data.customer || "Walk-in Customer"} · {paymentLabel[data.payment_method]}</MText></View>
        <MText bold size={15}>{money(data.total, true)}</MText>
      </Panel>
      <Receipt items={data.items ?? []} total={data.total} subtotal={data.subtotal} discount={data.discount} settings={settings.data}
        fallback={location} invoice={data.invoice_number} customer={data.vehicle ? data.customer : undefined} vehicle={data.vehicle} />
      <MButton quiet mini label="Sales History" onPress={onHistory} />
      {data.status === "PAID" && has(location, "sales.refund") && <MButton quiet mini label={meat ? "Record refund" : "Record refund and return stock"} busy={refund.isPending}
        onPress={() => confirmAction("Refund this bill?", meat ? "Confirm that the customer was refunded. Sold items stay out of available stock."
          : grocery ? "Confirm that payment was returned and the items can be returned to sellable stock."
            : "Confirm that payment was returned and the medicines are being returned to stock.", [
          { text: "Cancel", style: "cancel" }, { text: "Record refund", style: "destructive", onPress: () => refund.mutate() },
        ])} />}
    </>}
  </MShell>;
}

const styles = StyleSheet.create({
  stepper: { gap: 3 },
  step: { width: 24, height: 26, overflow: "hidden", borderRadius: 6, alignItems: "center", justifyContent: "center" },
  plus: { backgroundColor: "#45E397" },
  minus: { backgroundColor: "#405069", borderColor: "#54657B", borderWidth: StyleSheet.hairlineWidth },
  inactive: { opacity: .52 },
  stepValue: { minWidth: 18, textAlign: "center" },
  garageAdd: { maxWidth: 90, paddingHorizontal: 6 },
  weightInput: { width: 40, minHeight: 27, textAlign: "center", color: medical.text, fontSize: 12, borderWidth: 0, padding: 0 },
  shopRow: { minHeight: 60, padding: 7, gap: 6 },
  price: { alignItems: "flex-end", minWidth: 48 },
  cart: { paddingHorizontal: 8 },
  cartRow: { paddingTop: 5, borderTopWidth: StyleSheet.hairlineWidth, borderColor: "#32485F" },
  lineAmount: { minWidth: 57, textAlign: "right" },
  discountInput: { width: 73 },
  total: { paddingVertical: 6, marginTop: 2 },
  paymentButton: { minHeight: 51, padding: 7 },
  receipt: { backgroundColor: "#F5F8FB", borderRadius: 10, overflow: "hidden", borderWidth: 1, borderColor: "#A8B9C7" },
  receiptHeading: { backgroundColor: "#DDE6ED", paddingHorizontal: 12, paddingVertical: 7 },
  receiptBody: { paddingHorizontal: 14, paddingVertical: 10, gap: 3 },
  receiptLines: { gap: 4, paddingVertical: 6, marginVertical: 3, borderColor: "#8293A2", borderTopWidth: 1, borderBottomWidth: 1, borderStyle: "dashed" },
  receiptAmount: { minWidth: 64, textAlign: "right" },
  center: { textAlign: "center" },
  kpi: { paddingHorizontal: 5, gap: 3 },
  kpiBorder: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: "#4A827D", paddingLeft: 9 },
  billRow: { minHeight: 53, padding: 7 },
  billStatus: { alignItems: "flex-end", gap: 2 },
});
