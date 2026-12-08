// GET /v1/photos/{photoId} — the photo file, authorised by a short-lived signature instead of a
// bearer token (research 003 D-3, batch 2 Q7), so React Native's Image can load it and cache it.
import { BASE_PATH, routes, toFastifyPath } from "@visiteurs/contract";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { photos } from "../db/schema.js";
import { sendProblem } from "../http/problem.js";
import { PHOTO_URL_TTL_SECONDS, verifyPhotoSignature } from "./signing.js";
import type { PhotoStore } from "./photo-store.js";
import { getThumbnail, ThumbnailError } from "./thumbnails.js";

export function registerPhotoRoutes(
  app: FastifyInstance,
  deps: { db: Db; config: Config; photoStore: PhotoStore },
): void {
  const { db, config, photoStore } = deps;

  app.get(`${BASE_PATH}${toFastifyPath(routes.getPhoto.path)}`, async (request, reply) => {
    const { photoId } = request.params as { photoId: string };

    // Signature first, so an unsigned caller cannot tell which photo ids exist.
    const check = verifyPhotoSignature(config.photoSigningSecret, photoId, request.query as object);
    if (!check.ok) {
      return sendProblem(reply, 403, "SIGNATURE_INVALID", {
        ...(check.reason === "expired" && { detail: "The link has expired" }),
      });
    }
    const variant = (request.query as { v: "thumb" | "full" }).v;

    // The row is the source of truth: after a deletion every signed link stops working at once,
    // even while the file is still waiting in the outbox.
    const [row] = await db.select({ id: photos.id }).from(photos).where(eq(photos.id, photoId));
    if (!row) return sendProblem(reply, 404, "PHOTO_NOT_FOUND");

    let data: Buffer | undefined;
    if (variant === "thumb") {
      try {
        data = await getThumbnail(photoStore, photoId);
      } catch (error) {
        if (!(error instanceof ThumbnailError)) throw error;
        // An upload sharp cannot decode still shows, at full size, rather than not at all.
        request.log.warn({ err: error, photoId }, "thumbnail failed, serving the original");
        data = await photoStore.get(photoId);
      }
    } else {
      data = await photoStore.get(photoId);
    }
    if (!data) return sendProblem(reply, 404, "PHOTO_NOT_FOUND");

    return reply
      .type("image/jpeg")
      .header("Cache-Control", `private, max-age=${PHOTO_URL_TTL_SECONDS}`)
      .send(data);
  });
}
