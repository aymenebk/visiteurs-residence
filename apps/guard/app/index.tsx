import { Redirect } from "expo-router";

import { Splash } from "../src/screens/Splash";
import { useSession } from "../src/session/SessionContext";

// Start: home if a valid session is stored, login otherwise.
export default function Index() {
  const { status } = useSession();
  if (status === "loading") return <Splash />;
  return <Redirect href={status === "signedIn" ? "/home" : "/login"} />;
}
