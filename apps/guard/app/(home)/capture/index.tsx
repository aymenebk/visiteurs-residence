// Capture route (002:T006). Until the entry/exit flows exist (T020+), it shows the compressed
// photo and its size so the screen can be tried on a phone and reviewed (theme, torch, permission).
import { Button, useTheme } from "@visiteurs/mobile-core";
import { File } from "expo-file-system";
import { router } from "expo-router";
import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";

import { CaptureScreen, type CapturedPhoto } from "../../../src/capture/CaptureScreen";

export default function CaptureRoute() {
  const theme = useTheme();
  const [result, setResult] = useState<CapturedPhoto | null>(null);
  const [manual, setManual] = useState(false);

  if (!result && !manual) {
    return <CaptureScreen onCaptured={setResult} onManualEntry={() => setManual(true)} />;
  }

  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };
  const bytes = result ? new File(result.photo.uri).size : null;

  return (
    <View
      style={[
        styles.page,
        {
          backgroundColor: theme.colors.background,
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
        },
      ]}
    >
      {result ? (
        <>
          <Image source={{ uri: result.photo.uri }} style={styles.preview} resizeMode="contain" />
          <Text style={text} testID="capture-result">
            {result.photo.width} × {result.photo.height} px
            {bytes !== null ? ` · ${Math.round(bytes / 1024)} Ko` : ""} · lampe{" "}
            {result.torch ? "allumée" : "éteinte"}
          </Text>
          <Text style={[text, { color: theme.colors.textMuted }]}>
            Prise {Math.round(result.captureMs)} ms · compression {Math.round(result.compressMs)} ms
          </Text>
        </>
      ) : (
        <Text style={text}>Saisie manuelle : le passage sera marqué « sans photo ».</Text>
      )}
      <Button
        label="Reprendre"
        onPress={() => {
          setResult(null);
          setManual(false);
        }}
      />
      <Button label="Retour" variant="secondary" onPress={() => router.back()} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "center" },
  preview: { width: "100%", aspectRatio: 4 / 3 },
});
