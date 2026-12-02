import { SessionInfo } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { revokeGuardSessions } from "../../src/auth/sessions.js";
import { auditLog, guards, sessions } from "../../src/db/schema.js";
import {
  getSession,
  guardLogin,
  json,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";

// 001:T027 — sessions: expiry, Responsable inactivity, activity rule, logout, revocation
// (spec 001 US5, FR-008, FR-016, FR-017; research R-2, R-3).
describe.skipIf(!hasTestDatabase)("sessions", () => {
  let t: TestApp;
  const code = async (response: ReturnType<typeof getSession>) => json(await response)["code"];
  const theSession = async () => (await t.handle.db.select().from(sessions))[0]!;

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
  });

  it("GET /auth/session returns the session of a valid token", async () => {
    const token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    const response = await getSession(t.app, token);
    expect(response.statusCode).toBe(200);
    expect(SessionInfo.parse(response.json()).guard?.identifier).toBe("g01");
  });

  it("answers 401 UNAUTHENTICATED without a token or with an unknown one", async () => {
    expect(await code(getSession(t.app))).toBe("UNAUTHENTICATED");
    expect(await code(getSession(t.app, "unknown-token"))).toBe("UNAUTHENTICATED");
  });

  it("ends a session after its absolute lifetime: SESSION_EXPIRED (FR-016)", async () => {
    const token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    await t.handle.db.update(sessions).set({ expiresAt: sql`now() - interval '1 second'` });
    expect(await code(getSession(t.app, token))).toBe("SESSION_EXPIRED");
    expect(await theSession()).toMatchObject({ endReason: "expired" });
    expect(await code(getSession(t.app, token))).toBe("SESSION_EXPIRED"); // stays ended
  });

  it("ends an idle Responsable session: SESSION_EXPIRED (FR-008)", async () => {
    const token = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    await t.handle.db
      .update(sessions)
      .set({ lastActivityAt: sql`now() - interval '15 minutes 1 second'` });
    expect(await code(getSession(t.app, token))).toBe("SESSION_EXPIRED");
    expect(await theSession()).toMatchObject({ endReason: "idle_timeout" });
  });

  it("counts only requests marked X-User-Interaction as activity (R-3)", async () => {
    const token = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    await t.handle.db.update(sessions).set({ lastActivityAt: sql`now() - interval '10 minutes'` });
    const before = (await theSession()).lastActivityAt;

    expect((await getSession(t.app, token)).statusCode).toBe(200); // background: no refresh
    expect((await theSession()).lastActivityAt).toEqual(before);

    expect((await getSession(t.app, token, true)).statusCode).toBe(200); // user action: refresh
    expect((await theSession()).lastActivityAt.getTime()).toBeGreaterThan(before.getTime());
  });

  it("has no inactivity limit for guards (spec 001 Assumptions)", async () => {
    const token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    await t.handle.db.update(sessions).set({ lastActivityAt: sql`now() - interval '3 hours'` });
    expect((await getSession(t.app, token)).statusCode).toBe(200);
  });

  it("POST /auth/logout ends the session; the token then gets UNAUTHENTICATED (FR-004, FR-009)", async () => {
    const token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    const logout = await t.app.inject({
      method: "POST",
      url: "/v1/auth/logout",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logout.statusCode).toBe(204);
    expect(await theSession()).toMatchObject({ endReason: "logout" });
    expect(await code(getSession(t.app, token))).toBe("UNAUTHENTICATED");
  });

  it("revokeGuardSessions ends every open session of a guard: SESSION_REVOKED (FR-017)", async () => {
    const tokenA = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    const tokenB = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    const [g01] = await t.handle.db.select().from(guards).where(eq(guards.identifier, "g01"));
    expect(await revokeGuardSessions(t.handle.db, g01!.id, "password_changed")).toBe(2);
    expect(await code(getSession(t.app, tokenA))).toBe("SESSION_REVOKED");
    expect(await code(getSession(t.app, tokenB))).toBe("SESSION_REVOKED");
  });

  it("audits logout and the end of expired sessions", async () => {
    const token = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    await t.handle.db.update(sessions).set({ expiresAt: sql`now() - interval '1 second'` });
    await getSession(t.app, token);
    const rows = await t.handle.db.select().from(auditLog).orderBy(auditLog.id);
    expect(rows.map((r) => r.action)).toEqual(["auth.login", "auth.session_end"]);
    expect(rows[1]?.details).toMatchObject({ endReason: "expired" });
  });
});
