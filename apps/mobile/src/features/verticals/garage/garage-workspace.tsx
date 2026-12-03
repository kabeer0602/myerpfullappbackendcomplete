import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { api } from "../../../core/api";
import {
  branchParams, has, locationKey, recentDates, refreshMedical, stockLabel, useReport, useSettings, useStockSummary, useWriteKey,
  type MedicalLocation, type MedicalPage, type VehicleType,
} from "../retail/medical-data";
import { useMedicalProducts, useSearch } from "../retail/medical-sales";
import {
  Bars, Chip, Chips, dateLabel, GarageArt, Glyph, Gradient, IconButton, indiaDay, MButton, MField, money, MShell,
  ms, MStatus, MText, number, Panel, ProductIcon, Section, Tag, useRetailPalette,
} from "../retail/medical-ui";
import type { PurchaseProduct } from "../../businesses/purchase-model";
import { confirmAction, confirmSignOut, Icon, type IconName } from "../../../components/ui";
import { jobPath, jobStatusLabel, useWorkshopJob, useWorkshopJobs, type JobStatus, type JobTab, type WorkshopJob } from "./workshop-data";

function GarageMetric({ title, value, icon, tone = "card", onPress }: {
  title: string; value: string; icon: IconName; tone?: "card" | "green" | "warning" | "danger"; onPress?: () => void;
}) {
  const palette = useRetailPalette();
  const tint = tone === "warning" ? palette.yellow : tone === "danger" ? palette.red : palette.green;
  return <Panel tone={tone} style={[ms.fill, styles.metric]} onPress={onPress} label={onPress ? title : undefined}>
    <Icon name={icon} size={19} color={tint} />
    <MText size={10} tone="muted" lines={2}>{title}</MText>
    <MText size={17} bold lines={2}>{value}</MText>
  </Panel>;
}

export function GarageHome({ location, onVehicleChange, onBack, onProfile, open, onPurchase }: {
  location: MedicalLocation; onVehicleChange: (value: VehicleType) => void; onBack: () => void; onProfile: () => void;
  open: (page: MedicalPage, tab?: JobTab) => void; onPurchase: (add: boolean) => void;
}) {
  const palette = useRetailPalette();
  const jobs = useWorkshopJobs(location);
  const stock = useStockSummary(location);
  const settings = useSettings(location);
  const today = indiaDay();
  const daily = useReport(location, 1, today);
  const weekly = useReport(location, 7, today);
  const monthly = useReport(location, Number(today.slice(-2)), today);
  const summary = jobs.data?.pages[0];
  const dates = recentDates(7);
  const values = new Map(weekly.data?.daily.map(row => [row.date, Number(row.amount)]));
  const canReport = has(location, "sales.reports");
  const canJob = has(location, "sales.view");
  const canStock = has(location, "inventory.view") && has(location, "products.view");
  const vehicle = location.workshopVehicle ?? "bike";
  const actions: { name: string; icon: IconName; show: boolean; action: () => void; primary?: boolean }[] = [
    { name: "Service Mode", icon: "build-outline", show: has(location, "sales.create"), action: () => open("shop"), primary: true },
    { name: "Add Stock", icon: "cube-outline", show: has(location, "purchases.create"), action: () => onPurchase(true) },
    { name: "Inventory", icon: "layers-outline", show: canStock, action: () => open("inventory") },
    { name: "Reports", icon: "bar-chart-outline", show: canReport, action: () => open("reports") },
  ];
  return <MShell title="My Garage" subtitle={vehicle === "car" ? "Car Repair ERP / POS" : "Bike Repair ERP / POS"} branded onBack={onBack}
    headerAction={<View style={ms.row}>
      {(canJob || canStock) && <IconButton name="notifications-outline" label="Alerts" color={palette.yellow} onPress={() => open("alerts")} />}
      <IconButton name="person-circle-outline" label="Profile and devices" color={palette.mint} onPress={onProfile} />
      <IconButton name="log-out-outline" label="Log out" color={palette.mint} onPress={() => confirmSignOut()} />
    </View>}>
    {(!settings.data?.workshop_mode || settings.data.workshop_mode === "both") && <View style={ms.row}>
      <Chip label="Bike Garage" icon="bicycle" active={vehicle === "bike"} onPress={() => onVehicleChange("bike")} />
      <Chip label="Car Garage" icon="car-sport-outline" active={vehicle === "car"} onPress={() => onVehicleChange("car")} />
    </View>}
    <Panel tone="warning" style={styles.hero}>
      <Gradient kind="button" />
      <GarageArt size={153} style={styles.heroArt} />
      <View style={styles.heroCopy}>
        <MText bold size={21} lines={2}>{settings.data?.name ?? location.business.name}</MText>
        <Pressable accessibilityRole="button" accessibilityLabel="Switch branch" onPress={onBack} style={ms.row}>
          <Icon name="location" color="#FFDF93" size={15} />
          <MText style={ms.fill} size={11} lines={2}>{settings.data?.address ?? location.branch.address}</MText>
        </Pressable>
      </View>
    </Panel>
    <MStatus error={jobs.error || stock.error || daily.error || weekly.error || settings.error} />
    {canReport && <View style={ms.row}>
      <GarageMetric title="Today's Sales" value={money(daily.data?.total)} icon="bar-chart-outline" tone="green" onPress={() => open("daily")} />
      <GarageMetric title="This Month" value={money(monthly.data?.total)} icon="calendar-outline" tone="warning" onPress={() => open("reports")} />
    </View>}
    {(canJob || canStock) && <View style={[ms.row, styles.metrics]}>
      {canJob && <>
        <GarageMetric title="Active Jobs" value={number(summary?.active)} icon="build-outline" tone="green" onPress={() => open("jobs", "active")} />
        <GarageMetric title="Pending Delivery" value={number(summary?.pickup)} icon="car-outline" onPress={() => open("jobs", "pickup")} />
      </>}
      {canStock && <GarageMetric title="Low Stock Parts" value={number(stock.data?.low)} icon="cube-outline" tone="warning" onPress={() => open("alerts")} />}
      {canJob && <GarageMetric title="Service Due" value={number(summary?.due)} icon="time-outline" tone="danger" onPress={() => open("jobs", "due")} />}
    </View>}
    {canReport && <>
      <Panel>
        <View style={ms.between}><Section title="Weekly Revenue" /><MText bold tone="mint">{money(weekly.data?.total)}</MText></View>
        <Bars labels={dates.map(date => dateLabel(date, { weekday: "short" }))} values={dates.map(date => values.get(date) ?? 0)} />
      </Panel>
      <View style={ms.list}>
        <Section title="Top Service Jobs" detail="(This Week)" action="View All" onPress={() => open("reports")} />
        <Panel style={styles.topPanel}>
          {weekly.data?.top.filter(item => item.stock_unit === "job").slice(0, 5).map((item, index) =>
            <View key={item.product_id} style={[ms.row, styles.topRow]}>
              <MText bold size={11} tone="yellow">{index + 1}</MText><Icon name="build-outline" size={15} color={palette.green} />
              <MText bold size={11} style={ms.fill} lines={1}>{item.name}</MText>
              <MText size={11}>{stockLabel(item.units, "job")}</MText>
            </View>)}
          {!weekly.data?.top.some(item => item.stock_unit === "job") && <MText size={11} tone="muted" style={styles.topRow}>No services billed this week.</MText>}
        </Panel>
      </View>
    </>}
    <Section title="Quick Actions" />
    <View style={[ms.row, styles.metrics]}>{actions.filter(action => action.show).map(action =>
      <Panel key={action.name} label={action.name} tone={action.primary ? "warning" : "green"} style={[ms.fill, styles.shortcut]} onPress={action.action}>
        {action.primary && <Gradient kind="button" />}
        <Icon name={action.icon} size={21} color={action.primary ? palette.text : palette.green} />
        <MText bold size={11} style={styles.center}>{action.name}</MText>
      </Panel>)}</View>
    <View style={ms.wrap}>
      {canJob && <><Chip label="Service Jobs" icon="build-outline" onPress={() => open("jobs")} />
        <Chip label="Service History" icon="receipt-outline" onPress={() => open("sales")} /></>}
      {has(location, "purchases.view") && <Chip label="Purchases" icon="clipboard-outline" onPress={() => onPurchase(false)} />}
      <Chip label="Settings" icon="settings-outline" onPress={() => open("settings")} />
    </View>
  </MShell>;
}

const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const jobTabs: [JobTab, string][] = [["all", "All Jobs"], ["active", "Active"], ["pickup", "Pickup"], ["due", "Service Due"], ["overdue", "Overdue"]];

export function GarageJobs({ location, onBack, onJob, initialTab = "all" }: {
  location: MedicalLocation; onBack: () => void; onJob: (id: string) => void; initialTab?: JobTab;
}) {
  const [tab, setTab] = useState<JobTab>(initialTab);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ title: "", customer: "", mobile: "", number: "", model: "", date: indiaDay(), next: "", notes: "" });
  const key = useWriteKey();
  const client = useQueryClient();
  const list = useWorkshopJobs(location, tab, useSearch(search));
  const write = has(location, "sales.create");
  const vehicle = location.workshopVehicle ?? "bike";
  const jobs = list.data?.pages.flatMap(page => page.items);
  const save = useMutation({
    mutationFn: () => {
      const data = { branch_id: location.branch.id, title: draft.title.trim(), customer: draft.customer.trim(),
        customer_mobile: draft.mobile.trim() || null, vehicle: { type: vehicle, number: draft.number.trim(), model: draft.model.trim() },
        scheduled_on: draft.date, next_service_on: draft.next || null, notes: draft.notes };
      return api<WorkshopJob>(jobPath(location), { method: "POST", data, idempotency: key.create(data) });
    },
    onSuccess: job => {
      key.reset();
      setAdding(false);
      setDraft({ title: "", customer: "", mobile: "", number: "", model: "", date: indiaDay(), next: "", notes: "" });
      void refreshMedical(client, location);
      onJob(job.id);
    },
  });
  const ready = draft.title.trim().length >= 2 && draft.customer.trim().length >= 2 && !!draft.number.trim() &&
    validDate(draft.date) && (!draft.next || validDate(draft.next)) && (!draft.mobile || /^\+?[0-9]{7,15}$/.test(draft.mobile));
  return <MShell title="My Garage" subtitle={adding ? "New Service Job" : "Service Jobs"} branded onBack={adding ? () => setAdding(false) : onBack}
    footer={write && <MButton label={adding ? "Save Service Job" : "New Service Job"} icon={adding ? "checkmark-circle" : "add-circle-outline"}
      busy={save.isPending} disabled={adding && !ready} onPress={() => adding ? save.mutate() : setAdding(true)} />}>
    <MText bold size={23}>{adding ? "Vehicle & Customer" : "Service Jobs"}</MText>
    {adding ? <Panel>
      <MStatus error={save.error} />
      {([
        ["title", "Job / service name", 160], ["customer", "Customer name", 120], ["mobile", "Customer mobile (optional)", 16],
        ["number", "Vehicle registration", 24], ["model", vehicle === "bike" ? "Bike model" : "Car model", 100],
        ["date", "Scheduled date (YYYY-MM-DD)", 10], ["next", "Next service date (optional)", 10], ["notes", "Notes (optional)", 500],
      ] as const).map(([field, label, length]) => <MField key={field} label={label} maxLength={length} value={draft[field]}
        keyboardType={field === "mobile" ? "phone-pad" : "default"} autoCapitalize={field === "number" ? "characters" : undefined}
        onChangeText={value => setDraft(current => ({ ...current, [field]: value }))} />)}
    </Panel> : <>
      <Chips>{jobTabs.map(([value, label]) => <Chip key={value} label={label} active={value === tab} onPress={() => setTab(value)} />)}</Chips>
      <MField icon="search-outline" placeholder="Search customer, job or vehicle number" value={search} onChangeText={setSearch} maxLength={160} />
      <MStatus error={list.error} loading={list.isLoading} empty={jobs?.length === 0 && "No jobs match this filter."} />
      <View style={ms.list}>{jobs?.map(job => <Panel key={job.id} style={ms.row} label={job.job_number} onPress={() => onJob(job.id)}>
        <Glyph name={job.vehicle.type === "bike" ? "bicycle" : "car-sport-outline"} />
        <View style={ms.fill}><MText bold size={12}>{job.title}</MText>
          <MText size={10} tone="muted">{job.customer} · {job.vehicle.number}</MText>
          <MText size={10} tone="muted">{job.job_number} · {dateLabel(job.scheduled_on)}</MText></View>
        <Tag tone={job.status === "CANCELLED" ? "red" : job.status === "READY" || job.status === "COMPLETED" ? "green" : "yellow"}>{jobStatusLabel[job.status]}</Tag>
      </Panel>)}</View>
      {list.hasNextPage && <MButton quiet mini label="Load more jobs" onPress={() => void list.fetchNextPage()} busy={list.isFetchingNextPage} />}
    </>}
  </MShell>;
}

export function GarageJobDetails({ location, id, onBack, onService, onBill }: {
  location: MedicalLocation; id: string; onBack: () => void; onService: (job: WorkshopJob) => void; onBill: (id: string) => void;
}) {
  const job = useWorkshopJob(location, id);
  const client = useQueryClient();
  const status = useMutation({
    mutationFn: (value: Exclude<JobStatus, "COMPLETED">) => api<WorkshopJob>(jobPath(location, id) + branchParams(location),
      { method: "PATCH", data: { status: value } }),
    onSuccess: updated => {
      client.setQueryData(["medical-workshop-job", ...locationKey(location), id], updated);
      void refreshMedical(client, location);
    },
  });
  const data = job.data;
  const canEdit = has(location, "sales.create") && data && !["COMPLETED", "CANCELLED"].includes(data.status);
  return <MShell title="My Garage" subtitle={data?.job_number ?? "Job Details"} branded onBack={onBack}
    footer={data?.bill_id ? <MButton label="View Service Bill" icon="receipt-outline" onPress={() => onBill(data.bill_id!)} /> :
      canEdit ? <MButton label="Add Services & Parts" icon="build-outline" onPress={() => onService(data)} /> : undefined}>
    <MStatus error={job.error || status.error} loading={job.isLoading} />
    {data && <>
      <Panel tone="green" style={ms.row}><GarageArt size={78} />
        <View style={ms.fill}><MText bold size={17}>{data.title}</MText><MText tone="muted" size={11}>{data.vehicle.number} · {data.vehicle.model}</MText>
          <Tag>{jobStatusLabel[data.status]}</Tag></View></Panel>
      <Panel><Section title="Customer" /><MText bold>{data.customer}</MText>
        {!!data.customer_mobile && <MButton quiet mini label={"Call " + data.customer_mobile} icon="call-outline"
          onPress={() => void Linking.openURL("tel:" + data.customer_mobile).catch(() => {})} />}
        <MText tone="muted">Scheduled {dateLabel(data.scheduled_on)}</MText>
        {!!data.next_service_on && <MText tone="muted">Next service {dateLabel(data.next_service_on)}</MText>}
        {!!data.notes && <MText>{data.notes}</MText>}
      </Panel>
      {canEdit && <Panel><Section title="Job Status" />
        <Chips>{(["OPEN", "IN_PROGRESS", "READY"] as const).map(value => <Chip key={value} label={jobStatusLabel[value]}
          active={data.status === value} onPress={() => !status.isPending && status.mutate(value)} />)}</Chips>
        <MButton quiet mini label="Cancel Job" disabled={status.isPending} onPress={() => confirmAction("Cancel this job?",
          "This removes the job from the active queue.", [{ text: "Keep Job", style: "cancel" }, { text: "Cancel Job", onPress: () => status.mutate("CANCELLED") }])} />
      </Panel>}
    </>}
  </MShell>;
}

type AlertTab = "urgent" | "due" | "low" | "pickup" | "overdue";
export function GarageAlerts({ location, onBack, onJob, onPart, onReorder }: {
  location: MedicalLocation; onBack: () => void; onJob: (id: string) => void; onPart: (id: string) => void;
  onReorder: (product: PurchaseProduct) => void;
}) {
  const [tab, setTab] = useState<AlertTab>("urgent");
  const stock = useStockSummary(location);
  const parts = useMedicalProducts(location, "", "low");
  const pickup = useWorkshopJobs(location, "pickup");
  const due = useWorkshopJobs(location, "due");
  const overdue = useWorkshopJobs(location, "overdue");
  const jobQueries = tab === "urgent" ? [pickup, due, overdue] : tab === "pickup" ? [pickup] : tab === "due" ? [due] : tab === "overdue" ? [overdue] : [];
  const jobs = jobQueries.flatMap(query => query.data?.pages.flatMap(page => page.items) ?? []);
  const uniqueJobs = Array.from(new Map(jobs.map(job => [job.id, job])).values());
  const showingParts = tab === "urgent" || tab === "low";
  const low = showingParts ? parts.data?.pages.flat() ?? [] : [];
  const more = [...jobQueries, ...(showingParts ? [parts] : [])].filter(query => query.hasNextPage);
  const counts = pickup.data?.pages[0];
  const canPurchase = has(location, "purchases.create");
  return <MShell title="My Garage" subtitle="Alerts" branded onBack={onBack}>
    <MText bold size={23}>Alerts</MText>
    <MText tone="muted" size={12}>Service reminders, deliveries and parts stock</MText>
    <View style={ms.row}>
      <GarageMetric title="Service Due" value={number(counts?.due)} icon="calendar-outline" tone="green" onPress={() => setTab("due")} />
      <GarageMetric title="Low Stock" value={number(stock.data?.low_in_stock)} icon="cube-outline" tone="warning" onPress={() => setTab("low")} />
    </View>
    <View style={ms.row}>
      <GarageMetric title="Pending Delivery" value={number(counts?.pickup)} icon="car-outline" tone="green" onPress={() => setTab("pickup")} />
      <GarageMetric title="Overdue Jobs" value={number(counts?.overdue)} icon="alert-circle-outline" tone="danger" onPress={() => setTab("overdue")} />
    </View>
    <Chips>{([["urgent", "Urgent"], ["due", "Due Today"], ["low", "Low Stock"], ["pickup", "Pending"], ["overdue", "Overdue"]] as const)
      .map(([value, label]) => <Chip key={value} label={label} active={tab === value} onPress={() => setTab(value)} />)}</Chips>
    <Section title="Actionable Alerts" />
    <MStatus error={stock.error || parts.error || pickup.error || due.error || overdue.error}
      loading={parts.isLoading || pickup.isLoading} empty={!uniqueJobs.length && !low.length && "No alerts for this view."} />
    <View style={ms.list}>
      {uniqueJobs.map(job => <Panel key={job.id} style={ms.row}>
        <Glyph name={job.status === "READY" ? "car-outline" : "calendar-outline"} tone={job.status === "READY" ? "yellow" : "green"} />
        <Pressable style={ms.fill} accessibilityRole="button" accessibilityLabel={job.job_number} onPress={() => onJob(job.id)}>
          <MText bold size={12}>{job.status === "READY" ? (job.vehicle.type === "bike" ? "Bike Pickup Pending" : "Car Pickup Pending") : job.title}</MText>
          <MText tone="muted" size={10} lines={1}>{job.customer} · {job.vehicle.number}</MText>
        </Pressable>
        <MButton mini label={job.status === "READY" && job.customer_mobile ? "Call Customer" : "View Job"}
          onPress={() => job.status === "READY" && job.customer_mobile ? void Linking.openURL("tel:" + job.customer_mobile).catch(() => {}) : onJob(job.id)} />
      </Panel>)}
      {low.map(part => <Panel key={part.id} style={ms.row}>
        <ProductIcon product={part} size={31} />
        <View style={ms.fill}><MText bold size={12} lines={2}>Low Stock: {part.name}</MText>
          <MText tone="muted" size={10}>Stock: {stockLabel(part.stock?.units, part.stock_unit)} (Min: {stockLabel(part.stock?.reorder_point ?? 0, part.stock_unit)})</MText></View>
        <MButton mini label={canPurchase ? "Reorder" : "View Part"} icon={canPurchase ? "cart-outline" : undefined}
          onPress={() => canPurchase ? onReorder(part) : onPart(part.id)} />
      </Panel>)}
    </View>
    {more.length > 0 && <MButton quiet mini label="Load more alerts" busy={more.some(query => query.isFetchingNextPage)}
      onPress={() => void Promise.all(more.map(query => query.fetchNextPage()))} />}
  </MShell>;
}

const styles = StyleSheet.create({
  hero: { minHeight: 90, justifyContent: "center", padding: 14 },
  heroCopy: { gap: 6, width: "68%" },
  heroArt: { position: "absolute", right: -10, bottom: -25 },
  metric: { minHeight: 63, padding: 8, gap: 3 },
  metrics: { alignItems: "stretch" },
  shortcut: { minHeight: 63, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  center: { textAlign: "center" },
  topPanel: { padding: 0, gap: 0 },
  topRow: { minHeight: 28, paddingHorizontal: 10, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#3B5367" },
});
