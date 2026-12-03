import { useEffect, useState } from "react";
import { FlatList, Text, View } from "react-native";
import { DataTableRow, FlagBadge, useTheme } from "@visiteurs/mobile-core";
import { useMonitoringSource } from "../fake/MonitoringSourceContext";
import type { MonitoredVisit } from "../fake/monitoring";
import { formatDateTime, formatDuration } from "../format";
import { useT } from "../i18n";

export interface PresentListScreenProps {
  /** Opens the vehicle record. */
  onOpenVehicle?: (vehicleId: string) => void;
}

/** Vehicles currently inside (CDC §4.5): plate, Bloc, Apartment, entry time, duration, guard. */
export function PresentListScreen({ onOpenVehicle }: PresentListScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useMonitoringSource();
  const [items, setItems] = useState<MonitoredVisit[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void source.listPresent().then((list) => {
      if (!cancelled) setItems(list);
    });
    return () => {
      cancelled = true;
    };
  }, [source]);

  return (
    <View testID="present-list" style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Text
        accessibilityRole="header"
        style={{
          color: theme.colors.text,
          fontSize: theme.fontSizes.title,
          fontWeight: "700",
          padding: theme.spacing.lg,
        }}
      >
        {t("present.title")}
      </Text>
      {items === null ? undefined : (
        <Text
          testID="present-count"
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSizes.body,
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.sm,
          }}
        >
          {t("present.count", { count: items.length })}
        </Text>
      )}
      <FlatList
        data={items ?? []}
        keyExtractor={(v) => v.id}
        ListEmptyComponent={
          items === null ? undefined : (
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSizes.body,
                padding: theme.spacing.lg,
              }}
            >
              {t("present.empty")}
            </Text>
          )
        }
        renderItem={({ item }) => (
          <DataTableRow
            testID={`present-${item.id}`}
            title={item.plate}
            badges={item.plateNonStandard ? <FlagBadge kind="nonStandardPlate" /> : undefined}
            details={[
              { label: t("visit.bloc"), value: String(item.bloc).padStart(2, "0") },
              { label: t("visit.apartment"), value: String(item.apartment).padStart(2, "0") },
              { label: t("visit.entry"), value: formatDateTime(item.entry.at) },
              { label: t("visit.duration"), value: formatDuration(item.entry.at) },
              { label: t("visit.guard"), value: item.entry.guard.identifier },
            ]}
            onPress={() => onOpenVehicle?.(item.vehicleId)}
          />
        )}
      />
    </View>
  );
}
