import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocalDiskPhotoStore } from "../../src/photos/photo-store.js";
import {
  THUMBNAIL_SIZE,
  ThumbnailError,
  getThumbnail,
  makeThumbnail,
} from "../../src/photos/thumbnails.js";

// 003:T004 — research 003 D-3: 320 px JPEG generated on first request, cached by the PhotoStore.
const photo = (width: number, height: number, orientation?: number) => {
  const image = sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } },
  });
  return (orientation ? image.withMetadata({ orientation }) : image).jpeg().toBuffer();
};
const sizeOf = (data: Buffer) => sharp(data).metadata();

describe("makeThumbnail", () => {
  it("fits a landscape photo in 320 px, keeping its proportions", async () => {
    const meta = await sizeOf(await makeThumbnail(await photo(1600, 1200)));
    expect(meta).toMatchObject({ format: "jpeg", width: 320, height: 240 });
  });

  it("fits a portrait photo in 320 px", async () => {
    const meta = await sizeOf(await makeThumbnail(await photo(1200, 1600)));
    expect(meta).toMatchObject({ width: 240, height: 320 });
  });

  it("never enlarges a small photo", async () => {
    const meta = await sizeOf(await makeThumbnail(await photo(100, 80)));
    expect(meta).toMatchObject({ width: 100, height: 80 });
  });

  it("applies the EXIF orientation so the thumbnail is upright", async () => {
    // Stored 800×400 with orientation 6 (rotate 90°): displayed as 400×800 → 160×320.
    const meta = await sizeOf(await makeThumbnail(await photo(800, 400, 6)));
    expect(meta).toMatchObject({ width: 160, height: 320 });
    expect(meta.orientation).toBeUndefined();
  });

  it("is a lot smaller than a typical upload", async () => {
    const original = await photo(2000, 1500);
    expect((await makeThumbnail(original)).length).toBeLessThan(original.length);
  });

  it("is ready well within 300 ms once sharp is warm (plan: thumbnail ≤ 300 ms)", async () => {
    const original = await photo(1600, 1200);
    await makeThumbnail(original);
    const start = performance.now();
    await makeThumbnail(original);
    expect(performance.now() - start).toBeLessThan(300);
  });

  it("refuses data that is not an image", async () => {
    await expect(makeThumbnail(Buffer.from("not an image"))).rejects.toThrow();
  });
});

describe("getThumbnail", () => {
  let root: string;
  let store: LocalDiskPhotoStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "thumbs-"));
    store = new LocalDiskPhotoStore(root);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it("generates the thumbnail on first request and stores it beside the original", async () => {
    const id = randomUUID();
    await store.put(id, await photo(1600, 1200));
    expect(await store.get(id, "thumb")).toBeUndefined();

    const thumbnail = await getThumbnail(store, id);
    expect(thumbnail && (await sizeOf(thumbnail)).width).toBe(THUMBNAIL_SIZE);
    expect((await store.get(id, "thumb"))?.equals(thumbnail!)).toBe(true);
  });

  it("serves the cached thumbnail on later requests without reading the original", async () => {
    const id = randomUUID();
    await store.put(id, await photo(1600, 1200));
    const first = await getThumbnail(store, id);

    const get = vi.spyOn(store, "get");
    const second = await getThumbnail(store, id);
    expect(second?.equals(first!)).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(id, "thumb");
  });

  it("shares one generation between simultaneous first requests", async () => {
    const id = randomUUID();
    await store.put(id, await photo(1600, 1200));
    const put = vi.spyOn(store, "put");

    const results = await Promise.all([getThumbnail(store, id), getThumbnail(store, id)]);
    expect(results[0]?.equals(results[1]!)).toBe(true);
    expect(put.mock.calls.filter(([, , variant]) => variant === "thumb")).toHaveLength(1);
  });

  it("is undefined when the original is gone", async () => {
    expect(await getThumbnail(store, randomUUID())).toBeUndefined();
  });

  it("reports a stored original that cannot be decoded, and caches nothing", async () => {
    const id = randomUUID();
    await store.put(id, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
    await expect(getThumbnail(store, id)).rejects.toThrow(ThumbnailError);
    expect(await store.get(id, "thumb")).toBeUndefined();
    // a failed generation is not remembered: the next request tries again
    await expect(getThumbnail(store, id)).rejects.toThrow(ThumbnailError);
  });

  it("deleting a photo removes its thumbnail too", async () => {
    const id = randomUUID();
    await store.put(id, await photo(800, 600));
    await getThumbnail(store, id);
    await store.delete(id);
    expect(await store.get(id)).toBeUndefined();
    expect(await store.get(id, "thumb")).toBeUndefined();
  });

  it("does not list thumbnails as photos (the orphan sweeper only sees originals)", async () => {
    const id = randomUUID();
    await store.put(id, await photo(800, 600));
    await getThumbnail(store, id);
    const listed: string[] = [];
    for await (const stored of store.list()) listed.push(stored.id);
    expect(listed).toEqual([id]);
  });
});
