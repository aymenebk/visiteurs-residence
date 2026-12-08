// The offline runtime of the app (005:T016): opens the phone's database, builds the queue, the
// caches and the capture path, follows the network with NetInfo, and gives them to the flows through
// `OfflineModeProvider`. NOT yet verified on a phone: expo-sqlite, NetInfo and expo-file-system are
// exercised by the spike 005:T002 / sign-off T012. Until the database is open the flows behave
// online-only, as before.
import NetInfo from "@react-native-community/netinfo";
import * as SQLite from "expo-sqlite";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { OfflineKnowledge } from "./cache/knowledge";
import { OfflineCache } from "./cache/snapshots";
import { OfflineCapture } from "./capture/capture";
import { createFilePhotoStore } from "./capture/photoStore";
import { createExpoSqliteDriver } from "./db/expoSqliteDriver";
import { migrate } from "./db/migrations";
import { OfflineQueue } from "./db/queue";
import { OfflineModeProvider, ONLINE_ONLY, type OfflineMode } from "./OfflineContext";

const DATABASE = "offline.db";

export function OfflineRuntime({ children }: { children: ReactNode }) {
  const [offline, setOffline] = useState(false);
  const [parts, setParts] = useState<Pick<OfflineMode, "capture" | "knowledge">>({
    capture: null,
    knowledge: null,
  });

  // Offline = NetInfo says there is no connection, or no internet behind it (Wi-Fi without access).
  useEffect(() => {
    const apply = (state: { isConnected: boolean | null; isInternetReachable: boolean | null }) =>
      setOffline(state.isConnected === false || state.isInternetReachable === false);
    void NetInfo.fetch().then(apply);
    return NetInfo.addEventListener(apply);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const db = await SQLite.openDatabaseAsync(DATABASE);
      const driver = createExpoSqliteDriver(db);
      await migrate(driver);
      const queue = new OfflineQueue(driver);
      if (cancelled) return;
      setParts({
        capture: new OfflineCapture(queue, createFilePhotoStore()),
        knowledge: new OfflineKnowledge(new OfflineCache(driver), queue),
      });
    })().catch(() => {
      // The database could not be opened: the flows stay online-only rather than crash the app.
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<OfflineMode>(
    () => (parts.capture ? { offline, ...parts } : ONLINE_ONLY),
    [offline, parts],
  );
  return <OfflineModeProvider value={value}>{children}</OfflineModeProvider>;
}
