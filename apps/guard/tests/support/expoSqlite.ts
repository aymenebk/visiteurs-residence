/* eslint-disable @typescript-eslint/require-await -- async on purpose, like expo-sqlite */
// expo-sqlite's async API on node:sqlite, for `jest.mock("expo-sqlite")`. Like the real module, an
// exclusive transaction locks the database: a write outside it meanwhile is refused.
import { DatabaseSync } from "node:sqlite";

import type { SqlValue } from "../../src/offline/db/driver";
import type { createExpoSqliteDriver } from "../../src/offline/db/expoSqliteDriver";

export function openExpoDatabase() {
  const db = new DatabaseSync(":memory:");
  let locked = false;
  const api = (inside: boolean) => {
    const check = () => {
      if (locked && !inside) throw new Error("database is locked");
    };
    return {
      execAsync: async (sql: string) => {
        check();
        db.exec(sql);
      },
      runAsync: async (sql: string, params: SqlValue[]) => {
        check();
        return { changes: Number(db.prepare(sql).run(...params).changes) };
      },
      getAllAsync: async <T>(sql: string, params: SqlValue[]) =>
        db.prepare(sql).all(...params) as T[],
      getFirstAsync: async <T>(sql: string, params: SqlValue[]) =>
        (db.prepare(sql).get(...params) as T | undefined) ?? null,
    };
  };
  type Database = Parameters<typeof createExpoSqliteDriver>[0];
  const outside: Database = {
    ...api(false),
    withExclusiveTransactionAsync: async (task) => {
      if (locked) throw new Error("database is locked");
      locked = true;
      db.exec("BEGIN");
      try {
        await task({ ...outside, ...api(true) });
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      } finally {
        locked = false;
      }
    },
  };
  return outside;
}
