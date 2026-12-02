import {
  coreCatalogs,
  createTranslator,
  mergeCatalogs,
  useTranslator,
  type Catalogs,
  type CoreMessageKey,
} from "@visiteurs/mobile-core";

/** Gestion Visiteurs texts. Core messages (auth, errors) come from `mobile-core`. */
const supervisorCatalogs = {
  fr: {
    "supervisor.login.title": "Gestion Visiteurs",
    "supervisor.dashboard.title": "Tableau de bord",
    "supervisor.dashboard.placeholder": "Le tableau de bord sera disponible prochainement.",
  },
} satisfies Catalogs<string>;

export type SupervisorMessageKey = keyof (typeof supervisorCatalogs)["fr"];
export type AppMessageKey = CoreMessageKey | SupervisorMessageKey;

export const translator = createTranslator<AppMessageKey>(
  mergeCatalogs(coreCatalogs, supervisorCatalogs),
);

/** Typed translator for this app's screens (needs `I18nProvider` with `translator` above). */
export const useT = () => useTranslator<AppMessageKey>();
