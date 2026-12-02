import { ScrollView, Text, View } from "react-native";
import { LogoutButton, useTheme } from "@visiteurs/mobile-core";
import { useT } from "../i18n";

export interface DashboardScreenProps {
  /** Logout handler; the real logout is wired in 001:T038. */
  onLogout?: () => void;
}

/** Placeholder Gestion Visiteurs dashboard (the real one is feature 003, CDC §4.2). */
export function DashboardScreen({ onLogout }: DashboardScreenProps) {
  const theme = useTheme();
  const t = useT();
  return (
    <ScrollView
      testID="supervisor-dashboard"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg, flexGrow: 1 }}
    >
      <View style={{ gap: theme.spacing.sm }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
        >
          {t("supervisor.dashboard.title")}
        </Text>
        <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.body }}>
          {t("supervisor.dashboard.placeholder")}
        </Text>
      </View>
      <LogoutButton onPress={() => onLogout?.()} />
    </ScrollView>
  );
}
