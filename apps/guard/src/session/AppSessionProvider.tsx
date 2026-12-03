import { createSessionStore, readApiEnv, resolveApiConfig } from "@visiteurs/mobile-core/session";
import { useState, type ReactNode } from "react";

import { SessionProvider } from "./SessionContext";

/** Production session: Android Keystore token, API URL from `--api=mock|real`. */
export function AppSessionProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createSessionStore);
  const [baseUrl] = useState(() => resolveApiConfig(readApiEnv()).baseUrl);
  return (
    <SessionProvider store={store} baseUrl={baseUrl}>
      {children}
    </SessionProvider>
  );
}
