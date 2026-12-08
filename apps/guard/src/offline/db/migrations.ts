import type { SqlDriver } from "./driver";

/**
 * Schema versions, kept in SQLite's `user_version`. Add a migration at the end; never edit one that
 * shipped. The queue is the `pending_items` table of specs/005-offline-sync/data-model.md.
 */
const MIGRATIONS: readonly string[] = [
  // 1 — the offline queue
  `
  CREATE TABLE pending_items (
    idempotency_key TEXT PRIMARY KEY,
    seq             INTEGER NOT NULL UNIQUE,
    kind            TEXT NOT NULL CHECK (kind IN ('entry', 'exit', 'call')),
    payload         TEXT NOT NULL,
    photo_path      TEXT,
    captured_at     TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'sending', 'synced', 'quarantined', 'acknowledged')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    last_error      TEXT,
    server_result   TEXT
  );
  CREATE INDEX idx_pending_items_status_seq ON pending_items (status, seq);
  -- Last sequence number handed out: never reused, even after rows are deleted.
  CREATE TABLE queue_meta (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
  INSERT INTO queue_meta (name, value) VALUES ('seq', 0);
  `,
  // 2 — snapshots of what the server told us, for recognition and « déjà présent » offline (T020)
  `
  CREATE TABLE cache_present (
    visit_id TEXT PRIMARY KEY,
    plate    TEXT NOT NULL,
    data     TEXT NOT NULL
  );
  CREATE INDEX idx_cache_present_plate ON cache_present (plate);
  CREATE TABLE cache_vehicles (
    plate      TEXT PRIMARY KEY,
    data       TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );
  CREATE TABLE cache_blocs (
    number INTEGER PRIMARY KEY,
    data   TEXT NOT NULL
  );
  -- When each snapshot was taken (device clock, ms): shown as « données du HH:MM ».
  CREATE TABLE cache_meta (name TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL);
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Brings the database to the latest schema; safe to call at every start. */
export async function migrate(driver: SqlDriver): Promise<number> {
  const row = await driver.get<{ user_version: number }>("PRAGMA user_version");
  const current = row?.user_version ?? 0;
  for (let version = current + 1; version <= MIGRATIONS.length; version++) {
    await driver.transaction(async (tx) => {
      await tx.exec(MIGRATIONS[version - 1]!);
      await tx.run(`PRAGMA user_version = ${version}`);
    });
  }
  return SCHEMA_VERSION;
}
