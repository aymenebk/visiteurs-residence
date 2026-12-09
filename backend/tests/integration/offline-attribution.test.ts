import { Quarantined, Visit } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { guards, quarantinedItems, sessions } from "../../src/db/schema.js";
import {
  guardLogin,
  OTHER_DEVICE,
  openTestApp,
  resetAuthState,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { entryData, exitData, postEntry, postExit } from "../helpers/visits.js";

// 005:T005 — attribution of an offline item to the guard who made it (FR-014, research D-5):
// active, and an online session on the same device within OFFLINE_ATTRIBUTION_DAYS (30).
describe.skipIf(!hasTestDatabase)("offline attribution (madeByGuardId)", () => {
  let t: TestApp;
  let token: string; // g01 on DEVICE: the guard who sends the queue
  let g01: string;
  let g02: string;

  const guardId = async (identifier: string) =>
    (await t.handle.db.select().from(guards).where(eq(guards.identifier, identifier)))[0]!.id;
  const offlineEntry = (madeByGuardId: string, over: Record<string, unknown> = {}) =>
    entryData({ capturedOffline: true, withoutPhoto: true, madeByGuardId, ...over });
  const quarantined = async (id: string) =>
    (await t.handle.db.select().from(quarantinedItems).where(eq(quarantinedItems.id, id)))[0]!;

  beforeAll(async () => {
    t = await openTestApp();
    g01 = await guardId("g01");
    g02 = await guardId("g02");
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`TRUNCATE review_items, quarantined_items, idempotency_records,
      calls, exit_without_entry_events, visits, photos, vehicles CASCADE`);
    await t.handle.db.update(guards).set({ active: true, deactivatedAt: null });
    token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  it("attributes the item to its author when the author signed in online on this phone", async () => {
    await tokenOf(guardLogin(t.app, "g02", "Gardien02"));
    const response = await postEntry(t.app, token, offlineEntry(g02));
    expect(response.statusCode).toBe(201);
    expect(Visit.parse(response.json()).entry.guard).toMatchObject({ id: g02, identifier: "g02" });
  });

  it("counts a session that has ended since (signed out, expired)", async () => {
    await tokenOf(guardLogin(t.app, "g02", "Gardien02"));
    await t.handle.db
      .update(sessions)
      .set({ endedAt: sql`now()`, endReason: "logout" })
      .where(eq(sessions.guardId, g02));
    expect((await postEntry(t.app, token, offlineEntry(g02))).statusCode).toBe(201);
  });

  it("needs no other session when the author is the guard who sends it", async () => {
    const response = await postEntry(t.app, token, offlineEntry(g01));
    expect(response.statusCode).toBe(201);
  });

  it("quarantines ATTRIBUTION_REJECTED when the author only signed in on another phone", async () => {
    await tokenOf(guardLogin(t.app, "g02", "Gardien02", OTHER_DEVICE));
    const response = await postEntry(t.app, token, offlineEntry(g02));
    expect(response.statusCode).toBe(202);
    const body = Quarantined.parse(response.json());
    expect(body.reason).toBe("ATTRIBUTION_REJECTED");
    // The claimed author is known: kept for the Responsable, never replaced by the sender.
    expect(await quarantined(body.quarantineId)).toMatchObject({
      madeByGuardId: g02,
      submittedByGuardId: g01,
    });
  });

  it("quarantines ATTRIBUTION_REJECTED when the author's last session here is over 30 days old", async () => {
    await tokenOf(guardLogin(t.app, "g02", "Gardien02"));
    await t.handle.db
      .update(sessions)
      .set({ createdAt: sql`now() - interval '31 days'` })
      .where(eq(sessions.guardId, g02));
    const response = await postEntry(t.app, token, offlineEntry(g02));
    expect([response.statusCode, Quarantined.parse(response.json()).reason]).toEqual([
      202,
      "ATTRIBUTION_REJECTED",
    ]);
  });

  it("accepts a session 29 days old", async () => {
    await tokenOf(guardLogin(t.app, "g02", "Gardien02"));
    await t.handle.db
      .update(sessions)
      .set({ createdAt: sql`now() - interval '29 days'` })
      .where(eq(sessions.guardId, g02));
    expect((await postEntry(t.app, token, offlineEntry(g02))).statusCode).toBe(201);
  });

  it("quarantines ATTRIBUTION_REJECTED with madeBy null when the author is unknown", async () => {
    const response = await postEntry(t.app, token, offlineEntry(randomUUID()));
    const body = Quarantined.parse(response.json());
    expect([response.statusCode, body.reason]).toEqual([202, "ATTRIBUTION_REJECTED"]);
    expect((await quarantined(body.quarantineId)).madeByGuardId).toBeNull();
  });

  it("quarantines GUARD_INACTIVE when the author was deactivated", async () => {
    await tokenOf(guardLogin(t.app, "g02", "Gardien02"));
    await t.handle.db
      .update(guards)
      .set({ active: false, deactivatedAt: new Date() })
      .where(eq(guards.id, g02));
    const response = await postEntry(t.app, token, offlineEntry(g02));
    const body = Quarantined.parse(response.json());
    expect([response.statusCode, body.reason]).toEqual([202, "GUARD_INACTIVE"]);
    expect((await quarantined(body.quarantineId)).madeByGuardId).toBe(g02);
  });

  it("applies the same check to an exit", async () => {
    await postEntry(t.app, token, entryData({ withoutPhoto: true }));
    const response = await postExit(
      t.app,
      token,
      exitData({ capturedOffline: true, withoutPhoto: true, madeByGuardId: randomUUID() }),
    );
    expect([response.statusCode, Quarantined.parse(response.json()).reason]).toEqual([
      202,
      "ATTRIBUTION_REJECTED",
    ]);
  });

  it("still refuses another author online (422, rules-and-errors D-7)", async () => {
    await tokenOf(guardLogin(t.app, "g02", "Gardien02"));
    const response = await postEntry(
      t.app,
      token,
      entryData({ withoutPhoto: true, madeByGuardId: g02 }),
    );
    expect([response.statusCode, response.json<{ code: string }>().code]).toEqual([
      422,
      "ATTRIBUTION_REJECTED",
    ]);
  });
});
