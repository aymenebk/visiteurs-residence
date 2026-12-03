import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { createApiClient } from "@visiteurs/contract";
import { SessionStore } from "@visiteurs/mobile-core/session";
import { createMemoryStorage } from "@visiteurs/mobile-core/testing";
import App from "../App";
import { endSession } from "../app/session/endSession";

const DEVICE_ID = "6f1c1c0e-7a52-4f0c-9d0e-2b6f0a1f9a11";

const sessionBody = {
  role: "supervisor",
  guard: null,
  expiresAt: "2026-12-02T20:00:00Z",
  idleTimeoutSeconds: 60,
  mustChangePassword: false,
  token: "tok-1",
};

type Call = { url: string; headers: Record<string, string> };

/** Fake server shared by the unit tests and the App flow below. */
function makeServices(logoutBehaviour: "ok" | "network-down" | "never" = "ok") {
  const calls: Call[] = [];
  const fetchFake = (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    if (url.endsWith("/auth/logout")) {
      if (logoutBehaviour === "network-down") return Promise.reject(new TypeError("offline"));
      if (logoutBehaviour === "never") return new Promise(() => undefined);
      return Promise.resolve({ status: 204, text: () => "" });
    }
    return Promise.resolve({ status: 200, text: () => JSON.stringify(sessionBody) });
  };
  const session = new SessionStore(createMemoryStorage(), () => DEVICE_ID);
  const api = createApiClient({
    baseUrl: "http://mock.test",
    getToken: () => session.getToken(),
    fetch: fetchFake as unknown as typeof fetch,
  });
  return { api, session, calls };
}

let mockServices: ReturnType<typeof makeServices>;
jest.mock("../app/services", () => ({ createServices: () => mockServices }));

describe("endSession", () => {
  it("clears the token and tells the server, with the bearer token", async () => {
    const { api, session, calls } = makeServices();
    await session.load();
    await session.setToken("tok-1");

    await endSession(api, session, "manual");

    expect(session.getToken()).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("http://mock.test/v1/auth/logout");
    expect(calls[0]!.headers["Authorization"]).toBe("Bearer tok-1");
  });

  it("marks only a manual logout as user interaction", async () => {
    for (const [reason, expected] of [
      ["manual", "1"],
      ["idle", undefined],
    ] as const) {
      const { api, session, calls } = makeServices();
      await session.load();
      await session.setToken("tok-1");
      await endSession(api, session, reason);
      expect(calls[0]!.headers["X-User-Interaction"]).toBe(expected);
    }
  });

  it("signs out locally even when the server cannot be reached", async () => {
    const { api, session } = makeServices("network-down");
    await session.load();
    await session.setToken("tok-1");
    await expect(endSession(api, session, "manual")).resolves.toBeUndefined();
    expect(session.getToken()).toBeNull();
  });

  it("does not wait for a server that never answers", async () => {
    const { api, session } = makeServices("never");
    await session.load();
    await session.setToken("tok-1");
    await endSession(api, session, "idle");
    expect(session.getToken()).toBeNull();
  });
});

describe("App: login, logout and idle logout", () => {
  jest.setTimeout(30_000);
  beforeEach(() => {
    mockServices = makeServices();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  async function signIn() {
    await render(<App />);
    await screen.findByTestId("supervisor-login");
    await fireEvent.changeText(screen.getByTestId("password-input"), "Responsable01");
    await fireEvent.press(screen.getByTestId("login-button"));
    await screen.findByTestId("supervisor-dashboard");
  }

  it("signs in to the dashboard, then back to login on manual logout", async () => {
    await signIn();
    expect(mockServices.session.getToken()).toBe("tok-1");

    await fireEvent.press(screen.getByTestId("logout-button"));

    await screen.findByTestId("supervisor-login");
    expect(mockServices.session.getToken()).toBeNull();
    expect(screen.queryByTestId("login-error")).toBeNull();
    const logout = mockServices.calls.find((c) => c.url.endsWith("/auth/logout"));
    expect(logout?.headers["X-User-Interaction"]).toBe("1");
  });

  it("signs out after the idle timeout from the login response, with a notice", async () => {
    jest.useFakeTimers();
    await signIn();

    await act(() => {
      jest.advanceTimersByTime(59_000);
    });
    expect(screen.getByTestId("supervisor-dashboard")).toBeOnTheScreen();

    await act(() => {
      jest.advanceTimersByTime(2_000);
    });
    expect(await screen.findByTestId("supervisor-login")).toBeOnTheScreen();
    expect(screen.getByText("Session expirée. Veuillez vous reconnecter.")).toBeOnTheScreen();
    expect(mockServices.session.getToken()).toBeNull();
    const logout = mockServices.calls.find((c) => c.url.endsWith("/auth/logout"));
    expect(logout?.headers["X-User-Interaction"]).toBeUndefined();
  });
});
