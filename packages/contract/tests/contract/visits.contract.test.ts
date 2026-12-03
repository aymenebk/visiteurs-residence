// 002:T009 — contract suite for the 6 endpoints of feature 002. Runs against the mock and the real
// backend (002:T018):
//   npm run test:contract -- --target=mock
//   npm run test:contract -- --target=real   (backend migrated + seeded: npm run db:seed -w backend)
// The real database is not reset between runs: every test that writes uses a fresh random plate,
// and the seeded plates (1234567.123.16, 7654321.456.16) are only read.
// Includes the three behaviours settled on 2026-12-03 (rules-and-errors.md).
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import type { EntryRequest, ExitRequest } from "../../src";
import { baseUrl, client, expectProblem, newDeviceId, resetTarget } from "./target";

const KNOWN = "1234567.123.16";
const PRESENT = "7654321.456.16";

const digits = (n: number) =>
  Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
/** A standard plate nobody has used yet. */
const newPlate = () => `${digits(7)}.${digits(3)}.${digits(2)}`;
/** A non-standard plate (letters), unique per call. */
const newForeignPlate = () => `TEST.${digits(6)}`;

const JPEG = () =>
  new Blob(
    [new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9])],
    {
      type: "image/jpeg",
    },
  );
const NOT_JPEG = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/jpeg" });

const timing = (over: Partial<EntryRequest> = {}) => ({
  idempotencyKey: randomUUID(),
  capturedAt: new Date().toISOString(),
  capturedOffline: false,
  sentAt: new Date().toISOString(),
  ...over,
});

const entry = (over: Partial<EntryRequest> = {}): EntryRequest => ({
  ...timing(),
  plate: newPlate(),
  plateNonStandardConfirmed: false,
  bloc: 5,
  apartment: 12,
  withoutPhoto: true,
  closePreviousOpenVisit: false,
  ...over,
});

const exit = (plate: string, over: Partial<ExitRequest> = {}): ExitRequest => ({
  ...timing(),
  plate,
  plateNonStandardConfirmed: false,
  withoutPhoto: true,
  recordWithoutEntry: false,
  ...over,
});

let guardToken: string;
let guardId: string;
const guard = () => client(guardToken);

async function supervisor() {
  const session = await client().supervisorLogin({
    password: "Responsable01",
    deviceId: newDeviceId(),
  });
  return client(session.token);
}

/** Multipart request built by hand, to send what the typed client would refuse. */
async function rawItem(path: string, data: unknown, photo?: Blob, token = guardToken) {
  const form = new FormData();
  form.append("data", typeof data === "string" ? data : JSON.stringify(data));
  if (photo) form.append("photo", photo, "plate.jpg");
  const response = await fetch(`${baseUrl}/v1${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
  };
}

beforeEach(async () => {
  await resetTarget();
  const session = await client().guardLogin({
    identifier: "g01",
    password: "Gardien01",
    deviceId: newDeviceId(),
  });
  guardToken = session.token;
  guardId = session.guard!.id;
});

describe("POST /vehicles/lookup", () => {
  it("returns a known vehicle with its history, most recent first (seed)", async () => {
    const record = await guard().lookupVehicle({ plate: KNOWN });
    expect(record.plate).toBe(KNOWN);
    expect(record.status).toBe("exited");
    expect(record.openVisit).toBeNull();
    expect(record.lastDestination).toEqual({ bloc: 5, apartment: 12 });
    expect(record.history.length).toBeGreaterThanOrEqual(3);
    const times = record.history.map((v) => Date.parse(v.entry.at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("shows a vehicle inside with its open visit (seed)", async () => {
    const record = await guard().lookupVehicle({ plate: PRESENT });
    expect(record.status).toBe("present");
    expect(record.openVisit).toMatchObject({ bloc: 9, apartment: 41, exit: null });
  });

  it("normalizes the plate before looking it up (spaces, dashes)", async () => {
    const record = await guard().lookupVehicle({ plate: "1234567 123-16" });
    expect(record.plate).toBe(KNOWN);
  });

  it("answers 404 VEHICLE_NOT_FOUND for an unknown plate", async () => {
    await expectProblem(guard().lookupVehicle({ plate: newPlate() }), 404, "VEHICLE_NOT_FOUND");
  });

  it("answers 404 for a vehicle with only a « sortie sans entrée » (decision 1, 2026-12-03)", async () => {
    const plate = newPlate();
    const result = await guard().registerExit({ data: exit(plate, { recordWithoutEntry: true }) });
    expect(result.status).toBe(201);
    await expectProblem(guard().lookupVehicle({ plate }), 404, "VEHICLE_NOT_FOUND");
  });

  it("is allowed to the Responsable too", async () => {
    const record = await (await supervisor()).lookupVehicle({ plate: KNOWN });
    expect(record.plate).toBe(KNOWN);
  });
});

describe("POST /visits/entries", () => {
  it("opens a visit « sans photo » (201)", async () => {
    const data = entry({ plate: newPlate().replace(/\./g, " ") });
    const result = await guard().registerEntry({ data });
    expect(result.status).toBe(201);
    if (result.status === 202) throw new Error("unexpected quarantine");
    const { visit } = result;
    expect(visit.plate).toBe(data.plate.replace(/ /g, "."));
    expect(visit).toMatchObject({ bloc: 5, apartment: 12, exit: null, closedOnReentry: false });
    expect(visit.entry).toMatchObject({ withoutPhoto: true, hasPhoto: false, offline: false });
    expect(visit.entry.guard).toEqual({ id: guardId, identifier: "g01" });
  });

  it("opens a visit with a photo (201, hasPhoto)", async () => {
    const result = await guard().registerEntry({
      data: entry({ withoutPhoto: false }),
      photo: JPEG(),
    });
    expect(result.status).toBe(201);
    if (result.status === 202) throw new Error("unexpected quarantine");
    expect(result.visit.entry).toMatchObject({ hasPhoto: true, withoutPhoto: false });
  });

  it("replays the same request as 200 with the same visit (decision 2)", async () => {
    const data = entry();
    const first = await guard().registerEntry({ data });
    const again = await guard().registerEntry({ data });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    if (first.status === 202 || again.status === 202) throw new Error("unexpected quarantine");
    expect(again.visit.id).toBe(first.visit.id);
  });

  it("refuses the same key for a different request (422 IDEMPOTENCY_KEY_REUSED)", async () => {
    const data = entry();
    await guard().registerEntry({ data });
    await expectProblem(
      guard().registerEntry({ data: { ...data, apartment: 13 } }),
      422,
      "IDEMPOTENCY_KEY_REUSED",
    );
  });

  it("refuses a second entry while a visit is open (409 VISIT_ALREADY_OPEN + openVisit)", async () => {
    const plate = newPlate();
    const first = await guard().registerEntry({ data: entry({ plate }) });
    if (first.status === 202) throw new Error("unexpected quarantine");
    const error = await expectProblem(
      guard().registerEntry({ data: entry({ plate }) }),
      409,
      "VISIT_ALREADY_OPEN",
    );
    expect((error.problem as { openVisit?: { id: string } }).openVisit?.id).toBe(first.visit.id);
  });

  it("closes the forgotten visit when the guard confirms (closePreviousOpenVisit, US4)", async () => {
    const plate = newPlate();
    const first = await guard().registerEntry({ data: entry({ plate }) });
    const second = await guard().registerEntry({
      data: entry({ plate, bloc: 7, apartment: 3, closePreviousOpenVisit: true }),
    });
    expect(second.status).toBe(201);
    if (first.status === 202) throw new Error("unexpected quarantine");
    const record = await guard().lookupVehicle({ plate });
    expect(record.status).toBe("present");
    expect(record.lastDestination).toEqual({ bloc: 7, apartment: 3 });
    const closed = record.history.find((v) => v.id === first.visit.id);
    expect(closed?.closedOnReentry).toBe(true);
    expect(closed?.exit?.hasPhoto).toBe(false);
  });

  it("needs a confirmation for a non-standard plate (422), then flags it", async () => {
    const plate = newForeignPlate();
    await expectProblem(
      guard().registerEntry({ data: entry({ plate }) }),
      422,
      "PLATE_NONSTANDARD_UNCONFIRMED",
    );
    const result = await guard().registerEntry({
      data: entry({ plate, plateNonStandardConfirmed: true }),
    });
    expect(result.status).toBe(201);
    if (result.status === 202) throw new Error("unexpected quarantine");
    expect(result.visit.plateNonStandard).toBe(true);
  });

  it("requires a photo unless « sans photo » (400 PHOTO_REQUIRED)", async () => {
    await expectProblem(
      guard().registerEntry({ data: entry({ withoutPhoto: false }) }),
      400,
      "PHOTO_REQUIRED",
    );
  });

  it("refuses a photo that is not a JPEG (400 PHOTO_INVALID)", async () => {
    await expectProblem(
      guard().registerEntry({ data: entry({ withoutPhoto: false }), photo: NOT_JPEG() }),
      400,
      "PHOTO_INVALID",
    );
  });

  it("refuses a photo sent with withoutPhoto = true (decision 3: 400, field photo)", async () => {
    const response = await rawItem("/visits/entries", entry({ withoutPhoto: true }), JPEG());
    expect(response.status).toBe(400);
    expect(response.body["code"]).toBe("VALIDATION_FAILED");
    expect(response.body["fields"]).toEqual([expect.objectContaining({ path: "photo" })]);
  });

  it("refuses Bloc 12, Apartment 43 and invalid JSON (400 VALIDATION_FAILED)", async () => {
    for (const data of [entry({ bloc: 12 }), entry({ apartment: 43 }), "{not json"]) {
      const response = await rawItem("/visits/entries", data);
      expect(response.status).toBe(400);
      expect(response.body["code"]).toBe("VALIDATION_FAILED");
    }
  });

  it("refuses an online item made by another guard (422 ATTRIBUTION_REJECTED)", async () => {
    await expectProblem(
      guard().registerEntry({ data: entry({ madeByGuardId: randomUUID() }) }),
      422,
      "ATTRIBUTION_REJECTED",
    );
  });

  it("quarantines an offline item that breaks a rule (202), replayed unchanged", async () => {
    const plate = newPlate();
    await guard().registerEntry({ data: entry({ plate }) });
    const data = entry({ plate, capturedOffline: true });
    const first = await guard().registerEntry({ data });
    expect(first).toMatchObject({
      status: 202,
      quarantined: { status: "quarantined", reason: "VISIT_ALREADY_OPEN" },
    });
    const again = await guard().registerEntry({ data });
    expect(again).toEqual(first);
  });

  it("is refused to the Responsable (403) and without a session (401)", async () => {
    await expectProblem(
      (await supervisor()).registerEntry({ data: entry() }),
      403,
      "FORBIDDEN_ROLE",
    );
    await expectProblem(client().registerEntry({ data: entry() }), 401, "UNAUTHENTICATED");
  });
});

describe("POST /visits/exits", () => {
  it("closes the open visit (200) with the exit movement; replay is 200 too", async () => {
    const plate = newPlate();
    await guard().registerEntry({ data: entry({ plate }) });
    const data = exit(plate, { withoutPhoto: false });
    const first = await guard().registerExit({ data, photo: JPEG() });
    expect(first.status).toBe(200);
    if (first.status !== 200) throw new Error("expected a closed visit");
    expect(first.visit.exit).toMatchObject({ hasPhoto: true, offline: false });
    expect(first.visit.exit?.guard.identifier).toBe("g01");
    const again = await guard().registerExit({ data, photo: JPEG() });
    expect(again.status).toBe(200);
  });

  it("answers 404 NO_OPEN_VISIT when nothing is open and no « sortie sans entrée » is asked", async () => {
    await expectProblem(guard().registerExit({ data: exit(newPlate()) }), 404, "NO_OPEN_VISIT");
  });

  it("records a « sortie sans entrée » (201); its replay is 201 again (decision 2)", async () => {
    const plate = newPlate();
    const data = exit(plate, { recordWithoutEntry: true });
    const first = await guard().registerExit({ data });
    expect(first.status).toBe(201);
    if (first.status !== 201) throw new Error("expected an exit without entry");
    expect(first.exitWithoutEntry).toMatchObject({ plate, guard: { identifier: "g01" } });
    const again = await guard().registerExit({ data });
    expect(again).toEqual(first);
  });

  it("quarantines an offline exit earlier than the entry (202 EXIT_BEFORE_ENTRY)", async () => {
    const plate = newPlate();
    await guard().registerEntry({ data: entry({ plate }) });
    const result = await guard().registerExit({
      data: exit(plate, {
        capturedOffline: true,
        capturedAt: new Date(Date.now() - 3600 * 1000).toISOString(),
      }),
    });
    expect(result).toMatchObject({ status: 202, quarantined: { reason: "EXIT_BEFORE_ENTRY" } });
  });
});

describe("GET /visits/present", () => {
  it("lists the open visits, oldest first, and drops a vehicle once it left", async () => {
    const plate = newPlate();
    await guard().registerEntry({ data: entry({ plate }) });
    let present = await guard().listPresentVisits();
    expect(present.count).toBe(present.items.length);
    expect(present.items.map((v) => v.plate)).toEqual(expect.arrayContaining([PRESENT, plate]));
    expect(present.items.every((v) => v.exit === null)).toBe(true);
    const times = present.items.map((v) => Date.parse(v.entry.at));
    expect([...times].sort((a, b) => a - b)).toEqual(times);

    await guard().registerExit({ data: exit(plate) });
    present = await guard().listPresentVisits();
    expect(present.items.map((v) => v.plate)).not.toContain(plate);
  });

  it("is allowed to the Responsable too", async () => {
    const present = await (await supervisor()).listPresentVisits();
    expect(present.items.map((v) => v.plate)).toContain(PRESENT);
  });
});

describe("GET /blocs", () => {
  it("lists Blocs 01–11, never cached (Cache-Control: no-store)", async () => {
    const blocs = await guard().listBlocs();
    expect(blocs.map((b) => b.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const response = await fetch(`${baseUrl}/v1/blocs`, {
      headers: { Authorization: `Bearer ${guardToken}` },
    });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
});

describe("POST /calls", () => {
  const call = (over: Record<string, unknown> = {}) => ({ ...timing(), bloc: 5, ...over });

  it("records a call (201); replay is 200; same key, other call → 422", async () => {
    const data = call({ reason: "Livraison" });
    expect(await guard().recordCall(data)).toEqual({ status: 201 });
    expect(await guard().recordCall(data)).toEqual({ status: 200 });
    await expectProblem(guard().recordCall({ ...data, bloc: 6 }), 422, "IDEMPOTENCY_KEY_REUSED");
  });

  it("accepts a known vehicle and refuses an unknown one (400, field vehicleId)", async () => {
    const known = await guard().lookupVehicle({ plate: KNOWN });
    expect(await guard().recordCall(call({ vehicleId: known.vehicleId }))).toEqual({ status: 201 });
    const error = await expectProblem(
      guard().recordCall(call({ vehicleId: randomUUID() })),
      400,
      "VALIDATION_FAILED",
    );
    expect((error.problem as { fields?: { path: string }[] }).fields?.[0]?.path).toBe("vehicleId");
  });

  it("is refused to the Responsable (403)", async () => {
    await expectProblem((await supervisor()).recordCall(call()), 403, "FORBIDDEN_ROLE");
  });
});
