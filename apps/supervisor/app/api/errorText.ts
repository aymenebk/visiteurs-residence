import { ApiError, NetworkError } from "@visiteurs/contract";
import { errorMessage } from "@visiteurs/mobile-core";
import { translator, type AppMessageKey } from "../i18n";

/**
 * Codes of the drafts not frozen yet (006): their text is local until the contract has them and
 * `mobile-core` maps them (the CI typecheck asks for every frozen code).
 */
const LOCAL_CODES: Record<string, AppMessageKey> = {
  EXPORT_QUEUE_FULL: "exports.error.EXPORT_QUEUE_FULL",
  EXPORT_NOT_FOUND: "exports.error.EXPORT_NOT_FOUND",
};

/** French text of a failed call: the server's code or the network failure, never server text. */
export function apiErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    const local = Object.hasOwn(LOCAL_CODES, error.problem.code)
      ? LOCAL_CODES[error.problem.code]
      : undefined;
    return local ? translator(local) : errorMessage(error.problem.code, {}, translator);
  }
  if (error instanceof NetworkError) return errorMessage(error.code, {}, translator);
  return errorMessage("INTERNAL_ERROR", {}, translator);
}

/** Code of a failed call, when the server answered one. */
export function apiErrorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.problem.code : null;
}
