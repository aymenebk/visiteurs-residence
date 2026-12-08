import { Button, PasswordChangeForm, useTheme } from "@visiteurs/mobile-core";
import { ScrollView, Text } from "react-native";

import { useT } from "../i18n";

export interface FirstLoginScreenProps {
  /** Receives the new password once it meets the rules and matches its confirmation. */
  onSubmit?: (values: { newPassword: string }) => void;
  /** Already-translated error to display (server or network; wired in 004:T007/T018). */
  errorMessage?: string | null;
  /** While the request is running. */
  submitting?: boolean;
  /** Logout stays reachable even with a restricted session (FR-004). */
  onLogout?: () => void;
}

/**
 * Mandatory password change at the first login of a new guard, or after a reset (spec 004 FR-006).
 * Layout only (004:T006): the API call and the routing are added in T007 and T018.
 */
export function FirstLoginScreen({
  onSubmit,
  errorMessage,
  submitting,
  onLogout,
}: FirstLoginScreenProps) {
  const theme = useTheme();
  const t = useT();
  return (
    <ScrollView
      testID="guard-first-login"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg, flexGrow: 1 }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
      >
        {t("guard.firstLogin.title")}
      </Text>
      <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.body }}>
        {t("guard.firstLogin.intro")}
      </Text>
      <PasswordChangeForm
        testID="first-login-form"
        errorMessage={errorMessage}
        submitting={submitting}
        submitLabel={t("guard.firstLogin.submit")}
        onSubmit={({ newPassword }) => onSubmit?.({ newPassword })}
      />
      <Button
        label={t("auth.logout")}
        variant="secondary"
        onPress={() => onLogout?.()}
        testID="first-login-logout"
      />
    </ScrollView>
  );
}
