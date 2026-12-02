import { ar } from "./ar";
import { fr, type CoreMessageKey } from "./fr";

export type Locale = "fr" | "ar";

export const DEFAULT_LOCALE: Locale = "fr";

export type MessageParams = Record<string, string | number>;

/** French is complete; other locales may be partial and fall back to French key by key. */
export interface Catalogs<K extends string> {
  fr: Record<K, string>;
  ar?: Partial<Record<K, string>>;
}

export type Translator<K extends string = string> = (key: K, params?: MessageParams) => string;

export function isRtl(locale: Locale): boolean {
  return locale === "ar";
}

/** Merges catalogues, e.g. the core one with an app's own. Later catalogues win on same keys. */
export function mergeCatalogs<A extends string, B extends string>(
  base: Catalogs<A>,
  extra: Catalogs<B>,
): Catalogs<A | B> {
  return {
    fr: { ...base.fr, ...extra.fr },
    ar: { ...base.ar, ...extra.ar },
  };
}

function interpolate(template: string, params: MessageParams): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** Builds a translator bound to a locale: locale text, then French, then the key itself. */
export function createTranslator<K extends string>(
  catalogs: Catalogs<K>,
  locale: Locale = DEFAULT_LOCALE,
): Translator<K> {
  return (key, params = {}) => {
    const template = catalogs[locale]?.[key] ?? catalogs.fr[key] ?? key;
    return interpolate(template, params);
  };
}

export const coreCatalogs: Catalogs<CoreMessageKey> = { fr, ar };

/** Translator for the core messages only (French). */
export const coreT: Translator<CoreMessageKey> = createTranslator(coreCatalogs);

/** Looks up a core message. Apps should use their own translator for their own keys. */
export function t(
  key: CoreMessageKey,
  params: MessageParams = {},
  locale: Locale = DEFAULT_LOCALE,
): string {
  return createTranslator(coreCatalogs, locale)(key, params);
}
