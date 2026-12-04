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
    "guard.home.blocs": "Représentants des Blocs",
    "guard.vehicle.call": "Appeler le Bloc {bloc}",
    "guard.blocs.title": "Représentants des Blocs",
    "guard.blocs.item": "Bloc {bloc}",
    "guard.blocs.noRepresentative": "Aucun représentant enregistré",
    "guard.call.title": "Appeler le Bloc {bloc}",
    "guard.call.representative": "Représentant : {name}",
    "guard.call.unnamed": "Représentant (nom non renseigné)",
    "guard.call.phone": "Numéro : {phone}",
    "guard.call.vehicle": "Véhicule : {plate}",
    "guard.call.reason": "Motif de l'appel (facultatif)",
    "guard.call.reason.delivery": "Livraison",
    "guard.call.reason.expected": "Visiteur attendu ?",
    "guard.call.reason.parking": "Véhicule mal garé",
    "guard.call.saving": "Enregistrement de l'appel…",
    "guard.call.saved": "Appel enregistré.",
    "guard.call.notSaved": "L'appel n'a pas été enregistré. {message}",
    "guard.call.retry": "Réessayer l'enregistrement",
    "guard.call.unknownBloc": "Bloc {bloc} introuvable.",
  },
} satisfies Catalogs<string>;

export type GuardMessageKey = keyof (typeof guardCatalogs)["fr"];
export type AppMessageKey = CoreMessageKey | GuardMessageKey;

export const translator = createTranslator<AppMessageKey>(
  mergeCatalogs(coreCatalogs, guardCatalogs),
);

/** Typed translator for this app's screens (needs `I18nProvider` with `translator` above). */
export const useT = () => useTranslator<AppMessageKey>();
