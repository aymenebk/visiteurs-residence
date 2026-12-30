import { ConfirmDialog } from "@visiteurs/mobile-core";
import { Redirect, Stack, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useT } from "../../src/i18n";
import { useClockWrong } from "../../src/offline/clock";
import { useOfflineMode } from "../../src/offline/OfflineContext";
import { freeBytes } from "../../src/offline/store";
import { useQueueStatus } from "../../src/offline/useQueueStatus";
import { GuardHeader } from "../../src/screens/GuardHeader";
import { OfflineStatus } from "../../src/screens/OfflineStatus";
import { Splash } from "../../src/screens/Splash";
import { useSession } from "../../src/session/SessionContext";

/**
 * Header of the signed-in screens: who is signed in, logout, and the offline status (005:T021).
 * Signing out with items still on the phone asks first: uninstalling the app would lose them.
 */
function SignedInHeader() {
  const { guard, logout } = useSession();
  const { offline } = useOfflineMode();
  const queue = useQueueStatus();
  const clockWrong = useClockWrong();
  const router = useRouter();
  const t = useT();
  const [asking, setAsking] = useState(false);
  return (
    <View>
      <GuardHeader
        identifier={guard?.identifier ?? null}
        onLogout={() => (queue.pending > 0 ? setAsking(true) : void logout())}
      />
      <OfflineStatus
        offline={offline}
        queue={queue}
        freeBytes={freeBytes()}
        clockWrong={clockWrong}
        onRefused={() => router.navigate("/offline/refused")}
      />
      <ConfirmDialog
        testID="logout-pending"
        visible={asking}
        title={t("guard.logout.title")}
        message={t("guard.logout.pending", { count: queue.pending })}
        confirmLabel={t("guard.logout.confirm")}
        onConfirm={() => {
          setAsking(false);
          void logout();
        }}
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}

/**
 * Every signed-in screen lives in this group: the header with logout is on all of them (FR-004),
 * and when the session ends (logout, expired, revoked) the guard is sent back to login (T033).
 */
export default function SignedInLayout() {
  const { status, mustChangePassword } = useSession();
  const insets = useSafeAreaInsets();
  if (status === "loading") return <Splash />;
  if (status !== "signedIn") return <Redirect href="/login" />;
  // Restricted session (spec 004 FR-006): nothing else is usable before the password is changed,
  // whether the flag came at login or from a 403 PASSWORD_CHANGE_REQUIRED on any request (T007).
  if (mustChangePassword) return <Redirect href="/first-login" />;
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        header: () => <SignedInHeader />,
        // Android draws the app under the navigation bar: keep the last button of a list above it.
        contentStyle: { paddingBottom: insets.bottom },
      }}
    />
  );
}
