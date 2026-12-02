import { render, screen } from "@testing-library/react-native";
import {
  coreCatalogs,
  coreT,
  createTranslator,
  ERROR_MESSAGE_KEYS,
  errorMessage,
  fr,
  I18nProvider,
  isRtl,
  LogoutButton,
  mergeCatalogs,
  t,
  useTranslator,
  type Catalogs,
} from "../src";
import { Text } from "react-native";

describe("core translator", () => {
  it("defaults to French", () => {
    expect(t("auth.login")).toBe("Se connecter");
    expect(coreT("auth.login")).toBe("Se connecter");
  });

  it("falls back to French for untranslated Arabic keys and flags Arabic as RTL", () => {
    expect(t("auth.login", {}, "ar")).toBe("Se connecter");
    expect(isRtl("ar")).toBe(true);
    expect(isRtl("fr")).toBe(false);
  });

  it("interpolates parameters and keeps unknown placeholders", () => {
    expect(coreT("error.LOGIN_THROTTLED", { seconds: 8 })).toBe(
      "Trop de tentatives. Réessayez dans 8 secondes.",
    );
    expect(coreT("error.LOGIN_THROTTLED")).toContain("{seconds}");
  });
});

describe("app-provided catalogues", () => {
  const guardCatalogs = {
    fr: { "guard.home.entry": "Entrée", "guard.home.exit": "Sortie" },
    ar: { "guard.home.entry": "دخول" },
  } satisfies Catalogs<string>;

  const merged = mergeCatalogs(coreCatalogs, guardCatalogs);

  it("resolves app keys and core keys through one translator", () => {
    const tr = createTranslator(merged);
    expect(tr("guard.home.entry")).toBe("Entrée");
    expect(tr("auth.logout")).toBe("Se déconnecter");
  });

  it("uses the locale text first, then French, then the key", () => {
    const tr = createTranslator(merged, "ar");
    expect(tr("guard.home.entry")).toBe("دخول");
    expect(tr("guard.home.exit")).toBe("Sortie");
    expect(createTranslator(merged)("nope" as "guard.home.exit")).toBe("nope");
  });

  it("lets an app override a core message without touching mobile-core", () => {
    const tr = createTranslator(mergeCatalogs(coreCatalogs, { fr: { "auth.logout": "Quitter" } }));
    expect(tr("auth.logout")).toBe("Quitter");
    expect(fr["auth.logout"]).toBe("Se déconnecter");
  });

  it("does not require the core catalogue to know app keys", () => {
    expect(
      Object.keys(fr).some((key) => key.startsWith("guard.") || key.startsWith("supervisor.")),
    ).toBe(false);
  });
});

describe("I18nProvider", () => {
  const catalogs = mergeCatalogs(coreCatalogs, {
    fr: { "app.hello": "Bonjour", "auth.logout": "Quitter" },
  });

  function Hello() {
    const tr = useTranslator<"app.hello">();
    return <Text>{tr("app.hello")}</Text>;
  }

  it("gives screens the app translator", async () => {
    await render(
      <I18nProvider translator={createTranslator(catalogs)}>
        <Hello />
      </I18nProvider>,
    );
    expect(screen.getByText("Bonjour")).toBeOnTheScreen();
  });

  it("makes core components use the app translator", async () => {
    await render(
      <I18nProvider translator={createTranslator(catalogs)}>
        <LogoutButton onPress={() => undefined} />
      </I18nProvider>,
    );
    expect(screen.getByText("Quitter")).toBeOnTheScreen();
  });

  it("works without a provider for core keys", async () => {
    await render(<LogoutButton onPress={() => undefined} />);
    expect(screen.getByText("Se déconnecter")).toBeOnTheScreen();
  });
});

describe("errorMessage", () => {
  it("maps error codes to French messages by default", () => {
    expect(errorMessage("INVALID_CREDENTIALS")).toBe("Identifiant ou mot de passe incorrect.");
    expect(errorMessage("NETWORK_UNREACHABLE")).toBe("Serveur injoignable. Vérifiez la connexion.");
    expect(errorMessage("SESSION_EXPIRED")).toBe("Session expirée. Veuillez vous reconnecter.");
    expect(errorMessage("LOGIN_THROTTLED", { seconds: 8 })).toBe(
      "Trop de tentatives. Réessayez dans 8 secondes.",
    );
  });

  it("has a specific French message for every contract error code", () => {
    for (const [code, key] of Object.entries(ERROR_MESSAGE_KEYS)) {
      expect(key).toBe(`error.${code}`);
      expect(fr[key]).toBeTruthy();
      expect(errorMessage(code)).toBe(fr[key]);
      expect(errorMessage(code)).not.toBe(fr["error.generic"]);
    }
  });

  it("maps the 002 codes to guard-facing messages", () => {
    expect(errorMessage("VISIT_ALREADY_OPEN")).toBe("Ce véhicule a déjà une visite en cours.");
    expect(errorMessage("PHOTO_INVALID")).toBe("Photo invalide (JPEG, 2 Mo maximum).");
  });

  it("does not treat inherited object keys as error codes", () => {
    expect(errorMessage("constructor")).toBe(fr["error.generic"]);
    expect(errorMessage("toString")).toBe(fr["error.generic"]);
  });

  it("never exposes unknown server codes", () => {
    expect(errorMessage("SOMETHING_NEW")).toBe(fr["error.generic"]);
  });

  it("uses the translator it is given", () => {
    const tr = createTranslator(
      mergeCatalogs(coreCatalogs, { fr: { "error.INVALID_CREDENTIALS": "Refusé." } }),
    );
    expect(errorMessage("INVALID_CREDENTIALS", {}, tr)).toBe("Refusé.");
  });
});
