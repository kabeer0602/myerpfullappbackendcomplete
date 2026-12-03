import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Image, Pressable, StyleSheet, Switch, useWindowDimensions, View } from "react-native";
import { api, saveLanguage, useAccount } from "../../../core/api";
import {
  branchParams, branchPath, goodsCategories, has, isGarage, isGoods, isGrocery, isMeat, payments, paymentLabel, recentDates, stockLabel, totalQuantity,
  useReport, useSettings, useStockSummary,
  type MedicalLocation, type MedicalPage, type MedicalSettings, type Report,
} from "./medical-data";
import {
  Bars, Chip, Chips, chartColors, dateLabel, Donut, Glyph, HeaderArt, IconButton, indiaDay, MButton, medical, MField, money, MShell,
  GarageArt, GoodsArt, Gradient, ms, MStatus, MText, number, Panel, ProductIcon, Section, useRetailPalette,
} from "./medical-ui";
import { confirmSignOut, Icon, type IconName } from "../../../components/ui";
import type { MedicalScreenOptions } from "./medical-workspace";

const storefront = require("../../../../assets/medical-storefront.png");
export type OpenMedical = (page: MedicalPage, options?: MedicalScreenOptions) => void;

function Metric({ title, value, info, icon, tone = "card", accent = "green", onPress, compact = false }: {
  title: string; value: string; info?: string; icon: IconName; tone?: "card" | "green" | "warning" | "danger";
  accent?: "green" | "yellow" | "red" | "muted"; onPress?: () => void;
  compact?: boolean;
}) {
  return <Panel style={[ms.fill, styles.metric]} tone={tone} onPress={onPress} label={onPress ? title : undefined}>
    <View style={ms.row}>
      <Glyph name={icon} size={compact ? 23 : 28} tone={accent} />
      <View style={ms.fill}>
        <MText size={10} tone="muted">{title}</MText>
        <MText size={compact ? 14 : 17} bold tone={accent === "yellow" || accent === "red" ? accent : "text"} lines={compact ? 3 : 2}>{value}</MText>
      </View>
    </View>
    {!!info && <MText size={10} tone="green">{info}</MText>}
  </Panel>;
}

function delta(current: number, previous: number, period: string) {
  if (!previous) return "";
  const change = Math.round((current / previous - 1) * 100);
  return (change >= 0 ? "↑ +" : "↓ ") + change + "% vs " + period;
}

function Trend({ data, days = 7, end = indiaDay(), label }: { data?: Report; days?: number; end?: string; label?: string }) {
  const dates = recentDates(days, end);
  const byDate = new Map(data?.daily.map(day => [day.date, Number(day.amount)]));
  return <Panel>
    <View style={ms.between}>
      <Section title="Sales Trend" detail={`(Last ${days} Days)`} />
      <MText tone="green" bold size={12}>{label ?? money(data?.total)}</MText>
    </View>
    <Bars labels={dates.map(date => dateLabel(date, days > 7 ? { day: "numeric" } : { weekday: "short" }))}
      values={dates.map(date => byDate.get(date) ?? 0)} />
  </Panel>;
}

function TopSelling({ data, detail, count = 4, dashboard = false, showHeaders = false, onMore, goods = false, grocery = false, title }: {
  data?: Report; detail: string; count?: number; dashboard?: boolean; showHeaders?: boolean; onMore?: () => void; goods?: boolean; grocery?: boolean; title?: string;
}) {
  const palette = useRetailPalette();
  return <View style={ms.list}>
    <Section title={title ?? (grocery && !dashboard ? "Top-Selling Grocery Items" : goods ? "Top-Selling Items" : "Top-Selling Medicines")}
      detail={detail} action={onMore ? "View All" : undefined} onPress={onMore} />
    <Panel style={styles.topPanel}>
      {showHeaders && <View style={[ms.row, styles.topRow]}>
        <MText size={10} tone="muted" style={ms.fill}>{goods ? "Item" : "Medicine"}</MText>
        <MText size={10} tone="muted" style={styles.topQty}>Qty</MText><MText size={10} tone="muted" style={styles.topAmount}>Revenue</MText>
      </View>}
      {!data?.top.length && <MText tone="muted" size={12} style={styles.topRow}>No sales in this period.</MText>}
      {data?.top.slice(0, count).map((item, index) => <View key={item.product_id}
        style={[ms.row, styles.topRow, index > 0 && styles.topDivider]}>
        {dashboard ? <ProductIcon product={item} size={goods && !grocery ? 35 : 29} /> : <View style={[styles.rank, { backgroundColor: palette.green },
          showHeaders && index > 2 && styles.secondaryRank]}>
          <MText size={11} bold tone={showHeaders && index > 2 ? "text" : "ink"}>{index + 1}</MText>
        </View>}
        <View style={ms.fill}>
          <MText bold size={11} lines={2}>{item.name}</MText>
          {dashboard && <MText size={10} tone="muted">{goods ? stockLabel(item.units, item.stock_unit ?? "unit") + " sold" : number(item.units) + " units sold"}</MText>}
        </View>
        {!dashboard && <MText size={10} style={styles.topQty}>{goods ? stockLabel(item.units, item.stock_unit ?? "unit") :
          number(item.units) + (showHeaders ? "" : " Units")}</MText>}
        <MText bold size={11} style={styles.topAmount}>{money(item.amount)}</MText>
      </View>)}
    </Panel>
  </View>;
}

export function MedicalHome({ location, open, onBack, onProfile, onPurchase }: {
  location: MedicalLocation; open: OpenMedical; onBack: () => void; onProfile: () => void;
  onPurchase: (add: boolean) => void;
}) {
  const goods = isGoods(location.business);
  const grocery = isGrocery(location.business);
  const palette = useRetailPalette();
  const stock = useStockSummary(location);
  const preferences = useSettings(location);
  const today = indiaDay();
  const [, yesterday] = recentDates(3, today);
  const month = Number(today.slice(-2));
  const current = useReport(location, 7, today);
  const monthly = useReport(location, month, today);
  const todayData = current.data?.daily.find(item => item.date === today);
  const yesterdayData = current.data?.daily.find(item => item.date === yesterday);
  const todayReport = useReport(location, 1, today);
  const brand = grocery ? "My Grocery" : goods ? preferences.data?.name ?? location.business.name : "My Medical";
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", timeZone: "Asia/Kolkata", hourCycle: "h23" }).format());
  const hasReports = has(location, "sales.reports");
  const actions: { title: string; icon: IconName; visible: boolean; open: () => void; primary?: boolean }[] = [
    { title: "Shop Mode", icon: goods ? "cart-outline" : "calculator-outline", visible: has(location, "sales.create"), open: () => open("shop"), primary: true },
    { title: "Add Stock", icon: "cube-outline", visible: has(location, "purchases.create"), open: () => onPurchase(true) },
    { title: "Inventory", icon: "layers-outline", visible: has(location, "inventory.view") && has(location, "products.view"), open: () => open("inventory") },
    { title: "Reports", icon: "bar-chart-outline", visible: hasReports, open: () => open("reports") },
  ];
  return <MShell title={brand} branded onBack={onBack} headerAction={<View style={ms.row}>
    {has(location, "inventory.view") && (!goods || has(location, "products.view")) && <View>
      <IconButton name="notifications-outline" label="Alerts" onPress={() => open("alerts")} />
      {preferences.data?.expiry_notifications !== false && !!stock.data && (stock.data.urgent ?? stock.data.expiring + stock.data.low + stock.data.expired) > 0 &&
        <View pointerEvents="none" style={[styles.notificationDot, { backgroundColor: palette.green }]} />}
    </View>}
    <IconButton name="person-circle-outline" label="Profile and devices" onPress={onProfile} />
    <IconButton name="log-out-outline" label="Log out" color={palette.mint} onPress={() => confirmSignOut()} />
  </View>}>
    <View style={styles.hero}>
      {goods ? <GoodsArt kind={grocery ? "store" : "hero"} size={grocery ? 122 : 135} style={styles.meatHero} /> :
        <Image source={storefront} resizeMode="contain" style={styles.storefront} accessibilityIgnoresInvertColors />}
      <View style={styles.heroCopy}>
        <MText size={12}>{hour < 12 ? "Good morning!" : hour < 17 ? "Good afternoon!" : "Good evening!"}</MText>
        <MText bold size={25} lines={2} style={styles.shopName}>{preferences.data?.name ?? location.business.name}</MText>
        <Pressable accessibilityRole="button" accessibilityLabel="Switch branch" style={ms.row} onPress={onBack}>
          <Icon name="location-outline" color={palette.mint} size={14} />
          <MText size={11} tone="mint" lines={2} style={ms.fill}>{preferences.data?.address ?? location.branch.address}</MText>
        </Pressable>
      </View>
    </View>
    <MStatus error={current.error || stock.error} />
    {hasReports && <View style={ms.row}>
      <Metric title="Today's Sales" value={money(todayData?.amount)} icon="cash-outline" tone="green"
        info={delta(Number(todayData?.amount ?? 0), Number(yesterdayData?.amount ?? 0), "yesterday")} onPress={() => open("daily")} />
      <Metric title="This Month" value={money(monthly.data?.total)} icon="calendar-outline" accent="muted" onPress={() => open("reports")} />
    </View>}
    {(hasReports || has(location, "inventory.view")) && <View style={ms.row}>
      {hasReports && <Metric title="Items Sold" value={number(goods ? todayReport.data?.items_sold : todayReport.data?.units)}
        icon="bag-handle-outline" onPress={() => open("daily")} />}
      {has(location, "inventory.view") && (!goods || has(location, "products.view")) && <>
        <Metric title="Low Stock" value={number(stock.data?.low)} icon="warning-outline" tone="warning" accent="yellow"
          onPress={() => open("alerts", { alert: "low" })} />
        <Metric title={goods && !grocery ? "Freshness Alerts" : "Expiring Soon"} value={number(goods ? stock.data?.expiring_products : stock.data?.expiring)}
          icon={goods && !grocery ? "snow-outline" : "calendar-outline"} accent={goods && !grocery ? "red" : "yellow"}
          onPress={() => open("alerts", { alert: "expiring" })} />
      </>}
    </View>}
    {hasReports && <>
      <Trend data={current.data} label={money(todayData?.amount) + " Today"} />
      <TopSelling goods={goods} grocery={grocery} data={goods ? current.data : monthly.data} detail={goods ? "(This Week)" : "(This Month)"}
        count={goods && !grocery ? 5 : 3} dashboard onMore={() => open("reports")} />
    </>}
    <Section title="Quick Actions" />
    {!!actions.some(action => action.visible) && <View style={ms.row}>
      {actions.filter(action => action.visible).map(action => <Panel key={action.title} onPress={action.open} label={action.title}
        tone={action.primary ? "green" : "card"} style={[ms.fill, styles.shortcut]}>
        <Icon name={action.icon} size={21} color={action.primary ? palette.mint : medical.text} />
        <MText bold size={11} style={styles.center}>{action.title}</MText>
      </Panel>)}
    </View>}
    <View style={ms.wrap}>
      {has(location, "sales.view") && <Chip label="Sales History" icon="receipt-outline" onPress={() => open("sales")} />}
      {has(location, "purchases.view") && <Chip label="Purchases" icon="clipboard-outline" onPress={() => onPurchase(false)} />}
      <Chip label="Settings" icon="settings-outline" onPress={() => open("settings")} />
    </View>
  </MShell>;
}

function Split({ labels, values, total, currency, compact = false, colors = chartColors }: {
  labels: string[]; values: number[]; total: string; currency?: boolean; compact?: boolean; colors?: string[];
}) {
  const sum = values.reduce((a, b) => a + b, 0);
  return <View style={[ms.row, compact && styles.splitCompact]}>
    <Donut values={values} label={total} size={compact ? 72 : 106} colors={colors} />
    <View style={[ms.fill, ms.group]}>
      {labels.map((label, index) => <View key={label} style={ms.between}>
        <View style={[ms.row, ms.fill]}>
          <View style={[styles.dot, { backgroundColor: colors[index % colors.length] }]} />
          <MText size={compact ? 9 : 11} lines={1}>{label}</MText>
        </View>
        <MText size={compact ? 9 : 11}>{sum ? Math.round(values[index] / sum * 100) : 0}%</MText>
        {currency && <MText bold size={11} style={styles.paymentAmount}>{money(values[index])}</MText>}
      </View>)}
    </View>
  </View>;
}

export function MedicalReports({ location, daily, onBack, onHistory }: {
  location: MedicalLocation; daily?: boolean; onBack: () => void; onHistory: () => void;
}) {
  const goods = isGoods(location.business);
  const grocery = isGrocery(location.business);
  const garage = isGarage(location.business);
  const wide = useWindowDimensions().width >= 565 && isMeat(location.business);
  const [end, setEnd] = useState(indiaDay());
  const [pickingDate, setPickingDate] = useState(false);
  const [days, setDays] = useState(daily ? 1 : 7);
  const [all, setAll] = useState(false);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(end) && !Number.isNaN(new Date(end + "T12:00:00+05:30").getTime()) ? end : indiaDay();
  const report = useReport(location, days, day);
  const previousDay = recentDates(days + 1, day)[0];
  const previous = useReport(location, days, previousDay);
  const data = report.data;
  const amount = Number(data?.total ?? 0);
  const gross = Number(data?.profit ?? 0);
  const categoryLabels = garage ? Object.keys(data?.categories ?? {}) :
    goods ? goodsCategories(location.business).map(([, label]) => label) : ["Tablets", "Capsules", "Syrups", "Other"];
  const hourlyWindow = goods ? 2 : 4;
  const hourlyLabels = Array.from({ length: 24 / hourlyWindow }, (_, i) => {
    const hour = i * hourlyWindow;
    return (hour % 12 || 12) + (hour < 12 ? "A" : "P");
  });
  const hourly = hourlyLabels.map((_, i) => data?.hourly.slice(i * hourlyWindow, (i + 1) * hourlyWindow).reduce((a, b) => a + b, 0) ?? 0);
  const sales = <Metric title={day === indiaDay() ? "Today's Sales" : dateLabel(day)} value={money(amount)} icon="cash-outline" tone="green"
    info={delta(amount, Number(previous.data?.total ?? 0), "previous day")} />;
  const sold = goods ? totalQuantity(data?.quantity_totals) : number(data?.units);
  const items = number(goods ? data?.items_sold : data?.units);
  const { job: _, ...parts } = data?.quantity_totals ?? {};
  const partsSold = totalQuantity(parts);
  const dailyData = garage && data ? { ...data, top: data.top.filter(item => item.stock_unit === "job") } : data;
  const hourlyChart = <Panel style={ms.fill}><Section title="Hourly Sales" /><MText size={10} tone="green">₹ Sales</MText>
    <Bars values={hourly} labels={hourlyLabels} /></Panel>;
  const plottedCategories = grocery && data ? categoryLabels.filter(label => Number(data.categories[label] ?? 0) > 0) : categoryLabels;
  const categoryShare = <Panel style={ms.fill}><Section title="Category Share" detail={goods && !grocery ? "(Sales Value)" : undefined} />
    <Split compact={!wide} labels={plottedCategories} values={plottedCategories.map(label => Number(data?.categories[label] ?? 0))}
      total={goods ? money(amount) : number(data?.units)} colors={garage ? ["#23DCCD", "#FF9A2C", "#5FA8F8", "#B981F5", "#92A9BB"] :
        grocery ? ["#44FA80", "#17C96A", "#47DCEC", "#70BFFC", "#A9E4FC", "#7798FF"] :
        goods ? ["#F32247", "#AD1443", "#83B6FA", "#FFD06E", "#EA7350", "#EE9CCD"] : undefined} />
  </Panel>;
  const paymentSplit = <Panel><Section title="Payment Method Split" />
    <Split labels={payments.map(method => paymentLabel[method])} values={payments.map(method => Number(data?.payments[method] ?? 0))}
      total={money(amount)} currency /></Panel>;
  const trend = <Trend data={data} days={days} end={day} />;
  const summaryMetrics = [
    <Metric key="sales" title="Total Sales" value={money(amount)} icon="bar-chart-outline" tone="green" compact={wide}
      info={delta(amount, Number(previous.data?.total ?? 0), `last ${days} days`)} />,
    <Metric key="profit" title="Gross Profit" value={money(gross)} tone={garage ? "warning" : "card"} icon="wallet-outline" compact={wide}
      info={amount ? `${(gross / amount * 100).toFixed(1)}% margin` : undefined} />,
    <Metric key="bills" title="Total Bills" value={number(data?.bills)} icon="receipt-outline" onPress={onHistory} compact={wide}
      info={delta(data?.bills ?? 0, previous.data?.bills ?? 0, `last ${days} days`)} />,
    <Metric key="stock" title={garage ? "Parts Sold" : goods ? "Stock Sold" : "Medicines Sold"} value={garage ? partsSold : goods ? sold : sold + " Units"} compact={wide}
      icon={goods ? "cube-outline" : "medkit-outline"} info={goods ? undefined : delta(data?.units ?? 0, previous.data?.units ?? 0, `last ${days} days`)} />,
  ];
  return <MShell title={garage ? "My Garage" : grocery ? "My Grocery" : goods ? location.business.name : daily ? "My Medical" : "Reports"}
    branded={daily || goods} onBack={onBack}
    subtitle={garage ? daily ? "Daily Summary" : "Reports" : daily || goods ? undefined : "Business insights and performance analytics"}
    headerAction={<IconButton name="calendar-outline" label="Choose report date" onPress={() => setPickingDate(!pickingDate)} />}>
    {daily && <View style={ms.between}><View style={ms.fill}>
      <MText bold size={24}>Daily Summary</MText><MText tone="muted" size={12}>{garage ? "Workshop performance by vehicle type" : "Daily performance & best-selling items"}</MText>
    </View>{!garage && <HeaderArt kind="daily" />}</View>}
    {goods && !daily && <View style={ms.between}><View style={ms.fill}><MText bold size={24}>Reports</MText>
      <MText tone="muted" size={12}>{garage ? "Sales, profit, parts & services" : "Business insights and performance analytics"}</MText></View>
      {!garage && <GoodsArt kind="hero" size={106} />}</View>}
    {pickingDate && <Panel><MField label="Period end (YYYY-MM-DD)" value={end} maxLength={10} onChangeText={setEnd} />
      {!daily && <Chips>{[7, 14, 30].map(value => <Chip key={value} label={value + " Days"} active={days === value}
        onPress={() => setDays(value)} />)}</Chips>}</Panel>}
    <MStatus error={report.error} loading={report.isLoading} />
    {daily ? <>
      {garage ? <View style={ms.row}>{sales}<Metric title="Profit (Est.)" value={money(gross)} icon="wallet-outline" tone="warning" accent="yellow" /></View> :
        !wide && sales}
      <View style={ms.row}>
        {garage ? <><Metric title="Service Jobs" value={number(data?.service_jobs)} icon="build-outline" compact />
          <Metric title="Parts Sold" value={partsSold} icon="cube-outline" compact /></> :
          <>{wide ? sales : <Metric title="Items Sold" value={items} icon="cube-outline" />}
            <Metric title="Profit (Est.)" value={money(gross)} icon="wallet-outline" accent="yellow" /></>}
        <Metric title="Customers" value={number(data?.customers)} icon="people-outline" onPress={onHistory} />
        {garage && <Metric title="Avg. Bill" value={money(data?.bills ? amount / data.bills : 0)} icon="receipt-outline" compact />}
      </View>
      <View style={wide ? [ms.row, styles.chartPair] : undefined}>
        <View style={wide && { flex: 1.45, minWidth: 0 }}><TopSelling goods={goods} grocery={grocery} data={dailyData}
          title={garage ? "Top Service Jobs" : undefined} detail={day === indiaDay() ? "(Today)" : `(${dateLabel(day)})`}
          showHeaders count={all ? 50 : 5} onMore={dailyData && dailyData.top.length > 5 ? () => setAll(!all) : undefined} /></View>
        {wide && categoryShare}
      </View>
      <View style={[ms.row, styles.chartPair]}>
        {hourlyChart}
        {wide ? <View style={ms.group}><Metric title="Items Sold" value={items} icon="cart-outline" />
          <Metric title="Avg. Bill Value" value={money(data?.bills ? amount / data.bills : 0, true)} icon="receipt-outline" /></View> : categoryShare}
      </View>
    </> : <>
      {wide ? <View style={ms.row}>{summaryMetrics}</View> : <>
        <View style={ms.row}>{summaryMetrics.slice(0, 2)}</View><View style={ms.row}>{summaryMetrics.slice(2)}</View>
      </>}
      {wide ? <View style={[ms.row, styles.chartPair]}><View style={ms.fill}>{trend}</View><View style={ms.fill}>{paymentSplit}</View></View> :
        <>{trend}{paymentSplit}</>}
      <TopSelling goods={goods} grocery={grocery} data={data} title={garage ? "Top Selling Services / Parts" : undefined}
        detail={`(Last ${days} Days)`} count={all ? 50 : goods && !grocery ? 5 : 4}
        onMore={data && data.top.length > (goods && !grocery ? 5 : 4) ? () => setAll(!all) : undefined} />
    </>}
  </MShell>;
}

type PreferenceSection = "shop" | "payment" | "printer" | "app" | "sync";

export function MedicalPreferences({ location, onBack, onStaff }: {
  location: MedicalLocation; onBack: () => void; onStaff: () => void;
}) {
  const goods = isGoods(location.business);
  const grocery = isGrocery(location.business);
  const garage = isGarage(location.business);
  const palette = useRetailPalette();
  const query = useSettings(location);
  const language = useAccount(state => state.language);
  const client = useQueryClient();
  const [changes, setChanges] = useState<Partial<MedicalSettings>>({});
  const [nextLanguage, setNextLanguage] = useState(language);
  const [section, setSection] = useState<PreferenceSection>();
  const [notice, setNotice] = useState("");
  const form = query.data ? { ...query.data, ...changes } : undefined;
  const staff = useQuery({ queryKey: ["staff", location.business.id], enabled: !!query.data?.editable,
    queryFn: ({ signal }) => api<unknown[]>(branchPath(location) + "/staff", { signal }) });
  const save = useMutation({
    mutationFn: async () => {
      if (form?.editable && Object.keys(changes).length) {
        const { editable, ...data } = form;
        await api(branchPath(location) + "/medical-settings" + branchParams(location), { method: "PUT", data });
      }
      if (nextLanguage !== language) await saveLanguage(nextLanguage);
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["medical-settings", location.business.id] });
      setChanges({});
      setNotice("Changes saved.");
    },
  });
  function change<K extends keyof MedicalSettings>(field: K, value: MedicalSettings[K]) {
    setChanges(current => ({ ...current, [field]: value }));
    setNotice("");
  }
  const rows: { key?: PreferenceSection; title: string; copy: string; icon: IconName; open?: () => void }[] = [
    { key: "shop", title: "Shop Details", copy: garage ? "Name, address, GST and working hours" :
      goods ? "Name, address, GST and FSSAI" : "Name, address, GST and licence", icon: "storefront-outline" },
    { key: "payment", title: "Payment Methods", copy: "Cash, UPI and Card", icon: "card-outline" },
    { key: "printer", title: "Printer & Bill Settings", copy: "Paper size, receipt header and footer", icon: "print-outline" },
    ...(form?.editable ? [{ title: "User Roles & Access", copy: "Manage users, roles and branch permissions", icon: "people-outline" as const, open: onStaff }] : []),
    { key: "sync", title: "Backup & Sync", copy: "Branch data and server backups", icon: "cloud-upload-outline" },
    { key: "app", title: "App Preferences", copy: "Language and alert indicators", icon: "options-outline" },
    { title: "Log out", copy: "Sign out of this device", icon: "log-out-outline", open: () => confirmSignOut() },
  ];
  return <MShell title={garage ? "My Garage" : grocery ? "My Grocery" : goods ? form?.name ?? location.business.name : "My Medical"}
    branded onBack={onBack}
    footer={<MButton label="Save Changes" icon="checkmark-circle" busy={save.isPending} disabled={!form ||
      (!Object.keys(changes).length && nextLanguage === language) || !form.payment_methods.length || form.name.trim().length < 2}
      onPress={() => save.mutate()} />}>
    <View style={ms.between}><View style={ms.fill}>
      <MText bold size={24}>Settings</MText><MText tone="muted" size={12}>Shop setup, users, billing & preferences</MText>
    </View>{!garage && <HeaderArt kind="settings" />}</View>
    <MStatus loading={query.isLoading} error={query.error || save.error} />
    {!!notice && <MText tone="green">{notice}</MText>}
    {form && <>
      <Panel style={ms.row} tone={garage ? "warning" : "card"}>
        {garage ? <><Gradient kind="button" /><GarageArt size={85} /></> :
          goods ? <GoodsArt kind="store" size={85} /> : <Image source={storefront} style={styles.shopThumbnail} resizeMode="contain" />}
        <View style={ms.fill}>
          <MText bold size={17}>{form.name}</MText>
          <MText tone="muted" size={11}>{form.address}</MText>
          {!!form.mobile && <MText tone="muted" size={11}>{form.mobile}</MText>}
        </View>
        {form.editable && <MButton quiet mini icon="pencil-outline" label="Edit" onPress={() => setSection("shop")} />}
      </Panel>
      <View style={ms.list}>{rows.map(row => <View key={row.title} style={ms.list}>
        <Panel style={ms.row} onPress={row.open ?? (() => setSection(section === row.key ? undefined : row.key))} label={row.title}>
          <Glyph name={row.icon} size={37} />
          <View style={ms.fill}><MText bold size={13}>{row.title}</MText><MText tone="muted" size={11}>{row.copy}</MText></View>
          {row.open && staff.data && <MText bold tone="mint" size={11}>{staff.data.length} Users</MText>}
          {row.key === "sync" ? <Switch accessibilityLabel="Auto-sync branch data" value={form.auto_sync !== false} disabled={!form.editable}
            onValueChange={value => change("auto_sync", value)} trackColor={{ true: palette.green, false: palette.border }} />
            : <Icon name={row.key && section === row.key ? "chevron-down" : "chevron-forward"} size={16} color={medical.text} />}
        </Panel>
        {row.key && section === row.key && <Panel>
          {section === "shop" && ([
            ["name", "Shop name"], ["address", "Address"], ["mobile", "Phone number"], ["gstin", "GSTIN"],
            ...(garage ? [["working_hours", "Working hours"]] as const :
              goods ? [["fssai", "FSSAI licence"]] as const : [["drug_licence_number", "Drug licence"]] as const),
          ] as const).map(([key, label]) => <MField key={key} label={label} value={form[key]} editable={form.editable} onChangeText={value => change(key, value)} />)}
          {section === "payment" && <Chips>{payments.map(method => <Chip key={method} label={paymentLabel[method]}
            active={form.payment_methods.includes(method)} onPress={() => {
              if (!form.editable) return;
              const selected = form.payment_methods.includes(method);
              if (selected && form.payment_methods.length === 1) return;
              change("payment_methods", selected ? form.payment_methods.filter(value => value !== method) : [...form.payment_methods, method]);
            }} />)}</Chips>}
          {section === "printer" && <>
            <Chips>{(["58 mm", "80 mm", "A4"] as const).map(size => <Chip key={size} label={size} active={form.receipt_size === size}
              onPress={() => form.editable && change("receipt_size", size)} />)}</Chips>
            <MField label="Receipt header" value={form.receipt_header} editable={form.editable} onChangeText={value => change("receipt_header", value)} />
            <MField label="Receipt footer" value={form.receipt_footer} editable={form.editable} onChangeText={value => change("receipt_footer", value)} />
          </>}
          {section === "sync" && <>
            <MText tone="muted">Auto-sync refreshes the dashboard, stock and sales data while the app is open. Your administrator manages server backups.</MText>
            <MButton quiet mini label="Refresh branch data" icon="sync-outline" onPress={() => {
              void client.invalidateQueries({ predicate: entry => entry.queryKey.includes(location.business.id) });
              setNotice("Refreshing branch data.");
            }} />
          </>}
          {section === "app" && <>
            {garage && <><Section title="Workshop Type" /><Chips>
              {([["bike", "Bike Garage"], ["car", "Car Garage"], ["both", "Both"]] as const).map(([value, label]) =>
                <Chip key={value} label={label} active={(form.workshop_mode ?? "both") === value}
                  onPress={() => form.editable && change("workshop_mode", value)} />)}
            </Chips></>}
            <Chips><Chip label="English" active={nextLanguage === "en"} onPress={() => setNextLanguage("en")} />
              <Chip label="हिन्दी" active={nextLanguage === "hi"} onPress={() => setNextLanguage("hi")} /></Chips>
            <View style={ms.between}><MText>Show alerts badge</MText><Switch accessibilityLabel="Show alerts badge"
              value={form.expiry_notifications} disabled={!form.editable} onValueChange={value => change("expiry_notifications", value)}
              trackColor={{ true: palette.green, false: palette.border }} /></View>
          </>}
        </Panel>}
      </View>)}</View>
    </>}
  </MShell>;
}

const styles = StyleSheet.create({
  metric: { minHeight: 59, justifyContent: "center", alignSelf: "stretch", paddingHorizontal: 8 },
  hero: { minHeight: 83, justifyContent: "center", gap: 4 },
  heroCopy: { gap: 3, maxWidth: "72%", paddingBottom: 3 },
  shopName: { fontSize: 25, lineHeight: 29, letterSpacing: -.45 },
  storefront: { position: "absolute", right: -3, width: 131, height: 119, bottom: -15 },
  meatHero: { position: "absolute", right: -2, bottom: -13 },
  notificationDot: { position: "absolute", right: 6, top: 6, width: 7, height: 7, borderRadius: 4, backgroundColor: medical.green },
  shortcut: { minHeight: 62, gap: 4, paddingVertical: 7, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  center: { textAlign: "center" },
  topPanel: { padding: 0, gap: 0 },
  topRow: { paddingHorizontal: 9, paddingVertical: 5, minHeight: 31 },
  topDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#365067" },
  rank: { backgroundColor: medical.green, width: 21, height: 21, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  secondaryRank: { backgroundColor: "#375067" },
  topAmount: { minWidth: 67, textAlign: "right" },
  topQty: { minWidth: 25, textAlign: "right" },
  chartPair: { alignItems: "stretch" },
  dot: { width: 7, height: 7, borderRadius: 4 },
  splitCompact: { flexWrap: "wrap", justifyContent: "center", columnGap: 5, rowGap: 2 },
  paymentAmount: { minWidth: 63, textAlign: "right" },
  shopThumbnail: { width: 65, height: 56 },
});
