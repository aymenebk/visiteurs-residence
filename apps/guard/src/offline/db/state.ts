// The life of an offline item (specs/005-offline-sync/data-model.md):
//
//  pending ──engine picks──► sending ──2xx──► synced ──(photo file + row deleted)
//                               │──202─────► quarantined ──guard acknowledges──► acknowledged (deleted)
//                               └──network/5xx or other 4xx──► pending (attempts + 1, last_error)
//  sending ──app killed before the answer──► pending (same key: the server replays it, D-6)

export const QUEUE_STATUSES = [
  "pending",
  "sending",
  "synced",
  "quarantined",
  "acknowledged",
] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

const ALLOWED: Record<QueueStatus, readonly QueueStatus[]> = {
  pending: ["sending"],
  sending: ["synced", "quarantined", "pending"],
  synced: [],
  quarantined: ["acknowledged"],
  acknowledged: [],
};

export function canTransition(from: QueueStatus, to: QueueStatus): boolean {
  return ALLOWED[from].includes(to);
}
