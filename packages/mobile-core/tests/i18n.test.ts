import { errorMessage, fr, isRtl, t } from "../src/i18n";

describe("i18n", () => {
  it("defaults to French", () => {
    expect(t("auth.login")).toBe("Se connecter");
  });

  it("falls back to French for untranslated Arabic keys and flags Arabic as RTL", () => {
    expect(t("auth.login", {}, "ar")).toBe("Se connecter");
    expect(isRtl("ar")).toBe(true);
    expect(isRtl("fr")).toBe(false);
  });

  it("maps error codes of the catalogue to French messages", () => {
    expect(errorMessage("INVALID_CREDENTIALS")).toBe("Identifiant ou mot de passe incorrect.");
    expect(errorMessage("NETWORK_UNREACHABLE")).toBe("Serveur injoignable. Vérifiez la connexion.");
    expect(errorMessage("SESSION_EXPIRED")).toBe("Session expirée. Veuillez vous reconnecter.");
  });

  it("interpolates parameters", () => {
    expect(errorMessage("LOGIN_THROTTLED", { seconds: 8 })).toBe(
      "Trop de tentatives. Réessayez dans 8 secondes.",
    );
  });

  it("never exposes unknown server codes", () => {
    expect(errorMessage("SOMETHING_NEW")).toBe(fr["error.generic"]);
  });
});
