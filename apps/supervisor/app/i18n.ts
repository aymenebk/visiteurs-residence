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
    "supervisor.dashboard.present": "Véhicules présents",
    "supervisor.dashboard.entriesToday": "Entrées aujourd'hui",
    "supervisor.dashboard.review": "À vérifier",
    "supervisor.dashboard.stale": "Connexion perdue : chiffres peut-être périmés.",
    "supervisor.dashboard.openPresent": "Voir les véhicules présents",
    "supervisor.dashboard.openSearch": "Recherche et historique",
    "present.title": "Véhicules présents",
    "present.count": "{count} véhicule(s) à l'intérieur",
    "present.empty": "Aucun véhicule à l'intérieur.",
    "visit.bloc": "Bloc",
    "visit.apartment": "Appartement",
    "visit.entry": "Entrée",
    "visit.exit": "Sortie",
    "visit.inside": "Présent depuis",
    "visit.duration": "Durée",
    "visit.guard": "Gardien",
    "visit.guardEntry": "Gardien d'entrée",
    "visit.guardExit": "Gardien de sortie",
    "visit.offline": "Hors ligne",
    "visit.closedOnReentry": "Clôturée à la ré-entrée",
    "visit.stillInside": "Toujours présent",
    "search.title": "Recherche",
    "search.plate": "Plaque (2 caractères minimum)",
    "search.filters": "Filtres",
    "search.run": "Rechercher",
    "search.total": "{count} passage(s)",
    "search.empty": "Aucun résultat.",
    "search.more": "Charger plus",
    "search.status": "Statut",
    "search.statusAny": "Tous",
    "search.statusPresent": "Présents",
    "search.statusExited": "Sortis",
    "search.presentHours": "Présent depuis plus de (heures)",
    "search.entryPeriod": "Période d'entrée",
    "search.flags": "Signalements",
    "search.flagWithoutPhoto": "Sans photo",
    "search.flagNonStandard": "Plaque non standard",
    "search.flagClosedOnReentry": "Clôturée à la ré-entrée",
    "search.flagOffline": "Hors ligne",
    "vehicle.title": "Historique du véhicule",
    "vehicle.notFound": "Véhicule introuvable.",
    "vehicle.statusPresent": "Présent",
    "vehicle.statusExited": "Sorti",
    "vehicle.history": "{count} passage(s)",
    "vehicle.photoEntry": "Photo d'entrée",
    "vehicle.photoExit": "Photo de sortie",
    "vehicle.photoOpen": "Voir la photo",
    "nav.back": "Retour",
  },
} satisfies Catalogs<string>;

export type SupervisorMessageKey = keyof (typeof supervisorCatalogs)["fr"];
export type AppMessageKey = CoreMessageKey | SupervisorMessageKey;

export const translator = createTranslator<AppMessageKey>(
  mergeCatalogs(coreCatalogs, supervisorCatalogs),
);

/** Typed translator for this app's screens (needs `I18nProvider` with `translator` above). */
export const useT = () => useTranslator<AppMessageKey>();
