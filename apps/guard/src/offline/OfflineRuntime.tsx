// The offline runtime of the app (005:T016): opens the phone's database, builds the queue, the
// caches and the capture path, follows the network with NetInfo, and gives them to the flows through
// `OfflineModeProvider`. NOT yet verified on a phone: expo-sqlite, NetInfo and expo-file-system are
// exercised by the spike 005:T002 / sign-off T012. Until the database is open the flows behave
// online-only, as before.
import NetInfo from "@react-native-community/netinfo";
import * as SQLite from "expo-sqlite";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";

import { OfflineKnowledge } from "./cache/knowledge";
import { OfflineCache } from "./cache/snapshots";
import { OfflineCapture } from "./capture/capture";
import { createFilePhotoStore } from "./capture/photoStore";
import { createExpoSqliteDriver } from "./db/expoSqliteDriver";
import { migrate } from "./db/migrations";
import { OfflineQueue } from "./db/queue";
import { useSession } from "../session/SessionContext";
import { SyncEngine } from "./sync/engine";
import { createSyncScheduler } from "./sync/scheduler";
import { OfflineModeProvider, ONLINE_ONLY, type OfflineMode } from "./OfflineContext";

const DATABASE = "offline.db";
/** How long « connected, no internet » must last before the app counts as offline. */
const NO_INTERNET_GRACE_MS = 3_000;

export function OfflineRuntime({ children }: { children: ReactNode }) {
  const { authenticated, status } = useSession();
  const [offline, setOffline] = useState(false);
  const [parts, setParts] = useState<Pick<OfflineMode, "capture" | "knowledge" | "sync">>({
    capture: null,
    knowledge: null,
    sync: null,
  });
  // The engine runs requests with whichever session is current, without being rebuilt.
  const authRef = useRef(authenticated);
  authRef.current = authenticated;
  const offlineRef = useRef(offline);
  offlineRef.current = offline;

  // Offline = no connection at all (immediately), or a connection with no internet behind it for
  // 3 s in a row. NetInfo reports `isInternetReachable = false` for about a second at start and
  // after every reconnection while it checks (measured on the phone, spike 005:T002): that must not
  // send the app offline. A send that fails on the network is queued anyway (the flows).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const apply = (state: { isConnected: boolean | null; isInternetReachable: boolean | null }) => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (state.isConnected === false) {
        setOffline(true);
      } else if (state.isInternetReachable === false) {
        timer = setTimeout(() => setOffline(true), NO_INTERNET_GRACE_MS);
      } else {
        setOffline(false);
      }
    };
    void NetInfo.fetch().then(apply);
    const unsubscribe = NetInfo.addEventListener(apply);
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const db = await SQLite.openDatabaseAsync(DATABASE);
      const driver = createExpoSqliteDriver(db);
      await migrate(driver);
      const queue = new OfflineQueue(driver);
      const photos = createFilePhotoStore();
      const sync = new SyncEngine({ queue, photos, run: (request) => authRef.current(request) });
      await sync.recover(); // items left « sending » by a crash go back to pending
      if (cancelled) return;
      setParts({
        capture: new OfflineCapture(queue, photos),
        knowledge: new OfflineKnowledge(new OfflineCache(driver), queue),
        sync,
      });
    })().catch(() => {
      // The database could not be opened: the flows stay online-only rather than crash the app.
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // The sync triggers (research D-2): a 30 s timer, the network coming back, the app in the
  // foreground. Only while a guard is signed in: without a session the server would refuse.
  const { sync } = parts;
  const signedIn = status === "signedIn";
  const wasOffline = useRef(false);
  const schedulerRef = useRef<ReturnType<typeof createSyncScheduler> | null>(null);
  useEffect(() => {
    if (!sync || !signedIn) return;
    const scheduler = createSyncScheduler({
      sync: (options) => sync.sync(options),
      isOnline: () => !offlineRef.current,
    });
    schedulerRef.current = scheduler;
    scheduler.start();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") scheduler.notifyForeground();
    });
    return () => {
      subscription.remove();
      scheduler.stop();
      schedulerRef.current = null;
    };
  }, [sync, signedIn]);
  useEffect(() => {
    if (wasOffline.current && !offline) schedulerRef.current?.notifyReconnected();
    wasOffline.current = offline;
  }, [offline]);

  const value = useMemo<OfflineMode>(
    () => (parts.capture ? { offline, ...parts } : ONLINE_ONLY),
    [offline, parts],
  );
  return <OfflineModeProvider value={value}>{children}</OfflineModeProvider>;
}
