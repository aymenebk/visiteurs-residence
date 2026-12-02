import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { DbHandle } from "../../src/db/client.js";
import { guards, idempotencyRecords, vehicles } from "../../src/db/schema.js";
import {
  hashRequest,
  IdempotencyKeyReusedError,
  purgeIdempotencyRecords,
  withIdempotency,
} from "../../src/idempotency/idempotency.js";
import { hasTestDatabase, openTestDb, resetTestDb } from "../helpers/db.js";

// 002:T004 — research 002 D-6: one stored answer per client key, written in the same transaction.
describe("hashRequest", () => {
  it("ignores key order but not values, and includes the photo", () => {
    const a = hashRequest({ plate: "1", bloc: 5 });
    expect(hashRequest({ bloc: 5, plate: "1" }).equals(a)).toBe(true);
    expect(hashRequest({ bloc: 6, plate: "1" }).equals(a)).toBe(false);
    expect(hashRequest({ bloc: 5, plate: "1" }, Buffer.alloc(32, 1)).equals(a)).toBe(false);
  });
});

describe.skipIf(!hasTestDatabase)("withIdempotency", () => {
  let handle: DbHandle;
  let guardId: string;
  const context = (key: string, request: unknown = { plate: "1234567.123.16" }) => ({
    key,
    guardId,
    route: "registerEntry",
    requestHash: hashRequest(request),
  });

  beforeAll(async () => {
    handle = await openTestDb();
  });
  afterAll(async () => {
    await handle.close();
  });
  beforeEach(async () => {
    await resetTestDb(handle);
    const [guard] = await handle.db
      .insert(guards)
      .values({ identifier: "g01", passwordHash: "h", passwordChangedAt: new Date() })
      .returning();
    guardId = guard!.id;
  });

  it("runs the change once and replays the stored answer for the same key and request", async () => {
    const key = randomUUID();
    let runs = 0;
    const handler = async (tx: Parameters<Parameters<typeof withIdempotency>[2]>[0]) => {
      runs++;
      await tx.insert(vehicles).values({ plate: `P${runs}`, plateNonstandard: true });
      return { status: 201, response: { id: "visit-1" } };
    };

    const first = await withIdempotency(handle.db, context(key), handler);
    const second = await withIdempotency(handle.db, context(key), handler);
    expect(first).toEqual({ replay: false, status: 201, response: { id: "visit-1" } });
    expect(second).toEqual({ replay: true, status: 201, response: { id: "visit-1" } });
    expect(runs).toBe(1);
    expect(await handle.db.select().from(vehicles)).toHaveLength(1);
  });

  it("refuses the same key with a different request (IDEMPOTENCY_KEY_REUSED)", async () => {
    const key = randomUUID();
    await withIdempotency(handle.db, context(key), () =>
      Promise.resolve({ status: 201, response: {} }),
    );
    await expect(
      withIdempotency(handle.db, context(key, { plate: "other" }), () =>
        Promise.resolve({
          status: 201,
          response: {},
        }),
      ),
    ).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
  });

  it("stores nothing when the change fails, so the client can retry", async () => {
    const key = randomUUID();
    await expect(
      withIdempotency(handle.db, context(key), async (tx) => {
        await tx.insert(vehicles).values({ plate: "P", plateNonstandard: true });
        throw new Error("VISIT_ALREADY_OPEN");
      }),
    ).rejects.toThrow("VISIT_ALREADY_OPEN");
    expect(await handle.db.select().from(vehicles)).toHaveLength(0); // rolled back
    expect(await handle.db.select().from(idempotencyRecords)).toHaveLength(0);

    const retry = await withIdempotency(handle.db, context(key), () =>
      Promise.resolve({
        status: 201,
        response: { ok: true },
      }),
    );
    expect(retry.replay).toBe(false);
  });

  it("runs the change only once when two requests with the same key arrive together", async () => {
    const key = randomUUID();
    let runs = 0;
    const handler = async () => {
      runs++;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { status: 201, response: { n: runs } };
    };
    const results = await Promise.all([
      withIdempotency(handle.db, context(key), handler),
      withIdempotency(handle.db, context(key), handler),
    ]);
    expect(runs).toBe(1);
    expect(results.map((r) => r.replay).sort()).toEqual([false, true]);
    expect(results[0].response).toEqual(results[1].response);
  });

  it("purges records older than 30 days", async () => {
    const oldKey = randomUUID();
    const newKey = randomUUID();
    for (const key of [oldKey, newKey]) {
      await withIdempotency(handle.db, context(key), () =>
        Promise.resolve({ status: 201, response: {} }),
      );
    }
    await handle.db
      .update(idempotencyRecords)
      .set({ createdAt: sql`now() - interval '31 days'` })
      .where(eq(idempotencyRecords.key, oldKey));
    expect(await purgeIdempotencyRecords(handle.db)).toBe(1);
    const left = await handle.db.select().from(idempotencyRecords);
    expect(left.map((r) => r.key)).toEqual([newKey]);
  });
});
