// Photo storage — research 002 D-3: local disk behind an interface, so an S3-compatible store
// (MinIO) can replace it without touching the routes. Files are named by UUID: no plate on disk.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { PHOTO_MAX_BYTES } from "@visiteurs/contract";
import { inArray } from "drizzle-orm";

import type { Db } from "../db/client.js";
import { photos } from "../db/schema.js";

export interface StoredPhoto {
  id: string;
  modifiedAt: Date;
}

/** `full` is the original upload; `thumb` is the cached 320 px copy (003, research D-3). */
export type PhotoVariant = "full" | "thumb";

export interface PhotoStore {
  put(id: string, data: Buffer, variant?: PhotoVariant): Promise<void>;
  get(id: string, variant?: PhotoVariant): Promise<Buffer | undefined>;
  /** Removes the original and its thumbnail. */
  delete(id: string): Promise<void>;
  /** Originals only: thumbnails are derived data and never listed. */
  list(): AsyncIterable<StoredPhoto>;
}

/** The photo is not a JPEG of at most 2 MB (error code PHOTO_INVALID). */
export class PhotoInvalidError extends Error {
  constructor(reason: string) {
    super(`Invalid photo: ${reason}`);
    this.name = "PhotoInvalidError";
  }
}

/** Checks the JPEG signature and the 2 MB limit; returns the values stored in `photos`. */
export function validatePhoto(data: Buffer): { bytes: number; sha256: Buffer } {
  if (data.length === 0) throw new PhotoInvalidError("empty file");
  if (data.length > PHOTO_MAX_BYTES) throw new PhotoInvalidError(`over ${PHOTO_MAX_BYTES} bytes`);
  if (data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) {
    throw new PhotoInvalidError("not a JPEG");
  }
  return { bytes: data.length, sha256: createHash("sha256").update(data).digest() };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class LocalDiskPhotoStore implements PhotoStore {
  constructor(private readonly root: string) {}

  /** `<root>/ab/cd/<uuid>.jpg`, thumbnail `<uuid>.thumb.jpg` beside it — sharded so no folder grows too large. */
  pathOf(id: string, variant: PhotoVariant = "full"): string {
    if (!UUID.test(id)) throw new Error(`Photo id must be a UUID: ${id}`);
    const name = variant === "thumb" ? `${id}.thumb.jpg` : `${id}.jpg`;
    return join(this.root, id.slice(0, 2), id.slice(2, 4), name);
  }

  /** Written to a temporary file then renamed, so a crash never leaves half a photo. */
  async put(id: string, data: Buffer, variant: PhotoVariant = "full"): Promise<void> {
    const target = this.pathOf(id, variant);
    await mkdir(join(target, ".."), { recursive: true });
    const temporary = `${target}.${randomUUID()}.tmp`;
    await writeFile(temporary, data);
    await rename(temporary, target);
  }

  async get(id: string, variant: PhotoVariant = "full"): Promise<Buffer | undefined> {
    try {
      return await readFile(this.pathOf(id, variant));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  async delete(id: string): Promise<void> {
    await rm(this.pathOf(id, "thumb"), { force: true });
    await rm(this.pathOf(id), { force: true });
  }

  async *list(): AsyncIterable<StoredPhoto> {
    const entries = await readdir(this.root, { recursive: true, withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      },
    );
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".jpg")) continue;
      const id = entry.name.slice(0, -".jpg".length);
      if (!UUID.test(id)) continue;
      yield { id, modifiedAt: (await stat(join(entry.parentPath, entry.name))).mtime };
    }
  }
}

/**
 * A photo file is written before the database transaction (rules-and-errors.md, entry step 8);
 * if the transaction fails, the file is left without a row. Removes such files once they are older
 * than `olderThanMs` (default 1 hour), so files still being recorded are never touched.
 */
export async function sweepOrphanPhotos(
  db: Db,
  store: PhotoStore,
  olderThanMs = 3600_000,
): Promise<number> {
  const cutoff = Date.now() - olderThanMs;
  const candidates: string[] = [];
  for await (const photo of store.list()) {
    if (photo.modifiedAt.getTime() < cutoff) candidates.push(photo.id);
  }
  if (candidates.length === 0) return 0;

  const recorded = new Set(
    (await db.select({ id: photos.id }).from(photos).where(inArray(photos.id, candidates))).map(
      (row) => row.id,
    ),
  );
  let removed = 0;
  for (const id of candidates) {
    if (recorded.has(id)) continue;
    await store.delete(id);
    removed++;
  }
  return removed;
}
