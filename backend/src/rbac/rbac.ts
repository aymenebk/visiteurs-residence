// Deny-by-default role check built from the contract's permission table (research 001 R-8).
// A /v1 route without a permission row makes the server refuse to start.
import { BASE_PATH, isAllowedWhenRestricted, permissions, routeKey } from "@visiteurs/contract";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { writeAudit } from "../audit/audit.js";
import { authenticate, type AuthSession } from "../auth/sessions.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { sendProblem } from "../http/problem.js";

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthSession;
  }
  interface FastifyInstance {
    /** "METHOD /path" (relative to BASE_PATH) of every API route, for the generated RBAC test. */
    apiRoutes: string[];
  }
}

const relative = (url: string) => (url.startsWith(BASE_PATH) ? url.slice(BASE_PATH.length) : null);

export function registerRbac(app: FastifyInstance, deps: { db: Db; config: Config }): void {
  app.decorate("apiRoutes", [] as string[]);

  app.addHook("onRoute", (route) => {
    const path = relative(route.url);
    if (path === null || path.startsWith("/__")) return;
    for (const method of [route.method].flat()) {
      const key = routeKey(method, path);
      if (!permissions[key]) {
        throw new Error(
          `Route ${key} has no row in the contract permission table (deny by default)`,
        );
      }
      app.apiRoutes.push(key);
    }
  });

  app.addHook("preHandler", async (request: FastifyRequest, reply: FastifyReply) => {
    const path = relative(request.routeOptions.url ?? "");
    if (path === null) return;
    const roles = permissions[routeKey(request.method, path)];
    // Signed-URL routes (003 photos) take no bearer token: the handler checks the signature.
    if (!roles || roles.includes("anonymous") || roles.includes("signed-url")) return;

    const header = request.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
    const result = await authenticate(
      deps.db,
      deps.config,
      token,
      request.headers["x-user-interaction"] === "1",
    );
    if (!result.ok) return sendProblem(reply, 401, result.failure);

    const { session } = result.auth;
    // A guard who must change the password can do nothing else until then (004 research D-2): the
    // check is on the server, so a modified app cannot skip the screen. It comes before the role
    // check: whatever the route, the answer is the same.
    if (session.restricted && !isAllowedWhenRestricted(request.method, path)) {
      await writeAudit(deps.db, {
        actorRole: session.role,
        ...(session.guardId && { actorGuardId: session.guardId }),
        action: "access.denied",
        outcome: "denied",
        sourceIp: request.ip,
        deviceId: session.deviceId,
        details: { route: routeKey(request.method, path), reason: "password_change_required" },
      });
      return sendProblem(reply, 403, "PASSWORD_CHANGE_REQUIRED");
    }
    if (!roles.includes(session.role)) {
      await writeAudit(deps.db, {
        actorRole: session.role,
        ...(session.guardId && { actorGuardId: session.guardId }),
        action: "access.denied",
        outcome: "denied",
        sourceIp: request.ip,
        deviceId: session.deviceId,
        details: { route: routeKey(request.method, path) },
      });
      return sendProblem(reply, 403, "FORBIDDEN_ROLE");
    }
    request.auth = result.auth;
  });
}
