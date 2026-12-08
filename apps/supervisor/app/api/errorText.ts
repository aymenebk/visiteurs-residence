import { ApiError, NetworkError } from "@visiteurs/contract";
import { errorMessage } from "@visiteurs/mobile-core";
import { translator } from "../i18n";

/** French text of a failed call: the server's code or the network failure, never server text. */
export function apiErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    return errorMessage(error.problem.code, {}, translator);
  }
  if (error instanceof NetworkError) return errorMessage(error.code, {}, translator);
  return errorMessage("INTERNAL_ERROR", {}, translator);
}

/** Code of a failed call, when the server answered one. */
export function apiErrorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.problem.code : null;
}
