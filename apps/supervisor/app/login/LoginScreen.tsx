import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { Button, ErrorBanner, PasswordField, useTheme } from "@visiteurs/mobile-core";
import { useT } from "../i18n";

export interface LoginScreenProps {
  /** Already-translated error to display (wired to the API in 001:T037). */
  errorMessage?: string | null;
  /** Receives the typed password; the API call is added in 001:T037. */
  onSubmit?: (password: string) => void;
  disabled?: boolean;
}

/** Responsable sign-in: password only, no identifier (CDC §4.1). Layout only for now. */
export function LoginScreen({ errorMessage, onSubmit, disabled }: LoginScreenProps) {
  const theme = useTheme();
  const t = useT();
  const [password, setPassword] = useState("");

  return (
    <ScrollView
      testID="supervisor-login"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg, flexGrow: 1 }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
      >
        {t("supervisor.login.title")}
      </Text>
      <ErrorBanner message={errorMessage} testID="login-error" />
      <PasswordField
        label={t("auth.password")}
        value={password}
        onChangeText={setPassword}
        testID="password-input"
        returnKeyType="done"
        onSubmitEditing={() => onSubmit?.(password)}
      />
      <Button
        label={t("auth.login")}
        onPress={() => onSubmit?.(password)}
        disabled={disabled || password.length === 0}
        testID="login-button"
      />
    </ScrollView>
  );
}
