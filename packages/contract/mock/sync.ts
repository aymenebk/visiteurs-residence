// Feature 005 routes and controls of the mock (005:T011): offline queue testing on the mock.
// - GET /v1/quarantined-items/{id} (contract 005), fed by the offline items mock/visits.ts keeps.
// - POST /v1/__mock/network?down=true|false: while down, every request except the mock controls
//   fails at the socket level (the connection is dropped, no HTTP answer), like a phone offline.
// - Plate 0000000.000.00 is always quarantined when sent offline (mock/visits.ts).
// - A quarantined item reports `clockOffsetSeconds`; an offline `sentAt` 10 minutes off gives an
//   offset of about ±600 s, above the 5-minute threshold (specs/005 research D-3).
import type { FastifyInstance } from "fastify";

import { BASE_PATH, routes } from "../src/routes";
import { QuarantinedItemIdParams } from "../src/quarantine";
import { sendProblem } from "./problem";
import type { MockState } from "./state";
import { reply200 } from "./validate";
import type { VisitsData } from "./visits";

const CONTROL_PREFIX = `${BASE_PATH}/__mock/`;

export function registerSyncRoutes(app: FastifyInstance, state: MockState, visits: VisitsData) {
  let networkDown = false;
  state.onReset(() => {
    networkDown = false;
  });

  // Runs before everything else, so a "down" network answers nothing, not even 401.
  app.addHook("onRequest", (request, reply, done) => {
    if (!networkDown || request.url.startsWith(CONTROL_PREFIX)) return done();
    reply.hijack();
    request.raw.socket.destroy();
    return undefined;
  });

  app.post<{ Querystring: { down?: string } }>(`${CONTROL_PREFIX}network`, (request, reply) => {
    const { down } = request.query;
    if (down !== "true" && down !== "false") {
      return sendProblem(reply, 400, "VALIDATION_FAILED", {
        fields: [{ path: "down", message: "Expected true or false" }],
      });
    }
    networkDown = down === "true";
    return reply.send({ down: networkDown });
  });

  app.get<{ Params: { id: string } }>(
    `/v1${routes.getQuarantinedItem.path.replace("{id}", ":id")}`,
    (request, reply) => {
      const params = QuarantinedItemIdParams.safeParse(request.params);
      if (!params.success) {
        return sendProblem(reply, 400, "VALIDATION_FAILED", {
          fields: [{ path: "id", message: "Expected a UUID" }],
        });
      }
      const row = visits.quarantined.find((q) => q.id === params.data.id);
      if (!row) return sendProblem(reply, 404, "QUARANTINED_ITEM_NOT_FOUND");
      const ref = (guardId: string) => ({
        id: guardId,
        identifier: state.guardById(guardId)?.identifier ?? "",
      });
      return reply200(reply, routes.getQuarantinedItem, {
        id: row.id,
        kind: row.kind,
        reason: row.reason,
        payload: row.payload,
        madeBy: row.madeById ? ref(row.madeById) : null,
        submittedBy: ref(row.submittedById),
        capturedAt: row.capturedAt,
        receivedAt: new Date(row.receivedAt).toISOString(),
        clockOffsetSeconds: row.clockOffsetSeconds,
        // The mock keeps no image bytes: placeholder links, not served.
        photo: row.hasPhoto
          ? {
              thumbUrl: `${BASE_PATH}/photos/${row.id}/thumb`,
              fullUrl: `${BASE_PATH}/photos/${row.id}/full`,
              expiresAt: new Date(state.now() + 10 * 60 * 1000).toISOString(),
            }
          : null,
        reviewItemId: row.reviewItemId,
      });
    },
  );
}
