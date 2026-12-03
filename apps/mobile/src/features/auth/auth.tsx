import { useState, type ComponentProps } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { publicPost, saveLanguage, signIn, useAccount, type Tokens } from "../../core/api";
import { AuthNotice, AuthPanel, CodeEntry, Consent } from "./auth-layout";
import { CategoryPicker, categoryDesign, type Category } from "../businesses/business-categories";
import { Action, Body, EntryRow, ErrorText, Field, TextAction, usePalette, useText, type IconName } from "../../components/ui";
import { Welcome } from "./welcome";

type Page = "welcome" | "category" | "login" | "signup" | "verifyEmail" | "verifyMobile" | "otp" | "forgot" | "reset" | "language" | "settings";
type Fields = { identifier: string; full_name: string; business_name: string; country: string; mobile: string; email: string; password: string; confirm_password: string; code: string };
type VerifyPurpose = "verify_email" | "verify_mobile" | "mobile_login" | "reset_password";
type FieldOptions = Omit<ComponentProps<typeof Field>, "label" | "value" | "onChangeText">;
const defaults: Fields = { identifier: "", full_name: "", business_name: "", country: "+91", mobile: "", email: "", password: "", confirm_password: "", code: "" };
const device = Platform.OS === "web" ? "Web browser" : Platform.OS === "android" ? "Android" : "iPhone";
const registrationEmail = z.email();
const verification: Partial<Record<Page, VerifyPurpose>> = {
  verifyEmail: "verify_email", verifyMobile: "verify_mobile", otp: "mobile_login", reset: "reset_password",
};
const previous: Partial<Record<Page, Page>> = { login: "welcome", signup: "category", language: "welcome", verifyMobile: "verifyEmail", reset: "forgot" };

export function Auth({ showStatusBar }: { showStatusBar: boolean }) {
  const t = useText();
  const p = usePalette();
  const language = useAccount(state => state.language);
  const [page, setPage] = useState<Page>("welcome");
  const [category, setCategory] = useState<Category>();
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const { control, getValues, setValue, watch } = useForm<Fields>({ defaultValues: defaults });
  const code = watch("code");

  const change = (next: Page) => {
    if (busy) return;
    move(next);
  };
  const move = (next: Page) => {
    if (next === "signup" || next === "login" || next === "reset") {
      setValue("password", "");
      setValue("confirm_password", "");
    }
    setPage(next);
    setError(undefined);
    setNotice("");
    setValue("code", "");
  };
  const run = async (operation: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try { await operation(); } catch (failure) { setError(failure); }
    finally { setBusy(false); }
  };
  const field = (name: keyof Fields, label: string, options?: FieldOptions) =>
    <Controller key={page + "-" + name} control={control} name={name} render={({ field: { value, onChange, onBlur } }) =>
      <Field label={label} value={value} onChangeText={onChange} onBlur={onBlur} editable={!busy} {...options} />} />;

  const identifier = () => {
    const f = getValues();
    if (page === "verifyEmail") return f.email.trim();
    if (page === "verifyMobile") return f.country.trim() + f.mobile.trim();
    return f.identifier.trim();
  };
  const send = (purpose: VerifyPurpose) => run(async () => {
    if (!identifier()) throw new Error(t("Enter your email or mobile number.", "ईमेल या मोबाइल नंबर दर्ज करें।"));
    await publicPost("/auth/challenges", { identifier: identifier(), purpose });
    if (page === "forgot") move("reset");
    if (page === "otp") setOtpSent(true);
    setNotice(t("If eligible, a code will arrive shortly.", "योग्य होने पर कोड जल्द मिलेगा।"));
  });
  const logIn = () => run(async () => {
    const values = getValues();
    await signIn(await publicPost<Tokens>("/auth/login", {
      identifier: values.identifier.trim(), password: values.password, device_name: device,
    }));
  });
  const signup = () => run(async () => {
    const f = getValues();
    if (category && f.business_name.trim().length < 2) {
      throw new Error(t("Enter your business name.", "अपने व्यवसाय का नाम दर्ज करें।"));
    }
    const name = f.full_name.trim();
    const email = f.email.trim();
    const mobile = f.country.trim() + f.mobile.trim();
    if (name.length < 2) {
      throw new Error(t("Enter your full name.", "अपना पूरा नाम दर्ज करें।"));
    }
    if (!registrationEmail.safeParse(email).success) {
      throw new Error(t("Enter a valid email address.", "सही ईमेल पता दर्ज करें।"));
    }
    if (!/^\+[1-9][0-9]{7,14}$/.test(mobile) || !f.mobile.trim()) {
      throw new Error(t("Enter your mobile number and country code.", "अपना मोबाइल नंबर और देश कोड दर्ज करें।"));
    }
    if (f.password.length < 12 || f.password.length > 128) {
      throw new Error(t("Use a password between 12 and 128 characters.", "12 से 128 अक्षरों का पासवर्ड इस्तेमाल करें।"));
    }
    if (!f.confirm_password) {
      throw new Error(t("Enter the same password in Confirm password.", "पासवर्ड की पुष्टि के लिए वही पासवर्ड दोबारा दर्ज करें।"));
    }
    if (f.password !== f.confirm_password) {
      throw new Error(t("The passwords do not match.", "दोनों पासवर्ड मेल नहीं खाते।"));
    }
    if (!terms || !privacy) {
      throw new Error(t("Accept the terms and privacy policy to continue.", "जारी रखने के लिए नियम और गोपनीयता नीति स्वीकार करें।"));
    }
    await publicPost("/auth/signup", {
      full_name: name, email, mobile,
      password: f.password, confirm_password: f.confirm_password, accept_terms: terms, accept_privacy: privacy,
      ...(category ? { business_name: f.business_name.trim(), category_code: category.code } : {}),
    });
    setValue("password", "");
    setValue("confirm_password", "");
    move("verifyEmail");
  });
  const verify = () => run(async () => {
    const f = getValues();
    const input = { identifier: identifier(), code: f.code, purpose: verification[page] };
    if (page === "reset") {
      await publicPost("/auth/reset-password", { ...input, password: f.password, confirm_password: f.confirm_password });
      move("login");
      setNotice(t("Password updated. Sign in again.", "पासवर्ड बदल गया। फिर साइन इन करें।"));
    } else if (page === "otp") {
      await signIn(await publicPost<Tokens>("/auth/verify", { ...input, device_name: device }));
    } else {
      await publicPost("/auth/verify", { ...input, device_name: device });
      if (page === "verifyMobile") setValue("identifier", f.email.trim() || f.country.trim() + f.mobile.trim());
      move(page === "verifyEmail" ? "verifyMobile" : "login");
    }
  });

  if (page === "welcome") return <Welcome showStatusBar={showStatusBar} onLogin={() => change("login")}
    onSignup={() => change("category")} onLanguage={() => change("language")} onSettings={() => change("settings")} />;

  if (page === "category") return <AuthPanel title={t("What kind of business?", "किस तरह का व्यवसाय?")}
    subtitle={t("Choose a category to set up your workspace.", "अपना कार्यस्थल बनाने के लिए एक श्रेणी चुनें।")}
    icon="storefront-outline" onBack={() => change("welcome")}>
    <TextAction label={t("I’m joining an existing business", "मैं किसी मौजूदा व्यवसाय से जुड़ रहा हूँ")}
      onPress={() => { setCategory(undefined); change("signup"); }} />
    <CategoryPicker selected={category?.code} onSelect={choice => { setCategory(choice); change("signup"); }} />
  </AuthPanel>;

  if (page === "language" || page === "settings") return <AuthPanel
    title={page === "settings" ? t("Settings", "सेटिंग्स") : t("Language", "भाषा")}
    icon={page === "settings" ? "settings-outline" : "globe-outline"} onBack={() => change("welcome")}>
    {page === "settings" && <Body title>{t("App language", "ऐप की भाषा")}</Body>}
    <Action label="English" quiet={language !== "en"} disabled={busy} onPress={() => void run(async () => { await saveLanguage("en"); move("welcome"); })} />
    <Action label="हिन्दी" quiet={language !== "hi"} disabled={busy} onPress={() => void run(async () => { await saveLanguage("hi"); move("welcome"); })} />
    <ErrorText value={error} />
  </AuthPanel>;

  const email = field("email", t("Email address", "ईमेल पता"), {
    icon: "mail-outline", placeholder: "name@example.com", keyboardType: "email-address", autoComplete: "email",
  });
  const phone = <View style={styles.phone}>
    <View style={styles.country}>{field("country", t("Country code", "देश कोड"), { keyboardType: "phone-pad" })}</View>
    <View style={styles.number}>{field("mobile", t("Mobile number", "मोबाइल नंबर"), {
      icon: "call-outline", keyboardType: "phone-pad", autoComplete: "tel-national",
    })}</View>
  </View>;
  const password = field("password", t("Password", "पासवर्ड"), {
    icon: "lock-closed-outline", secureTextEntry: true, revealable: true,
    autoComplete: page === "login" ? "current-password" : "new-password",
    placeholder: page === "login" ? undefined : t("At least 12 characters", "कम से कम 12 अक्षर"),
  });
  const confirm = field("confirm_password", t("Confirm password", "पासवर्ड की पुष्टि करें"), {
    icon: "lock-closed-outline", secureTextEntry: true, revealable: true, autoComplete: "new-password",
  });
  const identityField = field("identifier", page === "otp" ? t("Mobile number", "मोबाइल नंबर") :
    t("Email or mobile number", "ईमेल या मोबाइल नंबर"), {
      icon: page === "otp" ? "call-outline" : "person-outline",
      keyboardType: page === "otp" ? "phone-pad" : "default",
      autoComplete: page === "otp" ? "tel" : "username",
    });
  const details: Record<Exclude<Page, "welcome" | "category" | "language" | "settings">, { title: string; subtitle: string; icon: IconName; step?: 1 | 2 | 3 }> = {
    login: {
      title: t("Welcome back", "फिर से स्वागत है"),
      subtitle: t("Sign in to your My ERP workspace.", "अपने My ERP कार्यस्थल में साइन इन करें।"), icon: "person-outline",
    },
    signup: {
      title: t("Create your account", "अपना खाता बनाएँ"),
      subtitle: t("Use the email and mobile number you’ll verify.", "वही ईमेल और मोबाइल नंबर दर्ज करें जिन्हें आप सत्यापित करेंगे।"),
      icon: "person-add-outline", step: 1,
    },
    verifyEmail: {
      title: t("Verify your email", "ईमेल सत्यापित करें"),
      subtitle: t("Enter the six-digit code from your email.", "ईमेल में मिला छह अंकों का कोड दर्ज करें।"), icon: "mail-outline", step: 2,
    },
    verifyMobile: {
      title: t("Verify your mobile", "मोबाइल सत्यापित करें"),
      subtitle: t("Enter the six-digit code sent to your mobile number.", "मोबाइल नंबर पर भेजा गया छह अंकों का कोड दर्ज करें।"),
      icon: "call-outline", step: 3,
    },
    otp: {
      title: t("Sign in with a code", "कोड से साइन इन करें"),
      subtitle: t("Use a one-time code sent to your mobile number.", "मोबाइल नंबर पर भेजे गए एक बार इस्तेमाल होने वाले कोड का प्रयोग करें।"),
      icon: "phone-portrait-outline",
    },
    forgot: {
      title: t("Recover your account", "खाता वापस पाएँ"),
      subtitle: t("Request a recovery code for your registered email or mobile.", "पंजीकृत ईमेल या मोबाइल पर रिकवरी कोड मँगाएँ।"),
      icon: "key-outline",
    },
    reset: {
      title: t("Reset your password", "पासवर्ड बदलें"),
      subtitle: t("Enter the recovery code and choose a new password.", "रिकवरी कोड दर्ज करें और नया पासवर्ड चुनें।"),
      icon: "key-outline",
    },
  };

  return <AuthPanel key={page} {...details[page]} onBack={() => change(previous[page] ?? "login")}>
    {page !== "signup" && <ErrorText value={error} />}
    {notice && <AuthNotice>{notice}</AuthNotice>}
    {page === "signup" && <>
      {category && <>
        <EntryRow icon={categoryDesign(category.workspace?.key ?? category.code).icon}
          title={language === "hi" ? category.name_hi : category.name} actionLabel={t("Change category", "श्रेणी बदलें")}
          onPress={() => change("category")} />
        {field("business_name", t("Business name", "व्यवसाय का नाम"), { icon: "storefront-outline", autoComplete: "organization", maxLength: 160 })}
      </>}
      {field("full_name", t("Full name", "पूरा नाम"), { icon: "person-outline", autoCapitalize: "words", autoComplete: "name" })}
      {phone}{email}{password}{confirm}
      <View style={[styles.agreements, { borderColor: p.line }]}>
        <Consent label={t("I accept the terms and conditions", "मैं नियम और शर्तें स्वीकार करता हूँ")} checked={terms}
          onToggle={() => setTerms(current => !current)} disabled={busy} />
        <Consent label={t("I accept the privacy policy", "मैं गोपनीयता नीति स्वीकार करता हूँ")} checked={privacy}
          onToggle={() => setPrivacy(current => !current)} disabled={busy} />
      </View>
      <ErrorText value={error} />
      <Action busy={busy} label={t("Create account", "खाता बनाएँ")} trailingIcon="arrow-forward-outline" onPress={() => void signup()} />
      <TextAction disabled={busy} label={t("Resume verification", "सत्यापन जारी रखें")} onPress={() => change("verifyEmail")} />
    </>}
    {page === "login" && <>
      {identityField}{password}
      <TextAction disabled={busy} style={styles.alignRight} label={t("Forgot password?", "पासवर्ड भूल गए?")} onPress={() => change("forgot")} />
      <Action busy={busy} label={t("Sign in", "साइन इन करें")} trailingIcon="arrow-forward-outline" onPress={() => void logIn()} />
      <View style={styles.separator}>
        <View style={[styles.rule, { backgroundColor: p.line }]} />
        <Text style={{ color: p.muted, fontSize: 12 }}>{t("or", "या")}</Text>
        <View style={[styles.rule, { backgroundColor: p.line }]} />
      </View>
      <Action quiet disabled={busy} icon="phone-portrait-outline" label={t("Use mobile code", "मोबाइल कोड का प्रयोग करें")}
        onPress={() => { setOtpSent(false); change("otp"); }} />
      <View style={styles.links}>
        <TextAction disabled={busy} label={t("Create account", "खाता बनाएँ")} onPress={() => change("category")} />
        <TextAction disabled={busy} label={t("Verify an existing account", "मौजूदा खाता सत्यापित करें")} onPress={() => change("verifyEmail")} />
      </View>
    </>}
    {page === "forgot" && <>{identityField}
      <Action busy={busy} label={t("Send recovery code", "रीसेट कोड भेजें")} trailingIcon="arrow-forward-outline"
        onPress={() => void send("reset_password")} />
    </>}
    {verification[page] && <>
      {(page === "otp" || page === "reset") && identityField}
      {page === "verifyEmail" && email}
      {page === "verifyMobile" && phone}
      {page === "otp" && !otpSent ? <Action busy={busy} label={t("Send code", "कोड भेजें")} trailingIcon="arrow-forward-outline"
        onPress={() => void send("mobile_login")} /> : <>
        <CodeEntry value={code} onChange={value => setValue("code", value)} disabled={busy} />
        {page === "reset" && <>{password}{confirm}</>}
        <Action busy={busy} disabled={code.length !== 6} trailingIcon="arrow-forward-outline"
          label={page === "reset" ? t("Update password", "पासवर्ड बदलें") : t("Verify code", "कोड सत्यापित करें")}
          onPress={() => void verify()} />
        <TextAction disabled={busy} label={t("Resend code", "दोबारा कोड भेजें")} onPress={() => void send(verification[page]!)} />
      </>}
      {page === "verifyEmail" && <TextAction disabled={busy} label={t("Continue to mobile verification", "मोबाइल सत्यापन पर जाएँ")}
        onPress={() => change("verifyMobile")} />}
    </>}
  </AuthPanel>;
}

const styles = StyleSheet.create({
  phone: { flexDirection: "row", gap: 10 },
  country: { width: 86 },
  number: { flex: 1, minWidth: 0 },
  agreements: { borderTopWidth: 1, paddingTop: 5 },
  alignRight: { alignSelf: "flex-end", marginTop: -8 },
  separator: { flexDirection: "row", alignItems: "center", gap: 11 },
  rule: { flex: 1, height: 1 },
  links: { alignItems: "center" },
});
