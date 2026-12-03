import { useRouter } from "expo-router";

import { HomeScreen } from "../../src/screens/HomeScreen";

// Home route (001:T016). Entrée / Sortie are placeholders until T020 / T022; lookup and the
// present list come from 002:T023.
export default function HomeRoute() {
  const router = useRouter();
  return (
    <HomeScreen
      onLookup={() => router.push("/vehicle")}
      onPresent={() => router.push("/present")}
    />
  );
}
