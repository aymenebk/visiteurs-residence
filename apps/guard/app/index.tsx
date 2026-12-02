import { Link } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { readApiEnv, resolveApiConfig } from "../src/config";

// Temporary placeholder until the Login (T015) and Home (T016) screens exist.
export default function Index() {
  const { mode } = resolveApiConfig(readApiEnv());
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Suivi Visiteurs</Text>
      <Text testID="api-mode">API : {mode}</Text>
      {__DEV__ ? (
        // Development builds only: spike screens (002:T005, T006), removed after sign-off.
        <>
          <Link href="/capture" style={styles.link}>
            Écran de capture
          </Link>
          <Link href="/spike/ocr" style={styles.link}>
            Spike OCR
          </Link>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  title: { fontSize: 24, fontWeight: "600" },
  link: { fontSize: 18, padding: 12, textDecorationLine: "underline" },
});
