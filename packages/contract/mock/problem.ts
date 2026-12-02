import type { FastifyReply } from "fastify";

import { PROBLEM_MEDIA_TYPE, type ErrorCode } from "../src/errors";

const TITLES: Partial<Record<ErrorCode | "NOT_FOUND", string>> = {
  VALIDATION_FAILED: "Validation failed",
  INVALID_CREDENTIALS: "Invalid credentials",
  ACCOUNT_TEMPORARILY_LOCKED: "Account temporarily locked",
  LOGIN_THROTTLED: "Login throttled",
  UNAUTHENTICATED: "Authentication required",
  SESSION_EXPIRED: "Session expired",
  SESSION_REVOKED: "Session revoked",
  FORBIDDEN_ROLE: "Forbidden for this role",
  INTERNAL_ERROR: "Internal error",
  NOT_FOUND: "Not found",
};

/** RFC 9457 problem+json, as the backend sends it (research 001 R-7). */
export function sendProblem(
  reply: FastifyReply,
  status: number,
  code: ErrorCode | "NOT_FOUND",
  extra: Record<string, unknown> = {},
): FastifyReply {
  return reply
    .code(status)
    .type(PROBLEM_MEDIA_TYPE)
    .send({ type: "about:blank", title: TITLES[code] ?? code, status, code, ...extra });
}
