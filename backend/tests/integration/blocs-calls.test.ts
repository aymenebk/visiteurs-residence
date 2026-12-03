import { randomUUID } from "node:crypto";

import { BlocList } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { blocs, calls } from "../../src/db/schema.js";
import {
  guardLogin,
  json,
  openTestApp,
  resetAuthState,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { postJson } from "../helpers/visits.js";

// 002:T017 — Blocs (read, always fresh) and calls to a representative (spec 002 US6; FR-018, FR-019).
describe.skipIf(!hasTestDatabase)("Blocs and calls", () => {
  let t: TestApp;
  let token: string;
  const now = () => new Date().toISOString();
  const call = (overrides: Record<string, unknown> = {}) => ({
    idempotencyKey: randomUUID(),
    capturedAt: now(),
    capturedOffline: false,
    sentAt: now(),
    bloc: 5,
    ...overrides,
  });

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`TRUNCATE calls, idempotency_records CASCADE;
      UPDATE blocs SET representative_name = NULL, representative_phone = NULL`);
    token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  it("lists Blocs 01–11, never cached, with a changed number visible at once (FR-018, §9-6)", async () => {
    const get = () =>
      t.app.inject({
        method: "GET",
        url: "/v1/blocs",
        headers: { authorization: `Bearer ${token}` },
      });
    const first = await get();
    expect(first.headers["cache-control"]).toBe("no-store");
    const list = BlocList.parse(first.json());
    expect(list.map((b) => b.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(list[0]).toEqual({ number: 1, representativeName: null, representativePhone: null });

    await t.handle.db
      .update(blocs)
      .set({ representativeName: "M. Benali", representativePhone: "0555123456" })
      .where(eq(blocs.number, 5));
    expect(BlocList.parse((await get()).json())[4]).toMatchObject({
      representativePhone: "0555123456",
    });
  });

  it("records a call: 201, and 200 for a retry with the same key (decision 2)", async () => {
    const body = call({ reason: "Véhicule mal garé" });
    const first = await postJson(t.app, "/v1/calls", token, body);
    const retry = await postJson(t.app, "/v1/calls", token, body);
    expect([first.statusCode, retry.statusCode]).toEqual([201, 200]);
    const rows = await t.handle.db.select().from(calls);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ bloc: 5, reason: "Véhicule mal garé", offline: false });
  });

  it("keeps the capture time of a call made offline", async () => {
    const capturedAt = new Date(Date.now() - 7200_000).toISOString();
    await postJson(t.app, "/v1/calls", token, call({ capturedOffline: true, capturedAt }));
    const [row] = await t.handle.db.select().from(calls);
    expect(row?.occurredAt.toISOString()).toBe(new Date(capturedAt).toISOString());
    expect(row?.offline).toBe(true);
  });

  it.each([
    ["a reason over 200 characters", { reason: "x".repeat(201) }],
    ["Bloc 12", { bloc: 12 }],
    ["an unknown vehicle", { vehicleId: randomUUID() }],
  ])("refuses %s with 400 VALIDATION_FAILED", async (_label, overrides) => {
    const response = await postJson(t.app, "/v1/calls", token, call(overrides));
    expect([response.statusCode, json(response)["code"]]).toEqual([400, "VALIDATION_FAILED"]);
  });
});
