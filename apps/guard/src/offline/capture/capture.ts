// The offline capture path (005:T016, US1/US2): an entry, an exit or a call that cannot be sent is
// written to the queue with its photo file, `capturedOffline = true` and the guard who made it
// (`madeByGuardId`, research D-5). The sync engine (T017) sends it later in capture order.
import type { CallRequest, EntryRequest, ExitRequest, PhotoUpload } from "@visiteurs/contract";

import type { OfflineQueue, QueueItem, QueueKind } from "../db/queue";
import type { PhotoStore } from "./photoStore";

/** Research D-7: below the first limit the guard is warned, below the second nothing is recorded. */
export const STORAGE_WARN_BYTES = 200 * 1024 * 1024;
export const STORAGE_REFUSE_BYTES = 50 * 1024 * 1024;

/** The phone is full: the entry or exit was NOT recorded, and the guard must be told. */
export class StorageFullError extends Error {
  constructor() {
    super("Not enough free storage to record offline");
    this.name = "StorageFullError";
  }
}

/** What a flow knows when it queues: the request without the offline fields the capture adds. */
type Flow<T> = Omit<T, "capturedOffline" | "sentAt">;

export interface CaptureOptions {
  /** The signed-in guard (the one who made the item), written to `madeByGuardId`. */
  guardId: string;
  /** Photo taken for an entry/exit; null for « sans photo ». */
  photo?: PhotoUpload | null;
}

/** A `PhotoUpload` that is a file on the phone (not a Blob): its URI. */
function photoUri(photo: PhotoUpload | null | undefined): string | null {
  return photo && "uri" in photo ? photo.uri : null;
}

export class OfflineCapture {
  constructor(
    private readonly queue: OfflineQueue,
    private readonly photos: PhotoStore,
    private readonly now: () => Date = () => new Date(),
    private readonly freeBytes: () => number = () => Infinity,
  ) {}

  entry(request: Flow<EntryRequest>, options: CaptureOptions): Promise<QueueItem> {
    return this.add("entry", request, options);
  }

  exit(request: Flow<ExitRequest>, options: CaptureOptions): Promise<QueueItem> {
    return this.add("exit", request, options);
  }

  /** A call has no photo. */
  call(request: Flow<CallRequest>, options: Pick<CaptureOptions, "guardId">): Promise<QueueItem> {
    return this.add("call", request, options);
  }

  private async add(
    kind: QueueKind,
    request: Flow<EntryRequest> | Flow<ExitRequest> | Flow<CallRequest>,
    { guardId, photo }: CaptureOptions,
  ): Promise<QueueItem> {
    // The same key twice keeps the first item (a double tap, a retry): no second file either.
    const existing = await this.queue.get(request.idempotencyKey);
    if (existing) return existing;

    // A call is a few bytes and has already been placed: it is always kept.
    if (kind !== "call" && this.freeBytes() < STORAGE_REFUSE_BYTES) throw new StorageFullError();

    const source = photoUri(photo);
    const storedPhoto = source ? await this.photos.save(source, request.idempotencyKey) : null;
    // `sentAt` is the time of the send, set again by the engine; here it is the capture time so the
    // stored payload already validates as a request.
    const payload = {
      ...request,
      capturedOffline: true,
      sentAt: this.now().toISOString(),
      madeByGuardId: guardId,
    };
    try {
      return await this.queue.enqueue({
        idempotencyKey: request.idempotencyKey,
        kind,
        payload,
        photoPath: storedPhoto,
        capturedAt: request.capturedAt,
      });
    } catch (error) {
      // Nothing was queued: do not leave an orphan photo behind.
      if (storedPhoto) await this.photos.remove(storedPhoto);
      throw error;
    }
  }
}
