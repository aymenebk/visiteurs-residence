// 005:T002 spike: the background task is defined at start (temporary, removed after T012).
import "../spikes/offline/backgroundTask";
import "../src/offline/sync/background"; // defines the background sync task (005:T018)
import { AppShell } from "../src/AppShell";
import { OfflineRuntime } from "../src/offline/OfflineRuntime";
import { AppSessionProvider } from "../src/session/AppSessionProvider";

// Root: guard session (T032/T033), then French texts, theme and navigation.
export default function RootLayout() {
  return (
    <AppSessionProvider>
      <OfflineRuntime>
        <AppShell />
      </OfflineRuntime>
    </AppSessionProvider>
  );
}
