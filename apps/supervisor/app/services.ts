import { createApiClient } from "@visiteurs/contract";
import {
  createSessionStore,
  resolveApiConfig,
  type SessionStore,
} from "@visiteurs/mobile-core/session";

export type SupervisorApi = ReturnType<typeof createApiClient>;

export interface Services {
  /** Server root, no `/v1`: export download links are relative to it. */
  baseUrl: string;
  session: SessionStore;
  api: SupervisorApi;
}

/**
 * Session store and API client, built once at startup. `resolveApiConfig` fails loudly when
 * `EXPO_PUBLIC_API` is missing (start the app with `npm start -- --api=mock|real`).
 */
export function createServices(): Services {
  const { baseUrl } = resolveApiConfig();
  const session = createSessionStore();
  return {
    baseUrl,
    session,
    api: createApiClient({ baseUrl, getToken: () => session.getToken() }),
  };
}
