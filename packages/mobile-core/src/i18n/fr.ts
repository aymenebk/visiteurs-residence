/**
 * Core French messages (default language, CDC §7): only what `mobile-core` components and the
 * shared error-code map need. Each app adds its own screen texts with `mergeCatalogs`.
 */
export const fr = {
  "common.loading": "Chargement…",
  "auth.identifier": "Identifiant",
  "auth.password": "Mot de passe",
  "auth.showPassword": "Afficher le mot de passe",
  "auth.hidePassword": "Masquer le mot de passe",
  "auth.login": "Se connecter",
  "auth.logout": "Se déconnecter",
  "password.current": "Mot de passe actuel",
  "password.new": "Nouveau mot de passe",
  "password.confirm": "Confirmer le nouveau mot de passe",
  "password.change": "Changer le mot de passe",
  "password.mismatch": "Les deux mots de passe ne correspondent pas.",
  "password.rulesTitle": "Le mot de passe doit contenir :",
  "password.ruleLength": "au moins 8 caractères",
  "password.ruleLetter": "au moins une lettre",
  "password.ruleDigit": "au moins un chiffre",
  "plate.label": "Plaque d'immatriculation",
  "plate.format": "Format : 1234567.123.16",
  "plate.nonStandard": "Plaque non standard (format attendu : 7 chiffres, 3 chiffres, 2 chiffres).",
  "plate.confirmNonStandard": "Je confirme cette plaque",
  "bloc.label": "Bloc",
  "apartment.label": "Appartement",
  "flag.noPhoto": "Sans photo",
  "flag.nonStandardPlate": "Plaque non standard",
  "call.representative": "Appeler le représentant du bloc",
  "call.noNumber": "Aucun numéro disponible pour ce bloc",
  "error.generic": "Une erreur est survenue.",
  "error.VALIDATION_FAILED": "Données invalides.",
  "error.INVALID_CREDENTIALS": "Identifiant ou mot de passe incorrect.",
  "error.ACCOUNT_TEMPORARILY_LOCKED":
    "Accès temporairement bloqué. Réessayez plus tard ou contactez le responsable.",
  "error.LOGIN_THROTTLED": "Trop de tentatives. Réessayez dans {seconds} secondes.",
  "error.UNAUTHENTICATED": "Veuillez vous connecter.",
  "error.SESSION_EXPIRED": "Session expirée. Veuillez vous reconnecter.",
  "error.SESSION_REVOKED": "Session terminée. Veuillez vous reconnecter.",
  "error.FORBIDDEN_ROLE": "Accès refusé.",
  "error.INTERNAL_ERROR": "Erreur du serveur. Réessayez.",
  "error.VEHICLE_NOT_FOUND": "Véhicule inconnu.",
  "error.VISIT_ALREADY_OPEN": "Ce véhicule a déjà une visite en cours.",
  "error.NO_OPEN_VISIT": "Aucune visite en cours pour ce véhicule.",
  "error.PLATE_NONSTANDARD_UNCONFIRMED": "Plaque non standard. Confirmez la plaque pour continuer.",
  "error.PHOTO_REQUIRED": "Une photo est requise.",
  "error.PHOTO_INVALID": "Photo invalide (JPEG, 2 Mo maximum).",
  "error.IDEMPOTENCY_KEY_REUSED": "Cette opération a déjà été enregistrée avec d'autres données.",
  "error.ATTRIBUTION_REJECTED":
    "Opération refusée : elle doit être enregistrée par le gardien connecté.",
  "error.EXIT_BEFORE_ENTRY": "L'heure de sortie est antérieure à l'entrée.",
  "error.NETWORK_UNREACHABLE": "Serveur injoignable. Vérifiez la connexion.",
} as const;

export type CoreMessageKey = keyof typeof fr;

/** @deprecated Use `CoreMessageKey`. Kept so existing imports keep compiling. */
export type MessageKey = CoreMessageKey;
