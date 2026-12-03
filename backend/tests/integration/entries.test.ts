import { Quarantined, Visit } from "@visiteurs/contract";
import { eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  auditLog,
  guards,
  photos,
  quarantinedItems,
  vehicles,
  visits,
} from "../../src/db/schema.js";
import { LocalDiskPhotoStore } from "../../src/photos/photo-store.js";
import {
  guardLogin,
  json,
  openTestApp,
  resetAuthState,
  testConfig,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { entryData, JPEG, postEntry } from "../helpers/visits.js";

// 002:T012 — entry rules of contracts/rules-and-errors.md (spec 002 US1, US3, US4; FR-001…FR-012,
// FR-024; SC-005; decisions Q1–Q3 and 2026-12-03).
describe.skipIf(!hasTestDatabase)("POST /v1/visits/entries", () => {
  let t: TestApp;
  let token: string;
  const store = new LocalDiskPhotoStore(testConfig.photoDir);
  const openVisits = () => t.handle.db.select().from(visits).where(isNull(visits.exitedAt));
  const clearVisits = () =>
    t.handle.db.execute(sql`TRUNCATE quarantined_items, idempotency_records, calls,
      exit_without_entry_events, visits, photos, vehicles CASCADE`);

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await clearVisits();
    token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  it("opens a visit for a new vehicle, with the photo and the server time (US1, FR-009)", async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    const response = await postEntry(t.app, token, entryData({ capturedAt: yesterday }), JPEG);
    expect(response.statusCode).toBe(201);
    const visit = Visit.parse(response.json());
    expect(visit).toMatchObject({
      plate: "1234567.123.16",
      plateNonStandard: false,
      bloc: 5,
      apartment: 12,
    });
    expect(visit.entry).toMatchObject({ offline: false, withoutPhoto: false, hasPhoto: true });
    expect(visit.entry.guard.identifier).toBe("g01");
    expect(visit.exit).toBeNull();
    expect(Date.now() - Date.parse(visit.entry.at)).toBeLessThan(60_000); // server time, not capturedAt

    const [row] = await t.handle.db.select().from(visits);
    expect((await store.get(row!.entryPhotoId!))?.equals(JPEG)).toBe(true);
    expect(await t.handle.db.select().from(photos)).toHaveLength(1);
  });

  it("normalizes the plate and reuses the vehicle of a known plate (FR-011)", async () => {
    await postEntry(t.app, token, entryData({ withoutPhoto: true }));
    await t.handle.db.update(visits).set({
      exitedAt: sql`now()`,
      exitGuardId: sql`entry_guard_id`,
      exitCapturedAt: sql`now()`,
      exitSentAt: sql`now()`,
      exitOffline: false,
      exitWithoutPhoto: true,
    });
    const second = await postEntry(
      t.app,
      token,
      entryData({ plate: "1234567 123 16", withoutPhoto: true }),
    );
    expect(second.statusCode).toBe(201);
    expect(Visit.parse(second.json()).plate).toBe("1234567.123.16");
    expect(await t.handle.db.select().from(vehicles)).toHaveLength(1);
  });

  it("records an entry « sans photo » (spec 002 Q1)", async () => {
    const response = await postEntry(t.app, token, entryData({ withoutPhoto: true }));
    expect(response.statusCode).toBe(201);
    expect(Visit.parse(response.json()).entry).toMatchObject({
      withoutPhoto: true,
      hasPhoto: false,
    });
  });

  it.each([
    ["no photo and withoutPhoto false", entryData(), undefined, 400, "PHOTO_REQUIRED"],
    [
      "a photo and withoutPhoto true (decision 3)",
      entryData({ withoutPhoto: true }),
      JPEG,
      400,
      "VALIDATION_FAILED",
    ],
    [
      "a PNG instead of a JPEG",
      entryData(),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
      400,
      "PHOTO_INVALID",
    ],
    [
      "a photo over 2 MB",
      entryData(),
      Buffer.concat([JPEG, Buffer.alloc(2 * 1024 * 1024)]),
      400,
      "PHOTO_INVALID",
    ],
    ["Bloc 12", entryData({ bloc: 12, withoutPhoto: true }), undefined, 400, "VALIDATION_FAILED"],
    [
      "a plate of spaces (OPEN-8)",
      entryData({ plate: "   ", withoutPhoto: true }),
      undefined,
      400,
      "VALIDATION_FAILED",
    ],
    [
      "a non-standard plate not confirmed",
      entryData({ plate: "AB-123-CD", withoutPhoto: true }),
      undefined,
      422,
      "PLATE_NONSTANDARD_UNCONFIRMED",
    ],
  ])("refuses %s", async (_label, data, photo, status, code) => {
    const response = await postEntry(t.app, token, data, photo);
    expect([response.statusCode, json(response)["code"]]).toEqual([status, code]);
    expect(await t.handle.db.select().from(visits)).toHaveLength(0);
  });

  it("names the photo field when a photo comes with withoutPhoto true", async () => {
    const response = await postEntry(t.app, token, entryData({ withoutPhoto: true }), JPEG);
    expect(json(response)["fields"]).toEqual([expect.objectContaining({ path: "photo" })]);
  });

  it("refuses a request without the data part", async () => {
    const response = await postEntry(t.app, token, undefined, JPEG);
    expect([response.statusCode, json(response)["code"]]).toEqual([400, "VALIDATION_FAILED"]);
  });

  it("accepts a confirmed non-standard plate and flags it (Q3)", async () => {
    const response = await postEntry(
      t.app,
      token,
      entryData({ plate: "ab 123 cd", plateNonStandardConfirmed: true, withoutPhoto: true }),
    );
    expect(response.statusCode).toBe(201);
    expect(Visit.parse(response.json())).toMatchObject({
      plate: "AB.123.CD",
      plateNonStandard: true,
    });
  });

  it("refuses a second open visit with 409 VISIT_ALREADY_OPEN and the open visit (US4)", async () => {
    const first = Visit.parse(
      (await postEntry(t.app, token, entryData({ withoutPhoto: true }))).json(),
    );
    const second = await postEntry(t.app, token, entryData({ withoutPhoto: true }));
    expect(second.statusCode).toBe(409);
    expect(json(second)["code"]).toBe("VISIT_ALREADY_OPEN");
    expect(Visit.parse(json(second)["openVisit"]).id).toBe(first.id);
    expect(await openVisits()).toHaveLength(1);
  });

  it("closes the old visit on re-entry when the guard accepts (US4 scenario 2, 4)", async () => {
    const first = Visit.parse(
      (await postEntry(t.app, token, entryData({ withoutPhoto: true }))).json(),
    );
    const response = await postEntry(
      t.app,
      token,
      entryData({ withoutPhoto: true, closePreviousOpenVisit: true }),
    );
    expect(response.statusCode).toBe(201);
    const [old] = await t.handle.db.select().from(visits).where(eq(visits.id, first.id));
    expect(old).toMatchObject({
      closedOnReentry: true,
      exitWithoutPhoto: false,
      exitPhotoId: null,
    });
    expect(old?.exitedAt).not.toBeNull();
    expect(await openVisits()).toHaveLength(1);
  });

  it("opens only one visit when two guards register the same plate together (SC-005)", async () => {
    const other = await tokenOf(guardLogin(t.app, "g02", "Gardien02"));
    const responses = await Promise.all([
      postEntry(t.app, token, entryData({ withoutPhoto: true })),
      postEntry(t.app, other, entryData({ withoutPhoto: true })),
    ]);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await openVisits()).toHaveLength(1);
  });

  it("replays the first answer for a retry with the same key: 201 then 200 (decision 2)", async () => {
    const data = entryData();
    const first = await postEntry(t.app, token, data, JPEG);
    const retry = await postEntry(t.app, token, data, JPEG);
    expect([first.statusCode, retry.statusCode]).toEqual([201, 200]);
    expect(retry.json()).toEqual(first.json());
    expect(await t.handle.db.select().from(visits)).toHaveLength(1);
    expect(await t.handle.db.select().from(photos)).toHaveLength(1);
  });

  it("refuses the same key with different data: 422 IDEMPOTENCY_KEY_REUSED", async () => {
    const data = entryData({ withoutPhoto: true });
    await postEntry(t.app, token, data);
    const response = await postEntry(t.app, token, { ...data, apartment: 13 });
    expect([response.statusCode, json(response)["code"]]).toEqual([422, "IDEMPOTENCY_KEY_REUSED"]);
  });

  it("accepts madeByGuardId equal to the session guard, refuses another one online", async () => {
    const [g01] = await t.handle.db.select().from(guards).where(eq(guards.identifier, "g01"));
    const [g02] = await t.handle.db.select().from(guards).where(eq(guards.identifier, "g02"));
    const self = await postEntry(
      t.app,
      token,
      entryData({ withoutPhoto: true, madeByGuardId: g01!.id }),
    );
    expect(self.statusCode).toBe(201);
    const other = await postEntry(
      t.app,
      token,
      entryData({ plate: "7654321.456.16", withoutPhoto: true, madeByGuardId: g02!.id }),
    );
    expect([other.statusCode, json(other)["code"]]).toEqual([422, "ATTRIBUTION_REJECTED"]);
  });

  it("uses the capture time for an offline item, flagged « hors ligne » (FR-024)", async () => {
    const capturedAt = new Date(Date.now() - 3 * 3600_000).toISOString();
    const response = await postEntry(
      t.app,
      token,
      entryData({ capturedOffline: true, capturedAt, withoutPhoto: true }),
    );
    expect(response.statusCode).toBe(201);
    const visit = Visit.parse(response.json());
    expect(Date.parse(visit.entry.at)).toBe(Date.parse(capturedAt));
    expect(visit.entry.offline).toBe(true);
  });

  it("quarantines an offline item that breaks a rule instead of refusing it (202)", async () => {
    await postEntry(t.app, token, entryData({ withoutPhoto: true }));
    const response = await postEntry(
      t.app,
      token,
      entryData({ capturedOffline: true, withoutPhoto: true }),
    );
    expect(response.statusCode).toBe(202);
    expect(Quarantined.parse(response.json())).toMatchObject({ reason: "VISIT_ALREADY_OPEN" });
    expect(await t.handle.db.select().from(quarantinedItems)).toHaveLength(1);
    expect(await openVisits()).toHaveLength(1);
  });

  it("replays a quarantined item with the exact same body, same quarantineId (decision 2)", async () => {
    await postEntry(t.app, token, entryData({ withoutPhoto: true }));
    const item = entryData({ capturedOffline: true, withoutPhoto: true });
    const first = await postEntry(t.app, token, item);
    const retry = await postEntry(t.app, token, item);
    expect([first.statusCode, retry.statusCode]).toEqual([202, 202]);
    expect(retry.json()).toEqual(first.json());
    expect(await t.handle.db.select().from(quarantinedItems)).toHaveLength(1);
  });

  it("audits the entry without the plate (research 002 D-5)", async () => {
    await postEntry(t.app, token, entryData({ withoutPhoto: true }));
    const rows = await t.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "visit.entry"));
    expect(rows).toHaveLength(1);
    const text = JSON.stringify(rows, (_k, v: unknown) =>
      typeof v === "bigint" ? v.toString() : v,
    );
    expect(text).not.toContain("1234567");
  });
});
