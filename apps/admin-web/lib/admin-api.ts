export type Summary = {
  businesses: number;
  active_businesses: number;
  users: number;
  medicines: number;
  pending_submissions: number;
  provisioning: number;
  provisioning_failed: number;
};

export type Source = {
  id: string;
  name: string;
  reference: string;
  permission_reference: string;
};

export type Category = {
  code: string;
  name: string;
  name_hi: string;
  active: boolean;
};

export type PlanInterval = "FREE" | "TRIAL" | "MONTHLY" | "YEARLY";

export type SubscriptionPlan = {
  code: string;
  name: string;
  name_hi: string;
  description: string;
  interval: PlanInterval;
  amount_paise: number;
  amount_inr: number;
  duration_days: number;
  is_free: boolean;
  active: boolean;
  sort_order: number;
};

export type PaymentRecord = {
  id: string;
  business_id: string | null;
  business_name: string | null;
  plan_code: string | null;
  razorpay_order_id: string;
  razorpay_payment_id: string | null;
  payment_method: string | null;
  amount_paise: number;
  amount_inr: number;
  currency: string;
  receipt: string;
  status: string;
  failure_reason: string | null;
  verified_at: string | null;
  created_at: string;
};

export type Admin = {
  full_name: string;
  email: string;
};

export type Candidate = {
  id: string;
  name: string;
  strength: string | null;
  manufacturer: string | null;
  pack_size: string | null;
  score: number;
};

export type Submission = {
  id: string;
  status: string;
  identity: Record<string, string | string[] | null>;
  candidates: Candidate[];
  created_at: string;
  source_reference?: string;
  source_id?: string;
};

export type Section =
  | "Overview"
  | "Review queue"
  | "Data sources"
  | "Business categories"
  | "Plans & billing";

export type Decision = "VERIFIED" | "DUPLICATE" | "REJECTED" | "CORRECTION_REQUIRED";

export class RequestError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let rotating: Promise<Response> | null = null;

/** Call the same-origin Next.js admin BFF proxy with automatic single-flight token refresh. */
export async function adminRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const access = () =>
    fetch("/api/admin/" + path, {
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers },
      cache: "no-store",
    });

  let response = await access();
  if (path !== "login" && response.status === 401) {
    rotating ??= fetch("/api/admin/refresh", { method: "POST" }).finally(() => {
      rotating = null;
    });
    const result = await rotating;
    if (result.ok) {
      response = await access();
    }
  }
  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof payload.detail === "string"
        ? payload.detail
        : Array.isArray(payload.detail)
          ? payload.detail.map((error: { msg: string }) => error.msg).join(" ")
          : "The request could not be completed.";
    throw new RequestError(response.status, message);
  }
  return payload as T;
}
