import { useLocalSearchParams } from "expo-router";

import { VehicleRecordScreen } from "../../../src/screens/VehicleRecordScreen";
import { useVehicleRecord } from "../../../src/vehicles/hooks";

// Vehicle record (002:T023), opened from the lookup screen or the present list.
export default function VehicleRecordRoute() {
  const { plate } = useLocalSearchParams<{ plate: string }>();
  const { state, reload } = useVehicleRecord(plate);
  return <VehicleRecordScreen plate={plate} state={state} onRetry={reload} />;
}
