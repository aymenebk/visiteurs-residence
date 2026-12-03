import { randomUUID } from "node:crypto";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { DbHandle } from "../../src/db/client.js";
import { photos } from "../../src/db/schema.js";
import { LocalDiskPhotoStore, sweepOrphanPhotos } from "../../src/photos/photo-store.js";
import { hasTestDatabase, openTestDb, resetTestDb } from "../helpers/db.js";

// 002:T003 — files without a photos row (failed transaction) are removed after 1 hour
// (rules-and-errors.md, entry step 8).
describe.skipIf(!hasTestDatabase)("sweepOrphanPhotos", () => {
  let handle: DbHandle;
  let root: string;
  let store: LocalDiskPhotoStore;
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const age = async (id: string, hours: number) => {
    const time = new Date(Date.now() - hours * 3600_000);
    await utimes(store.pathOf(id), time, time);
  };

  beforeAll(async () => {
    handle = await openTestDb();
  });
  afterAll(async () => {
    await handle.close();
  });
  beforeEach(async () => {
    await resetTestDb(handle);
    root = await mkdtemp(join(tmpdir(), "sweep-"));
    store = new LocalDiskPhotoStore(root);
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("deletes old files with no photos row, keeps recorded and recent ones", async () => {
    const recorded = randomUUID();
    const oldOrphan = randomUUID();
    const recentOrphan = randomUUID();
    for (const id of [recorded, oldOrphan, recentOrphan]) await store.put(id, jpeg);
    await handle.db
      .insert(photos)
      .values({ id: recorded, bytes: jpeg.length, sha256: Buffer.alloc(32) });
    await age(recorded, 5);
    await age(oldOrphan, 2);

    expect(await sweepOrphanPhotos(handle.db, store)).toBe(1);
    expect(await store.get(recorded)).toBeDefined();
    expect(await store.get(oldOrphan)).toBeUndefined();
    expect(await store.get(recentOrphan)).toBeDefined();
  });
});
