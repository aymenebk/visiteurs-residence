import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { createApiClient } from "@visiteurs/contract";
import { I18nProvider } from "@visiteurs/mobile-core";
import { SessionStore } from "@visiteurs/mobile-core/session";
import { createMemoryStorage } from "@visiteurs/mobile-core/testing";
import { translator } from "../app/i18n";
import { attemptLogin, type LoginOutcome } from "../app/login/attemptLogin";
import { LoginScreen } from "../app/login/LoginScreen";
import { useSupervisorLogin } from "../app/login/useSupervisorLogin";

const DEVICE_ID = "6f1c1c0e-7a52-4f0c-9d0e-2b6f0a1f9a11";

const session = {
  role: "supervisor",
  guard: null,
  expiresAt: "2026-12-02T20:00:00Z",
  idleTimeoutSeconds: 900,
  mustChangePassword: false,
};

function problem(status: number, code: string, extra: object = {}) {
  return { status, body: { type: "about:blank", title: "x", status, code, ...extra } };
}

function fakeServer(reply: { status: number; body: unknown } | Error) {
  const fetchMock = jest.fn<Promise<unknown>, [string, RequestInit?]>();
  fetchMock.mockImplementation(() =>
    reply instanceof Error
      ? Promise.reject(reply)
      : Promise.resolve({ status: reply.status, text: () => JSON.stringify(reply.body) }),
  );
  const api = createApiClient({
    baseUrl: "http://mock.test",
    fetch: fetchMock as unknown as typeof fetch,
  });
  return { api, fetchMock };
}

async function newStore() {
  const store = new SessionStore(createMemoryStorage(), () => DEVICE_ID);
  await store.load();
  return store;
}

describe("attemptLogin", () => {
  it("stores the token and returns the session without it", async () => {
    const { api, fetchMock } = fakeServer({ status: 200, body: { ...session, token: "tok-1" } });
    const store = await newStore();

    const outcome = await attemptLogin(api, store, "Responsable01");

    expect(outcome).toEqual({ ok: true, session });
    expect(store.getToken()).toBe("tok-1");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://mock.test/v1/auth/supervisor/login");
    expect(JSON.parse(init?.body as string)).toEqual({
      password: "Responsable01",
      deviceId: DEVICE_ID,
    });
    // Sign-in follows a tap, so it counts as user activity (R-3).
    expect((init?.headers as Record<string, string>)["X-User-Interaction"]).toBe("1");
  });

  it("reports INVALID_CREDENTIALS without storing a token", async () => {
    const { api } = fakeServer(problem(401, "INVALID_CREDENTIALS"));
    const store = await newStore();
    expect(await attemptLogin(api, store, "bad")).toEqual({
      ok: false,
      code: "INVALID_CREDENTIALS",
      retryAfterSeconds: undefined,
    });
    expect(store.getToken()).toBeNull();
  });

  it("reports LOGIN_THROTTLED with the delay", async () => {
    const { api } = fakeServer(problem(429, "LOGIN_THROTTLED", { retryAfterSeconds: 8 }));
    expect(await attemptLogin(api, await newStore(), "bad")).toMatchObject({
      ok: false,
      code: "LOGIN_THROTTLED",
      retryAfterSeconds: 8,
    });
  });

  it("reports an unreachable server as NETWORK_UNREACHABLE", async () => {
    const { api } = fakeServer(new TypeError("Network request failed"));
    expect(await attemptLogin(api, await newStore(), "x")).toEqual({
      ok: false,
      code: "NETWORK_UNREACHABLE",
    });
  });

  it("falls back to INTERNAL_ERROR on a malformed answer", async () => {
    const { api } = fakeServer({ status: 200, body: { role: "supervisor" } });
    expect(await attemptLogin(api, await newStore(), "x")).toEqual({
      ok: false,
      code: "INTERNAL_ERROR",
    });
  });
});

function Harness({ login, onSuccess }: { login: jest.Mock; onSuccess?: jest.Mock }) {
  const state = useSupervisorLogin(login, onSuccess ?? jest.fn());
  return (
    <LoginScreen
      errorMessage={state.errorMessage}
      disabled={state.disabled}
      onSubmit={state.submit}
    />
  );
}

async function submitPassword(password: string) {
  await fireEvent.changeText(screen.getByTestId("password-input"), password);
  await fireEvent.press(screen.getByTestId("login-button"));
  await act(async () => {
    await Promise.resolve();
  });
}

function renderHarness(login: jest.Mock, onSuccess?: jest.Mock) {
  return render(
    <I18nProvider translator={translator}>
      <Harness login={login} onSuccess={onSuccess} />
    </I18nProvider>,
  );
}

describe("supervisor login screen", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows the French message for a wrong password", async () => {
    const login = jest.fn().mockResolvedValue({ ok: false, code: "INVALID_CREDENTIALS" });
    await renderHarness(login);
    await submitPassword("bad");
    expect(screen.getByText("Identifiant ou mot de passe incorrect.")).toBeOnTheScreen();
  });

  it("shows « Serveur injoignable » when the network is down", async () => {
    const login = jest.fn().mockResolvedValue({ ok: false, code: "NETWORK_UNREACHABLE" });
    await renderHarness(login);
    await submitPassword("x");
    expect(screen.getByText("Serveur injoignable. Vérifiez la connexion.")).toBeOnTheScreen();
  });

  it("never shows server text for an unknown code", async () => {
    const login = jest.fn().mockResolvedValue({ ok: false, code: "SOMETHING_NEW" });
    await renderHarness(login);
    await submitPassword("x");
    expect(screen.getByText("Une erreur est survenue.")).toBeOnTheScreen();
  });

  it("calls onSuccess with the session on a good password", async () => {
    const outcome: LoginOutcome = { ok: true, session };
    const login = jest.fn().mockResolvedValue(outcome);
    const onSuccess = jest.fn();
    await renderHarness(login, onSuccess);
    await submitPassword("Responsable01");
    expect(onSuccess).toHaveBeenCalledWith(outcome);
    expect(screen.queryByTestId("login-error")).toBeNull();
  });

  it("counts down after LOGIN_THROTTLED and blocks submitting until it ends", async () => {
    jest.useFakeTimers();
    const login = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, code: "LOGIN_THROTTLED", retryAfterSeconds: 2 })
      .mockResolvedValue({ ok: false, code: "INVALID_CREDENTIALS" });
    await renderHarness(login);
    await submitPassword("bad");
    expect(screen.getByText("Trop de tentatives. Réessayez dans 2 secondes.")).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId("login-button"));
    expect(login).toHaveBeenCalledTimes(1);

    await act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Trop de tentatives. Réessayez dans 1 secondes.")).toBeOnTheScreen();

    await act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.queryByTestId("login-error")).toBeNull();

    await submitPassword("bad");
    expect(login).toHaveBeenCalledTimes(2);
  });
});
