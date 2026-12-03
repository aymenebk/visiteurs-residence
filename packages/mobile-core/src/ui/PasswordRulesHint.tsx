import { Text, View } from "react-native";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";
import { checkPasswordRules } from "./passwordRules";

export interface PasswordRulesHintProps {
  /** The password being typed; each rule shows whether it is met so far. */
  password: string;
  testID?: string;
}

/** Lists the password rules with a ✓ or ✗ in front of each (text, not colour alone). */
export function PasswordRulesHint({ password, testID = "password-rules" }: PasswordRulesHintProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  const result = checkPasswordRules(password);
  const rules = [
    { key: "length", met: result.length, label: t("password.ruleLength") },
    { key: "letter", met: result.letter, label: t("password.ruleLetter") },
    { key: "digit", met: result.digit, label: t("password.ruleDigit") },
  ] as const;
  return (
    <View testID={testID} style={{ gap: theme.spacing.xs }}>
      <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
        {t("password.rulesTitle")}
      </Text>
      {rules.map((rule) => (
        <Text
          key={rule.key}
          testID={`${testID}-${rule.key}`}
          accessibilityState={{ checked: rule.met }}
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}
        >
          {`${rule.met ? "✓" : "✗"} ${rule.label}`}
        </Text>
      ))}
    </View>
  );
}
