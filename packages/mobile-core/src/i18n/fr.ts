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
  "error.NETWORK_UNREACHABLE": "Serveur injoignable. Vérifiez la connexion.",
} as const;

export type CoreMessageKey = keyof typeof fr;

/** @deprecated Use `CoreMessageKey`. Kept so existing imports keep compiling. */
export type MessageKey = CoreMessageKey;
