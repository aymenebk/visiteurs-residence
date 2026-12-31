import { useRouter } from "expo-router";

import { HomeScreen } from "../../src/screens/HomeScreen";

// Home route (001:T016). Entrée and Sortie from 002:T020 / T022; lookup and the present list
// from 002:T023, the Bloc list from T024.
export default function HomeRoute() {
  const router = useRouter();
  return (
    <HomeScreen
      onEntry={() => router.push("/entry")}
      onExit={() => router.push("/exit")}
      onLookup={() => router.push("/vehicle")}
      onPresent={() => router.push("/present")}
      onBlocs={() => router.push("/vehicle/call")}
    />
  );
}
