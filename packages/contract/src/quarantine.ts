// Feature 005 — specs/005-offline-sync/contracts/sync.md and sync.openapi.yaml. 005 adds this one
// endpoint; offline items are replayed to 002's endpoints, which do not change.
import { z } from "zod";

import { GuardRef } from "./auth";
import { DateTime, openEnum, Uuid } from "./common";
import { PhotoLinks } from "./monitoring";

export const QuarantinedItemDetail = z.object({
  id: Uuid,
  kind: openEnum(["entry", "exit"], "Kind of item."),
  /** Error code the online request would have received (e.g. VISIT_ALREADY_OPEN, GUARD_INACTIVE). */
  reason: z.string(),
  /** The original EntryRequest or ExitRequest of 002, as sent by the phone. */
  payload: z.record(z.string(), z.unknown()),
  /** Null when the author named by the phone is unknown (ATTRIBUTION_REJECTED). */
  madeBy: GuardRef.nullable(),
  submittedBy: GuardRef,
  capturedAt: DateTime,
  receivedAt: DateTime,
  /** Server clock minus the phone clock when it sent the item (drift check). */
  clockOffsetSeconds: z.int().optional(),
  photo: PhotoLinks.nullable(),
  reviewItemId: Uuid,
});
export type QuarantinedItemDetail = z.infer<typeof QuarantinedItemDetail>;

export const QuarantinedItemIdParams = z.strictObject({ id: Uuid });
