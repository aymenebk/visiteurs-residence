// The phone's offline store, opened once per process: the app (`OfflineRuntime`) and the background
// task (005:T018) share one database connection and one sync engine, so passes stay single flight.
import { createApiClient } from "@visiteurs/contract";
import { createSessionStore, readApiEnv, resolveApiConfig } from "@visiteurs/mobile-core/session";
import { Paths } from "expo-file-system";
import * as SQLite from "expo-sqlite";

import { photoUpload } from "../capture/upload";
import { OfflineKnowledge } from "./cache/knowledge";
import { OfflineCache } from "./cache/snapshots";
import { OfflineCapture } from "./capture/capture";
import { createFilePhotoStore } from "./capture/photoStore";
import { createExpoSqliteDriver } from "./db/expoSqliteDriver";
import { migrate } from "./db/migrations";
import { OfflineQueue } from "./db/queue";
import { SyncEngine, type SyncEngineOptions } from "./sync/engine";

const DATABASE = "offline.db";

export const freeBytes = (): number => Paths.availableDiskSpace;

type Run = SyncEngineOptions["run"];
let appRun: Run | null = null;

/** While the app is on screen the engine uses its session; null hands it back to the stored one. */
export function setAppSession(run: Run | null): void {
  appRun = run;
}

/** The app is not on screen (Android woke the background task): the token in the Keystore. */
const storedRun: Run = async (request) => {
  const session = createSessionStore();
  await session.load();
  const { baseUrl } = resolveApiConfig(readApiEnv());
  return request(createApiClient({ baseUrl, getToken: () => session.getToken() }));
};

async function open() {
  const driver = createExpoSqliteDriver(await SQLite.openDatabaseAsync(DATABASE));
  await migrate(driver);
  const queue = new OfflineQueue(driver);
  const cache = new OfflineCache(driver);
  const photos = createFilePhotoStore();
  const sync = new SyncEngine({
    queue,
    photos,
    readPhoto: photoUpload,
    run: (request) => (appRun ?? storedRun)(request),
  });
  await sync.recover(); // items left « sending » by a crash go back to pending
  return {
    queue,
    cache,
    sync,
    capture: new OfflineCapture(queue, photos, undefined, freeBytes),
    knowledge: new OfflineKnowledge(cache, queue),
  };
}

let opened: ReturnType<typeof open> | null = null;

export function openOfflineStore(): ReturnType<typeof open> {
  opened ??= open().catch((error: unknown) => {
    opened = null; // the next call tries again
    throw error;
  });
  return opened;
}
