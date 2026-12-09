// Clock drift of an offline item (005 research D-3, FR-007, [DECISION 2026-12-01]). A wrong phone
// clock shows as the gap between the phone's time when it sends (sentAt) and the server's time on
// receipt; a long outage alone flags nothing. The time is never corrected, only flagged for the
// Responsable as an `offline_clock_drift` review item.
import { reviewItems } from "../db/schema.js";
import type { Tx } from "../idempotency/idempotency.js";

export interface TimedItem {
  capturedOffline: boolean;
  capturedAt: string;
  sentAt: string;
}

/** Server clock minus the phone clock at send time, in whole seconds (contract clockOffsetSeconds). */
export function clockOffsetSeconds(sentAt: string | Date, receivedAt: Date): number {
  return Math.round((receivedAt.getTime() - new Date(sentAt).getTime()) / 1000);
}

/** True when an offline item must be flagged: offset over the threshold, or captured in the future. */
export function hasClockDrift(
  item: TimedItem,
  receivedAt: Date,
  thresholdSeconds: number,
): boolean {
  if (!item.capturedOffline) return false;
  const future = (new Date(item.capturedAt).getTime() - receivedAt.getTime()) / 1000;
  return (
    Math.abs(clockOffsetSeconds(item.sentAt, receivedAt)) > thresholdSeconds ||
    future > thresholdSeconds
  );
}

/** What the flag points at: the visit, the « sortie sans entrée » event or the quarantined item. */
export type DriftTarget = { visitId: string } | { eventId: string } | { quarantineId: string };

export async function flagClockDrift(tx: Tx, target: DriftTarget): Promise<void> {
  await tx.insert(reviewItems).values({ type: "offline_clock_drift", ...target });
}
