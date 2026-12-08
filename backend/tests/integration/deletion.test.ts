import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { VehicleHistory } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../../src/app.js";
import { drainDeletionOutbox } from "../../src/deletion/outbox.js";
import { LocalDiskPhotoStore, type PhotoStore } from "../../src/photos/photo-store.js";
import { getThumbnail } from "../../src/photos/thumbnails.js";
import {
  guardLogin,
  json,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  testConfig,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { deleteAs, getAs, postAs } from "../helpers/monitoring.js";
import { entryData, exitData, postEntry, postExit, postJson } from "../helpers/visits.js";

// 003:T013 — deleting a photo, a visit or a whole history (spec 003 US4, SC-006; research D-4).
const PLATE = "1234567.123.16";
const OTHER_PLATE = "7654321.321.31";

describe.skipIf(!hasTestDatabase)("deletion", () => {
  let t: TestApp;
  let app: FastifyInstance;
  let store: LocalDiskPhotoStore;
  let photoDir: string;
  let supervisor: string;
  let guard: string;
  let jpeg: Buffer;

  const rows = async <T>(query: ReturnType<typeof sql>) =>
    (await t.handle.db.execute(query)).rows as T[];
  const count = async (table: string) =>
    Number((await rows<{ n: string }>(sql.raw(`SELECT count(*) AS n FROM ${table}`)))[0]!.n);
  const idOf = async (plate: string) =>
    (await rows<{ id: string }>(sql`SELECT id FROM vehicles WHERE plate = ${plate}`))[0]!.id;
  const drain = () => drainDeletionOutbox(t.handle.db, store);
  const outbox = async () =>
    (await rows<{ photo_id: string }>(sql`SELECT photo_id FROM file_deletion_outbox`)).map(
      (r) => r.photo_id,
    );
  const audit = (action: string) =>
    rows<{ details: Record<string, unknown> }>(sql`
      SELECT details FROM audit_log WHERE action = ${action} ORDER BY id`);
  const history = async (vehicleId: string) =>
    VehicleHistory.parse((await getAs(app, `/v1/vehicles/${vehicleId}`, supervisor)).json());

  /** Entry with a photo, then an exit with a photo: one visit, two files. */
  async function visitWithPhotos(plate = PLATE, bloc = 5) {
    const entry = await postEntry(app, guard, entryData({ plate, bloc }), jpeg);
    expect(entry.statusCode).toBe(201);
    const exit = await postExit(app, guard, exitData({ plate }), jpeg);
    expect(exit.statusCode).toBe(200);
    return json(entry)["id"] as string;
  }

  beforeAll(async () => {
    t = await openTestApp();
    photoDir = await mkdtemp(join(tmpdir(), "deletion-"));
    store = new LocalDiskPhotoStore(photoDir);
    app = await buildApp({ db: t.handle.db, config: { ...testConfig, photoDir } });
    jpeg = await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 10, g: 120, b: 60 } },
    })
      .jpeg()
      .toBuffer();
  });
  afterAll(async () => {
    await app.close();
    await t.close();
    await rm(photoDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`TRUNCATE file_deletion_outbox, review_items, quarantined_items,
      idempotency_records, calls, exit_without_entry_events, visits, photos, vehicles CASCADE`);
    supervisor = await tokenOf(supervisorLogin(app, "Responsable01"));
    guard = await tokenOf(guardLogin(app, "g01", "Gardien01"));
  });

  describe("DELETE /v1/photos/{photoId}", () => {
    it("removes the photo and shows « photo supprimée » on the visit, which stays", async () => {
      await visitWithPhotos();
      const vehicleId = await idOf(PLATE);
      const [before] = (await history(vehicleId)).visits;
      const entryLink = before!.entry.photo!;
      const photoId = new URL(entryLink.fullUrl, "http://x").pathname.split("/").pop()!;

      const response = await deleteAs(app, `/v1/photos/${photoId}`, supervisor);
      expect(response.statusCode).toBe(204);
      expect(response.body).toBe("");

      const [after] = (await history(vehicleId)).visits;
      expect(after!.entry).toMatchObject({
        hasPhoto: false,
        withoutPhoto: false,
        photoDeleted: true,
      });
      expect(after!.entry.photo).toBeUndefined();
      expect(after!.exit?.photo).toBeDefined(); // the other photo is untouched
      expect(await count("visits")).toBe(1);
    });

    it("also covers the exit photo", async () => {
      await visitWithPhotos();
      const [visit] = (await history(await idOf(PLATE))).visits;
      const exitId = new URL(visit!.exit!.photo!.fullUrl, "http://x").pathname.split("/").pop()!;

      expect((await deleteAs(app, `/v1/photos/${exitId}`, supervisor)).statusCode).toBe(204);
      const [after] = (await history(await idOf(PLATE))).visits;
      expect(after!.exit).toMatchObject({ hasPhoto: false, photoDeleted: true });
      expect(after!.entry.photo).toBeDefined();
    });

    it("stops every signed link at once, while the file waits in the outbox", async () => {
      await visitWithPhotos();
      const [visit] = (await history(await idOf(PLATE))).visits;
      const { fullUrl, thumbUrl } = visit!.entry.photo!;
      const photoId = new URL(fullUrl, "http://x").pathname.split("/").pop()!;
      expect((await app.inject({ method: "GET", url: thumbUrl })).statusCode).toBe(200);

      await deleteAs(app, `/v1/photos/${photoId}`, supervisor);

      expect((await app.inject({ method: "GET", url: fullUrl })).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: thumbUrl })).statusCode).toBe(404);
      expect(await outbox()).toEqual([photoId]);
      expect(await store.get(photoId)).toBeDefined(); // not removed yet
    });

    it("the outbox worker then removes the original and its thumbnail", async () => {
      await visitWithPhotos();
      const [visit] = (await history(await idOf(PLATE))).visits;
      const photoId = new URL(visit!.entry.photo!.fullUrl, "http://x").pathname.split("/").pop()!;
      await getThumbnail(store, photoId);
      expect(await store.get(photoId, "thumb")).toBeDefined();

      await deleteAs(app, `/v1/photos/${photoId}`, supervisor);
      expect(await drain()).toEqual({ removed: 1, failed: 0 });

      expect(await store.get(photoId)).toBeUndefined();
      expect(await store.get(photoId, "thumb")).toBeUndefined();
      expect(await outbox()).toEqual([]);
    });

    it("clears the photo of an exit without entry and of a quarantined item", async () => {
      await postExit(app, guard, exitData({ plate: OTHER_PLATE, recordWithoutEntry: true }), jpeg);
      await postEntry(app, guard, entryData({ withoutPhoto: true }));
      const quarantined = await postEntry(
        app,
        guard,
        entryData({ capturedOffline: true, bloc: 7 }),
        jpeg,
      );
      expect(quarantined.statusCode).toBe(202); // already open: kept for the Responsable

      const photoIds = (await rows<{ id: string }>(sql`SELECT id FROM photos`)).map((r) => r.id);
      expect(photoIds).toHaveLength(2);
      for (const id of photoIds) {
        expect((await deleteAs(app, `/v1/photos/${id}`, supervisor)).statusCode).toBe(204);
      }
      expect(await count("photos")).toBe(0);
      expect(
        await rows(sql`SELECT 1 FROM exit_without_entry_events WHERE photo_id IS NOT NULL`),
      ).toEqual([]);
      expect(await rows(sql`SELECT 1 FROM quarantined_items WHERE photo_id IS NOT NULL`)).toEqual(
        [],
      );
    });

    it("is logged without the plate: type, internal id and counts", async () => {
      await visitWithPhotos();
      const [{ id }] = (await rows<{ id: string }>(sql`SELECT id FROM photos LIMIT 1`)) as [
        { id: string },
      ];
      await deleteAs(app, `/v1/photos/${id}`, supervisor);

      const entries = await audit("deletion.photo");
      expect(entries).toEqual([{ details: { itemId: id, photos: 1, visits: 0 } }]);
      expect(JSON.stringify(entries)).not.toContain("1234567");
    });

    it("answers 404 PHOTO_NOT_FOUND for an unknown or already deleted photo", async () => {
      const unknown = await deleteAs(app, `/v1/photos/${randomUUID()}`, supervisor);
      expect(unknown.statusCode).toBe(404);
      expect(json(unknown)["code"]).toBe("PHOTO_NOT_FOUND");

      await visitWithPhotos();
      const [{ id }] = (await rows<{ id: string }>(sql`SELECT id FROM photos LIMIT 1`)) as [
        { id: string },
      ];
      expect((await deleteAs(app, `/v1/photos/${id}`, supervisor)).statusCode).toBe(204);
      expect((await deleteAs(app, `/v1/photos/${id}`, supervisor)).statusCode).toBe(404);
      expect((await audit("deletion.photo")).length).toBe(1);
    });
  });

  describe("DELETE /v1/visits/{visitId}", () => {
    it("removes the visit, its photos, its review items and its idempotency records", async () => {
      const visitId = await visitWithPhotos();
      await postEntry(app, guard, entryData({ plate: OTHER_PLATE, withoutPhoto: true }));
      await postEntry(app, guard, entryData({ plate: PLATE, withoutPhoto: true })); // a 2nd visit, kept
      expect(await count("idempotency_records")).toBe(4);
      expect(await rows(sql`SELECT 1 FROM review_items WHERE visit_id = ${visitId}`)).toEqual([]);

      const response = await deleteAs(app, `/v1/visits/${visitId}`, supervisor);
      expect(response.statusCode).toBe(204);

      expect(await rows(sql`SELECT 1 FROM visits WHERE id = ${visitId}`)).toEqual([]);
      expect(await count("visits")).toBe(2);
      expect(await count("photos")).toBe(0);
      // entry + exit answers of the deleted visit are gone, the others stay
      expect(await count("idempotency_records")).toBe(2);
      expect(
        await rows(sql`SELECT 1 FROM idempotency_records WHERE resource_id = ${visitId}`),
      ).toEqual([]);
      expect(await outbox()).toHaveLength(2);
    });

    it("removes the review items of the visit, not those of its vehicle", async () => {
      await postEntry(
        app,
        guard,
        entryData({ plate: "AB-123-CD", plateNonStandardConfirmed: true, withoutPhoto: true }),
      );
      const [{ id }] = (await rows<{ id: string }>(sql`SELECT id FROM visits`)) as [{ id: string }];
      const types = async () =>
        (await rows<{ type: string }>(sql`SELECT type FROM review_items`))
          .map((r) => r.type)
          .sort();
      expect(await types()).toEqual(["nonstandard_plate", "visit_without_photo"]);

      await deleteAs(app, `/v1/visits/${id}`, supervisor);
      expect(await types()).toEqual(["nonstandard_plate"]);
    });

    it("keeps the vehicle and its other visits", async () => {
      const first = await visitWithPhotos();
      await postEntry(app, guard, entryData({ withoutPhoto: true }));
      await deleteAs(app, `/v1/visits/${first}`, supervisor);

      const record = await history(await idOf(PLATE));
      expect(record.visits).toHaveLength(1);
      expect(record.status).toBe("present");
    });

    it("is logged with the counts, without the plate", async () => {
      const visitId = await visitWithPhotos();
      await deleteAs(app, `/v1/visits/${visitId}`, supervisor);
      const entries = await audit("deletion.visit");
      expect(entries).toEqual([{ details: { itemId: visitId, photos: 2, visits: 1 } }]);
      expect(JSON.stringify(entries)).not.toContain("1234567");
    });

    it("answers 404 VISIT_NOT_FOUND, and 400 for a malformed id", async () => {
      const unknown = await deleteAs(app, `/v1/visits/${randomUUID()}`, supervisor);
      expect(unknown.statusCode).toBe(404);
      expect(json(unknown)["code"]).toBe("VISIT_NOT_FOUND");
      expect((await deleteAs(app, "/v1/visits/nope", supervisor)).statusCode).toBe(400);
    });
  });

  describe("DELETE /v1/vehicles/{vehicleId} (whole history)", () => {
    /** The first vehicle: two visits with photos, an exit without entry, a call, a quarantined item. */
    async function buildHistory() {
      await visitWithPhotos(PLATE, 5);
      await visitWithPhotos(PLATE, 6);
      await postEntry(app, guard, entryData({ plate: PLATE, withoutPhoto: true })); // open
      await postEntry(
        app,
        guard,
        entryData({ plate: PLATE, bloc: 8, capturedOffline: true }),
        jpeg,
      ); // quarantined
      await postExit(app, guard, exitData({ plate: PLATE, withoutPhoto: true }));
      await postExit(app, guard, exitData({ plate: PLATE, recordWithoutEntry: true }), jpeg);
      const call = await postJson(app, "/v1/calls", guard, {
        idempotencyKey: randomUUID(),
        capturedAt: new Date().toISOString(),
        capturedOffline: false,
        sentAt: new Date().toISOString(),
        vehicleId: await idOf(PLATE),
        bloc: 5,
        reason: "Colis",
      });
      expect(call.statusCode).toBe(201);
    }

    it("removes visits, events, calls, quarantined items, photos, review items and records", async () => {
      await buildHistory();
      await visitWithPhotos(OTHER_PLATE, 2); // another vehicle: must survive
      const vehicleId = await idOf(PLATE);
      expect(await count("quarantined_items")).toBe(1);
      expect(await count("calls")).toBe(1);

      const response = await deleteAs(app, `/v1/vehicles/${vehicleId}`, supervisor);
      expect(response.statusCode).toBe(204);

      expect(await rows(sql`SELECT 1 FROM vehicles WHERE id = ${vehicleId}`)).toEqual([]);
      expect(await count("visits")).toBe(1);
      expect(await count("exit_without_entry_events")).toBe(0);
      expect(await count("calls")).toBe(0);
      expect(await count("quarantined_items")).toBe(0);
      expect(await count("photos")).toBe(2); // the other vehicle's entry and exit photos
      expect(await rows(sql`SELECT 1 FROM review_items WHERE vehicle_id = ${vehicleId}`)).toEqual(
        [],
      );

      const other = await history(await idOf(OTHER_PLATE));
      expect(other.visits).toHaveLength(1);
      expect(other.visits[0]!.entry.photo).toBeDefined();
    });

    it("leaves the plate nowhere in the database, whatever the table (SC-006)", async () => {
      await buildHistory();
      const vehicleId = await idOf(PLATE);
      await deleteAs(app, `/v1/vehicles/${vehicleId}`, supervisor);

      const tables = await rows<{ table_name: string }>(sql`
        SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
      expect(tables.length).toBeGreaterThan(10);
      for (const { table_name } of tables) {
        const hits = await rows<{ n: string }>(
          sql.raw(`SELECT count(*) AS n FROM "${table_name}" t WHERE t::text ILIKE '%1234567%'`),
        );
        expect(Number(hits[0]!.n), `table ${table_name}`).toBe(0);
      }
    });

    it("queues every photo file, then the worker removes them all", async () => {
      await buildHistory();
      const photoIds = (await rows<{ id: string }>(sql`SELECT id FROM photos`)).map((r) => r.id);
      expect(photoIds).toHaveLength(6); // 2 visits × 2, 1 exit without entry, 1 quarantined entry
      await deleteAs(app, `/v1/vehicles/${await idOf(PLATE)}`, supervisor);

      expect((await outbox()).sort()).toEqual([...photoIds].sort());
      expect(await drain()).toEqual({ removed: 6, failed: 0 });
      for (const id of photoIds) expect(await store.get(id)).toBeUndefined();
      expect(await outbox()).toEqual([]);
    });

    it("is logged with the counts, without the plate", async () => {
      await buildHistory();
      const vehicleId = await idOf(PLATE);
      await deleteAs(app, `/v1/vehicles/${vehicleId}`, supervisor);
      const entries = await audit("deletion.vehicle_history");
      expect(entries).toEqual([{ details: { itemId: vehicleId, photos: 6, visits: 3 } }]);
    });

    it("answers 404 VEHICLE_NOT_FOUND", async () => {
      const unknown = await deleteAs(app, `/v1/vehicles/${randomUUID()}`, supervisor);
      expect(unknown.statusCode).toBe(404);
      expect(json(unknown)["code"]).toBe("VEHICLE_NOT_FOUND");
    });
  });

  describe("one transaction", () => {
    it("leaves everything as it was if any step fails", async () => {
      const visitId = await visitWithPhotos();
      const before = {
        visits: await count("visits"),
        photos: await count("photos"),
        records: await count("idempotency_records"),
      };
      await t.handle.db.execute(sql`
        CREATE FUNCTION fail_photo_delete() RETURNS trigger LANGUAGE plpgsql AS
          $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$`);
      await t.handle.db.execute(sql`
        CREATE TRIGGER fail_photo_delete BEFORE DELETE ON photos
        FOR EACH ROW EXECUTE FUNCTION fail_photo_delete()`);
      try {
        const response = await deleteAs(app, `/v1/visits/${visitId}`, supervisor);
        expect(response.statusCode).toBe(500);
      } finally {
        await t.handle.db.execute(sql`DROP TRIGGER fail_photo_delete ON photos`);
        await t.handle.db.execute(sql`DROP FUNCTION fail_photo_delete()`);
      }

      expect({
        visits: await count("visits"),
        photos: await count("photos"),
        records: await count("idempotency_records"),
      }).toEqual(before);
      expect(await outbox()).toEqual([]);
      expect(await audit("deletion.visit")).toEqual([]);
    });
  });

  describe("outbox worker", () => {
    const queue = async (ids: string[]) => {
      for (const id of ids) {
        await store.put(id, jpeg);
        await t.handle.db.execute(sql`INSERT INTO file_deletion_outbox (photo_id) VALUES (${id})`);
      }
    };
    /** A store whose delete fails for some photos, as a locked or unreachable file would. */
    const flaky = (failing: Set<string>): PhotoStore => ({
      put: (id, data, variant) => store.put(id, data, variant),
      get: (id, variant) => store.get(id, variant),
      list: () => store.list(),
      delete: async (id) => {
        if (failing.has(id)) throw new Error(`EBUSY: resource busy (${id})`);
        await store.delete(id);
      },
    });

    it("keeps a photo it could not remove, counts the attempt, and retries next time", async () => {
      const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
      await queue([a, b, c]);

      const first = await drainDeletionOutbox(t.handle.db, flaky(new Set([b])));
      expect(first).toEqual({ removed: 2, failed: 1 });
      expect(await outbox()).toEqual([b]);
      const [row] = await rows<{ attempts: number; last_error: string }>(sql`
        SELECT attempts, last_error FROM file_deletion_outbox`);
      expect(row!.attempts).toBe(1);
      expect(row!.last_error).toContain("EBUSY");
      expect(await store.get(a)).toBeUndefined();
      expect(await store.get(b)).toBeDefined();

      expect(await drainDeletionOutbox(t.handle.db, flaky(new Set([b])))).toEqual({
        removed: 0,
        failed: 1,
      });
      expect(
        (await rows<{ attempts: number }>(sql`SELECT attempts FROM file_deletion_outbox`))[0]!
          .attempts,
      ).toBe(2);

      expect(await drain()).toEqual({ removed: 1, failed: 0 });
      expect(await outbox()).toEqual([]);
      expect(await store.get(b)).toBeUndefined();
    });

    it("drains a long queue in one run", async () => {
      await queue(Array.from({ length: 250 }, () => randomUUID()));
      expect(await drain()).toEqual({ removed: 250, failed: 0 });
      expect(await outbox()).toEqual([]);
    });

    it("does nothing on an empty queue, and a file already gone is not an error", async () => {
      expect(await drain()).toEqual({ removed: 0, failed: 0 });
      const id = randomUUID();
      await t.handle.db.execute(sql`INSERT INTO file_deletion_outbox (photo_id) VALUES (${id})`);
      expect(await drain()).toEqual({ removed: 1, failed: 0 });
    });

    it("stops at a queue made only of failures instead of spinning", async () => {
      const ids = Array.from({ length: 120 }, () => randomUUID());
      await queue(ids);
      const result = await drainDeletionOutbox(t.handle.db, flaky(new Set(ids)));
      expect(result).toEqual({ removed: 0, failed: 100 });
      expect(await outbox()).toHaveLength(120);
    });
  });

  describe("access", () => {
    it("is for the Responsable only: a guard gets 403, no token gets 401", async () => {
      const id = randomUUID();
      for (const url of [`/v1/photos/${id}`, `/v1/visits/${id}`, `/v1/vehicles/${id}`]) {
        expect((await deleteAs(app, url, guard)).statusCode, url).toBe(403);
        expect((await app.inject({ method: "DELETE", url })).statusCode, url).toBe(401);
      }
      expect((await postAs(app, `/v1/visits/${id}`, supervisor)).statusCode).toBe(404); // no such route
    });
  });
});
