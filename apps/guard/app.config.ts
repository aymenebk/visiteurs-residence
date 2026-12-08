import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Suivi Visiteurs (guard app). Android only (CDC §10), development builds (research PWD-5).
 * The API mode (`--api=mock|real`) is passed as EXPO_PUBLIC_API and read in src/config.ts.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Suivi Visiteurs",
  slug: "suivi-visiteurs",
  owner: "aymene_bk",
  scheme: "suivivisiteurs",
  version: "0.0.0",
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  platforms: ["android"],
  android: {
    package: "com.visiteursresidence.guard",
  },
  plugins: [
    "expo-router",
    "expo-sqlite",
    "expo-background-task",
    "react-native-quick-crypto",
    [
      "expo-camera",
      {
        cameraPermission: "Suivi Visiteurs utilise l'appareil photo pour lire les plaques.",
        microphonePermission: false,
        recordAudioAndroid: false,
        barcodeScannerEnabled: false,
      },
    ],
  ],
  extra: {
    ...config.extra,
    // EAS project (cloud development builds, apps/guard/eas.json).
    eas: { projectId: "3c03d2d2-81b9-4cfc-8b58-87a5024e06c9" },
  },
  experiments: {
    typedRoutes: true,
  },
});
