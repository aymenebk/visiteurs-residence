import { StyleSheet, Text, View } from "react-native";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";

/** Local queue item states that matter to the guard (spec 005 data model, `pending_items.status`). */
export type PillStatus = "pending" | "sending" | "synced" | "quarantined";

export interface StatusPillProps {
  status: PillStatus;
  testID?: string;
}

const LABEL_KEY = {
  pending: "status.pending",
  sending: "status.sending",
  synced: "status.synced",
  quarantined: "status.quarantined",
} as const satisfies Record<PillStatus, CoreMessageKey>;

/**
 * Small status label for a queued item. The meaning is always in the text; colour only adds
 * emphasis (a quarantined item needs the guard's attention, so it uses the danger colours).
 */
export function StatusPill({ status, testID }: StatusPillProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  const attention = status === "quarantined";
  const done = status === "synced";
  return (
    <View
      accessible
      testID={testID}
      style={[
        styles.pill,
        {
          backgroundColor: attention
            ? theme.colors.dangerSurface
            : done
              ? theme.colors.primary
              : theme.colors.surface,
          borderColor: attention
            ? theme.colors.danger
            : done
              ? theme.colors.primary
              : theme.colors.border,
          paddingHorizontal: theme.spacing.sm,
          paddingVertical: theme.spacing.xs,
        },
      ]}
    >
      <Text
        style={{
          color: done ? theme.colors.onPrimary : theme.colors.text,
          fontSize: theme.fontSizes.label,
          fontWeight: "600",
        }}
      >
        {t(LABEL_KEY[status])}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { alignSelf: "flex-start", borderWidth: 2, borderRadius: 999 },
});
