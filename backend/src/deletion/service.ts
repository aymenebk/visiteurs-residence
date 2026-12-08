// Deleting photos, visits and whole vehicle histories — 003 US4, research D-4.
//
// One database transaction removes the rows (and everything that holds the plate), writes one audit
// entry without the plate, and queues the files in `file_deletion_outbox`. The files are removed
// afterwards by the outbox worker (outbox.ts): a file system and a database cannot share a
// transaction, and this order never leaves a record pointing at a missing file.
import { normalizePlate } from "@visiteurs/contract";
import { eq, inArray, sql } from "drizzle-orm";

import { writeAudit } from "../audit/audit.js";
import type { Db } from "../db/client.js";
import {
  calls,
  exitWithoutEntryEvents,
  fileDeletionOutbox,
  idempotencyRecords,
  photos,
  quarantinedItems,
  vehicles,
  visits,
} from "../db/schema.js";
import type { Tx } from "../idempotency/idempotency.js";

/** Where the request came from, for the audit entry. */
export interface DeletionContext {
  sourceIp: string;
  deviceId: string;
}

export interface DeletionCounts {
  photos: number;
  visits: number;
}

const compact = (ids: (string | null)[]): string[] => [...new Set(ids.filter((id) => id !== null))];

/** Removes the photo rows and queues their files; the rows referencing them are already gone. */
async function removePhotos(tx: Tx, photoIds: string[]): Promise<void> {
  if (photoIds.length === 0) return;
  await tx.delete(photos).where(inArray(photos.id, photoIds));
  await tx
    .insert(fileDeletionOutbox)
    .values(photoIds.map((photoId) => ({ photoId })))
    .onConflictDoNothing();
}

/** The audit entry keeps the type and internal id of the item, never its plate (spec Q3, FR-010). */
async function audit(
  tx: Tx,
  action: "deletion.photo" | "deletion.visit" | "deletion.vehicle_history",
  itemId: string,
  counts: DeletionCounts,
  context: DeletionContext,
): Promise<void> {
  await writeAudit(tx, {
    actorRole: "supervisor",
    action,
    outcome: "success",
    sourceIp: context.sourceIp,
    deviceId: context.deviceId,
    details: { itemId, ...counts },
  });
}

/**
 * One photo. The visit it belonged to then shows « photo supprimée » rather than « sans photo »
 * (visits.*_photo_deleted).
 */
export async function deletePhoto(
  db: Db,
  photoId: string,
  context: DeletionContext,
): Promise<DeletionCounts | undefined> {
  return db.transaction(async (tx) => {
    const [photo] = await tx.select().from(photos).where(eq(photos.id, photoId)).for("update");
    if (!photo) return undefined;

    await tx
      .update(visits)
      .set({ entryPhotoId: null, entryPhotoDeleted: true, entryWithoutPhoto: false })
      .where(eq(visits.entryPhotoId, photoId));
    await tx
      .update(visits)
      .set({ exitPhotoId: null, exitPhotoDeleted: true })
      .where(eq(visits.exitPhotoId, photoId));
    await tx
      .update(exitWithoutEntryEvents)
      .set({ photoId: null })
      .where(eq(exitWithoutEntryEvents.photoId, photoId));
    await tx
      .update(quarantinedItems)
      .set({ photoId: null })
      .where(eq(quarantinedItems.photoId, photoId));

    await removePhotos(tx, [photoId]);
    const counts = { photos: 1, visits: 0 };
    await audit(tx, "deletion.photo", photoId, counts, context);
    return counts;
  });
}

/** One visit with its photos, review items (cascade) and idempotency records. */
export async function deleteVisit(
  db: Db,
  visitId: string,
  context: DeletionContext,
): Promise<DeletionCounts | undefined> {
  return db.transaction(async (tx) => {
    const [visit] = await tx.select().from(visits).where(eq(visits.id, visitId)).for("update");
    if (!visit) return undefined;
    const photoIds = compact([visit.entryPhotoId, visit.exitPhotoId]);

    // The stored answers of the entry and of the exit contain the plate.
    await tx.delete(idempotencyRecords).where(eq(idempotencyRecords.resourceId, visitId));
    await tx.delete(visits).where(eq(visits.id, visitId)); // review_items follow (ON DELETE CASCADE)
    await removePhotos(tx, photoIds);

    const counts = { photos: photoIds.length, visits: 1 };
    await audit(tx, "deletion.visit", visitId, counts, context);
    return counts;
  });
}

/**
 * A vehicle and everything about it: visits, « sorties sans entrée », calls, quarantined items,
 * photos, review items and idempotency records. Afterwards its plate is stored nowhere.
 */
export async function deleteVehicleHistory(
  db: Db,
  vehicleId: string,
  context: DeletionContext,
): Promise<DeletionCounts | undefined> {
  return db.transaction(async (tx) => {
    const [vehicle] = await tx
      .select()
      .from(vehicles)
      .where(eq(vehicles.id, vehicleId))
      .for("update");
    if (!vehicle) return undefined;

    const vehicleVisits = await tx
      .select({ id: visits.id, entry: visits.entryPhotoId, exit: visits.exitPhotoId })
      .from(visits)
      .where(eq(visits.vehicleId, vehicleId));
    const events = await tx
      .select({ id: exitWithoutEntryEvents.id, photo: exitWithoutEntryEvents.photoId })
      .from(exitWithoutEntryEvents)
      .where(eq(exitWithoutEntryEvents.vehicleId, vehicleId));
    // Quarantined items keep the plate as the guard typed it, in their payload: match on the
    // normalized plate. There are few of them (offline items that broke a rule).
    const quarantined = (
      await tx
        .select({
          id: quarantinedItems.id,
          photo: quarantinedItems.photoId,
          plate: sql<string | null>`${quarantinedItems.payload}->>'plate'`,
        })
        .from(quarantinedItems)
    ).filter((q) => q.plate !== null && normalizePlate(q.plate) === vehicle.plate);

    const photoIds = compact([
      ...vehicleVisits.flatMap((v) => [v.entry, v.exit]),
      ...events.map((e) => e.photo),
      ...quarantined.map((q) => q.photo),
    ]);
    const resourceIds = [
      ...vehicleVisits.map((v) => v.id),
      ...events.map((e) => e.id),
      ...quarantined.map((q) => q.id),
    ];

    if (resourceIds.length > 0) {
      await tx
        .delete(idempotencyRecords)
        .where(inArray(idempotencyRecords.resourceId, resourceIds));
    }
    await tx.delete(calls).where(eq(calls.vehicleId, vehicleId));
    await tx.delete(exitWithoutEntryEvents).where(eq(exitWithoutEntryEvents.vehicleId, vehicleId));
    await tx.delete(visits).where(eq(visits.vehicleId, vehicleId));
    if (quarantined.length > 0) {
      await tx.delete(quarantinedItems).where(
        inArray(
          quarantinedItems.id,
          quarantined.map((q) => q.id),
        ),
      );
    }
    await tx.delete(vehicles).where(eq(vehicles.id, vehicleId)); // review_items follow (cascade)
    await removePhotos(tx, photoIds);

    const counts = { photos: photoIds.length, visits: vehicleVisits.length };
    await audit(tx, "deletion.vehicle_history", vehicleId, counts, context);
    return counts;
  });
}
