// 005:T010 — contract suite for what feature 005 adds or makes precise: the quarantined-item
// detail and the replay semantics of 002's endpoints for offline items. Runs against the mock and
// the real backend (005:T015):
//   npm run test:contract -- --target=mock
//   npm run test:contract -- --target=real
// Tests that need the mock's own controls (network switch, fixed quarantine plate) use mockOnly.
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import type { EntryRequest, ExitRequest } from "../../src";
import {
  baseUrl,
  client,
  expectProblem,
  mockOnly,
  newDeviceId,
  rawRequest,
  resetTarget,
} from "./target";

const digits = (n: number) =>
  Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
const newPlate = () => `${digits(7)}.${digits(3)}.${digits(2)}`;

const JPEG = () =>
  new Blob(
    [new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9])],
    { type: "image/jpeg" },
  );

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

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

/** An item captured offline 5 minutes ago and sent now, signed by the signed-in guard. */
const offlineTiming = (over: Record<string, unknown> = {}) => ({
  idempotencyKey: randomUUID(),
  capturedAt: minutesAgo(5),
  capturedOffline: true,
  sentAt: new Date().toISOString(),
  madeByGuardId: guardId,
  ...over,
});

const entry = (over: Partial<EntryRequest> = {}): EntryRequest => ({
  ...offlineTiming(),
  plate: newPlate(),
  plateNonStandardConfirmed: false,
  bloc: 5,
  apartment: 12,
  withoutPhoto: true,
  closePreviousOpenVisit: false,
  ...over,
});

const exit = (plate: string, over: Partial<ExitRequest> = {}): ExitRequest => ({
  ...offlineTiming(),
  plate,
  plateNonStandardConfirmed: false,
  withoutPhoto: true,
  recordWithoutEntry: false,
  ...over,
});

/** Opens a visit online, then sends an offline exit dated BEFORE it: always quarantined. */
async function quarantineAnExit(over: Partial<ExitRequest> = {}, photo?: Blob) {
  const plate = newPlate();
  await guard().registerEntry({
    data: {
      ...entry({ plate }),
      capturedOffline: false,
      capturedAt: new Date().toISOString(),
      madeByGuardId: undefined,
    },
  });
  const data = exit(plate, { capturedAt: minutesAgo(60), ...over });
  const result = await guard().registerExit({ data, photo });
  if (result.status !== 202) throw new Error(`expected a quarantine, got ${result.status}`);
  return { plate, data, quarantineId: result.quarantined.quarantineId };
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

describe("GET /quarantined-items/{id}", () => {
  it("gives the Responsable the detail of a quarantined offline exit", async () => {
    const { data, quarantineId } = await quarantineAnExit();
    const item = await (await supervisor()).getQuarantinedItem(quarantineId);
    expect(item).toMatchObject({
      id: quarantineId,
      kind: "exit",
      reason: "EXIT_BEFORE_ENTRY",
      madeBy: { id: guardId, identifier: "g01" },
      submittedBy: { id: guardId, identifier: "g01" },
      capturedAt: data.capturedAt,
      photo: null,
    });
    expect(item.payload).toMatchObject({ idempotencyKey: data.idempotencyKey, plate: data.plate });
    expect(item.reviewItemId).toMatch(/^[0-9a-f-]{36}$/);
    expect(Date.parse(item.receivedAt)).not.toBeNaN();
  });

  it("links the photo of the item when it had one", async () => {
    const { quarantineId } = await quarantineAnExit({ withoutPhoto: false }, JPEG());
    const item = await (await supervisor()).getQuarantinedItem(quarantineId);
    expect(item.photo).toMatchObject({
      thumbUrl: expect.any(String) as string,
      fullUrl: expect.any(String) as string,
      expiresAt: expect.any(String) as string,
    });
  });

  it("keeps an item whose author is unknown: ATTRIBUTION_REJECTED, madeBy null", async () => {
    const result = await guard().registerEntry({ data: entry({ madeByGuardId: randomUUID() }) });
    expect(result).toMatchObject({ status: 202, quarantined: { reason: "ATTRIBUTION_REJECTED" } });
    if (result.status !== 202) throw new Error("expected a quarantine");
    const item = await (await supervisor()).getQuarantinedItem(result.quarantined.quarantineId);
    expect(item).toMatchObject({
      kind: "entry",
      reason: "ATTRIBUTION_REJECTED",
      madeBy: null,
      submittedBy: { id: guardId },
    });
  });

  it("reports a small clock offset when the phone clock is right", async () => {
    const { quarantineId } = await quarantineAnExit();
    const item = await (await supervisor()).getQuarantinedItem(quarantineId);
    expect(Math.abs(item.clockOffsetSeconds ?? 0)).toBeLessThan(60);
  });

  it("reports about 10 minutes when the phone clock at send time is 10 minutes behind", async () => {
    const { quarantineId } = await quarantineAnExit({ sentAt: minutesAgo(10) });
    const item = await (await supervisor()).getQuarantinedItem(quarantineId);
    // Threshold of the drift review item is 5 minutes (research D-3).
    expect(item.clockOffsetSeconds).toBeGreaterThan(540);
    expect(item.clockOffsetSeconds).toBeLessThan(660);
  });

  it("answers 404 QUARANTINED_ITEM_NOT_FOUND for an unknown id", async () => {
    await expectProblem(
      (await supervisor()).getQuarantinedItem(randomUUID()),
      404,
      "QUARANTINED_ITEM_NOT_FOUND",
    );
  });

  it("answers 400 VALIDATION_FAILED for an id that is not a UUID", async () => {
    const session = await client().supervisorLogin({
      password: "Responsable01",
      deviceId: newDeviceId(),
    });
    const response = await fetch(`${baseUrl}/v1/quarantined-items/not-a-uuid`, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    expect(response.status).toBe(400);
  });

  it("is refused to a guard (403) and without a session (401)", async () => {
    const { quarantineId } = await quarantineAnExit();
    await expectProblem(guard().getQuarantinedItem(quarantineId), 403, "FORBIDDEN_ROLE");
    await expectProblem(client().getQuarantinedItem(quarantineId), 401, "UNAUTHENTICATED");
  });
});

describe("replay of offline items on 002's endpoints (201 / 200 / 202)", () => {
  it("applies an offline entry at its capture time (201), replay is 200 with the same visit", async () => {
    const data = entry();
    const first = await guard().registerEntry({ data });
    expect(first.status).toBe(201);
    if (first.status === 202) throw new Error("unexpected quarantine");
    expect(first.visit.entry).toMatchObject({ offline: true, guard: { id: guardId } });
    expect(Date.parse(first.visit.entry.at)).toBe(Date.parse(data.capturedAt));
    const again = await guard().registerEntry({ data });
    expect(again.status).toBe(200);
    if (again.status === 202) throw new Error("unexpected quarantine");
    expect(again.visit.id).toBe(first.visit.id);
  });

  it("applies an offline exit at its capture time (200), replay is 200", async () => {
    const plate = newPlate();
    await guard().registerEntry({ data: entry({ plate, capturedAt: minutesAgo(30) }) });
    const data = exit(plate, { capturedAt: minutesAgo(10) });
    const first = await guard().registerExit({ data });
    expect(first.status).toBe(200);
    if (first.status !== 200) throw new Error("expected a closed visit");
    expect(first.visit.exit).toMatchObject({ offline: true });
    expect(Date.parse(first.visit.exit!.at)).toBe(Date.parse(data.capturedAt));
    expect((await guard().registerExit({ data })).status).toBe(200);
  });

  it("replays an offline « sortie sans entrée » as 201 again", async () => {
    const data = exit(newPlate(), { recordWithoutEntry: true });
    const first = await guard().registerExit({ data });
    expect(first.status).toBe(201);
    expect(await guard().registerExit({ data })).toEqual(first);
  });

  it("treats a resend with a fresh sentAt as the same item (the engine sets it on every send)", async () => {
    const data = entry();
    const first = await guard().registerEntry({ data });
    expect(first.status).toBe(201);
    if (first.status === 202) throw new Error("unexpected quarantine");
    const again = await guard().registerEntry({
      data: { ...data, sentAt: new Date(Date.now() + 30_000).toISOString() },
    });
    expect(again.status).toBe(200);
    if (again.status === 202) throw new Error("unexpected quarantine");
    expect(again.visit.id).toBe(first.visit.id);
    const call = { ...offlineTiming(), bloc: 5 };
    expect(await guard().recordCall(call)).toEqual({ status: 201 });
    expect(
      await guard().recordCall({ ...call, sentAt: new Date(Date.now() + 30_000).toISOString() }),
    ).toEqual({ status: 200 });
  });

  it("replays a quarantine as the same 202, with the same quarantine id", async () => {
    const { data, quarantineId } = await quarantineAnExit();
    const again = await guard().registerExit({ data });
    expect(again).toMatchObject({ status: 202, quarantined: { quarantineId } });
  });

  it("records an offline call (201), replay is 200", async () => {
    const data = { ...offlineTiming(), bloc: 5, reason: "Livraison" };
    expect(await guard().recordCall(data)).toEqual({ status: 201 });
    expect(await guard().recordCall(data)).toEqual({ status: 200 });
  });

  it("refuses the same key for another request even offline (422 IDEMPOTENCY_KEY_REUSED)", async () => {
    const data = entry();
    await guard().registerEntry({ data });
    await expectProblem(
      guard().registerEntry({ data: { ...data, apartment: 13 } }),
      422,
      "IDEMPOTENCY_KEY_REUSED",
    );
  });

  it("refuses a rule violation online (409) but keeps it offline (202), never lost", async () => {
    const plate = newPlate();
    await guard().registerEntry({ data: entry({ plate }) });
    await expectProblem(
      guard().registerEntry({ data: entry({ plate, capturedOffline: false }) }),
      409,
      "VISIT_ALREADY_OPEN",
    );
    expect((await guard().registerEntry({ data: entry({ plate }) })).status).toBe(202);
  });
});

describe("mock controls for the offline queue (mock only)", () => {
  mockOnly("always quarantines the plate 0000000.000.00 when sent offline", async () => {
    const result = await guard().registerEntry({ data: entry({ plate: "0000000.000.00" }) });
    expect(result.status).toBe(202);
    // The same plate sent online is an ordinary plate.
    const online = await guard().registerEntry({
      data: entry({
        plate: "0000000.000.00",
        capturedOffline: false,
        capturedAt: new Date().toISOString(),
        madeByGuardId: undefined,
      }),
    });
    expect(online.status).toBe(201);
  });

  mockOnly("drops every connection while the network is down, then recovers", async () => {
    const control = (down: boolean) =>
      fetch(`${baseUrl}/v1/__mock/network?down=${down}`, { method: "POST" });
    expect((await control(true)).status).toBe(200);
    try {
      await expect(guard().lookupVehicle({ plate: newPlate() })).rejects.toThrow();
      await expect(fetch(`${baseUrl}/v1/auth/session`)).rejects.toThrow();
    } finally {
      expect((await control(false)).status).toBe(200);
    }
    await expectProblem(guard().lookupVehicle({ plate: newPlate() }), 404, "VEHICLE_NOT_FOUND");
  });

  mockOnly("refuses a network switch that is neither true nor false", async () => {
    const response = await rawRequest("POST", "/__mock/network?down=maybe");
    expect(response.status).toBe(400);
  });
});
