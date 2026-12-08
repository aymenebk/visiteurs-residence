// PATCH /v1/blocs/{number} — the Responsable changes a Bloc's representative (spec 004 US2). The
// guards' call screen reads GET /v1/blocs (no-store) each time, so the new number is used at once.
import { BASE_PATH, normalizePhone, routes, toFastifyPath, type Bloc } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import { writeAudit } from "../audit/audit.js";
import type { Db } from "../db/client.js";
import { blocs } from "../db/schema.js";
import { sendProblem } from "../http/problem.js";
import { isRuleBreak, parseBodyCoded, parseParams, sendOk } from "../http/validate.js";

export function registerBlocAdminRoutes(app: FastifyInstance, deps: { db: Db }): void {
  const { db } = deps;
  const route = routes.updateBloc;

  app.patch(`${BASE_PATH}${toFastifyPath(route.path)}`, async (request, reply) => {
    const params = parseParams(route.params, request, reply);
    if (!params) return reply;
    // A string that is not a phone number is PHONE_INVALID; anything else wrong is VALIDATION_FAILED.
    const body = parseBodyCoded(route.request.json, request, reply, (issue) =>
      isRuleBreak(issue, "representativePhone") ? "PHONE_INVALID" : undefined,
    );
    if (!body) return reply;

    // Only the fields that were sent change; null (or a blank name) clears one.
    const changes: Partial<typeof blocs.$inferInsert> = {};
    if (body.representativeName !== undefined) {
      changes.representativeName = body.representativeName?.trim() || null;
    }
    if (body.representativePhone !== undefined) {
      changes.representativePhone =
        body.representativePhone === null ? null : normalizePhone(body.representativePhone);
    }

    const { session } = request.auth!;
    const updated = await db.transaction(async (tx) => {
      const [bloc] = await tx
        .update(blocs)
        .set({ ...changes, updatedAt: sql`now()` })
        .where(eq(blocs.number, params.number))
        .returning();
      if (!bloc) return undefined;
      await writeAudit(tx, {
        actorRole: "supervisor",
        action: "admin.bloc_contact_updated",
        outcome: "success",
        sourceIp: request.ip,
        deviceId: session.deviceId,
        // Which fields changed, never the values: a phone number is personal data.
        details: { bloc: bloc.number, fields: Object.keys(body) },
      });
      return bloc;
    });
    if (!updated) return sendProblem(reply, 404, "NOT_FOUND");

    const result: Bloc = {
      number: updated.number,
      representativeName: updated.representativeName,
      representativePhone: updated.representativePhone,
    };
    return sendOk(reply, route, 200, result);
  });
}
