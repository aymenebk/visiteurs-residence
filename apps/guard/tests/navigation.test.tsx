/* eslint-disable @typescript-eslint/unbound-method -- jest.fn() mocks checked with expect() */
import { ApiError, type ApiClient } from "@visiteurs/contract";
import { SessionStore } from "@visiteurs/mobile-core/session";
import { createMemoryStorage } from "@visiteurs/mobile-core/testing";
import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import SignedInLayout from "../app/(home)/_layout";
import HomeRoute from "../app/(home)/home";
import Index from "../app/index";
import LoginRoute from "../app/login/index";
import { AppShell } from "../src/AppShell";
import { SessionProvider } from "../src/session/SessionContext";

const session = {
  role: "guard" as const,
  guard: { id: "00000000-0000-4000-8000-000000000001", identifier: "g01" },
  expiresAt: "2026-12-03T00:00:00.000Z",
  idleTimeoutSeconds: null,
  mustChangePassword: false,
};

function setup(token: string | null) {
  const store = new SessionStore(
    createMemoryStorage(token ? { "session.token": token } : {}),
    () => "00000000-0000-4000-8000-0000000000aa",
  );
  const api = {
    getSession: jest.fn().mockResolvedValue(session),
    guardLogin: jest.fn().mockResolvedValue({ ...session, token: "t1" }),
    logout: jest.fn().mockResolvedValue(undefined),
  } as unknown as ApiClient;
  const routes = {
    _layout: () => (
      <SessionProvider store={store} api={api}>
        <AppShell />
      </SessionProvider>
    ),
    index: Index,
    "login/index": LoginRoute,
    "(home)/_layout": SignedInLayout,
    "(home)/home": HomeRoute,
  };
  return { routes, api, store };
}

describe("guard navigation", () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API = "mock";
  });

  it("opens on login without a stored session", async () => {
    await renderRouter(setup(null).routes, { initialUrl: "/" });
    await waitFor(() => expect(screen).toHavePathname("/login"));
  });

  it("logs in, shows the header with the guard, logout returns to login", async () => {
    const { routes, api, store } = setup(null);
    await renderRouter(routes, { initialUrl: "/login" });
    await waitFor(() => screen.getByTestId("identifier-input"));
    await fireEvent.changeText(screen.getByTestId("identifier-input"), "g01");
    await fireEvent.changeText(screen.getByTestId("password-input"), "Gardien01");
    await fireEvent.press(screen.getByTestId("login-button"));
    await waitFor(() => expect(screen).toHavePathname("/home"));
    expect(screen.getByTestId("header-identifier")).toHaveTextContent("Connecté : g01");
    expect(store.getToken()).toBe("t1");
    await fireEvent.press(screen.getByTestId("logout-button"));
    await waitFor(() => expect(screen).toHavePathname("/login"));
    expect(api.logout).toHaveBeenCalledWith({ userInteraction: true });
    expect(store.getToken()).toBeNull();
  });

  it("restores a stored session at startup", async () => {
    await renderRouter(setup("t0").routes, { initialUrl: "/" });
    await waitFor(() => expect(screen).toHavePathname("/home"));
  });

  it("shows the French message when the login is refused (T032)", async () => {
    const { routes, api } = setup(null);
    (api.guardLogin as jest.Mock).mockRejectedValueOnce(
      new ApiError(401, {
        type: "about:blank",
        title: "Unauthorized",
        status: 401,
        code: "INVALID_CREDENTIALS",
      }),
    );
    await renderRouter(routes, { initialUrl: "/login" });
    await waitFor(() => screen.getByTestId("identifier-input"));
    await fireEvent.changeText(screen.getByTestId("identifier-input"), "g01");
    await fireEvent.changeText(screen.getByTestId("password-input"), "nope");
    await fireEvent.press(screen.getByTestId("login-button"));
    await waitFor(() =>
      expect(screen.getByTestId("login-error")).toHaveTextContent(
        "Identifiant ou mot de passe incorrect.",
      ),
    );
    expect(screen).toHavePathname("/login");
  });
});
