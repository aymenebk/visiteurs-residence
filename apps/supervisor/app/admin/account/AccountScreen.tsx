import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, Text } from "react-native";
import { ErrorBanner, PasswordChangeForm, useTheme } from "@visiteurs/mobile-core";
import { useAdminSource } from "../../fake/AdminSourceContext";
import { useT, type AppMessageKey } from "../../i18n";
import { adminErrorKey } from "../errors";

export interface AccountScreenProps {
  /** Called after the password was changed (the other sessions of the account have ended). */
  onChanged?: () => void;
}

/** The Responsable's own password change: current password first, then the new one (US4, FR-008). */
export function AccountScreen({ onChanged }: AccountScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useAdminSource();
  const [error, setError] = useState<AppMessageKey | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  // Remounts the form after a change so the typed passwords are not kept.
  const [formKey, setFormKey] = useState(0);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView
        testID="account"
        keyboardShouldPersistTaps="handled"
        style={{ backgroundColor: theme.colors.background }}
        contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
      >
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
        >
          {t("admin.account.title")}
        </Text>
        <ErrorBanner message={error ? t(error) : null} testID="account-error" />
        {done ? (
          <Text
            testID="account-notice"
            accessibilityLiveRegion="polite"
            style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "600" }}
          >
            {t("admin.account.done")}
          </Text>
        ) : null}
        <PasswordChangeForm
          key={formKey}
          requireCurrent
          testID="account-password"
          submitting={busy}
          onSubmit={({ currentPassword, newPassword }) => {
            setBusy(true);
            setError(null);
            setDone(false);
            source
              .changeOwnPassword({ currentPassword: currentPassword ?? "", newPassword })
              .then(() => {
                setDone(true);
                setFormKey((k) => k + 1);
                onChanged?.();
              })
              .catch((e: unknown) => setError(adminErrorKey(e)))
              .finally(() => setBusy(false));
          }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
