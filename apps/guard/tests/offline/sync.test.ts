// 005:T017 — the sync engine and its scheduler: FIFO, single flight, backoff, quarantine, crash
// recovery. The queue runs on node:sqlite behind the SqlDriver; the server is a scripted fake for the
// failure cases and the in-process contract mock (with its network switch) for the real round trip.
import { randomUUID } from "node:crypto";

import { ApiError, NetworkError, type EntryResult, type ExitResult } from "@visiteurs/contract";

import { OfflineCapture } from "../../src/offline/capture/capture";
import type { PhotoStore } from "../../src/offline/capture/photoStore";
import { migrate } from "../../src/offline/db/migrations";
import { OfflineQueue } from "../../src/offline/db/queue";
import { defaultBackoff, SyncEngine, type SyncApi } from "../../src/offline/sync/engine";
import { createSyncScheduler } from "../../src/offline/sync/scheduler";
import { setupMock } from "../support/mockApi";
import { openTestDatabase, type TestDriver } from "../support/sqliteDriver";

const GUARD = "00000000-0000-4000-8000-000000000001";
const PHOTO = { uri: "file:///cache/photo.jpg", name: "photo.jpg", type: "image/jpeg" };

class FakePhotos implements PhotoStore {
  files = new Map<string, string>();
  failRemove = false;
  save(sourceUri: string, key: string): Promise<string> {
    const stored = `documents/offline-photos/${key}.jpg`;
    this.files.set(stored, sourceUri);
    return Promise.resolve(stored);
  }
  remove(stored: string): Promise<void> {
    if (this.failRemove) return Promise.reject(new Error("locked"));
    this.files.delete(stored);
    return Promise.resolve();
  }
}

let db: TestDriver;
let queue: OfflineQueue;
let photos: FakePhotos;
let capture: OfflineCapture;
let clock: number;

beforeEach(async () => {
  db = openTestDatabase();
  await migrate(db);
  queue = new OfflineQueue(db);
  photos = new FakePhotos();
  capture = new OfflineCapture(queue, photos);
  clock = Date.parse("2026-12-08T12:00:00.000Z");
});
afterEach(() => db.close());

const entry = (plate: string, withPhoto = true) =>
  capture.entry(
    {
      idempotencyKey: randomUUID(),
      capturedAt: "2026-12-08T11:00:00.000Z",
      plate,
      plateNonStandardConfirmed: false,
      bloc: 5,
      apartment: 12,
      withoutPhoto: !withPhoto,
      closePreviousOpenVisit: false,
    },
    { guardId: GUARD, photo: withPhoto ? PHOTO : null },
  );

const exit = (plate: string) =>
  capture.exit(
    {
      idempotencyKey: randomUUID(),
      capturedAt: "2026-12-08T11:30:00.000Z",
      plate,
      plateNonStandardConfirmed: false,
      withoutPhoto: true,
      recordWithoutEntry: false,
    },
    { guardId: GUARD, photo: null },
  );

const call = (bloc: number) =>
  capture.call(
    { idempotencyKey: randomUUID(), capturedAt: "2026-12-08T11:40:00.000Z", bloc },
    { guardId: GUARD },
  );

const VISIT = { id: randomUUID() } as unknown as Extract<EntryResult, { status: 201 }>["visit"];
const QUARANTINED = { status: "quarantined", quarantineId: randomUUID(), reason: "NO_OPEN_VISIT" };

/** A scripted server: records what it receives; `next` decides each answer. */
function fakeApi(next: (call: string, body: { idempotencyKey: string }) => unknown) {
  const received: { call: string; key: string; sentAt: string; photo: boolean }[] = [];
  const answer = (
    name: string,
    data: { idempotencyKey: string; sentAt: string },
    photo?: unknown,
  ) => {
    received.push({ call: name, key: data.idempotencyKey, sentAt: data.sentAt, photo: !!photo });
    return next(name, data);
  };
  const api: SyncApi = {
    registerEntry: ({ data, photo }) =>
      Promise.resolve(answer("entry", data, photo) as EntryResult),
    registerExit: ({ data, photo }) => Promise.resolve(answer("exit", data, photo) as ExitResult),
    recordCall: (data) => Promise.resolve(answer("call", data) as { status: 201 }),
  };
  return { api, received };
}

const engineFor = (api: SyncApi, over: Partial<ConstructorParameters<typeof SyncEngine>[0]> = {}) =>
  new SyncEngine({
    queue,
    photos,
    run: (request) => request(api),
    readPhoto: (uri) => ({ ...PHOTO, uri }),
    now: () => clock,
    ...over,
  });

const problem = (status: number, code: string) =>
  new ApiError(status, { type: "about:blank", title: code, status, code });

describe("a pass over the queue", () => {
  it("sends in capture order, with a fresh sentAt, and deletes rows and photo files", async () => {
    const a = await entry("1111111.111.16");
    const b = await call(5);
    const c = await exit("1111111.111.16");
    const server = fakeApi((name) => {
      if (name === "call") return { status: 201 };
      return name === "entry" ? { status: 201, visit: VISIT } : { status: 200, visit: VISIT };
    });

    const report = await engineFor(server.api).sync();

    expect(report).toEqual({ synced: 3, quarantined: 0, stoppedBy: null });
    expect(server.received.map((r) => r.key)).toEqual([
      a.idempotencyKey,
      b.idempotencyKey,
      c.idempotencyKey,
    ]);
    expect(server.received.every((r) => r.sentAt === new Date(clock).toISOString())).toBe(true);
    expect(server.received[0]!.photo).toBe(true); // the entry carries its photo
    expect(await queue.countByStatus()).toMatchObject({ pending: 0, sending: 0, synced: 0 });
    expect(photos.files.size).toBe(0);
  });

  it("reports an empty queue", async () => {
    const report = await engineFor(fakeApi(() => ({})).api).sync();
    expect(report).toEqual({ synced: 0, quarantined: 0, stoppedBy: "empty-queue" });
  });

  it("keeps the order on a failure: the failed item and those after it wait", async () => {
    const a = await call(1);
    const b = await call(2);
    const c = await call(3);
    let n = 0;
    const server = fakeApi(() => {
      if (++n === 2) throw new NetworkError(new TypeError("down"));
      return { status: 201 };
    });

    const report = await engineFor(server.api).sync();

    expect(report).toEqual({ synced: 1, quarantined: 0, stoppedBy: "network" });
    expect(server.received).toHaveLength(2); // c was never tried
    expect(await queue.get(a.idempotencyKey)).toBeUndefined();
    expect(await queue.get(b.idempotencyKey)).toMatchObject({ status: "pending", attempts: 1 });
    expect(await queue.get(c.idempotencyKey)).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("resends a failed item with the same idempotency key", async () => {
    const a = await call(1);
    let fail = true;
    const server = fakeApi(() => {
      if (fail) throw new NetworkError(new TypeError("down"));
      return { status: 201 };
    });
    const engine = engineFor(server.api);
    await engine.sync();
    fail = false;
    clock += 60_000;
    await engine.sync();

    expect(server.received.map((r) => r.key)).toEqual([a.idempotencyKey, a.idempotencyKey]);
    expect(await queue.get(a.idempotencyKey)).toBeUndefined();
  });
});

describe("single flight", () => {
  it("joins a pass that is running instead of starting a second one", async () => {
    await call(1);
    await call(2);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const server = fakeApi(() => ({ status: 201 }));
    const slow: SyncApi = {
      ...server.api,
      recordCall: async (body) => {
        await gate;
        return server.api.recordCall(body);
      },
    };
    const engine = engineFor(slow);

    const first = engine.sync();
    const second = engine.sync();
    expect(second).toBe(first);
    expect(engine.getStatus().syncing).toBe(true);
    release();
    await first;

    expect(server.received).toHaveLength(2); // each item sent once
    expect(engine.getStatus().syncing).toBe(false);
  });
});

describe("backoff", () => {
  it("does not wait an hour when the phone's clock is set back by an hour", async () => {
    await call(1);
    let calls = 0;
    const server = fakeApi(() => {
      calls++;
      throw problem(503, "UNAVAILABLE");
    });
    const engine = engineFor(server.api);
    await engine.sync();
    clock -= 3_600_000;
    await engine.sync();
    expect(calls).toBe(2);
  });

  it("waits after a failure, unless forced; grows with the attempts", async () => {
    const a = await call(1);
    let calls = 0;
    const server = fakeApi(() => {
      calls++;
      throw problem(503, "UNAVAILABLE");
    });
    const engine = engineFor(server.api);

    expect((await engine.sync()).stoppedBy).toBe("error");
    expect(calls).toBe(1);
    expect((await engine.sync()).stoppedBy).toBe("backoff"); // too early: 2 s not over
    expect(calls).toBe(1);

    clock += 2_000;
    await engine.sync(); // second failure: now waits 4 s
    expect(calls).toBe(2);
    clock += 3_000;
    expect((await engine.sync()).stoppedBy).toBe("backoff");

    await engine.sync({ force: true }); // the network came back: no waiting
    expect(calls).toBe(3);
    expect(await queue.get(a.idempotencyKey)).toMatchObject({
      status: "pending",
      attempts: 3,
      lastError: "UNAVAILABLE",
    });
    expect(engine.getStatus().lastError).toBe("UNAVAILABLE");
  });

  it("is capped at 60 s", () => {
    expect([1, 2, 3, 4].map(defaultBackoff)).toEqual([2_000, 4_000, 8_000, 16_000]);
    expect(defaultBackoff(20)).toBe(60_000);
  });

  it("clears the error and the wait after a successful pass", async () => {
    await call(1);
    let fail = true;
    const server = fakeApi(() => {
      if (fail) throw new NetworkError(new TypeError("down"));
      return { status: 201 };
    });
    const engine = engineFor(server.api);
    await engine.sync();
    expect(engine.getStatus().lastError).toBe("Network unreachable");
    fail = false;
    clock += 60_000;
    await engine.sync();
    expect(engine.getStatus()).toMatchObject({ lastError: null, lastSuccessAt: clock });
  });
});

describe("what the server answers", () => {
  it("202: the item is quarantined, its row kept for the guard, its photo file deleted", async () => {
    const a = await entry("0000000.000.00");
    const server = fakeApi(() => ({ status: 202, quarantined: QUARANTINED }));

    const report = await engineFor(server.api).sync();

    expect(report).toEqual({ synced: 0, quarantined: 1, stoppedBy: null });
    expect(await queue.get(a.idempotencyKey)).toMatchObject({
      status: "quarantined",
      photoPath: null,
      serverResult: QUARANTINED,
    });
    expect(photos.files.size).toBe(0);
  });

  it("a 4xx other than 202 is kept as pending with its code, and blocks what follows", async () => {
    const a = await call(1);
    const b = await call(2);
    const server = fakeApi(() => {
      throw problem(422, "VALIDATION_FAILED");
    });

    const report = await engineFor(server.api).sync();

    expect(report.stoppedBy).toBe("error");
    expect(await queue.get(a.idempotencyKey)).toMatchObject({
      status: "pending",
      lastError: "VALIDATION_FAILED",
    });
    expect(await queue.get(b.idempotencyKey)).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("401: stops as « auth », nothing is lost, and the next trigger may try at once", async () => {
    const a = await call(1);
    let signedIn = false;
    const server = fakeApi(() => {
      if (!signedIn) throw problem(401, "SESSION_EXPIRED");
      return { status: 201 };
    });
    const engine = engineFor(server.api);

    expect((await engine.sync()).stoppedBy).toBe("auth");
    signedIn = true;
    expect((await engine.sync()).synced).toBe(1); // no backoff after an auth failure
    expect(await queue.get(a.idempotencyKey)).toBeUndefined();
  });

  it("a photo file that cannot be deleted does not fail the item", async () => {
    await entry("1111111.111.16");
    photos.failRemove = true;
    const server = fakeApi(() => ({ status: 201, visit: VISIT }));
    const report = await engineFor(server.api).sync();
    expect(report.synced).toBe(1);
    expect(await queue.countByStatus()).toMatchObject({ pending: 0, sending: 0 });
  });
});

describe("recovery after the app was killed", () => {
  it("puts an interrupted item back at its place; it is sent again with the same key", async () => {
    const a = await call(1);
    const b = await call(2);
    await queue.markSending(a.idempotencyKey); // killed between « sending » and the answer
    const server = fakeApi(() => ({ status: 201 }));
    const engine = engineFor(server.api);

    expect(await engine.recover()).toBe(1);
    await engine.sync();

    expect(server.received.map((r) => r.key)).toEqual([a.idempotencyKey, b.idempotencyKey]);
  });

  it("deletes the photos of items answered just before the kill, and sends nothing again", async () => {
    const synced = await entry("1111111.111.16");
    const refused = await entry("0000000.000.00");
    for (const { idempotencyKey } of [synced, refused]) await queue.markSending(idempotencyKey);
    await queue.markSynced(synced.idempotencyKey, VISIT);
    await queue.markQuarantined(refused.idempotencyKey, QUARANTINED); // killed here
    expect(photos.files.size).toBe(2);
    const server = fakeApi(() => ({ status: 201 }));
    const engine = engineFor(server.api);

    expect(await engine.recover()).toBe(0);
    await engine.sync();

    expect(photos.files.size).toBe(0);
    expect(server.received).toHaveLength(0);
    expect(await queue.get(synced.idempotencyKey)).toBeUndefined();
    expect(await queue.get(refused.idempotencyKey)).toMatchObject({
      status: "quarantined",
      photoPath: null,
    });
  });
});

describe("scheduler", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const make = (online: () => boolean) => {
    const sync = jest.fn().mockResolvedValue({ synced: 0, quarantined: 0, stoppedBy: null });
    return { sync, scheduler: createSyncScheduler({ sync, isOnline: online }) };
  };

  it("runs at start and every 30 s while online", () => {
    const { sync, scheduler } = make(() => true);
    scheduler.start();
    expect(sync).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(30_000);
    expect(sync).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(60_000);
    expect(sync).toHaveBeenCalledTimes(4);
    scheduler.stop();
    jest.advanceTimersByTime(60_000);
    expect(sync).toHaveBeenCalledTimes(4);
  });

  it("does nothing while offline", () => {
    const { sync, scheduler } = make(() => false);
    scheduler.start();
    jest.advanceTimersByTime(120_000);
    expect(sync).not.toHaveBeenCalled();
  });

  it("forces a pass when the network comes back, and runs on foreground", () => {
    let online = false;
    const { sync, scheduler } = make(() => online);
    scheduler.start();
    online = true;
    scheduler.notifyReconnected();
    expect(sync).toHaveBeenLastCalledWith({ force: true });
    scheduler.notifyForeground();
    expect(sync).toHaveBeenLastCalledWith({ force: false });
  });

  it("ignores triggers before it is started", () => {
    const { sync, scheduler } = make(() => true);
    scheduler.notifyReconnected();
    scheduler.notifyForeground();
    expect(sync).not.toHaveBeenCalled();
  });
});

describe("against the contract mock, with its network switch", () => {
  const JPEG = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])], {
    type: "image/jpeg",
  });

  async function mockEngine() {
    const mock = setupMock();
    await mock.store.load();
    const session = await mock.api.guardLogin({
      identifier: "g01",
      password: "Gardien01",
      deviceId: mock.store.getDeviceId(),
    });
    await mock.store.setToken(session.token);
    const engine = new SyncEngine({
      queue,
      photos,
      run: (request) => request(mock.api),
      readPhoto: () => JPEG,
      now: () => clock,
    });
    return { mock, guardId: session.guard!.id, engine };
  }

  const entryOf = (guardId: string, plate: string, bloc: number, key = randomUUID()) =>
    capture.entry(
      {
        idempotencyKey: key,
        capturedAt: new Date(clock - 5 * 60_000).toISOString(),
        plate,
        plateNonStandardConfirmed: false,
        bloc,
        apartment: 7,
        withoutPhoto: false,
        closePreviousOpenVisit: false,
      },
      { guardId, photo: PHOTO },
    );

  it("keeps everything while the network is down, then applies it once it is back", async () => {
    const { mock, guardId, engine } = await mockEngine();
    const a = await entryOf(guardId, "5555555.555.16", 4);
    await call(4);

    mock.setNetworkDown(true);
    const down = await engine.sync();
    expect(down.stoppedBy).toBe("network");
    expect(await queue.countByStatus()).toMatchObject({ pending: 2, synced: 0 });
    expect(photos.files.size).toBe(1);

    mock.setNetworkDown(false);
    const up = await engine.sync({ force: true });
    expect(up).toMatchObject({ synced: 2, quarantined: 0, stoppedBy: null });

    const record = await mock.api.lookupVehicle({ plate: "5555555.555.16" });
    expect(record.openVisit).toMatchObject({ bloc: 4, apartment: 7 });
    expect(record.openVisit!.entry.offline).toBe(true); // flagged as captured offline
    expect(await queue.get(a.idempotencyKey)).toBeUndefined();
    expect(photos.files.size).toBe(0);
  });

  it("applies an item once even if it is sent twice (the phone lost the server's answer)", async () => {
    const { mock, guardId, engine } = await mockEngine();
    const key = randomUUID();
    await entryOf(guardId, "6666666.666.16", 3, key);
    await engine.sync(); // the server applied it
    await entryOf(guardId, "6666666.666.16", 3, key); // the phone never learned: same key again

    const report = await engine.sync();

    expect(report.synced).toBe(1); // the server answers « already applied »
    const present = await mock.api.listPresentVisits();
    expect(present.items.filter((v) => v.plate === "6666666.666.16")).toHaveLength(1);
  });

  it("quarantines an item the server refuses (202) and goes on with the next", async () => {
    const { guardId, engine } = await mockEngine();
    const bad = await entryOf(guardId, "0000000.000.00", 2);
    const good = await call(2);

    const report = await engine.sync();

    expect(report).toMatchObject({ synced: 1, quarantined: 1, stoppedBy: null });
    expect(await queue.get(bad.idempotencyKey)).toMatchObject({
      status: "quarantined",
      photoPath: null,
    });
    expect(await queue.get(good.idempotencyKey)).toBeUndefined();
  });
});
