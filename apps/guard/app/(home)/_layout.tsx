import { Redirect, Stack } from "expo-router";

import { GuardHeader } from "../../src/screens/GuardHeader";
import { Splash } from "../../src/screens/Splash";
import { useSession } from "../../src/session/SessionContext";

/**
 * Every signed-in screen lives in this group: the header with logout is on all of them (FR-004),
 * and when the session ends (logout, expired, revoked) the guard is sent back to login (T033).
 */
export default function SignedInLayout() {
  const { status, guard, logout } = useSession();
  if (status === "loading") return <Splash />;
  if (status !== "signedIn") return <Redirect href="/login" />;
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        header: () => (
          <GuardHeader identifier={guard?.identifier ?? null} onLogout={() => void logout()} />
        ),
      }}
    />
  );
}
