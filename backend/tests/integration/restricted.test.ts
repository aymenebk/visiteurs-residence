import { permissions, routeKey, isAllowedWhenRestricted, SessionInfo } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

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
import { hashPassword } from "../../src/auth/hashing.js";
import { createGuardRow } from "../helpers/admin.js";
import { hasTestDatabase } from "../helpers/db.js";
import { postAs } from "../helpers/monitoring.js";

// 004:T011 — restricted session and POST /v1/auth/password (spec 004 US4; research D-2, D-3).
describe.skipIf(!hasTestDatabase)("restricted sessions and password change", () => {
  let t: TestApp;
  const INITIAL = "Initial01";
  const NEW = "Nouveau2026";

  const changePassword = (token: string, currentPassword: string, newPassword: string) =>
    postAs(t.app, "/v1/auth/password", token, { currentPassword, newPassword });
  const newGuardToken = (password = INITIAL, deviceId = DEVICE) =>
    tokenOf(guardLogin(t.app, "gnew", password, deviceId));
  const audit = (action: string) =>
    t.handle.db.execute<{ details: Record<string, unknown>; actor_guard_id: string | null }>(sql`
      SELECT details, actor_guard_id FROM audit_log WHERE action = ${action} ORDER BY id`);

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`DELETE FROM guards WHERE identifier = 'gnew'`);
    await createGuardRow(t.handle.db, {
      identifier: "gnew",
      password: INITIAL,
      mustChangePassword: true,
    });
  });

  describe("login", () => {
    it("gives a guard who must change the password a restricted session, and says so", async () => {
      const response = await guardLogin(t.app, "gnew", INITIAL);
      expect(response.statusCode).toBe(200);
      expect(SessionInfo.parse(response.json()).mustChangePassword).toBe(true);
      const { rows } = await t.handle.db.execute<{ restricted: boolean }>(
        sql`SELECT restricted FROM sessions`,
      );
      expect(rows).toEqual([{ restricted: true }]);
    });

    it("gives everyone else a normal session", async () => {
      const guard = await guardLogin(t.app, "g01", "Gardien01");
      expect(SessionInfo.parse(guard.json()).mustChangePassword).toBe(false);
      const supervisor = await supervisorLogin(t.app, "Responsable01");
      expect(SessionInfo.parse(supervisor.json()).mustChangePassword).toBe(false);
      const { rows } = await t.handle.db.execute(sql`SELECT 1 FROM sessions WHERE restricted`);
      expect(rows).toEqual([]);
    });

    it("reports it again on GET /auth/session", async () => {
      const token = await newGuardToken();
      const response = await getSession(t.app, token);
      expect(response.statusCode).toBe(200);
      expect(SessionInfo.parse(response.json()).mustChangePassword).toBe(true);
    });
  });

  describe("route × restricted matrix", () => {
    const authenticatedRoutes = () =>
      t.app.apiRoutes
        .map((key) => key.split(" ") as [string, string])
        .filter(([method, path]) => {
          const roles = permissions[routeKey(method, path)]!;
          // no session involved: login routes, and signed photo URLs (the signature decides)
          return !roles.includes("anonymous") && !roles.includes("signed-url");
        });
    const counts = async () =>
      (
        await t.handle.db.execute(sql`
          SELECT (SELECT count(*) FROM guards) AS guards, (SELECT count(*) FROM blocs
                  WHERE representative_name IS NOT NULL) AS contacts,
                 (SELECT count(*) FROM visits) AS visits, (SELECT count(*) FROM calls) AS calls,
                 (SELECT count(*) FROM sessions WHERE ended_at IS NULL) AS open_sessions,
                 (SELECT password_hash FROM guards WHERE identifier = 'g01') AS g01_hash`)
      ).rows[0];

    it("lets a restricted session reach exactly three routes", () => {
      const allowed = authenticatedRoutes()
        .filter(([method, path]) => isAllowedWhenRestricted(method, path))
        .map(([method, path]) => `${method} ${path}`)
        .sort();
      expect(allowed).toEqual(["GET /auth/session", "POST /auth/logout", "POST /auth/password"]);
    });

    it("answers 403 PASSWORD_CHANGE_REQUIRED on every other route, and changes nothing", async () => {
      const token = await newGuardToken();
      let checked = 0;
      for (const [method, path] of authenticatedRoutes()) {
        if (isAllowedWhenRestricted(method, path)) continue;
        const before = await counts();
        const response = await t.app.inject({
          method: method as "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
          url: `/v1${path}`,
          headers: { authorization: `Bearer ${token}` },
          ...(method !== "GET" && method !== "DELETE" && { payload: {} }),
        });
        expect([response.statusCode, json(response)["code"]], `${method} ${path}`).toEqual([
          403,
          "PASSWORD_CHANGE_REQUIRED",
        ]);
        expect(await counts(), `${method} ${path} changed data`).toEqual(before);
        checked++;
      }
      // every authenticated route but the three allowed ones: guard routes, supervisor routes (a
      // restricted guard gets the same answer), and whatever later features add
      expect(checked).toBe(authenticatedRoutes().length - 3);
      expect(checked).toBeGreaterThan(10);
    });

    it("keeps GET /auth/session, POST /auth/logout and POST /auth/password reachable", async () => {
      const token = await newGuardToken();
      expect((await getSession(t.app, token)).statusCode).toBe(200);

      const wrong = await changePassword(token, "not-the-password", NEW);
      expect([wrong.statusCode, json(wrong)["code"]]).toEqual([400, "CURRENT_PASSWORD_WRONG"]);

      const logout = await postAs(t.app, "/v1/auth/logout", token);
      expect(logout.statusCode).toBe(204);
    });

    it("never restricts a Responsable session, or a guard who has already changed it", async () => {
      const supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
      const guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
      for (const token of [supervisor, guard]) {
        const response = await t.app.inject({
          method: "GET",
          url: "/v1/blocs",
          headers: { authorization: `Bearer ${token}` },
        });
        expect(response.statusCode).toBe(200);
      }
    });

    it("logs the refusals as access.denied, without any password", async () => {
      const token = await newGuardToken();
      await t.app.inject({
        method: "GET",
        url: "/v1/blocs",
        headers: { authorization: `Bearer ${token}` },
      });
      const entries = await audit("access.denied");
      expect(entries.rows[0]!.details).toEqual({
        route: "GET /blocs",
        reason: "password_change_required",
      });
    });
  });

  describe("POST /auth/password — a guard's first login", () => {
    it("sets the new password and frees the same session", async () => {
      const token = await newGuardToken();
      expect((await changePassword(token, INITIAL, NEW)).statusCode).toBe(204);

      const session = await getSession(t.app, token);
      expect(session.statusCode).toBe(200);
      expect(SessionInfo.parse(session.json()).mustChangePassword).toBe(false);
      const blocs = await t.app.inject({
        method: "GET",
        url: "/v1/blocs",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(blocs.statusCode).toBe(200);
    });

    it("works from then on only with the new password", async () => {
      const token = await newGuardToken();
      await changePassword(token, INITIAL, NEW);

      expect((await guardLogin(t.app, "gnew", INITIAL)).statusCode).toBe(401);
      const fresh = await guardLogin(t.app, "gnew", NEW);
      expect(fresh.statusCode).toBe(200);
      expect(SessionInfo.parse(fresh.json()).mustChangePassword).toBe(false);
      const { rows } = await t.handle.db.execute<{ must_change_password: boolean }>(
        sql`SELECT must_change_password FROM guards WHERE identifier = 'gnew'`,
      );
      expect(rows[0]!.must_change_password).toBe(false);
    });

    it("ends the guard's other sessions (SESSION_REVOKED) and keeps this one", async () => {
      const first = await newGuardToken(INITIAL, DEVICE);
      const second = await newGuardToken(INITIAL, OTHER_DEVICE);
      await changePassword(first, INITIAL, NEW);

      expect((await getSession(t.app, first)).statusCode).toBe(200);
      const revoked = await getSession(t.app, second);
      expect([revoked.statusCode, json(revoked)["code"]]).toEqual([401, "SESSION_REVOKED"]);
    });

    it("does not touch the sessions of other guards", async () => {
      const other = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
      const token = await newGuardToken();
      await changePassword(token, INITIAL, NEW);
      expect((await getSession(t.app, other)).statusCode).toBe(200);
    });

    it("refuses a wrong current password with 400, not 401, so the app stays signed in", async () => {
      const token = await newGuardToken();
      const response = await changePassword(token, "wrong-password1", NEW);
      expect([response.statusCode, json(response)["code"]]).toEqual([
        400,
        "CURRENT_PASSWORD_WRONG",
      ]);
      expect((await getSession(t.app, token)).statusCode).toBe(200);
      // nothing changed: the initial password still works
      expect((await guardLogin(t.app, "gnew", INITIAL)).statusCode).toBe(200);
    });

    it("refuses the same password again (PASSWORD_UNCHANGED)", async () => {
      const token = await newGuardToken();
      const response = await changePassword(token, INITIAL, INITIAL);
      expect([response.statusCode, json(response)["code"]]).toEqual([400, "PASSWORD_UNCHANGED"]);
    });

    it.each([
      ["shorter than 8 characters", "Ab1cdef"],
      ["without a digit", "Motdepasse"],
      ["without a letter", "12345678"],
      ["longer than 128 characters", `Ab1${"x".repeat(126)}`],
    ])("refuses a new password %s (PASSWORD_POLICY)", async (_label, weak) => {
      const token = await newGuardToken();
      const response = await changePassword(token, INITIAL, weak);
      expect([response.statusCode, json(response)["code"]]).toEqual([400, "PASSWORD_POLICY"]);
      const fields = json(response)["fields"] as { path: string }[];
      expect(fields.map((f) => f.path)).toContain("newPassword");
    });

    it("accepts the shortest password the rule allows: 8 characters, a letter and a digit", async () => {
      expect((await changePassword(await newGuardToken(), INITIAL, "Abcdef12")).statusCode).toBe(
        204,
      );
      expect((await guardLogin(t.app, "gnew", "Abcdef12")).statusCode).toBe(200);
    });

    it("accepts the longest one: 128 characters", async () => {
      const longest = `A1${"é".repeat(126)}`;
      expect(longest).toHaveLength(128);
      expect((await changePassword(await newGuardToken(), INITIAL, longest)).statusCode).toBe(204);
      expect((await guardLogin(t.app, "gnew", longest)).statusCode).toBe(200);
    });

    it("answers VALIDATION_FAILED for a malformed body, and checks the body before the password", async () => {
      const token = await newGuardToken();
      for (const body of [
        {},
        { newPassword: NEW },
        { currentPassword: INITIAL },
        { currentPassword: INITIAL, newPassword: 12 },
        { currentPassword: INITIAL, newPassword: NEW, extra: 1 },
      ]) {
        const response = await postAs(t.app, "/v1/auth/password", token, body);
        expect([response.statusCode, json(response)["code"]], JSON.stringify(body)).toEqual([
          400,
          "VALIDATION_FAILED",
        ]);
      }
    });

    it("is not for a guard whose password is fine: 403 FORBIDDEN_ROLE", async () => {
      const token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
      const response = await changePassword(token, "Gardien01", NEW);
      expect([response.statusCode, json(response)["code"]]).toEqual([403, "FORBIDDEN_ROLE"]);
      expect((await guardLogin(t.app, "g01", "Gardien01")).statusCode).toBe(200);
    });

    it("is logged without any password", async () => {
      const token = await newGuardToken();
      await changePassword(token, INITIAL, NEW);
      const { rows } = await audit("auth.password_changed");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.details).toMatchObject({ otherSessionsEnded: 0 });
      const all = await t.handle.db.execute<{ text: string }>(
        sql`SELECT details::text AS text FROM audit_log`,
      );
      for (const { text } of all.rows) {
        expect(text).not.toContain(INITIAL);
        expect(text).not.toContain(NEW);
      }
    });

    it("needs a session", async () => {
      const response = await t.app.inject({
        method: "POST",
        url: "/v1/auth/password",
        payload: { currentPassword: INITIAL, newPassword: NEW },
      });
      expect([response.statusCode, json(response)["code"]]).toEqual([401, "UNAUTHENTICATED"]);
    });
  });

  describe("POST /auth/password — the Responsable", () => {
    const SUPERVISOR_NEW = "Nouveau2027";
    let supervisorToken: string;

    beforeEach(async () => {
      supervisorToken = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    });
    afterEach(async () => {
      // the seed password is shared with the other files' set-up: put it back
      await t.handle.db.execute(sql`
        UPDATE supervisor SET password_hash = ${await hashPassword("Responsable01")}`);
    });

    it("changes their own password at any time, and ends their other sessions", async () => {
      const other = await tokenOf(
        supervisorLogin(t.app, "Responsable01", { deviceId: OTHER_DEVICE }),
      );
      expect(
        (await changePassword(supervisorToken, "Responsable01", SUPERVISOR_NEW)).statusCode,
      ).toBe(204);

      expect((await getSession(t.app, supervisorToken)).statusCode).toBe(200);
      expect(json(await getSession(t.app, other))["code"]).toBe("SESSION_REVOKED");
      expect((await supervisorLogin(t.app, "Responsable01")).statusCode).toBe(401);
      expect((await supervisorLogin(t.app, SUPERVISOR_NEW)).statusCode).toBe(200);
    });

    it("needs the current password and a policy-compliant new one", async () => {
      const wrong = await changePassword(supervisorToken, "nope", SUPERVISOR_NEW);
      expect([wrong.statusCode, json(wrong)["code"]]).toEqual([400, "CURRENT_PASSWORD_WRONG"]);
      const weak = await changePassword(supervisorToken, "Responsable01", "short1");
      expect([weak.statusCode, json(weak)["code"]]).toEqual([400, "PASSWORD_POLICY"]);
      const same = await changePassword(supervisorToken, "Responsable01", "Responsable01");
      expect([same.statusCode, json(same)["code"]]).toEqual([400, "PASSWORD_UNCHANGED"]);
      expect((await supervisorLogin(t.app, "Responsable01")).statusCode).toBe(200);
    });

    it("does not touch the guards", async () => {
      const guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
      await changePassword(supervisorToken, "Responsable01", SUPERVISOR_NEW);
      expect((await getSession(t.app, guard)).statusCode).toBe(200);
      await changePassword(supervisorToken, SUPERVISOR_NEW, "Responsable01");
    });
  });
});
