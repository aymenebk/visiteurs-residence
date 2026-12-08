import { ReviewItem, ReviewItemList } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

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
import { getAs, postAs } from "../helpers/monitoring.js";
import { entryData, postEntry } from "../helpers/visits.js";

// 003:T014 — « À vérifier » (spec 003 US5, research D-5).
describe.skipIf(!hasTestDatabase)("review items", () => {
  let t: TestApp;
  let supervisor: string;
  let guard: string;
  let plateCounter = 0;
  const list = async (query = "") =>
    ReviewItemList.parse((await getAs(t.app, `/v1/review-items${query}`, supervisor)).json());
  const resolve = (id: string, body: unknown = {}) =>
    postAs(t.app, `/v1/review-items/${id}/resolve`, supervisor, body);
  /** One statement, so every row gets the same created_at: the cursor must tie-break on id. */
  const flagNonstandardPlates = async (count: number) => {
    const start = plateCounter + 1;
    plateCounter += count;
    await t.handle.db.execute(sql`
      INSERT INTO vehicles (plate, plate_nonstandard)
      SELECT 'ZZ' || n, true FROM generate_series(${start}::int, ${plateCounter}::int) AS n`);
  };

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    plateCounter = 0;
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`TRUNCATE review_items, quarantined_items, idempotency_records,
      calls, exit_without_entry_events, visits, photos, vehicles CASCADE`);
    supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  it("lists what guards flag, with a reference to the visit", async () => {
    const entry = json(await postEntry(t.app, guard, entryData({ withoutPhoto: true })));

    const { items, nextCursor } = await list();
    expect(nextCursor).toBeNull();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: "visit_without_photo",
      resolvedAt: null,
      note: null,
      ref: { visitId: entry["id"], vehicleId: null, eventId: null, quarantineId: null },
    });
  });

  it("lists open items by default, newest first, and resolved ones on request", async () => {
    await flagNonstandardPlates(1);
    await flagNonstandardPlates(1);
    await flagNonstandardPlates(1);
    const open = (await list()).items;
    expect(open).toHaveLength(3);
    await resolve(open[1]!.id);

    expect((await list()).items.map((i) => i.id)).toEqual([open[0]!.id, open[2]!.id]);
    expect((await list("?status=open")).items).toHaveLength(2);
    const resolved = (await list("?status=resolved")).items;
    expect(resolved.map((i) => i.id)).toEqual([open[1]!.id]);
  });

  it("pages with an opaque cursor: every item once, even when items arrive meanwhile", async () => {
    await flagNonstandardPlates(120);
    const first = await list();
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).toEqual(expect.any(String));

    await flagNonstandardPlates(1); // newer than everything served: belongs to a refresh, not to the next page
    const seen = new Set(first.items.map((i) => i.id));
    let cursor = first.nextCursor;
    let pages = 1;
    while (cursor) {
      const page = await list(`?cursor=${cursor}`);
      for (const item of page.items) {
        expect(seen.has(item.id)).toBe(false);
        seen.add(item.id);
      }
      cursor = page.nextCursor;
      pages++;
    }
    expect(pages).toBe(3);
    expect(seen.size).toBe(120);
  });

  it("refuses a cursor it did not issue", async () => {
    const response = await getAs(t.app, "/v1/review-items?cursor=garbage", supervisor);
    expect(response.statusCode).toBe(400);
    expect(json(response)["code"]).toBe("VALIDATION_FAILED");
  });

  it("refuses an unknown status", async () => {
    const response = await getAs(t.app, "/v1/review-items?status=all", supervisor);
    expect(response.statusCode).toBe(400);
  });

  describe("resolve", () => {
    const firstItem = async () => (await list()).items[0]!;

    it("marks the item resolved, with the note", async () => {
      await flagNonstandardPlates(1);
      const item = await firstItem();

      const response = await resolve(item.id, { note: "Visiteur connu du gardien" });
      expect(response.statusCode).toBe(200);
      const resolved = ReviewItem.parse(response.json());
      expect(resolved).toMatchObject({ id: item.id, note: "Visiteur connu du gardien" });
      expect(resolved.resolvedAt).toEqual(expect.any(String));
    });

    it("accepts no note, or a null one", async () => {
      await flagNonstandardPlates(2);
      const [a, b] = (await list()).items;
      expect(ReviewItem.parse((await resolve(a!.id)).json()).note).toBeNull();
      expect(ReviewItem.parse((await resolve(b!.id, { note: null })).json()).note).toBeNull();
    });

    it("is idempotent: a second call returns the first resolution and is logged once", async () => {
      await flagNonstandardPlates(1);
      const item = await firstItem();
      const first = ReviewItem.parse((await resolve(item.id, { note: "premier" })).json());
      const second = ReviewItem.parse((await resolve(item.id, { note: "second" })).json());
      expect(second).toEqual(first);

      const audit = await t.handle.db.execute(sql`
        SELECT details FROM audit_log WHERE action = 'review.resolved'`);
      expect(audit.rows).toHaveLength(1);
      expect(audit.rows[0]!["details"]).toEqual({ itemId: item.id, type: "nonstandard_plate" });
    });

    it("keeps the plate out of the audit entry", async () => {
      await flagNonstandardPlates(1);
      await resolve((await firstItem()).id, { note: "ok" });
      const audit = await t.handle.db.execute(sql`
        SELECT details::text AS text FROM audit_log WHERE action = 'review.resolved'`);
      expect(audit.rows[0]!["text"]).not.toContain("ZZ1");
    });

    it("answers 404 for an unknown item, 400 for a malformed id or a note over 500 characters", async () => {
      const unknown = await resolve("6f0c1f8e-3b7a-4c55-9d2e-0a1b2c3d4e5f");
      expect(unknown.statusCode).toBe(404);
      expect(json(unknown)["code"]).toBe("REVIEW_ITEM_NOT_FOUND");

      expect((await resolve("not-a-uuid")).statusCode).toBe(400);

      await flagNonstandardPlates(1);
      const item = await firstItem();
      expect((await resolve(item.id, { note: "x".repeat(501) })).statusCode).toBe(400);
      expect((await resolve(item.id, { note: "x".repeat(500) })).statusCode).toBe(200);
    });
  });

  it("is for the Responsable only: a guard gets 403, no token gets 401", async () => {
    await flagNonstandardPlates(1);
    const id = (await list()).items[0]!.id;
    expect((await getAs(t.app, "/v1/review-items", guard)).statusCode).toBe(403);
    expect((await postAs(t.app, `/v1/review-items/${id}/resolve`, guard)).statusCode).toBe(403);
    expect((await t.app.inject({ method: "GET", url: "/v1/review-items" })).statusCode).toBe(401);
  });
});
