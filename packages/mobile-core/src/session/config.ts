export type ApiMode = "mock" | "real";

export interface ApiEnv {
  /** `mock` or `real` — set by `npm start -- --api=mock|real` (EXPO_PUBLIC_API). */
  EXPO_PUBLIC_API?: string | undefined;
  /** Base URL of the real backend (HTTPS in production, CDC §7). */
  EXPO_PUBLIC_API_URL?: string | undefined;
  /** Base URL of the contract mock (packages/contract/mock). */
  EXPO_PUBLIC_MOCK_URL?: string | undefined;
}

export interface ApiConfig {
  mode: ApiMode;
  baseUrl: string;
}

/** 10.0.2.2 is the host machine as seen from the Android emulator. Port is a placeholder until the mock (001:T019) fixes it. */
export const DEFAULT_MOCK_URL = "http://10.0.2.2:4010";

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** Resolves the API base URL from the `--api=mock|real` setting; fails loudly on bad config. */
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
