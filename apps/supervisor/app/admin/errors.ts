import { NetworkError } from "@visiteurs/contract";
import { AdminError } from "../fake/admin";
import type { AppMessageKey } from "../i18n";

const KEYS = {
  IDENTIFIER_TAKEN: "admin.error.IDENTIFIER_TAKEN",
  ACTIVE_GUARD_LIMIT: "admin.error.ACTIVE_GUARD_LIMIT",
  GUARD_NOT_FOUND: "admin.error.GUARD_NOT_FOUND",
  PASSWORD_POLICY: "admin.error.PASSWORD_POLICY",
  PHONE_INVALID: "admin.error.PHONE_INVALID",
  CURRENT_PASSWORD_WRONG: "error.CURRENT_PASSWORD_WRONG",
  PASSWORD_UNCHANGED: "error.PASSWORD_UNCHANGED",
  VALIDATION_FAILED: "admin.error.VALIDATION_FAILED",
} as const satisfies Record<AdminError["code"], AppMessageKey>;

/**
 * Message key for a failure of an admin action. Local until the batch 2 error codes (15 of them,
 * three screens' worth) join the shared map in `mobile-core`; unknown failures get a generic text.
 */
export function adminErrorKey(error: unknown): AppMessageKey {
  if (error instanceof AdminError) return KEYS[error.code];
  if (error instanceof NetworkError) return "error.NETWORK_UNREACHABLE";
  return "error.generic";
}
