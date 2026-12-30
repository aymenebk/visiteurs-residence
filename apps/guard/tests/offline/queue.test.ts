// 005:T003 — offline queue: schema, migrations, FIFO order, state machine, restart and crash.
// Runs on node:sqlite behind the SqlDriver; expo-sqlite itself is checked by the spike (T002).
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { EntryRequest } from "@visiteurs/contract";

import { migrate, SCHEMA_VERSION } from "../../src/offline/db/migrations";
import { OfflineQueue, type NewQueueItem } from "../../src/offline/db/queue";
import { canTransition } from "../../src/offline/db/state";
import { openTestDatabase, type TestDriver } from "../support/sqliteDriver";

const entryPayload = (over: Partial<EntryRequest> = {}): EntryRequest => ({
  idempotencyKey: randomUUID(),
  capturedAt: "2026-12-08T10:00:00.000Z",
  capturedOffline: true,
  sentAt: "2026-12-08T10:00:00.000Z",
  madeByGuardId: "00000000-0000-4000-8000-000000000001",
  plate: "1234567.123.16",
  plateNonStandardConfirmed: false,
  bloc: 5,
  apartment: 12,
  withoutPhoto: true,
  closePreviousOpenVisit: false,
  ...over,
});

const item = (over: Partial<NewQueueItem> = {}): NewQueueItem => {
  const payload = entryPayload();
  return {
    idempotencyKey: payload.idempotencyKey,
    kind: "entry",
    payload,
    capturedAt: payload.capturedAt,
    ...over,
  };
};

let db: TestDriver;
let queue: OfflineQueue;

beforeEach(async () => {
  db = openTestDatabase();
  await migrate(db);
  queue = new OfflineQueue(db);
});
afterEach(() => db.close());

describe("migrations", () => {
  it("creates the schema once and is a no-op the second time", async () => {
    const version = await db.get<{ user_version: number }>("PRAGMA user_version");
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    await queue.enqueue(item());
    await migrate(db);
    expect((await queue.countByStatus()).pending).toBe(1);
  });

  it("refuses an unknown kind or status at the database level", async () => {
    await expect(
      db.run(
        "INSERT INTO pending_items (idempotency_key, seq, kind, payload, captured_at) VALUES ('k', 1, 'x', '{}', 't')",
      ),
    ).rejects.toThrow();
    await queue.enqueue(item());
    await expect(db.run("UPDATE pending_items SET status = 'lost'")).rejects.toThrow();
  });
});

describe("enqueue and FIFO order", () => {
  it("numbers items 1, 2, 3 and serves them oldest first", async () => {
    const [a, b, c] = [item(), item(), item()];
    for (const i of [a, b, c]) await queue.enqueue(i);
    expect((await queue.list("pending")).map((i) => i.seq)).toEqual([1, 2, 3]);
    expect((await queue.nextPending())?.idempotencyKey).toBe(a.idempotencyKey);
    await queue.markSending(a.idempotencyKey);
    expect((await queue.nextPending())?.idempotencyKey).toBe(b.idempotencyKey);
  });

  it("keeps the first row when the same key is queued twice (double tap)", async () => {
    const first = item();
    const one = await queue.enqueue(first);
    const two = await queue.enqueue({ ...first, capturedAt: "2030-01-01T00:00:00.000Z" });
    expect(two).toEqual(one);
    expect((await queue.countByStatus()).pending).toBe(1);
  });

  it("never reuses a sequence number, even after the last item is deleted", async () => {
    const a = item();
    await queue.enqueue(a);
    await queue.markSending(a.idempotencyKey);
    await queue.markSynced(a.idempotencyKey, { ok: true });
    await queue.finishSynced(a.idempotencyKey);
    const b = await queue.enqueue(item());
    expect(b.seq).toBe(2);
  });

  it("round-trips the payload, the photo path and the capture time", async () => {
    const photo = item({ photoPath: "file:///documents/offline/photo-1.jpg" });
    const saved = await queue.enqueue(photo);
    expect(saved).toMatchObject({
      kind: "entry",
      photoPath: "file:///documents/offline/photo-1.jpg",
      capturedAt: photo.capturedAt,
      status: "pending",
      attempts: 0,
      lastError: null,
      serverResult: null,
    });
    expect(saved.payload).toEqual(photo.payload);
  });

  it("writes nothing when the transaction fails half-way", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.run("UPDATE queue_meta SET value = value + 1 WHERE name = 'seq'");
        throw new Error("crash");
      }),
    ).rejects.toThrow("crash");
    const next = await queue.enqueue(item());
    expect(next.seq).toBe(1);
  });
});

describe("state machine", () => {
  it("allows only the transitions of the diagram", () => {
    expect(canTransition("pending", "sending")).toBe(true);
    expect(canTransition("sending", "synced")).toBe(true);
    expect(canTransition("sending", "quarantined")).toBe(true);
    expect(canTransition("sending", "pending")).toBe(true);
    expect(canTransition("quarantined", "acknowledged")).toBe(true);
    expect(canTransition("pending", "synced")).toBe(false);
    expect(canTransition("synced", "pending")).toBe(false);
    expect(canTransition("quarantined", "pending")).toBe(false);
  });

  it("pending → sending → synced → deleted, with the photo path handed back", async () => {
    const i = item({ photoPath: "file:///p.jpg" });
    await queue.enqueue(i);
    expect(await queue.markSending(i.idempotencyKey)).toBe(true);
    expect(await queue.markSynced(i.idempotencyKey, { status: 201 })).toBe(true);
    expect((await queue.get(i.idempotencyKey))?.serverResult).toEqual({ status: 201 });
    expect(await queue.finishSynced(i.idempotencyKey)).toEqual({
      done: true,
      photoPath: "file:///p.jpg",
    });
    expect(await queue.get(i.idempotencyKey)).toBeUndefined();
  });

  it("sending → quarantined keeps the item until the guard acknowledges it", async () => {
    const i = item();
    await queue.enqueue(i);
    await queue.markSending(i.idempotencyKey);
    const answer = { status: "quarantined", reason: "VISIT_ALREADY_OPEN" };
    expect(await queue.markQuarantined(i.idempotencyKey, answer)).toBe(true);
    expect((await queue.list("quarantined")).map((q) => q.serverResult)).toEqual([answer]);
    expect(await queue.finishSynced(i.idempotencyKey)).toMatchObject({ done: false });
    expect(await queue.acknowledge(i.idempotencyKey)).toMatchObject({ done: true });
    expect((await queue.countByStatus()).quarantined).toBe(0);
  });

  it("sending → pending on a failure: attempts + 1, last error kept, place in line kept", async () => {
    const [a, b] = [item(), item()];
    await queue.enqueue(a);
    await queue.enqueue(b);
    await queue.markSending(a.idempotencyKey);
    expect(await queue.markFailed(a.idempotencyKey, "network")).toBe(true);
    expect(await queue.markSending(a.idempotencyKey)).toBe(true);
    await queue.markFailed(a.idempotencyKey, "503");
    expect(await queue.get(a.idempotencyKey)).toMatchObject({
      status: "pending",
      attempts: 2,
      lastError: "503",
    });
    expect((await queue.nextPending())?.idempotencyKey).toBe(a.idempotencyKey);
  });

  it("refuses a transition from the wrong state, and for an unknown key", async () => {
    const i = item();
    await queue.enqueue(i);
    expect(await queue.markSynced(i.idempotencyKey, {})).toBe(false);
    expect(await queue.markFailed(i.idempotencyKey, "x")).toBe(false);
    expect(await queue.markQuarantined(i.idempotencyKey, {})).toBe(false);
    expect(await queue.markSending(randomUUID())).toBe(false);
    await queue.markSending(i.idempotencyKey);
    expect(await queue.markSending(i.idempotencyKey)).toBe(false); // single flight
    expect((await queue.get(i.idempotencyKey))?.status).toBe("sending");
  });

  it("counts by status, and what is not on the server yet with its oldest item", async () => {
    const a = { ...item(), capturedAt: "2026-12-08T09:00:00.000Z" };
    const b = { ...item(), capturedAt: "2026-12-08T10:00:00.000Z" };
    expect(await queue.waiting()).toEqual({ count: 0, oldestCapturedAt: null });
    await queue.enqueue(a);
    await queue.enqueue(b);
    await queue.markSending(a.idempotencyKey);
    expect(await queue.countByStatus()).toEqual({
      pending: 1,
      sending: 1,
      synced: 0,
      quarantined: 0,
      acknowledged: 0,
    });
    // An item being sent still counts: the server has not confirmed it.
    expect(await queue.waiting()).toEqual({ count: 2, oldestCapturedAt: a.capturedAt });
  });

  it("tells its subscribers about each change, and only about changes", async () => {
    const changed = jest.fn();
    const unsubscribe = queue.subscribe(changed);
    const a = item();
    await queue.enqueue(a);
    await queue.markSending(a.idempotencyKey);
    await queue.markSending(a.idempotencyKey); // refused: nothing changed
    await queue.markQuarantined(a.idempotencyKey, {});
    await queue.acknowledge(a.idempotencyKey);
    expect(changed).toHaveBeenCalledTimes(4);
    unsubscribe();
    await queue.enqueue(item());
    expect(changed).toHaveBeenCalledTimes(4);
  });
});

describe("restart and crash between « sending » and the answer", () => {
  it("puts interrupted items back as pending, at their original place", async () => {
    const [a, b, c] = [item(), item(), item()];
    for (const i of [a, b, c]) await queue.enqueue(i);
    await queue.markSending(a.idempotencyKey);
    await queue.markSending(b.idempotencyKey);
    // The app is killed here: a and b were on the wire, c was waiting.
    const restarted = new OfflineQueue(db);
    expect(await restarted.recoverInterrupted()).toBe(2);
    expect((await restarted.list("pending")).map((i) => i.idempotencyKey)).toEqual([
      a.idempotencyKey,
      b.idempotencyKey,
      c.idempotencyKey,
    ]);
    expect((await restarted.get(a.idempotencyKey))?.lastError).toBe("interrupted");
    expect(await restarted.recoverInterrupted()).toBe(0);
  });

  it("keeps the key, so the replay is the same request (idempotency D-6)", async () => {
    const i = item();
    await queue.enqueue(i);
    await queue.markSending(i.idempotencyKey);
    await new OfflineQueue(db).recoverInterrupted();
    const again = await queue.nextPending();
    expect(again?.idempotencyKey).toBe(i.idempotencyKey);
    expect(again?.payload).toEqual(i.payload);
  });

  it("survives closing and reopening the database file (reboot)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "offline-queue-"));
    const file = join(dir, "offline.db");
    try {
      const first = openTestDatabase(file);
      await migrate(first);
      const q1 = new OfflineQueue(first);
      const [a, b] = [item(), item()];
      await q1.enqueue(a);
      await q1.enqueue(b);
      await q1.markSending(a.idempotencyKey);
      first.close();

      const second = openTestDatabase(file);
      await migrate(second);
      const q2 = new OfflineQueue(second);
      expect(await q2.recoverInterrupted()).toBe(1);
      expect((await q2.list("pending")).map((i) => i.seq)).toEqual([1, 2]);
      const c = await q2.enqueue(item());
      expect(c.seq).toBe(3);
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
