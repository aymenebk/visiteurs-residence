import { StyleSheet, Text, View } from "react-native";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";

export interface OfflineBannerProps {
  /** No network right now. */
  offline: boolean;
  /** Items waiting on the device (status `pending` or `sending`). */
  pendingCount: number;
  /** Age in minutes of the oldest pending item; omitted or null when there is none. */
  oldestAgeMinutes?: number | null;
  testID?: string;
}

/** `45` → `"45 min"`, `150` → `"2 h"`, `3000` → `"2 j"`. */
function useAgeText(minutes: number): string {
  const t = useTranslator<CoreMessageKey>();
  if (minutes < 60) return t("offline.minutes", { n: Math.max(0, Math.floor(minutes)) });
  if (minutes < 24 * 60) return t("offline.hours", { n: Math.floor(minutes / 60) });
  return t("offline.days", { n: Math.floor(minutes / (24 * 60)) });
}

/**
 * Header strip of the guard app (spec 005 FR-002): "Hors connexion" when there is no network, and
 * how many items are pending with the age of the oldest. Online with items still pending it reads
 * "Synchronisation en cours". Renders nothing when online with nothing pending.
 */
export function OfflineBanner({
  offline,
  pendingCount,
  oldestAgeMinutes,
  testID = "offline-banner",
}: OfflineBannerProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  const age = useAgeText(oldestAgeMinutes ?? 0);
  if (!offline && pendingCount <= 0) return null;

  const title = offline ? t("offline.banner") : t("offline.syncing");
  const pending =
    pendingCount <= 0
      ? null
      : pendingCount === 1
        ? t("offline.pendingOne")
        : t("offline.pendingMany", { count: pendingCount });
  const oldest = pendingCount > 0 && oldestAgeMinutes != null ? t("offline.oldest", { age }) : null;

  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
      style={[
        styles.box,
        {
          backgroundColor: offline ? theme.colors.dangerSurface : theme.colors.surface,
          borderColor: offline ? theme.colors.danger : theme.colors.border,
          padding: theme.spacing.sm,
          gap: theme.spacing.xs,
        },
      ]}
    >
      <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "700" }}>
        {title}
      </Text>
      {pending ? (
        <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>
          {oldest ? `${pending} · ${oldest}` : pending}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ box: { borderBottomWidth: 2 } });
