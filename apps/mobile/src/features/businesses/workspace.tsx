import { randomUUID } from "expo-crypto";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useRef, useState } from "react";
import { Switch } from "react-native";

import { api, clearAccount, saveLanguage, signOut, useAccount } from "../../core/api";
import { CategoryPicker, categoryDesign, useCategories, type WorkspaceProfile } from "./business-categories";
import { MedicalCatalogue } from "../verticals/retail/medical-catalogue";
import { isGarage, isGoods, isGrocery, type MedicalLocation, type MedicalPage } from "../verticals/retail/medical-data";
import type { MedicalScreenOptions } from "../verticals/retail/medical-workspace";
import { RetailTheme } from "../verticals/retail/medical-ui";
import { StockProduct } from "../verticals/goods/goods-workspace";
import type { PurchaseProduct } from "./purchase-model";
import { Action, Body, Card, confirmAction, confirmSignOut, EntryRow, ErrorText, Field, Screen, TextAction, useText, WorkspaceTheme } from "../../components/ui";

type Choice = { code: string; name: string; name_hi: string };
export type Branch = { id: string; name: string; code: string; address: string; permissions: string[] };
type BranchDraft = { name: string; address: string; code: string };
type Draft = { [field: string]: unknown; first_branch?: BranchDraft; additional_branches?: BranchDraft[] };
export type Business = {
  id: string;
  name: string;
  business_type?: string;
  category_code?: string | null;
  status: string;
  plan_code?: string | null;
  subscription_status?: string;
  subscription_expires_at?: string | null;
  workspace?: WorkspaceProfile;
  registration?: Draft;
};
type Product = { id: string; name: string; manufacturer?: string; strength?: string; contribution_status?: string };

export function designFor(business: Business) {
  return categoryDesign(business.workspace?.key ?? business.category_code);
}

export function usesMedicineCatalogue(business: Business) {
  return business.workspace?.medicine_catalogue ??
    (business.category_code == null || ["pharmacy", "healthcare", "equipment", "distributor", "wholesale"].includes(business.category_code));
}

export const usesRetailWorkspace = (business: Business) => isGoods(business) || usesMedicineCatalogue(business);

export function requiresExpiry(business: Business) {
  return business.workspace?.expiry_required ?? true;
}

export type Routes = {
  Businesses: undefined;
  Onboarding: { business?: Business };
  PlanPayment: { business: Business; fromOnboarding?: boolean };
  Branches: { business: Business };
  Workspace: { business: Business; branch: Branch };
  Medicines: MedicalLocation & { medicalMode?: "add" | "scan"; garageService?: boolean };
  Inventory: { business: Business; branch: Branch };
  Purchases: MedicalLocation & { medicalAdd?: boolean; medicalProduct?: PurchaseProduct };
  Medical: MedicalLocation & { page: MedicalPage } & MedicalScreenOptions;
  Staff: { business: Business };
  Profile: undefined;
};

type Props<K extends keyof Routes> = NativeStackScreenProps<Routes, K>;

export const businessPath = (business: Business) => "/businesses/" + business.id;

export function Businesses({ navigation }: Props<"Businesses">) {
  const t = useText();
  const list = useQuery({
    queryKey: ["businesses"],
    queryFn: ({ signal }) => api<Business[]>("/businesses", { signal }),
    refetchInterval: query => query.state.data?.some(row => ["PENDING", "PROVISIONING", "MIGRATING"].includes(row.status)) ? 3500 : false,
  });
  const labels: Record<string, string> = {
    DRAFT: t("Draft", "प्रारूप"), PENDING: t("Waiting to provision", "सेटअप की प्रतीक्षा"),
    PROVISIONING: t("Creating database", "डेटाबेस बन रहा है"), MIGRATING: t("Setting up database", "डेटाबेस सेटअप"),
    ACTIVE: t("Active", "सक्रिय"), FAILED: t("Setup needs a retry", "सेटअप फिर से करें"), SUSPENDED: t("Suspended", "निलंबित"),
  };
  return <Screen title={t("Your businesses", "आपके व्यवसाय")} subtitle={t("Choose a business to open its workspace.", "कार्यस्थल खोलने के लिए व्यवसाय चुनें।")}>
    <Action icon="add-circle-outline" label={t("Register a business", "व्यवसाय पंजीकृत करें")} onPress={() => navigation.navigate("Onboarding", {})} />
    <ErrorText value={list.error} />
    {list.isLoading && <Body>{t("Loading businesses…", "व्यवसाय लोड हो रहे हैं…")}</Body>}
    {list.data?.length === 0 && <EntryRow icon="storefront-outline" title={t("No businesses yet", "अभी कोई व्यवसाय नहीं")}
      detail={t("Register a business or ask your manager to add you to a branch.", "व्यवसाय पंजीकृत करें या प्रबंधक से आपको शाखा में जोड़ने को कहें।")} />}
    {list.data?.map(row => {
      const active = row.status === "ACTIVE";
      const canContinue = ["ACTIVE", "DRAFT", "FAILED"].includes(row.status);
      const design = designFor(row);
      const planLabels: Record<string, string> = {
        free: t("Free plan", "मुफ़्त प्लान"),
        trial: t("1M Trial Offer (₹1)", "1 माह ट्रायल ऑफर (₹1)"),
        monthly: t("Monthly plan (₹199)", "मासिक प्लान (₹199)"),
        yearly: t("Yearly plan (₹2,388)", "वार्षिक प्लान (₹2,388)"),
      };
      const planLabel = row.subscription_status === "ACTIVE"
        ? (planLabels[row.plan_code ?? "monthly"] ?? t("Active plan", "सक्रिय प्लान"))
        : t("Plan required", "प्लान चुनें");
      return <WorkspaceTheme key={row.id} colors={design}><EntryRow icon={row.category_code ? design.icon : "document-text-outline"}
        title={row.name || t("Untitled registration", "बिना शीर्षक का पंजीकरण")} detail={[row.category_code && t(...design.title), labels[row.status] ?? row.status, row.registration ? planLabel : ""].filter(Boolean).join(" · ")}
        actionLabel={active ? t("Choose branch", "शाखा चुनें") : t("Continue registration", "पंजीकरण जारी रखें")}
        onPress={canContinue ? () => active ? navigation.navigate("Branches", { business: row })
          : navigation.navigate("Onboarding", { business: row }) : undefined} />
        {!!row.registration && <TextAction
          label={row.subscription_status === "ACTIVE" ? t("Manage / upgrade plan", "प्लान बदलें / देखें") : t("Choose plan & pay (UPI / Card)", "प्लान और भुगतान (UPI / कार्ड)")}
          onPress={() => navigation.navigate("PlanPayment", { business: row })} />}
      </WorkspaceTheme>;
    })}
    {list.isError && <Action quiet label={t("Retry", "फिर प्रयास करें")} onPress={() => void list.refetch()} />}
    <EntryRow icon="person-circle-outline" title={t("Profile and devices", "प्रोफ़ाइल और डिवाइस")} onPress={() => navigation.navigate("Profile")} />
    <Action quiet icon="log-out-outline" label={t("Log out", "लॉग आउट")} onPress={() => confirmSignOut()} />
  </Screen>;
}

export function Onboarding({ route, navigation }: Props<"Onboarding">) {
  const t = useText();
  const language = useAccount(s => s.language);
  const saved = route.params.business;
  const [step, setStep] = useState(saved?.status === "FAILED" ? 4 : saved?.registration?.business_type ? 2 : saved?.category_code ? 1 : 0);
  const [category, setCategory] = useState(saved?.category_code ?? "");
  const [mode, setMode] = useState(String(saved?.registration?.business_type ?? ""));
  const [draft, setDraft] = useState<Draft>({ language, mobile: "+91", ...saved?.registration });
  const [branches, setBranches] = useState<BranchDraft[]>([saved?.registration?.first_branch ?? { name: "", code: "MAIN", address: "" },
    ...(saved?.registration?.additional_branches ?? [])]);
  const [id, setId] = useState(saved?.id);
  const client = useQueryClient();
  const categories = useCategories(step < 4);
  const choices = useQuery({ queryKey: ["modes"], enabled: step === 1,
    queryFn: ({ signal }) => api<Choice[]>("/business-types", { signal }) });
  const selected = categories.data?.find(item => item.code === category);
  const needsLicence = selected?.workspace?.drug_licence_required ?? (category === saved?.category_code && saved.workspace?.drug_licence_required);
  const design = categoryDesign(selected?.workspace?.key ?? category);
  const save = useMutation({
    mutationFn: async (activate: boolean): Promise<{ savedBusiness?: Business; openPayment: boolean }> => {
      let businessId = id;
      let latestBusiness = saved;
      if (step !== 4) {
        const [first_branch, ...additional_branches] = branches.map(branch => ({
          name: branch.name.trim(), address: branch.address.trim(), code: branch.code.trim(),
        }));
        if (activate) {
          const codes = [first_branch, ...additional_branches].map(branch => branch.code);
          if (new Set(codes).size !== codes.length) throw new Error(t("Use a different code for each branch.", "हर शाखा के लिए अलग कोड रखें।"));
        }
        const data = {
          ...draft, category_code: category || undefined, business_type: mode || undefined,
          gstin: draft.gstin || null, pan: draft.pan || null,
          drug_licence_number: draft.drug_licence_number || null, first_branch, additional_branches,
        };
        const result = await api<Business>(businessId ? "/businesses/" + businessId : "/businesses", {
          method: businessId ? "PATCH" : "POST", data,
        });
        businessId = result.id;
        latestBusiness = result;
        setId(businessId);
      }
      if (activate && latestBusiness && latestBusiness.subscription_status !== "ACTIVE") {
        return { savedBusiness: latestBusiness, openPayment: true };
      }
      if (activate && businessId) await api("/businesses/" + businessId + "/activate", { method: "POST" });
      return { savedBusiness: latestBusiness, openPayment: false };
    },
    onSuccess: (outcome) => {
      if (outcome.openPayment && outcome.savedBusiness) {
        navigation.replace("PlanPayment", { business: outcome.savedBusiness, fromOnboarding: true });
      } else {
        navigation.goBack();
      }
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ["businesses"] }),
  });
  const labels: [string, string, string][] = [
    ["name", "Business name", "व्यवसाय का नाम"], ["owner_name", "Owner's name", "मालिक का नाम"],
    ["mobile", "Business phone", "व्यवसाय का फ़ोन"], ["email", "Business email", "व्यवसाय का ईमेल"],
    ["drug_licence_number", "Drug licence number", "दवा लाइसेंस नंबर"], ["gstin", "GSTIN (if applicable)", "GSTIN (यदि लागू हो)"],
    ["pan", "PAN (if required)", "PAN (यदि आवश्यक हो)"], ["address", "Business address", "व्यवसाय का पता"],
    ["city", "City", "शहर"], ["state", "State", "राज्य"], ["pin", "PIN code", "पिन कोड"],
    ["invoice_prefix", "Invoice prefix", "चालान उपसर्ग"],
  ];
  if (step === 4) return <Screen title={t("Retry workspace setup", "कार्यस्थल सेटअप फिर से करें")} subtitle={saved?.name}>
    <ErrorText value={save.error} /><Action label={t("Retry setup", "फिर प्रयास करें")} disabled={save.isPending} onPress={() => save.mutate(true)} />
  </Screen>;
  if (step === 0) return <Screen title={t("Business category", "व्यवसाय श्रेणी")}>
    <CategoryPicker selected={category} onSelect={choice => { setCategory(choice.code); setStep(1); }} />
  </Screen>;
  if (step === 1) return <Screen title={t("How do you sell?", "आप कैसे बेचते हैं?")} subtitle={selected ? (language === "hi" ? selected.name_hi : selected.name) : undefined}>
    <ErrorText value={choices.error} />
    {choices.isLoading && <Body>{t("Loading options…", "विकल्प लोड हो रहे हैं…")}</Body>}
    {choices.data?.map(choice => <EntryRow key={choice.code} icon={choice.code === "RETAIL" ? "storefront-outline" : "layers-outline"}
      selected={choice.code === mode} title={language === "hi" ? choice.name_hi : choice.name}
      onPress={() => { setMode(choice.code); setStep(2); }} />)}
    {choices.isError && <Action quiet label={t("Retry", "फिर प्रयास करें")} onPress={() => void choices.refetch()} />}
    <TextAction label={t("Change category", "श्रेणी बदलें")} onPress={() => setStep(0)} />
  </Screen>;
  function updateBranch(index: number, update: Partial<BranchDraft>) {
    setBranches(current => current.map((branch, position) => position === index ? { ...branch, ...update } : branch));
  }
  return <WorkspaceTheme colors={design}><Screen key={step} title={step === 2 ? t("Business details", "व्यवसाय विवरण") : t("Set up locations", "शाखाएँ सेट करें")}
    subtitle={step === 2 ? t(...design.title) : t("Add your main location and any other branches you operate.", "मुख्य शाखा और अपनी दूसरी शाखाएँ जोड़ें।")}>
    <ErrorText value={save.error} />
    {step === 2 ? <>
      <Card>{labels.filter(([name]) => name !== "drug_licence_number" || needsLicence).map(([name, english, hindi]) =>
        <Field key={name} label={t(english, hindi)} value={String(draft[name] ?? (name === "invoice_prefix" ? "INV" : ""))}
          onChangeText={value => setDraft(current => ({ ...current, [name]: value }))} />)}</Card>
      <Action label={t("Continue to locations", "शाखाओं पर जाएँ")} trailingIcon="arrow-forward-outline" onPress={() => setStep(3)} />
      <TextAction label={t("Change category or type", "श्रेणी या प्रकार बदलें")} onPress={() => setStep(0)} />
    </> : <>
      {branches.map((branch, index) => <Card key={index}>
        <Body title>{index === 0 ? t("Main branch", "मुख्य शाखा") : t(`Branch ${index + 1}`, `शाखा ${index + 1}`)}</Body>
        <Field label={t("Branch name", "शाखा का नाम")} value={branch.name} maxLength={120} onChangeText={name => updateBranch(index, { name })} />
        <Field label={t("Branch code", "शाखा कोड")} value={branch.code} maxLength={16}
          onChangeText={code => updateBranch(index, { code: code.toUpperCase() })} />
        <Field label={t("Branch address", "शाखा का पता")} value={branch.address} maxLength={400} onChangeText={address => updateBranch(index, { address })} />
        {index === 0 && !!draft.address && <TextAction label={t("Use business address", "व्यवसाय का पता इस्तेमाल करें")}
          onPress={() => updateBranch(index, { address: String(draft.address) })} />}
        {index > 0 && <TextAction label={t(`Remove branch ${index + 1}`, `शाखा ${index + 1} हटाएँ`)}
          onPress={() => setBranches(current => current.filter((_, position) => position !== index))} />}
      </Card>)}
      {branches.length < 20 && <Action quiet icon="add-circle-outline" label={t("Add another branch", "एक और शाखा जोड़ें")}
        onPress={() => setBranches(current => [...current, { name: "", code: "", address: "" }])} />}
      <Action label={t("Continue to plan & payment", "प्लान और भुगतान पर जाएँ")} busy={save.isPending} onPress={() => save.mutate(true)} />
      <Action quiet label={t("Save draft", "प्रारूप सहेजें")} disabled={save.isPending} onPress={() => save.mutate(false)} />
      <TextAction label={t("Back to business details", "व्यवसाय विवरण पर वापस जाएँ")} disabled={save.isPending} onPress={() => setStep(2)} />
    </>}
  </Screen></WorkspaceTheme>;
}

export function Branches({ route, navigation }: Props<"Branches">) {
  const t = useText();
  const { business } = route.params;
  const [create, setCreate] = useState(false);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState({ name: "", code: "", address: "" });
  const query = useQuery({
    queryKey: ["branches", business.id], queryFn: ({ signal }) => api<Branch[]>(businessPath(business) + "/branches", { signal }),
  });
  const add = useMutation({
    mutationFn: () => api(businessPath(business) + "/branches", { method: "POST", data: {
      name: draft.name.trim(), code: draft.code.trim(), address: draft.address.trim(),
    } }),
    onSuccess: () => { setCreate(false); setDraft({ name: "", code: "", address: "" }); void query.refetch(); },
  });
  const term = search.trim().toLowerCase();
  const results = query.data?.filter(branch => [branch.name, branch.code, branch.address]
    .some(value => value.toLowerCase().includes(term)));
  return <Screen title={t("Your locations", "आपकी शाखाएँ")} subtitle={business.name}>
    <ErrorText value={query.error} />
    <ErrorText value={add.error} />
    {query.isLoading && <Body>{t("Loading branches…", "शाखाएँ लोड हो रही हैं…")}</Body>}
    {query.data && <Body title>{query.data.length === 1 ? t("1 branch", "1 शाखा") : t(`${query.data.length} branches`, `${query.data.length} शाखाएँ`)}</Body>}
    {(query.data?.length ?? 0) > 2 && <Field icon="search-outline" label={t("Find a branch", "शाखा खोजें")} value={search} onChangeText={setSearch} />}
    {results?.length === 0 && <Body>{term ? t("No matching branches.", "कोई शाखा मेल नहीं खाती।") : t("You have no assigned locations yet.", "अभी आपको कोई शाखा नहीं दी गई है।")}</Body>}
    {results?.map(branch => <EntryRow key={branch.id} icon="location-outline" title={branch.name} detail={`${branch.code} · ${branch.address}`}
      actionLabel={t("Open branch", "शाखा खोलें")} onPress={() => navigation.navigate("Workspace", { business, branch })} />)}
    {query.isError && <Action quiet label={t("Retry", "फिर प्रयास करें")} onPress={() => void query.refetch()} />}
    {!!business.registration && (create ? <Card>
      <Field label={t("Name", "नाम")} value={draft.name} onChangeText={name => setDraft({ ...draft, name })} />
      <Field label={t("Code", "कोड")} value={draft.code} onChangeText={code => setDraft({ ...draft, code: code.toUpperCase() })} />
      <Field label={t("Address", "पता")} value={draft.address} onChangeText={address => setDraft({ ...draft, address })} />
      <Action busy={add.isPending} label={t("Save branch", "शाखा सहेजें")} onPress={() => add.mutate()} />
      <TextAction disabled={add.isPending} label={t("Cancel", "रद्द करें")} onPress={() => setCreate(false)} />
    </Card> : <Action quiet icon="add-circle-outline" label={t("Add branch", "शाखा जोड़ें")} onPress={() => setCreate(true)} />)}
  </Screen>;
}

const emptyProduct = { name: "", manufacturer: "", composition: "", strength: "", dosage_form: "", pack_size: "", barcode: "" };

export function Medicines({ route, navigation }: Props<"Medicines">) {
  const { business, branch } = route.params;
  const { workshopVehicle, workshopJob, garageService } = route.params;
  if (isGoods(business)) return <RetailTheme appearance={isGarage(business) ? workshopVehicle === "car" ? "garage-car" : "garage-bike" :
    isGrocery(business) ? "grocery" : "meat-green"}>
    <StockProduct location={{ business, branch, workshopVehicle, workshopJob }} scan={route.params.medicalMode === "scan"} onBack={navigation.goBack}
      garageService={garageService} onSaved={id => garageService ? navigation.goBack() :
        navigation.replace("Medical", { business, branch, workshopVehicle, workshopJob, page: "medicine", id, action: "batch" })} />
  </RetailTheme>;
  return usesMedicineCatalogue(business) ? <MedicalCatalogue business={business} branch={branch}
    initialMode={route.params.medicalMode} onBack={navigation.goBack} /> : <ProductCatalogue route={route} />;
}

function ProductCatalogue({ route }: Pick<Props<"Medicines">, "route">) {
  const t = useText();
  const { business, branch } = route.params;
  const canCreate = branch.permissions.includes("products.create");
  const medical = usesMedicineCatalogue(business);
  const design = designFor(business);
  const addLabel = medical ? t("Add medicine manually", "दवा मैन्युअल रूप से जोड़ें") : t("Add product", "उत्पाद जोड़ें");
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [manual, setManual] = useState(false);
  const [draft, setDraft] = useState(emptyProduct);
  const [isPrivate, setPrivate] = useState(false);
  const [notice, setNotice] = useState("");
  const idempotency = useRef<{ payload: string; key: string }>(null);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const client = useQueryClient();
  const path = businessPath(business) + "/products";
  const local = useQuery({
    queryKey: ["products", business.id, branch.id, term],
    queryFn: ({ signal }) => api<Product[]>(`${path}?branch_id=${branch.id}&q=${encodeURIComponent(term)}`, { signal }),
  });
  const central = useQuery({
    queryKey: ["master", term], enabled: medical && term.length >= 2,
    queryFn: ({ signal }) => api<Product[]>("/medicines/search?q=" + encodeURIComponent(term), { signal }),
  });
  const add = useMutation({
    mutationFn: (data: object) => {
      const payload = JSON.stringify(data);
      if (idempotency.current?.payload !== payload) idempotency.current = { payload, key: randomUUID() };
      return api<Product>(path, { method: "POST", data, idempotency: idempotency.current.key });
    },
    onSuccess: () => {
      idempotency.current = null;
      setNotice(t("Product saved to your business.", "उत्पाद आपके व्यवसाय में सहेजा गया।"));
      setManual(false);
      setDraft(emptyProduct);
      void client.invalidateQueries({ queryKey: ["products", business.id] });
    },
  });
  const fields = [
    ["name", "Name", "नाम"], ["manufacturer", "Manufacturer", "निर्माता"], ["composition", "Composition", "संरचना"],
    ["strength", "Strength", "शक्ति"], ["dosage_form", "Dosage form", "दवा का रूप"],
    ["pack_size", "Pack size", "पैक का आकार"], ["barcode", "Barcode", "बारकोड"],
  ] as const;
  return <Screen title={t(...design.catalogue)} subtitle={branch.name}>
    <ErrorText value={add.error} />{notice && <Body>{notice}</Body>}
    {manual ? <Card>
      <Body title>{addLabel}</Body>
      {fields.filter(([key]) => medical || ["name", "manufacturer", "pack_size", "barcode"].includes(key))
        .map(([key, english, hindi]) => <Field key={key} label={t(english, hindi)} value={draft[key]}
        onChangeText={value => setDraft({ ...draft, [key]: value })} />)}
      {medical && <><Body>{t("Keep this product private", "इस उत्पाद को निजी रखें")}</Body>
        <Switch accessibilityLabel={t("Keep product private", "उत्पाद निजी रखें")} value={isPrivate} onValueChange={setPrivate} /></>}
      <Action label={t("Save product", "उत्पाद सहेजें")} disabled={add.isPending || draft.name.trim().length < 2}
        onPress={() => add.mutate({ branch_id: branch.id, private: !medical || isPrivate,
          identity: Object.fromEntries(Object.entries(draft).filter(([, value]) => value.trim()).map(([key, value]) => [key, value.trim()])) })} />
      <Action quiet label={t("Back to search", "खोज पर वापस")} onPress={() => setManual(false)} />
    </Card> : <>
      <Field label={t("Search by name or barcode", "नाम या बारकोड से खोजें")} value={text} onChangeText={setText} />
      {canCreate && <Action icon="add-circle-outline" label={addLabel} onPress={() => { setNotice(""); setManual(true); }} />}
      <Card><Body title>{t("Your products", "आपके उत्पाद")}</Body>
        <ErrorText value={local.error} />
        {local.isLoading && <Body>{t("Searching…", "खोज जारी है…")}</Body>}
        {local.data?.length === 0 && <Body>{t("No matching products.", "कोई उत्पाद नहीं मिला।")}</Body>}
        {local.data?.map(item => <Body key={item.id}>{[item.name, item.strength, item.manufacturer, item.contribution_status].filter(Boolean).join(" · ")}</Body>)}
      </Card>
      {medical && term.length >= 2 && <Card><Body title>{t("Verified medicine catalogue", "सत्यापित दवा सूची")}</Body>
        <ErrorText value={central.error} />
        {central.isLoading && <Body>{t("Searching…", "खोज जारी है…")}</Body>}
        {central.data?.length === 0 && <Body>{t("No verified match found.", "कोई सत्यापित दवा नहीं मिली।")}</Body>}
        {central.data?.map(item => <Card key={item.id}>
          <Body title>{item.name}</Body>{!!(item.strength || item.manufacturer) && <Body>{[item.strength, item.manufacturer].filter(Boolean).join(" · ")}</Body>}
          {canCreate && <Action quiet label={t("Add to my products", "मेरे उत्पादों में जोड़ें")} disabled={add.isPending}
            onPress={() => add.mutate({ branch_id: branch.id, master_medicine_id: item.id })} />}
        </Card>)}
      </Card>}
    </>}
  </Screen>;
}

type Device = { id: string; device_name: string; current: boolean; last_used_at: string };
type ProfileData = { full_name: string; email: string; mobile: string };

export function Profile() {
  const t = useText();
  const client = useQueryClient();
  const [deactivating, setDeactivating] = useState(false);
  const [password, setPassword] = useState("");
  const profile = useQuery({ queryKey: ["profile"], queryFn: ({ signal }) => api<ProfileData>("/auth/me", { signal }) });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: ({ signal }) => api<Device[]>("/auth/sessions", { signal }) });
  const revoke = useMutation({
    mutationFn: (session?: Device) => api(session ? "/auth/sessions/" + session.id : "/auth/sessions", { method: "DELETE" }),
    onSuccess: async (_, session) => {
      if (!session || session.current) { await clearAccount(); client.clear(); }
      else await sessions.refetch();
    },
  });
  const deactivate = useMutation({
    mutationFn: () => api("/auth/deactivate", { method: "POST", data: { password } }),
    onSuccess: async () => { await clearAccount(); client.clear(); },
  });
  const confirm = (session?: Device) => confirmAction(t("Sign out?", "साइन आउट करें?"),
    session ? session.device_name : t("Sign out every device on this account.", "इस खाते के सभी डिवाइस से साइन आउट करें।"),
    [{ text: t("Cancel", "रद्द करें"), style: "cancel" },
      { text: t("Sign out", "साइन आउट"), style: "destructive", onPress: () => revoke.mutate(session) }]);
  return <Screen title={t("Profile and devices", "प्रोफ़ाइल और डिवाइस")}>
    <ErrorText value={profile.error || sessions.error || revoke.error} />
    <Card>
      {profile.data && <><Body title>{profile.data.full_name}</Body><Body>{profile.data.email}</Body><Body>{profile.data.mobile}</Body></>}
      <Action quiet icon="log-out-outline" label={t("Log out (this device)", "इस डिवाइस से लॉग आउट करें")}
        onPress={() => void signOut().finally(() => client.clear())} />
    </Card>
    <Card><Body title>{t("Language", "भाषा")}</Body>
      <Action quiet label="English" onPress={() => void saveLanguage("en")} />
      <Action quiet label="हिन्दी" onPress={() => void saveLanguage("hi")} />
    </Card>
    <Body title>{t("Active devices", "सक्रिय डिवाइस")}</Body>
    {sessions.data?.map(session => <Card key={session.id}><Body title>{session.device_name}</Body>
      <Body>{session.current ? t("This device", "यह डिवाइस") : t("Other device", "अन्य डिवाइस")}</Body>
      <Action quiet disabled={revoke.isPending} label={t("Sign out", "साइन आउट")} onPress={() => confirm(session)} />
    </Card>)}
    <Action quiet disabled={revoke.isPending} label={t("Sign out all devices", "सभी डिवाइस से साइन आउट")} onPress={() => confirm()} />
    {deactivating ? <Card>
      <ErrorText value={deactivate.error} />
      <Field label={t("Current password", "वर्तमान पासवर्ड")} value={password} onChangeText={setPassword} secureTextEntry />
      <Action disabled={!password || deactivate.isPending} label={t("Deactivate account", "खाता निष्क्रिय करें")} onPress={() => confirmAction(
        t("Deactivate this account?", "यह खाता निष्क्रिय करें?"),
        t("You will be signed out on all devices.", "सभी डिवाइस से साइन आउट हो जाएगा।"),
        [{ text: t("Cancel", "रद्द करें"), style: "cancel" },
          { text: t("Deactivate", "निष्क्रिय करें"), style: "destructive", onPress: () => deactivate.mutate() }],
      )} />
      <Action quiet label={t("Cancel", "रद्द करें")} onPress={() => { setPassword(""); setDeactivating(false); }} />
    </Card> : <Action quiet label={t("Deactivate account", "खाता निष्क्रिय करें")} onPress={() => setDeactivating(true)} />}
  </Screen>;
}
