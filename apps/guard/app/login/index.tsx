import { Redirect } from "expo-router";
import { useState } from "react";

import { readApiEnv, resolveApiConfig } from "../../src/config";
import { useT } from "../../src/i18n";
import { LoginScreen } from "../../src/screens/LoginScreen";
import { Splash } from "../../src/screens/Splash";
import { useSession } from "../../src/session/SessionContext";

// Login route (001:T015 layout, T032 wiring): errors come back as French messages.
export default function LoginRoute() {
  const t = useT();
  const { status, mustChangePassword, login, endedMessage } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status === "loading") return <Splash />;
  if (status === "signedIn") {
    return <Redirect href={mustChangePassword ? "/first-login" : "/home"} />;
  }

  const { mode } = resolveApiConfig(readApiEnv());
  return (
    <LoginScreen
      errorMessage={error ?? endedMessage}
      disabled={busy}
      footer={__DEV__ ? t("guard.login.apiMode", { mode }) : undefined}
      onSubmit={({ identifier, password }) => {
        setBusy(true);
        setError(null);
        void login(identifier, password).then((result) => {
          setBusy(false);
          if (!result.ok) setError(result.message ?? null);
        });
      }}
    />
  );
}
