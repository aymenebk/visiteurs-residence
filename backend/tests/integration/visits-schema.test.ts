import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { DbHandle } from "../../src/db/client.js";
import { hasTestDatabase, openTestDb, resetTestDb } from "../helpers/db.js";

// 002:T002 — specs/002-vehicle-entry-exit/data-model.md, enforced by PostgreSQL itself.
describe.skipIf(!hasTestDatabase)("002 schema", () => {
  let handle: DbHandle;
  let guardId: string;
  let vehicleId: string;
  const q = (query: ReturnType<typeof sql>) => handle.db.execute(query);
  const first = async <T>(query: ReturnType<typeof sql>) => (await q(query)).rows[0] as T;

  const openVisit = (overrides: ReturnType<typeof sql> = sql``) => sql`
    INSERT INTO visits (vehicle_id, bloc, apartment, entry_guard_id, entered_at, entry_captured_at,
                        entry_sent_at, entry_offline, entry_without_photo)
    VALUES (${vehicleId}, 5, 12, ${guardId}, now(), now(), now(), false, true) ${overrides}`;

  beforeAll(async () => {
    handle = await openTestDb();
  });
  afterAll(async () => {
    await handle.close();
  });
  beforeEach(async () => {
    await resetTestDb(handle);
    guardId = (
      await first<{ id: string }>(sql`
        INSERT INTO guards (identifier, password_hash, password_changed_at)
        VALUES ('g01', 'h', now()) RETURNING id`)
    ).id;
    vehicleId = (
      await first<{ id: string }>(sql`
        INSERT INTO vehicles (plate, plate_nonstandard) VALUES ('1234567.123.16', false) RETURNING id`)
    ).id;
  });

  it("ships Blocs 01–11 as reference data, with no representative yet", async () => {
    const rows = (await q(sql`SELECT number, representative_phone FROM blocs ORDER BY number`))
      .rows;
    expect(rows.map((r) => (r as { number: number }).number)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(
      rows.every((r) => (r as { representative_phone: unknown }).representative_phone === null),
    ).toBe(true);
    await expect(
      q(sql`INSERT INTO blocs (number, updated_at) VALUES (12, now())`),
    ).rejects.toThrow();
  });

  it("keeps plates unique", async () => {
    await expect(
      q(sql`INSERT INTO vehicles (plate, plate_nonstandard) VALUES ('1234567.123.16', false)`),
    ).rejects.toThrow();
  });

  it("allows at most one open visit per vehicle (visits_one_open_per_vehicle)", async () => {
    await q(openVisit());
    // Drizzle wraps the PostgreSQL error; the unique violation is its cause.
    const error: unknown = await q(openVisit()).then(
      () => undefined,
      (e: unknown) => e,
    );
    const cause = (error as { cause?: { code?: string; constraint?: string } } | undefined)?.cause;
    expect(cause).toMatchObject({ code: "23505", constraint: "visits_one_open_per_vehicle" });
  });

  it("allows a new visit once the previous one is closed", async () => {
    await q(sql`${openVisit()}`);
    await q(sql`
      UPDATE visits SET exited_at = now(), exit_guard_id = ${guardId}, exit_captured_at = now(),
                        exit_sent_at = now(), exit_offline = false, exit_without_photo = true`);
    await q(openVisit());
    const { open } = await first<{ open: string }>(
      sql`SELECT count(*) AS open FROM visits WHERE exited_at IS NULL`,
    );
    expect(Number(open)).toBe(1);
  });

  it("holds under two simultaneous entries for the same vehicle (SC-005)", async () => {
    const results = await Promise.allSettled([q(openVisit()), q(openVisit())]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it.each([
    ["Bloc 12", sql`UPDATE visits SET bloc = 12`],
    ["Apartment 43", sql`UPDATE visits SET apartment = 43`],
    ["Apartment 0", sql`UPDATE visits SET apartment = 0`],
    [
      "exit before entry",
      sql`UPDATE visits SET exited_at = entered_at - interval '1 minute', exit_guard_id = entry_guard_id, exit_captured_at = now(), exit_sent_at = now(), exit_offline = false, exit_without_photo = true`,
    ],
    ["photo and « sans photo » together", sql`UPDATE visits SET entry_without_photo = false`],
    ["exit time without exit guard", sql`UPDATE visits SET exited_at = now()`],
  ])("refuses %s", async (_label, change) => {
    await q(openVisit());
    await expect(q(change)).rejects.toThrow();
  });

  it("limits photos to 2 MB and call reasons to 200 characters", async () => {
    await expect(
      q(
        sql`INSERT INTO photos (id, bytes, sha256, created_at) VALUES (gen_random_uuid(), 2097153, '\\x00', now())`,
      ),
    ).rejects.toThrow();
    await expect(
      q(sql`
        INSERT INTO calls (guard_id, bloc, occurred_at, captured_at, sent_at, offline, reason)
        VALUES (${guardId}, 5, now(), now(), now(), false, ${"x".repeat(201)})`),
    ).rejects.toThrow();
  });

  it("keys idempotency records and quarantined items by the client's idempotency key", async () => {
    const key = "4f6c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";
    const record = sql`
      INSERT INTO idempotency_records (key, guard_id, route, request_hash, status, response, created_at)
      VALUES (${key}, ${guardId}, 'registerEntry', '\\x00', 201, '{}', now())`;
    await q(record);
    await expect(q(record)).rejects.toThrow();
    const item = sql`
      INSERT INTO quarantined_items (idempotency_key, kind, payload, reason, made_by_guard_id,
                                     submitted_by_guard_id, created_at)
      VALUES (${key}, 'entry', '{}', 'VISIT_ALREADY_OPEN', ${guardId}, ${guardId}, now())`;
    await q(item);
    await expect(q(item)).rejects.toThrow();
  });
});
