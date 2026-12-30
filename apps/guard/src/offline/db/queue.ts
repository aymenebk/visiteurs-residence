// Offline queue repository (005:T003): items captured without network, kept in SQLite until the
// sync engine (T017) sends them in capture order. No network, no file access here: the photo is a
// path the caller owns (it deletes the file after a 2xx or 202, research D-1).
import type { CallRequest, EntryRequest, ExitRequest } from "@visiteurs/contract";

import type { SqlDriver, SqlExecutor, SqlValue } from "./driver";
import { canTransition, QUEUE_STATUSES, type QueueStatus } from "./state";

export type QueueKind = "entry" | "exit" | "call";
export type QueuePayload = EntryRequest | ExitRequest | CallRequest;

export interface QueueItem {
  idempotencyKey: string;
  /** Increasing, never reused: the sync order (FIFO). */
  seq: number;
  kind: QueueKind;
  payload: QueuePayload;
  photoPath: string | null;
  capturedAt: string;
  status: QueueStatus;
  attempts: number;
  lastError: string | null;
  /** 2xx or `Quarantined` body once the server has answered. */
  serverResult: unknown;
}

export interface NewQueueItem {
  /** UUID v4 created when the guard confirms (002 D-6). */
  idempotencyKey: string;
  kind: QueueKind;
  payload: QueuePayload;
  photoPath?: string | null;
  capturedAt: string;
}

interface Row {
  idempotency_key: string;
  seq: number;
  kind: QueueKind;
  payload: string;
  photo_path: string | null;
  captured_at: string;
  status: QueueStatus;
  attempts: number;
  last_error: string | null;
  server_result: string | null;
}

const COLUMNS =
  "idempotency_key, seq, kind, payload, photo_path, captured_at, status, attempts, last_error, server_result";

function toItem(row: Row): QueueItem {
  return {
    idempotencyKey: row.idempotency_key,
    seq: row.seq,
    kind: row.kind,
    payload: JSON.parse(row.payload) as QueuePayload,
    photoPath: row.photo_path,
    capturedAt: row.captured_at,
    status: row.status,
    attempts: row.attempts,
    lastError: row.last_error,
    serverResult: row.server_result === null ? null : (JSON.parse(row.server_result) as unknown),
  };
}

export class OfflineQueue {
  private readonly listeners = new Set<() => void>();

  constructor(private readonly db: SqlDriver) {}

  /** Called after every change of the queue (the status header and « Refusés » follow it). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Writes the item at the end of the queue. The same idempotency key twice keeps the first row
   * (a double tap must not queue two entries); the existing item is returned.
   */
  async enqueue(item: NewQueueItem): Promise<QueueItem> {
    const queued = await this.db.transaction(async (tx) => {
      const existing = await this.find(tx, item.idempotencyKey);
      if (existing) return existing;
      await tx.run("UPDATE queue_meta SET value = value + 1 WHERE name = 'seq'");
      const next = await tx.get<{ value: number }>(
        "SELECT value FROM queue_meta WHERE name = 'seq'",
      );
      await tx.run(
        `INSERT INTO pending_items (idempotency_key, seq, kind, payload, photo_path, captured_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          item.idempotencyKey,
          next!.value,
          item.kind,
          JSON.stringify(item.payload),
          item.photoPath ?? null,
          item.capturedAt,
        ],
      );
      return (await this.find(tx, item.idempotencyKey))!;
    });
    this.changed();
    return queued;
  }

  get(idempotencyKey: string): Promise<QueueItem | undefined> {
    return this.find(this.db, idempotencyKey);
  }

  /** Items waiting to be sent, oldest first. */
  list(status: QueueStatus): Promise<QueueItem[]> {
    return this.db
      .all<Row>(`SELECT ${COLUMNS} FROM pending_items WHERE status = ? ORDER BY seq`, [status])
      .then((rows) => rows.map(toItem));
  }

  /** The next item to send: the oldest `pending` one. */
  async nextPending(): Promise<QueueItem | undefined> {
    const row = await this.db.get<Row>(
      `SELECT ${COLUMNS} FROM pending_items WHERE status = 'pending' ORDER BY seq LIMIT 1`,
    );
    return row ? toItem(row) : undefined;
  }

  async countByStatus(): Promise<Record<QueueStatus, number>> {
    const counts = Object.fromEntries(QUEUE_STATUSES.map((s) => [s, 0])) as Record<
      QueueStatus,
      number
    >;
    const rows = await this.db.all<{ status: QueueStatus; n: number }>(
      "SELECT status, COUNT(*) AS n FROM pending_items GROUP BY status",
    );
    for (const row of rows) counts[row.status] = row.n;
    return counts;
  }

  /** Items not on the server yet (`pending` or `sending`) and the oldest one, for the header. */
  async waiting(): Promise<{ count: number; oldestCapturedAt: string | null }> {
    const row = await this.db.get<{ n: number; oldest: string | null }>(
      `SELECT COUNT(*) AS n, MIN(captured_at) AS oldest FROM pending_items
       WHERE status IN ('pending', 'sending')`,
    );
    return { count: row?.n ?? 0, oldestCapturedAt: row?.oldest ?? null };
  }

  // ── transitions (each one only from the state the diagram allows; false = refused) ──────────

  /** pending → sending, just before the request leaves. */
  markSending(key: string): Promise<boolean> {
    return this.transition(key, "pending", "sending", "");
  }

  /** sending → synced: the server applied it (201/200) or knew it (replay). */
  markSynced(key: string, serverResult: unknown): Promise<boolean> {
    return this.transition(key, "sending", "synced", "server_result = ?, last_error = NULL", [
      JSON.stringify(serverResult),
    ]);
  }

  /** sending → quarantined: the server answered 202, the Responsable will review it. */
  markQuarantined(key: string, serverResult: unknown): Promise<boolean> {
    return this.transition(key, "sending", "quarantined", "server_result = ?, last_error = NULL", [
      JSON.stringify(serverResult),
    ]);
  }

  /** sending → pending after a network error, a 5xx or an unexpected 4xx: tried again later. */
  markFailed(key: string, error: string): Promise<boolean> {
    return this.transition(key, "sending", "pending", "attempts = attempts + 1, last_error = ?", [
      error,
    ]);
  }

  /**
   * The app was killed or crashed between `sending` and the answer: those items go back to
   * `pending` at their original place. They are sent again with the same key, so the server
   * applies them once (D-6). Call once at start. Returns how many were put back.
   */
  async recoverInterrupted(): Promise<number> {
    const { changes } = await this.db.run(
      `UPDATE pending_items SET status = 'pending', last_error = 'interrupted'
       WHERE status = 'sending'`,
    );
    return changes;
  }

  /** The photo file is gone (deleted after a 2xx/202): forget its path. */
  async clearPhoto(key: string): Promise<void> {
    await this.db.run("UPDATE pending_items SET photo_path = NULL WHERE idempotency_key = ?", [
      key,
    ]);
  }

  /** synced → deleted. Returns the photo path still to delete, if any. */
  finishSynced(key: string): Promise<{ done: boolean; photoPath: string | null }> {
    return this.remove(key, "synced");
  }

  /** quarantined → acknowledged → deleted: the guard has read the refusal (T022). */
  acknowledge(key: string): Promise<{ done: boolean; photoPath: string | null }> {
    return this.remove(key, "quarantined");
  }

  // ── internals ──────────────────────────────────────────────────────────────────────────────

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private async find(executor: SqlExecutor, key: string): Promise<QueueItem | undefined> {
    const row = await executor.get<Row>(
      `SELECT ${COLUMNS} FROM pending_items WHERE idempotency_key = ?`,
      [key],
    );
    return row ? toItem(row) : undefined;
  }

  private async remove(
    key: string,
    status: "synced" | "quarantined",
  ): Promise<{ done: boolean; photoPath: string | null }> {
    const removed = await this.db.transaction(async (tx) => {
      const item = await this.find(tx, key);
      if (item?.status !== status) return { done: false, photoPath: null };
      await tx.run("DELETE FROM pending_items WHERE idempotency_key = ?", [key]);
      return { done: true, photoPath: item.photoPath };
    });
    if (removed.done) this.changed();
    return removed;
  }

  private async transition(
    key: string,
    from: QueueStatus,
    to: QueueStatus,
    set: string,
    params: SqlValue[] = [],
  ): Promise<boolean> {
    if (!canTransition(from, to)) return false;
    const assignments = [`status = '${to}'`, set].filter((part) => part !== "").join(", ");
    const { changes } = await this.db.run(
      `UPDATE pending_items SET ${assignments} WHERE idempotency_key = ? AND status = ?`,
      [...params, key, from],
    );
    if (changes === 1) this.changed();
    return changes === 1;
  }
}
