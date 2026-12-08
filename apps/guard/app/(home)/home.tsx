import { useTheme } from "@visiteurs/mobile-core";
import { Link, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { HomeScreen } from "../../src/screens/HomeScreen";

// Home route (001:T016). Entrée and Sortie from 002:T020 / T022; lookup and the present list
// from 002:T023, the Bloc list from T024.
export default function HomeRoute() {
  const theme = useTheme();
  const router = useRouter();
  return (
    <View style={styles.page}>
      <HomeScreen
        onEntry={() => router.push("/entry")}
        onExit={() => router.push("/exit")}
        onLookup={() => router.push("/vehicle")}
        onPresent={() => router.push("/present")}
        onBlocs={() => router.push("/vehicle/call")}
      />
      {__DEV__ ? (
        // Development builds only: spike screens (002:T005, T006), removed after sign-off (T011).
        <View style={[styles.spikes, { backgroundColor: theme.colors.background }]}>
          <Link href="/capture" style={[styles.link, { color: theme.colors.primary }]}>
            Écran de capture
          </Link>
          <Link href="/spike/ocr" style={[styles.link, { color: theme.colors.primary }]}>
            Spike OCR
          </Link>
          <Link href="/spike/offline" style={[styles.link, { color: theme.colors.primary }]}>
            Spike hors ligne
          </Link>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  spikes: { flexDirection: "row", justifyContent: "center", gap: 24, paddingBottom: 24 },
  link: { fontSize: 18, padding: 12, textDecorationLine: "underline" },
});
