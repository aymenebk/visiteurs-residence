import { ThemeProvider } from "@visiteurs/mobile-core";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

// Navigation shell. Theme (light/dark from the system) from packages/mobile-core; header with
// logout (T016) and login gate (T015) come later.
export default function RootLayout() {
  return (
    <ThemeProvider>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }} />
    </ThemeProvider>
  );
}
