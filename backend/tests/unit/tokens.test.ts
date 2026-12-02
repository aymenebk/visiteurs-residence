import { describe, expect, it } from "vitest";

import { generateToken, hashToken } from "../../src/auth/tokens.js";

// 001:T005 — research R-2: opaque 32-byte tokens, stored only as SHA-256.
describe("session tokens", () => {
  it("generates 32 random bytes, URL-safe", () => {
    const token = generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
  });

  it("never repeats", () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateToken));
    expect(tokens.size).toBe(1000);
  });

  it("hashes to a 32-byte SHA-256 digest, deterministic, different from the token", () => {
    const token = generateToken();
    const hash = hashToken(token);
    expect(hash).toHaveLength(32);
    expect(hashToken(token).equals(hash)).toBe(true);
    expect(hash.toString("base64url")).not.toBe(token);
    expect(hashToken(generateToken()).equals(hash)).toBe(false);
  });
});
