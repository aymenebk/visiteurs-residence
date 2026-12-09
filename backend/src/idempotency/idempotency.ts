// Idempotency — research 002 D-6. Every entry, exit and call carries a client-generated key; the
// answer to the first successful request is stored in the same transaction as the change, and any
// retry with the same key and the same request gets that answer back. Used unchanged by 005's sync.
import { createHash } from "node:crypto";

import { eq, sql } from "drizzle-orm";

import type { Db } from "../db/client.js";
import { idempotencyRecords } from "../db/schema.js";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface IdempotencyContext {
  key: string;
  /** Session guard that sent the request (kept for the audit trail). */
  guardId: string;
  route: string;
  requestHash: Buffer;
}

export interface StoredAnswer {
  status: number;
  response: unknown;
  /** Visit, exit-without-entry event or quarantined item created: lets 003's deletions find the record. */
  resourceId?: string;
}

/** The key was already used for a different request (error code IDEMPOTENCY_KEY_REUSED). */
export class IdempotencyKeyReusedError extends Error {
  constructor(key: string) {
    super(`Idempotency key ${key} was already used for a different request`);
    this.name = "IdempotencyKeyReusedError";
  }
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/**
 * SHA-256 of the request data (key order does not matter) and of the photo, if any. The author
 * (`madeByGuardId`) is part of the data, so the same item resent by another signed-in guard after
 * an interrupted sync (005) is still recognised as the same request. `sentAt` is left out: the
 * phone sets it again on every retry (005 contracts/sync.md, drift check), so a retry after a lost
 * answer is still the same request.
 */
export function hashRequest(data: unknown, photoSha256?: Buffer): Buffer {
  const stable = { ...(data as Record<string, unknown>) };
  delete stable["sentAt"];
  const hash = createHash("sha256").update(JSON.stringify(canonical(stable)));
  if (photoSha256) hash.update(photoSha256);
  return hash.digest();
}

/**
 * Runs `change` at most once per key. One transaction holds an advisory lock on the key, so two
 * simultaneous requests with the same key are serialized: the second sees the stored answer.
 * Only successful answers (2xx) are stored; if `change` throws, nothing is stored and the
 * transaction is rolled back, so the client can retry.
 */
export async function withIdempotency(
  db: Db,
  context: IdempotencyContext,
  change: (tx: Tx) => Promise<StoredAnswer>,
): Promise<StoredAnswer & { replay: boolean }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${context.key}, 0))`);

    const [existing] = await tx
      .select()
      .from(idempotencyRecords)
      .where(eq(idempotencyRecords.key, context.key));
    if (existing) {
      if (existing.route !== context.route || !existing.requestHash.equals(context.requestHash)) {
        throw new IdempotencyKeyReusedError(context.key);
      }
      return { replay: true, status: existing.status, response: existing.response };
    }

    const answer = await change(tx);
    if (answer.status >= 200 && answer.status < 300) {
      await tx.insert(idempotencyRecords).values({
        key: context.key,
        guardId: context.guardId,
        route: context.route,
        requestHash: context.requestHash,
        status: answer.status,
        // A body-less answer (e.g. a recorded call) is stored as JSON null, not SQL NULL.
        response: answer.response ?? sql`'null'::jsonb`,
        resourceId: answer.resourceId ?? null,
      });
    }
    return { replay: false, ...answer };
  });
}

/** Records are kept 30 days (data-model.md); run daily. */
export async function purgeIdempotencyRecords(db: Db, days = 30): Promise<number> {
  const removed = await db
    .delete(idempotencyRecords)
    .where(sql`${idempotencyRecords.createdAt} < now() - make_interval(days => ${days})`)
    .returning({ key: idempotencyRecords.key });
  return removed.length;
}
