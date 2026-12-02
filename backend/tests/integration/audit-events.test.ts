import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { auditLog, sessions } from "../../src/db/schema.js";
import {
  getSession,
  guardLogin,
  openTestApp,
  supervisorLogin,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";

// 001:T030 — every authentication event is audited (FR-015, SC-008); no row ever contains a
// password or a token (research R-9).
describe.skipIf(!hasTestDatabase)("audit of authentication events", () => {
  let t: TestApp;
  const secrets: string[] = ["Gardien01", "Gardien02", "Responsable01", "wrong-password"];

  beforeAll(async () => {
    t = await openTestApp();

    secrets.push(await tokenOf(guardLogin(t.app, "g01", "Gardien01"))); // login success
    await guardLogin(t.app, "g01", "wrong-password"); // failure
    await guardLogin(t.app, "g02", "wrong-password"); // failure + lockout
    await guardLogin(t.app, "glocked", "Gardien03"); // refused while locked
    for (let i = 0; i < 4; i++) await supervisorLogin(t.app, "wrong-password");
    await supervisorLogin(t.app, "Responsable01"); // throttled

    const logoutToken = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    secrets.push(logoutToken);
    await t.app.inject({
      method: "POST",
      url: "/v1/auth/logout",
      headers: { authorization: `Bearer ${logoutToken}` },
    });

    const expiring = await tokenOf(supervisorLogin(t.app, "Responsable01", { ip: "192.0.2.1" }));
    secrets.push(expiring);
    await t.handle.db
      .update(sessions)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(sql`${sessions.role} = 'supervisor'`);
    await getSession(t.app, expiring); // session end
  });
  afterAll(async () => {
    await t.close();
  });

  it("records each kind of event with who, what and when", async () => {
    const rows = await t.handle.db.select().from(auditLog);
    const actions = new Set(rows.map((r) => `${r.action}:${r.outcome}`));
    for (const expected of [
      "auth.login:success",
      "auth.login:failure",
      "auth.login:denied",
      "auth.lockout:denied",
      "auth.throttled:denied",
      "auth.logout:success",
      "auth.session_end:success",
    ]) {
      expect(actions, expected).toContain(expected);
    }
    for (const row of rows) {
      expect(row.occurredAt).toBeInstanceOf(Date);
      expect(row.actorRole).toBeTruthy();
    }
  });

  it("never stores a password or a token", async () => {
    const rows = await t.handle.db.select().from(auditLog);
    const text = JSON.stringify(rows, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    );
    for (const secret of secrets) expect(text).not.toContain(secret);
  });
});
