// DELETE /v1/photos/{photoId}, /v1/visits/{visitId}, /v1/vehicles/{vehicleId} — 003 US4.
// The apps ask for an explicit confirmation before calling these (spec 003 FR-009).
import { BASE_PATH, routes, toFastifyPath, type RouteDef } from "@visiteurs/contract";
import type { FastifyInstance } from "fastify";

import type { Db } from "../db/client.js";
import { sendProblem } from "../http/problem.js";
import { parseParams, sendOk } from "../http/validate.js";
import {
  deletePhoto,
  deleteVehicleHistory,
  deleteVisit,
  type DeletionContext,
  type DeletionCounts,
} from "./service.js";

type Deleter = (
  db: Db,
  id: string,
  context: DeletionContext,
) => Promise<DeletionCounts | undefined>;

export function registerDeletionRoutes(app: FastifyInstance, deps: { db: Db }): void {
  const register = (
    route: RouteDef,
    idParam: string,
    remove: Deleter,
    notFound: "PHOTO_NOT_FOUND" | "VISIT_NOT_FOUND" | "VEHICLE_NOT_FOUND",
  ) =>
    app.delete(`${BASE_PATH}${toFastifyPath(route.path)}`, async (request, reply) => {
      const params = parseParams(route.params!, request, reply) as
        Record<string, string> | undefined;
      if (!params) return reply;
      const { session } = request.auth!;
      const counts = await remove(deps.db, params[idParam]!, {
        sourceIp: request.ip,
        deviceId: session.deviceId,
      });
      return counts ? sendOk(reply, route, 204) : sendProblem(reply, 404, notFound);
    });

  register(routes.deletePhoto, "photoId", deletePhoto, "PHOTO_NOT_FOUND");
  register(routes.deleteVisit, "visitId", deleteVisit, "VISIT_NOT_FOUND");
  register(routes.deleteVehicleHistory, "vehicleId", deleteVehicleHistory, "VEHICLE_NOT_FOUND");
}
