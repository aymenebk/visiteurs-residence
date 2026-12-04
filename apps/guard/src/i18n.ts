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
    "guard.home.soon": "L'enregistrement des sorties arrive prochainement.",
    "guard.home.lookup": "Rechercher un véhicule",
    "guard.home.present": "Véhicules présents",
    "guard.lookup.title": "Rechercher un véhicule",
    "guard.lookup.plate": "Plaque",
    "guard.lookup.normalized": "Plaque recherchée : {plate}",
    "guard.lookup.nonStandard": "Format non standard (XXXXXXX.XXX.XX attendu).",
    "guard.lookup.submit": "Rechercher",
    "guard.vehicle.title": "Fiche véhicule",
    "guard.vehicle.notFound": "Véhicule non enregistré : {plate}",
    "guard.vehicle.notFoundHint": "Aucune visite n'a été enregistrée pour cette plaque.",
    "guard.vehicle.retry": "Réessayer",
    "guard.vehicle.status.present": "Présent",
    "guard.vehicle.status.exited": "Sorti",
    "guard.vehicle.status.unknown": "Statut inconnu",
    "guard.vehicle.nonStandard": "Plaque non standard",
    "guard.vehicle.lastDestination": "Dernière destination : Bloc {bloc} · Apt {apartment}",
    "guard.vehicle.history": "Historique ({count})",
    "guard.visit.destination": "Bloc {bloc} · Apt {apartment}",
    "guard.visit.entry": "Entrée : {at} — {guard}",
    "guard.visit.exit": "Sortie : {at} — {guard}",
    "guard.visit.inside": "Toujours présent",
    "guard.visit.withoutPhoto": "sans photo",
    "guard.visit.offline": "hors ligne",
    "guard.visit.closedOnReentry": "Clôturée à la nouvelle entrée",
    "guard.present.title": "Véhicules présents",
    "guard.present.count": "{count} véhicule(s) présent(s)",
    "guard.present.empty": "Aucun véhicule présent.",
    "guard.present.since": "Entré le {at}",
    "guard.entry.title": "Entrée",
    "guard.entry.captureHint": "Cadrez la plaque dans le rectangle",
    "guard.entry.photoTaken": "Photo prise",
    "guard.entry.retake": "Reprendre la photo",
    "guard.entry.validatePlate": "Valider la plaque",
    "guard.entry.plateToCheck": "Vérifiez la plaque, corrigez-la si besoin, puis validez.",
    "guard.entry.editPlate": "Modifier la plaque",
    "guard.entry.lookupLoading": "Recherche du véhicule…",
    "guard.entry.known": "Véhicule connu : dernière destination proposée.",
    "guard.entry.new": "Première visite : choisissez le Bloc et l'appartement.",
    "guard.entry.history": "Historique ({count})",
    "guard.entry.retry": "Réessayer",
    "guard.entry.send": "Enregistrer l'entrée",
    "guard.entry.sending": "Enregistrement…",
    "guard.entry.missing": "Choisissez le Bloc et l'appartement.",
    "guard.entry.done": "Entrée enregistrée",
    "guard.entry.doneDetail": "{plate} · Bloc {bloc} · Apt {apartment}",
    "guard.entry.doneAt": "Entrée à {at} — {guard}",
    "guard.entry.another": "Nouvelle entrée",
    "guard.entry.home": "Accueil",
    "guard.entry.alreadyPresent": "Déjà présent",
    "guard.entry.alreadyPresentDetail":
      "Ce véhicule est entré le {at} (Bloc {bloc} · Apt {apartment}) et sa sortie n'a pas été enregistrée.",
    "guard.entry.closePrevious": "Clôturer l'ancienne visite et continuer",
    "guard.entry.cancel": "Annuler (rien n'est enregistré)",
    "guard.entry.closingPrevious": "L'ancienne visite sera clôturée avec cette entrée.",
  },
} satisfies Catalogs<string>;

export type GuardMessageKey = keyof (typeof guardCatalogs)["fr"];
export type AppMessageKey = CoreMessageKey | GuardMessageKey;

export const translator = createTranslator<AppMessageKey>(
  mergeCatalogs(coreCatalogs, guardCatalogs),
);

/** Typed translator for this app's screens (needs `I18nProvider` with `translator` above). */
export const useT = () => useTranslator<AppMessageKey>();
