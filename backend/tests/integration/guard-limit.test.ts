import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { DbHandle } from "../../src/db/client.js";
import { hasTestDatabase, openTestDb, resetTestDb } from "../helpers/db.js";

// 004:T002 — specs/004-account-admin-contacts/data-model.md, enforced by PostgreSQL itself:
// guard identifiers, deactivation date, active-guard limit (research D-1), Bloc contact format.
describe.skipIf(!hasTestDatabase)("004 schema", () => {
  let handle: DbHandle;
  const q = (query: ReturnType<typeof sql>) => handle.db.execute(query);
  const rows = async <T>(query: ReturnType<typeof sql>) => (await q(query)).rows as T[];
  const count = async (where = sql`true`) =>
    Number((await rows<{ n: string }>(sql`SELECT count(*) AS n FROM guards WHERE ${where}`))[0]!.n);

  /** Drizzle wraps the PostgreSQL error; the violated constraint is on its cause. */
  const violation = async (query: ReturnType<typeof sql>) => {
    try {
      await q(query);
    } catch (error) {
      return (error as { cause?: { code?: string; constraint?: string } }).cause;
    }
    throw new Error("expected the statement to be rejected");
  };
  const CHECK_VIOLATION = "23514";

  const addGuard = (identifier: string, active = true) =>
    q(sql`
      INSERT INTO guards (identifier, password_hash, password_changed_at, active, deactivated_at)
      VALUES (${identifier}, 'h', now(), ${active}, ${active ? null : sql`now()`})`);
  const addActiveGuards = async (n: number, prefix = "g") => {
    for (let i = 1; i <= n; i++) await addGuard(`${prefix}${i}`);
  };

  beforeAll(async () => {
    handle = await openTestDb();
  });
  afterAll(async () => {
    await handle.close();
  });
  beforeEach(async () => {
    await resetTestDb(handle);
  });

  describe("guard identifiers (D-7)", () => {
    it.each(["g01", "a", "marie.dupont", "night_shift-2", "x".repeat(32), "0123"])(
      "accepts %s",
      async (identifier) => {
        await addGuard(identifier);
        expect(await count()).toBe(1);
      },
    );

    it.each([
      ["upper case (stored lower-case)", "Marie"],
      ["a space", "marie dupont"],
      ["an accent", "hélène"],
      ["a slash", "a/b"],
      ["an at sign", "a@b"],
      ["33 characters", "x".repeat(33)],
      ["nothing", ""],
    ])("rejects %s", async (_label, identifier) => {
      expect(
        await violation(sql`
        INSERT INTO guards (identifier, password_hash, password_changed_at)
        VALUES (${identifier}, 'h', now())`),
      ).toMatchObject({ code: CHECK_VIOLATION });
    });

    it("is unique, so a duplicate is refused whatever the number of active guards", async () => {
      await addGuard("g01");
      expect(
        await violation(sql`
        INSERT INTO guards (identifier, password_hash, password_changed_at)
        VALUES ('g01', 'h', now())`),
      ).toMatchObject({ code: "23505" });
    });
  });

  describe("deactivated_at", () => {
    it("is set exactly when the guard is inactive", async () => {
      await addGuard("g01");
      await addGuard("g02", false);
      expect(
        await violation(sql`UPDATE guards SET active = false WHERE identifier = 'g01'`),
      ).toMatchObject({ code: CHECK_VIOLATION, constraint: "guards_deactivated_at_iff_inactive" });
      expect(
        await violation(sql`UPDATE guards SET deactivated_at = NULL WHERE identifier = 'g02'`),
      ).toMatchObject({ code: CHECK_VIOLATION, constraint: "guards_deactivated_at_iff_inactive" });

      await q(
        sql`UPDATE guards SET active = false, deactivated_at = now() WHERE identifier = 'g01'`,
      );
      await q(sql`UPDATE guards SET active = true, deactivated_at = NULL WHERE identifier = 'g02'`);
      expect(await count(sql`active`)).toBe(1);
    });
  });

  describe("the limit of 10 active guards (D-1)", () => {
    const limit = { code: CHECK_VIOLATION, constraint: "guards_active_limit" };

    it("accepts the 10th active guard and refuses the 11th", async () => {
      await addActiveGuards(9);
      await addGuard("g10");
      expect(await count(sql`active`)).toBe(10);
      expect(
        await violation(sql`
        INSERT INTO guards (identifier, password_hash, password_changed_at)
        VALUES ('g11', 'h', now())`),
      ).toMatchObject(limit);
      expect(await count()).toBe(10);
    });

    it("does not count deactivated guards", async () => {
      await addActiveGuards(10);
      await addGuard("old1", false);
      await addGuard("old2", false);
      expect(await count()).toBe(12);
      expect(await count(sql`active`)).toBe(10);
    });

    it("frees a place when a guard is deactivated", async () => {
      await addActiveGuards(10);
      await q(
        sql`UPDATE guards SET active = false, deactivated_at = now() WHERE identifier = 'g1'`,
      );
      await addGuard("g11");
      expect(await count(sql`active`)).toBe(10);
    });

    it("refuses a reactivation that would make 11, and allows it when there is room", async () => {
      await addActiveGuards(10);
      await addGuard("back", false);
      const reactivate = sql`UPDATE guards SET active = true, deactivated_at = NULL WHERE identifier = 'back'`;
      expect(await violation(reactivate)).toMatchObject(limit);

      await q(
        sql`UPDATE guards SET active = false, deactivated_at = now() WHERE identifier = 'g1'`,
      );
      await q(reactivate);
      expect(await count(sql`active`)).toBe(10);
    });

    it("does not stop other changes to a guard when the limit is reached", async () => {
      await addActiveGuards(10);
      await q(sql`UPDATE guards SET must_change_password = true WHERE identifier = 'g1'`);
      await q(sql`UPDATE guards SET password_hash = 'new' WHERE identifier = 'g2'`);
      // even re-saving the active flag of an already active guard is not counted against itself
      await q(sql`UPDATE guards SET active = true WHERE identifier = 'g3'`);
      expect(await count(sql`active`)).toBe(10);
    });

    it("holds under concurrency: 5 parallel creations at 8 active guards give exactly 2", async () => {
      await addActiveGuards(8);
      const attempts = await Promise.allSettled(
        Array.from({ length: 5 }, (_, i) => addGuard(`new${i}`)),
      );

      expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(2);
      const refused = attempts.filter((a) => a.status === "rejected");
      expect(refused).toHaveLength(3);
      for (const attempt of refused) {
        const cause = (attempt.reason as { cause?: { constraint?: string } }).cause;
        expect(cause?.constraint).toBe("guards_active_limit");
      }
      expect(await count(sql`active`)).toBe(10);
    });

    it("holds under concurrency for reactivations too", async () => {
      await addActiveGuards(9);
      for (let i = 0; i < 4; i++) await addGuard(`off${i}`, false);
      const attempts = await Promise.allSettled(
        Array.from({ length: 4 }, (_, i) =>
          q(
            sql`UPDATE guards SET active = true, deactivated_at = NULL WHERE identifier = ${`off${i}`}`,
          ),
        ),
      );
      expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
      expect(await count(sql`active`)).toBe(10);
    });
  });

  describe("restricted sessions", () => {
    it("default to false: only a guard who must change the password gets one", async () => {
      await addGuard("g01");
      const [guard] = await rows<{ id: string }>(sql`SELECT id FROM guards`);
      await q(sql`
        INSERT INTO sessions (token_hash, role, guard_id, device_id, created_at, last_activity_at, expires_at)
        VALUES ('\\x01', 'guard', ${guard!.id}, 'd', now(), now(), now() + interval '1 hour')`);
      const [session] = await rows<{ restricted: boolean }>(sql`SELECT restricted FROM sessions`);
      expect(session!.restricted).toBe(false);
    });
  });

  describe("Bloc contacts (D-5)", () => {
    const setPhone = (phone: string | null) =>
      q(sql`UPDATE blocs SET representative_phone = ${phone} WHERE number = 1`);

    it.each(["0555123456", "+213555123456", "12345678", "123456789012345", "+123456789012345"])(
      "accepts the normalized phone %s",
      async (phone) => {
        await setPhone(phone);
        const [bloc] = await rows<{ representative_phone: string }>(
          sql`SELECT representative_phone FROM blocs WHERE number = 1`,
        );
        expect(bloc!.representative_phone).toBe(phone);
      },
    );

    it.each([
      ["too short", "1234567"],
      ["too long", "1234567890123456"],
      ["spaces (not normalized)", "0555 12 34 56"],
      ["dashes (not normalized)", "0555-123456"],
      ["letters", "05551234ab"],
      ["a plus in the middle", "0555+123456"],
      ["two plus signs", "++213555123456"],
    ])("rejects %s", async (_label, phone) => {
      expect(
        await violation(sql`UPDATE blocs SET representative_phone = ${phone} WHERE number = 1`),
      ).toMatchObject({ code: CHECK_VIOLATION, constraint: "blocs_phone_format" });
    });

    it("allows a Bloc without a representative (both NULL)", async () => {
      await setPhone("0555123456");
      await setPhone(null);
      await q(sql`UPDATE blocs SET representative_name = NULL WHERE number = 1`);
    });

    it("limits the representative name to 80 characters", async () => {
      await q(sql`UPDATE blocs SET representative_name = ${"é".repeat(80)} WHERE number = 1`);
      expect(
        await violation(
          sql`UPDATE blocs SET representative_name = ${"é".repeat(81)} WHERE number = 1`,
        ),
      ).toMatchObject({ code: CHECK_VIOLATION, constraint: "blocs_name_length" });
    });
  });

  describe("audit actors", () => {
    it("accepts « system » for the admin CLI", async () => {
      await q(sql`
        INSERT INTO audit_log (actor_role, action, outcome) VALUES ('system', 'system.supervisor_password_reset', 'success')`);
      const [row] = await rows<{ actor_role: string }>(sql`SELECT actor_role FROM audit_log`);
      expect(row!.actor_role).toBe("system");
    });
  });
});
