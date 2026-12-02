import { DEFAULT_MOCK_URL, readApiEnv, resolveApiConfig } from "../src/session/config";
import { SessionStore } from "../src/session/SessionStore";
import { createMemoryStorage } from "../src/testing";

function newStore(initial: Record<string, string> = {}) {
  let n = 0;
  const storage = createMemoryStorage(initial);
  return { storage, store: new SessionStore(storage, () => `device-${++n}`) };
}

describe("SessionStore", () => {
  it("creates the device id on first launch and keeps it afterwards", async () => {
    const { storage, store } = newStore();
    await store.load();
    expect(store.getDeviceId()).toBe("device-1");

    const second = new SessionStore(storage, () => "other");
    await second.load();
    expect(second.getDeviceId()).toBe("device-1");
  });

  it("refuses to give the device id before load()", () => {
    expect(() => newStore().store.getDeviceId()).toThrow();
  });

  it("persists the token and clears it", async () => {
    const { storage, store } = newStore();
    await store.load();
    await store.setToken("tok");
    expect(store.getToken()).toBe("tok");
    expect(await storage.get("session.token")).toBe("tok");

    await store.clear();
    expect(store.getToken()).toBeNull();
    expect(await storage.get("session.token")).toBeNull();
  });

  it("restores a stored token", async () => {
    const { store } = newStore({ "session.token": "saved" });
    await store.load();
    expect(store.getToken()).toBe("saved");
  });

  it.each(["UNAUTHENTICATED", "SESSION_EXPIRED", "SESSION_REVOKED"])(
    "drops the token and notifies on %s",
    async (code) => {
      const { store } = newStore();
      await store.load();
      await store.setToken("tok");
      const listener = jest.fn();
      store.onUnauthorized(listener);

      expect(await store.handleError(code)).toBe(true);
      expect(store.getToken()).toBeNull();
      expect(listener).toHaveBeenCalledWith(code);
    },
  );

  it("ignores other errors, so a wrong password never clears the session", async () => {
    const { store } = newStore();
    await store.load();
    await store.setToken("tok");
    const listener = jest.fn();
    store.onUnauthorized(listener);

    expect(await store.handleError("INVALID_CREDENTIALS")).toBe(false);
    expect(store.getToken()).toBe("tok");
    expect(listener).not.toHaveBeenCalled();
  });

  it("stops notifying after unsubscribe", async () => {
    const { store } = newStore();
    await store.load();
    const listener = jest.fn();
    store.onUnauthorized(listener)();
    await store.handleError("SESSION_EXPIRED");
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("resolveApiConfig", () => {
  it("uses the mock URL, defaulting to the emulator host alias", () => {
    expect(resolveApiConfig({ EXPO_PUBLIC_API: "mock" })).toEqual({
      mode: "mock",
      baseUrl: DEFAULT_MOCK_URL,
    });
    expect(
      resolveApiConfig({
        EXPO_PUBLIC_API: "mock",
        EXPO_PUBLIC_MOCK_URL: "http://192.168.1.20:4010/",
      }),
    ).toEqual({ mode: "mock", baseUrl: "http://192.168.1.20:4010" });
  });

  it("uses the real URL and strips trailing slashes", () => {
    expect(
      resolveApiConfig({
        EXPO_PUBLIC_API: "real",
        EXPO_PUBLIC_API_URL: "https://api.example.com/",
      }),
    ).toEqual({ mode: "real", baseUrl: "https://api.example.com" });
  });

  it("refuses to guess: a missing or unknown mode is an error, never the mock", () => {
    expect(() => resolveApiConfig({})).toThrow(/EXPO_PUBLIC_API/);
    expect(() => resolveApiConfig({ EXPO_PUBLIC_API: "staging" })).toThrow(/staging/);
  });

  it("requires a URL in real mode", () => {
    expect(() => resolveApiConfig({ EXPO_PUBLIC_API: "real" })).toThrow(/EXPO_PUBLIC_API_URL/);
  });

  it("reads the variables through static process.env accesses", () => {
    const before = { ...process.env };
    process.env.EXPO_PUBLIC_API = "real";
    process.env.EXPO_PUBLIC_API_URL = "https://api.example.com";
    try {
      expect(readApiEnv()).toEqual({
        EXPO_PUBLIC_API: "real",
        EXPO_PUBLIC_API_URL: "https://api.example.com",
        EXPO_PUBLIC_MOCK_URL: undefined,
      });
      expect(resolveApiConfig().baseUrl).toBe("https://api.example.com");
    } finally {
      process.env = before;
    }
  });
});
