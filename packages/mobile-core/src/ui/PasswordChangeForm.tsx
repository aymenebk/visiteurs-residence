import { useState } from "react";
import { View } from "react-native";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";
import { Button } from "./Button";
import { ErrorBanner } from "./ErrorBanner";
import { checkPasswordRules } from "./passwordRules";
import { PasswordField } from "./PasswordField";
import { PasswordRulesHint } from "./PasswordRulesHint";

export interface PasswordChangeFormProps {
  /** Ask for the current password first (the Responsable changing their own password, FR-008). */
  requireCurrent?: boolean;
  /** Called only with a new password that meets the rules and matches its confirmation. */
  onSubmit: (values: { currentPassword?: string; newPassword: string }) => void;
  /** Already-translated server or network error to show above the form. */
  errorMessage?: string | null;
  /** Disables the form while the request is running. */
  submitting?: boolean;
  /** Already-translated button label; default « Changer le mot de passe ». */
  submitLabel?: string;
  testID?: string;
}

/**
 * Password change shared by both apps: guard first login (FR-006), Responsable own password
 * (FR-008). The rules shown here are advisory; the server decides.
 */
export function PasswordChangeForm({
  requireCurrent = false,
  onSubmit,
  errorMessage = null,
  submitting = false,
  submitLabel,
  testID = "password-change",
}: PasswordChangeFormProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");

  const rules = checkPasswordRules(next);
  const mismatch = confirm.length > 0 && confirm !== next;
  const canSubmit =
    !submitting && rules.ok && confirm === next && (!requireCurrent || current.length > 0);

  return (
    <View style={{ gap: theme.spacing.md }} testID={testID}>
      <ErrorBanner message={errorMessage} testID={`${testID}-error`} />
      {requireCurrent ? (
        <PasswordField
          label={t("password.current")}
          value={current}
          onChangeText={setCurrent}
          autoComplete="current-password"
          testID={`${testID}-current`}
        />
      ) : null}
      <PasswordField
        label={t("password.new")}
        value={next}
        onChangeText={setNext}
        autoComplete="new-password"
        testID={`${testID}-new`}
      />
      <PasswordRulesHint password={next} testID={`${testID}-rules`} />
      <PasswordField
        label={t("password.confirm")}
        value={confirm}
        onChangeText={setConfirm}
        autoComplete="new-password"
        testID={`${testID}-confirm`}
      />
      <ErrorBanner
        message={mismatch ? t("password.mismatch") : null}
        testID={`${testID}-mismatch`}
      />
      <Button
        label={submitLabel ?? t("password.change")}
        disabled={!canSubmit}
        onPress={() =>
          onSubmit(
            requireCurrent
              ? { currentPassword: current, newPassword: next }
              : { newPassword: next },
          )
        }
        testID={`${testID}-submit`}
      />
    </View>
  );
}
