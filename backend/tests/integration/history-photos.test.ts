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
import { LocalDiskPhotoStore } from "../../src/photos/photo-store.js";
import { signedPhotoPath } from "../../src/photos/signing.js";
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
import { getAs, guardId, insertVehicle, insertVisit } from "../helpers/monitoring.js";
import { entryData, exitData, postEntry, postExit, postJson } from "../helpers/visits.js";

// 003:T012 — vehicle history with photo links and the signed photo route (spec 003 US3, research D-3).
describe.skipIf(!hasTestDatabase)("vehicle history and photos", () => {
  let t: TestApp;
  let app: FastifyInstance; // same database, photos in a temporary folder
  let store: LocalDiskPhotoStore;
  let photoDir: string;
  let supervisor: string;
  let guard: string;
  let original: Buffer;

  const history = async (vehicleId: string) =>
    VehicleHistory.parse((await getAs(app, `/v1/vehicles/${vehicleId}`, supervisor)).json());
  const vehicleIdOf = async (plate: string) =>
    (await t.handle.db.execute<{ id: string }>(sql`SELECT id FROM vehicles WHERE plate = ${plate}`))
      .rows[0]!.id;
  const urlOf = (link: string) => new URL(link, "http://localhost");
  const fetchLink = (link: string, headers: Record<string, string> = {}) =>
    app.inject({ method: "GET", url: link, headers });

  beforeAll(async () => {
    t = await openTestApp();
    photoDir = await mkdtemp(join(tmpdir(), "history-photos-"));
    store = new LocalDiskPhotoStore(photoDir);
    app = await buildApp({ db: t.handle.db, config: { ...testConfig, photoDir } });
    original = await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: { r: 30, g: 90, b: 200 } },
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
    await t.handle.db.execute(sql`TRUNCATE review_items, quarantined_items, idempotency_records,
      calls, exit_without_entry_events, visits, photos, vehicles CASCADE`);
    supervisor = await tokenOf(supervisorLogin(app, "Responsable01"));
    guard = await tokenOf(guardLogin(app, "g01", "Gardien01"));
  });

  describe("GET /v1/vehicles/{vehicleId}", () => {
    it("returns the complete history, most recent first, with photo links", async () => {
      await postEntry(app, guard, entryData({ bloc: 2, apartment: 5 }), original);
      await postExit(app, guard, exitData({ withoutPhoto: true }));
      await postEntry(app, guard, entryData({ bloc: 9, apartment: 30, withoutPhoto: true }));

      const vehicleId = await vehicleIdOf("1234567.123.16");
      const record = await history(vehicleId);
      expect(record).toMatchObject({
        vehicleId,
        plate: "1234567.123.16",
        plateNonStandard: false,
        status: "present",
        exitsWithoutEntry: [],
        calls: [],
      });
      expect(record.visits).toHaveLength(2);
      const [latest, first] = record.visits;
      expect(latest).toMatchObject({ bloc: 9, apartment: 30, exit: null });
      expect(latest!.entry.photo).toBeUndefined();
      expect(first).toMatchObject({ bloc: 2, apartment: 5 });
      expect(first!.entry.photo).toBeDefined(); // entered with a photo
      expect(first!.exit?.photo).toBeUndefined(); // left « sans photo »
    });

    it("is « exited » once the last visit is closed", async () => {
      await postEntry(app, guard, entryData({ withoutPhoto: true }));
      await postExit(app, guard, exitData({ withoutPhoto: true }));
      expect((await history(await vehicleIdOf("1234567.123.16"))).status).toBe("exited");
    });

    it("lists the exits without entry and the calls", async () => {
      await postEntry(app, guard, entryData({ bloc: 4, withoutPhoto: true }));
      await postExit(app, guard, exitData({ withoutPhoto: true }));
      const orphan = await postExit(app, guard, exitData({ recordWithoutEntry: true }), original);
      expect(orphan.statusCode).toBe(201);
      const vehicleId = await vehicleIdOf("1234567.123.16");
      const call = await postJson(app, "/v1/calls", guard, {
        idempotencyKey: randomUUID(),
        capturedAt: new Date().toISOString(),
        capturedOffline: false,
        sentAt: new Date().toISOString(),
        vehicleId,
        bloc: 4,
        reason: "Colis",
      });
      expect(call.statusCode).toBe(201);

      const record = await history(vehicleId);
      expect(record.exitsWithoutEntry).toHaveLength(1);
      expect(record.exitsWithoutEntry[0]).toMatchObject({
        plate: "1234567.123.16",
        guard: { identifier: "g01" },
      });
      expect(record.exitsWithoutEntry[0]!.photo).toBeDefined();
      expect(record.calls).toMatchObject([
        { bloc: 4, reason: "Colis", guard: { identifier: "g01" } },
      ]);
    });

    it("answers 200 with no visits for a vehicle that only has an exit without entry (Q2)", async () => {
      await postExit(
        app,
        guard,
        exitData({ plate: "7654321.321.31", withoutPhoto: true, recordWithoutEntry: true }),
      );
      const record = await history(await vehicleIdOf("7654321.321.31"));
      expect(record.visits).toEqual([]);
      expect(record.status).toBe("exited");
      expect(record.exitsWithoutEntry).toHaveLength(1);
    });

    it("shows « photo supprimée » instead of a link once a photo was deleted", async () => {
      const vehicleId = await insertVehicle(t.handle.db, "1234567.123.16");
      const g = await guardId(t.handle.db);
      const visitId = await insertVisit(t.handle.db, { vehicleId, guard: g });
      await t.handle.db.execute(sql`
        UPDATE visits SET entry_without_photo = false, entry_photo_deleted = true WHERE id = ${visitId}`);

      const [visit] = (await history(vehicleId)).visits;
      expect(visit!.entry).toMatchObject({
        hasPhoto: false,
        withoutPhoto: false,
        photoDeleted: true,
      });
      expect(visit!.entry.photo).toBeUndefined();
    });

    it("answers 404 for an unknown vehicle and 400 for a malformed id", async () => {
      const unknown = await getAs(app, `/v1/vehicles/${randomUUID()}`, supervisor);
      expect(unknown.statusCode).toBe(404);
      expect(json(unknown)["code"]).toBe("VEHICLE_NOT_FOUND");
      expect((await getAs(app, "/v1/vehicles/not-a-uuid", supervisor)).statusCode).toBe(400);
    });

    it("is for the Responsable only", async () => {
      await postEntry(app, guard, entryData({ withoutPhoto: true }));
      const id = await vehicleIdOf("1234567.123.16");
      expect((await getAs(app, `/v1/vehicles/${id}`, guard)).statusCode).toBe(403);
      expect((await app.inject({ method: "GET", url: `/v1/vehicles/${id}` })).statusCode).toBe(401);
    });

    it("never gives a guard a photo link, on any guard endpoint", async () => {
      const entry = await postEntry(app, guard, entryData(), original);
      expect(entry.statusCode).toBe(201);
      const responses = [
        entry,
        await postJson(app, "/v1/vehicles/lookup", guard, { plate: "1234567.123.16" }),
        await getAs(app, "/v1/visits/present", guard),
      ];
      for (const response of responses) {
        expect(response.statusCode).toBeLessThan(300);
        expect(response.body).not.toContain("/v1/photos/");
        expect(response.body).not.toContain("thumbUrl");
      }
    });
  });

  describe("GET /v1/photos/{photoId}", () => {
    /** A visit entered with a real photo; its links as the Responsable receives them. */
    const photoLinks = async () => {
      await postEntry(app, guard, entryData(), original);
      const [visit] = (await history(await vehicleIdOf("1234567.123.16"))).visits;
      const links = visit!.entry.photo!;
      const photoId = urlOf(links.fullUrl).pathname.split("/").pop()!;
      return { ...links, photoId };
    };

    it("serves the original at full size, private for 10 minutes, with no bearer token", async () => {
      const { fullUrl } = await photoLinks();
      const response = await fetchLink(fullUrl);
      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toBe("image/jpeg");
      expect(response.headers["cache-control"]).toBe("private, max-age=600");
      expect(response.rawPayload.equals(original)).toBe(true);
    });

    it("serves a 320 px thumbnail and keeps it for next time", async () => {
      const { thumbUrl, photoId } = await photoLinks();
      expect(await store.get(photoId, "thumb")).toBeUndefined();

      const response = await fetchLink(thumbUrl);
      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toBe("image/jpeg");
      expect(await sharp(response.rawPayload).metadata()).toMatchObject({
        width: 320,
        height: 240,
      });
      expect(await store.get(photoId, "thumb")).toBeDefined();
      expect((await fetchLink(thumbUrl)).rawPayload.equals(response.rawPayload)).toBe(true);
    });

    it("ignores a bearer token: the signature decides", async () => {
      const { fullUrl } = await photoLinks();
      const withGuardToken = await fetchLink(fullUrl, { authorization: `Bearer ${guard}` });
      const withGarbage = await fetchLink(fullUrl, { authorization: "Bearer garbage" });
      expect(withGuardToken.statusCode).toBe(200);
      expect(withGarbage.statusCode).toBe(200);
    });

    describe("SIGNATURE_INVALID (403)", () => {
      const expectRefused = (response: { statusCode: number; json: () => unknown }) => {
        expect(response.statusCode).toBe(403);
        expect((response.json() as { code: string }).code).toBe("SIGNATURE_INVALID");
      };

      it("without a signature, or with a forged one", async () => {
        const { photoId, fullUrl } = await photoLinks();
        expectRefused(await fetchLink(`/v1/photos/${photoId}`));
        expectRefused(await fetchLink(`/v1/photos/${photoId}?v=full`));
        const url = urlOf(fullUrl);
        url.searchParams.set("sig", "AAAA");
        expectRefused(await fetchLink(url.pathname + url.search));
      });

      it("once the link has expired (10 minutes)", async () => {
        const { photoId } = await photoLinks();
        const issuedEarlier = Math.floor(Date.now() / 1000) - 601;
        const expired = signedPhotoPath(
          testConfig.photoSigningSecret,
          photoId,
          "full",
          issuedEarlier,
        );
        expectRefused(await fetchLink(expired));
        const valid = signedPhotoPath(
          testConfig.photoSigningSecret,
          photoId,
          "full",
          issuedEarlier + 2,
        );
        expect((await fetchLink(valid)).statusCode).toBe(200);
      });

      it("for another photo, the other size, or a longer life than was signed", async () => {
        const { photoId, thumbUrl, fullUrl } = await photoLinks();
        const other = randomUUID();
        expectRefused(await fetchLink(fullUrl.replace(photoId, other)));

        const swapped = urlOf(thumbUrl);
        swapped.searchParams.set("v", "full");
        expectRefused(await fetchLink(swapped.pathname + swapped.search));

        const extended = urlOf(fullUrl);
        extended.searchParams.set("exp", String(Number(extended.searchParams.get("exp")) + 86_400));
        expectRefused(await fetchLink(extended.pathname + extended.search));
      });

      it("for a link signed with another key", async () => {
        const { photoId } = await photoLinks();
        const foreign = signedPhotoPath(
          "a-completely-different-secret-of-32-chars!",
          photoId,
          "full",
        );
        expectRefused(await fetchLink(foreign));
      });

      it("does not tell whether a photo exists: unsigned requests get 403 either way", async () => {
        const { photoId } = await photoLinks();
        const unknown = await fetchLink(`/v1/photos/${randomUUID()}?v=full&exp=1&sig=x`);
        const known = await fetchLink(`/v1/photos/${photoId}?v=full&exp=1&sig=x`);
        expect(unknown.statusCode).toBe(403);
        expect(known.statusCode).toBe(403);
        expect(unknown.body).toBe(known.body);
      });
    });

    describe("PHOTO_NOT_FOUND (404)", () => {
      it("for a validly signed link to a photo that does not exist", async () => {
        const link = signedPhotoPath(testConfig.photoSigningSecret, randomUUID(), "full");
        const response = await fetchLink(link);
        expect(response.statusCode).toBe(404);
        expect(response.json<{ code: string }>().code).toBe("PHOTO_NOT_FOUND");
      });

      it("as soon as the photo row is gone, although the file is still on disk and the link valid", async () => {
        const { fullUrl, thumbUrl, photoId } = await photoLinks();
        expect((await fetchLink(thumbUrl)).statusCode).toBe(200);
        await t.handle.db.execute(sql`
          UPDATE visits SET entry_photo_id = NULL, entry_photo_deleted = true, entry_without_photo = false
          WHERE entry_photo_id = ${photoId}`);
        await t.handle.db.execute(sql`DELETE FROM photos WHERE id = ${photoId}`);

        expect(await store.get(photoId)).toBeDefined(); // outbox has not run yet
        expect((await fetchLink(fullUrl)).statusCode).toBe(404);
        expect((await fetchLink(thumbUrl)).statusCode).toBe(404);
      });

      it("when the row exists but the file is missing", async () => {
        const { fullUrl, photoId } = await photoLinks();
        await store.delete(photoId);
        const response = await fetchLink(fullUrl);
        expect(response.statusCode).toBe(404);
        expect(response.json<{ code: string }>().code).toBe("PHOTO_NOT_FOUND");
      });
    });

    it("serves the original when the thumbnail cannot be made (an undecodable upload)", async () => {
      const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 7)]);
      await postEntry(app, guard, entryData(), broken);
      const [visit] = (await history(await vehicleIdOf("1234567.123.16"))).visits;
      const response = await fetchLink(visit!.entry.photo!.thumbUrl);
      expect(response.statusCode).toBe(200);
      expect(response.rawPayload.equals(broken)).toBe(true);
    });
  });
});
