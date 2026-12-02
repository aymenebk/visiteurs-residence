import { LogoutButton, useTheme } from "@visiteurs/mobile-core";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useT } from "../i18n";

export interface GuardHeaderProps {
  /** Signed-in guard (from the session once T032 is wired); hidden when unknown. */
  identifier?: string | null;
  /** Logout handler; the real logout (API + session) is wired in 001:T033. */
  onLogout?: () => void;
}

/** Header of every signed-in screen: who is signed in, and logout always reachable (FR-004). */
export function GuardHeader({ identifier, onLogout }: GuardHeaderProps) {
  const theme = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="guard-header"
      style={{
        paddingTop: insets.top + theme.spacing.sm,
        paddingBottom: theme.spacing.sm,
        paddingHorizontal: theme.spacing.md,
        backgroundColor: theme.colors.surface,
        borderBottomColor: theme.colors.border,
        borderBottomWidth: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "700" }}
        >
          {t("guard.appName")}
        </Text>
        {identifier ? (
          <Text
            testID="header-identifier"
            style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}
          >
            {t("guard.home.signedInAs", { identifier })}
          </Text>
        ) : null}
      </View>
      <LogoutButton onPress={() => onLogout?.()} />
    </View>
  );
}
