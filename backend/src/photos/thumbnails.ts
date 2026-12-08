// Thumbnails — research 003 D-3: a 320 px JPEG made with sharp on first request and cached by the
// PhotoStore next to the original (generating at upload would slow the 2 s guard path).
import sharp from "sharp";

import type { PhotoStore } from "./photo-store.js";

export const THUMBNAIL_SIZE = 320;

/** The stored original cannot be decoded as an image. */
export class ThumbnailError extends Error {
  constructor(id: string, options?: ErrorOptions) {
    super(`Cannot make a thumbnail of photo ${id}`, options);
    this.name = "ThumbnailError";
  }
}

/** Fits the photo inside 320 × 320 (never enlarged), upright, as a JPEG without metadata. */
export async function makeThumbnail(original: Buffer): Promise<Buffer> {
  return sharp(original)
    .rotate() // apply the EXIF orientation, then the tag is dropped with the other metadata
    .resize({
      width: THUMBNAIL_SIZE,
      height: THUMBNAIL_SIZE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 80 })
    .toBuffer();
}

const inFlight = new Map<string, Promise<Buffer | undefined>>();

/**
 * The cached thumbnail, generated and stored on first request. `undefined` when the original is
 * gone. Concurrent first requests for the same photo share one generation.
 */
export function getThumbnail(store: PhotoStore, id: string): Promise<Buffer | undefined> {
  const running = inFlight.get(id);
  if (running) return running;

  const job = (async () => {
    const cached = await store.get(id, "thumb");
    if (cached) return cached;
    const original = await store.get(id);
    if (!original) return undefined;
    let thumbnail: Buffer;
    try {
      thumbnail = await makeThumbnail(original);
    } catch (error) {
      throw new ThumbnailError(id, { cause: error });
    }
    await store.put(id, thumbnail, "thumb");
    return thumbnail;
  })().finally(() => inFlight.delete(id));

  inFlight.set(id, job);
  return job;
}
