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
  // One operation at a time: expo-sqlite runs an exclusive transaction on its own connection, and any
  // other write meanwhile fails with « database is locked » (a cache refresh during a capture).
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const result = last.then(job);
    last = result.catch(() => undefined);
    return result;
  };
  const direct = executor(db);
  return {
    exec: (sql) => inTurn(() => direct.exec(sql)),
    run: (sql, params) => inTurn(() => direct.run(sql, params)),
    all: <T>(sql: string, params?: SqlValue[]) => inTurn(() => direct.all<T>(sql, params)),
    get: <T>(sql: string, params?: SqlValue[]) => inTurn(() => direct.get<T>(sql, params)),
    transaction: <T>(fn: (tx: SqlExecutor) => Promise<T>) =>
      inTurn(async () => {
        let result: T;
        await db.withExclusiveTransactionAsync(async (txn) => {
          result = await fn(executor(txn));
        });
        return result!;
      }),
  };
}
