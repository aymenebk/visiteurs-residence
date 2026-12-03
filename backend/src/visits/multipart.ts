// Reads the multipart body of an entry or exit (research 002 D-4): a JSON `data` part and an
// optional JPEG `photo` part (≤ 2 MB).
import { PHOTO_MAX_BYTES } from "@visiteurs/contract";
import type { FastifyRequest } from "fastify";

export interface ItemParts {
  /** Raw JSON of the `data` part; undefined if the part is missing. */
  data: unknown;
  photo?: Buffer;
  photoTooLarge: boolean;
}

export class MalformedDataError extends Error {}

export async function readItemParts(request: FastifyRequest): Promise<ItemParts> {
  const result: ItemParts = { data: undefined, photoTooLarge: false };
  try {
    await readParts(request, result);
  } catch (error) {
    // The size limit may surface from the part iterator itself rather than from toBuffer().
    if ((error as { code?: string }).code !== "FST_REQ_FILE_TOO_LARGE") throw error;
    result.photoTooLarge = true;
  }
  return result;
}

async function readParts(request: FastifyRequest, result: ItemParts): Promise<void> {
  for await (const part of request.parts({ limits: { fileSize: PHOTO_MAX_BYTES, files: 1 } })) {
    if (part.type === "file") {
      if (part.fieldname !== "photo") {
        await part.toBuffer().catch(() => undefined); // drain and ignore unknown files
        continue;
      }
      try {
        result.photo = await part.toBuffer();
      } catch (error) {
        if ((error as { code?: string }).code !== "FST_REQ_FILE_TOO_LARGE") throw error;
        result.photoTooLarge = true;
      }
    } else if (part.fieldname === "data") {
      const value = part.value;
      if (typeof value === "string") {
        try {
          result.data = JSON.parse(value);
        } catch {
          throw new MalformedDataError("the data part is not valid JSON");
        }
      } else {
        result.data = value;
      }
    }
  }
}
