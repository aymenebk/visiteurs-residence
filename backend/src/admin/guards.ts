// Guard account administration — spec 004 US1, US3, US5: list with lock state, create, reset the
// password, deactivate / reactivate, unlock. Every change and its audit entry share a transaction,
// and the audit entries hold ids only: never a password.
import {
  ACTIVE_GUARD_LIMIT,
  BASE_PATH,
  routes,
  toFastifyPath,
  type GuardAccount,
  type RouteDef,
} from "@visiteurs/contract";
import { asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";

import { writeAudit, type AuditAction } from "../audit/audit.js";
import { hashPassword } from "../auth/hashing.js";
import { revokeGuardSessions } from "../auth/sessions.js";
import type { Db } from "../db/client.js";
import { guardLoginAttempts, guards } from "../db/schema.js";
import { sendProblem } from "../http/problem.js";
import { isRuleBreak, parseBodyCoded, parseParams, sendOk } from "../http/validate.js";
import type { Tx } from "../idempotency/idempotency.js";

type GuardRow = typeof guards.$inferSelect;

/** The PostgreSQL error code and constraint behind a failed statement (Drizzle wraps it). */
function constraintOf(error: unknown): { code?: string; constraint?: string } {
  return (error as { cause?: { code?: string; constraint?: string } }).cause ?? {};
}
const isActiveLimit = (error: unknown) => constraintOf(error).constraint === "guards_active_limit";
const isIdentifierTaken = (error: unknown) => constraintOf(error).code === "23505";

/** Lock state as the list shows it: a lock that has run out is no lock, and its count starts over. */
const lockColumns = {
  locked: sql<boolean>`coalesce(${guardLoginAttempts.lockedUntil} > now(), false)`,
  lockedUntil: sql<Date | null>`CASE WHEN ${guardLoginAttempts.lockedUntil} > now() THEN ${guardLoginAttempts.lockedUntil} END`,
  failedCount: sql<number>`CASE WHEN ${guardLoginAttempts.lockedUntil} <= now() THEN 0 ELSE coalesce(${guardLoginAttempts.failedCount}, 0) END`,
};

async function loadAccounts(db: Db | Tx, only?: string): Promise<GuardAccount[]> {
  const rows = await db
    .select({ guard: guards, ...lockColumns })
    .from(guards)
    .leftJoin(guardLoginAttempts, eq(guardLoginAttempts.identifierKey, guards.identifier))
    .where(only ? eq(guards.id, only) : undefined)
    .orderBy(asc(guards.identifier));
  return rows.map(({ guard, locked, lockedUntil, failedCount }) => ({
    id: guard.id,
    identifier: guard.identifier,
    active: guard.active,
    mustChangePassword: guard.mustChangePassword,
    lock: {
      locked,
      lockedUntil: lockedUntil ? new Date(lockedUntil).toISOString() : null,
      failedCount: Number(failedCount),
    },
    createdAt: guard.createdAt.toISOString(),
    deactivatedAt: guard.deactivatedAt?.toISOString() ?? null,
  }));
}

export function registerGuardAdminRoutes(app: FastifyInstance, deps: { db: Db }): void {
  const { db } = deps;
  const path = (route: RouteDef) => `${BASE_PATH}${toFastifyPath(route.path)}`;

  const auditAs = (tx: Tx, request: FastifyRequest, action: AuditAction, details: object) =>
    writeAudit(tx, {
      actorRole: "supervisor",
      action,
      outcome: "success",
      sourceIp: request.ip,
      deviceId: request.auth!.session.deviceId,
      details: { ...details },
    });

  app.get(path(routes.listGuards), async (_request, reply) => {
    const items = await loadAccounts(db);
    return sendOk(reply, routes.listGuards, 200, {
      activeCount: items.filter((g) => g.active).length,
      activeLimit: ACTIVE_GUARD_LIMIT,
      items,
    });
  });

  app.post(path(routes.createGuard), async (request, reply) => {
    const body = parseBodyCoded(routes.createGuard.request.json, request, reply, (issue) =>
      isRuleBreak(issue, "initialPassword") ? "PASSWORD_POLICY" : undefined,
    );
    if (!body) return reply;
    const identifier = body.identifier.toLowerCase(); // stored lower-case, unique without case (D-7)
    const passwordHash = await hashPassword(body.initialPassword);

    try {
      const created = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(guards)
          .values({
            identifier,
            passwordHash,
            passwordChangedAt: sql`now()`,
            // The guard types this password only once: the first login must replace it (spec FR-003).
            mustChangePassword: true,
          })
          .returning({ id: guards.id });
        await auditAs(tx, request, "admin.guard_created", { guardId: row!.id });
        return row!.id;
      });
      const [account] = await loadAccounts(db, created);
      return sendOk(reply, routes.createGuard, 201, account);
    } catch (error) {
      if (isActiveLimit(error)) return sendProblem(reply, 409, "ACTIVE_GUARD_LIMIT");
      if (isIdentifierTaken(error)) return sendProblem(reply, 409, "IDENTIFIER_TAKEN");
      throw error;
    }
  });

  app.put(path(routes.resetGuardPassword), async (request, reply) => {
    const params = parseParams(routes.resetGuardPassword.params, request, reply);
    if (!params) return reply;
    const body = parseBodyCoded(routes.resetGuardPassword.request.json, request, reply, (issue) =>
      isRuleBreak(issue, "newPassword") ? "PASSWORD_POLICY" : undefined,
    );
    if (!body) return reply;
    const passwordHash = await hashPassword(body.newPassword);

    const done = await db.transaction(async (tx) => {
      const [guard] = await tx
        .select()
        .from(guards)
        .where(eq(guards.id, params.guardId))
        .for("update");
      if (!guard) return false;
      await tx
        .update(guards)
        .set({ passwordHash, passwordChangedAt: sql`now()`, mustChangePassword: true })
        .where(eq(guards.id, guard.id));
      // Effective at once: the lock is cleared and every open session ends (SESSION_REVOKED).
      await tx
        .delete(guardLoginAttempts)
        .where(eq(guardLoginAttempts.identifierKey, guard.identifier));
      const sessionsEnded = await revokeGuardSessions(tx, guard.id, "password_changed");
      await auditAs(tx, request, "admin.guard_password_reset", {
        guardId: guard.id,
        sessionsEnded,
      });
      return true;
    });
    return done
      ? sendOk(reply, routes.resetGuardPassword, 204)
      : sendProblem(reply, 404, "GUARD_NOT_FOUND");
  });

  /** Locks the guard row, applies `change` if it is needed, and audits only a real change. */
  const changeActive = (
    route: RouteDef,
    wanted: boolean,
    after: (tx: Tx, guard: GuardRow) => Promise<Record<string, unknown>>,
    action: AuditAction,
  ) =>
    app.post(path(route), async (request, reply) => {
      const params = parseParams(route.params!, request, reply) as { guardId: string } | undefined;
      if (!params) return reply;
      try {
        const found = await db.transaction(async (tx) => {
          const [guard] = await tx
            .select()
            .from(guards)
            .where(eq(guards.id, params.guardId))
            .for("update");
          if (!guard) return false;
          if (guard.active === wanted) return true; // already so: idempotent, nothing to log
          await tx
            .update(guards)
            .set({ active: wanted, deactivatedAt: wanted ? null : sql`now()` })
            .where(eq(guards.id, guard.id));
          await auditAs(tx, request, action, { guardId: guard.id, ...(await after(tx, guard)) });
          return true;
        });
        return found ? sendOk(reply, route, 204) : sendProblem(reply, 404, "GUARD_NOT_FOUND");
      } catch (error) {
        if (isActiveLimit(error)) return sendProblem(reply, 409, "ACTIVE_GUARD_LIMIT");
        throw error;
      }
    });

  changeActive(
    routes.deactivateGuard,
    false,
    async (tx, guard) => ({
      sessionsEnded: await revokeGuardSessions(tx, guard.id, "deactivated"),
    }),
    "admin.guard_deactivated",
  );
  changeActive(routes.reactivateGuard, true, () => Promise.resolve({}), "admin.guard_reactivated");

  app.post(path(routes.unlockGuard), async (request, reply) => {
    const params = parseParams(routes.unlockGuard.params, request, reply);
    if (!params) return reply;
    const done = await db.transaction(async (tx) => {
      const [guard] = await tx.select().from(guards).where(eq(guards.id, params.guardId));
      if (!guard) return false;
      const cleared = await tx
        .delete(guardLoginAttempts)
        .where(eq(guardLoginAttempts.identifierKey, guard.identifier))
        .returning({ key: guardLoginAttempts.identifierKey });
      if (cleared.length > 0)
        await auditAs(tx, request, "admin.guard_unlocked", { guardId: guard.id });
      return true;
    });
    return done
      ? sendOk(reply, routes.unlockGuard, 204)
      : sendProblem(reply, 404, "GUARD_NOT_FOUND");
  });
}
