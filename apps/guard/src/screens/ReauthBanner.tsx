// Network back after an offline sign-in (005:T019, FR-012): the guard types the password once to get
// a real session, so what the phone queued can be sent. Shown only in that situation; the guard can
// keep working offline meanwhile.
import { Button, ErrorBanner, PasswordField, useTheme } from "@visiteurs/mobile-core";
import { useState } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useT } from "../i18n";
import { useOfflineMode } from "../offline/OfflineContext";
import { useSession } from "../session/SessionContext";

export function ReauthBanner() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const t = useT();
  const { offlineSession, reauthenticate } = useSession();
  const { offline } = useOfflineMode();
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!offlineSession || offline) return null;

  const submit = async () => {
    if (busy || password.length === 0) return;
    setBusy(true);
    setMessage(null);
    const result = await reauthenticate(password);
    setBusy(false);
    if (result.ok) setPassword("");
    else setMessage(result.message ?? null);
  };

  return (
    <View
      testID="reauth-banner"
      style={{
        backgroundColor: theme.colors.background,
        padding: theme.spacing.md,
        paddingTop: insets.top + theme.spacing.md,
        gap: theme.spacing.sm,
        borderBottomWidth: 1,
      }}
    >
      <Text style={{ color: theme.colors.text, fontWeight: "700" }}>{t("guard.reauth.title")}</Text>
      <Text style={{ color: theme.colors.textMuted }}>{t("guard.reauth.hint")}</Text>
      <ErrorBanner message={message} testID="reauth-error" />
      <PasswordField
        label={t("guard.reauth.password")}
        value={password}
        onChangeText={setPassword}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        testID="reauth-password"
      />
      <Button
        label={t("guard.reauth.submit")}
        onPress={() => void submit()}
        disabled={busy || password.length === 0}
        testID="reauth-submit"
      />
    </View>
  );
}
