import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, Text } from "react-native";
import { ErrorBanner, PasswordChangeForm, TextField, useTheme } from "@visiteurs/mobile-core";
import { useAdminSource } from "../../fake/AdminSourceContext";
import { IDENTIFIER_PATTERN } from "../../fake/admin";
import { useT, type AppMessageKey } from "../../i18n";
import { adminErrorKey } from "../errors";

export interface CreateGuardScreenProps {
  /** Called with the new guard's id after a successful creation. */
  onCreated?: (guardId: string) => void;
}

/** New guard: identifier + initial password; the guard must change it at first login (Q2). */
export function CreateGuardScreen({ onCreated }: CreateGuardScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useAdminSource();
  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState<AppMessageKey | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Remounts the password form after a creation so the typed password is not kept.
  const [formKey, setFormKey] = useState(0);

  const valid = IDENTIFIER_PATTERN.test(identifier);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView
        testID="create-guard"
        keyboardShouldPersistTaps="handled"
        style={{ backgroundColor: theme.colors.background }}
        contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
      >
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
        >
          {t("admin.create.title")}
        </Text>
        <ErrorBanner message={error ? t(error) : null} testID="create-error" />
        {notice ? (
          <Text
            testID="create-notice"
            accessibilityLiveRegion="polite"
            style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "600" }}
          >
            {notice}
          </Text>
        ) : null}
        <TextField
          label={t("admin.create.identifier")}
          value={identifier}
          onChangeText={(text) => {
            setIdentifier(text);
            setNotice(null);
          }}
          maxLength={32}
          testID="create-identifier"
        />
        {identifier.length > 0 && !valid ? (
          <ErrorBanner
            message={t("admin.error.VALIDATION_FAILED")}
            testID="create-identifier-error"
          />
        ) : null}
        <PasswordChangeForm
          key={formKey}
          testID="create-password"
          submitLabel={t("admin.create.submit")}
          submitting={busy || !valid}
          onSubmit={({ newPassword }) => {
            setBusy(true);
            setError(null);
            setNotice(null);
            source
              .createGuard({ identifier, initialPassword: newPassword })
              .then((guard) => {
                setNotice(t("admin.create.done", { identifier: guard.identifier }));
                setIdentifier("");
                setFormKey((k) => k + 1);
                onCreated?.(guard.id);
              })
              .catch((e: unknown) => setError(adminErrorKey(e)))
              .finally(() => setBusy(false));
          }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
