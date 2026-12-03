import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../theme";

export const BIG_ACTION_MIN_HEIGHT = 88;

export interface BigActionButtonProps {
  label: string;
  onPress: () => void;
  /** `primary` for the main action (Entrée), `secondary` for the other (Sortie). */
  variant?: "primary" | "secondary";
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Main action of a home screen: at least 88 dp high, easy to hit with gloves or in the dark. */
export function BigActionButton({
  label,
  onPress,
  variant = "primary",
  disabled = false,
  testID,
  style,
}: BigActionButtonProps) {
  const theme = useTheme();
  const { colors } = theme;
  const palette =
    variant === "primary"
      ? { bg: colors.primary, fg: colors.onPrimary, border: colors.primary }
      : { bg: colors.surface, fg: colors.text, border: colors.border };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={[
        styles.base,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderRadius: theme.radii.md,
          padding: theme.spacing.lg,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      <Text style={{ color: palette.fg, fontSize: theme.fontSizes.title, fontWeight: "700" }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: BIG_ACTION_MIN_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
  },
});
