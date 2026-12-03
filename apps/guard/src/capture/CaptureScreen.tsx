// Plate capture screen (002:T006): framing guide, torch, compression, camera-permission denied
// path. Route: app/capture/. Reused by the OCR spike (T005) and later by the entry/exit flows (T020+).
import { Button, useTheme } from "@visiteurs/mobile-core";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { compressPhoto, type CompressedPhoto } from "./compress";

export interface CapturedPhoto {
  /** Compressed JPEG (≤ 1600 px, q 0.7, no EXIF): the photo sent with the visit. */
  photo: CompressedPhoto;
  /** Camera file before compression (kept for the OCR spike's comparison only). */
  original: CompressedPhoto;
  torch: boolean;
  /** Shutter press → camera file ready. */
  captureMs: number;
  /** Resize + re-encode. */
  compressMs: number;
  /** `performance.now()` at the shutter press, to time later steps from it. */
  shutterAt: number;
}

export interface CaptureScreenProps {
  onCaptured: (result: CapturedPhoto) => void;
  /** No photo possible: the guard types the plate, the passage is flagged « sans photo » (Q1). */
  onManualEntry: () => void;
  /** Text shown above the framing guide. */
  hint?: string;
}

export function CaptureScreen({ onCaptured, onManualEntry, hint }: CaptureScreenProps) {
  const theme = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const page = [
    styles.page,
    { backgroundColor: theme.colors.background, padding: theme.spacing.lg },
  ];
  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };

  if (!permission) {
    return (
      <View style={page}>
        <ActivityIndicator />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[page, { gap: theme.spacing.md }]} testID="capture-permission">
        <Text style={[text, styles.center]}>
          {permission.canAskAgain
            ? "L'application a besoin de l'appareil photo pour lire la plaque."
            : "L'accès à l'appareil photo est refusé. Autorisez-le dans les paramètres du téléphone, ou saisissez la plaque à la main."}
        </Text>
        {permission.canAskAgain ? (
          <Button label="Autoriser l'appareil photo" onPress={() => void requestPermission()} />
        ) : (
          <Button label="Ouvrir les paramètres" onPress={() => void Linking.openSettings()} />
        )}
        <Button
          label="Saisir la plaque sans photo"
          variant="secondary"
          onPress={onManualEntry}
          testID="capture-manual"
        />
      </View>
    );
  }

  if (error) {
    return (
      <View style={[page, { gap: theme.spacing.md }]} testID="capture-error">
        <Text style={[text, styles.center]}>{error}</Text>
        <Button label="Réessayer" onPress={() => setError(null)} />
        <Button label="Saisir la plaque sans photo" variant="secondary" onPress={onManualEntry} />
      </View>
    );
  }

  async function shoot() {
    if (!camera.current || !ready || busy) return;
    setBusy(true);
    const shutterAt = performance.now();
    try {
      const picture = await camera.current.takePictureAsync({ quality: 1, exif: false });
      const captured = performance.now();
      const photo = await compressPhoto(picture.uri, picture);
      const compressed = performance.now();
      onCaptured({
        photo,
        original: { uri: picture.uri, width: picture.width, height: picture.height },
        torch,
        captureMs: captured - shutterAt,
        compressMs: compressed - captured,
        shutterAt,
      });
    } catch {
      setError("La photo n'a pas pu être prise.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.cameraPage} testID="capture-camera">
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        animateShutter={false}
        onCameraReady={() => setReady(true)}
        onMountError={() => setError("L'appareil photo n'est pas disponible.")}
      />
      <View style={styles.overlay} pointerEvents="box-none">
        <Text style={styles.hint}>{hint ?? "Placez la plaque dans le cadre"}</Text>
        <View style={styles.guide} testID="capture-guide" />
        <View style={styles.controls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={torch ? "Éteindre la lampe" : "Allumer la lampe"}
            accessibilityState={{ selected: torch }}
            onPress={() => setTorch((t) => !t)}
            style={[styles.roundButton, torch && styles.roundButtonOn]}
            testID="capture-torch"
          >
            <Text style={[styles.roundLabel, torch && styles.roundLabelOn]}>Lampe</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Prendre la photo"
            accessibilityState={{ disabled: !ready || busy }}
            disabled={!ready || busy}
            onPress={() => void shoot()}
            style={[styles.shutter, (!ready || busy) && styles.disabled]}
            testID="capture-shutter"
          >
            {busy ? <ActivityIndicator color="#101828" /> : null}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Saisir la plaque sans photo"
            onPress={onManualEntry}
            style={styles.roundButton}
          >
            <Text style={styles.roundLabel}>Sans photo</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

// The camera preview is always dark, so the overlay uses fixed light-on-dark colours in both themes.
const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "center" },
  center: { textAlign: "center" },
  cameraPage: { flex: 1, backgroundColor: "#000000" },
  overlay: { flex: 1, justifyContent: "space-between", alignItems: "center", paddingVertical: 48 },
  hint: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "600",
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
  },
  // Long single-line plate (7.3.2 format): wide, low frame in the middle of the preview.
  guide: {
    width: "88%",
    aspectRatio: 4.5,
    borderWidth: 4,
    borderColor: "#FFFFFF",
    borderRadius: 12,
    backgroundColor: "transparent",
  },
  controls: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-evenly",
    alignItems: "center",
  },
  shutter: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: "#FFFFFF",
    borderWidth: 6,
    borderColor: "rgba(255,255,255,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.5 },
  roundButton: {
    minWidth: 96,
    minHeight: 56,
    borderRadius: 28,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  roundButtonOn: { backgroundColor: "#FFFFFF" },
  roundLabel: { color: "#FFFFFF", fontSize: 16, fontWeight: "600" },
  roundLabelOn: { color: "#101828" },
});
