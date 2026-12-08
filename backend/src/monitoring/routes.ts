// GET /v1/monitoring/summary — 003 US1: the dashboard figures, polled while the screen is open
// (research D-1). `version` doubles as the ETag, so an unchanged dashboard costs a 304.
import { BASE_PATH, routes, toFastifyPath, type MonitoringSummary } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { sendOk } from "../http/validate.js";

/** `If-None-Match` may carry several tags, weak ones (`W/`) or `*`. */
export function matchesEtag(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  if (header.trim() === "*") return true;
  return header.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag);
}

interface Figures extends Record<string, unknown> {
  seq: string;
  day: string;
  present: number;
  today: number;
  review: number;
}

export async function loadSummary(db: Db, timezone: string): Promise<MonitoringSummary> {
  // One statement, so the figures and the version come from the same snapshot.
  const localMidnight = sql`date_trunc('day', now() AT TIME ZONE ${timezone}::text)`;
  const result = await db.execute<Figures>(sql`
    SELECT
      (SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM monitoring_version)::text AS seq,
      to_char(now() AT TIME ZONE ${timezone}::text, 'YYYYMMDD') AS day,
      (SELECT count(*) FROM visits WHERE exited_at IS NULL)::int AS present,
      (SELECT count(*) FROM visits
        WHERE entered_at >= (${localMidnight} AT TIME ZONE ${timezone}::text)
          AND entered_at < ((${localMidnight} + interval '1 day') AT TIME ZONE ${timezone}::text)
      )::int AS today,
      (SELECT count(*) FROM review_items WHERE resolved_at IS NULL)::int AS review`);
  const row = result.rows[0]!;
  return {
    // The sequence moves when a visit, an exit-without-entry event or a review item changes; the day
    // is part of it so "entries today" is refreshed at midnight even if nothing else happened.
    version: `${row.seq}-${row.day}`,
    presentCount: row.present,
    entriesToday: row.today,
    reviewOpenCount: row.review,
  };
}

export function registerMonitoringRoutes(
  app: FastifyInstance,
  deps: { db: Db; config: Config },
): void {
  app.get(
    `${BASE_PATH}${toFastifyPath(routes.getMonitoringSummary.path)}`,
    async (request, reply) => {
      const summary = await loadSummary(deps.db, deps.config.residenceTimezone);
      const etag = `"${summary.version}"`;
      void reply.header("ETag", etag).header("Cache-Control", "private, no-cache");
      if (matchesEtag(request.headers["if-none-match"], etag)) {
        return sendOk(reply, routes.getMonitoringSummary, 304);
      }
      return sendOk(reply, routes.getMonitoringSummary, 200, summary);
    },
  );
}
