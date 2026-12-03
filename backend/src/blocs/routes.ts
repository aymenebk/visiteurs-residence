// GET /v1/blocs — Blocs 01–11 with their representative; never cached, so a number changed by the
// Responsable (feature 004) is used by the next call (spec 002 FR-018, CDC §9 criterion 6).
import { BASE_PATH, routes, type Bloc } from "@visiteurs/contract";
import { asc } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import type { Db } from "../db/client.js";
import { blocs } from "../db/schema.js";
import { sendOk } from "../http/validate.js";

export function registerBlocRoutes(app: FastifyInstance, deps: { db: Db }): void {
  app.get(`${BASE_PATH}${routes.listBlocs.path}`, async (_request, reply) => {
    const rows = await deps.db.select().from(blocs).orderBy(asc(blocs.number));
    const list: Bloc[] = rows.map((b) => ({
      number: b.number,
      representativeName: b.representativeName,
      representativePhone: b.representativePhone,
    }));
    void reply.header("Cache-Control", "no-store");
    return sendOk(reply, routes.listBlocs, 200, list);
  });
}
