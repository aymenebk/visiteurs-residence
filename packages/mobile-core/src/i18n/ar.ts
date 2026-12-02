import type { CoreMessageKey } from "./fr";

/**
 * Arabic is optional (CDC-OPT). Partial on purpose: missing keys fall back to French.
 * Not translated yet — this file only proves the RTL-ready structure.
 */
export const ar: Partial<Record<CoreMessageKey, string>> = {};
