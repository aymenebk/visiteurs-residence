// RFC 9457 problem+json with a stable `code` (research 001 R-7; contracts/rbac-and-errors.md).
import { PROBLEM_MEDIA_TYPE, type ErrorCode } from "@visiteurs/contract";
import type { FastifyReply } from "fastify";

type Code = ErrorCode | "NOT_FOUND";

const TITLES: Partial<Record<Code, string>> = {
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

export function sendProblem(
  reply: FastifyReply,
  status: number,
  code: Code,
  extra: Record<string, unknown> = {},
): FastifyReply {
  return reply
    .code(status)
    .type(PROBLEM_MEDIA_TYPE)
    .send({ type: "about:blank", title: TITLES[code] ?? code, status, code, ...extra });
}
