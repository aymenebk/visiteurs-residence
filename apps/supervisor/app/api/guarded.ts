import { ApiError } from "@visiteurs/contract";
import type { SessionStore } from "@visiteurs/mobile-core/session";

/**
 * Runs an authenticated call; a 401 (SESSION_EXPIRED, SESSION_REVOKED, UNAUTHENTICATED) goes to the
 * session store's global handler, which sends the Responsable back to the login screen
 * (001:T013). The error is still rethrown so the calling screen stops waiting.
 */
export async function guarded<T>(session: SessionStore, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      await session.handleError(error.problem.code);
    }
    throw error;
  }
}
