import { useContext, type ReactNode } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";
import { Button } from "./Button";

export interface FilterSheetProps {
  visible: boolean;
  title: string;
  /** The filter fields (pickers, text fields…); the sheet only lays them out. */
  children: ReactNode;
  onApply: () => void;
  onReset: () => void;
  onClose: () => void;
  testID?: string;
}

/** Bottom sheet holding the search filters, with « Appliquer », « Réinitialiser » and « Fermer ». */
export function FilterSheet({
  visible,
  title,
  children,
  onApply,
  onReset,
  onClose,
  testID = "filter-sheet",
}: FilterSheetProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  // Edge to edge: the buttons stay above the Android navigation bar.
  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <View style={styles.backdrop}>
        <View
          testID={testID}
          style={{
            maxHeight: "90%",
            backgroundColor: theme.colors.background,
            borderTopLeftRadius: theme.radii.md,
            borderTopRightRadius: theme.radii.md,
            borderColor: theme.colors.border,
            borderWidth: 2,
          }}
        >
          <Text
            accessibilityRole="header"
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSizes.title,
              fontWeight: "700",
              padding: theme.spacing.lg,
            }}
          >
            {title}
          </Text>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
          >
            {children}
          </ScrollView>
          <View
            style={{
              padding: theme.spacing.lg,
              paddingBottom: theme.spacing.lg + bottom,
              gap: theme.spacing.sm,
            }}
          >
            <Button label={t("common.apply")} onPress={onApply} testID={`${testID}-apply`} />
            <Button
              label={t("common.reset")}
              variant="secondary"
              onPress={onReset}
              testID={`${testID}-reset`}
            />
            <Button
              label={t("common.close")}
              variant="secondary"
              onPress={onClose}
              testID={`${testID}-close`}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.6)" },
});
