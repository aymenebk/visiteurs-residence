// « À vérifier » — 003 US5: the flagged items the triggers of migration 0004 collect, listed for the
// Responsable and marked resolved with an optional note.
import { BASE_PATH, routes, toFastifyPath, type ReviewItem } from "@visiteurs/contract";
import { and, desc, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import { writeAudit } from "../audit/audit.js";
import type { Db } from "../db/client.js";
import { reviewItems } from "../db/schema.js";
import { afterCursor, decodeCursor, encodeCursor, timestampText } from "../http/cursor.js";
import { sendProblem } from "../http/problem.js";
import { parseBody, parseParams, parseQuery, sendOk } from "../http/validate.js";

const PAGE_SIZE = 50;

const columns = {
  item: reviewItems,
  createdAtText: timestampText(reviewItems.createdAt),
};

function toItem(row: typeof reviewItems.$inferSelect): ReviewItem {
  return {
    id: row.id,
    type: row.type,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    note: row.resolvedNote,
    ref: {
      visitId: row.visitId,
      vehicleId: row.vehicleId,
      eventId: row.eventId,
      quarantineId: row.quarantineId,
    },
  };
}

export function registerReviewRoutes(app: FastifyInstance, deps: { db: Db }): void {
  const { db } = deps;

  app.get(`${BASE_PATH}${toFastifyPath(routes.listReviewItems.path)}`, async (request, reply) => {
    const query = parseQuery(routes.listReviewItems.query, request, reply);
    if (!query) return reply;

    const conditions: SQL[] = [
      query.status === "resolved"
        ? isNotNull(reviewItems.resolvedAt)
        : isNull(reviewItems.resolvedAt),
    ];
    if (query.cursor !== undefined) {
      const cursor = decodeCursor(query.cursor);
      if (!cursor) {
        return sendProblem(reply, 400, "VALIDATION_FAILED", {
          fields: [{ path: "cursor", message: "Not a cursor issued by this server" }],
        });
      }
      conditions.push(afterCursor(reviewItems.createdAt, reviewItems.id, cursor));
    }

    const rows = await db
      .select(columns)
      .from(reviewItems)
      .where(and(...conditions))
      .orderBy(desc(reviewItems.createdAt), desc(reviewItems.id))
      .limit(PAGE_SIZE + 1);
    const page = rows.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    return sendOk(reply, routes.listReviewItems, 200, {
      items: page.map((r) => toItem(r.item)),
      nextCursor:
        rows.length > PAGE_SIZE && last
          ? encodeCursor({ at: last.createdAtText, id: last.item.id })
          : null,
    });
  });

  app.post(
    `${BASE_PATH}${toFastifyPath(routes.resolveReviewItem.path)}`,
    async (request, reply) => {
      const params = parseParams(routes.resolveReviewItem.params, request, reply);
      if (!params) return reply;
      const body = parseBody(routes.resolveReviewItem.request.json, request, reply);
      if (!body) return reply;

      const { session } = request.auth!;
      const resolved = await db.transaction(async (tx) => {
        // Resolving twice is a no-op that answers with the first resolution (idempotent).
        const [current] = await tx
          .select()
          .from(reviewItems)
          .where(eq(reviewItems.id, params.id))
          .for("update");
        if (!current) return undefined;
        if (current.resolvedAt) return current;

        const [updated] = await tx
          .update(reviewItems)
          .set({ resolvedAt: sql`now()`, resolvedNote: body.note ?? null })
          .where(eq(reviewItems.id, params.id))
          .returning();
        await writeAudit(tx, {
          actorRole: session.role,
          action: "review.resolved",
          outcome: "success",
          sourceIp: request.ip,
          deviceId: session.deviceId,
          details: { itemId: params.id, type: current.type },
        });
        return updated!;
      });
      if (!resolved) return sendProblem(reply, 404, "REVIEW_ITEM_NOT_FOUND");
      return sendOk(reply, routes.resolveReviewItem, 200, toItem(resolved));
    },
  );
}
