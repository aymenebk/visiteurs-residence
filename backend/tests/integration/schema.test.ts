import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { DbHandle } from "../../src/db/client.js";
import { hasTestDatabase, openTestDb, resetTestDb } from "../helpers/db.js";

// 001:T004 — schema rules of specs/001-auth-rbac/data-model.md, enforced by PostgreSQL itself.
describe.skipIf(!hasTestDatabase)("001 schema", () => {
  let handle: DbHandle;
  const q = (query: ReturnType<typeof sql>) => handle.db.execute(query);

  beforeAll(async () => {
    handle = await openTestDb();
  });
  afterAll(async () => {
    await handle.close();
  });
  beforeEach(async () => {
    await resetTestDb(handle);
  });

  async function insertGuard(identifier: string): Promise<string> {
    const result = await q(sql`
      INSERT INTO guards (identifier, password_hash, password_changed_at)
      VALUES (${identifier}, 'hash', now()) RETURNING id`);
    return (result.rows[0] as { id: string }).id;
  }

  it("creates the six tables of feature 001", async () => {
    const result = await q(sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' ORDER BY table_name`);
    const names = result.rows.map((r) => (r as { table_name: string }).table_name);
    expect(names).toEqual(
      expect.arrayContaining([
        "audit_log",
        "guard_login_attempts",
        "guards",
        "sessions",
        "supervisor",
        "supervisor_login_throttle",
      ]),
    );
  });

  describe("guards", () => {
    it("stores identifiers lower-cased and trimmed only", async () => {
      await insertGuard("g01");
      await expect(insertGuard("G02")).rejects.toThrow();
      await expect(insertGuard(" g03")).rejects.toThrow();
      await expect(insertGuard("")).rejects.toThrow();
    });

    it("keeps identifiers unique", async () => {
      await insertGuard("g01");
      await expect(insertGuard("g01")).rejects.toThrow();
    });
  });

  describe("supervisor", () => {
    it("holds a single row (id = 1)", async () => {
      await q(
        sql`INSERT INTO supervisor (id, password_hash, password_changed_at) VALUES (1, 'h', now())`,
      );
      await expect(
        q(
          sql`INSERT INTO supervisor (id, password_hash, password_changed_at) VALUES (2, 'h', now())`,
        ),
      ).rejects.toThrow();
    });
  });

  describe("sessions", () => {
    const token = (n: number) => sql`decode(lpad(${n.toString(16)}, 64, '0'), 'hex')`;

    it("requires guard_id for a guard session and forbids it for the supervisor", async () => {
      const guardId = await insertGuard("g01");
      await q(sql`
        INSERT INTO sessions (token_hash, role, guard_id, device_id, created_at, last_activity_at, expires_at)
        VALUES (${token(1)}, 'guard', ${guardId}, 'dev', now(), now(), now() + interval '12 hours')`);
      await q(sql`
        INSERT INTO sessions (token_hash, role, guard_id, device_id, created_at, last_activity_at, expires_at)
        VALUES (${token(2)}, 'supervisor', NULL, 'dev', now(), now(), now() + interval '12 hours')`);
      await expect(
        q(sql`
          INSERT INTO sessions (token_hash, role, guard_id, device_id, created_at, last_activity_at, expires_at)
          VALUES (${token(3)}, 'guard', NULL, 'dev', now(), now(), now() + interval '12 hours')`),
      ).rejects.toThrow();
      await expect(
        q(sql`
          INSERT INTO sessions (token_hash, role, guard_id, device_id, created_at, last_activity_at, expires_at)
          VALUES (${token(4)}, 'supervisor', ${guardId}, 'dev', now(), now(), now() + interval '12 hours')`),
      ).rejects.toThrow();
    });

    it("keeps token hashes unique", async () => {
      await q(sql`
        INSERT INTO sessions (token_hash, role, device_id, created_at, last_activity_at, expires_at)
        VALUES (${token(5)}, 'supervisor', 'dev', now(), now(), now() + interval '1 hour')`);
      await expect(
        q(sql`
          INSERT INTO sessions (token_hash, role, device_id, created_at, last_activity_at, expires_at)
          VALUES (${token(5)}, 'supervisor', 'dev', now(), now(), now() + interval '1 hour')`),
      ).rejects.toThrow();
    });
  });

  describe("guard_login_attempts", () => {
    it("keeps failed_count between 0 and 5", async () => {
      await q(
        sql`INSERT INTO guard_login_attempts (identifier_key, failed_count, last_failed_at) VALUES ('a', 5, now())`,
      );
      await expect(
        q(
          sql`INSERT INTO guard_login_attempts (identifier_key, failed_count, last_failed_at) VALUES ('b', 6, now())`,
        ),
      ).rejects.toThrow();
      await expect(
        q(
          sql`INSERT INTO guard_login_attempts (identifier_key, failed_count, last_failed_at) VALUES ('c', -1, now())`,
        ),
      ).rejects.toThrow();
    });
  });

  describe("audit_log", () => {
    it("is append-only: UPDATE, DELETE and TRUNCATE are rejected", async () => {
      await q(
        sql`INSERT INTO audit_log (actor_role, action, outcome) VALUES ('anonymous', 'auth.login', 'failure')`,
      );
      // Drizzle wraps the PostgreSQL error ("Failed query: …"); the trigger's message is the cause.
      const rejectsAppendOnly = async (query: ReturnType<typeof sql>) => {
        const error: unknown = await q(query).then(
          () => undefined,
          (e: unknown) => e,
        );
        const cause = error instanceof Error ? error.cause : undefined;
        expect(cause instanceof Error ? cause.message : String(error)).toMatch(/append-only/);
      };
      await rejectsAppendOnly(sql`UPDATE audit_log SET action = 'x'`);
      await rejectsAppendOnly(sql`DELETE FROM audit_log`);
      await rejectsAppendOnly(sql`TRUNCATE audit_log`);
    });

    it("fills occurred_at by default", async () => {
      const result = await q(sql`
        INSERT INTO audit_log (actor_role, action, outcome) VALUES ('anonymous', 'auth.login', 'failure')
        RETURNING occurred_at`);
      expect((result.rows[0] as { occurred_at: unknown }).occurred_at).toBeTruthy();
    });
  });
});
