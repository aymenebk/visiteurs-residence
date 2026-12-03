import { DEFAULT_MOCK_URL, readApiEnv, resolveApiConfig } from "../src/config";

// Behaviour is tested in mobile-core; this checks the guard app uses it as expected.
describe("API config (from mobile-core)", () => {
  it("uses the mock on the emulator's host alias, port 4010", () => {
    expect(resolveApiConfig({ EXPO_PUBLIC_API: "mock" })).toEqual({
      mode: "mock",
      baseUrl: DEFAULT_MOCK_URL,
    });
    expect(DEFAULT_MOCK_URL).toBe("http://10.0.2.2:4010");
  });

  it("refuses a build without a mode instead of silently using the mock", () => {
    expect(() => resolveApiConfig({})).toThrow("EXPO_PUBLIC_API");
  });

  it("needs a URL for the real backend", () => {
    expect(() => resolveApiConfig({ EXPO_PUBLIC_API: "real" })).toThrow("EXPO_PUBLIC_API_URL");
    expect(
      resolveApiConfig({ EXPO_PUBLIC_API: "real", EXPO_PUBLIC_API_URL: "https://api.test/" }),
    ).toEqual({ mode: "real", baseUrl: "https://api.test" });
  });

  it("reads the EXPO_PUBLIC_* variables by name", () => {
    const saved = { ...process.env };
    process.env.EXPO_PUBLIC_API = "mock";
    process.env.EXPO_PUBLIC_MOCK_URL = "http://192.168.1.20:4010";
    expect(readApiEnv()).toMatchObject({
      EXPO_PUBLIC_API: "mock",
      EXPO_PUBLIC_MOCK_URL: "http://192.168.1.20:4010",
    });
    process.env = saved;
  });
});
