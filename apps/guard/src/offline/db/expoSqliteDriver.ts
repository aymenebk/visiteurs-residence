// `SqlDriver` on top of expo-sqlite (async API). NOT yet verified on a phone: the module is added to
// the app, and this adapter exercised, once the spike 005:T002 and its sign-off T012 have run. The
// structural type below is the part of expo-sqlite's `SQLiteDatabase` / `SQLiteTransaction` used.
import type { SqlDriver, SqlExecutor, SqlValue } from "./driver";

interface ExpoSqliteLike {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: SqlValue[]): Promise<{ changes: number }>;
  getAllAsync<T>(sql: string, params: SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params: SqlValue[]): Promise<T | null>;
  withExclusiveTransactionAsync(task: (txn: ExpoSqliteLike) => Promise<void>): Promise<void>;
}

function executor(db: ExpoSqliteLike): SqlExecutor {
  return {
    exec: (sql) => db.execAsync(sql),
    run: (sql, params = []) => db.runAsync(sql, params),
    all: (sql, params = []) => db.getAllAsync(sql, params),
    get: async (sql, params = []) => (await db.getFirstAsync(sql, params)) ?? undefined,
  };
}

/** Wraps an opened expo-sqlite database (`SQLite.openDatabaseAsync("offline.db")`). */
export function createExpoSqliteDriver(db: ExpoSqliteLike): SqlDriver {
  return {
    ...executor(db),
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      let result: T;
      await db.withExclusiveTransactionAsync(async (txn) => {
        result = await fn(executor(txn));
      });
      return result!;
    },
  };
}
