import { useLocalSearchParams, useRouter } from "expo-router";

import { VehicleRecordScreen } from "../../../src/screens/VehicleRecordScreen";
import { useVehicleRecord } from "../../../src/vehicles/hooks";

// Vehicle record (002:T023), opened from the lookup screen or the present list; calls the visited
// Bloc's representative (002:T024).
export default function VehicleRecordRoute() {
  const router = useRouter();
  const { plate } = useLocalSearchParams<{ plate: string }>();
  const { state, reload } = useVehicleRecord(plate);
  return (
    <VehicleRecordScreen
      plate={plate}
      state={state}
      onRetry={reload}
      onCall={(bloc, vehicleId) =>
        router.push({
          pathname: "/vehicle/call/[bloc]",
          params: { bloc: String(bloc), vehicleId, plate },
        })
      }
    />
  );
}
