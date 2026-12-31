import type { PhotoLinks } from "@visiteurs/contract";

/** Photo links are relative to the server root and signed (no bearer token): `Image` needs them absolute. */
export function absolutePhoto(baseUrl: string, photo: PhotoLinks): PhotoLinks {
  return {
    ...photo,
    thumbUrl: `${baseUrl}${photo.thumbUrl}`,
    fullUrl: `${baseUrl}${photo.fullUrl}`,
  };
}
