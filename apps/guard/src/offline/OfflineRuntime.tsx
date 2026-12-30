// The offline runtime of the app (005:T016): opens the phone's offline store (store.ts), follows the
// network with NetInfo, runs the sync and cache schedulers, and gives the store to the flows through
// `OfflineModeProvider`. Until the database is open the flows behave online-only.
import NetInfo from "@react-native-community/netinfo";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";

import { useSession } from "../session/SessionContext";
import { CacheRefresher, createCacheScheduler } from "./cache/refresh";
import { OfflineModeProvider, ONLINE_ONLY, type OfflineMode } from "./OfflineContext";
import { openOfflineStore, setAppSession } from "./store";
import { registerBackgroundSync } from "./sync/background";
import { createSyncScheduler } from "./sync/scheduler";

/** How long « connected, no internet » must last before the app counts as offline. */
const NO_INTERNET_GRACE_MS = 3_000;

export function OfflineRuntime({ children }: { children: ReactNode }) {
  const { authenticated, status, offlineSession } = useSession();
  const [offline, setOffline] = useState(false);
  const [store, setStore] = useState<Awaited<ReturnType<typeof openOfflineStore>> | null>(null);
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
    setAppSession((request) => authRef.current(request));
    openOfflineStore().then(
      (opened) => {
        if (!cancelled) setStore(opened);
        void registerBackgroundSync();
      },
      () => {
        // The database could not be opened: the flows stay online-only rather than crash the app.
      },
    );
    return () => {
      cancelled = true;
      setAppSession(null);
    };
  }, []);

  // The triggers (research D-2, D-6): timers, the network coming back, the app in the foreground.
  // Only with a server session: after an offline sign-in nothing can be sent before the guard
  // confirms the password, and everything starts right after that.
  const canSend = status === "signedIn" && !offlineSession;
  const wasOffline = useRef(false);
  const reconnectedRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!store || !canSend) return;
    const isOnline = () => !offlineRef.current;
    const sync = createSyncScheduler({ sync: (options) => store.sync.sync(options), isOnline });
    const refresher = new CacheRefresher(store.cache, {
      listPresentVisits: () => authRef.current((api) => api.listPresentVisits()),
      listBlocs: () => authRef.current((api) => api.listBlocs()),
      lookupVehicle: (body) => authRef.current((api) => api.lookupVehicle(body)),
    });
    const cache = createCacheScheduler({ refresh: () => refresher.refresh(), isOnline });
    sync.start();
    sync.notifyReconnected(); // just signed in: do not wait out an earlier failure
    cache.start();
    reconnectedRef.current = () => {
      sync.notifyReconnected();
      cache.notifyReconnected();
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") sync.notifyForeground();
    });
    return () => {
      subscription.remove();
      sync.stop();
      cache.stop();
      reconnectedRef.current = null;
    };
  }, [store, canSend]);
  useEffect(() => {
    if (wasOffline.current && !offline) reconnectedRef.current?.();
    wasOffline.current = offline;
  }, [offline]);

  const value = useMemo<OfflineMode>(
    () => (store ? { offline, ...store } : ONLINE_ONLY),
    [offline, store],
  );
  return <OfflineModeProvider value={value}>{children}</OfflineModeProvider>;
}
