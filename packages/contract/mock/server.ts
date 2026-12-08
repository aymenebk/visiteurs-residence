// Stateful mock server (001:T019, research 001 PWD-6). Same contract, same rules as the backend,
// so both apps can be built before the real backend exists. Feature modules register their routes:
// mock/auth.ts (001), mock/visits.ts (002), mock/monitoring.ts (003), mock/admin.ts (004),
// mock/sync.ts (005), mock/exports.ts (006).
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";

import { findRoute } from "../src/permissions";
import { BASE_PATH } from "../src/routes";
import { registerAdminRoutes } from "./admin";
import { authenticate, registerAuthRoutes } from "./auth";
import { sendProblem } from "./problem";
import { MockState, type MockConfig } from "./state";
import { registerExportRoutes } from "./exports";
import { registerMonitoringRoutes } from "./monitoring";
import { registerSyncRoutes } from "./sync";
import { registerVisitRoutes, type VisitsData } from "./visits";
import { PHOTO_MAX_BYTES } from "../src/visits";

export interface MockServer {
  app: FastifyInstance;
  state: MockState;
  /** 002 data (vehicles, visits, calls…), reset with the scenarios. */
  visits: VisitsData;
}

export function createMockServer(config: Partial<MockConfig> = {}): MockServer {
  const state = new MockState(config);
  const app = Fastify({ logger: false });

  // Deny by default, from the contract's route table (research R-8). findRoute accepts Fastify's
  // `:param` form, so routes with path parameters are checked too. Signed-URL routes (photos)
  // take no bearer token: the route itself checks the signature.
  app.addHook("preHandler", async (request, reply) => {
    const url = request.routeOptions.url ?? "";
    const route = url.startsWith(BASE_PATH)
      ? findRoute(request.method, url.slice(BASE_PATH.length))
      : undefined;
    if (!route || route.roles.includes("anonymous") || route.roles.includes("signed-url")) return;
    const session = authenticate(state, request, reply);
    if (!session) return reply;
    if (!route.roles.includes(session.role)) return sendProblem(reply, 403, "FORBIDDEN_ROLE");
    request.mockSession = session;
    // 004: a session opened with mustChangePassword only reaches the own-password routes.
    if (session.restricted && !route.allowedWhenRestricted) {
      return sendProblem(reply, 403, "PASSWORD_CHANGE_REQUIRED");
    }
  });

  // Malformed requests (e.g. invalid JSON) → 400 VALIDATION_FAILED; anything else → 500.
  app.setErrorHandler((error: unknown, _request, reply) => {
    const status = (error as { statusCode?: number } | null)?.statusCode ?? 500;
    const detail = error instanceof Error ? error.message : String(error);
    return status < 500
      ? sendProblem(reply, 400, "VALIDATION_FAILED", { detail })
      : sendProblem(reply, 500, "INTERNAL_ERROR");
  });
  app.setNotFoundHandler((_request, reply) => sendProblem(reply, 404, "NOT_FOUND"));

  // Entries and exits: one JSON `data` part + one JPEG `photo` part ≤ 2 MB (same limits as backend).
  void app.register(multipart, { limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 2 } });

  registerAuthRoutes(app, state);
  const visits = registerVisitRoutes(app, state);
  registerAdminRoutes(app, state);
  registerMonitoringRoutes(app, state, visits);
  registerExportRoutes(app, state, visits);
  registerSyncRoutes(app, state, visits);
  registerControlRoutes(app, state);
  return { app, state, visits };
}

/**
 * Mock-only test controls under /v1/__mock (never in the contract or the real backend).
 * - POST /v1/__mock/reset            → back to the quickstart scenarios
 * - POST /v1/__mock/clock?advance=N  → move the mock clock N seconds forward
 * - POST /v1/__mock/revoke?guard=g01 → end g01's sessions (simulates a password change)
 * - POST /v1/__mock/network?down=true|false → drop every connection (offline phone), see mock/sync.ts
 */
function registerControlRoutes(app: FastifyInstance, state: MockState): void {
  app.post(`${BASE_PATH}/__mock/reset`, (_request, reply) => {
    state.reset();
    return reply.code(204).send();
  });
  app.post<{ Querystring: { advance?: string } }>(`${BASE_PATH}/__mock/clock`, (request, reply) => {
    const seconds = Number(request.query.advance ?? 0);
    if (!Number.isFinite(seconds) || seconds < 0)
      return sendProblem(reply, 400, "VALIDATION_FAILED");
    state.advanceClock(seconds);
    return reply.send({ now: new Date(state.now()).toISOString() });
  });
  app.post<{ Querystring: { guard?: string } }>(`${BASE_PATH}/__mock/revoke`, (request, reply) =>
    reply.send({ revokedSessions: state.revokeGuard(request.query.guard ?? "") }),
  );
}
