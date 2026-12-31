import { useIsFocused } from "@react-navigation/native";
import type { ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from "@react-navigation/native-stack";
import { AccountScreen } from "../admin/account/AccountScreen";
import { BlocEditScreen } from "../admin/blocs/BlocEditScreen";
import { BlocsListScreen } from "../admin/blocs/BlocsListScreen";
import { CreateGuardScreen } from "../admin/guards/CreateGuardScreen";
import { GuardDetailScreen } from "../admin/guards/GuardDetailScreen";
import { GuardsListScreen } from "../admin/guards/GuardsListScreen";
import { DashboardScreen } from "../(home)/DashboardScreen";
import { PresentListScreen } from "../(home)/PresentListScreen";
import { useMonitoringSource } from "../fake/MonitoringSourceContext";
import { useAppForeground, useMonitoring } from "../hooks/useMonitoring";
import { useT } from "../i18n";
import type { ExportSearch } from "@visiteurs/contract";
import { useTheme } from "@visiteurs/mobile-core";
import { ExportsScreen } from "../exports/ExportsScreen";
import { QuarantineDetailScreen } from "../review/quarantine/QuarantineDetailScreen";
import { ReviewScreen } from "../review/ReviewScreen";
import { SearchScreen } from "../search/SearchScreen";
import { VehicleHistoryScreen } from "../vehicle/VehicleHistoryScreen";

export type SignedInParamList = {
  Dashboard: undefined;
  Present: undefined;
  Search: undefined;
  Vehicle: { vehicleId: string };
  Guards: undefined;
  GuardDetail: { guardId: string };
  CreateGuard: undefined;
  Blocs: undefined;
  BlocEdit: { number: number };
  Account: undefined;
  Review: undefined;
  Exports: { search?: ExportSearch; summary?: string } | undefined;
  Quarantine: { quarantineId: string };
};

const Stack = createNativeStackNavigator<SignedInParamList>();

type ScreenProps<N extends keyof SignedInParamList> = NativeStackScreenProps<SignedInParamList, N>;

export interface SignedInStackProps {
  onLogout: () => void;
}

/**
 * Screens of the signed-in Responsable (feature 003). The dashboard polls the summary only while
 * it is the visible screen and the app is in the foreground (research 003 D-1).
 */
export function SignedInStack({ onLogout }: SignedInStackProps) {
  const t = useT();
  const insets = useSafeAreaInsets();
  // Edge to edge: keeps the last button above the Android navigation bar.
  const contentStyle = {
    backgroundColor: useTheme().colors.background,
    paddingBottom: insets.bottom,
  };
  return (
    <Stack.Navigator screenOptions={{ contentStyle }}>
      <Stack.Screen
        name="Dashboard"
        options={{ headerShown: false, contentStyle: { ...contentStyle, paddingTop: insets.top } }}
      >
        {({ navigation }: ScreenProps<"Dashboard">) => (
          <DashboardRoute
            onOpenPresent={() => navigation.navigate("Present")}
            onOpenSearch={() => navigation.navigate("Search")}
            onOpenGuards={() => navigation.navigate("Guards")}
            onOpenBlocs={() => navigation.navigate("Blocs")}
            onOpenAccount={() => navigation.navigate("Account")}
            onOpenReview={() => navigation.navigate("Review")}
            onOpenExports={() => navigation.navigate("Exports")}
            onLogout={onLogout}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="Present" options={{ title: t("present.title") }}>
        {({ navigation }: ScreenProps<"Present">) => (
          <PresentListScreen
            onOpenVehicle={(vehicleId) => navigation.navigate("Vehicle", { vehicleId })}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="Search" options={{ title: t("search.title") }}>
        {({ navigation }: ScreenProps<"Search">) => (
          <SearchScreen
            onOpenVehicle={(vehicleId) => navigation.navigate("Vehicle", { vehicleId })}
            onExport={(search, summary) => navigation.navigate("Exports", { search, summary })}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="Vehicle" options={{ title: t("vehicle.title") }}>
        {({ route, navigation }: ScreenProps<"Vehicle">) => (
          <VehicleHistoryScreen
            vehicleId={route.params.vehicleId}
            onDeleted={() => navigation.goBack()}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="Guards" options={{ title: t("admin.guards.title") }}>
        {({ navigation }: ScreenProps<"Guards">) => (
          <Focused>
            {(focused) => (
              <GuardsListScreen
                focused={focused}
                onOpenGuard={(guardId) => navigation.navigate("GuardDetail", { guardId })}
                onCreate={() => navigation.navigate("CreateGuard")}
              />
            )}
          </Focused>
        )}
      </Stack.Screen>
      <Stack.Screen name="GuardDetail" options={{ title: t("admin.guards.title") }}>
        {({ route }: ScreenProps<"GuardDetail">) => (
          <GuardDetailScreen guardId={route.params.guardId} />
        )}
      </Stack.Screen>
      <Stack.Screen name="CreateGuard" options={{ title: t("admin.create.title") }}>
        {() => <CreateGuardScreen />}
      </Stack.Screen>
      <Stack.Screen name="Blocs" options={{ title: t("admin.blocs.title") }}>
        {({ navigation }: ScreenProps<"Blocs">) => (
          <Focused>
            {(focused) => (
              <BlocsListScreen
                focused={focused}
                onOpenBloc={(number) => navigation.navigate("BlocEdit", { number })}
              />
            )}
          </Focused>
        )}
      </Stack.Screen>
      <Stack.Screen name="BlocEdit" options={{ title: t("admin.blocs.title") }}>
        {({ route }: ScreenProps<"BlocEdit">) => <BlocEditScreen number={route.params.number} />}
      </Stack.Screen>
      <Stack.Screen name="Review" options={{ title: t("review.title") }}>
        {({ navigation }: ScreenProps<"Review">) => (
          <Focused>
            {(focused) => (
              <ReviewScreen
                focused={focused}
                onOpenVehicle={(vehicleId) => navigation.navigate("Vehicle", { vehicleId })}
                onOpenQuarantine={(quarantineId) =>
                  navigation.navigate("Quarantine", { quarantineId })
                }
              />
            )}
          </Focused>
        )}
      </Stack.Screen>
      <Stack.Screen name="Quarantine" options={{ title: t("quarantine.title") }}>
        {({ route, navigation }: ScreenProps<"Quarantine">) => (
          <QuarantineDetailScreen
            quarantineId={route.params.quarantineId}
            onResolved={() => navigation.goBack()}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="Exports" options={{ title: t("exports.title") }}>
        {({ route }: ScreenProps<"Exports">) => (
          <Focused>
            {(focused) => (
              <ExportsScreen
                focused={focused}
                search={route.params?.search}
                searchSummary={route.params?.summary}
              />
            )}
          </Focused>
        )}
      </Stack.Screen>
      <Stack.Screen name="Account" options={{ title: t("admin.account.title") }}>
        {() => <AccountScreen />}
      </Stack.Screen>
    </Stack.Navigator>
  );
}

/** `navigation.isFocused()` is read at render and never updates; the hook re-renders on focus change. */
function Focused({ children }: { children: (focused: boolean) => ReactNode }) {
  return <>{children(useIsFocused())}</>;
}

function DashboardRoute(props: {
  onOpenPresent: () => void;
  onOpenSearch: () => void;
  onOpenGuards: () => void;
  onOpenBlocs: () => void;
  onOpenAccount: () => void;
  onOpenReview: () => void;
  onOpenExports: () => void;
  onLogout: () => void;
}) {
  const source = useMonitoringSource();
  const focused = useIsFocused();
  const foreground = useAppForeground();
  const { summary, error } = useMonitoring({
    fetchSummary: source.fetchSummary,
    active: focused && foreground,
  });
  return <DashboardScreen summary={summary} stale={error} {...props} />;
}
