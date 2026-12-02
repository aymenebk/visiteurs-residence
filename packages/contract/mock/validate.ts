import type { FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";

import type { RouteDef } from "../src/routes";
import { sendProblem } from "./problem";

/** Validates a JSON body with the contract schema; answers 400 VALIDATION_FAILED otherwise. */
export function parseBody<S extends z.ZodType>(
  schema: S,
  request: FastifyRequest,
  reply: FastifyReply,
): z.output<S> | undefined {
  const result = schema.safeParse(request.body);
  if (result.success) return result.data;
  void sendProblem(reply, 400, "VALIDATION_FAILED", {
    fields: result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  });
  return undefined;
}

/**
 * Sends a success body after checking it against the route's response schema, so the mock can
 * never answer something the contract does not allow.
 */
export function reply200(reply: FastifyReply, route: RouteDef, body: unknown, status = 200) {
  const schema = route.responses[status]?.schema;
  if (!schema) throw new Error(`${route.operationId}: no ${status} response in the contract`);
  return reply.code(status).send(schema.parse(body));
}
