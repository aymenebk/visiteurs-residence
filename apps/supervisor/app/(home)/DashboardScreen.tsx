import { ScrollView, Text, View } from "react-native";
import { Button, ErrorBanner, LogoutButton, useTheme } from "@visiteurs/mobile-core";
import type { MonitoringSummary } from "../hooks/useMonitoring";
import { useT } from "../i18n";

export interface DashboardScreenProps {
  /** Latest figures from the polling hook; null until the first answer. */
  summary?: MonitoringSummary | null;
  /** The last poll failed: the figures may be out of date. */
  stale?: boolean;
  onOpenPresent?: () => void;
  onOpenSearch?: () => void;
  onOpenGuards?: () => void;
  onOpenBlocs?: () => void;
  onOpenAccount?: () => void;
  onOpenReview?: () => void;
  onOpenExports?: () => void;
  /** Manual logout (wired in App, 001:T038). */
  onLogout?: () => void;
}

/** Gestion Visiteurs dashboard (CDC §4.2): vehicles inside, entries today, quick access. */
export function DashboardScreen({
  summary = null,
  stale = false,
  onOpenPresent,
  onOpenSearch,
  onOpenGuards,
  onOpenBlocs,
  onOpenAccount,
  onOpenReview,
  onOpenExports,
  onLogout,
}: DashboardScreenProps) {
  const theme = useTheme();
  const t = useT();
  const figures = [
    { key: "present", label: t("supervisor.dashboard.present"), value: summary?.presentCount },
    { key: "entries", label: t("supervisor.dashboard.entriesToday"), value: summary?.entriesToday },
    { key: "review", label: t("supervisor.dashboard.review"), value: summary?.reviewOpenCount },
  ];
  return (
    <ScrollView
      testID="supervisor-dashboard"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg, flexGrow: 1 }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
      >
        {t("supervisor.dashboard.title")}
      </Text>
      <ErrorBanner
        message={stale ? t("supervisor.dashboard.stale") : null}
        testID="dashboard-stale"
      />
      <View style={{ gap: theme.spacing.md }}>
        {figures.map((f) => (
          <View
            key={f.key}
            testID={`figure-${f.key}`}
            accessible
            style={{
              borderWidth: 2,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.md,
              backgroundColor: theme.colors.surface,
              padding: theme.spacing.md,
              gap: theme.spacing.xs,
            }}
          >
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
              {f.label}
            </Text>
            <Text style={{ color: theme.colors.text, fontSize: 40, fontWeight: "700" }}>
              {f.value ?? "—"}
            </Text>
          </View>
        ))}
      </View>
      <Button
        label={t("supervisor.dashboard.openPresent")}
        onPress={() => onOpenPresent?.()}
        testID="open-present"
      />
      <Button
        label={t("supervisor.dashboard.openSearch")}
        variant="secondary"
        onPress={() => onOpenSearch?.()}
        testID="open-search"
      />
      <Button
        label={t("supervisor.dashboard.openReview")}
        variant="secondary"
        onPress={() => onOpenReview?.()}
        testID="open-review"
      />
      <Button
        label={t("supervisor.dashboard.openExports")}
        variant="secondary"
        onPress={() => onOpenExports?.()}
        testID="open-exports"
      />
      <Button
        label={t("supervisor.dashboard.openGuards")}
        variant="secondary"
        onPress={() => onOpenGuards?.()}
        testID="open-guards"
      />
      <Button
        label={t("supervisor.dashboard.openBlocs")}
        variant="secondary"
        onPress={() => onOpenBlocs?.()}
        testID="open-blocs"
      />
      <Button
        label={t("supervisor.dashboard.openAccount")}
        variant="secondary"
        onPress={() => onOpenAccount?.()}
        testID="open-account"
      />
      <LogoutButton onPress={() => onLogout?.()} />
    </ScrollView>
  );
}
