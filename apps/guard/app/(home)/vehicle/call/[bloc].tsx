import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";

import { useBlocs, useRecordCall } from "../../../../src/calls/hooks";
import { CallScreen } from "../../../../src/screens/CallScreen";

// Call screen (002:T024). The Blocs are fetched again each time the screen is shown, so a number
// changed by the Responsable is used for the next call (FR-018). `vehicleId` and `plate` are set
// when the call is started from a vehicle record.
export default function CallRoute() {
  const params = useLocalSearchParams<{ bloc: string; vehicleId?: string; plate?: string }>();
  const blocNumber = Number(params.bloc);
  const { blocs, loading, message, reload } = useBlocs();
  const { status, message: callMessage, queued, record, retry } = useRecordCall();
  const [reason, setReason] = useState("");
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const bloc = blocs?.find((b) => b.number === blocNumber) ?? null;
  return (
    <CallScreen
      blocNumber={blocNumber}
      bloc={bloc}
      loading={loading}
      loadMessage={message}
      {...(params.plate && { plate: params.plate })}
      reason={reason}
      onReasonChange={setReason}
      onCallStarted={() =>
        void record({
          bloc: blocNumber,
          ...(params.vehicleId && { vehicleId: params.vehicleId }),
          reason,
        })
      }
      callStatus={status}
      callQueued={queued}
      callMessage={callMessage}
      onRetry={() => void retry()}
    />
  );
}
