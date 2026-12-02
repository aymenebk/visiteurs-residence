// Feature 001 routes (contract: guardLogin, supervisorLogin, getSession, logout).
import { BASE_PATH, routes } from "@visiteurs/contract";
import type { FastifyInstance } from "fastify";

import { writeAudit } from "../audit/audit.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { sendProblem } from "../http/problem.js";
import { parseBody, sendOk } from "../http/validate.js";
import { guardLogin } from "./guard-login.js";
import { endSession, toSessionInfo } from "./sessions.js";
import { supervisorLogin } from "./supervisor-login.js";

export function registerAuthRoutes(app: FastifyInstance, deps: { db: Db; config: Config }): void {
  const { db, config } = deps;

  app.post(`${BASE_PATH}${routes.guardLogin.path}`, async (request, reply) => {
    const body = parseBody(routes.guardLogin.request.json, request, reply);
    if (!body) return reply;
    const result = await guardLogin(db, config, body, { ip: request.ip });
    if (result.ok) return sendOk(reply, routes.guardLogin, 200, result.body);
    return result.status === 423
      ? sendProblem(reply, 423, result.code, { retryAfterSeconds: result.retryAfterSeconds })
      : sendProblem(reply, 401, result.code);
  });

  app.post(`${BASE_PATH}${routes.supervisorLogin.path}`, async (request, reply) => {
    const body = parseBody(routes.supervisorLogin.request.json, request, reply);
    if (!body) return reply;
    const result = await supervisorLogin(db, config, body, { ip: request.ip });
    if (result.ok) return sendOk(reply, routes.supervisorLogin, 200, result.body);
    if (result.status === 429) {
      void reply.header("Retry-After", String(result.retryAfterSeconds));
      return sendProblem(reply, 429, result.code, { retryAfterSeconds: result.retryAfterSeconds });
    }
    return sendProblem(reply, 401, result.code);
  });

  app.get(`${BASE_PATH}${routes.getSession.path}`, (request, reply) =>
    sendOk(reply, routes.getSession, 200, toSessionInfo(config, request.auth!)),
  );

  app.post(`${BASE_PATH}${routes.logout.path}`, async (request, reply) => {
    const { session } = request.auth!;
    await endSession(db, session.id, "logout");
    await writeAudit(db, {
      actorRole: session.role,
      ...(session.guardId && { actorGuardId: session.guardId }),
      action: "auth.logout",
      outcome: "success",
      sourceIp: request.ip,
      deviceId: session.deviceId,
      details: { sessionId: session.id },
    });
    return sendOk(reply, routes.logout, 204);
  });
}
