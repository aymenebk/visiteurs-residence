import { useIsFocused } from "@react-navigation/native";
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from "@react-navigation/native-stack";
import { DashboardScreen } from "../(home)/DashboardScreen";
import { PresentListScreen } from "../(home)/PresentListScreen";
import { useMonitoringSource } from "../fake/MonitoringSourceContext";
import { useAppForeground, useMonitoring } from "../hooks/useMonitoring";
import { useT } from "../i18n";
import { SearchScreen } from "../search/SearchScreen";
import { VehicleHistoryScreen } from "../vehicle/VehicleHistoryScreen";

export type SignedInParamList = {
  Dashboard: undefined;
  Present: undefined;
  Search: undefined;
  Vehicle: { vehicleId: string };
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
  return (
    <Stack.Navigator>
      <Stack.Screen name="Dashboard" options={{ headerShown: false }}>
        {({ navigation }: ScreenProps<"Dashboard">) => (
          <DashboardRoute
            onOpenPresent={() => navigation.navigate("Present")}
            onOpenSearch={() => navigation.navigate("Search")}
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
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="Vehicle" options={{ title: t("vehicle.title") }}>
        {({ route }: ScreenProps<"Vehicle">) => (
          <VehicleHistoryScreen vehicleId={route.params.vehicleId} />
        )}
      </Stack.Screen>
    </Stack.Navigator>
  );
}

function DashboardRoute(props: {
  onOpenPresent: () => void;
  onOpenSearch: () => void;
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
