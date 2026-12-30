// What the flows need to work without network (005:T016): whether the phone is offline, the queue
// writer and the offline knowledge of plates. The default is « online, nothing offline », so the
// flows and their tests behave as before unless an `OfflineRuntime` (the app) provides more.
import { createContext, useContext } from "react";

import type { OfflineKnowledge } from "./cache/knowledge";
import type { OfflineCapture } from "./capture/capture";
import type { OfflineQueue } from "./db/queue";
import type { SyncEngine } from "./sync/engine";

export interface OfflineMode {
  /** NetInfo reports no connection: new items go to the queue instead of the server. */
  offline: boolean;
  /** What waits on this phone, for the status header and « Refusés » (005:T021, T022). */
  queue: OfflineQueue | null;
  capture: OfflineCapture | null;
  knowledge: OfflineKnowledge | null;
  /** Sends the queue to the server (005:T017); the header and the background task use it. */
  sync: SyncEngine | null;
}

export const ONLINE_ONLY: OfflineMode = {
  offline: false,
  queue: null,
  capture: null,
  knowledge: null,
  sync: null,
};

const OfflineContext = createContext<OfflineMode>(ONLINE_ONLY);

export const OfflineModeProvider = OfflineContext.Provider;

export function useOfflineMode(): OfflineMode {
  return useContext(OfflineContext);
}
