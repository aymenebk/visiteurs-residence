import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Suivi Visiteurs (guard app). Android only (CDC §10), development builds (research PWD-5).
 * The API mode (`--api=mock|real`) is passed as EXPO_PUBLIC_API and read in src/config.ts.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Suivi Visiteurs",
  slug: "suivi-visiteurs",
  scheme: "suivivisiteurs",
  version: "0.0.0",
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  platforms: ["android"],
  android: {
    package: "com.visiteursresidence.guard",
  },
  plugins: ["expo-router"],
  experiments: {
    typedRoutes: true,
  },
});
