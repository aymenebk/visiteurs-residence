import { I18nProvider, ThemeProvider } from "@visiteurs/mobile-core";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppState } from "react-native";

import { translator } from "./i18n";
import { ReauthBanner } from "./screens/ReauthBanner";
import { useSession } from "./session/SessionContext";

/**
 * Checks the session when the app comes back to the foreground, so a session revoked or expired
 * meanwhile sends the guard back to login (T033). Automatic: never sent as user interaction.
 */
function ForegroundSessionCheck() {
  const { status, refresh } = useSession();
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && status === "signedIn") void refresh();
    });
    return () => sub.remove();
  }, [status, refresh]);
  return null;
}

/** French texts, light/dark theme and the navigation stack (inside a SessionProvider). */
export function AppShell() {
  return (
    <I18nProvider translator={translator}>
      <ThemeProvider>
        <StatusBar style="auto" />
        <ForegroundSessionCheck />
        <ReauthBanner />
        <Stack screenOptions={{ headerShown: false }} />
      </ThemeProvider>
    </I18nProvider>
  );
}
