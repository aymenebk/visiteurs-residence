import type { PhotoUpload } from "@visiteurs/contract";
import { File } from "expo-file-system";

/**
 * The compressed photo as a multipart part. Expo SDK 58's global `fetch` (`expo/fetch`) only sends
 * Blob-like parts: React Native's `{ uri, name, type }` object throws « Unsupported FormDataPart
 * implementation » and the guard sees « Serveur injoignable ». An `expo-file-system` `File` is
 * read with `bytes()` and keeps its `uri` for the preview.
 */
export function photoUpload(uri: string): PhotoUpload {
  return new File(uri);
}
