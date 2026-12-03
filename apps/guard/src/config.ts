/**
 * API mode and base URL, set by `npm run start -- --api=mock|real` (scripts/expo.mjs always sets
 * EXPO_PUBLIC_API, `mock` by default). Single source: `@visiteurs/mobile-core/session`.
 */
export {
  DEFAULT_MOCK_URL,
  readApiEnv,
  resolveApiConfig,
  type ApiConfig,
  type ApiEnv,
  type ApiMode,
} from "@visiteurs/mobile-core/session";
