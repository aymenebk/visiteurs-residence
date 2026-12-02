// Feature 002 — specs/002-vehicle-entry-exit/contracts/visits.openapi.yaml and rules-and-errors.md.
// The offline fields (capturedAt, capturedOffline, sentAt, madeByGuardId, idempotencyKey) and the
// 202 Quarantined answer exist from the start so that feature 005 never changes this contract.
import { z } from "zod";

import { GuardRef } from "./auth";
import { ApartmentNumber, BlocNumber } from "./blocs";
import { DateTime, openEnum, Uuid } from "./common";
import { normalizePlate, PLATE_MAX_LENGTH } from "./plates";

/** JPEG ≤ 2 MB, compressed on the phone (research 002 D-3). */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_MEDIA_TYPE = "image/jpeg";

/** Raw plate as typed or read: ≤ 32 characters (OPEN-9), not empty once normalized (OPEN-8). */
export const PlateInput = z
  .string()
  .min(1)
  .max(PLATE_MAX_LENGTH)
  .refine((plate) => normalizePlate(plate) !== "", { message: "Plate is empty" });

export const ItemTiming = z.strictObject({
  idempotencyKey: Uuid,
  /** Device clock at capture (FR-024). Official time only for offline items. */
  capturedAt: DateTime,
  /** false in 002; true only for 005 replays. */
  capturedOffline: z.boolean(),
  /** Device clock when sending (drift check, 005). */
  sentAt: DateTime,
  /** Offline replay only (005 rules); otherwise absent or equal to the session guard. */
  madeByGuardId: Uuid.optional(),
});

export const EntryRequest = ItemTiming.extend({
  plate: PlateInput,
  plateNonStandardConfirmed: z.boolean(),
  bloc: BlocNumber,
  apartment: ApartmentNumber,
  /** Flag « sans photo » (spec Q1). */
  withoutPhoto: z.boolean(),
  /** The guard accepted to close the old open visit (spec US4). */
  closePreviousOpenVisit: z.boolean(),
});
export type EntryRequest = z.infer<typeof EntryRequest>;

export const ExitRequest = ItemTiming.extend({
  plate: PlateInput,
  plateNonStandardConfirmed: z.boolean(),
  withoutPhoto: z.boolean(),
  /** Record « sortie sans entrée » if there is no open visit (spec Q2). */
  recordWithoutEntry: z.boolean(),
});
export type ExitRequest = z.infer<typeof ExitRequest>;

export const VehicleLookupRequest = z.strictObject({ plate: PlateInput });
export type VehicleLookupRequest = z.infer<typeof VehicleLookupRequest>;

export const Movement = z.object({
  at: DateTime,
  guard: GuardRef,
  offline: z.boolean(),
  withoutPhoto: z.boolean(),
  /** Photo links are served by feature 003 (supervisor only). */
  hasPhoto: z.boolean(),
});
export type Movement = z.infer<typeof Movement>;

export const Visit = z.object({
  id: Uuid,
  vehicleId: Uuid,
  plate: z.string(),
  plateNonStandard: z.boolean(),
  bloc: BlocNumber,
  apartment: ApartmentNumber,
  entry: Movement,
  exit: Movement.nullable(),
  closedOnReentry: z.boolean(),
});
export type Visit = z.infer<typeof Visit>;

export const VehicleRecord = z.object({
  vehicleId: Uuid,
  plate: z.string(),
  plateNonStandard: z.boolean(),
  status: openEnum(["present", "exited"], "Vehicle status."),
  lastDestination: z.object({ bloc: BlocNumber, apartment: ApartmentNumber }),
  openVisit: Visit.nullable(),
  /** Most recent first, at most 50. */
  history: z.array(Visit).max(50),
});
export type VehicleRecord = z.infer<typeof VehicleRecord>;

export const PresentVisits = z.object({
  count: z.int().min(0),
  /** Open visits, oldest first. */
  items: z.array(Visit),
});
export type PresentVisits = z.infer<typeof PresentVisits>;

export const ExitWithoutEntryEvent = z.object({
  id: Uuid,
  plate: z.string(),
  at: DateTime,
  guard: GuardRef,
});
export type ExitWithoutEntryEvent = z.infer<typeof ExitWithoutEntryEvent>;

/** Only when capturedOffline = true: the item broke a rule and is kept for the Responsable. */
export const Quarantined = z.object({
  status: z.literal("quarantined"),
  quarantineId: Uuid,
  /** The error code the online request would have received. */
  reason: z.string(),
});
export type Quarantined = z.infer<typeof Quarantined>;
