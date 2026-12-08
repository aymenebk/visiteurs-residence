import { LoginResponse } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashToken } from "../../src/auth/tokens.js";
import { auditLog, guardLoginAttempts, guards, sessions } from "../../src/db/schema.js";
import { guardLogin, json, openTestApp, resetAuthState, type TestApp } from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";

// 001:T023 — guard sign-in and lockout (spec 001 US1, US4; FR-001…FR-006; research R-4, R-6).
describe.skipIf(!hasTestDatabase)("POST /v1/auth/guard/login", () => {
  let t: TestApp;
  const attempts = async (key: string) =>
    (
      await t.handle.db
        .select()
        .from(guardLoginAttempts)
        .where(eq(guardLoginAttempts.identifierKey, key))
    )[0];

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
  });

  it("signs a guard in and stores only the hash of the token", async () => {
    const response = await guardLogin(t.app, "g01", "Gardien01");
    expect(response.statusCode).toBe(200);
    const body = LoginResponse.parse(response.json());
    expect(body.guard?.identifier).toBe("g01");
    expect(body.idleTimeoutSeconds).toBeNull();

    const [row] = await t.handle.db.select().from(sessions);
    expect(row?.role).toBe("guard");
    expect(row?.tokenHash.equals(hashToken(body.token))).toBe(true);
    expect(JSON.stringify(row)).not.toContain(body.token);
  });

  it("answers one identical INVALID_CREDENTIALS for every kind of wrong credentials (FR-002)", async () => {
    const bodies = await Promise.all([
      guardLogin(t.app, "g01", "wrong"),
      guardLogin(t.app, "nobody-a", "wrong"),
      guardLogin(t.app, "nobody-b", "Gardien01"),
    ]);
    for (const response of bodies) {
      expect(response.statusCode).toBe(401);
      expect(json(response)).toEqual(json(bodies[0]));
    }
    expect(json(bodies[0])["code"]).toBe("INVALID_CREDENTIALS");
  });

  it("takes the same order of time for an unknown identifier as for a wrong password (R-6)", async () => {
    const time = async (identifier: string) => {
      const start = performance.now();
      await guardLogin(t.app, identifier, "wrong");
      return performance.now() - start;
    };
    await time("warm-up");
    const known = await time("g01");
    const unknown = await time("nobody-timing");
    expect(unknown).toBeGreaterThan(known / 3);
    expect(unknown).toBeLessThan(known * 3);
  });

  it("locks on the 5th consecutive failure for 15 minutes, then refuses the right password (FR-005)", async () => {
    for (let i = 1; i <= 4; i++) {
      expect((await guardLogin(t.app, "g01", "wrong")).statusCode).toBe(401);
    }
    const fifth = await guardLogin(t.app, "g01", "wrong");
    expect(fifth.statusCode).toBe(423);
    expect(json(fifth)["code"]).toBe("ACCOUNT_TEMPORARILY_LOCKED");
    expect(json(fifth)["retryAfterSeconds"]).toBeGreaterThan(14 * 60);

    const row = await attempts("g01");
    expect(row?.failedCount).toBe(5);
    const right = await guardLogin(t.app, "g01", "Gardien01");
    expect(right.statusCode).toBe(423);
    expect((await attempts("g01"))?.failedCount).toBe(5); // refused without counting
  });

  it("unlocks by itself once the lock has ended, and clears the counter", async () => {
    await t.handle.db
      .update(guardLoginAttempts)
      .set({ lockedUntil: sql`now() - interval '1 second'` })
      .where(eq(guardLoginAttempts.identifierKey, "glocked"));
    const response = await guardLogin(t.app, "glocked", "Gardien03");
    expect(response.statusCode).toBe(200);
    expect(await attempts("glocked")).toBeUndefined();
  });

  it("starts counting again from 1 after an expired lock", async () => {
    await t.handle.db
      .update(guardLoginAttempts)
      .set({ lockedUntil: sql`now() - interval '1 second'` })
      .where(eq(guardLoginAttempts.identifierKey, "glocked"));
    expect((await guardLogin(t.app, "glocked", "wrong")).statusCode).toBe(401);
    expect(await attempts("glocked")).toMatchObject({ failedCount: 1, lockedUntil: null });
  });

  it("resets the failure count after a successful login (FR-006)", async () => {
    for (let i = 0; i < 3; i++) await guardLogin(t.app, "g01", "wrong");
    expect((await guardLogin(t.app, "g01", "Gardien01")).statusCode).toBe(200);
    expect(await attempts("g01")).toBeUndefined();
  });

  it("never goes past the threshold, even with 10 simultaneous wrong attempts", async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => guardLogin(t.app, "nobody-race", "wrong")),
    );
    const statuses = responses.map((r) => r.statusCode);
    expect(statuses.filter((s) => s === 401).length).toBeLessThanOrEqual(4);
    expect(statuses.every((s) => s === 401 || s === 423)).toBe(true);
    const row = await attempts("nobody-race");
    expect(row?.failedCount).toBe(5);
    expect(row?.lockedUntil).not.toBeNull();
  });

  it("refuses a deactivated guard with the same generic error", async () => {
    await t.handle.db
      .update(guards)
      .set({ active: false, deactivatedAt: new Date() })
      .where(eq(guards.identifier, "g01"));
    const response = await guardLogin(t.app, "g01", "Gardien01");
    expect(response.statusCode).toBe(401);
    expect(json(response)["code"]).toBe("INVALID_CREDENTIALS");
    await t.handle.db
      .update(guards)
      .set({ active: true, deactivatedAt: null })
      .where(eq(guards.identifier, "g01"));
  });

  it("refuses an invalid body with 400 VALIDATION_FAILED and the failing fields", async () => {
    const response = await t.app.inject({
      method: "POST",
      url: "/v1/auth/guard/login",
      payload: { identifier: "g01", password: "x", deviceId: "not-a-uuid" },
    });
    expect(response.statusCode).toBe(400);
    expect(json(response)).toMatchObject({
      code: "VALIDATION_FAILED",
      fields: [{ path: "deviceId" }],
    });
  });

  it("writes login, failure and lockout to the audit log (FR-015)", async () => {
    await guardLogin(t.app, "g01", "Gardien01");
    await guardLogin(t.app, "g02", "wrong"); // 5th failure: lock
    const rows = await t.handle.db.select().from(auditLog).orderBy(auditLog.id);
    expect(rows.map((r) => [r.action, r.outcome, r.actorRole])).toEqual([
      ["auth.login", "success", "guard"],
      ["auth.login", "failure", "anonymous"],
      ["auth.lockout", "denied", "anonymous"],
    ]);
    expect(rows[1]?.attemptedIdentifier).toBe("g02");
    expect(rows[0]?.actorGuardId).toBeTruthy();
  });
});
