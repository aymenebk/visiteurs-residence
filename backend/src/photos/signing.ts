// Signed photo URLs — research 003 D-3. `GET /v1/photos/{photoId}?v=thumb|full&exp=…&sig=…` needs no
// bearer: the signature is the credential, so links are only issued in supervisor-only responses
// and expire after 10 minutes. The photo route still checks the `photos` row, so a deleted photo's
// links stop working at once.
import { createHmac, timingSafeEqual } from "node:crypto";

import type { PhotoVariant } from "./photo-store.js";

export const PHOTO_URL_TTL_SECONDS = 600;

export interface PhotoSignatureParams {
  photoId: string;
  variant: PhotoVariant;
  /** Expiry, Unix seconds. */
  exp: number;
  sig: string;
}

export type PhotoSignatureCheck =
  { ok: true } | { ok: false; reason: "malformed" | "expired" | "bad" };

const nowSeconds = () => Math.floor(Date.now() / 1000);

function mac(secret: string, photoId: string, variant: PhotoVariant, exp: number): Buffer {
  // `.` cannot appear in a UUID, a variant or an integer, so the fields cannot be shifted.
  return createHmac("sha256", secret).update(`${photoId}.${variant}.${exp}`).digest();
}

/** Query parameters (`v`, `exp`, `sig`) for one photo variant, valid for 10 minutes. */
export function signPhotoParams(
  secret: string,
  photoId: string,
  variant: PhotoVariant,
  now: number = nowSeconds(),
): PhotoSignatureParams {
  const exp = now + PHOTO_URL_TTL_SECONDS;
  return { photoId, variant, exp, sig: mac(secret, photoId, variant, exp).toString("base64url") };
}

/** Relative URL as served by the photo route; the caller prefixes the public base URL if needed. */
export function signedPhotoPath(
  secret: string,
  photoId: string,
  variant: PhotoVariant,
  now?: number,
): string {
  const { exp, sig } = signPhotoParams(secret, photoId, variant, now);
  return `/v1/photos/${photoId}?v=${variant}&exp=${exp}&sig=${sig}`;
}

/** Checks the raw query values. `exp` is valid up to and including its second. */
export function verifyPhotoSignature(
  secret: string,
  photoId: string,
  query: { v?: unknown; exp?: unknown; sig?: unknown },
  now: number = nowSeconds(),
): PhotoSignatureCheck {
  const { v, exp, sig } = query;
  if (v !== "thumb" && v !== "full") return { ok: false, reason: "malformed" };
  if (typeof exp !== "string" || !/^\d{1,12}$/.test(exp)) return { ok: false, reason: "malformed" };
  if (typeof sig !== "string" || sig.length === 0) return { ok: false, reason: "malformed" };

  const expected = mac(secret, photoId, v, Number(exp));
  const given = Buffer.from(sig, "base64url");
  // Check the signature before the expiry so an expired link does not reveal whether it was genuine.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: "bad" };
  }
  return Number(exp) < now ? { ok: false, reason: "expired" } : { ok: true };
}
