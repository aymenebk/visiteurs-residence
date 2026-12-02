import { DEFAULT_MOCK_URL, readApiEnv, resolveApiConfig } from "../src/config";

describe("resolveApiConfig", () => {
  it("defaults to the mock and its default URL", () => {
    expect(resolveApiConfig({})).toEqual({ mode: "mock", baseUrl: DEFAULT_MOCK_URL });
  });

  it("uses EXPO_PUBLIC_MOCK_URL for the mock, without trailing slash", () => {
    expect(
      resolveApiConfig({ EXPO_PUBLIC_API: "mock", EXPO_PUBLIC_MOCK_URL: "http://10.0.2.2:5000/" }),
    ).toEqual({ mode: "mock", baseUrl: "http://10.0.2.2:5000" });
  });

  it("uses EXPO_PUBLIC_API_URL for the real backend", () => {
    expect(
      resolveApiConfig({
        EXPO_PUBLIC_API: "real",
        EXPO_PUBLIC_API_URL: "https://api.example.test/",
      }),
    ).toEqual({ mode: "real", baseUrl: "https://api.example.test" });
  });

  it("fails loudly when the real URL is missing", () => {
    expect(() => resolveApiConfig({ EXPO_PUBLIC_API: "real" })).toThrow("EXPO_PUBLIC_API_URL");
  });

  it("rejects an unknown mode", () => {
    expect(() => resolveApiConfig({ EXPO_PUBLIC_API: "staging" })).toThrow("staging");
  });
});

describe("readApiEnv", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("reads the three EXPO_PUBLIC_* variables by name", () => {
    process.env.EXPO_PUBLIC_API = "real";
    process.env.EXPO_PUBLIC_API_URL = "https://api.example.test";
    delete process.env.EXPO_PUBLIC_MOCK_URL;
    expect(readApiEnv()).toEqual({
      EXPO_PUBLIC_API: "real",
      EXPO_PUBLIC_API_URL: "https://api.example.test",
      EXPO_PUBLIC_MOCK_URL: undefined,
    });
  });
});
