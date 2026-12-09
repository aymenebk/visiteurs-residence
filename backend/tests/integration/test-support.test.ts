import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import {
  guardLogin,
  openTestApp,
  resetAuthState,
  testConfig,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { entryData, postEntry } from "../helpers/visits.js";

// 005:T014 — soak-test counters per idempotency key, only with TEST_SUPPORT=true.
describe("TEST_SUPPORT configuration", () => {
  const env = { DATABASE_URL: "postgres://x", RESIDENCE_TIMEZONE: "Africa/Algiers" };

  it("is off by default", () => {
    expect(loadConfig(env).testSupport).toBe(false);
  });

  it("refuses to start with TEST_SUPPORT=true in production", () => {
    expect(() => loadConfig({ ...env, TEST_SUPPORT: "true", NODE_ENV: "production" })).toThrow(
      /TEST_SUPPORT/,
    );
    expect(loadConfig({ ...env, TEST_SUPPORT: "true" }).testSupport).toBe(true);
  });
});

describe.skipIf(!hasTestDatabase)("GET /v1/__test/sync-counters", () => {
  let t: TestApp;
  let app: FastifyInstance; // the same database, with TEST_SUPPORT on
  let token: string;

  const counters = async (keys?: string[]) =>
    (
      await app.inject({
        method: "GET",
        url: `/v1/__test/sync-counters${keys ? `?keys=${keys.join(",")}` : ""}`,
      })
    ).json<{
      items: { key: string; received: number; applied: number }[];
      duplicates: string[];
      missing: string[];
    }>();

  beforeAll(async () => {
    t = await openTestApp();
    app = await buildApp({ db: t.handle.db, config: { ...testConfig, testSupport: true } });
  });
  afterAll(async () => {
    await app.close();
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`TRUNCATE review_items, quarantined_items, idempotency_records,
      calls, exit_without_entry_events, visits, photos, vehicles CASCADE`);
    await app.inject({ method: "POST", url: "/v1/__test/sync-counters/reset" });
    token = await tokenOf(guardLogin(app, "g01", "Gardien01"));
  });

  it("counts every send of a key and records it once", async () => {
    const data = entryData({ capturedOffline: true, withoutPhoto: true });
    for (let i = 0; i < 3; i++) await postEntry(app, token, data);
    const key = data["idempotencyKey"] as string;
    expect(await counters([key])).toEqual({
      items: [{ key, received: 3, applied: 1 }],
      duplicates: [],
      missing: [],
    });
  });

  it("reports a key that never reached the server as missing", async () => {
    const key = "00000000-0000-4000-8000-000000000000";
    expect(await counters([key])).toMatchObject({
      items: [{ key, received: 0, applied: 0 }],
      missing: [key],
    });
  });

  it("lists every key seen since the reset when no key is given", async () => {
    await postEntry(app, token, entryData({ capturedOffline: true, withoutPhoto: true }));
    await postEntry(
      app,
      token,
      entryData({ capturedOffline: true, withoutPhoto: true, plate: "7654321.456.16" }),
    );
    expect((await counters()).items).toHaveLength(2);
  });

  it("does not exist without TEST_SUPPORT", async () => {
    const response = await t.app.inject({ method: "GET", url: "/v1/__test/sync-counters" });
    expect(response.statusCode).toBe(404);
  });
});
