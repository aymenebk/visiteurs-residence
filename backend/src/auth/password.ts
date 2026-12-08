// POST /v1/auth/password — a guard changes the initial password (only while it is required) and the
// Responsable changes their own (spec 004 US4; research D-2, D-3). Everything sits in one
// transaction: the new hash, the end of the other sessions, the audit entry.
import { BASE_PATH, routes, toFastifyPath } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import { writeAudit } from "../audit/audit.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { guards, sessions, supervisor } from "../db/schema.js";
import { sendProblem } from "../http/problem.js";
import { isRuleBreak, parseBodyCoded, sendOk } from "../http/validate.js";
import { hashPassword, verifyPassword } from "./hashing.js";
import { endOtherSessions } from "./sessions.js";

export function registerPasswordRoutes(
  app: FastifyInstance,
  deps: { db: Db; config: Config },
): void {
  const { db } = deps;
  const route = routes.changeOwnPassword;

  app.post(`${BASE_PATH}${toFastifyPath(route.path)}`, async (request, reply) => {
    const { session } = request.auth!;

    // A guard may use this route only while the change is required; otherwise it is not theirs to
    // call (the Responsable can always change their own).
    if (session.role === "guard" && !session.restricted) {
      return sendProblem(reply, 403, "FORBIDDEN_ROLE");
    }
    const body = parseBodyCoded(route.request.json, request, reply, (issue) =>
      isRuleBreak(issue, "newPassword") ? "PASSWORD_POLICY" : undefined,
    );
    if (!body) return reply;

    const [account] =
      session.role === "guard"
        ? await db
            .select({ hash: guards.passwordHash })
            .from(guards)
            .where(eq(guards.id, session.guardId!))
        : await db
            .select({ hash: supervisor.passwordHash })
            .from(supervisor)
            .where(eq(supervisor.id, 1));
    // 400, not 401: the session is fine, so the app must not sign the user out.
    if (!account || !(await verifyPassword(account.hash, body.currentPassword))) {
      return sendProblem(reply, 400, "CURRENT_PASSWORD_WRONG");
    }
    if (body.newPassword === body.currentPassword) {
      return sendProblem(reply, 400, "PASSWORD_UNCHANGED");
    }

    const hash = await hashPassword(body.newPassword);
    await db.transaction(async (tx) => {
      if (session.role === "guard") {
        await tx
          .update(guards)
          .set({ passwordHash: hash, passwordChangedAt: sql`now()`, mustChangePassword: false })
          .where(eq(guards.id, session.guardId!));
      } else {
        await tx
          .update(supervisor)
          .set({ passwordHash: hash, passwordChangedAt: sql`now()` })
          .where(eq(supervisor.id, 1));
      }
      // This session carries on, no longer restricted; every other one of the account ends.
      await tx.update(sessions).set({ restricted: false }).where(eq(sessions.id, session.id));
      const ended = await endOtherSessions(tx, session);
      await writeAudit(tx, {
        actorRole: session.role,
        ...(session.guardId && { actorGuardId: session.guardId }),
        action: "auth.password_changed",
        outcome: "success",
        sourceIp: request.ip,
        deviceId: session.deviceId,
        details: { sessionId: session.id, otherSessionsEnded: ended },
      });
    });
    return sendOk(reply, route, 204);
  });
}
