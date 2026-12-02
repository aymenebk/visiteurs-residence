import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

// Navigation shell only. Theme, header with logout (T016) and login gate (T015) come
// with packages/mobile-core.
export default function RootLayout() {
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}
