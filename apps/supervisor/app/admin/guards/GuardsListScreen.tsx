import { useEffect, useState } from "react";
import { FlatList, Text, View } from "react-native";
import { Button, DataTableRow, useTheme } from "@visiteurs/mobile-core";
import { useAdminSource } from "../../fake/AdminSourceContext";
import type { GuardAccount, GuardList } from "../../fake/admin";
import { useT } from "../../i18n";
import { formatTime } from "../../format";

export interface GuardsListScreenProps {
  onOpenGuard?: (guardId: string) => void;
  onCreate?: () => void;
  /** Reloads the list each time the screen becomes visible again (after an action elsewhere). */
  focused?: boolean;
}

/** Guard accounts with the active count against the limit of 10 and the lock state (US3, US5). */
export function GuardsListScreen({ onOpenGuard, onCreate, focused = true }: GuardsListScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useAdminSource();
  const [list, setList] = useState<GuardList | null>(null);

  useEffect(() => {
    if (!focused) return undefined;
    let cancelled = false;
    void source.listGuards().then((l) => {
      if (!cancelled) setList(l);
    });
    return () => {
      cancelled = true;
    };
  }, [source, focused]);

  const stateLabel = (g: GuardAccount) =>
    !g.active
      ? t("admin.guard.inactive")
      : g.lock.locked && g.lock.lockedUntil
        ? t("admin.guard.locked", { time: formatTime(g.lock.lockedUntil) })
        : t("admin.guard.active");

  return (
    <View testID="guards-list" style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
        >
          {t("admin.guards.title")}
        </Text>
        {list ? (
          <Text
            testID="guards-count"
            style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.body }}
          >
            {t("admin.guards.count", { count: list.activeCount, limit: list.activeLimit })}
          </Text>
        ) : null}
        <Button
          label={t("admin.guards.create")}
          onPress={() => onCreate?.()}
          testID="guard-create"
        />
      </View>
      <FlatList
        data={list?.items ?? []}
        keyExtractor={(g) => g.id}
        ListEmptyComponent={
          list ? (
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSizes.body,
                padding: theme.spacing.lg,
              }}
            >
              {t("admin.guards.empty")}
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => (
          <DataTableRow
            testID={`guard-${item.identifier}`}
            title={item.identifier}
            details={[
              { label: t("admin.guard.state"), value: stateLabel(item) },
              ...(item.mustChangePassword
                ? [{ label: t("auth.password"), value: t("admin.guard.mustChange") }]
                : []),
            ]}
            onPress={() => onOpenGuard?.(item.id)}
          />
        )}
      />
    </View>
  );
}
