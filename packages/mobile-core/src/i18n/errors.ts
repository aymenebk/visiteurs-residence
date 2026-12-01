import { t, type Locale } from "./i18n";
import type { MessageKey } from "./fr";

/**
 * PLACEHOLDER (001:T011). Error code → French message, from rbac-and-errors.md.
 * The final map built from `packages/contract` errors.ts is task 001:T036.
 */
const KNOWN_CODES = [
  "VALIDATION_FAILED",
  "INVALID_CREDENTIALS",
  "ACCOUNT_TEMPORARILY_LOCKED",
  "LOGIN_THROTTLED",
  "UNAUTHENTICATED",
  "SESSION_EXPIRED",
  "SESSION_REVOKED",
  "FORBIDDEN_ROLE",
  "INTERNAL_ERROR",
  "NETWORK_UNREACHABLE",
] as const;

export type ErrorCode = (typeof KNOWN_CODES)[number];

function isKnownCode(code: string): code is ErrorCode {
  return (KNOWN_CODES as readonly string[]).includes(code);
}

/** The apps never display server text (research R-7); unknown codes get a generic message. */
export function errorMessage(
  code: string,
  params: Record<string, string | number> = {},
  locale?: Locale,
): string {
  const key: MessageKey = isKnownCode(code) ? `error.${code}` : "error.generic";
  return t(key, params, locale);
}
