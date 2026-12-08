// Spike 005:T002 — background task. `defineTask` must run at app start (the system wakes the app
// headless), so app/_layout.tsx imports this file. Temporary: removed or replaced after T012.
import * as BackgroundTask from "expo-background-task";
import * as SQLite from "expo-sqlite";
import * as TaskManager from "expo-task-manager";

export const SPIKE_TASK = "spike-offline-background";
export const SPIKE_DB = "spike-offline.db";

/** The spike's own database: launches and background runs, to prove survival across restarts. */
export async function openSpikeDb(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(SPIKE_DB);
  await db.execAsync(
    `CREATE TABLE IF NOT EXISTS spike_events (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, at TEXT NOT NULL);`,
  );
  return db;
}

TaskManager.defineTask(SPIKE_TASK, async () => {
  try {
    const db = await openSpikeDb();
    await db.runAsync("INSERT INTO spike_events (kind, at) VALUES ('background', ?)", [
      new Date().toISOString(),
    ]);
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});
