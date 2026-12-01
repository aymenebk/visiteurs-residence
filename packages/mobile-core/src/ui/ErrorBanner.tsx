import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme";

export interface ErrorBannerProps {
  /** Already-translated message; renders nothing when empty. */
  message: string | null | undefined;
  testID?: string;
}

export function ErrorBanner({ message, testID }: ErrorBannerProps) {
  const theme = useTheme();
  if (!message) return null;
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      testID={testID}
      style={[
        styles.box,
        {
          backgroundColor: theme.colors.dangerSurface,
          borderColor: theme.colors.danger,
          borderRadius: theme.radii.md,
          padding: theme.spacing.md,
        },
      ]}
    >
      <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.body }}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({ box: { borderWidth: 2 } });
