import { Button, useTheme } from "@visiteurs/mobile-core";
import { StyleSheet, View } from "react-native";

import { useT } from "../i18n";

export interface HomeScreenProps {
  /** Start an entry (002:T020). */
  onEntry?: () => void;
  /** Start an exit (002:T022). */
  onExit?: () => void;
  /** Look up a vehicle (002:T023). */
  onLookup?: () => void;
  /** Vehicles present (002:T023). */
  onPresent?: () => void;
  /** Bloc representatives, to call any Bloc (002:T024). */
  onBlocs?: () => void;
}

/**
 * Guard home (T016): the two main actions as very large buttons, usable with one hand at the gate
 * (CDC §7). The header with logout comes from the (home) layout.
 */
export function HomeScreen({ onEntry, onExit, onLookup, onPresent, onBlocs }: HomeScreenProps) {
  const theme = useTheme();
  const t = useT();
  return (
    <View
      testID="guard-home"
      style={[
        styles.page,
        {
          backgroundColor: theme.colors.background,
          padding: theme.spacing.lg,
          gap: theme.spacing.lg,
        },
      ]}
    >
      <Button
        label={t("guard.home.entry")}
        onPress={() => onEntry?.()}
        style={styles.action}
        testID="home-entry"
      />
      <Button
        label={t("guard.home.exit")}
        onPress={() => onExit?.()}
        style={styles.action}
        testID="home-exit"
      />
      <Button
        label={t("guard.home.lookup")}
        variant="secondary"
        onPress={() => onLookup?.()}
        testID="home-lookup"
      />
      <Button
        label={t("guard.home.present")}
        variant="secondary"
        onPress={() => onPresent?.()}
        testID="home-present"
      />
      <Button
        label={t("guard.home.blocs")}
        variant="secondary"
        onPress={() => onBlocs?.()}
        testID="home-blocs"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "center" },
  // Replaced by mobile-core's BigActionButton when it lands (002:T008).
  action: { minHeight: 140 },
});
