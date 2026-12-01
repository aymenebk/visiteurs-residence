/**
 * API mode and base URL, set by `npm run start -- --api=mock|real` (scripts/expo.mjs sets
 * EXPO_PUBLIC_API). Same variables and behaviour as `resolveApiConfig` in
 * `@visiteurs/mobile-core` (src/session/config.ts, Samer's branch 001-samer-supervisor-mobile-core).
 *
 * TEMPORARY: `ApiEnv`, `ApiConfig`, `DEFAULT_MOCK_URL` and `resolveApiConfig` below mirror
 * mobile-core because that package is not on `main` yet. Once it is merged, delete them and
 * `export { resolveApiConfig, type ApiConfig, type ApiEnv } from "@visiteurs/mobile-core"`.
 * Keep `readApiEnv()`: it is needed either way (see its comment).
 */

export type ApiMode = "mock" | "real";

export interface ApiEnv {
  EXPO_PUBLIC_API?: string | undefined;
  EXPO_PUBLIC_API_URL?: string | undefined;
  EXPO_PUBLIC_MOCK_URL?: string | undefined;
}

export interface ApiConfig {
  mode: ApiMode;
  baseUrl: string;
}

/** Mirrors mobile-core: placeholder until the contract mock (001:T019) fixes its port. */
export const DEFAULT_MOCK_URL = "http://10.0.2.2:4010";

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** Mirror of mobile-core `resolveApiConfig` (see the TEMPORARY note above). */
export function resolveApiConfig(env: ApiEnv): ApiConfig {
  const mode = env.EXPO_PUBLIC_API ?? "mock";
  if (mode === "mock") {
    return { mode, baseUrl: stripTrailingSlash(env.EXPO_PUBLIC_MOCK_URL ?? DEFAULT_MOCK_URL) };
  }
  if (mode === "real") {
    const url = env.EXPO_PUBLIC_API_URL;
    if (!url) throw new Error("EXPO_PUBLIC_API_URL is required with --api=real");
    return { mode, baseUrl: stripTrailingSlash(url) };
  }
  throw new Error(`Invalid --api value "${mode}": expected "mock" or "real"`);
}

/**
 * Expo inlines `process.env.EXPO_PUBLIC_*` only when each variable is read by name, so passing
 * `process.env` itself to `resolveApiConfig` would give empty values in the app.
 */
export function readApiEnv(): ApiEnv {
  return {
    EXPO_PUBLIC_API: process.env.EXPO_PUBLIC_API,
    EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_MOCK_URL: process.env.EXPO_PUBLIC_MOCK_URL,
  };
}
