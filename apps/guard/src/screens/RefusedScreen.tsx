// « Refusés » (005:T022, US4): the items the server answered 202 to, with the reason. The guard
// acknowledges each one; the phone then forgets it, the server keeps it for the Responsable (D-8).
import type { Quarantined } from "@visiteurs/contract";
import { Button, errorMessage, StatusPill, useTheme } from "@visiteurs/mobile-core";
import { FlatList, Text, View } from "react-native";

import { translator, useT } from "../i18n";
import type { QueueItem } from "../offline/db/queue";
import { formatDateTime, twoDigits } from "../vehicles/format";

export interface RefusedScreenProps {
  items: QueueItem[];
  onAcknowledge: (idempotencyKey: string) => void;
}

export function RefusedScreen({ items, onAcknowledge }: RefusedScreenProps) {
  const theme = useTheme();
  const t = useT();
  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };
  const muted = { color: theme.colors.textMuted, fontSize: theme.fontSizes.label };
  return (
    <FlatList
      testID="refused-list"
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
      data={items}
      keyExtractor={(item) => item.idempotencyKey}
      ListHeaderComponent={
        <View style={{ gap: theme.spacing.sm }}>
          <Text
            accessibilityRole="header"
            style={[text, { fontSize: theme.fontSizes.title, fontWeight: "700" }]}
          >
            {t("guard.refused.title")}
          </Text>
          {items.length > 0 ? <Text style={muted}>{t("guard.refused.hint")}</Text> : null}
        </View>
      }
      ListEmptyComponent={
        <Text testID="refused-empty" style={muted}>
          {t("guard.refused.empty")}
        </Text>
      }
      renderItem={({ item }) => {
        const { payload } = item;
        const { reason } = item.serverResult as Quarantined;
        return (
          <View
            testID={`refused-${item.idempotencyKey}`}
            style={{
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radii.md,
              padding: theme.spacing.md,
              gap: theme.spacing.sm,
            }}
          >
            <StatusPill status="quarantined" />
            <Text style={[text, { fontWeight: "700" }]}>
              {t(item.kind === "exit" ? "guard.refused.exit" : "guard.refused.entry")}
              {"plate" in payload ? ` · ${payload.plate}` : ""}
            </Text>
            {"apartment" in payload ? (
              <Text style={text}>
                {t("guard.visit.destination", {
                  bloc: twoDigits(payload.bloc),
                  apartment: twoDigits(payload.apartment),
                })}
              </Text>
            ) : null}
            <Text style={muted}>
              {t("guard.refused.capturedAt", { at: formatDateTime(item.capturedAt) })}
            </Text>
            <Text style={text}>{errorMessage(reason, {}, translator)}</Text>
            <Button
              label={t("guard.refused.acknowledge")}
              onPress={() => onAcknowledge(item.idempotencyKey)}
              testID={`acknowledge-${item.idempotencyKey}`}
            />
          </View>
        );
      }}
    />
  );
}
