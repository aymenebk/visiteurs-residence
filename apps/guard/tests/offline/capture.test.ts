// 005:T016 — the offline capture path: entry, exit and call written to the queue with the photo file,
// `capturedOffline = true` and `madeByGuardId`. node:sqlite behind the SqlDriver and a fake photo
// store; the expo-file-system store is checked on the phone (spike T002 / T012).
import { randomUUID } from "node:crypto";

import { EntryRequest, ExitRequest, CallRequest } from "@visiteurs/contract";

import { OfflineCapture, StorageFullError } from "../../src/offline/capture/capture";
import type { PhotoStore } from "../../src/offline/capture/photoStore";
import { migrate } from "../../src/offline/db/migrations";
import { OfflineQueue } from "../../src/offline/db/queue";
import { openTestDatabase, type TestDriver } from "../support/sqliteDriver";

const GUARD = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-08T10:05:00.000Z");

class FakePhotos implements PhotoStore {
  files = new Map<string, string>();
  failSave = false;
  save(sourceUri: string, key: string): Promise<string> {
    if (this.failSave) return Promise.reject(new Error("disk full"));
    const stored = `documents/offline-photos/${key}.jpg`;
    this.files.set(stored, sourceUri);
    return Promise.resolve(stored);
  }
  remove(stored: string): Promise<void> {
    this.files.delete(stored);
    return Promise.resolve();
  }
}

const photo = { uri: "file:///cache/photo-1.jpg", name: "photo.jpg", type: "image/jpeg" };

const entry = (over: Partial<Parameters<OfflineCapture["entry"]>[0]> = {}) => ({
  idempotencyKey: randomUUID(),
  capturedAt: "2026-12-08T10:00:00.000Z",
  plate: "1234567.123.16",
  plateNonStandardConfirmed: false,
  bloc: 5,
  apartment: 12,
  withoutPhoto: false,
  closePreviousOpenVisit: false,
  ...over,
});

let db: TestDriver;
let queue: OfflineQueue;
let photos: FakePhotos;
let capture: OfflineCapture;

beforeEach(async () => {
  db = openTestDatabase();
  await migrate(db);
  queue = new OfflineQueue(db);
  photos = new FakePhotos();
  capture = new OfflineCapture(queue, photos, () => NOW);
});
afterEach(() => db.close());

describe("entry", () => {
  it("is queued as an offline item made by the signed-in guard, with its photo file", async () => {
    const request = entry();
    const item = await capture.entry(request, { guardId: GUARD, photo });

    expect(item.status).toBe("pending");
    expect(item.kind).toBe("entry");
    expect(item.capturedAt).toBe(request.capturedAt);
    expect(item.photoPath).toBe(`documents/offline-photos/${request.idempotencyKey}.jpg`);
    expect(photos.files.get(item.photoPath!)).toBe(photo.uri);
    expect(item.payload).toMatchObject({
      capturedOffline: true,
      madeByGuardId: GUARD,
      plate: "1234567.123.16",
      bloc: 5,
      apartment: 12,
    });
  });

  it("stores a payload that is exactly a valid EntryRequest", async () => {
    const item = await capture.entry(entry(), { guardId: GUARD, photo });
    expect(EntryRequest.safeParse(item.payload).success).toBe(true);
  });

  it("without photo (« sans photo ») keeps no file", async () => {
    const item = await capture.entry(entry({ withoutPhoto: true }), {
      guardId: GUARD,
      photo: null,
    });
    expect(item.photoPath).toBeNull();
    expect(photos.files.size).toBe(0);
    expect(item.payload).toMatchObject({ withoutPhoto: true });
  });

  it("keeps the first item when the same key is captured twice, and no second photo", async () => {
    const request = entry();
    const first = await capture.entry(request, { guardId: GUARD, photo });
    const again = await capture.entry(request, {
      guardId: GUARD,
      photo: { ...photo, uri: "file:///cache/photo-2.jpg" },
    });

    expect(again.seq).toBe(first.seq);
    expect(await queue.list("pending")).toHaveLength(1);
    expect(photos.files.size).toBe(1);
    expect([...photos.files.values()]).toEqual([photo.uri]);
  });

  it("writes nothing when the photo cannot be saved", async () => {
    photos.failSave = true;
    await expect(capture.entry(entry(), { guardId: GUARD, photo })).rejects.toThrow("disk full");
    expect(await queue.list("pending")).toHaveLength(0);
  });

  it("removes the photo file when the queue write fails (no orphan)", async () => {
    const request = entry();
    await capture.entry(request, { guardId: GUARD, photo });
    photos.files.clear();
    // A queue that refuses the item after the photo was saved.
    const failing = new OfflineQueue(db);
    failing.enqueue = () => Promise.reject(new Error("database locked"));
    const other = new OfflineCapture(failing, photos, () => NOW);

    await expect(other.entry(entry(), { guardId: GUARD, photo })).rejects.toThrow(
      "database locked",
    );
    expect(photos.files.size).toBe(0);
  });
});

describe("exit", () => {
  it("is queued with the exit flags and a valid ExitRequest payload", async () => {
    const item = await capture.exit(
      {
        idempotencyKey: randomUUID(),
        capturedAt: "2026-12-08T10:01:00.000Z",
        plate: "7654321.456.16",
        plateNonStandardConfirmed: false,
        withoutPhoto: false,
        recordWithoutEntry: true,
      },
      { guardId: GUARD, photo },
    );

    expect(item.kind).toBe("exit");
    expect(item.photoPath).not.toBeNull();
    expect(item.payload).toMatchObject({
      capturedOffline: true,
      madeByGuardId: GUARD,
      recordWithoutEntry: true,
    });
    expect(ExitRequest.safeParse(item.payload).success).toBe(true);
  });
});

describe("call", () => {
  it("is queued without a photo and with a valid CallRequest payload", async () => {
    const item = await capture.call(
      {
        idempotencyKey: randomUUID(),
        capturedAt: "2026-12-08T10:02:00.000Z",
        bloc: 5,
        reason: "Voiture mal garée",
      },
      { guardId: GUARD },
    );

    expect(item.kind).toBe("call");
    expect(item.photoPath).toBeNull();
    expect(item.payload).toMatchObject({ capturedOffline: true, madeByGuardId: GUARD, bloc: 5 });
    expect(CallRequest.safeParse(item.payload).success).toBe(true);
  });
});

describe("order", () => {
  it("keeps capture order across kinds (FIFO by seq)", async () => {
    const a = await capture.entry(entry(), { guardId: GUARD, photo: null });
    const b = await capture.call(
      { idempotencyKey: randomUUID(), capturedAt: NOW.toISOString(), bloc: 3 },
      { guardId: GUARD },
    );
    const c = await capture.exit(
      {
        idempotencyKey: randomUUID(),
        capturedAt: NOW.toISOString(),
        plate: "1234567.123.16",
        plateNonStandardConfirmed: false,
        withoutPhoto: true,
        recordWithoutEntry: false,
      },
      { guardId: GUARD, photo: null },
    );

    const pending = await queue.list("pending");
    expect(pending.map((i) => i.idempotencyKey)).toEqual([
      a.idempotencyKey,
      b.idempotencyKey,
      c.idempotencyKey,
    ]);
    expect(b.seq).toBeGreaterThan(a.seq);
    expect(c.seq).toBeGreaterThan(b.seq);
  });
});

describe("storage limit (005:T021, research D-7)", () => {
  it("below 50 MB an entry is refused and nothing is written; a call is still kept", async () => {
    const full = new OfflineCapture(
      queue,
      photos,
      () => NOW,
      () => 49 * 1024 * 1024,
    );
    await expect(full.entry(entry(), { guardId: GUARD, photo })).rejects.toBeInstanceOf(
      StorageFullError,
    );
    expect(await queue.list("pending")).toHaveLength(0);
    expect(photos.files.size).toBe(0);
    await full.call(
      { idempotencyKey: randomUUID(), capturedAt: NOW.toISOString(), bloc: 5 },
      { guardId: GUARD },
    );
    expect(await queue.list("pending")).toHaveLength(1);
  });
});
