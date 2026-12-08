// Requests and responses are checked against the contract schemas (research 001 PWD-1/PWD-3):
// a request that does not match gets 400 VALIDATION_FAILED; a response that does not match is a bug
// and fails loudly instead of reaching the apps.
import type { RouteDef } from "@visiteurs/contract";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";

import { sendProblem } from "./problem.js";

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

export function sendOk(
  reply: FastifyReply,
  route: RouteDef,
  status: number,
  body?: unknown,
): FastifyReply {
  const response = route.responses[status];
  if (!response || status >= 400) {
    throw new Error(`${route.operationId}: ${status} is not a success response in the contract`);
  }
  if (!response.schema) return reply.code(status).send();
  return reply.code(status).send(response.schema.parse(body));
}

function parseValue<S extends z.ZodType>(
  schema: S,
  value: unknown,
  reply: FastifyReply,
): z.output<S> | undefined {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  void sendProblem(reply, 400, "VALIDATION_FAILED", {
    fields: result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  });
  return undefined;
}

/** Path parameters (`/vehicles/:vehicleId`): a malformed id is a 400, not a database error. */
export function parseParams<S extends z.ZodType>(
  schema: S,
  request: FastifyRequest,
  reply: FastifyReply,
): z.output<S> | undefined {
  return parseValue(schema, request.params, reply);
}

export function parseQuery<S extends z.ZodType>(
  schema: S,
  request: FastifyRequest,
  reply: FastifyReply,
): z.output<S> | undefined {
  return parseValue(schema, request.query, reply);
}
