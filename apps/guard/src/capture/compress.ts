import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

/** Photo settings from plan 002 (T006): longest side 1600 px, JPEG quality 0.7, no EXIF. */
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_JPEG_QUALITY = 0.7;

export interface PhotoSize {
  width: number;
  height: number;
}

/**
 * Target size so that the longest side is at most `maxSide`, keeping the aspect ratio.
 * Returns null when the photo is already small enough (never upscale).
 */
export function computeResize(size: PhotoSize, maxSide = PHOTO_MAX_SIDE): PhotoSize | null {
  const longest = Math.max(size.width, size.height);
  if (longest <= maxSide) return null;
  const ratio = maxSide / longest;
  return size.width >= size.height
    ? { width: maxSide, height: Math.round(size.height * ratio) }
    : { width: Math.round(size.width * ratio), height: maxSide };
}

export interface CompressedPhoto extends PhotoSize {
  uri: string;
}

/**
 * Resize and re-encode as JPEG. Re-encoding through ImageManipulator writes a new file without
 * the camera's EXIF block (location, device, time); this must still be checked on a real phone
 * (spike-ocr.md, check P3).
 */
export async function compressPhoto(uri: string, size: PhotoSize): Promise<CompressedPhoto> {
  const context = ImageManipulator.manipulate(uri);
  const target = computeResize(size);
  if (target) context.resize(target);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: PHOTO_JPEG_QUALITY, format: SaveFormat.JPEG });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}
