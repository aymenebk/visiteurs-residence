// GET /v1/quarantined-items/{id} — 005 US4: an item kept at sync, with its original data, photo and
// reason, for the Responsable's resolution screen. Resolution itself is 003's review-item resolve.
import {
  BASE_PATH,
  routes,
  toFastifyPath,
  type GuardRef,
  type QuarantinedItemDetail,
} from "@visiteurs/contract";
import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { guards, quarantinedItems, reviewItems } from "../db/schema.js";
import { sendProblem } from "../http/problem.js";
import { parseParams, sendOk } from "../http/validate.js";
import { clockOffsetSeconds } from "../offline/drift.js";
import { photoLinks } from "../photos/links.js";

export function registerQuarantineRoutes(
  app: FastifyInstance,
  deps: { db: Db; config: Config },
): void {
  const { db, config } = deps;

  app.get(
    `${BASE_PATH}${toFastifyPath(routes.getQuarantinedItem.path)}`,
    async (request, reply) => {
      const params = parseParams(routes.getQuarantinedItem.params, request, reply);
      if (!params) return reply;

      const [item] = await db
        .select()
        .from(quarantinedItems)
        .where(eq(quarantinedItems.id, params.id));
      if (!item) return sendProblem(reply, 404, "QUARANTINED_ITEM_NOT_FOUND");

      const guardIds = [item.madeByGuardId, item.submittedByGuardId].filter(
        (id): id is string => id !== null,
      );
      const [guardRows, [review]] = await Promise.all([
        guardIds.length
          ? db
              .select({ id: guards.id, identifier: guards.identifier })
              .from(guards)
              .where(inArray(guards.id, guardIds))
          : [],
        db
          .select({ id: reviewItems.id })
          .from(reviewItems)
          .where(
            and(eq(reviewItems.quarantineId, item.id), eq(reviewItems.type, "sync_quarantined")),
          ),
      ]);
      const ref = (id: string | null): GuardRef | null =>
        guardRows.find((g) => g.id === id) ?? null;

      // The payload is the 002 request as the phone sent it (validated before it was kept).
      const payload = item.payload as Record<string, unknown> & {
        capturedAt: string;
        sentAt: string;
      };
      const body: QuarantinedItemDetail = {
        id: item.id,
        kind: item.kind,
        reason: item.reason,
        payload,
        madeBy: ref(item.madeByGuardId),
        submittedBy: ref(item.submittedByGuardId)!,
        capturedAt: new Date(payload.capturedAt).toISOString(),
        receivedAt: item.createdAt.toISOString(),
        clockOffsetSeconds: clockOffsetSeconds(payload.sentAt, item.createdAt),
        photo: item.photoId ? photoLinks(config.photoSigningSecret, item.photoId) : null,
        reviewItemId: review!.id,
      };
      return sendOk(reply, routes.getQuarantinedItem, 200, body);
    },
  );
}
