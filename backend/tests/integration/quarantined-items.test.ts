import { Quarantined, QuarantinedItemDetail } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { guards, reviewItems } from "../../src/db/schema.js";
import {
  guardLogin,
  json,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { entryData, exitData, JPEG, postEntry, postExit } from "../helpers/visits.js";

// 005:T013 — GET /v1/quarantined-items/{id}: the item kept at sync, for the Responsable.
describe.skipIf(!hasTestDatabase)("GET /v1/quarantined-items/{id}", () => {
  let t: TestApp;
  let guardToken: string;
  let supervisorToken: string;
  let g01: string;

  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const get = (id: string, token = supervisorToken) =>
    t.app.inject({
      method: "GET",
      url: `/v1/quarantined-items/${id}`,
      headers: { authorization: `Bearer ${token}` },
    });
  /** An offline exit with no open visit: always quarantined (NO_OPEN_VISIT). */
  async function quarantineExit(over: Record<string, unknown> = {}, photo?: Buffer) {
    const data = exitData({
      capturedOffline: true,
      withoutPhoto: !photo,
      capturedAt: minutesAgo(30),
      ...over,
    });
    const response = await postExit(t.app, guardToken, data, photo);
    expect(response.statusCode).toBe(202);
    return { data, quarantineId: Quarantined.parse(response.json()).quarantineId };
  }

  beforeAll(async () => {
    t = await openTestApp();
    g01 = (await t.handle.db.select().from(guards).where(eq(guards.identifier, "g01")))[0]!.id;
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`TRUNCATE review_items, quarantined_items, idempotency_records,
      calls, exit_without_entry_events, visits, photos, vehicles CASCADE`);
    guardToken = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
    supervisorToken = await tokenOf(supervisorLogin(t.app, "Responsable01"));
  });

  it("gives the original data, reason, guards, times and its review item", async () => {
    const { data, quarantineId } = await quarantineExit();
    const response = await get(quarantineId);
    expect(response.statusCode).toBe(200);
    const item = QuarantinedItemDetail.parse(response.json());
    const [review] = await t.handle.db
      .select()
      .from(reviewItems)
      .where(eq(reviewItems.quarantineId, quarantineId));
    expect(item).toMatchObject({
      id: quarantineId,
      kind: "exit",
      reason: "NO_OPEN_VISIT",
      madeBy: { id: g01, identifier: "g01" },
      submittedBy: { id: g01, identifier: "g01" },
      capturedAt: data["capturedAt"],
      photo: null,
      reviewItemId: review!.id,
    });
    expect(item.payload).toMatchObject({
      idempotencyKey: data["idempotencyKey"],
      plate: data["plate"],
    });
    expect(Math.abs(Date.parse(item.receivedAt) - Date.now())).toBeLessThan(60_000);
    expect(Math.abs(item.clockOffsetSeconds!)).toBeLessThan(60);
  });

  it("links the photo with signed URLs", async () => {
    const { quarantineId } = await quarantineExit({}, JPEG);
    const item = QuarantinedItemDetail.parse((await get(quarantineId)).json());
    expect(item.photo?.thumbUrl).toMatch(/^\/v1\/photos\//);
    expect(item.photo?.fullUrl).toMatch(/^\/v1\/photos\//);
    const full = await t.app.inject({ method: "GET", url: item.photo!.fullUrl });
    expect(full.statusCode).toBe(200);
  });

  it("reports the clock offset of a phone 10 minutes behind at send time", async () => {
    const { quarantineId } = await quarantineExit({ sentAt: minutesAgo(10) });
    const item = QuarantinedItemDetail.parse((await get(quarantineId)).json());
    expect(item.clockOffsetSeconds).toBeGreaterThan(540);
    expect(item.clockOffsetSeconds).toBeLessThan(660);
  });

  it("gives madeBy null when the author named by the phone is unknown", async () => {
    const response = await postEntry(
      t.app,
      guardToken,
      entryData({ capturedOffline: true, withoutPhoto: true, madeByGuardId: randomUUID() }),
    );
    const { quarantineId } = Quarantined.parse(response.json());
    const item = QuarantinedItemDetail.parse((await get(quarantineId)).json());
    expect(item).toMatchObject({
      kind: "entry",
      reason: "ATTRIBUTION_REJECTED",
      madeBy: null,
      submittedBy: { id: g01 },
    });
  });

  it("answers 404 QUARANTINED_ITEM_NOT_FOUND for an unknown id", async () => {
    const response = await get(randomUUID());
    expect([response.statusCode, json(response)["code"]]).toEqual([
      404,
      "QUARANTINED_ITEM_NOT_FOUND",
    ]);
  });

  it("answers 400 for an id that is not a UUID", async () => {
    expect((await get("not-a-uuid")).statusCode).toBe(400);
  });

  it("is refused to a guard (403) and without a session (401)", async () => {
    const { quarantineId } = await quarantineExit();
    expect((await get(quarantineId, guardToken)).statusCode).toBe(403);
    const anonymous = await t.app.inject({
      method: "GET",
      url: `/v1/quarantined-items/${quarantineId}`,
    });
    expect(anonymous.statusCode).toBe(401);
  });
});
