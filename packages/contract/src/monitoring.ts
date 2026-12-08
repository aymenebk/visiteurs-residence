// Feature 003 — specs/003-monitoring-search-history/contracts/monitoring.openapi.yaml and
// changes.md, with the batch 2 answers (specs/contract-reviews/batch-2.md, Q1–Q3).
import { z } from "zod";

import { GuardRef } from "./auth";
import { ApartmentNumber, BlocNumber } from "./blocs";
import { DateTime, openEnum, Uuid } from "./common";
import { normalizePlate } from "./plates";
import { ExitWithoutEntryEvent, Movement, Visit } from "./visits";

export const MonitoringSummary = z.object({
  /** Changes whenever an entry or exit is recorded; also sent as the ETag. */
  version: z.string(),
  presentCount: z.int().min(0),
  /** In the residence's time zone (RESIDENCE_TIMEZONE). */
  entriesToday: z.int().min(0),
  reviewOpenCount: z.int().min(0),
});
export type MonitoringSummary = z.infer<typeof MonitoringSummary>;

export const SEARCH_FLAGS = [
  "without_photo",
  "nonstandard_plate",
  "closed_on_reentry",
  "offline",
] as const;

export const VisitSearch = z.strictObject({
  enteredFrom: DateTime.optional(),
  enteredTo: DateTime.optional(),
  exitedFrom: DateTime.optional(),
  exitedTo: DateTime.optional(),
  /** Normalized by the server with normalizePlate (Q1): "AB 123" finds "AB.123.CD". */
  plateContains: z
    .string()
    .max(32)
    .refine((p) => normalizePlate(p).length >= 2, {
      message: "At least 2 characters after normalization",
    })
    .optional(),
  bloc: BlocNumber.optional(),
  apartment: ApartmentNumber.optional(),
  /** Entry or exit guard. */
  guardId: Uuid.optional(),
  status: z.enum(["present", "exited"]).optional(),
  presentForMoreThanHours: z.int().min(1).optional(),
  flags: z.array(z.enum(SEARCH_FLAGS)).optional(),
  cursor: z.string().optional(),
  limit: z.int().min(1).max(100).optional(),
});
export type VisitSearch = z.infer<typeof VisitSearch>;

/** Short-lived signed links (10 min), only in supervisor responses. */
export const PhotoLinks = z.object({
  thumbUrl: z.string(),
  fullUrl: z.string(),
  expiresAt: DateTime,
});
export type PhotoLinks = z.infer<typeof PhotoLinks>;

/** 002's Movement + optional photo links and « photo supprimée » (Q3). */
export const MovementWithPhoto = Movement.extend({
  photo: PhotoLinks.optional(),
  photoDeleted: z.boolean().optional(),
});

export const VisitWithPhotos = Visit.extend({
  entry: MovementWithPhoto,
  exit: MovementWithPhoto.nullable(),
});
export type VisitWithPhotos = z.infer<typeof VisitWithPhotos>;

export const SearchResult = z.object({
  total: z.int().min(0),
  items: z.array(VisitWithPhotos),
  nextCursor: z.string().nullable(),
});
export type SearchResult = z.infer<typeof SearchResult>;

export const ExitWithoutEntryWithPhoto = ExitWithoutEntryEvent.extend({
  photo: PhotoLinks.optional(),
});

export const CallRecord = z.object({
  id: Uuid,
  at: DateTime,
  guard: GuardRef,
  bloc: BlocNumber,
  reason: z.string().nullable(),
});
export type CallRecord = z.infer<typeof CallRecord>;

/** A vehicle with only a « sortie sans entrée » answers 200 with `visits: []` (Q2). */
export const VehicleHistory = z.object({
  vehicleId: Uuid,
  plate: z.string(),
  plateNonStandard: z.boolean(),
  status: openEnum(["present", "exited"], "Vehicle status."),
  /** Complete history, most recent first. */
  visits: z.array(VisitWithPhotos),
  exitsWithoutEntry: z.array(ExitWithoutEntryWithPhoto),
  calls: z.array(CallRecord),
});
export type VehicleHistory = z.infer<typeof VehicleHistory>;

export const REVIEW_ITEM_TYPES = [
  "visit_without_photo",
  "exit_without_entry",
  "nonstandard_plate",
  "closed_on_reentry",
  "offline_clock_drift",
  "sync_quarantined",
] as const;

export const ReviewItem = z.object({
  id: Uuid,
  type: openEnum(REVIEW_ITEM_TYPES, "Flagged item type."),
  createdAt: DateTime,
  resolvedAt: DateTime.nullable(),
  note: z.string().nullable(),
  ref: z.object({
    visitId: Uuid.nullable(),
    vehicleId: Uuid.nullable(),
    eventId: Uuid.nullable(),
    quarantineId: Uuid.nullable(),
  }),
});
export type ReviewItem = z.infer<typeof ReviewItem>;

export const ReviewItemList = z.object({
  items: z.array(ReviewItem),
  nextCursor: z.string().nullable(),
});
export type ReviewItemList = z.infer<typeof ReviewItemList>;

export const ReviewItemsQuery = z.strictObject({
  status: z.enum(["open", "resolved"]).optional(),
  cursor: z.string().optional(),
});
export type ReviewItemsQuery = z.infer<typeof ReviewItemsQuery>;

export const ResolveReviewItemRequest = z.strictObject({
  note: z.string().max(500).nullable().optional(),
});
export type ResolveReviewItemRequest = z.infer<typeof ResolveReviewItemRequest>;

/** Query of the signed photo URL: thumbnail or full size, expiry (Unix seconds), HMAC signature. */
export const PhotoQuery = z.strictObject({
  v: z.enum(["thumb", "full"]),
  exp: z.coerce.number().int(),
  sig: z.string().min(1),
});

export const VehicleIdParams = z.strictObject({ vehicleId: Uuid });
export const VisitIdParams = z.strictObject({ visitId: Uuid });
export const PhotoIdParams = z.strictObject({ photoId: Uuid });
export const ReviewItemIdParams = z.strictObject({ id: Uuid });
