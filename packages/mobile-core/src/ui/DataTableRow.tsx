import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme";

export interface DataTableRowProps {
  /** Main text of the row, e.g. the plate. */
  title: string;
  /** Label/value pairs shown under the title (Bloc, Apartment, entry time…). */
  details?: readonly { label: string; value: string }[];
  /** Badges or pills shown next to the title (e.g. `FlagBadge`). */
  badges?: ReactNode;
  /** Makes the whole row tappable (at least 48 dp high). */
  onPress?: () => void;
  testID?: string;
}

/** One line of a list or search result: title, optional badges, then `label : value` details. */
export function DataTableRow({ title, details = [], badges, onPress, testID }: DataTableRowProps) {
  const theme = useTheme();
  const body = (
    <View style={{ gap: theme.spacing.xs }}>
      <View style={[styles.head, { gap: theme.spacing.sm }]}>
        <Text
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "700" }}
        >
          {title}
        </Text>
        {badges}
      </View>
      {details.map((d) => (
        <Text
          key={d.label}
          style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}
        >
          {`${d.label} : ${d.value}`}
        </Text>
      ))}
    </View>
  );
  const frame = {
    minHeight: theme.minTouchTarget,
    padding: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    justifyContent: "center",
  } as const;
  if (!onPress) {
    return (
      <View testID={testID} style={frame}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      testID={testID}
      style={frame}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
});
