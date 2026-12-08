import { BASE_PATH, permissions, routeKey, type RouteRole } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { registerRbac } from "../../src/rbac/rbac.js";
import {
  guardLogin,
  json,
  openTestApp,
  supervisorLogin,
  testConfig,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";

// 001:T029 — generated role check (research R-8, spec 001 FR-014, SC-002, CDC §9 criterion 7).
// Every API route registered in the backend is called with every role it does not allow: anonymous
// gets 401, a signed-in role gets 403 FORBIDDEN_ROLE, and no data changes. New routes of later
// features are covered automatically. `signed-url` routes (003 photos) accept no bearer token at
// all: whoever calls them, and with whatever token, 403 SIGNATURE_INVALID until the URL is signed.
describe.skipIf(!hasTestDatabase)("role check (deny by default)", () => {
  let t: TestApp;
  const tokens: Partial<Record<RouteRole, string>> = {};

  beforeAll(async () => {
    t = await openTestApp();
    tokens.guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    tokens.supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
  });
  afterAll(async () => {
    await t.close();
  });

  it("registers only routes that have a row in the contract permission table", () => {
    expect(t.app.apiRoutes.length).toBeGreaterThan(0);
    for (const key of t.app.apiRoutes) expect(permissions[key], key).toBeDefined();
  });

  it("refuses to start with a route missing from the permission table", async () => {
    const app = Fastify();
    registerRbac(app, { db: t.handle.db, config: testConfig });
    expect(() => app.get(`${BASE_PATH}/not-in-the-contract`, () => "x")).toThrow(
      /permission table/,
    );
    await app.close();
  });

  const counts = async () => {
    const result = await t.handle.db.execute(sql`
      SELECT (SELECT count(*) FROM guards) AS guards, (SELECT count(*) FROM supervisor) AS supervisor,
             (SELECT count(*) FROM sessions WHERE ended_at IS NULL) AS open_sessions`);
    return result.rows[0];
  };

  it("answers 401 / 403 FORBIDDEN_ROLE to every role a route does not allow, without changing data", async () => {
    let checked = 0;
    for (const key of t.app.apiRoutes) {
      const [method, path] = key.split(" ") as [string, string];
      const allowed = permissions[routeKey(method, path)]!;
      if (allowed.includes("anonymous")) continue;
      for (const role of ["anonymous", "guard", "supervisor"] as const) {
        if (allowed.includes(role)) continue;
        const before = await counts();
        const token = tokens[role as "guard" | "supervisor"];
        const response = await t.app.inject({
          method: method as "GET" | "POST",
          url: `${BASE_PATH}${path}`,
          headers: token ? { authorization: `Bearer ${token}` } : {},
          ...(method !== "GET" && { payload: {} }),
        });
        const expected = allowed.includes("signed-url")
          ? [403, "SIGNATURE_INVALID"]
          : role === "anonymous"
            ? [401, "UNAUTHENTICATED"]
            : [403, "FORBIDDEN_ROLE"];
        expect([response.statusCode, json(response)["code"]], `${role} → ${key}`).toEqual(expected);
        expect(await counts(), `${role} → ${key} changed data`).toEqual(before);
        checked++;
      }
    }
    // 001's protected routes allow both roles, so only anonymous calls are refused today; feature
    // 002+ routes (guard-only, supervisor-only) add guard/supervisor cases here automatically.
    expect(checked).toBeGreaterThanOrEqual(2);
  });
});
