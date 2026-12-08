import { Redirect, Stack } from "expo-router";

import { GuardHeader } from "../../src/screens/GuardHeader";
import { Splash } from "../../src/screens/Splash";
import { useSession } from "../../src/session/SessionContext";

/**
 * Every signed-in screen lives in this group: the header with logout is on all of them (FR-004),
 * and when the session ends (logout, expired, revoked) the guard is sent back to login (T033).
 */
export default function SignedInLayout() {
  const { status, guard, mustChangePassword, logout } = useSession();
  if (status === "loading") return <Splash />;
  if (status !== "signedIn") return <Redirect href="/login" />;
  // Restricted session (spec 004 FR-006): nothing else is usable before the password is changed,
  // whether the flag came at login or from a 403 PASSWORD_CHANGE_REQUIRED on any request (T007).
  if (mustChangePassword) return <Redirect href="/first-login" />;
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
