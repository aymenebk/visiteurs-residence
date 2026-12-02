/* eslint-disable @typescript-eslint/no-require-imports -- entry points are loaded lazily on purpose */

describe("package entry points", () => {
  afterEach(() => {
    jest.dontMock("expo-secure-store");
    jest.dontMock("expo-crypto");
    jest.resetModules();
  });

  it("does not load expo-secure-store or expo-crypto from the root import", () => {
    jest.isolateModules(() => {
      jest.doMock("expo-secure-store", () => {
        throw new Error("expo-secure-store loaded by the root import");
      });
      jest.doMock("expo-crypto", () => {
        throw new Error("expo-crypto loaded by the root import");
      });
      const root = require("../src") as Record<string, unknown>;
      expect(root.Button).toBeDefined();
      expect(root.IdleGuard).toBeDefined();
      expect(root.SessionStore).toBeUndefined();
      expect(root.createMemoryStorage).toBeUndefined();
    });
  });

  it("exposes the session API from ./session", () => {
    const session = require("../src/session") as Record<string, unknown>;
    expect(session.SessionStore).toBeDefined();
    expect(session.createSessionStore).toBeDefined();
    expect(session.resolveApiConfig).toBeDefined();
    expect(session.createMemoryStorage).toBeUndefined();
  });

  it("exposes createMemoryStorage from ./testing only", () => {
    jest.isolateModules(() => {
      jest.doMock("expo-secure-store", () => {
        throw new Error("expo-secure-store loaded by the testing import");
      });
      const testing = require("../src/testing") as Record<string, unknown>;
      expect(testing.createMemoryStorage).toBeDefined();
    });
  });

  it("declares the three entry points in package.json exports", () => {
    const pkg = require("../package.json") as { exports: Record<string, string> };
    expect(Object.keys(pkg.exports)).toEqual([".", "./session", "./testing"]);
  });
});
