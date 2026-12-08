import { Redirect } from "expo-router";
import { useState } from "react";

import { FirstLoginScreen } from "../../src/screens/FirstLoginScreen";
import { Splash } from "../../src/screens/Splash";
import { useSession } from "../../src/session/SessionContext";

// First-login route (004:T006 layout, T018 wiring): POST /v1/auth/password. On success the session
// is no longer restricted and the guard goes to Home; on failure the French message is shown.
export default function FirstLoginRoute() {
  const { status, mustChangePassword, currentPasswordKnown, changePassword, logout } = useSession();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (status === "loading") return <Splash />;
  if (status !== "signedIn") return <Redirect href="/login" />;
  if (!mustChangePassword) return <Redirect href="/home" />;
  return (
    <FirstLoginScreen
      submitting={submitting}
      errorMessage={error}
      requireCurrent={!currentPasswordKnown}
      onSubmit={(values) => {
        setSubmitting(true);
        setError(null);
        void changePassword(values).then((result) => {
          setSubmitting(false);
          if (!result.ok) setError(result.message ?? null);
        });
      }}
      onLogout={() => void logout()}
    />
  );
}
