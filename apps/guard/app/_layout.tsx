import { I18nProvider, ThemeProvider } from "@visiteurs/mobile-core";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { translator } from "../src/i18n";

// Navigation shell: French texts and light/dark theme from packages/mobile-core.
// Login gate and session handling are wired in 001:T032 / T033.
export default function RootLayout() {
  return (
    <I18nProvider translator={translator}>
      <ThemeProvider>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false }} />
      </ThemeProvider>
    </I18nProvider>
  );
}
