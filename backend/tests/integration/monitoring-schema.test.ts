import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { DbHandle } from "../../src/db/client.js";
import { hasTestDatabase, openTestDb, resetTestDb } from "../helpers/db.js";

// 003:T002 — specs/003-monitoring-search-history/data-model.md, enforced by PostgreSQL itself.
describe.skipIf(!hasTestDatabase)("003 schema", () => {
  let handle: DbHandle;
  let guardId: string;
  let vehicleId: string;
  const q = (query: ReturnType<typeof sql>) => handle.db.execute(query);
  const rows = async <T>(query: ReturnType<typeof sql>) => (await q(query)).rows as T[];
  const first = async <T>(query: ReturnType<typeof sql>) => (await rows<T>(query))[0] as T;
  const version = async () =>
    Number(
      (
        await first<{ v: string }>(
          sql`SELECT (CASE WHEN is_called THEN last_value ELSE 0 END) AS v FROM monitoring_version`,
        )
      ).v,
    );
  const reviewTypes = async () =>
    (await rows<{ type: string }>(sql`SELECT type FROM review_items ORDER BY type`)).map(
      (r) => r.type,
    );

  /** Drizzle wraps the PostgreSQL error; the violated constraint is on its cause. */
  const violation = async (query: ReturnType<typeof sql>) => {
    try {
      await q(query);
    } catch (error) {
      return (error as { cause?: { code?: string; constraint?: string } }).cause;
    }
    throw new Error("expected the statement to be rejected");
  };
  const CHECK_VIOLATION = "23514";

  const newPhoto = async () =>
    (
      await first<{ id: string }>(sql`
        INSERT INTO photos (id, bytes, sha256) VALUES (gen_random_uuid(), 10, '\\x00') RETURNING id`)
    ).id;
  /** An entry without photo (« sans photo »), or with one. */
  const insertVisit = async (withPhoto = false) => {
    const photoId = withPhoto ? await newPhoto() : null;
    return first<{ id: string }>(sql`
      INSERT INTO visits (vehicle_id, bloc, apartment, entry_guard_id, entered_at, entry_captured_at,
                          entry_sent_at, entry_offline, entry_without_photo, entry_photo_id)
      VALUES (${vehicleId}, 5, 12, ${guardId}, now(), now(), now(), false, ${!withPhoto}, ${photoId})
      RETURNING id`);
  };
  const closeVisit = (id: string, withoutPhoto: boolean) =>
    q(sql`
      UPDATE visits SET exited_at = now(), exit_guard_id = ${guardId}, exit_captured_at = now(),
        exit_sent_at = now(), exit_offline = false, exit_without_photo = ${withoutPhoto}
      WHERE id = ${id}`);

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

  describe("indexes", () => {
    it("enables pg_trgm and indexes vehicles.plate with it", async () => {
      const idx = await first<{ indexdef: string }>(sql`
        SELECT indexdef FROM pg_indexes WHERE indexname = 'vehicles_plate_trgm'`);
      expect(idx.indexdef).toMatch(/USING gin .*gin_trgm_ops/);
    });

    it("has the history, date, location and guard indexes", async () => {
      const names = (
        await rows<{ indexname: string }>(
          sql`SELECT indexname FROM pg_indexes WHERE tablename = 'visits'`,
        )
      ).map((r) => r.indexname);
      expect(names).toEqual(
        expect.arrayContaining([
          "visits_entered_at_id_desc",
          "visits_exited_at",
          "visits_bloc_apartment",
          "visits_entry_guard_id",
          "visits_exit_guard_id",
        ]),
      );
    });

    it("serves the history order (entered_at DESC, id DESC) from the index, without a sort", async () => {
      await q(sql`SET enable_seqscan = off`);
      const plan = (
        await rows<{ "QUERY PLAN": string }>(sql`
          EXPLAIN SELECT id FROM visits ORDER BY entered_at DESC, id DESC LIMIT 20`)
      )
        .map((r) => r["QUERY PLAN"])
        .join("\n");
      await q(sql`RESET enable_seqscan`);
      expect(plan).toContain("visits_entered_at_id_desc");
      expect(plan).not.toMatch(/Sort/);
    });
  });

  describe("monitoring_version", () => {
    it("advances on INSERT, UPDATE and DELETE of visits", async () => {
      const v0 = await version();
      const { id } = await insertVisit();
      const v1 = await version();
      expect(v1).toBeGreaterThan(v0);

      await q(sql`UPDATE visits SET apartment = 13 WHERE id = ${id}`);
      const v2 = await version();
      expect(v2).toBeGreaterThan(v1);

      await q(sql`DELETE FROM visits WHERE id = ${id}`);
      expect(await version()).toBeGreaterThan(v2);
    });

    it("advances once per statement, not once per row", async () => {
      await insertVisit();
      await q(sql`UPDATE visits SET entry_offline = false`);
      const v0 = await version();
      await q(sql`
        INSERT INTO vehicles (plate, plate_nonstandard) VALUES ('1111111.111.16', false), ('2222222.222.16', false)`);
      await q(sql`UPDATE visits SET apartment = 14`);
      expect(await version()).toBe(v0 + 1);
    });

    it("advances on exit_without_entry_events", async () => {
      const v0 = await version();
      await q(sql`
        INSERT INTO exit_without_entry_events (vehicle_id, guard_id, occurred_at, captured_at, sent_at, offline)
        VALUES (${vehicleId}, ${guardId}, now(), now(), now(), false)`);
      expect(await version()).toBeGreaterThan(v0);
    });

    it("does not advance when unrelated tables change", async () => {
      const v0 = await version();
      await q(sql`UPDATE blocs SET representative_name = 'X' WHERE number = 1`);
      await q(
        sql`INSERT INTO vehicles (plate, plate_nonstandard) VALUES ('7654321.123.16', false)`,
      );
      expect(await version()).toBe(v0);
    });
  });

  describe("review_items triggers", () => {
    it("flags a visit entered without photo, once", async () => {
      const { id } = await insertVisit();
      expect(await reviewTypes()).toEqual(["visit_without_photo"]);
      // an exit without photo on the same visit does not add a second item
      await closeVisit(id, true);
      expect(await reviewTypes()).toEqual(["visit_without_photo"]);
    });

    it("flags nothing for a visit with a photo on both sides", async () => {
      const { id } = await insertVisit(true);
      await closeVisit(id, false);
      expect(await reviewTypes()).toEqual([]);
    });

    it("flags an exit without photo on a visit that had an entry photo", async () => {
      const { id } = await insertVisit(true);
      await closeVisit(id, true);
      expect(await reviewTypes()).toEqual(["visit_without_photo"]);
    });

    it("flags a visit closed on re-entry, once", async () => {
      const { id } = await insertVisit(true);
      await q(sql`UPDATE visits SET closed_on_reentry = true WHERE id = ${id}`);
      expect(await reviewTypes()).toEqual(["closed_on_reentry"]);
      await q(sql`UPDATE visits SET closed_on_reentry = true WHERE id = ${id}`);
      expect(await reviewTypes()).toEqual(["closed_on_reentry"]);
    });

    it("flags a non-standard plate, not a standard one", async () => {
      // beforeEach already inserted a standard plate: no item for it
      expect(await reviewTypes()).toEqual([]);
      await q(sql`INSERT INTO vehicles (plate, plate_nonstandard) VALUES ('ABC', true)`);
      expect(await reviewTypes()).toEqual(["nonstandard_plate"]);
    });

    it("flags an exit without entry, pointing at the event", async () => {
      const ev = await first<{ id: string }>(sql`
        INSERT INTO exit_without_entry_events (vehicle_id, guard_id, occurred_at, captured_at, sent_at, offline)
        VALUES (${vehicleId}, ${guardId}, now(), now(), now(), false) RETURNING id`);
      const item = await first<{ type: string; event_id: string; resolved_at: string | null }>(sql`
        SELECT type, event_id, resolved_at FROM review_items`);
      expect(item).toMatchObject({
        type: "exit_without_entry",
        event_id: ev.id,
        resolved_at: null,
      });
    });

    it("flags a quarantined item (005)", async () => {
      await q(sql`
        INSERT INTO quarantined_items (idempotency_key, kind, payload, reason)
        VALUES (gen_random_uuid(), 'entry', '{}', 'ATTRIBUTION_REJECTED')`);
      expect(await reviewTypes()).toEqual(["sync_quarantined"]);
    });

    it("cascades: deleting the visit or the vehicle removes its items", async () => {
      const { id } = await insertVisit();
      expect(await reviewTypes()).toHaveLength(1);
      await q(sql`DELETE FROM visits WHERE id = ${id}`);
      expect(await reviewTypes()).toEqual([]);

      await q(sql`INSERT INTO vehicles (plate, plate_nonstandard) VALUES ('ABC', true)`);
      await q(sql`DELETE FROM vehicles WHERE plate = 'ABC'`);
      expect(await reviewTypes()).toEqual([]);
    });
  });

  describe("review_items constraints", () => {
    const REFERENCE_RULE = {
      code: CHECK_VIOLATION,
      constraint: "review_items_reference_matches_type",
    };

    it("requires exactly the reference matching the type", async () => {
      const { id: visitId } = await insertVisit(true);
      // right reference: ok
      await q(
        sql`INSERT INTO review_items (type, visit_id) VALUES ('offline_clock_drift', ${visitId})`,
      );
      // wrong reference for the type
      expect(
        await violation(
          sql`INSERT INTO review_items (type, vehicle_id) VALUES ('visit_without_photo', ${vehicleId})`,
        ),
      ).toMatchObject(REFERENCE_RULE);
      // no reference
      expect(
        await violation(sql`INSERT INTO review_items (type) VALUES ('sync_quarantined')`),
      ).toMatchObject(REFERENCE_RULE);
      // two references
      expect(
        await violation(sql`
          INSERT INTO review_items (type, visit_id, vehicle_id)
          VALUES ('visit_without_photo', ${visitId}, ${vehicleId})`),
      ).toMatchObject(REFERENCE_RULE);
    });

    it("limits the resolution note to 500 characters", async () => {
      await insertVisit(); // its « sans photo » item
      await q(sql`UPDATE review_items SET resolved_at = now(), resolved_note = ${"x".repeat(500)}`);
      expect(
        await violation(sql`UPDATE review_items SET resolved_note = ${"x".repeat(501)}`),
      ).toMatchObject({ code: CHECK_VIOLATION, constraint: "review_items_note_length" });
    });
  });

  describe("photo deletion columns on visits", () => {
    const ENTRY_RULE = { code: CHECK_VIOLATION, constraint: "visits_entry_photo_flags" };
    const EXIT_RULE = { code: CHECK_VIOLATION, constraint: "visits_exit_photo_flags" };

    it("defaults *_photo_deleted to false", async () => {
      const { id } = await insertVisit();
      const v = await first<{ entry_photo_deleted: boolean; exit_photo_deleted: boolean }>(sql`
        SELECT entry_photo_deleted, exit_photo_deleted FROM visits WHERE id = ${id}`);
      expect(v).toEqual({ entry_photo_deleted: false, exit_photo_deleted: false });
    });

    it("accepts what photo deletion does: id dropped, flagged « supprimée », not « sans photo »", async () => {
      const { id } = await insertVisit(true);
      await q(
        sql`UPDATE visits SET entry_photo_id = NULL, entry_photo_deleted = true WHERE id = ${id}`,
      );
      // a missing photo is « sans photo » or « supprimée », never both
      expect(
        await violation(sql`UPDATE visits SET entry_without_photo = true WHERE id = ${id}`),
      ).toMatchObject(ENTRY_RULE);
    });

    it("rejects « supprimée » while the photo is still there", async () => {
      const { id } = await insertVisit(true);
      expect(
        await violation(sql`UPDATE visits SET entry_photo_deleted = true WHERE id = ${id}`),
      ).toMatchObject(ENTRY_RULE);
    });

    it("keeps 002's rule: no photo id means « sans photo » (or deleted)", async () => {
      expect(
        await violation(sql`
          INSERT INTO visits (vehicle_id, bloc, apartment, entry_guard_id, entered_at, entry_captured_at,
                              entry_sent_at, entry_offline, entry_without_photo)
          VALUES (${vehicleId}, 5, 12, ${guardId}, now(), now(), now(), false, false)`),
      ).toMatchObject(ENTRY_RULE);
    });

    it("allows exit_photo_deleted only on a closed visit, and not with « sans photo »", async () => {
      const { id } = await insertVisit(true);
      expect(
        await violation(sql`UPDATE visits SET exit_photo_deleted = true WHERE id = ${id}`),
      ).toMatchObject(EXIT_RULE);

      await closeVisit(id, false);
      await q(sql`UPDATE visits SET exit_photo_deleted = true WHERE id = ${id}`);
      expect(
        await violation(sql`UPDATE visits SET exit_without_photo = true WHERE id = ${id}`),
      ).toMatchObject(EXIT_RULE);
    });
  });

  describe("other tables", () => {
    it("adds resource_id to idempotency_records", async () => {
      const col = await first<{ is_nullable: string; data_type: string }>(sql`
        SELECT is_nullable, data_type FROM information_schema.columns
        WHERE table_name = 'idempotency_records' AND column_name = 'resource_id'`);
      expect(col).toEqual({ is_nullable: "YES", data_type: "uuid" });
    });

    it("has the file deletion outbox with attempts defaulting to 0", async () => {
      const row = await first<{ attempts: number; last_error: string | null; enqueued_at: string }>(
        sql`
          INSERT INTO file_deletion_outbox (photo_id) VALUES (gen_random_uuid())
          RETURNING attempts, last_error, enqueued_at`,
      );
      expect(row.attempts).toBe(0);
      expect(row.last_error).toBeNull();
      expect(row.enqueued_at).toBeTruthy();
    });

    it("keeps outbox rows when the photos row is gone (no FK)", async () => {
      const photoId = await newPhoto();
      await q(sql`INSERT INTO file_deletion_outbox (photo_id) VALUES (${photoId})`);
      await q(sql`DELETE FROM photos WHERE id = ${photoId}`);
      expect(
        await rows(sql`SELECT 1 FROM file_deletion_outbox WHERE photo_id = ${photoId}`),
      ).toHaveLength(1);
    });
  });
});
