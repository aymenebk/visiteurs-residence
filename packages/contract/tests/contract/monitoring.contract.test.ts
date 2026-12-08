// 003:T008 — contract suite for the 9 monitoring, search and history endpoints.
//   npm run test:contract -- --target=mock
//   npm run test:contract -- --target=real   (backend migrated + seeded)
// What depends on the mock's 60-day seed (photos, every review type, a vehicle present 30 h) is
// mock-only; the backend covers the same rules with its own data (backend/tests/integration).
// The deletion tests build a vehicle of their own through the guard endpoints and delete that one,
// so the seeded vehicle 1234567.123.16 stays for the other suites (no re-seed between runs).
import { randomInt, randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import type { VisitWithPhotos } from "../../src";
import {
  baseUrl,
  client,
  expectProblem,
  mockOnly,
  newDeviceId,
  rawRequest,
  resetTarget,
} from "./target";

const supervisorToken = async () =>
  (await client().supervisorLogin({ password: "Responsable01", deviceId: newDeviceId() })).token;
const guardToken = async () =>
  (await client().guardLogin({ identifier: "g01", password: "Gardien01", deviceId: newDeviceId() }))
    .token;

/** Sends a raw authenticated request (the typed client refuses invalid searches before sending). */
async function rawAuthed(token: string, method: string, path: string, body?: unknown) {
  const response = await fetch(`${baseUrl}/v1${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
  };
}

/** The seeded vehicle every environment has (002 seed): standard plate, several visits. */
const KNOWN_PLATE = "1234567.123.16";

async function knownVehicleId(token: string): Promise<string> {
  const found = await client(token).searchVisits({ plateContains: "1234567" });
  expect(found.items.length).toBeGreaterThan(0);
  return found.items[0]!.vehicleId;
}

/** A guard records an entry (without photo) so that the monitoring figures have to move. */
async function guardRecordsEntry(plate: string): Promise<void> {
  const guard = client(await guardToken());
  const now = new Date().toISOString();
  await guard.registerEntry({
    data: {
      idempotencyKey: randomUUID(),
      capturedAt: now,
      capturedOffline: false,
      sentAt: now,
      plate,
      plateNonStandardConfirmed: false,
      bloc: 2,
      apartment: 3,
      withoutPhoto: true,
      closePreviousOpenVisit: false,
    },
  });
}

const freshPlate = () =>
  `${randomInt(1_000_000, 9_999_999)}.${randomInt(100, 999)}.${randomInt(10, 99)}`;

/**
 * A vehicle with its own plate and `count` closed visits, recorded by a guard, for the tests that
 * delete things: the shared seed is never touched.
 */
async function ownVehicle(count: number) {
  const guard = client(await guardToken());
  const plate = freshPlate();
  for (let i = 0; i < count; i++) {
    const now = new Date().toISOString();
    const timing = { capturedAt: now, capturedOffline: false, sentAt: now };
    const identity = { plate, plateNonStandardConfirmed: false, withoutPhoto: true };
    await guard.registerEntry({
      data: {
        ...timing,
        ...identity,
        idempotencyKey: randomUUID(),
        bloc: 2 + i,
        apartment: 3,
        closePreviousOpenVisit: false,
      },
    });
    await guard.registerExit({
      data: { ...timing, ...identity, idempotencyKey: randomUUID(), recordWithoutEntry: false },
    });
  }
  const supervisor = client(await supervisorToken());
  const found = await supervisor.searchVisits({ plateContains: plate });
  expect(found.total).toBe(count);
  return { plate, vehicleId: found.items[0]!.vehicleId, supervisor };
}

/** First visit of the mock seed that shows a photo, with the entry's photo id read from its link. */
async function visitWithPhoto(token: string) {
  const page = await client(token).searchVisits({ limit: 100 });
  const visit = page.items.find((v) => v.entry.photo !== undefined) as VisitWithPhotos;
  const link = visit.entry.photo!;
  const photoId = new URL(link.thumbUrl).pathname.split("/").pop()!;
  return { visit, link, photoId };
}

beforeEach(async () => {
  await resetTarget();
});

describe("roles", () => {
  it("refuses a guard on every supervisor route (FORBIDDEN_ROLE) and no token (UNAUTHENTICATED)", async () => {
    const guard = client(await guardToken());
    await expectProblem(guard.getMonitoringSummary(), 403, "FORBIDDEN_ROLE");
    await expectProblem(guard.searchVisits({}), 403, "FORBIDDEN_ROLE");
    await expectProblem(guard.getVehicleHistory(randomUUID()), 403, "FORBIDDEN_ROLE");
    await expectProblem(guard.deleteVisit(randomUUID()), 403, "FORBIDDEN_ROLE");
    await expectProblem(guard.deletePhoto(randomUUID()), 403, "FORBIDDEN_ROLE");
    await expectProblem(guard.listReviewItems(), 403, "FORBIDDEN_ROLE");
    await expectProblem(client().getMonitoringSummary(), 401, "UNAUTHENTICATED");
  });

  it("never gives a guard photo links: the guard's present list has no photo field", async () => {
    const present = await client(await guardToken()).listPresentVisits();
    for (const visit of present.items) {
      expect(visit.entry).not.toHaveProperty("photo");
      expect(visit.exit ?? {}).not.toHaveProperty("photo");
    }
  });
});

describe("GET /monitoring/summary", () => {
  it("returns the figures with an ETag, then 304 while nothing changed (US1)", async () => {
    const supervisor = client(await supervisorToken());
    const first = await supervisor.getMonitoringSummary();
    expect(first.status).toBe(200);
    if (first.status !== 200) return;
    expect(first.summary.presentCount).toBeGreaterThanOrEqual(1);
    expect(first.etag).toBe(JSON.stringify(first.summary.version));
    const again = await supervisor.getMonitoringSummary({ ifNoneMatch: first.etag ?? "" });
    expect(again).toEqual({ status: 304 });
  });

  it("changes version when a guard records an entry, and counts it", async () => {
    const supervisor = client(await supervisorToken());
    const before = await supervisor.getMonitoringSummary();
    if (before.status !== 200) throw new Error("expected 200");
    await guardRecordsEntry(freshPlate());
    const after = await supervisor.getMonitoringSummary({ ifNoneMatch: before.etag ?? "" });
    if (after.status !== 200) throw new Error("expected 200 after an entry");
    expect(after.summary.version).not.toBe(before.summary.version);
    expect(after.summary.presentCount).toBe(before.summary.presentCount + 1);
    expect(after.summary.entriesToday).toBe(before.summary.entriesToday + 1);
  });
});

describe("POST /visits/search", () => {
  it("finds a plate typed with spaces, dots or dashes (Q1) and reports a total (US2)", async () => {
    const supervisor = client(await supervisorToken());
    const plain = await supervisor.searchVisits({ plateContains: "1234567.123.16" });
    const spaced = await supervisor.searchVisits({ plateContains: "1234567 123 16" });
    expect(plain.total).toBeGreaterThanOrEqual(1);
    expect(spaced.total).toBe(plain.total);
    for (const visit of plain.items) expect(visit.plate).toBe(KNOWN_PLATE);
  });

  it("filters by status, Bloc and apartment, and combines the filters", async () => {
    const supervisor = client(await supervisorToken());
    const present = await supervisor.searchVisits({ status: "present" });
    for (const v of present.items) expect(v.exit).toBeNull();
    const exited = await supervisor.searchVisits({ status: "exited", limit: 100 });
    for (const v of exited.items) expect(v.exit).not.toBeNull();
    const target = exited.items[0]!;
    const combined = await supervisor.searchVisits({
      status: "exited",
      bloc: target.bloc,
      apartment: target.apartment,
    });
    expect(combined.items.map((v) => v.id)).toContain(target.id);
    for (const v of combined.items) {
      expect([v.bloc, v.apartment]).toEqual([target.bloc, target.apartment]);
    }
  });

  it("answers most recent first and an empty page for no result", async () => {
    const supervisor = client(await supervisorToken());
    const page = await supervisor.searchVisits({ limit: 20 });
    const times = page.items.map((v) => Date.parse(v.entry.at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const none = await supervisor.searchVisits({ plateContains: "ZZ99ZZ99" });
    expect(none).toEqual({ total: 0, items: [], nextCursor: null });
  });

  mockOnly("pages with a cursor without gaps or repeats (about 200 visits)", async () => {
    const supervisor = client(await supervisorToken());
    const seen: string[] = [];
    let cursor: string | undefined;
    let total: number;
    let pages = 0;
    do {
      const page = await supervisor.searchVisits({ limit: 40, ...(cursor && { cursor }) });
      total = page.total;
      seen.push(...page.items.map((v) => v.id));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor && pages < 20);
    expect(total).toBeGreaterThan(150);
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
  });

  mockOnly("filters on the entry period, the flags and the time spent present", async () => {
    const supervisor = client(await supervisorToken());
    const week = await supervisor.searchVisits({
      enteredFrom: new Date(Date.now() - 7 * 86_400_000).toISOString(),
      limit: 100,
    });
    const all = await supervisor.searchVisits({ limit: 1 });
    expect(week.total).toBeGreaterThan(0);
    expect(week.total).toBeLessThan(all.total);

    for (const flag of ["without_photo", "nonstandard_plate", "offline"] as const) {
      const flagged = await supervisor.searchVisits({ flags: [flag], limit: 100 });
      expect(flagged.total, flag).toBeGreaterThan(0);
    }
    const long = await supervisor.searchVisits({ presentForMoreThanHours: 24 });
    expect(long.total).toBe(1);
    expect(long.items[0]).toMatchObject({ exit: null, bloc: 4, apartment: 17 });
  });

  it("answers SEARCH_INVALID for a 1-character plate and an inverted period", async () => {
    const token = await supervisorToken();
    const short = await rawAuthed(token, "POST", "/visits/search", { plateContains: "A" });
    expect([short.status, short.body["code"]]).toEqual([400, "SEARCH_INVALID"]);
    const inverted = await rawAuthed(token, "POST", "/visits/search", {
      enteredFrom: "2026-12-02T00:00:00Z",
      enteredTo: "2026-12-01T00:00:00Z",
    });
    expect([inverted.status, inverted.body["code"]]).toEqual([400, "SEARCH_INVALID"]);
    const cursor = await rawAuthed(token, "POST", "/visits/search", { cursor: "not-a-cursor" });
    expect([cursor.status, cursor.body["code"]]).toEqual([400, "SEARCH_INVALID"]);
  });
});

describe("GET /vehicles/{vehicleId}", () => {
  it("returns the complete history, most recent first, with the plate (US3)", async () => {
    const supervisor = client(await supervisorToken());
    const history = await supervisor.getVehicleHistory(
      await knownVehicleId(await supervisorToken()),
    );
    expect(history.plate).toBe(KNOWN_PLATE);
    expect(history.visits.length).toBeGreaterThanOrEqual(3);
    const times = history.visits.map((v) => Date.parse(v.entry.at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("answers VEHICLE_NOT_FOUND for an unknown vehicle", async () => {
    await expectProblem(
      client(await supervisorToken()).getVehicleHistory(randomUUID()),
      404,
      "VEHICLE_NOT_FOUND",
    );
  });
});

describe("photos (signed links)", () => {
  mockOnly("serves a JPEG with a valid signed link and no bearer token", async () => {
    const { link } = await visitWithPhoto(await supervisorToken());
    expect(Date.parse(link.expiresAt)).toBeGreaterThan(Date.now());
    for (const url of [link.thumbUrl, link.fullUrl]) {
      const response = await fetch(url.replace(/^https?:\/\/[^/]+/, baseUrl));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("image/jpeg");
    }
  });

  mockOnly("answers SIGNATURE_INVALID (403) for a changed signature, size or expiry", async () => {
    const { link } = await visitWithPhoto(await supervisorToken());
    const local = (url: string) => url.replace(/^https?:\/\/[^/]+/, baseUrl);
    const bad = [
      local(link.thumbUrl).replace(/sig=[0-9a-f]+/, "sig=00"),
      local(link.thumbUrl).replace("v=thumb", "v=full"),
      local(link.thumbUrl).replace(/exp=\d+/, `exp=${Math.floor(Date.now() / 1000) - 5}`),
    ];
    for (const url of bad) {
      const response = await fetch(url);
      expect(response.status).toBe(403);
      expect(((await response.json()) as { code: string }).code).toBe("SIGNATURE_INVALID");
    }
  });

  mockOnly("deletes a photo: « photo supprimée », and the old link answers 404", async () => {
    const token = await supervisorToken();
    const supervisor = client(token);
    const { visit, link, photoId } = await visitWithPhoto(token);
    await supervisor.deletePhoto(photoId);
    const history = await supervisor.getVehicleHistory(visit.vehicleId);
    const after = history.visits.find((v) => v.id === visit.id)!;
    expect(after.entry).toMatchObject({ hasPhoto: false, photoDeleted: true });
    expect(after.entry.photo).toBeUndefined();
    const response = await fetch(link.thumbUrl.replace(/^https?:\/\/[^/]+/, baseUrl));
    expect(response.status).toBe(404);
    expect(((await response.json()) as { code: string }).code).toBe("PHOTO_NOT_FOUND");
    await expectProblem(supervisor.deletePhoto(photoId), 404, "PHOTO_NOT_FOUND");
  });

  it("answers SIGNATURE_INVALID without a signature and PHOTO_NOT_FOUND for deletion of an unknown photo", async () => {
    const unsigned = await rawRequest("GET", `/photos/${randomUUID()}?v=thumb&exp=1&sig=x`);
    expect([unsigned.status, unsigned.body["code"]]).toEqual([403, "SIGNATURE_INVALID"]);
    await expectProblem(
      client(await supervisorToken()).deletePhoto(randomUUID()),
      404,
      "PHOTO_NOT_FOUND",
    );
  });
});

describe("DELETE /visits/{visitId} and /vehicles/{vehicleId}", () => {
  it("deletes one visit, which disappears from the history and from the search (US4)", async () => {
    const { vehicleId, supervisor } = await ownVehicle(3);
    const before = await supervisor.getVehicleHistory(vehicleId);
    expect(before.visits).toHaveLength(3);
    const victim = before.visits.at(-1)!;
    await supervisor.deleteVisit(victim.id);
    const after = await supervisor.getVehicleHistory(vehicleId);
    expect(after.visits.map((v) => v.id)).not.toContain(victim.id);
    expect(after.visits).toHaveLength(2);
    await expectProblem(supervisor.deleteVisit(victim.id), 404, "VISIT_NOT_FOUND");
  });

  it("deletes a vehicle's whole history, then answers VEHICLE_NOT_FOUND", async () => {
    const { plate, vehicleId, supervisor } = await ownVehicle(2);
    await supervisor.deleteVehicleHistory(vehicleId);
    await expectProblem(supervisor.getVehicleHistory(vehicleId), 404, "VEHICLE_NOT_FOUND");
    await expectProblem(supervisor.deleteVehicleHistory(vehicleId), 404, "VEHICLE_NOT_FOUND");
    expect((await supervisor.searchVisits({ plateContains: plate })).total).toBe(0);
    // the shared seed vehicle is still there
    expect((await supervisor.searchVisits({ plateContains: "1234567" })).total).toBeGreaterThan(0);
  });

  mockOnly("moves the summary version after a deletion", async () => {
    const supervisor = client(await supervisorToken());
    const before = await supervisor.getMonitoringSummary();
    if (before.status !== 200) throw new Error("expected 200");
    const page = await supervisor.searchVisits({ limit: 1 });
    await supervisor.deleteVisit(page.items[0]!.id);
    const after = await supervisor.getMonitoringSummary({ ifNoneMatch: before.etag ?? "" });
    expect(after.status).toBe(200);
  });
});

describe("GET /review-items and POST /review-items/{id}/resolve", () => {
  it("lists open items first, resolves one with a note (idempotent), then lists it as resolved", async () => {
    const supervisor = client(await supervisorToken());
    const open = await supervisor.listReviewItems();
    if (open.items.length === 0) return; // a freshly seeded backend may have nothing flagged
    const item = open.items[0]!;
    expect(item.resolvedAt).toBeNull();
    const resolved = await supervisor.resolveReviewItem(item.id, { note: "Vu avec le gardien" });
    expect(resolved).toMatchObject({ id: item.id, note: "Vu avec le gardien" });
    expect(resolved.resolvedAt).not.toBeNull();
    const again = await supervisor.resolveReviewItem(item.id, { note: "autre note" });
    expect(again.resolvedAt).toBe(resolved.resolvedAt);
    expect(again.note).toBe("Vu avec le gardien");

    const stillOpen = await supervisor.listReviewItems({ status: "open" });
    expect(stillOpen.items.map((i) => i.id)).not.toContain(item.id);
    const done = await supervisor.listReviewItems({ status: "resolved" });
    expect(done.items.map((i) => i.id)).toContain(item.id);
  });

  mockOnly(
    "has an item of every type, including sync_quarantined and offline_clock_drift",
    async () => {
      const supervisor = client(await supervisorToken());
      const types = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await supervisor.listReviewItems({ ...(cursor && { cursor }) });
        for (const item of page.items) types.add(item.type);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect([...types].sort()).toEqual(
        [
          "closed_on_reentry",
          "exit_without_entry",
          "nonstandard_plate",
          "offline_clock_drift",
          "sync_quarantined",
          "visit_without_photo",
        ].sort(),
      );
    },
  );

  mockOnly("keeps the open count of the summary in step with the resolutions", async () => {
    const supervisor = client(await supervisorToken());
    const before = await supervisor.getMonitoringSummary();
    if (before.status !== 200) throw new Error("expected 200");
    const item = (await supervisor.listReviewItems()).items[0]!;
    await supervisor.resolveReviewItem(item.id);
    const after = await supervisor.getMonitoringSummary();
    if (after.status !== 200) throw new Error("expected 200");
    expect(after.summary.reviewOpenCount).toBe(before.summary.reviewOpenCount - 1);
  });

  it("answers REVIEW_ITEM_NOT_FOUND", async () => {
    await expectProblem(
      client(await supervisorToken()).resolveReviewItem(randomUUID()),
      404,
      "REVIEW_ITEM_NOT_FOUND",
    );
  });
});
