import { useOfflineMode } from "../../../src/offline/OfflineContext";
import { useQueueStatus } from "../../../src/offline/useQueueStatus";
import { RefusedScreen } from "../../../src/screens/RefusedScreen";

// « Refusés » route (005:T022), opened from the status header.
export default function RefusedRoute() {
  const { queue } = useOfflineMode();
  const { refused } = useQueueStatus();
  return <RefusedScreen items={refused} onAcknowledge={(key) => void queue?.acknowledge(key)} />;
}
