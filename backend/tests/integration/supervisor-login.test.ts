import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { auditLog, supervisorLoginThrottle } from "../../src/db/schema.js";
import {
  DEVICE,
  json,
  OTHER_DEVICE,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";

// 001:T025 — Responsable sign-in with a growing delay per (account, source), never a lock
// (spec 001 US3, FR-007, FR-010, SC-010; research R-5).
describe.skipIf(!hasTestDatabase)("POST /v1/auth/supervisor/login", () => {
  let t: TestApp;
  const wrong = (options?: { deviceId?: string; ip?: string }) =>
    supervisorLogin(t.app, "wrong", options);

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
  });

  it("signs the Responsable in with the configured idle timeout", async () => {
    const response = await supervisorLogin(t.app, "Responsable01");
    expect(response.statusCode).toBe(200);
    expect(json(response)).toMatchObject({
      role: "supervisor",
      guard: null,
      idleTimeoutSeconds: 900,
    });
  });

  it("refuses a guard's password (FR-007)", async () => {
    const response = await supervisorLogin(t.app, "Gardien01");
    expect(response.statusCode).toBe(401);
    expect(json(response)["code"]).toBe("INVALID_CREDENTIALS");
  });

  it("adds no delay for the first 3 failures, then 2 s, 4 s… (R-5)", async () => {
    for (let i = 0; i < 4; i++) expect((await wrong()).statusCode).toBe(401);

    const throttled = await supervisorLogin(t.app, "Responsable01");
    expect(throttled.statusCode).toBe(429);
    expect(json(throttled)["code"]).toBe("LOGIN_THROTTLED");
    expect(Number(throttled.headers["retry-after"])).toBe(2);
    expect(json(throttled)["retryAfterSeconds"]).toBe(2);

    // Wait over, 5th failure → 4 s.
    await t.handle.db.update(supervisorLoginThrottle).set({ nextAllowedAt: sql`now()` });
    expect((await wrong()).statusCode).toBe(401);
    expect(json(await wrong())["retryAfterSeconds"]).toBe(4);
  });

  it("caps the delay at 5 minutes and never locks: the right password works once the wait is over", async () => {
    await t.handle.db.insert(supervisorLoginThrottle).values({
      sourceKey: `127.0.0.1|${DEVICE}`,
      failedCount: 50,
      nextAllowedAt: sql`now()`,
    });
    expect((await wrong()).statusCode).toBe(401);
    expect(json(await wrong())["retryAfterSeconds"]).toBe(300);

    await t.handle.db.update(supervisorLoginThrottle).set({ nextAllowedAt: sql`now()` });
    expect((await supervisorLogin(t.app, "Responsable01")).statusCode).toBe(200);
    expect(await t.handle.db.select().from(supervisorLoginThrottle)).toHaveLength(0);
  });

  it("does not slow down another device, or the same device from another address (SC-010)", async () => {
    for (let i = 0; i < 4; i++) await wrong();
    expect((await supervisorLogin(t.app, "Responsable01")).statusCode).toBe(429);
    expect(
      (await supervisorLogin(t.app, "Responsable01", { deviceId: OTHER_DEVICE })).statusCode,
    ).toBe(200);
    expect((await supervisorLogin(t.app, "Responsable01", { ip: "192.0.2.9" })).statusCode).toBe(
      200,
    );
  });

  it("writes failures and throttling to the audit log, without the password", async () => {
    for (let i = 0; i < 4; i++) await wrong();
    await supervisorLogin(t.app, "Responsable01");
    const rows = await t.handle.db.select().from(auditLog).orderBy(auditLog.id);
    expect(rows.map((r) => r.action)).toEqual([
      "auth.login",
      "auth.login",
      "auth.login",
      "auth.login",
      "auth.throttled",
    ]);
    const text = JSON.stringify(rows, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    );
    expect(text).not.toContain("Responsable01");
    expect(rows.every((r) => r.deviceId === DEVICE)).toBe(true);
  });

  it("keys the throttle on address + device", async () => {
    await wrong();
    const [row] = await t.handle.db
      .select()
      .from(supervisorLoginThrottle)
      .where(eq(supervisorLoginThrottle.sourceKey, `127.0.0.1|${DEVICE}`));
    expect(row?.failedCount).toBe(1);
  });
});
