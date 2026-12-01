import { describe, expect, it } from "vitest";

import { hashPassword, verifyAgainstDummy, verifyPassword } from "../../src/auth/hashing.js";

// 001:T005 — research R-1 (Argon2id) and R-6 (no timing difference for unknown identifiers).
describe("password hashing", () => {
  it("produces an Argon2id hash that never contains the password", async () => {
    const hash = await hashPassword("Gardien01");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(hash).not.toContain("Gardien01");
  });

  it("salts every hash", async () => {
    const [a, b] = await Promise.all([hashPassword("Gardien01"), hashPassword("Gardien01")]);
    expect(a).not.toBe(b);
  });

  it("verifies the right password and refuses a wrong one", async () => {
    const hash = await hashPassword("Gardien01");
    expect(await verifyPassword(hash, "Gardien01")).toBe(true);
    expect(await verifyPassword(hash, "gardien01")).toBe(false);
    expect(await verifyPassword(hash, "")).toBe(false);
  });

  it("returns false (does not throw) for a malformed stored hash", async () => {
    expect(await verifyPassword("not-a-hash", "Gardien01")).toBe(false);
  });

  it("verifyAgainstDummy always fails, after doing the same work as a real check", async () => {
    expect(await verifyAgainstDummy("Gardien01")).toBe(false);

    const hash = await hashPassword("Gardien01");
    const time = async (fn: () => Promise<unknown>) => {
      const start = performance.now();
      await fn();
      return performance.now() - start;
    };
    // Warm-up, then compare: same order of magnitude (R-6). Loose bound to stay stable in CI.
    await verifyAgainstDummy("x");
    const real = await time(() => verifyPassword(hash, "wrong"));
    const dummy = await time(() => verifyAgainstDummy("wrong"));
    expect(dummy).toBeGreaterThan(real / 3);
    expect(dummy).toBeLessThan(real * 3);
  });
});
