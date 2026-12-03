import { DarkTheme, DefaultTheme, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Manrope_700Bold } from "@expo-google-fonts/manrope/700Bold";
import { Manrope_800ExtraBold } from "@expo-google-fonts/manrope/800ExtraBold";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState, type ComponentType } from "react";
import { StyleSheet, View, useColorScheme } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { hydrate, useAccount } from "./src/core/api";
import { Auth } from "./src/features/auth/auth";
import { Workspace } from "./src/features/businesses/business-workspace";
import { LaunchScreen, launchBackground } from "./src/components/launch-screen";
import { clearCarts, isGarage, isGrocery, isMeat } from "./src/features/verticals/retail/medical-data";
import { MedicalPurchases } from "./src/features/verticals/retail/medical-purchases";
import { MedicalScreen, MedicalWorkspace } from "./src/features/verticals/retail/medical-workspace";
import { RetailTheme } from "./src/features/verticals/retail/medical-ui";
import { Inventory, StaffScreen } from "./src/features/businesses/operations";
import { Purchases } from "./src/features/businesses/purchases";
import { Action, ErrorText, font, HeaderAccountActions, Screen, usePalette, useText, WorkspaceTheme } from "./src/components/ui";
import { Branches, Businesses, designFor, Medicines, Onboarding, Profile, usesRetailWorkspace, type Business, type Routes } from "./src/features/businesses/workspace";
import { PlanCheckout } from "./src/features/businesses/plan-checkout";

const stack = createNativeStackNavigator<Routes & { SignIn: undefined }>();
const client = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: false } } });

function withWorkspaceTheme<P extends { route: { params: { business: Business } } }>(Component: ComponentType<P>) {
  return function ThemedScreen(props: P) {
    return <WorkspaceTheme colors={designFor(props.route.params.business)}><Component {...props} /></WorkspaceTheme>;
  };
}

const BranchScreen = withWorkspaceTheme(Branches);
const PlanPaymentScreen = withWorkspaceTheme(PlanCheckout);
const BusinessWorkspaceScreen = withWorkspaceTheme(Workspace);
const ProductsScreen = withWorkspaceTheme(Medicines);
const StockScreen = withWorkspaceTheme(Inventory);
const BusinessPurchaseScreen = withWorkspaceTheme(Purchases);
const TeamScreen = withWorkspaceTheme(StaffScreen);

function WorkspaceScreen(props: NativeStackScreenProps<Routes, "Workspace">) {
  return usesRetailWorkspace(props.route.params.business) ? <MedicalWorkspace {...props} /> : <BusinessWorkspaceScreen {...props} />;
}

function PurchaseScreen(props: NativeStackScreenProps<Routes, "Purchases">) {
  const location = props.route.params;
  return usesRetailWorkspace(location.business) ? <RetailTheme appearance={isGarage(location.business) ? location.workshopVehicle === "car" ? "garage-car" : "garage-bike" :
    isGrocery(location.business) ? "grocery" : isMeat(location.business) ? "meat-red" : "medical"}>
    <MedicalPurchases location={location} onBack={props.navigation.goBack}
      initiallyAdding={location.medicalAdd} initialProduct={location.medicalProduct} />
  </RetailTheme> : <BusinessPurchaseScreen {...props} />;
}

void SplashScreen.preventAutoHideAsync().catch(() => {});

function revealLaunchScreen() {
  void SplashScreen.hideAsync().catch(() => {});
}

function Root() {
  const { access, ready } = useAccount();
  const [error, setError] = useState<unknown>();
  const [launchPhase, setLaunchPhase] = useState<"intro" | "handoff" | "complete">("intro");
  const [appHasLayout, setAppHasLayout] = useState(false);
  const [fontsReady, fontError] = useFonts({
    [font.bold]: Manrope_700Bold,
    [font.display]: Manrope_800ExtraBold,
    ...Ionicons.font,
  });
  const dark = useColorScheme() === "dark";
  const p = usePalette();
  const t = useText();
  const readyForApp = (ready || error !== undefined) && (fontsReady || fontError !== null);
  const launchComplete = launchPhase === "complete";
  // Give the logo reveal the native animation layer before mounting the app screens.
  const showApp = readyForApp && launchPhase !== "intro";
  const prepareHandoff = useCallback(() => setLaunchPhase(phase => phase === "intro" ? "handoff" : phase), []);
  const markAppLayout = useCallback(() => setAppHasLayout(true), []);
  const finishLaunch = useCallback(() => setLaunchPhase("complete"), []);
  const start = () => { setError(undefined); void hydrate().catch(setError); };
  useEffect(start, []);
  useEffect(() => { if (!access) { client.clear(); clearCarts(); } }, [access]);
  const base = dark ? DarkTheme : DefaultTheme;
  const theme = { ...base, colors: { ...base.colors, primary: p.accent, card: p.bg, background: p.bg,
    border: p.line, text: p.ink, notification: p.accent } };
  return <View style={styles.root}>
    {showApp && <View style={[styles.app, { backgroundColor: p.bg }]} onLayout={markAppLayout}
      pointerEvents={launchComplete ? "auto" : "none"}
      accessibilityElementsHidden={!launchComplete} importantForAccessibility={launchComplete ? "auto" : "no-hide-descendants"}>
      {error ? <Screen title="My ERP">
        <ErrorText value={error} />
        <Action label={t("Retry connection", "कनेक्शन फिर आज़माएँ")} onPress={start} />
      </Screen> : <NavigationContainer theme={theme}>
        <stack.Navigator screenOptions={{
          headerTintColor: p.ink, headerStyle: { backgroundColor: p.bg }, headerShadowVisible: false,
          headerTitleStyle: { fontSize: 16, fontFamily: font.display },
        }}>
          {access ? <>
            <stack.Screen name="Businesses" component={Businesses} options={({ navigation }) => ({
              title: "My ERP",
              headerRight: () => <HeaderAccountActions onProfile={() => navigation.navigate("Profile")} />,
            })} />
            <stack.Screen name="Onboarding" component={Onboarding} options={{ title: t("Registration", "पंजीकरण") }} />
            <stack.Screen name="PlanPayment" component={PlanPaymentScreen} options={({ navigation }) => ({
              title: t("Plan & payment", "प्लान और भुगतान"),
              headerRight: () => <HeaderAccountActions onProfile={() => navigation.navigate("Profile")} />,
            })} />
            <stack.Screen name="Branches" component={BranchScreen} options={({ navigation }) => ({
              title: t("Locations", "शाखाएँ"),
              headerRight: () => <HeaderAccountActions onProfile={() => navigation.navigate("Profile")} />,
            })} />
            <stack.Screen name="Workspace" component={WorkspaceScreen} options={({ route, navigation }) => ({
              title: t("Workspace", "कार्यस्थल"), headerShown: !usesRetailWorkspace(route.params.business),
              headerRight: !usesRetailWorkspace(route.params.business)
                ? () => <HeaderAccountActions onProfile={() => navigation.navigate("Profile")} />
                : undefined,
            })} />
            <stack.Screen name="Medical" component={MedicalScreen} options={{ headerShown: false }} />
            <stack.Screen name="Medicines" component={ProductsScreen} options={({ route }) => ({
              title: t("Catalogue", "उत्पाद सूची"), headerShown: !usesRetailWorkspace(route.params.business),
            })} />
            <stack.Screen name="Inventory" component={StockScreen} options={{ title: t("Stock", "स्टॉक") }} />
            <stack.Screen name="Purchases" component={PurchaseScreen} options={({ route }) => ({
              title: t("Purchases", "खरीद"), headerShown: !usesRetailWorkspace(route.params.business),
            })} />
            <stack.Screen name="Staff" component={TeamScreen} options={{ title: t("Team", "टीम") }} />
            <stack.Screen name="Profile" component={Profile} options={{
              title: t("Account", "खाता"),
              headerRight: () => <HeaderAccountActions />,
            }} />
          </> : <stack.Screen name="SignIn" options={{ headerShown: false }}>
            {() => <Auth showStatusBar={launchComplete} />}
          </stack.Screen>}
        </stack.Navigator>
      </NavigationContainer>}
    </View>}
    {!launchComplete && <LaunchScreen readyToReveal={showApp && appHasLayout} onLayout={revealLaunchScreen}
      onIntroComplete={prepareHandoff} onComplete={finishLaunch} />}
    <StatusBar style={launchComplete && dark ? "light" : "dark"} />
  </View>;
}

export default function App() {
  return <SafeAreaProvider><QueryClientProvider client={client}><Root /></QueryClientProvider></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: launchBackground },
  app: { flex: 1 },
});
