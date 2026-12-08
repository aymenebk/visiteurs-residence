// Minimal SQL access used by the offline queue (005:T003). The queue code only knows this
// interface, so it is tested with an in-memory SQLite in Jest and runs on `expo-sqlite` on the
// phone (see expoSqliteDriver.ts) without changing a line.

export type SqlValue = string | number | null;

export interface SqlExecutor {
  /** Runs several statements, e.g. a migration script. */
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<{ changes: number }>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  get<T>(sql: string, params?: SqlValue[]): Promise<T | undefined>;
}

export interface SqlDriver extends SqlExecutor {
  /**
   * One atomic, exclusive transaction: everything `fn` does through `tx` is committed together, or
   * rolled back if `fn` throws. No other statement runs on the database meanwhile.
   */
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}
