import { Redirect } from "expo-router";

import { Splash } from "../src/screens/Splash";
import { useSession } from "../src/session/SessionContext";

// Start: home if a valid session is stored (first-login first if the password must change),
// login otherwise.
export default function Index() {
  const { status, mustChangePassword } = useSession();
  if (status === "loading") return <Splash />;
  if (status !== "signedIn") return <Redirect href="/login" />;
  return <Redirect href={mustChangePassword ? "/first-login" : "/home"} />;
}
