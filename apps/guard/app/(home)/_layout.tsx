import { router, Stack } from "expo-router";

import { GuardHeader } from "../../src/screens/GuardHeader";

/**
 * Every signed-in screen lives in this group, so the header with logout is on all of them (FR-004).
 * Until T033, logout only returns to the login screen (no session or API call yet).
 */
export default function SignedInLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        header: () => <GuardHeader onLogout={() => router.replace("/login")} />,
      }}
    />
  );
}
