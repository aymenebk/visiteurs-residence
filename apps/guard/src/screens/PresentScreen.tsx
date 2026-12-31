import type { PresentVisits } from "@visiteurs/contract";
import { ErrorBanner, useTheme } from "@visiteurs/mobile-core";
import { FlatList, RefreshControl, Text, View } from "react-native";

import { useT } from "../i18n";
import { DataFromNote } from "./DataFromNote";
import { VisitCard } from "./VisitCard";

export interface PresentScreenProps {
  data: PresentVisits | null;
  dataFrom?: number;
  loading: boolean;
  message: string | null;
  onRefresh?: () => void;
  /** Opens the vehicle record. */
  onOpen?: (plate: string) => void;
}

/**
 * Vehicles inside now (002:T023, FR-017, US5-3): exactly the open visits, oldest first (as the
 * server sends them). Pull down to refresh; the route also refreshes each time it is shown.
 */
export function PresentScreen({
  data,
  dataFrom,
  loading,
  message,
  onRefresh,
  onOpen,
}: PresentScreenProps) {
  const theme = useTheme();
  const t = useT();
  const muted = { color: theme.colors.textMuted, fontSize: theme.fontSizes.body };
  return (
    <FlatList
      testID="present-list"
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
      data={data?.items ?? []}
      keyExtractor={(v) => v.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => onRefresh?.()} />}
      ListHeaderComponent={
        <View style={{ gap: theme.spacing.sm }}>
          <ErrorBanner message={message} testID="present-error" />
          <DataFromNote at={dataFrom} />
          {data ? (
            <Text testID="present-count" style={[muted, { color: theme.colors.text }]}>
              {t("guard.present.count", { count: data.count })}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        data ? (
          <Text testID="present-empty" style={muted}>
            {t("guard.present.empty")}
          </Text>
        ) : undefined
      }
      renderItem={({ item }) => (
        <VisitCard
          visit={item}
          showPlate
          onPress={() => onOpen?.(item.plate)}
          testID={`present-${item.plate}`}
        />
      )}
    />
  );
}
