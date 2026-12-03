import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api, apiRoot } from "../../core/api";
import {
  openRazorpayCheckout,
  type RazorpayMethodChoice,
} from "../../core/razorpay-checkout";
import {
  Action,
  Body,
  Card,
  EntryRow,
  ErrorText,
  Screen,
  TextAction,
  usePalette,
  useText,
} from "../../components/ui";
import type { Business, Routes } from "./workspace";

export type SubscriptionPlan = {
  code: string;
  name: string;
  name_hi: string;
  description: string;
  interval: "FREE" | "TRIAL" | "MONTHLY" | "YEARLY";
  amount_paise: number;
  amount_inr: number;
  duration_days: number;
  is_free: boolean;
  active: boolean;
  sort_order: number;
};

type PlansResponse = {
  plans: SubscriptionPlan[];
  free_plan_limit: number;
  free_businesses_used: number;
  free_plan_available: boolean;
  trial_plan_limit: number;
  trial_businesses_used: number;
  trial_plan_available: boolean;
};

type CreateOrderResponse = {
  order_id: string;
  amount: number;
  currency: string;
  receipt: string;
  key_id: string;
};

type VerifyPaymentResponse = {
  verified: boolean;
  status: string;
  order_id: string;
  payment_id: string;
  plan_code: string;
  subscription_status: string;
};

const inrCurrency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export function PlanCheckout({ route, navigation }: NativeStackScreenProps<Routes, "PlanPayment">) {
  const t = useText();
  const p = usePalette();
  const client = useQueryClient();
  const { business, fromOnboarding } = route.params;

  const plansQuery = useQuery({
    queryKey: ["plans"],
    queryFn: ({ signal }) => api<PlansResponse>("/plans", { signal }),
  });

  const plans = plansQuery.data?.plans ?? [];
  const freeAllowed = plansQuery.data?.free_plan_available ?? false;
  const trialAllowed = plansQuery.data?.trial_plan_available ?? false;

  const [selectedPlanCode, setSelectedPlanCode] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<RazorpayMethodChoice>("UPI");
  const [notice, setNotice] = useState("");
  const [completedMessage, setCompletedMessage] = useState("");

  useEffect(() => {
    if (!plans.length) return;
    const currentValid = plans.find(
      (plan) =>
        plan.code === selectedPlanCode &&
        !(plan.is_free && !freeAllowed) &&
        !(plan.interval === "TRIAL" && !plan.is_free && !trialAllowed),
    );
    if (currentValid) return;
    const preferred =
      (trialAllowed ? plans.find((plan) => plan.interval === "TRIAL" && !plan.is_free) : undefined) ??
      (freeAllowed ? plans.find((plan) => plan.is_free) : undefined) ??
      plans.find((plan) => plan.interval === "MONTHLY") ??
      plans[0];
    if (preferred) setSelectedPlanCode(preferred.code);
  }, [plans, freeAllowed, trialAllowed, selectedPlanCode]);

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.code === selectedPlanCode),
    [plans, selectedPlanCode],
  );

  async function ensureProvisionTriggered() {
    if (business.status === "DRAFT" || business.status === "FAILED") {
      await api("/businesses/" + business.id + "/activate", { method: "POST" });
    }
    await client.invalidateQueries({ queryKey: ["businesses"] });
    await client.invalidateQueries({ queryKey: ["plans"] });
  }

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      setNotice("");
      setCompletedMessage("");
      if (!selectedPlan) {
        throw new Error(t("Select a subscription plan first.", "पहले एक प्लान चुनें।"));
      }

      if (selectedPlan.is_free) {
        if (!freeAllowed) {
          throw new Error(
            t(
              "Your 1 Free Plan allowance is already used. Select Trial (₹1), Monthly (₹199), or Yearly (₹2,388).",
              "आपका 1 मुफ़्त प्लान पहले से उपयोग हो चुका है। ₹1 ट्रायल, ₹199 मासिक या ₹2,388 वार्षिक प्लान चुनें।",
            ),
          );
        }
        await api("/payments/activate-free", {
          method: "POST",
          data: { business_id: business.id, plan_code: selectedPlan.code },
        });
        await ensureProvisionTriggered();
        return t(
          "Free Plan activated! Your business workspace is being prepared.",
          "मुफ़्त प्लान सक्रिय हो गया! आपका कार्यस्थल तैयार हो रहा है।",
        );
      }

      if (selectedPlan.interval === "TRIAL" && !trialAllowed) {
        throw new Error(
          t(
            "Your ₹1 Trial Offer is already used. Select Monthly (₹199) or Yearly (₹2,388).",
            "₹1 ट्रायल ऑफर पहले से उपयोग हो चुका है। कृपया ₹199 मासिक या ₹2,388 वार्षिक प्लान चुनें।",
          ),
        );
      }

      const order = await apiRoot<CreateOrderResponse>("/api/create-order", {
        method: "POST",
        data: {
          amount: selectedPlan.amount_paise,
          currency: "INR",
          plan_code: selectedPlan.code,
          business_id: business.id,
          payment_method: paymentMethod,
          receipt: `biz_${business.id.slice(0, 8)}_${Date.now().toString().slice(-6)}`,
        },
      });

      const keyId = order.key_id || process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID || "";
      if (!keyId) {
        throw new Error(
          t("Razorpay Key ID is missing from configuration.", "Razorpay Key ID कॉन्फ़िगर नहीं है।"),
        );
      }

      const registration = (business.registration ?? {}) as Record<string, unknown>;
      const outcome = await openRazorpayCheckout({
        keyId,
        orderId: order.order_id,
        amountPaise: order.amount,
        currency: order.currency,
        businessName: business.name || "Smart Medical ERP",
        description: `${selectedPlan.name} (${paymentMethod})`,
        method: paymentMethod,
        prefill: {
          name: typeof registration.owner_name === "string" ? registration.owner_name : "",
          email: typeof registration.email === "string" ? registration.email : "",
          contact: typeof registration.mobile === "string" ? registration.mobile : "",
        },
      });

      if (outcome.status === "cancelled") {
        setNotice(
          t(
            "Payment window closed. You can retry with UPI or Card anytime.",
            "भुगतान रद्द किया गया। आप UPI या कार्ड से फिर प्रयास कर सकते हैं।",
          ),
        );
        return null;
      }

      if (outcome.status === "failed") {
        await api("/payments/failed", {
          method: "POST",
          data: { razorpay_order_id: order.order_id, reason: outcome.reason },
        }).catch(() => {});
        throw new Error(outcome.reason);
      }

      if (outcome.status === "unsupported") {
        throw new Error(outcome.message);
      }

      await apiRoot<VerifyPaymentResponse>("/api/verify-payment", {
        method: "POST",
        data: {
          razorpay_order_id: outcome.razorpay_order_id,
          razorpay_payment_id: outcome.razorpay_payment_id,
          razorpay_signature: outcome.razorpay_signature,
          business_id: business.id,
          plan_code: selectedPlan.code,
          payment_method: paymentMethod,
        },
      });

      await ensureProvisionTriggered();
      return t(
        `Payment verified (${paymentMethod})! Your ${selectedPlan.name} is now active.`,
        `भुगतान सत्यापित (${paymentMethod})! आपका ${selectedPlan.name_hi} सक्रिय है।`,
      );
    },
    onSuccess: (message) => {
      if (message) {
        setCompletedMessage(message);
      }
    },
  });

  return (
    <Screen
      title={t("Choose plan & pay", "प्लान चुनें और भुगतान करें")}
      subtitle={business.name || t("Complete setup for your shop", "अपनी दुकान का सेटअप पूरा करें")}
    >
      <ErrorText value={plansQuery.error || checkoutMutation.error} />

      {!!notice && (
        <Card>
          <Body>{notice}</Body>
        </Card>
      )}

      {!!completedMessage && (
        <Card>
          <Body title>{t("Subscription active", "सदस्यता सक्रिय")}</Body>
          <Body>{completedMessage}</Body>
          <Action
            icon="arrow-forward-outline"
            label={t("Go to my businesses", "मेरे व्यवसाय खोलें")}
            onPress={() => navigation.popToTop()}
          />
        </Card>
      )}

      {!completedMessage && (
        <>
          {plansQuery.isLoading && <Body>{t("Loading plans…", "प्लान लोड हो रहे हैं…")}</Body>}

          {plans.map((plan) => {
            const isSelected = plan.code === selectedPlanCode;
            const isTrial = plan.interval === "TRIAL" && !plan.is_free;
            const disabledFree = plan.is_free && !freeAllowed;
            const disabledTrial = isTrial && !trialAllowed;
            const disabled = disabledFree || disabledTrial;
            const priceLabel = plan.is_free
              ? t("₹0 · 1 Free Plan (Admin)", "₹0 · 1 मुफ़्त प्लान")
              : isTrial
              ? `${inrCurrency.format(plan.amount_inr)} · ${t("1 Month Offer", "1 माह ऑफर")}`
              : `${inrCurrency.format(plan.amount_inr)} / ${plan.interval === "YEARLY" ? t("year", "वर्ष") : t("month", "माह")}`;
            const detail = disabledFree
              ? t("1 Free Plan already used on another shop", "आप 1 मुफ़्त प्लान पहले से उपयोग कर चुके हैं")
              : disabledTrial
              ? t("₹1 Trial Offer already used — choose Monthly (₹199) or Yearly (₹2,388)", "₹1 ट्रायल पहले से उपयोग हो चुका है — ₹199 मासिक या ₹2,388 वार्षिक चुनें")
              : `${priceLabel} · ${plan.description}`;

            return (
              <EntryRow
                key={plan.code}
                icon={
                  plan.is_free
                    ? "gift-outline"
                    : isTrial
                    ? "flash-outline"
                    : plan.interval === "YEARLY"
                    ? "sparkles-outline"
                    : "calendar-outline"
                }
                selected={isSelected}
                title={`${t(plan.name, plan.name_hi)} — ${plan.is_free ? t("Free", "मुफ़्त") : inrCurrency.format(plan.amount_inr)}`}
                detail={detail}
                onPress={disabled ? undefined : () => setSelectedPlanCode(plan.code)}
              />
            );
          })}

          {selectedPlan && !selectedPlan.is_free && (
            <Card>
              <Body title>{t("Select payment option (In-App Modal)", "भुगतान विकल्प चुनें")}</Body>
              <Text style={[styles.hint, { color: p.muted }]}>
                {t(
                  "No page redirect — Razorpay UPI or Card checkout opens right inside this screen.",
                  "कोई रीडायरेक्ट नहीं — UPI या कार्ड भुगतान यहीं मोडल में होगा।",
                )}
              </Text>
              <EntryRow
                icon="flash-outline"
                selected={paymentMethod === "UPI"}
                title="UPI"
                detail={t("GPay, PhonePe, Paytm, BHIM or QR Code", "GPay, PhonePe, Paytm या QR से भुगतान")}
                onPress={() => setPaymentMethod("UPI")}
              />
              <EntryRow
                icon="card-outline"
                selected={paymentMethod === "CARD"}
                title={t("Debit / Credit / RuPay Card", "डेबिट / क्रेडिट / RuPay कार्ड")}
                detail={t("Visa, Mastercard, RuPay with instant OTP", "Visa, Mastercard, RuPay कार्ड")}
                onPress={() => setPaymentMethod("CARD")}
              />
            </Card>
          )}

          {selectedPlan && (
            <Action
              icon={selectedPlan.is_free ? "checkmark-circle-outline" : "shield-checkmark-outline"}
              busy={checkoutMutation.isPending}
              disabled={
                (selectedPlan.is_free && !freeAllowed) ||
                (selectedPlan.interval === "TRIAL" && !selectedPlan.is_free && !trialAllowed)
              }
              label={
                selectedPlan.is_free
                  ? t("Activate Free Plan (₹0)", "मुफ़्त प्लान सक्रिय करें (₹0)")
                  : t(
                      `Pay ${inrCurrency.format(selectedPlan.amount_inr)} via ${paymentMethod}`,
                      `${paymentMethod} से ${inrCurrency.format(selectedPlan.amount_inr)} भुगतान करें`,
                    )
              }
              onPress={() => checkoutMutation.mutate()}
            />
          )}

          {fromOnboarding && (
            <TextAction
              label={t("Finish later in Businesses", "बाद में व्यवसाय सूची से पूरा करें")}
              disabled={checkoutMutation.isPending}
              onPress={() => navigation.popToTop()}
            />
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 13, lineHeight: 19 },
});
