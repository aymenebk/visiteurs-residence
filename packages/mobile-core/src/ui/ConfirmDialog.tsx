import { Modal, StyleSheet, Text, View } from "react-native";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";
import { Button } from "./Button";

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  /** Already-translated label of the confirm button, e.g. "Supprimer". */
  confirmLabel?: string;
  /** Red confirm button, for deletions (FR-009: every deletion asks for confirmation). */
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}

/** Modal that asks for an explicit yes/no; the back button counts as « Annuler ». */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  destructive = false,
  onConfirm,
  onCancel,
  testID = "confirm-dialog",
}: ConfirmDialogProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
      accessibilityViewIsModal
    >
      <View style={[styles.backdrop, { padding: theme.spacing.lg }]}>
        <View
          testID={testID}
          accessibilityRole="alert"
          style={{
            backgroundColor: theme.colors.background,
            borderColor: theme.colors.border,
            borderWidth: 2,
            borderRadius: theme.radii.md,
            padding: theme.spacing.lg,
            gap: theme.spacing.md,
          }}
        >
          <Text
            accessibilityRole="header"
            style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
          >
            {title}
          </Text>
          <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.body }}>
            {message}
          </Text>
          <Button
            label={confirmLabel ?? t("common.confirm")}
            variant={destructive ? "danger" : "primary"}
            onPress={onConfirm}
            testID={`${testID}-confirm`}
          />
          <Button
            label={t("common.cancel")}
            variant="secondary"
            onPress={onCancel}
            testID={`${testID}-cancel`}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "center", backgroundColor: "rgba(0,0,0,0.6)" },
});
