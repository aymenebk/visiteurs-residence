import type { SessionStore } from "@visiteurs/mobile-core/session";
import type { SupervisorApi } from "../services";

export type LogoutReason = "manual" | "idle";

/**
 * Ends the session on this device at once and tells the server in the background (001:T038).
 * - Only a manual logout counts as user interaction (`X-User-Interaction`, R-3); an idle logout
 *   must not look like activity.
 * - The server call is not awaited: if the network is down or the session is already dead, the
 *   user is still signed out locally. The token is read when the request starts, before `clear()`.
 */
export async function endSession(
  api: SupervisorApi,
  store: SessionStore,
  reason: LogoutReason,
): Promise<void> {
  void api.logout({ userInteraction: reason === "manual" }).catch(() => undefined);
  await store.clear();
}
