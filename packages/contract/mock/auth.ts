// Feature 001 routes of the mock: guard login (lockout), supervisor login (throttle), session, logout.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import type { SessionInfo } from "../src/auth";
import { routes } from "../src/routes";
import { sendProblem } from "./problem";
import { identifierKey, type MockSession, type MockState } from "./state";
import { parseBody, reply200 } from "./validate";

declare module "fastify" {
  interface FastifyRequest {
    mockSession?: MockSession;
  }
}

/** Delay before the next supervisor attempt after `failures` failures (research R-5). */
export function throttleDelaySeconds(failures: number): number {
  return failures <= 3 ? 0 : Math.min(2 ** (failures - 3), 300);
}

export function sessionInfo(state: MockState, session: MockSession): SessionInfo {
  const guard = session.guardId ? state.guardById(session.guardId) : undefined;
  return {
    role: session.role,
    guard: guard ? { id: guard.id, identifier: guard.identifier } : null,
    expiresAt: new Date(session.expiresAt).toISOString(),
    idleTimeoutSeconds: session.role === "supervisor" ? state.config.supervisorIdleSeconds : null,
    mustChangePassword: guard?.mustChangePassword ?? false,
  };
}

const retryAfter = (state: MockState, until: number) =>
  Math.max(1, Math.ceil((until - state.now()) / 1000));

export function registerAuthRoutes(app: FastifyInstance, state: MockState): void {
  app.post(`/v1${routes.guardLogin.path}`, (request, reply) => {
    const body = parseBody(routes.guardLogin.request.json, request, reply);
    if (!body) return reply;
    const key = identifierKey(body.identifier);
    const attempts = state.guardAttempts.get(key);

    // Locked: refused without checking the password, and without counting (R-4).
    if (attempts?.lockedUntil && attempts.lockedUntil > state.now()) {
      return sendProblem(reply, 423, "ACCOUNT_TEMPORARILY_LOCKED", {
        retryAfterSeconds: retryAfter(state, attempts.lockedUntil),
      });
    }

    const guard = state.guards.get(key);
    if (guard?.active && guard.password === body.password) {
      state.guardAttempts.delete(key); // FR-006
      const session = state.createSession("guard", guard.id, body.deviceId);
      return reply200(reply, routes.guardLogin, {
        ...sessionInfo(state, session),
        token: session.token,
      });
    }

    const failedCount = (attempts?.lockedUntil ? 0 : (attempts?.failedCount ?? 0)) + 1;
    if (failedCount >= state.config.guardLockoutThreshold) {
      const lockedUntil = state.now() + state.config.guardLockoutSeconds * 1000;
      state.guardAttempts.set(key, {
        failedCount: state.config.guardLockoutThreshold,
        lockedUntil,
      });
      return sendProblem(reply, 423, "ACCOUNT_TEMPORARILY_LOCKED", {
        retryAfterSeconds: retryAfter(state, lockedUntil),
      });
    }
    state.guardAttempts.set(key, { failedCount, lockedUntil: null });
    return sendProblem(reply, 401, "INVALID_CREDENTIALS");
  });

  app.post(`/v1${routes.supervisorLogin.path}`, (request, reply) => {
    const body = parseBody(routes.supervisorLogin.request.json, request, reply);
    if (!body) return reply;
    const source = `${request.ip}|${body.deviceId}`;
    const throttle = state.supervisorThrottle.get(source);

    // Too early: refused without checking the password (R-5). The Responsable is never locked.
    if (throttle && throttle.nextAllowedAt > state.now()) {
      const seconds = retryAfter(state, throttle.nextAllowedAt);
      void reply.header("Retry-After", String(seconds));
      return sendProblem(reply, 429, "LOGIN_THROTTLED", { retryAfterSeconds: seconds });
    }

    if (body.password === state.supervisorPassword) {
      state.supervisorThrottle.delete(source);
      const session = state.createSession("supervisor", null, body.deviceId);
      return reply200(reply, routes.supervisorLogin, {
        ...sessionInfo(state, session),
        token: session.token,
      });
    }

    const failedCount = (throttle?.failedCount ?? 0) + 1;
    state.supervisorThrottle.set(source, {
      failedCount,
      nextAllowedAt: state.now() + throttleDelaySeconds(failedCount) * 1000,
    });
    return sendProblem(reply, 401, "INVALID_CREDENTIALS");
  });

  app.get(`/v1${routes.getSession.path}`, (request: FastifyRequest, reply: FastifyReply) =>
    reply200(reply, routes.getSession, sessionInfo(state, request.mockSession!)),
  );

  app.post(`/v1${routes.logout.path}`, (request: FastifyRequest, reply: FastifyReply) => {
    state.endSession(request.mockSession!, "logout");
    return reply.code(204).send();
  });
}

/**
 * Bearer-token check for every non-anonymous route (research R-2, R-3): 401 with
 * UNAUTHENTICATED, SESSION_EXPIRED or SESSION_REVOKED. Only `X-User-Interaction: 1` counts as activity.
 */
export function authenticate(
  state: MockState,
  request: FastifyRequest,
  reply: FastifyReply,
): MockSession | undefined {
  const header = request.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
  const session = token ? state.sessions.get(token) : undefined;
  if (!session) {
    void sendProblem(reply, 401, "UNAUTHENTICATED");
    return undefined;
  }

  const now = state.now();
  if (session.endedAt === null) {
    if (now >= session.expiresAt) state.endSession(session, "expired");
    else if (
      session.role === "supervisor" &&
      now - session.lastActivityAt >= state.config.supervisorIdleSeconds * 1000
    ) {
      state.endSession(session, "idle_timeout");
    }
  }

  switch (session.endReason) {
    case null:
      break;
    case "expired":
    case "idle_timeout":
      void sendProblem(reply, 401, "SESSION_EXPIRED");
      return undefined;
    case "password_changed":
    case "deactivated":
      void sendProblem(reply, 401, "SESSION_REVOKED");
      return undefined;
    case "logout":
      void sendProblem(reply, 401, "UNAUTHENTICATED");
      return undefined;
  }

  if (request.headers["x-user-interaction"] === "1") session.lastActivityAt = now;
  return session;
}
