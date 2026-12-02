export type ApiMode = "mock" | "real";

export interface ApiEnv {
  /** `mock` or `real`. No default: an app built without it must fail, not silently use the mock. */
  EXPO_PUBLIC_API?: string | undefined;
  /** Base URL of the real backend. HTTPS in production (CDC §7). */
  EXPO_PUBLIC_API_URL?: string | undefined;
  /**
   * Base URL of the contract mock. Defaults to the Android emulator's alias for the host machine;
   * a physical phone must use the PC's LAN address (e.g. `http://192.168.1.20:4010`).
   */
  EXPO_PUBLIC_MOCK_URL?: string | undefined;
}

export interface ApiConfig {
  mode: ApiMode;
  baseUrl: string;
}

/**
 * `10.0.2.2` is the host machine as seen from the Android *emulator* only. The port is a
 * placeholder until the mock (001:T019) fixes it.
 */
export const DEFAULT_MOCK_URL = "http://10.0.2.2:4010";

/**
 * Reads the `EXPO_PUBLIC_*` variables the way Expo requires: each one must be written out as a
 * static `process.env.EXPO_PUBLIC_NAME` expression, because Metro replaces those expressions at
 * bundle time. Passing the whole `process.env` object does not work in a bundled app. The values
 * are fixed when the bundle is built: restart Metro (`expo start -c`) after changing them.
 */
export function readApiEnv(): ApiEnv {
  return {
    EXPO_PUBLIC_API: process.env.EXPO_PUBLIC_API,
    EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_MOCK_URL: process.env.EXPO_PUBLIC_MOCK_URL,
  };
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** Resolves the API base URL; fails loudly on missing or invalid configuration. */
export function resolveApiConfig(env: ApiEnv = readApiEnv()): ApiConfig {
  const mode = env.EXPO_PUBLIC_API;
  if (mode === "mock") {
    return { mode, baseUrl: stripTrailingSlash(env.EXPO_PUBLIC_MOCK_URL ?? DEFAULT_MOCK_URL) };
  }
  if (mode === "real") {
    const url = env.EXPO_PUBLIC_API_URL;
    if (!url) throw new Error("EXPO_PUBLIC_API_URL is required when EXPO_PUBLIC_API=real");
    return { mode, baseUrl: stripTrailingSlash(url) };
  }
  throw new Error(
    `EXPO_PUBLIC_API must be "mock" or "real" (got ${mode === undefined ? "nothing" : `"${mode}"`})`,
  );
}
