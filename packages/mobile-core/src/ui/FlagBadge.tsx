import { StyleSheet, Text, View } from "react-native";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";

/** Flags on a passage (spec 002: "sans photo", non-standard plate). */
export type FlagKind = "noPhoto" | "nonStandardPlate";

export interface FlagBadgeProps {
  kind: FlagKind;
  testID?: string;
}

const LABEL_KEY = {
  noPhoto: "flag.noPhoto",
  nonStandardPlate: "flag.nonStandardPlate",
} as const satisfies Record<FlagKind, CoreMessageKey>;

/** Small label drawn with colour and text, so it does not rely on colour alone. */
export function FlagBadge({ kind, testID }: FlagBadgeProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  return (
    <View
      accessible
      testID={testID}
      style={[
        styles.badge,
        {
          backgroundColor: theme.colors.dangerSurface,
          borderColor: theme.colors.danger,
          borderRadius: theme.radii.md,
          paddingHorizontal: theme.spacing.sm,
          paddingVertical: theme.spacing.xs,
        },
      ]}
    >
      <Text
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.label, fontWeight: "600" }}
      >
        {t(LABEL_KEY[kind])}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({ badge: { alignSelf: "flex-start", borderWidth: 2 } });
