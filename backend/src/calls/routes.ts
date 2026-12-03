// POST /v1/calls — record a call to a Bloc representative (spec 002 FR-019; reason is CDC-OPT).
// Idempotent like entries and exits; a call made offline keeps its capture time.
import { BASE_PATH, routes } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import { writeAudit } from "../audit/audit.js";
import type { Db } from "../db/client.js";
import { calls, vehicles } from "../db/schema.js";
import { sendProblem } from "../http/problem.js";
import { parseBody, sendOk } from "../http/validate.js";
import {
  hashRequest,
  IdempotencyKeyReusedError,
  withIdempotency,
} from "../idempotency/idempotency.js";
import { FieldError } from "../visits/errors.js";

export function registerCallRoutes(app: FastifyInstance, deps: { db: Db }): void {
  app.post(`${BASE_PATH}${routes.recordCall.path}`, async (request, reply) => {
    const data = parseBody(routes.recordCall.request.json, request, reply);
    if (!data) return reply;
    const session = request.auth!.session;
    const guardId = session.guardId!;
    if (data.madeByGuardId && data.madeByGuardId !== guardId && !data.capturedOffline) {
      return sendProblem(reply, 422, "ATTRIBUTION_REJECTED");
    }
    const authorId = data.madeByGuardId ?? guardId;

    try {
      const result = await withIdempotency(
        deps.db,
        { key: data.idempotencyKey, guardId, route: "recordCall", requestHash: hashRequest(data) },
        async (tx) => {
          if (data.vehicleId) {
            const [vehicle] = await tx
              .select({ id: vehicles.id })
              .from(vehicles)
              .where(eq(vehicles.id, data.vehicleId));
            if (!vehicle) throw new FieldError("vehicleId", "Unknown vehicle");
          }
          const [call] = await tx
            .insert(calls)
            .values({
              vehicleId: data.vehicleId ?? null,
              guardId: authorId,
              bloc: data.bloc,
              occurredAt: data.capturedOffline ? new Date(data.capturedAt) : sql`now()`,
              capturedAt: new Date(data.capturedAt),
              sentAt: new Date(data.sentAt),
              offline: data.capturedOffline,
              reason: data.reason ?? null,
            })
            .returning({ id: calls.id });
          await writeAudit(tx, {
            actorRole: "guard",
            actorGuardId: authorId,
            action: "call.started",
            outcome: "success",
            sourceIp: request.ip,
            deviceId: session.deviceId,
            details: { callId: call!.id, bloc: data.bloc, withReason: Boolean(data.reason) },
          });
          return { status: 201, response: null };
        },
      );
      // Decision 2 of 2026-12-03: a replayed 201 is answered 200.
      return sendOk(reply, routes.recordCall, result.replay ? 200 : 201);
    } catch (error) {
      if (error instanceof FieldError) {
        return sendProblem(reply, 400, "VALIDATION_FAILED", {
          fields: [{ path: error.path, message: error.message }],
        });
      }
      if (error instanceof IdempotencyKeyReusedError) {
        return sendProblem(reply, 422, "IDEMPOTENCY_KEY_REUSED");
      }
      throw error;
    }
  });
}
