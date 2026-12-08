// Error format: RFC 9457 problem+json with a stable `code` (research 001 R-7).
// Catalogue: specs/001-auth-rbac/contracts/rbac-and-errors.md and
// specs/002-vehicle-entry-exit/contracts/rules-and-errors.md. Apps show their own French text per
// code (packages/mobile-core), never the server's title/detail.
import { z } from "zod";

import { openEnum } from "./common";

export const ERROR_CODES = [
  // 001
  "VALIDATION_FAILED",
  "INVALID_CREDENTIALS",
  "ACCOUNT_TEMPORARILY_LOCKED",
  "LOGIN_THROTTLED",
  "UNAUTHENTICATED",
  "SESSION_EXPIRED",
  "SESSION_REVOKED",
  "FORBIDDEN_ROLE",
  "INTERNAL_ERROR",
  // 002
  "VEHICLE_NOT_FOUND",
  "VISIT_ALREADY_OPEN",
  "NO_OPEN_VISIT",
  "PLATE_NONSTANDARD_UNCONFIRMED",
  "PHOTO_REQUIRED",
  "PHOTO_INVALID",
  "IDEMPOTENCY_KEY_REUSED",
  "ATTRIBUTION_REJECTED",
  "EXIT_BEFORE_ENTRY", // quarantine reason only (offline exit earlier than the entry)
  // 003
  "VISIT_NOT_FOUND",
  "PHOTO_NOT_FOUND",
  "REVIEW_ITEM_NOT_FOUND",
  "SIGNATURE_INVALID",
  "SEARCH_INVALID",
  // 004
  "PASSWORD_CHANGE_REQUIRED",
  "PASSWORD_POLICY",
  "CURRENT_PASSWORD_WRONG",
  "PASSWORD_UNCHANGED",
  "IDENTIFIER_TAKEN",
  "ACTIVE_GUARD_LIMIT",
  "GUARD_NOT_FOUND",
  "PHONE_INVALID",
  // 005
  "GUARD_INACTIVE", // quarantine reason: the author exists but is deactivated (batch 2 Q6)
  "QUARANTINED_ITEM_NOT_FOUND",
  // 006
  "EXPORT_NOT_FOUND", // also after the file expired
  "EXPORT_QUEUE_FULL", // 3 jobs already queued or running
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export function isKnownErrorCode(code: string): code is ErrorCode {
  return (ERROR_CODES as readonly string[]).includes(code);
}

/** Unknown extra members (e.g. `openVisit` on VISIT_ALREADY_OPEN) are kept, not stripped. */
export const Problem = z.looseObject({
  type: z.string(),
  title: z.string(),
  status: z.int(),
  code: openEnum(ERROR_CODES, "Stable error code."),
  detail: z.string().optional(),
  retryAfterSeconds: z.int().min(0).optional(),
  fields: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});
export type Problem = z.infer<typeof Problem>;

export const PROBLEM_MEDIA_TYPE = "application/problem+json";
