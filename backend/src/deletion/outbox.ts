// Outbox worker — research 003 D-4. A deletion commits its rows and queues the photo files in
// `file_deletion_outbox`; this drains the queue, retrying until each file is gone.
import { asc, eq, sql } from "drizzle-orm";

import type { Db } from "../db/client.js";
import { fileDeletionOutbox } from "../db/schema.js";
import type { PhotoStore } from "../photos/photo-store.js";

export interface DrainResult {
  removed: number;
  failed: number;
}

const BATCH = 100;

/**
 * Deletes the files (original and thumbnail) of every queued photo, then its outbox row. A file that
 * cannot be removed keeps its row, with the attempt count and the last error, and is retried on the
 * next run. Rows are claimed with SKIP LOCKED, so two workers never handle the same photo.
 */
export async function drainDeletionOutbox(db: Db, store: PhotoStore): Promise<DrainResult> {
  const result: DrainResult = { removed: 0, failed: 0 };
  for (;;) {
    const removedBefore = result.removed;
    const handled = await db.transaction(async (tx) => {
      const batch = await tx
        .select()
        .from(fileDeletionOutbox)
        .orderBy(asc(fileDeletionOutbox.enqueuedAt), asc(fileDeletionOutbox.photoId))
        .limit(BATCH)
        .for("update", { skipLocked: true });
      for (const { photoId } of batch) {
        try {
          await store.delete(photoId);
          await tx.delete(fileDeletionOutbox).where(eq(fileDeletionOutbox.photoId, photoId));
          result.removed++;
        } catch (error) {
          await tx
            .update(fileDeletionOutbox)
            .set({
              attempts: sql`${fileDeletionOutbox.attempts} + 1`,
              lastError: (error instanceof Error ? error.message : String(error)).slice(0, 500),
            })
            .where(eq(fileDeletionOutbox.photoId, photoId));
          result.failed++;
        }
      }
      return batch.length;
    });
    // A short batch means the queue is empty. Rows that failed stay queued, so a batch where
    // nothing was removed would come back unchanged: stop and leave them to the next run.
    if (handled < BATCH || result.removed === removedBefore) return result;
  }
}
