import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme";

export interface NumberPickerProps {
  label: string;
  /** Inclusive range, shown as two digits (`01`). */
  min: number;
  max: number;
  value: number | null;
  onChange: (value: number) => void;
  /** Prefix for the option test IDs: `<testID>-<n>` (n is not padded). */
  testID?: string;
}

/** `5` → `"05"`. */
export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Option size and gap, larger than the minimum so a gloved or one-handed tap does not hit a neighbour. */
export const PICKER_OPTION_SIZE = 56;

/** Wrapping grid of at least 56 dp options; the selected one is announced as selected. */
export function NumberPicker({ label, min, max, value, onChange, testID }: NumberPickerProps) {
  const theme = useTheme();
  const options = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <View style={{ gap: theme.spacing.xs }} testID={testID}>
      <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>{label}</Text>
      <View style={[styles.grid, { gap: theme.spacing.md }]}>
        {options.map((n) => {
          const selected = n === value;
          return (
            <Pressable
              key={n}
              accessibilityRole="button"
              accessibilityLabel={`${label} ${pad2(n)}`}
              accessibilityState={{ selected }}
              onPress={() => onChange(n)}
              testID={testID ? `${testID}-${n}` : undefined}
              style={{
                minWidth: PICKER_OPTION_SIZE,
                minHeight: PICKER_OPTION_SIZE,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 2,
                borderRadius: theme.radii.md,
                borderColor: selected ? theme.colors.primary : theme.colors.border,
                backgroundColor: selected ? theme.colors.primary : theme.colors.surface,
              }}
            >
              <Text
                style={{
                  color: selected ? theme.colors.onPrimary : theme.colors.text,
                  fontSize: theme.fontSizes.body,
                  fontWeight: selected ? "700" : "500",
                }}
              >
                {pad2(n)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ grid: { flexDirection: "row", flexWrap: "wrap" } });
