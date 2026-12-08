// POST /v1/visits/search — 003 US2. Filters travel in the body so plates never appear in URLs
// (002 D-5); pages are keyset-based (research D-2).
import { BASE_PATH, routes, toFastifyPath, VisitSearch } from "@visiteurs/contract";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { vehicles, visits } from "../db/schema.js";
import { afterCursor, decodeCursor, encodeCursor, timestampText } from "../http/cursor.js";
import { sendProblem } from "../http/problem.js";
import { sendOk } from "../http/validate.js";
import { linkIssuer } from "../photos/links.js";
import { loadVisits } from "../visits/dto.js";
import { checkRanges, visitConditions } from "./filter.js";

const DEFAULT_LIMIT = 50;

export function registerSearchRoutes(app: FastifyInstance, deps: { db: Db; config: Config }): void {
  const { db, config } = deps;

  app.post(`${BASE_PATH}${toFastifyPath(routes.searchVisits.path)}`, async (request, reply) => {
    const parsed = VisitSearch.safeParse(request.body);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      }));
      // A plate that is too short once normalized is a search mistake (SEARCH_INVALID), not a
      // malformed request.
      const code = parsed.error.issues.some(
        (i) => i.code === "custom" && i.path[0] === "plateContains",
      )
        ? "SEARCH_INVALID"
        : "VALIDATION_FAILED";
      return sendProblem(reply, 400, code, { fields });
    }
    const search = parsed.data;

    const problems = checkRanges(search);
    const cursor = search.cursor === undefined ? undefined : decodeCursor(search.cursor);
    if (search.cursor !== undefined && !cursor) {
      problems.push({ path: "cursor", message: "Not a cursor issued by this server" });
    }
    if (problems.length > 0) return sendProblem(reply, 400, "SEARCH_INVALID", { fields: problems });

    const filters = visitConditions(search);
    const limit = search.limit ?? DEFAULT_LIMIT;

    const [[totals], page] = await Promise.all([
      db
        .select({ total: count() })
        .from(visits)
        .innerJoin(vehicles, eq(vehicles.id, visits.vehicleId))
        .where(and(...filters)),
      db
        .select({ id: visits.id, enteredAtText: timestampText(visits.enteredAt) })
        .from(visits)
        .innerJoin(vehicles, eq(vehicles.id, visits.vehicleId))
        .where(
          and(...filters, cursor ? afterCursor(visits.enteredAt, visits.id, cursor) : undefined),
        )
        .orderBy(desc(visits.enteredAt), desc(visits.id))
        .limit(limit + 1),
    ]);

    const rows = page.slice(0, limit);
    const last = rows.at(-1);
    const loaded = rows.length
      ? await loadVisits(db, {
          where: inArray(
            visits.id,
            rows.map((r) => r.id),
          ),
          orderBy: sql`${visits.enteredAt} DESC, ${visits.id} DESC`,
          photoLinks: linkIssuer(config.photoSigningSecret),
        })
      : [];

    return sendOk(reply, routes.searchVisits, 200, {
      total: totals!.total,
      items: loaded,
      nextCursor:
        page.length > limit && last ? encodeCursor({ at: last.enteredAtText, id: last.id }) : null,
    });
  });
}
