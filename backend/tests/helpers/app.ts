import { sql } from "drizzle-orm";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";

import { buildApp } from "../../src/app.js";
import type { Config } from "../../src/config.js";
import type { DbHandle } from "../../src/db/client.js";
import { seed, seedLoginAttempts } from "../../src/db/seed.js";
import { openTestDb, resetTestDb, testDatabaseUrl } from "./db.js";

export const testConfig: Config = {
  databaseUrl: testDatabaseUrl ?? "",
  port: 0,
  logLevel: "silent",
  trustProxy: false,
  guardSessionTtlSeconds: 12 * 3600,
  supervisorIdleTimeoutSeconds: 15 * 60,
  supervisorSessionTtlSeconds: 12 * 3600,
  guardLockoutThreshold: 5,
  guardLockoutSeconds: 15 * 60,
  photoDir: "./data/test-photos",
  exportDir: "./data/test-exports",
  typstBin: process.env["TYPST_BIN"] ?? "typst",
  residenceTimezone: "Africa/Algiers",
  photoSigningSecret: "test-photo-signing-secret-32-chars-minimum!",
  offlineClockDriftSeconds: 5 * 60,
  offlineAttributionDays: 30,
  testSupport: false,
};

export interface TestApp {
  app: FastifyInstance;
  handle: DbHandle;
  close: () => Promise<void>;
}

/** Migrated and seeded test database + an app instance (no network: use app.inject). */
export async function openTestApp(): Promise<TestApp> {
  const handle = await openTestDb();
  await resetTestDb(handle);
  await seed(handle.db);
  const app = await buildApp({ db: handle.db, config: testConfig });
  return {
    app,
    handle,
    close: async () => {
      await app.close();
      await handle.close();
    },
  };
}

/** Between tests: clear sessions, counters and audit rows; restore the seeded counters (fast). */
export async function resetAuthState(handle: DbHandle): Promise<void> {
  await handle.db.execute(sql`
    SET session_replication_role = replica;
    TRUNCATE sessions, guard_login_attempts, supervisor_login_throttle, audit_log RESTART IDENTITY;
    SET session_replication_role = DEFAULT;
  `);
  await seedLoginAttempts(handle.db);
}

export const DEVICE = "4f6c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";
export const OTHER_DEVICE = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";

export function json(response: LightMyRequestResponse): Record<string, unknown> {
  return response.json<Record<string, unknown>>();
}

export function guardLogin(
  app: FastifyInstance,
  identifier: string,
  password: string,
  deviceId = DEVICE,
) {
  return app.inject({
    method: "POST",
    url: "/v1/auth/guard/login",
    payload: { identifier, password, deviceId },
  });
}

export function supervisorLogin(
  app: FastifyInstance,
  password: string,
  options: { deviceId?: string; ip?: string } = {},
) {
  return app.inject({
    method: "POST",
    url: "/v1/auth/supervisor/login",
    payload: { password, deviceId: options.deviceId ?? DEVICE },
    remoteAddress: options.ip ?? "127.0.0.1",
  });
}

export async function tokenOf(response: Promise<LightMyRequestResponse>): Promise<string> {
  const body = json(await response);
  if (typeof body["token"] !== "string") throw new Error(`login failed: ${JSON.stringify(body)}`);
  return body["token"];
}

export function getSession(app: FastifyInstance, token?: string, userInteraction = false) {
  return app.inject({
    method: "GET",
    url: "/v1/auth/session",
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(userInteraction && { "x-user-interaction": "1" }),
    },
  });
}
