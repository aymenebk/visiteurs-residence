import { useEffect, useState } from "react";
import { FlatList, Text, View } from "react-native";
import { DataTableRow, useTheme } from "@visiteurs/mobile-core";
import { useAdminSource } from "../../fake/AdminSourceContext";
import type { BlocContact } from "../../fake/admin";
import { useT } from "../../i18n";

export interface BlocsListScreenProps {
  onOpenBloc?: (number: number) => void;
  /** Reloads the list each time the screen becomes visible again (after an edit). */
  focused?: boolean;
}

/** Blocs 01–11 with their representative; missing name or number is shown as missing (US2). */
export function BlocsListScreen({ onOpenBloc, focused = true }: BlocsListScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useAdminSource();
  const [blocs, setBlocs] = useState<BlocContact[]>([]);

  useEffect(() => {
    if (!focused) return undefined;
    let cancelled = false;
    void source.listBlocs().then((list) => {
      if (!cancelled) setBlocs(list);
    });
    return () => {
      cancelled = true;
    };
  }, [source, focused]);

  return (
    <View testID="blocs-list" style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Text
        accessibilityRole="header"
        style={{
          color: theme.colors.text,
          fontSize: theme.fontSizes.title,
          fontWeight: "700",
          padding: theme.spacing.lg,
        }}
      >
        {t("admin.blocs.title")}
      </Text>
      <FlatList
        data={blocs}
        keyExtractor={(b) => String(b.number)}
        initialNumToRender={11}
        renderItem={({ item }) => (
          <DataTableRow
            testID={`bloc-${item.number}`}
            title={`${t("visit.bloc")} ${String(item.number).padStart(2, "0")}`}
            details={[
              {
                label: t("admin.blocs.name"),
                value: item.representativeName ?? t("admin.blocs.noRepresentative"),
              },
              {
                label: t("admin.blocs.phone"),
                value: item.representativePhone ?? t("admin.blocs.noPhone"),
              },
            ]}
            onPress={() => onOpenBloc?.(item.number)}
          />
        )}
      />
    </View>
  );
}
