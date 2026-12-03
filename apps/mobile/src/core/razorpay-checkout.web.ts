import type { RazorpayModalOutcome, RazorpayModalParams } from "./razorpay-checkout";

type RazorpaySuccessResponse = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type RazorpayFailedEvent = {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
  };
};

type RazorpayInstance = {
  open: () => void;
  on: (event: "payment.failed", listener: (payload: RazorpayFailedEvent) => void) => void;
};

type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

const CHECKOUT_SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
let scriptLoadPromise: Promise<RazorpayConstructor> | null = null;

function ensureCheckoutScript(): Promise<RazorpayConstructor> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Browser DOM is required for Razorpay Standard Checkout."));
  }
  if (window.Razorpay) {
    return Promise.resolve(window.Razorpay);
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<RazorpayConstructor>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${CHECKOUT_SCRIPT_SRC}"]`,
    );
    const onReady = () => {
      if (window.Razorpay) resolve(window.Razorpay);
      else {
        scriptLoadPromise = null;
        reject(new Error("Razorpay Checkout SDK did not initialize."));
      }
    };
    const onError = () => {
      scriptLoadPromise = null;
      reject(new Error("Unable to load Razorpay Checkout script. Check internet access."));
    };

    if (existing) {
      existing.addEventListener("load", onReady, { once: true });
      existing.addEventListener("error", onError, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = CHECKOUT_SCRIPT_SRC;
    script.async = true;
    script.onload = onReady;
    script.onerror = onError;
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

/**
 * Open Razorpay Standard Checkout modal inline (no page redirect) with custom UPI / Card focus.
 */
export async function openRazorpayCheckout(
  params: RazorpayModalParams,
): Promise<RazorpayModalOutcome> {
  const RazorpayCtor = await ensureCheckoutScript();
  const preferredMethod = params.method === "UPI" ? "upi" : "card";
  const blockTitle =
    params.method === "UPI"
      ? "UPI (GPay, PhonePe, Paytm, QR)"
      : "Debit / Credit / RuPay Card";

  return new Promise<RazorpayModalOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: RazorpayModalOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const instance = new RazorpayCtor({
      key: params.keyId,
      amount: params.amountPaise,
      currency: params.currency,
      order_id: params.orderId,
      name: params.businessName || "Smart Medical ERP",
      description: params.description,
      redirect: false,
      prefill: {
        name: params.prefill?.name ?? "",
        email: params.prefill?.email ?? "",
        contact: params.prefill?.contact ?? "",
        method: preferredMethod,
      },
      theme: { color: "#063BF0" },
      config: {
        display: {
          blocks: {
            preferred: {
              name: blockTitle,
              instruments: [{ method: preferredMethod }],
            },
          },
          sequence: ["block.preferred"],
          preferences: {
            show_default_blocks: true,
          },
        },
      },
      modal: {
        confirm_close: true,
        ondismiss: () => finish({ status: "cancelled" }),
      },
      handler: (response: RazorpaySuccessResponse) => {
        finish({
          status: "success",
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
        });
      },
    });

    instance.on("payment.failed", (event) => {
      const msg =
        event?.error?.description ||
        event?.error?.reason ||
        "Payment failed inside Razorpay checkout.";
      finish({ status: "failed", reason: msg, code: event?.error?.code });
    });

    instance.open();
  });
}
