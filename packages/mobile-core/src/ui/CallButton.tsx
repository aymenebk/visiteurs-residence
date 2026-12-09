import { Linking, Text } from "react-native";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";
import { Button } from "./Button";

export interface CallButtonProps {
  /** Representative phone number of the Bloc (`representativePhone`), or null when none is set. */
  phone: string | null;
  /** Called after the call has been started, e.g. to offer the optional call reason (FR-019). */
  onCallStarted?: () => void;
  /** Replaces `Linking.openURL("tel:…")`, mainly for tests. */
  openUrl?: (url: string) => Promise<unknown>;
  testID?: string;
}

/** Calls the Bloc representative; with no number it explains why and does nothing (spec edge case). */
export function CallButton({
  phone,
  onCallStarted,
  openUrl = (url) => Linking.openURL(url),
  testID = "call-button",
}: CallButtonProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  const number = phone?.trim() ?? "";
  if (number === "") {
    return (
      <Text
        testID={`${testID}-unavailable`}
        style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.body }}
      >
        {t("call.noNumber")}
      </Text>
    );
  }
  return (
    <Button
      label={t("call.representative")}
      testID={testID}
      onPress={() => {
        // A phone with no dialer rejects: do not report a call that never started.
        openUrl(`tel:${number.replace(/\s+/g, "")}`).then(
          () => onCallStarted?.(),
          () => undefined,
        );
      }}
    />
  );
}
