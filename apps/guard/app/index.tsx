import { Redirect } from "expo-router";

// Start on the login screen. Once the session exists (T032), a signed-in guard goes to /home.
export default function Index() {
  return <Redirect href="/login" />;
}
