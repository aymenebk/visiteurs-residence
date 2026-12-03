import { AppShell } from "../src/AppShell";
import { AppSessionProvider } from "../src/session/AppSessionProvider";

// Root: guard session (T032/T033), then French texts, theme and navigation.
export default function RootLayout() {
  return (
    <AppSessionProvider>
      <AppShell />
    </AppSessionProvider>
  );
}
