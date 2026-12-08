// Entry and exit rules — contracts/rules-and-errors.md, run inside the idempotent transaction.
// No plate in the audit log (research 002 D-5).
import {
  isStandardPlate,
  normalizePlate,
  type EntryRequest,
  type ExitRequest,
  type ExitWithoutEntryEvent,
} from "@visiteurs/contract";
import { and, eq, isNull, sql } from "drizzle-orm";

import { writeAudit } from "../audit/audit.js";
import { exitWithoutEntryEvents, guards, photos, vehicles, visits } from "../db/schema.js";
import type { StoredAnswer, Tx } from "../idempotency/idempotency.js";
import { loadVisit } from "./dto.js";
import { RuleViolation } from "./errors.js";

export interface PhotoToRecord {
  id: string;
  bytes: number;
  sha256: Buffer;
}

export interface ItemContext {
  /** Guard who made the item: madeByGuardId (offline replay) or the session guard. */
  authorId: string;
  sourceIp: string;
  deviceId: string;
  photo?: PhotoToRecord;
}

/** Normalized plate; a non-standard plate needs the guard's explicit confirmation (step 3). */
export function checkPlate(
  raw: string,
  confirmed: boolean,
): { plate: string; nonStandard: boolean } {
  const plate = normalizePlate(raw);
  const nonStandard = !isStandardPlate(plate);
  if (nonStandard && !confirmed) throw new RuleViolation("PLATE_NONSTANDARD_UNCONFIRMED");
  return { plate, nonStandard };
}

async function recordPhoto(tx: Tx, photo: PhotoToRecord | undefined): Promise<string | null> {
  if (!photo) return null;
  await tx.insert(photos).values({ id: photo.id, bytes: photo.bytes, sha256: photo.sha256 });
  return photo.id;
}

/** Finds or creates the vehicle and locks its row, so entries for one plate are serialized. */
async function lockVehicle(tx: Tx, plate: string, nonStandard: boolean) {
  await tx.insert(vehicles).values({ plate, plateNonstandard: nonStandard }).onConflictDoNothing();
  const [vehicle] = await tx.select().from(vehicles).where(eq(vehicles.plate, plate)).for("update");
  return vehicle!;
}

async function findLockedVehicle(tx: Tx, plate: string) {
  const [vehicle] = await tx.select().from(vehicles).where(eq(vehicles.plate, plate)).for("update");
  return vehicle;
}

async function openVisitOf(tx: Tx, vehicleId: string) {
  const [open] = await tx
    .select({ id: visits.id, enteredAt: visits.enteredAt })
    .from(visits)
    .where(and(eq(visits.vehicleId, vehicleId), isNull(visits.exitedAt)));
  return open;
}

/** Official time: server time online, capture time offline (FR-024, spec 005 Q1). */
const officialTime = (item: { capturedOffline: boolean; capturedAt: string }) =>
  item.capturedOffline ? new Date(item.capturedAt) : sql`now()`;

export async function registerEntry(
  tx: Tx,
  data: EntryRequest,
  context: ItemContext,
): Promise<StoredAnswer> {
  const { plate, nonStandard } = checkPlate(data.plate, data.plateNonStandardConfirmed);
  const vehicle = await lockVehicle(tx, plate, nonStandard);
  const audit = {
    actorRole: "guard" as const,
    actorGuardId: context.authorId,
    sourceIp: context.sourceIp,
    deviceId: context.deviceId,
  };

  const open = await openVisitOf(tx, vehicle.id);
  if (open) {
    if (!data.closePreviousOpenVisit) throw new RuleViolation("VISIT_ALREADY_OPEN", open.id);
    if (data.capturedOffline && new Date(data.capturedAt) < open.enteredAt) {
      throw new RuleViolation("EXIT_BEFORE_ENTRY");
    }
    // Closed on re-entry (spec 002 US4): this entry's time, the current guard, no exit photo.
    await tx
      .update(visits)
      .set({
        exitedAt: data.capturedOffline
          ? new Date(data.capturedAt)
          : sql`GREATEST(now(), ${visits.enteredAt})`,
        exitGuardId: context.authorId,
        exitCapturedAt: new Date(data.capturedAt),
        exitSentAt: new Date(data.sentAt),
        exitOffline: data.capturedOffline,
        exitWithoutPhoto: false,
        closedOnReentry: true,
      })
      .where(eq(visits.id, open.id));
    await writeAudit(tx, {
      ...audit,
      action: "visit.closed_on_reentry",
      outcome: "success",
      details: { visitId: open.id, vehicleId: vehicle.id },
    });
  }

  const photoId = await recordPhoto(tx, context.photo);
  const [created] = await tx
    .insert(visits)
    .values({
      vehicleId: vehicle.id,
      bloc: data.bloc,
      apartment: data.apartment,
      entryGuardId: context.authorId,
      enteredAt: officialTime(data),
      entryCapturedAt: new Date(data.capturedAt),
      entrySentAt: new Date(data.sentAt),
      entryOffline: data.capturedOffline,
      entryPhotoId: photoId,
      entryWithoutPhoto: data.withoutPhoto,
    })
    .returning({ id: visits.id });

  await writeAudit(tx, {
    ...audit,
    action: "visit.entry",
    outcome: "success",
    details: {
      visitId: created!.id,
      vehicleId: vehicle.id,
      offline: data.capturedOffline,
      withoutPhoto: data.withoutPhoto,
      nonStandardPlate: nonStandard,
    },
  });
  return { status: 201, response: await loadVisit(tx, created!.id), resourceId: created!.id };
}

export async function registerExit(
  tx: Tx,
  data: ExitRequest,
  context: ItemContext,
): Promise<StoredAnswer> {
  const { plate, nonStandard } = checkPlate(data.plate, data.plateNonStandardConfirmed);
  const audit = {
    actorRole: "guard" as const,
    actorGuardId: context.authorId,
    sourceIp: context.sourceIp,
    deviceId: context.deviceId,
  };

  const known = await findLockedVehicle(tx, plate);
  const open = known ? await openVisitOf(tx, known.id) : undefined;

  if (open) {
    if (data.capturedOffline && new Date(data.capturedAt) < open.enteredAt) {
      throw new RuleViolation("EXIT_BEFORE_ENTRY");
    }
    const photoId = await recordPhoto(tx, context.photo);
    await tx
      .update(visits)
      .set({
        exitedAt: data.capturedOffline
          ? new Date(data.capturedAt)
          : sql`GREATEST(now(), ${visits.enteredAt})`,
        exitGuardId: context.authorId,
        exitCapturedAt: new Date(data.capturedAt),
        exitSentAt: new Date(data.sentAt),
        exitOffline: data.capturedOffline,
        exitPhotoId: photoId,
        exitWithoutPhoto: data.withoutPhoto,
      })
      .where(eq(visits.id, open.id));
    await writeAudit(tx, {
      ...audit,
      action: "visit.exit",
      outcome: "success",
      details: { visitId: open.id, offline: data.capturedOffline, withoutPhoto: data.withoutPhoto },
    });
    return { status: 200, response: await loadVisit(tx, open.id), resourceId: open.id };
  }

  if (!data.recordWithoutEntry) throw new RuleViolation("NO_OPEN_VISIT");

  // « Sortie sans entrée » (spec 002 Q2): no visit opened or closed; flagged for the Responsable.
  const vehicle = known ?? (await lockVehicle(tx, plate, nonStandard));
  const photoId = await recordPhoto(tx, context.photo);
  const [event] = await tx
    .insert(exitWithoutEntryEvents)
    .values({
      vehicleId: vehicle.id,
      guardId: context.authorId,
      occurredAt: officialTime(data),
      capturedAt: new Date(data.capturedAt),
      sentAt: new Date(data.sentAt),
      offline: data.capturedOffline,
      photoId,
    })
    .returning();
  const [guard] = await tx
    .select({ identifier: guards.identifier })
    .from(guards)
    .where(eq(guards.id, context.authorId));
  await writeAudit(tx, {
    ...audit,
    action: "visit.exit_without_entry",
    outcome: "success",
    details: { eventId: event!.id, vehicleId: vehicle.id },
  });

  const response: ExitWithoutEntryEvent = {
    id: event!.id,
    plate: vehicle.plate,
    at: event!.occurredAt.toISOString(),
    guard: { id: context.authorId, identifier: guard!.identifier },
  };
  return { status: 201, response, resourceId: event!.id };
}
