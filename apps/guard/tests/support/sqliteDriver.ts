/* eslint-disable @typescript-eslint/require-await -- async on purpose: a failing statement must reject, as expo-sqlite does */
// In-memory or file SQLite for Jest, through Node's built-in `node:sqlite`, behind the same
// `SqlDriver` as expo-sqlite. It proves the queue logic and the SQL, not expo-sqlite itself.
import { DatabaseSync } from "node:sqlite";

import type { SqlDriver, SqlExecutor, SqlValue } from "../../src/offline/db/driver";

export interface TestDriver extends SqlDriver {
  close(): void;
}

// Methods are `async` so a failing statement rejects, as expo-sqlite's does, instead of throwing.
function executor(db: DatabaseSync): SqlExecutor {
  return {
    exec: async (sql) => {
      db.exec(sql);
    },
    run: async (sql, params = []) => {
      const result = db.prepare(sql).run(...params);
      return { changes: Number(result.changes) };
    },
    all: async <T>(sql: string, params: SqlValue[] = []) => db.prepare(sql).all(...params) as T[],
    get: async <T>(sql: string, params: SqlValue[] = []) =>
      db.prepare(sql).get(...params) as T | undefined,
  };
}

export function openTestDatabase(path = ":memory:"): TestDriver {
  const db = new DatabaseSync(path);
  const base = executor(db);
  return {
    ...base,
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await fn(base);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => db.close(),
  };
}
