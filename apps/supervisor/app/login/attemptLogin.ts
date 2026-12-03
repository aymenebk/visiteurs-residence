import { ApiError, NetworkError, type SessionInfo } from "@visiteurs/contract";
import { NETWORK_UNREACHABLE } from "@visiteurs/mobile-core";
import type { SessionStore } from "@visiteurs/mobile-core/session";
import type { SupervisorApi } from "../services";

export type LoginOutcome =
  { ok: true; session: SessionInfo } | { ok: false; code: string; retryAfterSeconds?: number };

/**
 * Responsable sign-in (001:T037). Sent with `userInteraction` because it follows a tap (R-3).
 * On success the token goes to secure storage only; the rest of the session info is returned.
 * Failures come back as a stable code for `errorMessage`; server text is never shown (R-7).
 */
export async function attemptLogin(
  api: SupervisorApi,
  store: SessionStore,
  password: string,
): Promise<LoginOutcome> {
  try {
    const { token, ...session } = await api.supervisorLogin(
      { password, deviceId: store.getDeviceId() },
      { userInteraction: true },
    );
    await store.setToken(token);
    return { ok: true, session };
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        ok: false,
        code: error.problem.code,
        retryAfterSeconds: error.problem.retryAfterSeconds,
      };
    }
    if (error instanceof NetworkError) return { ok: false, code: NETWORK_UNREACHABLE };
    return { ok: false, code: "INTERNAL_ERROR" };
  }
}
