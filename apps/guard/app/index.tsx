import { StyleSheet, Text, View } from "react-native";

import { readApiEnv, resolveApiConfig } from "../src/config";

// Temporary placeholder until the Login (T015) and Home (T016) screens exist.
export default function Index() {
  const { mode } = resolveApiConfig(readApiEnv());
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Suivi Visiteurs</Text>
      <Text testID="api-mode">API : {mode}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  title: { fontSize: 24, fontWeight: "600" },
});
