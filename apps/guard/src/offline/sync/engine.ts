// The sync engine (005:T017, US2, research D-2): sends the queue to the server, one item at a time,
// in capture order (FIFO), once at a time (single flight). Triggers (network regained, app in the
// foreground, a 30 s timer, later the background task T018) all call `sync()`; the engine does not
// know about them.
//
// What an answer does to an item (data-model.md):
//   200/201  → synced → the row and the photo file are deleted
//   202      → quarantined (the Responsable reviews it, T022) → the photo file is deleted
//   network error, 5xx, any other error → back to `pending`, attempts + 1, tried again after a delay
// The pass stops at the first item that fails: items after it wait, so an exit is never sent before
// its entry. The same idempotency key is sent each time, so the server applies an item once (D-6).
import {
  ApiError,
  NetworkError,
  type CallRequest,
  type EntryRequest,
  type EntryResult,
  type ExitRequest,
  type ExitResult,
  type PhotoUpload,
} from "@visiteurs/contract";

import type { PhotoStore } from "../capture/photoStore";
import type { OfflineQueue, QueueItem } from "../db/queue";

/** The part of the API client the engine uses. */
export interface SyncApi {
  registerEntry(input: { data: EntryRequest; photo?: PhotoUpload }): Promise<EntryResult>;
  registerExit(input: { data: ExitRequest; photo?: PhotoUpload }): Promise<ExitResult>;
  recordCall(body: CallRequest): Promise<{ status: 201 | 200 }>;
}

export type SyncStop = "network" | "auth" | "error" | "backoff" | "empty-queue" | null;

export interface SyncReport {
  /** Items the server applied (200/201), or already knew. */
  synced: number;
  /** Items the server kept for the Responsable (202). */
  quarantined: number;
  /** Why the pass ended before the queue was empty; null when it emptied. */
  stoppedBy: SyncStop;
}

export interface SyncStatus {
  syncing: boolean;
  /** The last failure, until a pass succeeds. */
  lastError: string | null;
  /** « error »: the server refuses the item itself; it blocks the queue until someone acts. */
  lastErrorKind: "network" | "auth" | "error" | null;
  lastSuccessAt: number | null;
}

export interface SyncEngineOptions {
  queue: OfflineQueue;
  photos: PhotoStore;
  /** Runs a request with the signed-in session (the app's `authenticated`). */
  run: <T>(request: (api: SyncApi) => Promise<T>) => Promise<T>;
  /** Turns a stored photo path into the file to upload (the app: `photoUpload`). */
  readPhoto: (path: string) => PhotoUpload;
  now?: () => number;
  /** Delay before the next attempt, from the failed item's attempt count. */
  backoff?: (attempts: number) => number;
}

const MAX_BACKOFF_MS = 60_000;

/** 2 s, 4 s, 8 s … at most 60 s. */
export const defaultBackoff = (attempts: number): number =>
  Math.min(2_000 * 2 ** Math.max(attempts - 1, 0), MAX_BACKOFF_MS);

export class SyncEngine {
  private running: Promise<SyncReport> | null = null;
  private nextAttemptAt = 0;
  private status: SyncStatus = {
    syncing: false,
    lastError: null,
    lastErrorKind: null,
    lastSuccessAt: null,
  };
  private readonly listeners = new Set<(status: SyncStatus) => void>();
  private readonly now: () => number;
  private readonly backoff: (attempts: number) => number;
  private readonly readPhoto: (path: string) => PhotoUpload;

  constructor(private readonly options: SyncEngineOptions) {
    this.now = options.now ?? Date.now;
    this.backoff = options.backoff ?? defaultBackoff;
    this.readPhoto = options.readPhoto;
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Call once at start, after a possible crash: items left `sending` go back to `pending` (same
   * place), and answered items whose photo or row was not deleted yet are finished.
   */
  async recover(): Promise<number> {
    const { queue } = this.options;
    for (const item of await queue.list("synced")) await this.finish(item);
    for (const item of await queue.list("quarantined")) await this.forgetPhoto(item);
    return queue.recoverInterrupted();
  }

  /**
   * One pass over the queue. A pass already running is joined, not doubled (single flight).
   * `force` ignores the wait after a failure (the network just came back).
   */
  sync({ force = false }: { force?: boolean } = {}): Promise<SyncReport> {
    if (this.running) return this.running;
    const wait = this.nextAttemptAt - this.now();
    // A longer wait than any backoff: the phone's clock was set back meanwhile.
    if (!force && wait > 0 && wait <= MAX_BACKOFF_MS) {
      return Promise.resolve({ synced: 0, quarantined: 0, stoppedBy: "backoff" });
    }
    this.set({ syncing: true });
    this.running = this.pass().finally(() => {
      this.running = null;
      this.set({ syncing: false });
    });
    return this.running;
  }

  private async pass(): Promise<SyncReport> {
    const report: SyncReport = { synced: 0, quarantined: 0, stoppedBy: null };
    const { queue } = this.options;
    for (;;) {
      const item = await queue.nextPending();
      if (!item) {
        if (report.synced + report.quarantined === 0) report.stoppedBy = "empty-queue";
        break;
      }
      const key = item.idempotencyKey;
      if (!(await queue.markSending(key))) continue; // taken meanwhile
      let delivered: Delivered;
      try {
        delivered = await this.deliver(item);
      } catch (error) {
        report.stoppedBy = await this.fail(item, error);
        return report;
      }
      if (delivered.kind === "synced") {
        await queue.markSynced(key, delivered.result);
        report.synced++;
        await this.finish(item);
      } else {
        await queue.markQuarantined(key, delivered.result);
        report.quarantined++;
        await this.forgetPhoto(item);
      }
    }
    this.nextAttemptAt = 0;
    this.set({ lastError: null, lastErrorKind: null, lastSuccessAt: this.now() });
    return report;
  }

  /** Sends one item with a fresh `sentAt` (the time of the send, used by the drift check). */
  private deliver(item: QueueItem): Promise<Delivered> {
    const sentAt = new Date(this.now()).toISOString();
    const photo = item.photoPath ? this.readPhoto(item.photoPath) : undefined;
    return this.options.run(async (api): Promise<Delivered> => {
      switch (item.kind) {
        case "entry": {
          const data = { ...(item.payload as EntryRequest), sentAt };
          const sent = await api.registerEntry({ data, ...(photo && { photo }) });
          return sent.status === 202
            ? { kind: "quarantined", result: sent.quarantined }
            : { kind: "synced", result: sent.visit };
        }
        case "exit": {
          const data = { ...(item.payload as ExitRequest), sentAt };
          const sent = await api.registerExit({ data, ...(photo && { photo }) });
          if (sent.status === 202) return { kind: "quarantined", result: sent.quarantined };
          return {
            kind: "synced",
            result: sent.status === 201 ? sent.exitWithoutEntry : sent.visit,
          };
        }
        case "call": {
          await api.recordCall({ ...(item.payload as CallRequest), sentAt });
          return { kind: "synced", result: null };
        }
      }
    });
  }

  /** The item goes back to `pending`; the pass stops so the order is kept. */
  private async fail(item: QueueItem, error: unknown): Promise<"network" | "auth" | "error"> {
    const kind =
      error instanceof NetworkError
        ? "network"
        : error instanceof ApiError && error.status === 401
          ? "auth"
          : "error";
    const message =
      error instanceof ApiError
        ? error.problem.code
        : error instanceof Error
          ? error.message
          : "unknown";
    await this.options.queue.markFailed(item.idempotencyKey, message);
    // Signed out: nothing to wait for, the next sign-in or trigger tries again at once.
    this.nextAttemptAt = kind === "auth" ? 0 : this.now() + this.backoff(item.attempts + 1);
    this.set({ lastError: message, lastErrorKind: kind });
    return kind;
  }

  /** The file goes before the row: a crash in between leaves a row that `recover` finishes. */
  private async finish(item: QueueItem): Promise<void> {
    if (item.photoPath) await this.dropPhoto(item.photoPath);
    await this.options.queue.finishSynced(item.idempotencyKey);
  }

  private async forgetPhoto(item: QueueItem): Promise<void> {
    if (!item.photoPath) return;
    await this.dropPhoto(item.photoPath);
    await this.options.queue.clearPhoto(item.idempotencyKey);
  }

  private async dropPhoto(path: string): Promise<void> {
    try {
      await this.options.photos.remove(path);
    } catch {
      /* an orphan file costs space, never correctness */
    }
  }

  private set(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.listeners) listener(this.status);
  }
}

type Delivered = { kind: "synced" | "quarantined"; result: unknown };
