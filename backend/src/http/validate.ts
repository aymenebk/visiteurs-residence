// Requests and responses are checked against the contract schemas (research 001 PWD-1/PWD-3):
// a request that does not match gets 400 VALIDATION_FAILED; a response that does not match is a bug
// and fails loudly instead of reaching the apps.
import type { ErrorCode, RouteDef } from "@visiteurs/contract";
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

interface Issue {
  path: PropertyKey[];
  code: string;
  message: string;
}

/**
 * Like parseBody, but a problem with a field can have its own error code (contract: a weak password
 * is PASSWORD_POLICY, an unusable phone PHONE_INVALID) instead of the generic VALIDATION_FAILED.
 * `codeFor` returns that code for an issue, or undefined to keep VALIDATION_FAILED.
 */
export function parseBodyCoded<S extends z.ZodType>(
  schema: S,
  request: FastifyRequest,
  reply: FastifyReply,
  codeFor: (issue: Issue) => ErrorCode | undefined,
): z.output<S> | undefined {
  const result = schema.safeParse(request.body);
  if (result.success) return result.data;
  const issues = result.error.issues as Issue[];
  const code = issues.map(codeFor).find((c) => c !== undefined) ?? "VALIDATION_FAILED";
  void sendProblem(reply, 400, code, {
    fields: issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
  });
  return undefined;
}

/** A value of the wrong type is a malformed request; only a string that breaks the rule is a policy error. */
export const isRuleBreak = (issue: Issue, field: string): boolean =>
  issue.path[0] === field && issue.code !== "invalid_type";
