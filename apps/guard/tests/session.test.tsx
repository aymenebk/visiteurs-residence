// 001:T034 — guard session and error mapping against the contract mock's quickstart scenarios
// (in-process, real rules). Screens and redirects are covered in navigation.test.tsx.
import { act, render } from "@testing-library/react-native";
import { ApiError } from "@visiteurs/contract";

import { SessionProvider, useSession, type GuardSession } from "../src/session/SessionContext";
import { setupMock } from "./support/mockApi";

jest.setTimeout(20_000);

const MSG = {
  invalid: "Identifiant ou mot de passe incorrect.",
  locked: "Accès temporairement bloqué. Réessayez plus tard ou contactez le responsable.",
  network: "Serveur injoignable. Vérifiez la connexion.",
  revoked: "Session terminée. Veuillez vous reconnecter.",
  expired: "Session expirée. Veuillez vous reconnecter.",
};

type Mock = ReturnType<typeof setupMock>;
let current: GuardSession;

function Probe() {
  current = useSession();
  return null;
}

/** Renders the provider and waits for the startup session check to finish. */
async function start(mock: Mock): Promise<void> {
  await render(
    <SessionProvider store={mock.store} api={mock.api}>
      <Probe />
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

async function signedInAsG01(): Promise<Mock> {
  const mock = setupMock();
  await start(mock);
  expect((await login("g01", "Gardien01")).ok).toBe(true);
  return mock;
}

describe("login against the mock (T032)", () => {
  it("starts signed out when nothing is stored", async () => {
    await start(setupMock());
    expect(current.status).toBe("signedOut");
    expect(current.endedMessage).toBeNull();
  });

  it("g01 / Gardien01 signs in as g01 and stores the token (US1-1)", async () => {
    const mock = await signedInAsG01();
    expect(current.status).toBe("signedIn");
    expect(current.guard?.identifier).toBe("g01");
    expect(mock.store.getToken()).not.toBeNull();
  });

  it("sends the login as a user interaction with the phone's device id", async () => {
    const mock = await signedInAsG01();
    const session = mock.state.sessions.get(mock.store.getToken() as string);
    expect(session?.deviceId).toBe(mock.store.getDeviceId());
  });

  it.each([
    ["a wrong password", "g01", "nope"],
    ["an unknown identifier", "nobody", "nope"],
    ["an unknown identifier with an existing password", "nobody", "Gardien01"],
  ])("same message for %s (FR-002, SC-003)", async (_case, identifier, password) => {
    await start(setupMock());
    expect(await login(identifier, password)).toEqual({ ok: false, message: MSG.invalid });
    expect(current.status).toBe("signedOut");
  });

  it("g02: the next wrong password locks the account (FR-005)", async () => {
    await start(setupMock());
    expect(await login("g02", "nope")).toEqual({ ok: false, message: MSG.locked });
  });

  it("glocked: locked even with the right password", async () => {
    await start(setupMock());
    expect(await login("glocked", "Gardien03")).toEqual({ ok: false, message: MSG.locked });
  });

  it("network down: « Serveur injoignable »", async () => {
    const mock = setupMock();
    await start(mock);
    mock.setNetworkDown(true);
    expect(await login("g01", "Gardien01")).toEqual({ ok: false, message: MSG.network });
  });
});

describe("ending the session (T033)", () => {
  it("logout ends the server session and drops the token (US5-1)", async () => {
    const mock = await signedInAsG01();
    const token = mock.store.getToken() as string;
    await act(() => current.logout());
    expect(current.status).toBe("signedOut");
    expect(mock.store.getToken()).toBeNull();
    expect(mock.state.sessions.get(token)?.endReason).toBe("logout");
  });

  it("logout still works offline: the token is dropped on the phone", async () => {
    const mock = await signedInAsG01();
    mock.setNetworkDown(true);
    await act(() => current.logout());
    expect(current.status).toBe("signedOut");
    expect(mock.store.getToken()).toBeNull();
  });

  it("revoked session (password changed): signed out with the reason", async () => {
    const mock = await signedInAsG01();
    mock.state.revokeGuard("g01");
    await act(() => current.refresh());
    expect(current.status).toBe("signedOut");
    expect(current.endedMessage).toBe(MSG.revoked);
    expect(mock.store.getToken()).toBeNull();
  });

  it("expired session: signed out with the reason", async () => {
    const mock = await signedInAsG01();
    mock.state.advanceClock(13 * 3600);
    await act(() => current.refresh());
    expect(current.status).toBe("signedOut");
    expect(current.endedMessage).toBe(MSG.expired);
  });

  it("a request refused for an ended session is rethrown, so nothing is recorded", async () => {
    const mock = await signedInAsG01();
    mock.state.revokeGuard("g01");
    let thrown: unknown = null;
    await act(async () => {
      try {
        await current.authenticated((api) => api.getSession());
      } catch (error) {
        thrown = error;
      }
    });
    expect(String(thrown)).toContain("SESSION_REVOKED");
    expect(current.status).toBe("signedOut");
  });

  it("a new login clears the previous reason", async () => {
    const mock = await signedInAsG01();
    mock.state.revokeGuard("g01");
    await act(() => current.refresh());
    expect((await login("g01", "Gardien01")).ok).toBe(true);
    expect(current.endedMessage).toBeNull();
  });

  it("a session stored on the phone is restored at startup", async () => {
    const mock = setupMock();
    await mock.store.load();
    const res = await mock.api.guardLogin({
      identifier: "g01",
      password: "Gardien01",
      deviceId: mock.store.getDeviceId(),
    });
    await mock.store.setToken(res.token);
    await start(mock);
    expect(current.status).toBe("signedIn");
    expect(current.guard?.identifier).toBe("g01");
  });

  it("a stored session revoked meanwhile: login screen with the reason", async () => {
    const mock = setupMock();
    await mock.store.load();
    const res = await mock.api.guardLogin({
      identifier: "g01",
      password: "Gardien01",
      deviceId: mock.store.getDeviceId(),
    });
    await mock.store.setToken(res.token);
    mock.state.revokeGuard("g01");
    await start(mock);
    expect(current.status).toBe("signedOut");
    expect(current.endedMessage).toBe(MSG.revoked);
  });
});

describe("restricted session (004:T007)", () => {
  it("is not restricted for a normal guard", async () => {
    await signedInAsG01();
    expect(current.mustChangePassword).toBe(false);
  });

  it("becomes restricted when any request answers 403 PASSWORD_CHANGE_REQUIRED, and stays signed in", async () => {
    await signedInAsG01();
    await act(async () => {
      await current
        .authenticated(() =>
          Promise.reject(
            new ApiError(403, {
              type: "about:blank",
              title: "Forbidden",
              status: 403,
              code: "PASSWORD_CHANGE_REQUIRED",
            }),
          ),
        )
        .catch(() => undefined);
    });
    expect(current.mustChangePassword).toBe(true);
    expect(current.status).toBe("signedIn");
  });

  it("clears the restriction on logout", async () => {
    await signedInAsG01();
    await act(async () => {
      await current
        .authenticated(() =>
          Promise.reject(
            new ApiError(403, {
              type: "about:blank",
              title: "Forbidden",
              status: 403,
              code: "PASSWORD_CHANGE_REQUIRED",
            }),
          ),
        )
        .catch(() => undefined);
    });
    await act(async () => {
      await current.logout();
    });
    expect(current.mustChangePassword).toBe(false);
  });
});
