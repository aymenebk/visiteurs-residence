// 005:T020 — snapshots, refresh, and what the phone knows offline (« déjà présent » from cache + queue).
import { randomUUID } from "node:crypto";

import { ApiError, type Bloc, type VehicleRecord, type Visit } from "@visiteurs/contract";

import { OfflineKnowledge } from "../../src/offline/cache/knowledge";
import {
  CACHE_REFRESH_INTERVAL_MS,
  CacheRefresher,
  createCacheScheduler,
  type CacheApi,
} from "../../src/offline/cache/refresh";
import { OfflineCache, VEHICLE_CACHE_LIMIT } from "../../src/offline/cache/snapshots";
import { migrate } from "../../src/offline/db/migrations";
import { OfflineQueue } from "../../src/offline/db/queue";
import { setupMock } from "../support/mockApi";
import { openTestDatabase, type TestDriver } from "../support/sqliteDriver";

const KNOWN = "1234567.123.16";
const PRESENT = "7654321.456.16";
const GUARD = { id: "00000000-0000-4000-8000-000000000001", identifier: "g01" };

const movement = (at: string) => ({
  at,
  guard: GUARD,
  offline: false,
  withoutPhoto: true,
  hasPhoto: false,
});

function visit(plate: string, over: Partial<Visit> = {}): Visit {
  return {
    id: randomUUID(),
    vehicleId: randomUUID(),
    plate,
    plateNonStandard: false,
    bloc: 5,
    apartment: 12,
    entry: movement("2026-12-08T08:00:00.000Z"),
    exit: null,
    closedOnReentry: false,
    ...over,
  };
}

function record(plate: string, over: Partial<VehicleRecord> = {}): VehicleRecord {
  const last = visit(plate, { exit: movement("2026-12-08T09:00:00.000Z") });
  return {
    vehicleId: last.vehicleId,
    plate,
    plateNonStandard: false,
    status: "exited",
    lastDestination: { bloc: 5, apartment: 12 },
    openVisit: null,
    history: [last],
    ...over,
  };
}

const blocs: Bloc[] = [
  { number: 1, representativeName: "A", representativePhone: "0550000001" },
  { number: 2, representativeName: null, representativePhone: null },
];

let db: TestDriver;
let cache: OfflineCache;
let queue: OfflineQueue;
const clock = { now: 1_000_000 };

beforeEach(async () => {
  db = openTestDatabase();
  await migrate(db);
  cache = new OfflineCache(db);
  queue = new OfflineQueue(db);
  clock.now = 1_000_000;
});
afterEach(() => db.close());

describe("snapshots", () => {
  it("returns null before anything was fetched, then the snapshot with its time", async () => {
    expect(await cache.present()).toBeNull();
    expect(await cache.blocs()).toBeNull();
    await cache.replacePresent([visit(PRESENT)], 123);
    await cache.replaceBlocs(blocs, 456);
    expect((await cache.present())?.fetchedAt).toBe(123);
    expect(await cache.blocs()).toEqual({ data: blocs, fetchedAt: 456 });
  });

  it("remembers that an EMPTY list was fetched (nobody inside is information)", async () => {
    await cache.replacePresent([], 99);
    expect(await cache.present()).toEqual({ data: [], fetchedAt: 99 });
  });

  it("replaces the previous snapshot: what the server no longer lists disappears", async () => {
    await cache.replacePresent([visit("A.1"), visit("B.2")], 1);
    await cache.replacePresent([visit("B.2")], 2);
    expect((await cache.present())?.data.map((v) => v.plate)).toEqual(["B.2"]);
  });

  it("keeps a looked-up vehicle, replaces it on a new lookup, and drops the oldest past the limit", async () => {
    await cache.saveVehicle(record(KNOWN), 10);
    await cache.saveVehicle(record(KNOWN, { lastDestination: { bloc: 9, apartment: 1 } }), 20);
    expect((await cache.vehicle(KNOWN))?.data.lastDestination).toEqual({ bloc: 9, apartment: 1 });
    for (let i = 0; i < VEHICLE_CACHE_LIMIT; i++)
      await cache.saveVehicle(record(`P.${i}`), 100 + i);
    expect(await cache.vehicle(KNOWN)).toBeNull(); // the oldest went
    expect(await cache.vehiclePlates()).toHaveLength(VEHICLE_CACHE_LIMIT);
  });

  it("is dropped entirely by clear() (sign-out)", async () => {
    await cache.replacePresent([visit(PRESENT)], 1);
    await cache.saveVehicle(record(KNOWN), 1);
    await cache.replaceBlocs(blocs, 1);
    await cache.clear();
    expect(await cache.present()).toBeNull();
    expect(await cache.blocs()).toBeNull();
    expect(await cache.vehicle(KNOWN)).toBeNull();
  });
});

describe("refresh", () => {
  const notFound = () =>
    new ApiError(404, {
      type: "about:blank",
      title: "Not found",
      status: 404,
      code: "VEHICLE_NOT_FOUND",
    });

  function fakeApi(over: Partial<CacheApi> = {}): CacheApi {
    return {
      listPresentVisits: jest.fn(() => Promise.resolve({ count: 1, items: [visit(PRESENT)] })),
      listBlocs: jest.fn(() => Promise.resolve(blocs)),
      lookupVehicle: jest.fn(({ plate }: { plate: string }) => Promise.resolve(record(plate))),
      ...over,
    };
  }

  it("fills the three snapshots and re-reads the cached vehicles", async () => {
    await cache.saveVehicle(record(KNOWN), 1);
    const refresher = new CacheRefresher(cache, fakeApi(), () => clock.now);
    expect(await refresher.refresh()).toEqual({
      present: "refreshed",
      blocs: "refreshed",
      vehicles: { refreshed: 1, removed: 0, failed: 0 },
    });
    expect((await cache.present())?.fetchedAt).toBe(clock.now);
    expect((await cache.vehicle(KNOWN))?.fetchedAt).toBe(clock.now);
  });

  it("makes an item deleted by the Responsable disappear from the phone", async () => {
    await cache.replacePresent([visit(PRESENT), visit("GONE.1")], 1);
    await cache.saveVehicle(record("GONE.1"), 1);
    const api = fakeApi({
      lookupVehicle: jest.fn(({ plate }: { plate: string }) =>
        plate === "GONE.1" ? Promise.reject(notFound()) : Promise.resolve(record(plate)),
      ),
    });
    const report = await new CacheRefresher(cache, api, () => clock.now).refresh();
    expect(report.vehicles.removed).toBe(1);
    expect(await cache.vehicle("GONE.1")).toBeNull();
    expect((await cache.present())?.data.map((v) => v.plate)).toEqual([PRESENT]);
  });

  it("keeps the old snapshots when the network fails (never wipes offline data)", async () => {
    await cache.replacePresent([visit(PRESENT)], 1);
    await cache.replaceBlocs(blocs, 1);
    await cache.saveVehicle(record(KNOWN), 1);
    const down = () => Promise.reject(new TypeError("Network request failed"));
    const report = await new CacheRefresher(
      cache,
      fakeApi({ listPresentVisits: down, listBlocs: down, lookupVehicle: down }),
      () => clock.now,
    ).refresh();
    expect(report).toEqual({
      present: "failed",
      blocs: "failed",
      vehicles: { refreshed: 0, removed: 0, failed: 1 },
    });
    expect((await cache.present())?.data).toHaveLength(1);
    expect((await cache.blocs())?.data).toEqual(blocs);
    expect(await cache.vehicle(KNOWN)).not.toBeNull();
  });

  it("runs one refresh at a time", async () => {
    const listPresentVisits = jest.fn(() => Promise.resolve({ count: 0, items: [] }));
    const refresher = new CacheRefresher(cache, fakeApi({ listPresentVisits }), () => clock.now);
    await Promise.all([refresher.refresh(), refresher.refresh(), refresher.refresh()]);
    expect(listPresentVisits).toHaveBeenCalledTimes(1);
    await refresher.refresh();
    expect(listPresentVisits).toHaveBeenCalledTimes(2);
  });

  it("works against the contract mock with its real answers", async () => {
    const mock = setupMock();
    await mock.store.load();
    const session = await mock.api.guardLogin({
      identifier: "g01",
      password: "Gardien01",
      deviceId: mock.store.getDeviceId(),
    });
    await mock.store.setToken(session.token);
    await cache.saveVehicle(await mock.api.lookupVehicle({ plate: KNOWN }), 1);
    await new CacheRefresher(cache, mock.api, () => clock.now).refresh();
    expect((await cache.present())?.data.map((v) => v.plate)).toEqual([PRESENT]);
    expect((await cache.blocs())?.data).toHaveLength(11);
    expect((await cache.vehicle(KNOWN))?.fetchedAt).toBe(clock.now);
  });
});

describe("scheduler: on reconnection and every 5 minutes", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("refreshes at start, every 5 minutes, and stops", () => {
    const refresh = jest.fn(() => Promise.resolve());
    const scheduler = createCacheScheduler({ refresh, isOnline: () => true });
    scheduler.start();
    expect(refresh).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(CACHE_REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(CACHE_REFRESH_INTERVAL_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(4);
    scheduler.stop();
    jest.advanceTimersByTime(CACHE_REFRESH_INTERVAL_MS * 3);
    expect(refresh).toHaveBeenCalledTimes(4);
    expect(scheduler.isRunning()).toBe(false);
  });

  it("does nothing while offline, and refreshes at once when the network comes back", () => {
    let online = false;
    const refresh = jest.fn(() => Promise.resolve());
    const scheduler = createCacheScheduler({ refresh, isOnline: () => online });
    scheduler.start();
    jest.advanceTimersByTime(CACHE_REFRESH_INTERVAL_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
    online = true;
    scheduler.notifyReconnected();
    expect(refresh).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it("starting twice does not run two timers", () => {
    const refresh = jest.fn(() => Promise.resolve());
    const scheduler = createCacheScheduler({ refresh, isOnline: () => true });
    scheduler.start();
    scheduler.start();
    jest.advanceTimersByTime(CACHE_REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });
});

describe("what the phone knows offline", () => {
  let knowledge: OfflineKnowledge;
  beforeEach(() => {
    knowledge = new OfflineKnowledge(cache, queue);
  });

  const queued = async (
    kind: "entry" | "exit",
    plate: string,
    extra: Record<string, unknown> = {},
  ) => {
    const key = randomUUID();
    await queue.enqueue({
      idempotencyKey: key,
      kind,
      capturedAt: "2026-12-08T10:00:00.000Z",
      payload: {
        idempotencyKey: key,
        capturedAt: "2026-12-08T10:00:00.000Z",
        capturedOffline: true,
        sentAt: "2026-12-08T10:00:00.000Z",
        plate,
        plateNonStandardConfirmed: false,
        withoutPhoto: true,
        ...(kind === "entry"
          ? { bloc: 3, apartment: 8, closePreviousOpenVisit: false }
          : { recordWithoutEntry: false }),
        ...extra,
      },
    });
    return key;
  };

  it("US5-3: a plate the phone never saw is a first visit", async () => {
    expect(await knowledge.lookup("1111111.111.11")).toMatchObject({
      known: false,
      alreadyPresent: false,
      lastDestination: null,
      dataFrom: null,
    });
  });

  it("US5-1: a known plate offers its last destination and history, with the time of the data", async () => {
    await cache.saveVehicle(record(KNOWN), 555);
    const k = await knowledge.lookup(KNOWN);
    expect(k).toMatchObject({
      known: true,
      alreadyPresent: false,
      lastDestination: { bloc: 5, apartment: 12 },
      dataFrom: 555,
      includesQueuedItems: false,
    });
    expect(k.history).toHaveLength(1);
  });

  it("US5-2: a plate in the present list triggers « déjà présent », even without a vehicle record", async () => {
    await cache.replacePresent([visit(PRESENT, { bloc: 9, apartment: 41 })], 777);
    const k = await knowledge.lookup(PRESENT);
    expect(k).toMatchObject({
      known: true,
      alreadyPresent: true,
      lastDestination: { bloc: 9, apartment: 41 },
      dataFrom: 777,
    });
    expect(k.openVisit?.plate).toBe(PRESENT);
  });

  it("recognizes a plate typed with spaces or dashes", async () => {
    await cache.replacePresent([visit(PRESENT)], 1);
    expect((await knowledge.lookup("7654321 456-16")).alreadyPresent).toBe(true);
  });

  it("an entry still waiting in the queue makes the vehicle present (double entry offline)", async () => {
    await cache.saveVehicle(record(KNOWN), 1);
    await queued("entry", KNOWN);
    const k = await knowledge.lookup(KNOWN);
    expect(k).toMatchObject({
      alreadyPresent: true,
      includesQueuedItems: true,
      lastDestination: { bloc: 3, apartment: 8 },
    });
    expect(k.openVisit).toBeNull();
  });

  it("a plate known only through the queue is known", async () => {
    await queued("entry", "2222222.222.22");
    expect(await knowledge.lookup("2222222.222.22")).toMatchObject({
      known: true,
      alreadyPresent: true,
    });
  });

  it("an exit waiting in the queue makes a vehicle that was inside absent", async () => {
    await cache.replacePresent([visit(PRESENT)], 1);
    await queued("exit", PRESENT);
    expect((await knowledge.lookup(PRESENT)).alreadyPresent).toBe(false);
  });

  it("lists the vehicles inside: snapshot, minus queued exits, plus queued entries", async () => {
    expect(await knowledge.present(GUARD)).toBeNull(); // never fetched
    await cache.replacePresent([visit(PRESENT), visit("A.1")], 5);
    await queued("exit", PRESENT);
    await queued("entry", KNOWN);
    const here = await knowledge.present(GUARD);
    expect(here?.dataFrom).toBe(5);
    expect(here?.data.count).toBe(2);
    expect(here?.data.items.map((v) => v.plate)).toEqual(["A.1", KNOWN]);
    expect(here?.data.items[1]).toMatchObject({ bloc: 3, apartment: 8, entry: { offline: true } });
  });

  it("applies queued items in the order they were captured (entry, exit, entry)", async () => {
    await queued("entry", KNOWN);
    await queued("exit", KNOWN);
    expect((await knowledge.lookup(KNOWN)).alreadyPresent).toBe(false);
    await queued("entry", KNOWN);
    expect((await knowledge.lookup(KNOWN)).alreadyPresent).toBe(true);
  });

  it("ignores items the server refused (quarantined) and items of other plates", async () => {
    const key = await queued("entry", KNOWN);
    await queued("entry", "3333333.333.33");
    await queue.markSending(key);
    await queue.markQuarantined(key, { status: "quarantined", reason: "VISIT_ALREADY_OPEN" });
    expect((await knowledge.lookup(KNOWN)).alreadyPresent).toBe(false);
  });

  it("counts an item being sent as still to apply", async () => {
    const key = await queued("entry", KNOWN);
    await queue.markSending(key);
    expect((await knowledge.lookup(KNOWN)).alreadyPresent).toBe(true);
  });

  it("uses the oldest snapshot time when two snapshots answer", async () => {
    await cache.saveVehicle(record(PRESENT, { status: "present" }), 100);
    await cache.replacePresent([visit(PRESENT)], 300);
    expect((await knowledge.lookup(PRESENT)).dataFrom).toBe(100);
  });
});
