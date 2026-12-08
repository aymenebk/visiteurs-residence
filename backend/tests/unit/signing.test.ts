import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  PHOTO_URL_TTL_SECONDS,
  signPhotoParams,
  signedPhotoPath,
  verifyPhotoSignature,
} from "../../src/photos/signing.js";

// 003:T004 — research 003 D-3: HMAC-SHA256 signed URLs, valid 10 minutes.
const SECRET = "unit-test-secret-of-at-least-32-characters";
const NOW = 1_800_000_000;
const photoId = randomUUID();

const query = (variant: "thumb" | "full" = "full", now = NOW) => {
  const { exp, sig } = signPhotoParams(SECRET, photoId, variant, now);
  return { v: variant, exp: String(exp), sig };
};

describe("signed photo URLs", () => {
  it("expire 10 minutes after they are issued", () => {
    expect(PHOTO_URL_TTL_SECONDS).toBe(600);
    expect(signPhotoParams(SECRET, photoId, "full", NOW).exp).toBe(NOW + 600);
  });

  it.each(["thumb", "full"] as const)("verifies a fresh %s link", (variant) => {
    expect(verifyPhotoSignature(SECRET, photoId, query(variant), NOW + 1)).toEqual({ ok: true });
  });

  it("is valid up to and including the expiry second, expired right after", () => {
    const q = query("full", NOW);
    expect(verifyPhotoSignature(SECRET, photoId, q, NOW + 600)).toEqual({ ok: true });
    expect(verifyPhotoSignature(SECRET, photoId, q, NOW + 601)).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("builds the path the photo route serves", () => {
    const path = signedPhotoPath(SECRET, photoId, "thumb", NOW);
    const url = new URL(path, "http://localhost");
    expect(url.pathname).toBe(`/v1/photos/${photoId}`);
    expect(url.searchParams.get("v")).toBe("thumb");
    expect(
      verifyPhotoSignature(SECRET, photoId, Object.fromEntries(url.searchParams), NOW),
    ).toEqual({ ok: true });
  });

  it("does not contain anything but the photo id (no plate in the URL)", () => {
    const path = signedPhotoPath(SECRET, photoId, "full", NOW);
    expect(path).toMatch(/^\/v1\/photos\/[0-9a-f-]{36}\?v=full&exp=\d+&sig=[\w-]+$/);
  });

  describe("rejects", () => {
    it("another photo's link", () => {
      expect(verifyPhotoSignature(SECRET, randomUUID(), query(), NOW)).toEqual({
        ok: false,
        reason: "bad",
      });
    });

    it("a thumb signature used for the full photo (variant is signed)", () => {
      const { exp, sig } = query("thumb");
      expect(verifyPhotoSignature(SECRET, photoId, { v: "full", exp, sig }, NOW)).toEqual({
        ok: false,
        reason: "bad",
      });
    });

    it("an extended expiry (exp is signed)", () => {
      const { v, sig } = query();
      const exp = String(NOW + 86_400);
      expect(verifyPhotoSignature(SECRET, photoId, { v, exp, sig }, NOW)).toEqual({
        ok: false,
        reason: "bad",
      });
    });

    it("a link signed with another secret", () => {
      expect(
        verifyPhotoSignature("another-secret-of-at-least-32-characters", photoId, query(), NOW),
      ).toEqual({ ok: false, reason: "bad" });
    });

    it("a tampered, truncated or empty signature", () => {
      const { v, exp, sig } = query();
      const flipped = `${sig[0] === "A" ? "B" : "A"}${sig.slice(1)}`;
      for (const bad of [flipped, sig.slice(0, -2), `${sig}AA`, "!!!"]) {
        expect(verifyPhotoSignature(SECRET, photoId, { v, exp, sig: bad }, NOW)).toEqual({
          ok: false,
          reason: "bad",
        });
      }
      expect(verifyPhotoSignature(SECRET, photoId, { v, exp, sig: "" }, NOW)).toMatchObject({
        ok: false,
      });
    });

    it.each([
      ["no variant", { exp: "1", sig: "x" }],
      ["an unknown variant", { v: "original", exp: "1", sig: "x" }],
      ["a missing expiry", { v: "full", sig: "x" }],
      ["a non-numeric expiry", { v: "full", exp: "soon", sig: "x" }],
      ["a negative expiry", { v: "full", exp: "-5", sig: "x" }],
      ["a repeated parameter (array)", { v: ["full", "thumb"], exp: "1", sig: "x" }],
      ["a missing signature", { v: "full", exp: "1" }],
    ])("%s as malformed", (_label, q) => {
      expect(verifyPhotoSignature(SECRET, photoId, q, NOW)).toEqual({
        ok: false,
        reason: "malformed",
      });
    });

    it("an expired link that was never genuine as bad, not expired", () => {
      const { v, sig } = query();
      expect(verifyPhotoSignature(SECRET, photoId, { v, exp: "1", sig }, NOW)).toEqual({
        ok: false,
        reason: "bad",
      });
    });
  });
});
