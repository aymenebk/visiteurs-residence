import { ApiError } from "@visiteurs/contract";
import type { SessionStore } from "@visiteurs/mobile-core/session";
import { AdminError, type AdminErrorCode, type AdminSource } from "../fake/admin";
import type { SupervisorApi } from "../services";
import { guarded } from "./guarded";

const HANDLED: readonly AdminErrorCode[] = [
  "IDENTIFIER_TAKEN",
  "ACTIVE_GUARD_LIMIT",
  "GUARD_NOT_FOUND",
  "PASSWORD_POLICY",
  "PHONE_INVALID",
  "CURRENT_PASSWORD_WRONG",
  "PASSWORD_UNCHANGED",
  "VALIDATION_FAILED",
];

/** Contract problems the admin screens have a message for become `AdminError`; others pass through. */
function translate(error: unknown): unknown {
  // The client checks requests with the contract schemas before sending them.
  const issues = (error as { name?: string; issues?: { path: unknown[] }[] } | null)?.issues;
  if ((error as Error | null)?.name === "ZodError" && issues) {
    const first = issues[0]?.path[0];
    const path = typeof first === "string" ? first : "";
    if (path === "representativePhone") return new AdminError("PHONE_INVALID");
    if (/password/i.test(path)) return new AdminError("PASSWORD_POLICY");
    return new AdminError("VALIDATION_FAILED");
  }
  if (error instanceof ApiError) {
    const code = HANDLED.find((c) => c === error.problem.code);
    if (code) return new AdminError(code);
  }
  return error;
}

/**
 * The admin screens' data source backed by the API (the mock with `--api=mock`, the backend with
 * `--api=real`), 004:T020–T021. Every call comes from a tap, so each counts as user activity.
 */
export function createApiAdmin(api: SupervisorApi, session: SessionStore): AdminSource {
  const call = { userInteraction: true };
  const run = <T>(fn: () => Promise<T>) =>
    guarded(session, fn).catch((e: unknown) => {
      throw translate(e);
    });
  return {
    listGuards: () => run(() => api.listGuards(call)),
    createGuard: (input) => run(() => api.createGuard(input, call)),
    setGuardPassword: (id, newPassword) =>
      run(() => api.resetGuardPassword(id, { newPassword }, call)),
    deactivateGuard: (id) => run(() => api.deactivateGuard(id, call)),
    reactivateGuard: (id) => run(() => api.reactivateGuard(id, call)),
    unlockGuard: (id) => run(() => api.unlockGuard(id, call)),
    changeOwnPassword: (input) => run(() => api.changeOwnPassword(input, call)),
    listBlocs: () => run(() => api.listBlocs(call)),
    updateBloc: (number, patch) => run(() => api.updateBloc(number, patch, call)),
  };
}
