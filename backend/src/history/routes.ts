// GET /v1/vehicles/{vehicleId} — 003 US3: a vehicle's complete history with signed photo links.
import { BASE_PATH, routes, toFastifyPath, type VehicleHistory } from "@visiteurs/contract";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { calls, exitWithoutEntryEvents, guards, vehicles, visits } from "../db/schema.js";
import { sendProblem } from "../http/problem.js";
import { parseParams, sendOk } from "../http/validate.js";
import { linkIssuer } from "../photos/links.js";
import { loadVisits } from "../visits/dto.js";

export function registerHistoryRoutes(
  app: FastifyInstance,
  deps: { db: Db; config: Config },
): void {
  const { db, config } = deps;

  app.get(`${BASE_PATH}${toFastifyPath(routes.getVehicleHistory.path)}`, async (request, reply) => {
    const params = parseParams(routes.getVehicleHistory.params, request, reply);
    if (!params) return reply;

    const [vehicle] = await db.select().from(vehicles).where(eq(vehicles.id, params.vehicleId));
    if (!vehicle) return sendProblem(reply, 404, "VEHICLE_NOT_FOUND");

    const links = linkIssuer(config.photoSigningSecret);
    const [history, events, callRows, [open]] = await Promise.all([
      loadVisits(db, {
        where: eq(visits.vehicleId, vehicle.id),
        orderBy: sql`${visits.enteredAt} DESC, ${visits.id} DESC`,
        photoLinks: links,
      }),
      db
        .select({ event: exitWithoutEntryEvents, guardIdentifier: guards.identifier })
        .from(exitWithoutEntryEvents)
        .innerJoin(guards, eq(guards.id, exitWithoutEntryEvents.guardId))
        .where(eq(exitWithoutEntryEvents.vehicleId, vehicle.id))
        .orderBy(desc(exitWithoutEntryEvents.occurredAt), desc(exitWithoutEntryEvents.id)),
      db
        .select({ call: calls, guardIdentifier: guards.identifier })
        .from(calls)
        .innerJoin(guards, eq(guards.id, calls.guardId))
        .where(eq(calls.vehicleId, vehicle.id))
        .orderBy(desc(calls.occurredAt), desc(calls.id)),
      db
        .select({ id: visits.id })
        .from(visits)
        .where(and(eq(visits.vehicleId, vehicle.id), isNull(visits.exitedAt))),
    ]);

    const body: VehicleHistory = {
      vehicleId: vehicle.id,
      plate: vehicle.plate,
      plateNonStandard: vehicle.plateNonstandard,
      status: open ? "present" : "exited",
      visits: history,
      exitsWithoutEntry: events.map(({ event, guardIdentifier }) => ({
        id: event.id,
        plate: vehicle.plate,
        at: event.occurredAt.toISOString(),
        guard: { id: event.guardId, identifier: guardIdentifier },
        ...(event.photoId && { photo: links(event.photoId) }),
      })),
      calls: callRows.map(({ call, guardIdentifier }) => ({
        id: call.id,
        at: call.occurredAt.toISOString(),
        guard: { id: call.guardId, identifier: guardIdentifier },
        bloc: call.bloc,
        reason: call.reason,
      })),
    };
    return sendOk(reply, routes.getVehicleHistory, 200, body);
  });
}
