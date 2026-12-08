import { GuardAccount, GuardList, SessionInfo } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  DEVICE,
  getSession,
  guardLogin,
  json,
  OTHER_DEVICE,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { createGuardRow, putAs } from "../helpers/admin.js";
import { hasTestDatabase } from "../helpers/db.js";
import { getAs, postAs } from "../helpers/monitoring.js";

// 004:T012 (reset), T013 (list, unlock), T014 (create, deactivate, reactivate) — spec 004 US1, US3, US5.
describe.skipIf(!hasTestDatabase)("guard administration", () => {
  let t: TestApp;
  let supervisor: string;
  const NEW = "Nouveau2026";

  const list = async () => GuardList.parse((await getAs(t.app, "/v1/guards", supervisor)).json());
  const accountOf = async (identifier: string) =>
    (await list()).items.find((g) => g.identifier === identifier)!;
  const create = (identifier: string, initialPassword = "Initial01") =>
    postAs(t.app, "/v1/guards", supervisor, { identifier, initialPassword });
  const reset = (id: string, newPassword = NEW) =>
    putAs(t.app, `/v1/guards/${id}/password`, supervisor, { newPassword });
  const act = (action: "deactivate" | "reactivate" | "unlock", id: string) =>
    postAs(t.app, `/v1/guards/${id}/${action}`, supervisor);
  const audit = async (action: string) =>
    (
      await t.handle.db.execute<{ details: Record<string, unknown>; actor_role: string }>(sql`
        SELECT details, actor_role FROM audit_log WHERE action = ${action} ORDER BY id`)
    ).rows;
  const errorOf = (r: { statusCode: number; json: () => unknown }) => [
    r.statusCode,
    (r.json() as { code?: string }).code,
  ];
  /** n more active guards that nobody can log in as: to reach the limit without hashing. */
  const fillActive = (n: number) =>
    t.handle.db.execute(sql`
      INSERT INTO guards (identifier, password_hash, password_changed_at)
      SELECT 'fill' || i, 'x', now() FROM generate_series(1, ${n}::int) AS i`);
  const idOf = async (identifier: string) => (await accountOf(identifier)).id;

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    // visits of the guards this file created (a guard that has history cannot be deleted)
    await t.handle.db.execute(sql`
      DELETE FROM visits WHERE entry_guard_id IN
        (SELECT id FROM guards WHERE identifier NOT IN ('g01', 'g02', 'glocked'))`);
    await t.handle.db.execute(sql`DELETE FROM vehicles WHERE plate = '9999999.999.99'`);
    await t.handle.db.execute(sql`
      DELETE FROM guards WHERE identifier NOT IN ('g01', 'g02', 'glocked')`);
    await t.handle.db.execute(sql`
      UPDATE guards SET active = true, deactivated_at = NULL, must_change_password = false`);
    supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
  });

  describe("GET /guards", () => {
    it("lists every guard with the active count and the limit of 10", async () => {
      await createGuardRow(t.handle.db, {
        identifier: "gold",
        password: "Ancien2020",
        active: false,
      });
      const result = await list();
      expect(result.activeLimit).toBe(10);
      expect(result.activeCount).toBe(3);
      expect(result.items.map((g) => g.identifier)).toEqual(["g01", "g02", "glocked", "gold"]);
      expect(result.items.every((g) => GuardAccount.safeParse(g).success)).toBe(true);
    });

    it("shows who is inactive, since when, and who must still change the password", async () => {
      await createGuardRow(t.handle.db, {
        identifier: "gold",
        password: "Ancien2020",
        active: false,
      });
      await createGuardRow(t.handle.db, {
        identifier: "gnew",
        password: "Initial01",
        mustChangePassword: true,
      });
      expect(await accountOf("gold")).toMatchObject({ active: false, mustChangePassword: false });
      expect((await accountOf("gold")).deactivatedAt).toEqual(expect.any(String));
      expect(await accountOf("gnew")).toMatchObject({
        active: true,
        mustChangePassword: true,
        deactivatedAt: null,
      });
    });

    it("shows the lock: counted failures, locked, and until when", async () => {
      expect((await accountOf("g01")).lock).toEqual({
        locked: false,
        lockedUntil: null,
        failedCount: 0,
      });
      expect((await accountOf("g02")).lock).toEqual({
        locked: false,
        lockedUntil: null,
        failedCount: 4,
      });

      const locked = (await accountOf("glocked")).lock;
      expect(locked).toMatchObject({ locked: true, failedCount: 5 });
      const minutes = (Date.parse(locked.lockedUntil!) - Date.now()) / 60_000;
      expect(minutes).toBeGreaterThan(13);
      expect(minutes).toBeLessThanOrEqual(15);

      await guardLogin(t.app, "g02", "wrong"); // the 5th failure locks it
      expect((await accountOf("g02")).lock).toMatchObject({ locked: true, failedCount: 5 });
    });

    it("shows a lock that has run out as no lock, with the count started over", async () => {
      await t.handle.db.execute(sql`
        UPDATE guard_login_attempts SET locked_until = now() - interval '1 minute'
        WHERE identifier_key = 'glocked'`);
      expect((await accountOf("glocked")).lock).toEqual({
        locked: false,
        lockedUntil: null,
        failedCount: 0,
      });
    });

    it("is for the Responsable only", async () => {
      const guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
      expect((await getAs(t.app, "/v1/guards", guard)).statusCode).toBe(403);
      expect((await t.app.inject({ method: "GET", url: "/v1/guards" })).statusCode).toBe(401);
    });
  });

  describe("POST /guards/{id}/unlock", () => {
    it("lets a locked guard sign in again at once, before the 15 minutes are over", async () => {
      expect((await guardLogin(t.app, "glocked", "Gardien03")).statusCode).toBe(423);
      const id = await idOf("glocked");

      expect((await act("unlock", id)).statusCode).toBe(204);
      expect((await accountOf("glocked")).lock).toEqual({
        locked: false,
        lockedUntil: null,
        failedCount: 0,
      });
      expect((await guardLogin(t.app, "glocked", "Gardien03")).statusCode).toBe(200);
    });

    it("also resets the failures of a guard who is not locked yet", async () => {
      await act("unlock", await idOf("g02")); // had 4 failures
      expect((await guardLogin(t.app, "g02", "wrong")).statusCode).toBe(401); // 1, not the 5th
      expect((await guardLogin(t.app, "g02", "Gardien02")).statusCode).toBe(200);
    });

    it("is idempotent, and logged once", async () => {
      const id = await idOf("glocked");
      expect((await act("unlock", id)).statusCode).toBe(204);
      expect((await act("unlock", id)).statusCode).toBe(204);
      expect((await act("unlock", await idOf("g01"))).statusCode).toBe(204); // nothing to unlock
      expect(await audit("admin.guard_unlocked")).toEqual([
        { actor_role: "supervisor", details: { guardId: id } },
      ]);
    });

    it("answers 404 GUARD_NOT_FOUND, and 400 for a malformed id", async () => {
      expect(errorOf(await act("unlock", "6f0c1f8e-3b7a-4c55-9d2e-0a1b2c3d4e5f"))).toEqual([
        404,
        "GUARD_NOT_FOUND",
      ]);
      expect((await act("unlock", "nope")).statusCode).toBe(400);
    });
  });

  describe("PUT /guards/{id}/password", () => {
    const setUp = async () => {
      const id = await createGuardRow(t.handle.db, { identifier: "gtest", password: "Ancien2020" });
      return id;
    };

    it("sets a password the guard must change, and the old one stops working at once", async () => {
      const id = await setUp();
      expect((await reset(id)).statusCode).toBe(204);

      expect((await guardLogin(t.app, "gtest", "Ancien2020")).statusCode).toBe(401);
      const login = await guardLogin(t.app, "gtest", NEW);
      expect(login.statusCode).toBe(200);
      expect(SessionInfo.parse(login.json()).mustChangePassword).toBe(true);
      expect((await accountOf("gtest")).mustChangePassword).toBe(true);
    });

    it("ends the guard's open sessions (SESSION_REVOKED), and only theirs", async () => {
      const id = await setUp();
      const first = await tokenOf(guardLogin(t.app, "gtest", "Ancien2020", DEVICE));
      const second = await tokenOf(guardLogin(t.app, "gtest", "Ancien2020", OTHER_DEVICE));
      const other = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));

      await reset(id);
      for (const token of [first, second]) {
        const response = await getSession(t.app, token);
        expect([response.statusCode, json(response)["code"]]).toEqual([401, "SESSION_REVOKED"]);
      }
      expect((await getSession(t.app, other)).statusCode).toBe(200);
    });

    it("clears the lock, so a locked guard can sign in with the new password", async () => {
      const id = await setUp();
      for (let i = 0; i < 5; i++) await guardLogin(t.app, "gtest", "wrong");
      expect((await guardLogin(t.app, "gtest", "Ancien2020")).statusCode).toBe(423);

      await reset(id);
      expect((await accountOf("gtest")).lock.failedCount).toBe(0);
      expect((await guardLogin(t.app, "gtest", NEW)).statusCode).toBe(200);
    });

    it("works on a deactivated guard, who stays deactivated", async () => {
      const id = await createGuardRow(t.handle.db, {
        identifier: "gold",
        password: "Ancien2020",
        active: false,
      });
      expect((await reset(id)).statusCode).toBe(204);
      expect(await accountOf("gold")).toMatchObject({ active: false, mustChangePassword: true });
      expect((await guardLogin(t.app, "gold", NEW)).statusCode).toBe(401);
    });

    it("stores a hash, never the password", async () => {
      const id = await setUp();
      await reset(id);
      const { rows } = await t.handle.db.execute<{ password_hash: string }>(
        sql`SELECT password_hash FROM guards WHERE id = ${id}`,
      );
      expect(rows[0]!.password_hash).toMatch(/^\$argon2id\$/);
      expect(rows[0]!.password_hash).not.toContain(NEW);
    });

    it("is logged with the guard and the number of sessions ended, without the password", async () => {
      const id = await setUp();
      await guardLogin(t.app, "gtest", "Ancien2020", DEVICE);
      await guardLogin(t.app, "gtest", "Ancien2020", OTHER_DEVICE);
      await reset(id);
      expect(await audit("admin.guard_password_reset")).toEqual([
        { actor_role: "supervisor", details: { guardId: id, sessionsEnded: 2 } },
      ]);
    });

    it.each([
      ["shorter than 8 characters", "Ab1cdef"],
      ["without a digit", "Motdepasse"],
      ["without a letter", "12345678"],
    ])("refuses a password %s (PASSWORD_POLICY) and changes nothing", async (_l, weak) => {
      const id = await setUp();
      expect(errorOf(await reset(id, weak))).toEqual([400, "PASSWORD_POLICY"]);
      expect((await guardLogin(t.app, "gtest", "Ancien2020")).statusCode).toBe(200);
      expect(await audit("admin.guard_password_reset")).toEqual([]);
    });

    it("answers 404 GUARD_NOT_FOUND, and VALIDATION_FAILED for a malformed id or body", async () => {
      expect(errorOf(await reset("6f0c1f8e-3b7a-4c55-9d2e-0a1b2c3d4e5f"))).toEqual([
        404,
        "GUARD_NOT_FOUND",
      ]);
      expect(errorOf(await reset("nope"))).toEqual([400, "VALIDATION_FAILED"]);
      const id = await setUp();
      expect(errorOf(await putAs(t.app, `/v1/guards/${id}/password`, supervisor, {}))).toEqual([
        400,
        "VALIDATION_FAILED",
      ]);
      expect(
        errorOf(
          await putAs(t.app, `/v1/guards/${id}/password`, supervisor, {
            newPassword: NEW,
            extra: 1,
          }),
        ),
      ).toEqual([400, "VALIDATION_FAILED"]);
    });
  });

  describe("POST /guards", () => {
    it("creates a guard who must change the initial password", async () => {
      const response = await create("marie.dupont");
      expect(response.statusCode).toBe(201);
      const account = GuardAccount.parse(response.json());
      expect(account).toMatchObject({
        identifier: "marie.dupont",
        active: true,
        mustChangePassword: true,
        lock: { locked: false, lockedUntil: null, failedCount: 0 },
        deactivatedAt: null,
      });

      const login = await guardLogin(t.app, "marie.dupont", "Initial01");
      expect(login.statusCode).toBe(200);
      expect(SessionInfo.parse(login.json()).mustChangePassword).toBe(true);
      expect((await list()).items.map((g) => g.id)).toContain(account.id);
    });

    it("stores the identifier in lower case, and the guard signs in however it is typed", async () => {
      expect(GuardAccount.parse((await create("Marie.Dupont")).json()).identifier).toBe(
        "marie.dupont",
      );
      expect((await guardLogin(t.app, "MARIE.DUPONT", "Initial01")).statusCode).toBe(200);
    });

    it("accepts letters, digits, . _ - and up to 32 characters", async () => {
      for (const identifier of ["a", "night_shift-2", "x".repeat(32), "0123"]) {
        expect((await create(identifier)).statusCode, identifier).toBe(201);
      }
    });

    it("refuses a taken identifier whatever the case (IDENTIFIER_TAKEN), without any trace", async () => {
      for (const taken of ["g01", "G01", "G01 ".trim()]) {
        expect(errorOf(await create(taken)), taken).toEqual([409, "IDENTIFIER_TAKEN"]);
      }
      expect(await audit("admin.guard_created")).toEqual([]);
      expect((await list()).items).toHaveLength(3);
    });

    it("keeps the identifier of a deactivated guard taken: it is never reused", async () => {
      const id = await createGuardRow(t.handle.db, {
        identifier: "gold",
        password: "Ancien2020",
        active: false,
      });
      expect(id).toBeTruthy();
      expect(errorOf(await create("gold"))).toEqual([409, "IDENTIFIER_TAKEN"]);
    });

    it.each([
      ["a space", "marie dupont"],
      ["an accent", "hélène"],
      ["a slash", "a/b"],
      ["33 characters", "x".repeat(33)],
      ["nothing", ""],
    ])("refuses an identifier with %s (VALIDATION_FAILED)", async (_l, identifier) => {
      expect(errorOf(await create(identifier))).toEqual([400, "VALIDATION_FAILED"]);
    });

    it("refuses a weak initial password (PASSWORD_POLICY) and creates nothing", async () => {
      expect(errorOf(await create("gweak", "short1"))).toEqual([400, "PASSWORD_POLICY"]);
      expect((await list()).items.map((g) => g.identifier)).not.toContain("gweak");
    });

    it("refuses an 11th active guard (ACTIVE_GUARD_LIMIT), and a deactivated one frees a place", async () => {
      await fillActive(7); // 3 seeded + 7 = 10
      expect(errorOf(await create("gover"))).toEqual([409, "ACTIVE_GUARD_LIMIT"]);
      expect((await list()).activeCount).toBe(10);

      await act("deactivate", await idOf("fill1"));
      expect((await create("gover")).statusCode).toBe(201);
      expect((await list()).activeCount).toBe(10);
    });

    it("holds the limit under concurrent requests: 5 creations at 8 active guards give exactly 2", async () => {
      await fillActive(5); // 3 + 5 = 8
      const results = await Promise.all(Array.from({ length: 5 }, (_, i) => create(`race${i}`)));
      expect(results.filter((r) => r.statusCode === 201)).toHaveLength(2);
      const refused = results.filter((r) => r.statusCode !== 201);
      expect(refused.map(errorOf)).toEqual(Array(3).fill([409, "ACTIVE_GUARD_LIMIT"]));
      expect((await list()).activeCount).toBe(10);
    });

    it("is logged without the password", async () => {
      const account = GuardAccount.parse((await create("marie.dupont", "Secret2026")).json());
      expect(await audit("admin.guard_created")).toEqual([
        { actor_role: "supervisor", details: { guardId: account.id } },
      ]);
    });

    it("is for the Responsable only", async () => {
      const guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
      const response = await postAs(t.app, "/v1/guards", guard, {
        identifier: "x",
        initialPassword: "Initial01",
      });
      expect(response.statusCode).toBe(403);
    });
  });

  describe("POST /guards/{id}/deactivate", () => {
    it("deactivates: signed out at once, can no longer sign in, and not counted", async () => {
      const id = await createGuardRow(t.handle.db, { identifier: "gtest", password: "Ancien2020" });
      const token = await tokenOf(guardLogin(t.app, "gtest", "Ancien2020"));

      expect((await act("deactivate", id)).statusCode).toBe(204);

      const session = await getSession(t.app, token);
      expect([session.statusCode, json(session)["code"]]).toEqual([401, "SESSION_REVOKED"]);
      const login = await guardLogin(t.app, "gtest", "Ancien2020");
      expect([login.statusCode, json(login)["code"]]).toEqual([401, "INVALID_CREDENTIALS"]);
      const account = await accountOf("gtest");
      expect(account.active).toBe(false);
      expect(account.deactivatedAt).toEqual(expect.any(String));
      expect((await list()).activeCount).toBe(3);
    });

    it("keeps the guard's history: visits stay attributed to them", async () => {
      const id = await createGuardRow(t.handle.db, { identifier: "gtest", password: "Ancien2020" });
      const vehicle = (
        await t.handle.db.execute<{ id: string }>(sql`
        INSERT INTO vehicles (plate, plate_nonstandard) VALUES ('9999999.999.99', false) RETURNING id`)
      ).rows[0]!;
      await t.handle.db.execute(sql`
        INSERT INTO visits (vehicle_id, bloc, apartment, entry_guard_id, entered_at, entry_captured_at,
                            entry_sent_at, entry_offline, entry_without_photo)
        VALUES (${vehicle.id}, 5, 12, ${id}, now(), now(), now(), false, true)`);
      await act("deactivate", id);
      const { rows } = await t.handle.db.execute(
        sql`SELECT 1 FROM visits WHERE entry_guard_id = ${id}`,
      );
      expect(rows).toHaveLength(1);
    });

    it("is idempotent, and logged once with the sessions it ended", async () => {
      const id = await createGuardRow(t.handle.db, { identifier: "gtest", password: "Ancien2020" });
      await guardLogin(t.app, "gtest", "Ancien2020", DEVICE);
      await guardLogin(t.app, "gtest", "Ancien2020", OTHER_DEVICE);
      expect((await act("deactivate", id)).statusCode).toBe(204);
      expect((await act("deactivate", id)).statusCode).toBe(204);
      expect(await audit("admin.guard_deactivated")).toEqual([
        { actor_role: "supervisor", details: { guardId: id, sessionsEnded: 2 } },
      ]);
    });

    it("answers 404 GUARD_NOT_FOUND", async () => {
      expect(errorOf(await act("deactivate", "6f0c1f8e-3b7a-4c55-9d2e-0a1b2c3d4e5f"))).toEqual([
        404,
        "GUARD_NOT_FOUND",
      ]);
    });
  });

  describe("POST /guards/{id}/reactivate", () => {
    it("reactivates: the guard signs in again with the same password", async () => {
      const id = await createGuardRow(t.handle.db, {
        identifier: "gold",
        password: "Ancien2020",
        active: false,
      });
      expect((await act("reactivate", id)).statusCode).toBe(204);
      expect(await accountOf("gold")).toMatchObject({ active: true, deactivatedAt: null });
      expect((await guardLogin(t.app, "gold", "Ancien2020")).statusCode).toBe(200);
      expect((await list()).activeCount).toBe(4);
    });

    it("refuses when 10 guards are already active (ACTIVE_GUARD_LIMIT), then works with room", async () => {
      const id = await createGuardRow(t.handle.db, {
        identifier: "gold",
        password: "Ancien2020",
        active: false,
      });
      await fillActive(7);
      expect(errorOf(await act("reactivate", id))).toEqual([409, "ACTIVE_GUARD_LIMIT"]);
      expect((await accountOf("gold")).active).toBe(false);
      expect(await audit("admin.guard_reactivated")).toEqual([]);

      await act("deactivate", await idOf("fill1"));
      expect((await act("reactivate", id)).statusCode).toBe(204);
    });

    it("is idempotent, and logged once", async () => {
      const id = await createGuardRow(t.handle.db, {
        identifier: "gold",
        password: "Ancien2020",
        active: false,
      });
      await act("reactivate", id);
      expect((await act("reactivate", id)).statusCode).toBe(204);
      expect((await act("reactivate", await idOf("g01"))).statusCode).toBe(204); // already active
      expect(await audit("admin.guard_reactivated")).toEqual([
        { actor_role: "supervisor", details: { guardId: id } },
      ]);
    });

    it("answers 404 GUARD_NOT_FOUND", async () => {
      expect(errorOf(await act("reactivate", "6f0c1f8e-3b7a-4c55-9d2e-0a1b2c3d4e5f"))).toEqual([
        404,
        "GUARD_NOT_FOUND",
      ]);
    });
  });

  it("every guard route is for the Responsable only", async () => {
    const guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    const id = await idOf("g02");
    const responses = [
      await getAs(t.app, "/v1/guards", guard),
      await putAs(t.app, `/v1/guards/${id}/password`, guard, { newPassword: NEW }),
      await postAs(t.app, `/v1/guards/${id}/deactivate`, guard),
      await postAs(t.app, `/v1/guards/${id}/reactivate`, guard),
      await postAs(t.app, `/v1/guards/${id}/unlock`, guard),
    ];
    expect(responses.map((r) => r.statusCode)).toEqual([403, 403, 403, 403, 403]);
    expect((await accountOf("g02")).active).toBe(true);
  });
});
