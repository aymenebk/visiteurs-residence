// What the guard must know about the queue (005:T021, T022): how many items wait and since when,
// which of their items the server refused, and whether the server blocks the queue.
import { useEffect, useState } from "react";

import { useSession } from "../session/SessionContext";
import type { QueueItem } from "./db/queue";
import { useOfflineMode } from "./OfflineContext";

/** The age of the oldest item is shown in minutes. */
const AGE_REFRESH_MS = 30_000;

export interface QueueStatus {
  pending: number;
  oldestAgeMinutes: number | null;
  /** Refused items made by the signed-in guard: only their author can acknowledge them (US4-2). */
  refused: QueueItem[];
  /** Error code of the item the server will not take, when that is what blocks the queue. */
  blockedBy: string | null;
}

const NOTHING: QueueStatus = { pending: 0, oldestAgeMinutes: null, refused: [], blockedBy: null };

export function useQueueStatus(): QueueStatus {
  const { guard } = useSession();
  const { queue, sync } = useOfflineMode();
  const [status, setStatus] = useState(NOTHING);
  const guardId = guard?.id;

  useEffect(() => {
    if (!queue) return;
    let active = true;
    let reading = false;
    let again = false;
    // One read at a time; changes meanwhile give one more read (a sync changes the queue quickly).
    const read = async () => {
      if (reading) {
        again = true;
        return;
      }
      reading = true;
      try {
        do {
          again = false;
          const { count, oldestCapturedAt } = await queue.waiting();
          const refused = await queue.list("quarantined");
          const failure = sync?.getStatus();
          if (!active) return;
          setStatus({
            pending: count,
            oldestAgeMinutes:
              oldestCapturedAt === null
                ? null
                : Math.max(0, (Date.now() - Date.parse(oldestCapturedAt)) / 60_000),
            refused: refused.filter((item) => item.payload.madeByGuardId === guardId),
            blockedBy: failure?.lastErrorKind === "error" ? failure.lastError : null,
          });
        } while (again);
      } catch {
        /* the last status stays on screen */
      } finally {
        reading = false;
      }
    };
    void read();
    const refresh = () => void read();
    const unsubscribe = [queue.subscribe(refresh), sync?.subscribe(refresh)];
    const timer = setInterval(refresh, AGE_REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
      for (const stop of unsubscribe) stop?.();
    };
  }, [queue, sync, guardId]);

  return queue ? status : NOTHING;
}
