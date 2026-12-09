// Entry point: `npm run dev -w backend` (watch) or `npm run start -w backend`.
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";
import { drainDeletionOutbox } from "./deletion/outbox.js";
import { purgeIdempotencyRecords } from "./idempotency/idempotency.js";
import { LocalDiskPhotoStore, sweepOrphanPhotos } from "./photos/photo-store.js";

const config = loadConfig();
const handle = createDb(config.databaseUrl);
const photoStore = new LocalDiskPhotoStore(config.photoDir);
const app = await buildApp({ db: handle.db, config, photoStore });

// Housekeeping: photo files left without a row (hourly), idempotency records > 30 days (daily).
const every = (ms: number, job: () => Promise<number>, name: string) =>
  setInterval(() => {
    job().then(
      (count) => count > 0 && app.log.info({ count }, `${name} done`),
      (error: unknown) => app.log.error({ err: error }, `${name} failed`),
    );
  }, ms).unref();
every(3600_000, () => sweepOrphanPhotos(handle.db, photoStore), "photo sweep");
every(24 * 3600_000, () => purgeIdempotencyRecords(handle.db), "idempotency purge");
// Files of deleted photos, visits and histories (003 research D-4): normally gone within seconds.
every(
  5_000,
  async () => {
    const { removed, failed } = await drainDeletionOutbox(handle.db, photoStore);
    if (failed > 0) app.log.warn({ failed }, "some photo files could not be removed, will retry");
    return removed;
  },
  "deletion outbox",
);

// Export jobs (006): runs jobs left waiting by a restart, purges files 1 hour after they end.
app.exportWorker.start();

const shutdown = async () => {
  await app.close();
  await handle.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

await app.listen({ port: config.port, host: "0.0.0.0" });
