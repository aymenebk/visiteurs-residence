import { useTheme } from "@visiteurs/mobile-core";
import { ActivityIndicator, View } from "react-native";

/** Shown while the stored session is being checked at startup. */
export function Splash() {
  const theme = useTheme();
  return (
    <View
      testID="splash"
      style={{ flex: 1, justifyContent: "center", backgroundColor: theme.colors.background }}
    >
      <ActivityIndicator color={theme.colors.primary} size="large" />
    </View>
  );
}
