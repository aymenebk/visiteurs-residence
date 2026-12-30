import { createApiClient } from "@visiteurs/contract";
import {
  createSessionStore,
  expoSecureStorage,
  readApiEnv,
  resolveApiConfig,
} from "@visiteurs/mobile-core/session";
import { useState, type ReactNode } from "react";

import { OfflineAuth } from "../offline/auth/offlineAuth";
import { quickCryptoKdf } from "../offline/auth/quickCryptoKdf";
import { withClockCheck } from "../offline/clock";
import { SessionProvider } from "./SessionContext";

/** Production session: Android Keystore token, API URL from `--api=mock|real`. */
export function AppSessionProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createSessionStore);
  const [api] = useState(() =>
    createApiClient({
      baseUrl: resolveApiConfig(readApiEnv()).baseUrl,
      getToken: () => store.getToken(),
      fetch: withClockCheck((input, init) => fetch(input, init)),
    }),
  );
  // Offline sign-in (005:T019): the verifier lives in the Android Keystore, scrypt is native.
  const [offlineAuth] = useState(
    () => new OfflineAuth({ storage: expoSecureStorage, kdf: quickCryptoKdf }),
  );
  return (
    <SessionProvider store={store} api={api} offlineAuth={offlineAuth}>
      {children}
    </SessionProvider>
  );
}
