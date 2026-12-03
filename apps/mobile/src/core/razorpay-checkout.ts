import { NativeModules, Platform } from "react-native";

export type RazorpayMethodChoice = "UPI" | "CARD";

export interface RazorpayModalParams {
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  businessName: string;
  description: string;
  method: RazorpayMethodChoice;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
}

export type RazorpayModalOutcome =
  | {
      status: "success";
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    }
  | { status: "cancelled" }
  | { status: "failed"; reason: string; code?: string }
  | { status: "unsupported"; message: string };

type NativeRazorpayBridge = {
  open: (options: {
    keyId: string;
    orderId: string;
    amountPaise: number;
    currency: string;
    businessName: string;
    description: string;
    method: RazorpayMethodChoice;
    prefillName?: string;
    prefillEmail?: string;
    prefillContact?: string;
  }) => Promise<RazorpayModalOutcome>;
};

/** Native Android in-app Razorpay checkout modal (falls back cleanly if unavailable). */
export async function openRazorpayCheckout(params: RazorpayModalParams): Promise<RazorpayModalOutcome> {
  const nativeModule = NativeModules.RazorpayCheckout as NativeRazorpayBridge | undefined;
  if (Platform.OS === "android" && nativeModule?.open) {
    return nativeModule.open({
      keyId: params.keyId,
      orderId: params.orderId,
      amountPaise: params.amountPaise,
      currency: params.currency,
      businessName: params.businessName,
      description: params.description,
      method: params.method,
      prefillName: params.prefill?.name ?? "",
      prefillEmail: params.prefill?.email ?? "",
      prefillContact: params.prefill?.contact ?? "",
    });
  }
  return {
    status: "unsupported",
    message:
      "Use the standalone Android build (or browser app at http://localhost:8000) to open Razorpay UPI & Card checkout.",
  };
}
