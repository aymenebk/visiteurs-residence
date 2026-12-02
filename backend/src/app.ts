// Fastify application (001:T021). Built from injected dependencies so tests use app.inject().
import Fastify, { type FastifyInstance } from "fastify";

import { registerAuthRoutes } from "./auth/routes.js";
import type { Config } from "./config.js";
import type { Db } from "./db/client.js";
import { sendProblem } from "./http/problem.js";
import { registerRbac } from "./rbac/rbac.js";

export interface AppDeps {
  db: Db;
  config: Config;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: deps.config.trustProxy,
    // Only routes in the contract exist: no automatic HEAD twins of GET routes.
    exposeHeadRoutes: false,
    logger: {
      level: deps.config.logLevel,
      // Tokens and passwords never reach the logs (spec 001 FR-018, research R-9).
      redact: ["req.headers.authorization", "req.body.password"],
    },
  });

  // Malformed requests (invalid JSON, wrong content type) → 400 VALIDATION_FAILED; bugs → 500.
  app.setErrorHandler((error: unknown, request, reply) => {
    const status = (error as { statusCode?: number } | null)?.statusCode ?? 500;
    if (status < 500) {
      const detail = error instanceof Error ? error.message : String(error);
      return sendProblem(reply, 400, "VALIDATION_FAILED", { detail });
    }
    request.log.error({ err: error }, "unhandled error");
    return sendProblem(reply, 500, "INTERNAL_ERROR");
  });
  app.setNotFoundHandler((_request, reply) => sendProblem(reply, 404, "NOT_FOUND"));

  registerRbac(app, deps);
  registerAuthRoutes(app, deps);

  await app.ready();
  return app;
}
