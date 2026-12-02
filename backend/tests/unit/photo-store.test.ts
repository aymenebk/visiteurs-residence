import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  LocalDiskPhotoStore,
  PhotoInvalidError,
  validatePhoto,
} from "../../src/photos/photo-store.js";

// 002:T003 — research 002 D-3: local disk behind a PhotoStore interface; JPEG ≤ 2 MB.
const jpeg = (size = 1000) => {
  const data = Buffer.alloc(size, 0x11);
  data.set([0xff, 0xd8, 0xff, 0xe0], 0);
  return data;
};

describe("validatePhoto", () => {
  it("accepts a JPEG and returns its size and SHA-256", () => {
    const result = validatePhoto(jpeg(500));
    expect(result.bytes).toBe(500);
    expect(result.sha256).toHaveLength(32);
  });

  it.each([
    ["an empty file", Buffer.alloc(0)],
    ["a PNG", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ["a file over 2 MB", jpeg(2 * 1024 * 1024 + 1)],
  ])("refuses %s", (_label, data) => {
    expect(() => validatePhoto(data)).toThrow(PhotoInvalidError);
  });

  it("accepts exactly 2 MB", () => {
    expect(validatePhoto(jpeg(2 * 1024 * 1024)).bytes).toBe(2 * 1024 * 1024);
  });
});

describe("LocalDiskPhotoStore", () => {
  let root: string;
  let store: LocalDiskPhotoStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "photos-"));
    store = new LocalDiskPhotoStore(root);
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("stores, reads back and deletes a photo under its UUID, in sharded folders", async () => {
    const id = randomUUID();
    await store.put(id, jpeg());
    expect(store.pathOf(id)).toBe(join(root, id.slice(0, 2), id.slice(2, 4), `${id}.jpg`));
    expect((await store.get(id))?.equals(jpeg())).toBe(true);
    await store.delete(id);
    expect(await store.get(id)).toBeUndefined();
  });

  it("deleting a missing photo is not an error", async () => {
    await expect(store.delete(randomUUID())).resolves.toBeUndefined();
  });

  it("leaves no temporary file behind", async () => {
    const id = randomUUID();
    await store.put(id, jpeg());
    expect(await readdir(join(root, id.slice(0, 2), id.slice(2, 4)))).toEqual([`${id}.jpg`]);
  });

  it("refuses ids that are not UUIDs (no path tricks)", async () => {
    await expect(store.put("../../etc/passwd", jpeg())).rejects.toThrow(/UUID/);
    await expect(store.get("..\\..\\x")).rejects.toThrow(/UUID/);
  });

  it("lists stored photos with their modification time", async () => {
    const a = randomUUID();
    const b = randomUUID();
    await store.put(a, jpeg());
    await store.put(b, jpeg());
    const old = new Date(Date.now() - 2 * 3600_000);
    await utimes(store.pathOf(a), old, old);

    const listed = new Map<string, Date>();
    for await (const photo of store.list()) listed.set(photo.id, photo.modifiedAt);
    expect([...listed.keys()].sort()).toEqual([a, b].sort());
    expect(listed.get(a)!.getTime()).toBeLessThan(Date.now() - 3600_000);
    expect((await stat(store.pathOf(b))).isFile()).toBe(true);
  });
});
