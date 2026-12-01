import { sql } from "drizzle-orm";

import { createDb, type DbHandle } from "../../src/db/client.js";
import { runMigrations } from "../../src/db/migrate.js";

export const testDatabaseUrl = process.env["TEST_DATABASE_URL"];

/** Integration tests run only when TEST_DATABASE_URL is set (see backend/.env.example). */
export const hasTestDatabase = Boolean(testDatabaseUrl);

export async function openTestDb(): Promise<DbHandle> {
  if (!testDatabaseUrl) {
    throw new Error("TEST_DATABASE_URL is not set");
  }
  const handle = createDb(testDatabaseUrl);
  await runMigrations(handle.db);
  return handle;
}

/** Empties every application table. audit_log is append-only, so its trigger is bypassed here. */
export async function resetTestDb(handle: DbHandle): Promise<void> {
  await handle.db.execute(sql`
    SET session_replication_role = replica;
    TRUNCATE audit_log, sessions, guard_login_attempts, supervisor_login_throttle, supervisor, guards
      RESTART IDENTITY CASCADE;
    SET session_replication_role = DEFAULT;
  `);
}
