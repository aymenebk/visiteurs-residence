// Responsable sign-in: never locked; a growing delay per (account, source) after repeated failures
// (spec 001 FR-007, FR-010, Q3 [DECISION]; research R-5).
import type { SupervisorLoginRequest } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";

import { writeAudit } from "../audit/audit.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { supervisor, supervisorLoginThrottle } from "../db/schema.js";
import { verifyAgainstDummy, verifyPassword } from "./hashing.js";
import { createSession, toSessionInfo } from "./sessions.js";

export type SupervisorLoginResult =
  | { ok: true; body: ReturnType<typeof toSessionInfo> & { token: string } }
  | { ok: false; status: 401; code: "INVALID_CREDENTIALS" }
  | { ok: false; status: 429; code: "LOGIN_THROTTLED"; retryAfterSeconds: number };

/** Seconds to wait after `failures` failures: none for 3, then 2, 4, 8… capped at 5 minutes. */
export function throttleDelaySeconds(failures: number): number {
  return failures <= 3 ? 0 : Math.min(2 ** (failures - 3), 300);
}

export async function supervisorLogin(
  db: Db,
  config: Config,
  input: SupervisorLoginRequest,
  context: { ip: string },
): Promise<SupervisorLoginResult> {
  const sourceKey = `${context.ip}|${input.deviceId}`;
  const audit = { deviceId: input.deviceId, sourceIp: context.ip };

  // Too early: refused without checking the password.
  const [wait] = await db
    .select({
      retryAfter: sql<number>`ceil(extract(epoch from ${supervisorLoginThrottle.nextAllowedAt} - now()))::int`,
    })
    .from(supervisorLoginThrottle)
    .where(
      sql`${supervisorLoginThrottle.sourceKey} = ${sourceKey} AND ${supervisorLoginThrottle.nextAllowedAt} > now()`,
    );
  if (wait) {
    const retryAfterSeconds = Math.max(1, wait.retryAfter);
    await writeAudit(db, {
      actorRole: "anonymous",
      action: "auth.throttled",
      outcome: "denied",
      ...audit,
      details: { retryAfterSeconds },
    });
    return { ok: false, status: 429, code: "LOGIN_THROTTLED", retryAfterSeconds };
  }

  const [account] = await db.select().from(supervisor).where(eq(supervisor.id, 1));
  const valid = account
    ? await verifyPassword(account.passwordHash, input.password)
    : await verifyAgainstDummy(input.password);

  if (valid) {
    await db
      .delete(supervisorLoginThrottle)
      .where(eq(supervisorLoginThrottle.sourceKey, sourceKey));
    const { token, session } = await createSession(db, config, {
      role: "supervisor",
      guardId: null,
      deviceId: input.deviceId,
    });
    await writeAudit(db, {
      actorRole: "supervisor",
      action: "auth.login",
      outcome: "success",
      ...audit,
      details: { sessionId: session.id },
    });
    return { ok: true, body: { ...toSessionInfo(config, { session, guard: null }), token } };
  }

  // Count the failure and set the next allowed time in one statement.
  const newCount = sql`${supervisorLoginThrottle.failedCount} + 1`;
  const delay = sql`CASE WHEN ${newCount} <= 3 THEN 0 ELSE LEAST(power(2, ${newCount} - 3), 300) END`;
  const [row] = await db
    .insert(supervisorLoginThrottle)
    .values({ sourceKey, failedCount: 1, nextAllowedAt: sql`now()` })
    .onConflictDoUpdate({
      target: supervisorLoginThrottle.sourceKey,
      set: { failedCount: newCount, nextAllowedAt: sql`now() + make_interval(secs => ${delay})` },
    })
    .returning({ failedCount: supervisorLoginThrottle.failedCount });

  await writeAudit(db, {
    actorRole: "anonymous",
    action: "auth.login",
    outcome: "failure",
    ...audit,
    details: { failedCount: row!.failedCount },
  });
  return { ok: false, status: 401, code: "INVALID_CREDENTIALS" };
}
