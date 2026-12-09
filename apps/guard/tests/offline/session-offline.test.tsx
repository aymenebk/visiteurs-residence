// 005:T019 — offline sign-in in the guard session (spec US1, FR-012): the verifier is made after an
// online login, used when the server cannot be reached, closed when the server refuses or revokes,
// and the re-authentication gets a real session back. The contract mock with its network switch;
// scrypt through Node behind the `Kdf` interface (the phone uses react-native-quick-crypto).
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { NetworkError } from "@visiteurs/contract";
import { I18nProvider, ThemeProvider } from "@visiteurs/mobile-core";
import { createMemoryStorage } from "@visiteurs/mobile-core/testing";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { translator } from "../../src/i18n";
import { OfflineAuth, OFFLINE_MAX_AGE_MS } from "../../src/offline/auth/offlineAuth";
import { OfflineModeProvider, ONLINE_ONLY } from "../../src/offline/OfflineContext";
import { ReauthBanner } from "../../src/screens/ReauthBanner";
import { SessionProvider, useSession, type GuardSession } from "../../src/session/SessionContext";
import { setupMock } from "../support/mockApi";
import { nodeKdf, TEST_SCRYPT_PARAMS } from "../support/nodeKdf";

jest.setTimeout(30_000);

const MSG = {
  invalid: "Identifiant ou mot de passe incorrect.",
  network: "Serveur injoignable. Vérifiez la connexion.",
  expired:
    "Connexion hors ligne expirée (plus de 7 jours). Connectez-vous une fois avec le réseau.",
};

type Mock = ReturnType<typeof setupMock>;
let current: GuardSession;
let clock: number;
let storage: ReturnType<typeof createMemoryStorage>;
let offlineAuth: OfflineAuth;

function Probe() {
  current = useSession();
  return null;
}

async function start(mock: Mock, extra: React.ReactNode = null): Promise<void> {
  await render(
    <SessionProvider store={mock.store} api={mock.api} offlineAuth={offlineAuth}>
      <Probe />
      {extra}
    </SessionProvider>,
  );
  for (let i = 0; i < 100 && current.status === "loading"; i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
}

async function login(identifier: string, password: string) {
  let result: Awaited<ReturnType<GuardSession["login"]>> = { ok: false };
  await act(async () => {
    result = await current.login(identifier, password);
  });
  return result;
}

async function reauthenticate(password: string) {
  let result: Awaited<ReturnType<GuardSession["reauthenticate"]>> = { ok: false };
  await act(async () => {
    result = await current.reauthenticate(password);
  });
  return result;
}

/** The guard signed in online once (verifier made), then the app starts again with no network. */
async function onlineThenOffline(mock: Mock) {
  expect((await login("g01", "Gardien01")).ok).toBe(true);
  await act(() => current.logout());
  mock.setNetworkDown(true);
}

beforeEach(() => {
  clock = Date.parse("2026-12-08T08:00:00.000Z");
  storage = createMemoryStorage();
  offlineAuth = new OfflineAuth({
    storage,
    kdf: nodeKdf,
    params: TEST_SCRYPT_PARAMS,
    now: () => clock,
  });
});

describe("the verifier", () => {
  it("is made by an online login, and not by a login that must change the password", async () => {
    const mock = setupMock();
    await start(mock);
    expect((await login("g01", "Gardien01")).ok).toBe(true);
    expect(await storage.get("offline_verifier.g01")).not.toBeNull();
    expect(JSON.stringify(await storage.get("offline_verifier.g01"))).not.toContain("Gardien01");

    // gnew must choose a password first (004): nothing is stored for the temporary one.
    await act(() => current.logout());
    expect((await login("gnew", "Initial01")).ok).toBe(true);
    expect(current.mustChangePassword).toBe(true);
    expect(await storage.get("offline_verifier.gnew")).toBeNull();
  });

  it("follows the new password after the guard changes it", async () => {
    const mock = setupMock();
    await start(mock);
    await login("gnew", "Initial01");
    await act(async () => {
      await current.changePassword({ newPassword: "Nouveau2026" });
    });
    expect(await storage.get("offline_verifier.gnew")).not.toBeNull();

    await act(() => current.logout());
    mock.setNetworkDown(true);
    expect((await login("gnew", "Nouveau2026")).ok).toBe(true);
    await act(() => current.logout());
    expect((await login("gnew", "Initial01")).ok).toBe(false); // the old one no longer works
  });
});

describe("signing in without network", () => {
  it("lets a guard who signed in online get in with the same password", async () => {
    const mock = setupMock();
    await start(mock);
    await onlineThenOffline(mock);

    expect((await login("g01", "Gardien01")).ok).toBe(true);
    expect(current.status).toBe("signedIn");
    expect(current.guard?.identifier).toBe("g01");
    expect(current.offlineSession).toBe(true);
    expect(mock.store.getToken()).toBeNull(); // no server session yet
  });

  it("refuses a wrong password offline, counting the attempts, then locks after 5", async () => {
    const mock = setupMock();
    await start(mock);
    await onlineThenOffline(mock);

    const first = await login("g01", "mauvais");
    expect(first).toEqual({
      ok: false,
      message: "Identifiant ou mot de passe incorrect. Il reste 4 essai(s) hors ligne.",
    });
    for (let i = 0; i < 3; i++) await login("g01", "mauvais");
    const fifth = await login("g01", "mauvais");
    expect(fifth.message).toMatch(/^Trop d'essais hors ligne\. Réessayez à \d{2}:\d{2}\.$/);
    // Locked: even the right password is refused.
    expect((await login("g01", "Gardien01")).ok).toBe(false);
    expect(current.status).toBe("signedOut");
  });

  it("says « serveur injoignable » for a guard this phone never signed in online", async () => {
    const mock = setupMock();
    await start(mock);
    mock.setNetworkDown(true);
    expect(await login("g02", "Gardien02")).toEqual({ ok: false, message: MSG.network });
  });

  it("refuses after 7 days without an online sign-in", async () => {
    const mock = setupMock();
    await start(mock);
    await onlineThenOffline(mock);
    clock += OFFLINE_MAX_AGE_MS + 1;
    expect(await login("g01", "Gardien01")).toEqual({ ok: false, message: MSG.expired });
  });

  it("without the offline module, the network error is shown as before", async () => {
    const mock = setupMock();
    await render(
      <SessionProvider store={mock.store} api={mock.api}>
        <Probe />
      </SessionProvider>,
    );
    for (let i = 0; i < 100 && current.status === "loading"; i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    }
    mock.setNetworkDown(true);
    expect(await login("g01", "Gardien01")).toEqual({ ok: false, message: MSG.network });
  });

  it("sends nothing while signed in offline: requests fail as a network error", async () => {
    const mock = setupMock();
    await start(mock);
    await onlineThenOffline(mock);
    await login("g01", "Gardien01");
    mock.setNetworkDown(false); // even with the network back, no token means no request

    await expect(current.authenticated((api) => api.listBlocs())).rejects.toBeInstanceOf(
      NetworkError,
    );
  });
});

describe("the server closes the offline access", () => {
  it("deletes the verifier when the server refuses the password online", async () => {
    const mock = setupMock();
    await start(mock);
    await login("g01", "Gardien01");
    await act(() => current.logout());

    expect((await login("g01", "pas-le-bon")).message).toBe(MSG.invalid);
    expect(await storage.get("offline_verifier.g01")).toBeNull();

    mock.setNetworkDown(true);
    expect(await login("g01", "Gardien01")).toEqual({ ok: false, message: MSG.network });
  });

  it("deletes the verifier when the session is revoked (password changed, account deactivated)", async () => {
    const mock = setupMock();
    await start(mock);
    await login("g01", "Gardien01");
    expect(await storage.get("offline_verifier.g01")).not.toBeNull();

    mock.state.revokeGuard("g01");
    await act(async () => {
      await current.refresh();
    });

    expect(current.status).toBe("signedOut");
    expect(await storage.get("offline_verifier.g01")).toBeNull();
  });
});

describe("re-authentication when the network is back", () => {
  it("gets a real session with the password, and queued items can then be sent", async () => {
    const mock = setupMock();
    await start(mock);
    await onlineThenOffline(mock);
    await login("g01", "Gardien01");
    mock.setNetworkDown(false);

    expect((await reauthenticate("Gardien01")).ok).toBe(true);

    expect(current.offlineSession).toBe(false);
    expect(mock.store.getToken()).not.toBeNull();
    expect(current.status).toBe("signedIn");
    await expect(current.authenticated((api) => api.listBlocs())).resolves.toBeTruthy();
  });

  it("keeps the offline session if the network is still down", async () => {
    const mock = setupMock();
    await start(mock);
    await onlineThenOffline(mock);
    await login("g01", "Gardien01");

    const result = await reauthenticate("Gardien01");

    expect(result).toEqual({ ok: false, message: MSG.network });
    expect(current.offlineSession).toBe(true);
    expect(current.status).toBe("signedIn");
  });

  it("closes the offline access when the server refuses the password", async () => {
    const mock = setupMock();
    await start(mock);
    await onlineThenOffline(mock);
    await login("g01", "Gardien01");
    mock.setNetworkDown(false);

    const result = await reauthenticate("pas-le-bon");

    expect(result.ok).toBe(false);
    expect(current.status).toBe("signedOut");
    expect(current.offlineSession).toBe(false);
    expect(await storage.get("offline_verifier.g01")).toBeNull();
  });

  describe("banner", () => {
    const metrics = {
      frame: { x: 0, y: 0, width: 360, height: 640 },
      insets: { top: 24, left: 0, right: 0, bottom: 0 },
    };
    const ui = (offline: boolean) => (
      <SafeAreaProvider initialMetrics={metrics}>
        <I18nProvider translator={translator}>
          <ThemeProvider>
            <OfflineModeProvider value={{ ...ONLINE_ONLY, offline }}>
              <ReauthBanner />
            </OfflineModeProvider>
          </ThemeProvider>
        </I18nProvider>
      </SafeAreaProvider>
    );

    it("asks for the password only after an offline sign-in, once the network is back", async () => {
      const mock = setupMock();
      await start(mock, ui(false));
      expect(screen.queryByTestId("reauth-banner")).toBeNull(); // signed out

      await onlineThenOffline(mock);
      await login("g01", "Gardien01");
      expect(screen.getByTestId("reauth-banner")).toBeTruthy();

      mock.setNetworkDown(false);
      await fireEvent.changeText(screen.getByTestId("reauth-password"), "Gardien01");
      await fireEvent.press(screen.getByTestId("reauth-submit"));
      for (let i = 0; i < 100 && current.offlineSession; i++) {
        await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
      }
      expect(current.offlineSession).toBe(false);
      expect(screen.queryByTestId("reauth-banner")).toBeNull();
    });

    it("stays hidden while the phone is still offline", async () => {
      const mock = setupMock();
      await start(mock, ui(true));
      await onlineThenOffline(mock);
      await login("g01", "Gardien01");
      expect(current.offlineSession).toBe(true);
      expect(screen.queryByTestId("reauth-banner")).toBeNull();
    });
  });
});
