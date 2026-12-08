// Server-side sessions with opaque tokens (research 001 R-2, R-3; data-model.md "sessions").
// Times come from PostgreSQL's clock so every check uses one clock.
import type { SessionInfo } from "@visiteurs/contract";
import { and, eq, isNull, ne, sql } from "drizzle-orm";

import { writeAudit } from "../audit/audit.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { guards, sessions } from "../db/schema.js";
import { generateToken, hashToken } from "./tokens.js";

export type SessionRow = typeof sessions.$inferSelect;
export type EndReason = NonNullable<SessionRow["endReason"]>;

export interface AuthSession {
  session: SessionRow;
  guard: { id: string; identifier: string } | null;
}

export type AuthFailure = "UNAUTHENTICATED" | "SESSION_EXPIRED" | "SESSION_REVOKED";

export async function createSession(
  db: Db,
  config: Config,
  input: {
    role: "guard" | "supervisor";
    guardId: string | null;
    deviceId: string;
    /** A guard who must change the password gets a session limited to that (004 research D-2). */
    restricted?: boolean;
  },
): Promise<{ token: string; session: SessionRow }> {
  const token = generateToken();
  const ttl =
    input.role === "guard" ? config.guardSessionTtlSeconds : config.supervisorSessionTtlSeconds;
  const [session] = await db
    .insert(sessions)
    .values({
      tokenHash: hashToken(token),
      role: input.role,
      guardId: input.guardId,
      deviceId: input.deviceId,
      restricted: input.restricted ?? false,
      createdAt: sql`now()`,
      lastActivityAt: sql`now()`,
      expiresAt: sql`now() + make_interval(secs => ${ttl})`,
    })
    .returning();
  return { token, session: session! };
}

export function toSessionInfo(config: Config, auth: AuthSession): SessionInfo {
  return {
    role: auth.session.role,
    guard: auth.guard,
    expiresAt: auth.session.expiresAt.toISOString(),
    idleTimeoutSeconds:
      auth.session.role === "supervisor" ? config.supervisorIdleTimeoutSeconds : null,
    mustChangePassword: auth.session.restricted,
  };
}

/** Ends a session once; later calls keep the first reason. */
export async function endSession(db: Db, sessionId: string, reason: EndReason): Promise<void> {
  await db
    .update(sessions)
    .set({ endedAt: sql`now()`, endReason: reason })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.endedAt)));
}

/** Ends every open session of a guard (password change, deactivation — features 001/004). */
export async function revokeGuardSessions(
  db: Db,
  guardId: string,
  reason: "password_changed" | "deactivated",
): Promise<number> {
  const ended = await db
    .update(sessions)
    .set({ endedAt: sql`now()`, endReason: reason })
    .where(and(eq(sessions.guardId, guardId), isNull(sessions.endedAt)))
    .returning({ id: sessions.id });
  return ended.length;
}

/**
 * Ends every other open session of the same account after a password change: the guard's, or the
 * Responsable's (all supervisor sessions belong to the one account). The session that made the
 * change stays.
 */
export async function endOtherSessions(
  db: Db,
  keep: Pick<SessionRow, "id" | "role" | "guardId">,
): Promise<number> {
  const sameAccount =
    keep.role === "guard" ? eq(sessions.guardId, keep.guardId!) : eq(sessions.role, "supervisor");
  const ended = await db
    .update(sessions)
    .set({ endedAt: sql`now()`, endReason: "password_changed" })
    .where(and(sameAccount, isNull(sessions.endedAt), ne(sessions.id, keep.id)))
    .returning({ id: sessions.id });
  return ended.length;
}

const FAILURE_BY_REASON: Record<EndReason, AuthFailure> = {
  logout: "UNAUTHENTICATED",
  expired: "SESSION_EXPIRED",
  idle_timeout: "SESSION_EXPIRED",
  password_changed: "SESSION_REVOKED",
  deactivated: "SESSION_REVOKED",
};

/**
 * Checks a bearer token. Ends the session on the first request that finds it expired or idle.
 * Only requests with `X-User-Interaction: 1` refresh `last_activity_at` (R-3).
 */
export async function authenticate(
  db: Db,
  config: Config,
  token: string | undefined,
  userInteraction: boolean,
): Promise<{ ok: true; auth: AuthSession } | { ok: false; failure: AuthFailure }> {
  if (!token) return { ok: false, failure: "UNAUTHENTICATED" };

  const [row] = await db
    .select({
      session: sessions,
      guardIdentifier: guards.identifier,
      expired: sql<boolean>`now() >= ${sessions.expiresAt}`,
      idle: sql<boolean>`${sessions.role} = 'supervisor' AND now() - ${sessions.lastActivityAt} >= make_interval(secs => ${config.supervisorIdleTimeoutSeconds})`,
    })
    .from(sessions)
    .leftJoin(guards, eq(guards.id, sessions.guardId))
    .where(eq(sessions.tokenHash, hashToken(token)));
  if (!row) return { ok: false, failure: "UNAUTHENTICATED" };

  const { session } = row;
  if (session.endReason) return { ok: false, failure: FAILURE_BY_REASON[session.endReason] };

  if (row.expired || row.idle) {
    const reason: EndReason = row.expired ? "expired" : "idle_timeout";
    await endSession(db, session.id, reason);
    await writeAudit(db, {
      actorRole: session.role,
      ...(session.guardId && { actorGuardId: session.guardId }),
      action: "auth.session_end",
      outcome: "success",
      deviceId: session.deviceId,
      details: { sessionId: session.id, endReason: reason },
    });
    return { ok: false, failure: "SESSION_EXPIRED" };
  }

  if (userInteraction) {
    await db
      .update(sessions)
      .set({ lastActivityAt: sql`now()` })
      .where(eq(sessions.id, session.id));
  }
  return {
    ok: true,
    auth: {
      session,
      guard:
        session.guardId && row.guardIdentifier
          ? { id: session.guardId, identifier: row.guardIdentifier }
          : null,
    },
  };
}
