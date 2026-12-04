import type { Bloc } from "@visiteurs/contract";
import { ErrorBanner, useTheme } from "@visiteurs/mobile-core";
import { FlatList, Pressable, RefreshControl, Text } from "react-native";

import { useT } from "../i18n";
import { twoDigits } from "../vehicles/format";

export interface BlocListScreenProps {
  blocs: Bloc[] | null;
  loading: boolean;
  message: string | null;
  onRefresh?: () => void;
  /** Opens the call screen for this Bloc. */
  onOpen?: (bloc: number) => void;
}

/** Blocs 01–11 and their representative, to call any Bloc (002:T024, FR-018). */
export function BlocListScreen({
  blocs,
  loading,
  message,
  onRefresh,
  onOpen,
}: BlocListScreenProps) {
  const theme = useTheme();
  const t = useT();
  return (
    <FlatList
      testID="bloc-list"
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.sm }}
      data={blocs ?? []}
      keyExtractor={(b) => String(b.number)}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => onRefresh?.()} />}
      ListHeaderComponent={<ErrorBanner message={message} testID="bloc-list-error" />}
      renderItem={({ item }) => (
        <Pressable
          testID={`bloc-${item.number}`}
          accessibilityRole="button"
          onPress={() => onOpen?.(item.number)}
          style={{
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radii.md,
            padding: theme.spacing.md,
            minHeight: 64,
            justifyContent: "center",
          }}
        >
          <Text
            style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "600" }}
          >
            {t("guard.blocs.item", { bloc: twoDigits(item.number) })}
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
            {item.representativePhone
              ? (item.representativeName ?? t("guard.call.unnamed"))
              : t("guard.blocs.noRepresentative")}
          </Text>
        </Pressable>
      )}
    />
  );
}
