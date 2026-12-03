import { useQuery, type QueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRef } from "react";
import { create } from "zustand";
import { api } from "../../../core/api";
import { indiaDay } from "./medical-ui";
import type { Branch, Business } from "../../businesses/workspace";

export type VehicleType = "bike" | "car";
export type GarageMode = VehicleType | "both";
export type Vehicle = { type: VehicleType; number: string; model: string };
export type MedicalLocation = { business: Business; branch: Branch; workshopVehicle?: VehicleType; workshopJob?: string };
export type MedicalPage = "shop" | "checkout" | "inventory" | "medicine" | "alerts" | "sales" | "bill" | "reports" | "daily" | "settings" | "jobs" | "job";
export type StockUnit = "kg" | "l" | "pcs" | "tray" | "bag" | "pack" | "bottle" | "pouch" | "box" | "unit" | "set" | "job";
export const isMeat = (business: Business) => (business.workspace?.key ?? business.category_code) === "meat";
export const isGrocery = (business: Business) => (business.workspace?.key ?? business.category_code) === "grocery";
export const isGarage = (business: Business) => (business.workspace?.key ?? business.category_code) === "garage";
export const isGoods = (business: Business) => isMeat(business) || isGrocery(business) || isGarage(business);
export const meatCategories = [
  ["chicken", "Chicken"], ["mutton", "Mutton"], ["fish", "Fish"], ["eggs", "Eggs"], ["marinated", "Marinated"], ["other", "Other"],
] as const;
export const groceryCategories = [
  ["staples", "Staples"], ["oils-ghee", "Oils & Ghee"], ["snacks", "Snacks"], ["dairy", "Dairy"],
  ["beverages", "Beverages"], ["household", "Household"], ["other", "Other"],
] as const;
export const garageCategories = [
  ["services", "Services"], ["engine", "Engine"], ["brakes", "Brakes"], ["chain", "Chain & Drive"], ["electrical", "Electrical"],
  ["filters", "Filters"], ["tyres", "Tyres"], ["oils", "Oils"], ["batteries", "Batteries"], ["accessories", "Accessories"], ["other", "Other"],
] as const;
export const goodsCategories = (business: Business) => isGarage(business) ? garageCategories : isGrocery(business) ? groceryCategories : meatCategories;
export const categoryField = (business: Business) => isGarage(business) ? "garage_category" : isGrocery(business) ? "grocery_category" : "meat_category";
export const categoryLabel = (product: Product, business: Business) =>
  goodsCategories(business).find(([key]) => key === product[categoryField(business)])?.[1] ?? "Other";
export const displayUnits = (unit?: StockUnit) => unit === "kg" || unit === "l" ? 1000 : 1;
export const unitLabel = (unit?: StockUnit, quantity = 1) => {
  if (unit === "l") return "L";
  if (!unit) return "unit";
  return quantity !== 1 && !["kg", "pcs"].includes(unit) ? unit + (["box", "pouch"].includes(unit) ? "es" : "s") : unit;
};
const fractionalStockFormatter = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const integerStockFormatter = new Intl.NumberFormat("en-IN");

export function stockLabel(quantity = 0, unit?: StockUnit, suffix = true) {
  const value = quantity / displayUnits(unit);
  const formatted = (displayUnits(unit) > 1 ? fractionalStockFormatter : integerStockFormatter).format(value);
  return formatted + (suffix && unit ? " " + unitLabel(unit, quantity) : "");
}
export function totalQuantity(quantity: Partial<Record<StockUnit, number>> = {}) {
  const units = Object.keys(quantity) as StockUnit[];
  const parts = units.filter(unit => quantity[unit]).map(unit => stockLabel(quantity[unit], unit));
  return parts.join(" · ") || "0";
}
export function parseStock(value: string, unit?: StockUnit) {
  const raw = value.trim();
  if (displayUnits(unit) === 1) return /^-?\d+$/.test(raw) ? Number(raw) : NaN;
  if (!/^-?\d+(?:\.\d{1,3})?$/.test(raw)) return NaN;
  return Math.round(Number(raw) * 1000);
}
export type Product = {
  id: string; name: string; manufacturer?: string | null; strength?: string | null; dosage_form?: string | null;
  pack_size?: string | null; image?: string | null; barcode?: string | null; composition?: string | null;
  description?: string | null; item_type?: "medicine" | "medical_supply";
  shop_category?: "pain-relief" | "antibiotic" | "allergy" | "gastric" | "other" | null;
  units?: ProductUnit[];
  stock_unit?: StockUnit; meat_category?: typeof meatCategories[number][0]; grocery_category?: typeof groceryCategories[number][0];
  garage_category?: typeof garageCategories[number][0]; service_rate?: string | null; vehicle_type?: GarageMode;
  critical_stock?: boolean;
  stock?: { units: number; reserved?: number; reorder_point?: number | null; next_expiry?: string | null };
  batch?: { id: string; number: string; expiry?: string | null; mrp: string; price: string } | null;
};
export type Batch = {
  id: string; product_id: string; name: string; batch_number: string; expiry_date: string | null;
  base_units: number; reserved_base_units?: number; purchase_price: string; mrp: string;
};
export type Movement = { id: string; kind: string; delta: number; created_at: string; batch_number: string; reason?: string };
export type StockSummary = {
  products: number; units: number; low: number; expiring: number; expired: number; in_stock: number;
  low_in_stock: number; expiring_products: number;
  critical?: number; urgent?: number; out?: number; value?: string;
};
export type Payment = "CASH" | "UPI" | "CARD";
export type ProductUnit = { label: string; base_units: number; available: number };
export type CartLine = { product: Product; quantity: number; unit?: ProductUnit };
export const isService = (product: Product) => product.garage_category === "services";
export const availableQuantity = (product: Product, unit?: ProductUnit) => isService(product) ? 999 : unit?.available ?? product.stock?.units ?? 0;
const emptyCart: CartLine[] = [];
const useCarts = create<{ branches: Record<string, CartLine[]> }>(() => ({ branches: {} }));
const cartKey = (location: MedicalLocation) => [...locationKey(location), location.workshopVehicle ?? "", location.workshopJob ?? ""].join("/");
export const useCart = (location: MedicalLocation) => useCarts(state => state.branches[cartKey(location)] ?? emptyCart);
export const clearCarts = () => useCarts.setState({ branches: {} });
export function setCart(location: MedicalLocation, product?: Product, count = 0, unit?: ProductUnit) {
  const key = cartKey(location);
  useCarts.setState(({ branches }) => {
    if (!product) return { branches: { ...branches, [key]: [] } };
    const current = branches[key] ?? [];
    const available = availableQuantity(product, unit);
    const quantity = Math.min(Math.max(0, count), available, 999_999);
    const next = current.some(line => line.product.id === product.id)
      ? current.map(line => line.product.id === product.id ? { product, quantity, unit } : line).filter(line => line.quantity)
      : quantity && current.length < 100 ? [...current, { product, quantity, unit }] : current;
    return { branches: { ...branches, [key]: next } };
  });
}
export type BillItem = { product_id: string; name: string; quantity: number; amount: string; unit_price?: string; stock_unit?: StockUnit };
export type Quote = { items: BillItem[]; quote_id: string; subtotal: string; discount: string; total: string };
export type Bill = Omit<Quote, "quote_id" | "items"> & {
  id: string; invoice_number: string; customer: string; customer_mobile?: string | null; payment_method: Payment; status: "PAID" | "REFUNDED";
  vehicle?: Vehicle | null; workshop_job_id?: string | null;
  sold_on: string; created_at: string; item_count: number; items?: BillItem[];
};
export type Report = {
  total: string; profit: string; bills: number; units: number; customers: number; items_sold?: number; service_jobs?: number; hourly: number[];
  daily: { date: string; amount: string; bills: number }[];
  payments: Partial<Record<Payment, string>>; categories: Record<string, number | string>;
  quantity_totals?: Partial<Record<StockUnit, number>>;
  top: { product_id: string; name: string; units: number; amount: string; stock_unit?: StockUnit; category?: string }[];
};
export type MedicalSettings = {
  name: string; address: string; mobile: string; gstin: string; drug_licence_number: string; fssai?: string;
  payment_methods: Payment[]; receipt_size: "58 mm" | "80 mm" | "A4"; receipt_header: string;
  receipt_footer: string; expiry_notifications: boolean; auto_sync: boolean; editable: boolean;
  workshop_mode?: GarageMode; working_hours?: string;
};

export const payments: Payment[] = ["CASH", "UPI", "CARD"];
export const paymentLabel: Record<Payment, string> = { CASH: "Cash", UPI: "UPI", CARD: "Card" };
export const shopCategories = [
  ["pain-relief", "Pain Relief"], ["antibiotic", "Antibiotic"], ["allergy", "Allergy"], ["gastric", "Gastric"], ["other", "Other"],
] as const;
export const locationKey = ({ business, branch }: MedicalLocation) => [business.id, branch.id] as const;
export const branchPath = ({ business }: MedicalLocation) => "/businesses/" + business.id;
export const branchParams = ({ branch }: MedicalLocation) => "?branch_id=" + branch.id;
export const vehicleParams = ({ workshopVehicle }: MedicalLocation) => workshopVehicle ? "&vehicle_type=" + workshopVehicle : "";
export const has = ({ branch }: MedicalLocation, permission: string) => branch.permissions.includes(permission);

export function useStockSummary(location: MedicalLocation) {
  const interval = useMedicalSync(location);
  return useQuery({ queryKey: ["medical-stock-summary", ...locationKey(location)], enabled: has(location, "inventory.view"),
    refetchInterval: interval,
    queryFn: ({ signal }) => api<StockSummary>(branchPath(location) + "/inventory/summary" + branchParams(location), { signal }) });
}

export function useSettings(location: MedicalLocation) {
  return useQuery({ queryKey: ["medical-settings", ...locationKey(location)],
    queryFn: ({ signal }) => api<MedicalSettings>(branchPath(location) + "/medical-settings" + branchParams(location), { signal }) });
}

export function useMedicalSync(location: MedicalLocation) {
  return useSettings(location).data?.auto_sync === false ? false : 45_000;
}

export function useReport(location: MedicalLocation, days: number, end = indiaDay()) {
  const interval = useMedicalSync(location);
  return useQuery({ queryKey: ["medical-report", ...locationKey(location), end, days, location.workshopVehicle], enabled: has(location, "sales.reports"),
    refetchInterval: end === indiaDay() ? interval : false,
    queryFn: ({ signal }) => api<Report>(branchPath(location) + "/sales-report" + branchParams(location)
      + "&end=" + encodeURIComponent(end) + "&days=" + days + vehicleParams(location), { signal }) });
}

export function useWriteKey() {
  const ref = useRef<{ payload: string; key: string }>(null);
  return {
    create(data: object) {
      const payload = JSON.stringify(data);
      if (ref.current?.payload !== payload) ref.current = { payload, key: randomUUID() };
      return ref.current.key;
    },
    reset() { ref.current = null; },
  };
}

export function refreshMedical(client: QueryClient, location: MedicalLocation) {
  return client.invalidateQueries({ predicate: query =>
    query.queryKey.includes(location.business.id) &&
    (String(query.queryKey[0]).startsWith("medical-") || ["inventory", "products", "stock-alerts", "branch-overview", "purchases"].includes(String(query.queryKey[0]))),
  });
}

export function recentDates(days: number, end = indiaDay()) {
  const last = new Date(end + "T12:00:00+05:30").getTime();
  return Array.from({ length: days }, (_, index) => indiaDay(new Date(last - (days - 1 - index) * 86_400_000)));
}
