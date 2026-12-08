import type { SessionStore } from "@visiteurs/mobile-core/session";
import type { QuarantineSource } from "../fake/quarantine";
import type { SupervisorApi } from "../services";
import { guarded } from "./guarded";

/**
 * The quarantine detail screen's data source backed by the API (the contract mock with
 * `--api=mock`, the backend with `--api=real`), 005:T025. Opening an item is a tap.
 */
export function createApiQuarantine(api: SupervisorApi, session: SessionStore): QuarantineSource {
  return {
    getItem: (id) => guarded(session, () => api.getQuarantinedItem(id, { userInteraction: true })),
  };
}
