import type { Movement, Visit } from "@visiteurs/contract";
import { useTheme } from "@visiteurs/mobile-core";
import { Pressable, Text } from "react-native";

import { useT } from "../i18n";
import { formatDateTime, twoDigits } from "../vehicles/format";

export interface VisitCardProps {
  visit: Visit;
  /** Shows the plate on top (present list); the record screen already shows it. */
  showPlate?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** One visit: destination, entry and exit with the guard for each movement (FR-016). */
export function VisitCard({ visit, showPlate = false, onPress, testID }: VisitCardProps) {
  const theme = useTheme();
  const t = useT();
  const flags = (m: Movement) =>
    [m.withoutPhoto && t("guard.visit.withoutPhoto"), m.offline && t("guard.visit.offline")]
      .filter(Boolean)
      .map((f) => ` · ${String(f)}`)
      .join("");
  const muted = { color: theme.colors.textMuted, fontSize: theme.fontSizes.label };
  const body = { color: theme.colors.text, fontSize: theme.fontSizes.body };

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={{
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radii.md,
        padding: theme.spacing.md,
        gap: theme.spacing.xs,
      }}
    >
      {showPlate ? (
        <Text style={[body, { fontSize: theme.fontSizes.title, fontWeight: "700" }]}>
          {visit.plate}
        </Text>
      ) : null}
      <Text style={[body, { fontWeight: "600" }]}>
        {t("guard.visit.destination", {
          bloc: twoDigits(visit.bloc),
          apartment: twoDigits(visit.apartment),
        })}
      </Text>
      <Text style={muted}>
        {t("guard.visit.entry", {
          at: formatDateTime(visit.entry.at),
          guard: visit.entry.guard.identifier,
        })}
        {flags(visit.entry)}
      </Text>
      <Text style={muted}>
        {visit.exit
          ? t("guard.visit.exit", {
              at: formatDateTime(visit.exit.at),
              guard: visit.exit.guard.identifier,
            }) + flags(visit.exit)
          : t("guard.visit.inside")}
      </Text>
      {visit.closedOnReentry ? <Text style={muted}>{t("guard.visit.closedOnReentry")}</Text> : null}
    </Pressable>
  );
}
