import {
  Button,
  ErrorBanner,
  PasswordField,
  TextField,
  useTheme,
  type TextFieldInstance,
} from "@visiteurs/mobile-core";
import { useRef, useState } from "react";
import { ScrollView, Text } from "react-native";

import { useT } from "../i18n";

export interface LoginCredentials {
  identifier: string;
  password: string;
}

export interface LoginScreenProps {
  /** Already-translated error to display (wired to the API in 001:T032). */
  errorMessage?: string | null;
  /** Receives the typed credentials; the API call is added in 001:T032. */
  onSubmit?: (credentials: LoginCredentials) => void;
  /** While a login request is in flight (T032). */
  disabled?: boolean;
  /** Shown discreetly under the form, e.g. « API : mock » in development. */
  footer?: string;
}

/** Guard sign-in: identifier + password, large controls (FR-001, FR-019). Layout only (T015). */
export function LoginScreen({ errorMessage, onSubmit, disabled, footer }: LoginScreenProps) {
  const theme = useTheme();
  const t = useT();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const passwordRef = useRef<TextFieldInstance>(null);

  const canSubmit = !disabled && identifier.trim().length > 0 && password.length > 0;
  const submit = () => {
    if (canSubmit) onSubmit?.({ identifier: identifier.trim(), password });
  };

  return (
    <ScrollView
      testID="guard-login"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{
        padding: theme.spacing.lg,
        gap: theme.spacing.lg,
        flexGrow: 1,
        justifyContent: "center",
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
      >
        {t("guard.appName")}
      </Text>
      <ErrorBanner message={errorMessage} testID="login-error" />
      <TextField
        label={t("auth.identifier")}
        value={identifier}
        onChangeText={setIdentifier}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
        testID="identifier-input"
      />
      <PasswordField
        ref={passwordRef}
        label={t("auth.password")}
        value={password}
        onChangeText={setPassword}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="done"
        onSubmitEditing={submit}
        testID="password-input"
      />
      <Button
        label={t("auth.login")}
        onPress={submit}
        disabled={!canSubmit}
        testID="login-button"
      />
      {footer ? (
        <Text
          testID="login-footer"
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSizes.label,
            textAlign: "center",
          }}
        >
          {footer}
        </Text>
      ) : null}
    </ScrollView>
  );
}
