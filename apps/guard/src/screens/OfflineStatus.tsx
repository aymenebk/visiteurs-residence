// Under the header of every signed-in screen (005:T021, FR-002): offline, items waiting and since
// when, refused items, a queue the server blocks, storage nearly full (D-7), wrong clock (D-3).
import { Button, errorMessage, ErrorBanner, OfflineBanner } from "@visiteurs/mobile-core";
import { View } from "react-native";

import { translator, useT } from "../i18n";
import { STORAGE_REFUSE_BYTES, STORAGE_WARN_BYTES } from "../offline/capture/capture";
import type { QueueStatus } from "../offline/useQueueStatus";

export interface OfflineStatusProps {
  offline: boolean;
  queue: QueueStatus;
  freeBytes: number;
  clockWrong: boolean;
  onRefused: () => void;
}

export function OfflineStatus({
  offline,
  queue,
  freeBytes,
  clockWrong,
  onRefused,
}: OfflineStatusProps) {
  const t = useT();
  const storage =
    freeBytes < STORAGE_REFUSE_BYTES
      ? t("guard.storage.blocked")
      : freeBytes < STORAGE_WARN_BYTES
        ? t("guard.storage.low")
        : null;
  return (
    <View>
      <OfflineBanner
        offline={offline}
        pendingCount={queue.pending}
        oldestAgeMinutes={queue.oldestAgeMinutes}
      />
      <ErrorBanner
        testID="sync-blocked"
        message={
          queue.blockedBy && queue.pending > 0
            ? t("guard.offline.refusedByServer", {
                message: errorMessage(queue.blockedBy, {}, translator),
              })
            : null
        }
      />
      <ErrorBanner testID="storage-warning" message={storage} />
      <ErrorBanner testID="clock-warning" message={clockWrong ? t("guard.clock.wrong") : null} />
      {queue.refused.length > 0 ? (
        <Button
          label={t("guard.refused.open", { count: queue.refused.length })}
          variant="danger"
          onPress={onRefused}
          testID="open-refused"
        />
      ) : null}
    </View>
  );
}
