import { createContext, useContext, type ReactNode } from "react";
import { coreT, type Translator } from "./i18n";

const I18nContext = createContext<Translator>(coreT as Translator);

export interface I18nProviderProps<K extends string> {
  /** Built by the app from `mergeCatalogs(coreCatalogs, appCatalogs)` so core keys still resolve. */
  translator: Translator<K>;
  children: ReactNode;
}

/** Makes the app's translator available to `mobile-core` components and the app's screens. */
export function I18nProvider<K extends string>({ translator, children }: I18nProviderProps<K>) {
  return <I18nContext.Provider value={translator as Translator}>{children}</I18nContext.Provider>;
}

/**
 * Current translator. Without a provider it only knows the core keys. `K` is the key union the
 * caller expects; it is only as safe as the translator given to `I18nProvider`.
 */
export function useTranslator<K extends string = string>(): Translator<K> {
  return useContext(I18nContext);
}
