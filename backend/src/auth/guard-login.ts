// Guard sign-in with lockout (spec 001 FR-001…FR-006; research R-4, R-6).
import type { GuardLoginRequest } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";

import { writeAudit } from "../audit/audit.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { guardLoginAttempts, guards } from "../db/schema.js";
import { verifyAgainstDummy, verifyPassword } from "./hashing.js";
import { createSession, toSessionInfo } from "./sessions.js";

export type GuardLoginResult =
  | { ok: true; body: ReturnType<typeof toSessionInfo> & { token: string } }
  | { ok: false; status: 401; code: "INVALID_CREDENTIALS" }
  | { ok: false; status: 423; code: "ACCOUNT_TEMPORARILY_LOCKED"; retryAfterSeconds: number };

/** Counters are keyed by the normalized identifier, existing or not (R-4). */
export const identifierKey = (identifier: string) => identifier.trim().toLowerCase();

export async function guardLogin(
  db: Db,
  config: Config,
  input: GuardLoginRequest,
  context: { ip: string },
): Promise<GuardLoginResult> {
  const key = identifierKey(input.identifier);
  const audit = { deviceId: input.deviceId, sourceIp: context.ip };

  // 1. Locked: refused without checking the password and without counting.
  const [lock] = await db
    .select({
      retryAfter: sql<number>`ceil(extract(epoch from ${guardLoginAttempts.lockedUntil} - now()))::int`,
    })
    .from(guardLoginAttempts)
    .where(
      sql`${guardLoginAttempts.identifierKey} = ${key} AND ${guardLoginAttempts.lockedUntil} > now()`,
    );
  if (lock) {
    await writeAudit(db, {
      actorRole: "anonymous",
      attemptedIdentifier: key,
      action: "auth.login",
      outcome: "denied",
      ...audit,
      details: { reason: "locked" },
    });
    return {
      ok: false,
      status: 423,
      code: "ACCOUNT_TEMPORARILY_LOCKED",
      retryAfterSeconds: Math.max(1, lock.retryAfter),
    };
  }

  // 2. Check the password; unknown identifiers cost the same time (R-6).
  const [guard] = await db.select().from(guards).where(eq(guards.identifier, key));
  const valid = guard?.active
    ? await verifyPassword(guard.passwordHash, input.password)
    : await verifyAgainstDummy(input.password);

  if (valid && guard) {
    await db.delete(guardLoginAttempts).where(eq(guardLoginAttempts.identifierKey, key));
    const { token, session } = await createSession(db, config, {
      role: "guard",
      guardId: guard.id,
      deviceId: input.deviceId,
      restricted: guard.mustChangePassword,
    });
    await writeAudit(db, {
      actorRole: "guard",
      actorGuardId: guard.id,
      action: "auth.login",
      outcome: "success",
      ...audit,
      details: { sessionId: session.id },
    });
    const info = toSessionInfo(config, {
      session,
      guard: { id: guard.id, identifier: guard.identifier },
    });
    return { ok: true, body: { ...info, token } };
  }

  // 3. Count the failure in one atomic statement; lock on reaching the threshold. A lock that has
  //    already ended restarts the count at 1. The count never exceeds the threshold.
  const threshold = config.guardLockoutThreshold;
  const newCount = sql`CASE
      WHEN ${guardLoginAttempts.lockedUntil} IS NOT NULL AND ${guardLoginAttempts.lockedUntil} <= now() THEN 1
      ELSE LEAST(${guardLoginAttempts.failedCount} + 1, ${threshold}) END`;
  const [counter] = await db
    .insert(guardLoginAttempts)
    .values({
      identifierKey: key,
      failedCount: 1,
      lockedUntil:
        threshold <= 1 ? sql`now() + make_interval(secs => ${config.guardLockoutSeconds})` : null,
      lastFailedAt: sql`now()`,
    })
    .onConflictDoUpdate({
      target: guardLoginAttempts.identifierKey,
      set: {
        failedCount: newCount,
        lockedUntil: sql`CASE WHEN ${newCount} >= ${threshold}
          THEN now() + make_interval(secs => ${config.guardLockoutSeconds}) ELSE NULL END`,
        lastFailedAt: sql`now()`,
      },
    })
    .returning({
      failedCount: guardLoginAttempts.failedCount,
      retryAfter: sql<
        number | null
      >`ceil(extract(epoch from ${guardLoginAttempts.lockedUntil} - now()))::int`,
    });

  await writeAudit(db, {
    actorRole: "anonymous",
    attemptedIdentifier: key,
    action: "auth.login",
    outcome: "failure",
    ...audit,
    details: { failedCount: counter!.failedCount },
  });

  if (counter!.retryAfter !== null) {
    await writeAudit(db, {
      actorRole: "anonymous",
      attemptedIdentifier: key,
      action: "auth.lockout",
      outcome: "denied",
      ...audit,
      details: { lockSeconds: config.guardLockoutSeconds },
    });
    return {
      ok: false,
      status: 423,
      code: "ACCOUNT_TEMPORARILY_LOCKED",
      retryAfterSeconds: Math.max(1, counter!.retryAfter),
    };
  }
  return { ok: false, status: 401, code: "INVALID_CREDENTIALS" };
}
