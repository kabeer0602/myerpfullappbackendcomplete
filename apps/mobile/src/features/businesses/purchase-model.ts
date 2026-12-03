import { randomUUID } from "expo-crypto";
import type { Product } from "../verticals/retail/medical-data";

export type Supplier = { id: string; name: string };
export type PurchaseProduct = Pick<Product, "id" | "name" | "stock_unit" | "meat_category" | "grocery_category" | "garage_category">;
export type FormLine = {
  id: string; product?: PurchaseProduct; batch_number: string; expiry_date: string; quantity: string; free_quantity: string;
  unit: string; purchase_rate: string; mrp_per_base_unit: string; discount_amount: string; tax_amount: string;
};

export const draftLine = (product?: PurchaseProduct): FormLine => ({
  id: randomUUID(), product, batch_number: "", expiry_date: "", quantity: "", free_quantity: "0", unit: "",
  purchase_rate: "", mrp_per_base_unit: "", discount_amount: "0.00", tax_amount: "0.00",
});

export function purchaseItems(lines: FormLine[], expiryRequired: boolean, invoiceNumber: string) {
  return lines.map(({ product, unit, id, ...item }) => ({
    ...item, batch_number: item.batch_number.trim() || (expiryRequired ? "" : invoiceNumber.trim()),
    expiry_date: item.expiry_date.trim() || null, product_id: product?.id, ...(unit.trim() ? { unit: unit.trim() } : {}),
  }));
}
