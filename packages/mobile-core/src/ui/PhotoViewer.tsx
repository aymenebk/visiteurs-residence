import { useContext } from "react";
import { Image, Modal, StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";
import { Button } from "./Button";

export interface PhotoViewerProps {
  visible: boolean;
  /** Full-size photo URL (a signed `fullUrl`), or null when there is nothing to show. */
  uri: string | null;
  /** Why there is no photo: deleted by the Responsable, or never taken (« sans photo »). */
  missing?: "deleted" | "none";
  onClose: () => void;
  testID?: string;
}

/** Full-screen photo with a close button; with no `uri` it says why instead of a blank screen. */
export function PhotoViewer({
  visible,
  uri,
  missing = "none",
  onClose,
  testID = "photo-viewer",
}: PhotoViewerProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  // Edge to edge: the buttons stay above the Android navigation bar.
  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} accessibilityViewIsModal>
      <View
        testID={testID}
        style={[
          styles.screen,
          {
            backgroundColor: "#000000",
            padding: theme.spacing.md,
            paddingBottom: theme.spacing.md + bottom,
          },
        ]}
      >
        {uri ? (
          <Image
            source={{ uri }}
            resizeMode="contain"
            accessibilityLabel={t("photo.none")}
            style={styles.image}
            testID={`${testID}-image`}
          />
        ) : (
          <Text
            testID={`${testID}-missing`}
            style={{ color: "#FFFFFF", fontSize: theme.fontSizes.title, textAlign: "center" }}
          >
            {missing === "deleted" ? t("photo.deleted") : t("photo.none")}
          </Text>
        )}
        <Button
          label={t("common.close")}
          variant="secondary"
          onPress={onClose}
          testID={`${testID}-close`}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "center", gap: 16 },
  image: { flex: 1, width: "100%" },
});
