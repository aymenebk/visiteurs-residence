import {
  coreCatalogs,
  createTranslator,
  mergeCatalogs,
  useTranslator,
  type Catalogs,
  type CoreMessageKey,
} from "@visiteurs/mobile-core";

/** Suivi Visiteurs texts. Core messages (auth, errors) come from `mobile-core`. */
const guardCatalogs = {
  fr: {
    "guard.appName": "Suivi Visiteurs",
    "guard.login.apiMode": "API : {mode}",
    "guard.home.title": "Accueil",
    "guard.home.signedInAs": "Connecté : {identifier}",
    "guard.home.entry": "Entrée",
    "guard.home.exit": "Sortie",
    "guard.home.soon": "L'enregistrement des entrées et sorties arrive prochainement.",
  },
} satisfies Catalogs<string>;

export type GuardMessageKey = keyof (typeof guardCatalogs)["fr"];
export type AppMessageKey = CoreMessageKey | GuardMessageKey;

export const translator = createTranslator<AppMessageKey>(
  mergeCatalogs(coreCatalogs, guardCatalogs),
);

/** Typed translator for this app's screens (needs `I18nProvider` with `translator` above). */
export const useT = () => useTranslator<AppMessageKey>();
