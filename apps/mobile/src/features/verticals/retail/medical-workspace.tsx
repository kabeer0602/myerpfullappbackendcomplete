import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { has, isGarage, isGoods, isGrocery, isMeat, useSettings, type MedicalPage, type VehicleType } from "./medical-data";
import { MedicalAlerts, MedicalInventory, MedicineDetails, type AlertFilter, type MedicineAction } from "./medical-inventory";
import { MedicalHome, MedicalPreferences, MedicalReports } from "./medical-overview";
import { BillDetail, CheckoutScreen, SalesHistory, ShopMode } from "./medical-sales";
import { RetailTheme } from "./medical-ui";
import { StockAlerts } from "../goods/goods-workspace";
import { GarageAlerts, GarageHome, GarageJobDetails, GarageJobs } from "../garage/garage-workspace";
import type { PurchaseProduct } from "../../businesses/purchase-model";
import type { JobTab } from "../garage/workshop-data";
import type { Routes } from "../../businesses/workspace";

export type MedicalScreenOptions = { id?: string; action?: MedicineAction; batch?: string; alert?: AlertFilter; jobTab?: JobTab };

export function MedicalWorkspace({ route, navigation }: NativeStackScreenProps<Routes, "Workspace">) {
  const { business } = route.params;
  if (isGarage(business)) return <GarageWorkspace route={route} navigation={navigation} />;
  return <RetailTheme appearance={isGrocery(business) ? "grocery" : isMeat(business) ? "meat-red" : "medical"}>
    <MedicalHome location={route.params} onBack={navigation.goBack} onProfile={() => navigation.navigate("Profile")}
      open={(page, options) => navigation.push("Medical", { ...route.params, page, ...options })}
      onPurchase={add => navigation.push("Purchases", { ...route.params, medicalAdd: add })} />
  </RetailTheme>;
}

function GarageWorkspace({ route, navigation }: NativeStackScreenProps<Routes, "Workspace">) {
  const settings = useSettings(route.params);
  const [selected, setSelected] = useState<VehicleType>("bike");
  const mode = settings.data?.workshop_mode;
  const workshopVehicle = mode === "car" || mode === "bike" ? mode : selected;
  const location = { ...route.params, workshopVehicle };
  return <RetailTheme appearance={workshopVehicle === "car" ? "garage-car" : "garage-bike"}>
    <GarageHome location={location} onVehicleChange={setSelected} onBack={navigation.goBack} onProfile={() => navigation.navigate("Profile")}
      open={(page, jobTab) => navigation.push("Medical", { ...location, page, jobTab })}
      onPurchase={add => navigation.push("Purchases", { ...location, medicalAdd: add })} />
  </RetailTheme>;
}

export function MedicalScreen(props: NativeStackScreenProps<Routes, "Medical">) {
  const { business, page, workshopVehicle } = props.route.params;
  const green = page === "inventory" || page === "medicine" || page === "sales" || page === "reports";
  return <RetailTheme appearance={isGarage(business) ? workshopVehicle === "car" ? "garage-car" : "garage-bike" :
    isGrocery(business) ? "grocery" : isMeat(business) ? green ? "meat-green" : "meat-red" : "medical"}>
    <MedicalContent {...props} />
  </RetailTheme>;
}

function MedicalContent({ route, navigation }: NativeStackScreenProps<Routes, "Medical">) {
  const { business, branch, page, id, action, batch, alert, workshopJob, workshopVehicle, jobTab } = route.params;
  const garage = isGarage(business);
  const location = { business, branch, workshopJob, workshopVehicle: garage ? workshopVehicle ?? "bike" : undefined };
  const open = (next: MedicalPage, options: MedicalScreenOptions = {}) => navigation.push("Medical", { ...location, page: next, ...options });
  const onBack = navigation.goBack;
  const onMedicine = (id: string, action?: MedicineAction, batch?: string) => open("medicine", { id, action, batch });
  const onReorder = (medicalProduct: PurchaseProduct) => navigation.push("Purchases", { ...location, medicalAdd: true, medicalProduct });
  switch (page) {
    case "shop": return <ShopMode location={location} onBack={onBack} onCheckout={() => open("checkout")}
      onAddService={garage && has(location, "products.create") ? () => navigation.push("Medicines", { ...location, garageService: true }) : undefined}
      onServiceDetails={garage ? id => open("medicine", { id }) : undefined} />;
    case "checkout": return <CheckoutScreen location={location} onBack={onBack}
      onAddItem={garage ? onBack : undefined}
      onFinished={id => navigation.replace("Medical", { ...location, page: "bill", id })} />;
    case "inventory": return <MedicalInventory location={location} onBack={onBack} onMedicine={onMedicine}
      onAlerts={() => open("alerts")} onProfile={() => navigation.navigate("Profile")}
      onCatalogue={medicalMode => navigation.push("Medicines", { ...location, medicalMode })} />;
    case "medicine": return id ? <MedicineDetails location={location} id={id} initialAction={action} initialBatch={batch} onBack={onBack} /> : null;
    case "alerts": return garage ? <GarageAlerts location={location} onBack={onBack}
      onJob={id => open("job", { id })} onPart={onMedicine} onReorder={onReorder} /> : isGoods(business)
      ? <StockAlerts location={location} initialFilter={alert} onBack={onBack} onProduct={onMedicine} onReorder={onReorder} />
      : <MedicalAlerts location={location} initialFilter={alert} onBack={onBack} onMedicine={onMedicine} onReorder={onReorder} />;
    case "sales": return <SalesHistory location={location} onBack={onBack} onBill={id => open("bill", { id })} />;
    case "bill": return id ? <BillDetail location={location} id={id} onBack={onBack} onHistory={() => {
      const previous = navigation.getState().routes.at(-2);
      if (previous?.name === "Medical" && (previous.params as Routes["Medical"])?.page === "sales") onBack();
      else open("sales");
    }} /> : null;
    case "reports":
    case "daily": return <MedicalReports location={location} daily={page === "daily"} onBack={onBack} onHistory={() => open("sales")} />;
    case "settings": return <MedicalPreferences location={location} onBack={onBack} onStaff={() => navigation.push("Staff", { business })} />;
    case "jobs": return garage ? <GarageJobs location={location} onBack={onBack} onJob={id => open("job", { id })} initialTab={jobTab} /> : null;
    case "job": return garage && id ? <GarageJobDetails location={location} id={id} onBack={onBack}
      onService={job => navigation.push("Medical", { ...location, page: "shop", workshopVehicle: job.vehicle.type, workshopJob: job.id })}
      onBill={id => open("bill", { id })} /> : null;
  }
}
