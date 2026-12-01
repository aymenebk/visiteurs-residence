import { ar } from "./ar";
import { fr, type MessageKey } from "./fr";

export type Locale = "fr" | "ar";

export const DEFAULT_LOCALE: Locale = "fr";

const catalogs: Record<Locale, Partial<Record<MessageKey, string>>> = { fr, ar };

export function isRtl(locale: Locale): boolean {
  return locale === "ar";
}

/** Looks up a message, falling back to French, then to the key itself. */
export function t(
  key: MessageKey,
  params: Record<string, string | number> = {},
  locale: Locale = DEFAULT_LOCALE,
): string {
  const template = catalogs[locale][key] ?? fr[key];
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}
