// Background sync (005:T018, research D-2): best effort. Android's WorkManager wakes the app at most
// every ~15 min when there is a network; the pass is the foreground engine's. `defineTask` must run
// at app start (the system starts the app without any screen), so app/_layout.tsx imports this file.
import { createSessionStore } from "@visiteurs/mobile-core/session";
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";

import { openOfflineStore } from "../store";

export const SYNC_TASK = "offline-sync";
const MINIMUM_INTERVAL_MINUTES = 15;

/** One pass, unless nobody is signed in: the server would refuse every item. */
export async function syncInBackground(): Promise<BackgroundTask.BackgroundTaskResult> {
  try {
    const session = createSessionStore();
    await session.load();
    if (session.getToken() !== null) await (await openOfflineStore()).sync.sync();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
}

TaskManager.defineTask(SYNC_TASK, syncInBackground);

/** Asks Android for the wake-ups; a refusal only means sync waits for the app to be opened. */
export async function registerBackgroundSync(): Promise<void> {
  await BackgroundTask.registerTaskAsync(SYNC_TASK, {
    minimumInterval: MINIMUM_INTERVAL_MINUTES,
  }).catch(() => undefined);
}
