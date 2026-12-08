import type { ErrorCode as ContractErrorCode } from "@visiteurs/contract";

import { coreT, type MessageParams, type Translator } from "./i18n";
import type { CoreMessageKey } from "./fr";

/**
 * Error code → message key. `Record<ContractErrorCode, …>` makes the map exhaustive: a code added to
 * `packages/contract` (errors.ts) fails typecheck here until it has a French message (001:T036).
 * Type-only import, so the contract (and zod) is never bundled into the apps.
 */
export const ERROR_MESSAGE_KEYS = {
  // 001
  VALIDATION_FAILED: "error.VALIDATION_FAILED",
  INVALID_CREDENTIALS: "error.INVALID_CREDENTIALS",
  ACCOUNT_TEMPORARILY_LOCKED: "error.ACCOUNT_TEMPORARILY_LOCKED",
  LOGIN_THROTTLED: "error.LOGIN_THROTTLED",
  UNAUTHENTICATED: "error.UNAUTHENTICATED",
  SESSION_EXPIRED: "error.SESSION_EXPIRED",
  SESSION_REVOKED: "error.SESSION_REVOKED",
  FORBIDDEN_ROLE: "error.FORBIDDEN_ROLE",
  INTERNAL_ERROR: "error.INTERNAL_ERROR",
  // 002
  VEHICLE_NOT_FOUND: "error.VEHICLE_NOT_FOUND",
  VISIT_ALREADY_OPEN: "error.VISIT_ALREADY_OPEN",
  NO_OPEN_VISIT: "error.NO_OPEN_VISIT",
  PLATE_NONSTANDARD_UNCONFIRMED: "error.PLATE_NONSTANDARD_UNCONFIRMED",
  PHOTO_REQUIRED: "error.PHOTO_REQUIRED",
  PHOTO_INVALID: "error.PHOTO_INVALID",
  IDEMPOTENCY_KEY_REUSED: "error.IDEMPOTENCY_KEY_REUSED",
  ATTRIBUTION_REJECTED: "error.ATTRIBUTION_REJECTED",
  EXIT_BEFORE_ENTRY: "error.EXIT_BEFORE_ENTRY",
  // 003
  VISIT_NOT_FOUND: "error.VISIT_NOT_FOUND",
  PHOTO_NOT_FOUND: "error.PHOTO_NOT_FOUND",
  REVIEW_ITEM_NOT_FOUND: "error.REVIEW_ITEM_NOT_FOUND",
  SIGNATURE_INVALID: "error.SIGNATURE_INVALID",
  SEARCH_INVALID: "error.SEARCH_INVALID",
  // 004
  PASSWORD_CHANGE_REQUIRED: "error.PASSWORD_CHANGE_REQUIRED",
  PASSWORD_POLICY: "error.PASSWORD_POLICY",
  CURRENT_PASSWORD_WRONG: "error.CURRENT_PASSWORD_WRONG",
  PASSWORD_UNCHANGED: "error.PASSWORD_UNCHANGED",
  IDENTIFIER_TAKEN: "error.IDENTIFIER_TAKEN",
  ACTIVE_GUARD_LIMIT: "error.ACTIVE_GUARD_LIMIT",
  GUARD_NOT_FOUND: "error.GUARD_NOT_FOUND",
  PHONE_INVALID: "error.PHONE_INVALID",
  // 005
  GUARD_INACTIVE: "error.GUARD_INACTIVE",
  QUARANTINED_ITEM_NOT_FOUND: "error.QUARANTINED_ITEM_NOT_FOUND",
  // 006
  EXPORT_NOT_FOUND: "error.EXPORT_NOT_FOUND",
  EXPORT_QUEUE_FULL: "error.EXPORT_QUEUE_FULL",
} as const satisfies Record<ContractErrorCode, CoreMessageKey>;

/** Raised by the client, never sent by the server (contract: `NETWORK_UNREACHABLE`). */
export const NETWORK_UNREACHABLE = "NETWORK_UNREACHABLE";

export type ErrorCode = ContractErrorCode | typeof NETWORK_UNREACHABLE;

function messageKey(code: string): CoreMessageKey {
  if (code === NETWORK_UNREACHABLE) return "error.NETWORK_UNREACHABLE";
  return Object.hasOwn(ERROR_MESSAGE_KEYS, code)
    ? ERROR_MESSAGE_KEYS[code as ContractErrorCode]
    : "error.generic";
}

/**
 * The apps never display server text (research R-7); codes are open, so an unknown code gets the
 * generic message. Pass the app's translator to use its locale or overrides; defaults to core French.
 */
export function errorMessage(
  code: string,
  params: MessageParams = {},
  translate: Translator<CoreMessageKey> = coreT,
): string {
  return translate(messageKey(code), params);
}
