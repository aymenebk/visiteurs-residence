import type { Ref } from "react";
import { Pressable, Text, View } from "react-native";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";
import { TextField, type TextFieldInstance } from "./TextField";

export interface PlateFieldProps {
  /** Text as typed or read by the OCR; the guard checks and corrects it (FR-003). */
  value: string;
  onChangeText: (text: string) => void;
  /**
   * Whether the *normalized* plate is standard (`isStandardPlate(normalizePlate(value))` from
   * `@visiteurs/contract`). Computed by the app: `mobile-core` does not depend on the contract at
   * runtime. Pass `true` while the field is empty so no warning shows before typing.
   */
  standard: boolean;
  /** Explicit guard confirmation of a non-standard plate (`plateNonStandardConfirmed`, Q3). */
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  ref?: Ref<TextFieldInstance>;
  testID?: string;
}

/**
 * Plate input for `XXXXXXX.XXX.XX`. It never rewrites what the guard types. When the plate is not
 * standard it shows a warning and a confirmation checkbox, which the guard must tick before saving.
 * Editing the plate clears an earlier confirmation, so it never applies to a different plate.
 */
export function PlateField({
  value,
  onChangeText,
  standard,
  confirmed,
  onConfirmedChange,
  ref,
  testID = "plate-field",
}: PlateFieldProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <TextField
        ref={ref}
        label={t("plate.label")}
        placeholder={t("plate.format")}
        value={value}
        onChangeText={(text) => {
          if (confirmed) onConfirmedChange(false);
          onChangeText(text);
        }}
        autoCapitalize="characters"
        maxLength={32}
        testID={testID}
      />
      {standard ? null : (
        <View style={{ gap: theme.spacing.sm }}>
          <Text
            accessibilityRole="alert"
            testID={`${testID}-warning`}
            style={{ color: theme.colors.danger, fontSize: theme.fontSizes.label }}
          >
            {t("plate.nonStandard")}
          </Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: confirmed }}
            accessibilityLabel={t("plate.confirmNonStandard")}
            onPress={() => onConfirmedChange(!confirmed)}
            testID={`${testID}-confirm`}
            style={{
              minHeight: theme.minTouchTarget,
              flexDirection: "row",
              alignItems: "center",
              gap: theme.spacing.sm,
            }}
          >
            <View
              style={{
                width: 28,
                height: 28,
                borderWidth: 2,
                borderRadius: 6,
                borderColor: theme.colors.border,
                backgroundColor: confirmed ? theme.colors.primary : theme.colors.surface,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {confirmed ? <Text style={{ color: theme.colors.onPrimary }}>✓</Text> : null}
            </View>
            <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.body }}>
              {t("plate.confirmNonStandard")}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
