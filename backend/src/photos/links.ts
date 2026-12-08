// Photo links as the supervisor responses carry them (contract `PhotoLinks`, research 003 D-3).
import type { PhotoLinks } from "@visiteurs/contract";

import { PHOTO_URL_TTL_SECONDS, signedPhotoPath } from "./signing.js";

/** Both sizes signed at the same instant, so they expire together. */
export function photoLinks(secret: string, photoId: string, now: Date = new Date()): PhotoLinks {
  const seconds = Math.floor(now.getTime() / 1000);
  return {
    thumbUrl: signedPhotoPath(secret, photoId, "thumb", seconds),
    fullUrl: signedPhotoPath(secret, photoId, "full", seconds),
    expiresAt: new Date((seconds + PHOTO_URL_TTL_SECONDS) * 1000).toISOString(),
  };
}

/** Issues links for a response; one instant for all of them. */
export function linkIssuer(secret: string, now: Date = new Date()) {
  return (photoId: string): PhotoLinks => photoLinks(secret, photoId, now);
}
