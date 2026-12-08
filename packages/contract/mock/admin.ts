// Feature 004 routes of the mock (004:T009): own password change, guard accounts, Bloc contacts.
// Same rules as specs/004-account-admin-contacts/contracts/changes.md: 10 active guards at most,
// case-insensitive identifiers, sessions ended by a reset or a deactivation, phone normalization.
// The restricted session (mustChangePassword) is enforced in server.ts. Accounts: state.ts.
import type { FastifyInstance, FastifyReply } from "fastify";
import type { z } from "zod";

import {
  ACTIVE_GUARD_LIMIT,
  CreateGuardRequest,
  GuardIdParams,
  PHONE_PATTERN,
  normalizePhone,
  passwordPolicy,
  type GuardAccount,
} from "../src/admin";
import { BlocNumber } from "../src/blocs";
import { toFastifyPath } from "../src/permissions";
import { routes } from "../src/routes";
import { sendProblem } from "./problem";
import { identifierKey, type MockGuard, type MockState } from "./state";
import { parseBody, reply200 } from "./validate";

const iso = (ms: number) => new Date(ms).toISOString();

function toAccount(state: MockState, guard: MockGuard): GuardAccount {
  const attempts = state.guardAttempts.get(identifierKey(guard.identifier));
  const lockedUntil = attempts?.lockedUntil ?? null;
  const locked = lockedUntil !== null && lockedUntil > state.now();
  return {
    id: guard.id,
    identifier: guard.identifier,
    active: guard.active,
    mustChangePassword: guard.mustChangePassword,
    lock: {
      locked,
      lockedUntil: locked && lockedUntil !== null ? iso(lockedUntil) : null,
      failedCount: locked ? state.config.guardLockoutThreshold : (attempts?.failedCount ?? 0),
    },
    createdAt: iso(guard.createdAt),
    deactivatedAt: guard.deactivatedAt === null ? null : iso(guard.deactivatedAt),
  };
}

const fieldsOf = (error: z.ZodError) =>
  error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));

/** A password that breaks the rule answers PASSWORD_POLICY (not VALIDATION_FAILED), with `fields`. */
function checkPassword(reply: FastifyReply, password: unknown, path: string): boolean {
  const result = passwordPolicy.safeParse(password);
  if (result.success) return true;
  void sendProblem(reply, 400, "PASSWORD_POLICY", {
    fields: result.error.issues.map((issue) => ({ path, message: issue.message })),
  });
  return false;
}

export function registerAdminRoutes(app: FastifyInstance, state: MockState): void {
  const guardFromParams = (params: unknown, reply: FastifyReply): MockGuard | undefined => {
    const parsed = GuardIdParams.safeParse(params);
    const guard = parsed.success ? state.guardById(parsed.data.guardId) : undefined;
    if (!guard) void sendProblem(reply, 404, "GUARD_NOT_FOUND");
    return guard;
  };

  app.post(`/v1${toFastifyPath(routes.changeOwnPassword.path)}`, (request, reply) => {
    const session = request.mockSession!;
    const body = request.body as { currentPassword?: unknown; newPassword?: unknown } | null;
    if (session.role === "guard" && !session.restricted) {
      return sendProblem(reply, 403, "FORBIDDEN_ROLE");
    }
    if (typeof body?.currentPassword !== "string" || typeof body.newPassword !== "string") {
      return sendProblem(reply, 400, "VALIDATION_FAILED");
    }
    if (!checkPassword(reply, body.newPassword, "newPassword")) return reply;
    const guard = session.guardId ? state.guardById(session.guardId) : undefined;
    const current = guard ? guard.password : state.supervisorPassword;
    if (body.currentPassword !== current) {
      return sendProblem(reply, 400, "CURRENT_PASSWORD_WRONG");
    }
    if (body.newPassword === current) return sendProblem(reply, 400, "PASSWORD_UNCHANGED");

    if (guard) {
      guard.password = body.newPassword;
      guard.mustChangePassword = false;
      session.restricted = false;
    } else {
      state.supervisorPassword = body.newPassword;
    }
    // Every other session of the account ends; the current one stays open.
    for (const other of state.sessions.values()) {
      const sameAccount = guard ? other.guardId === guard.id : other.role === "supervisor";
      if (other !== session && sameAccount && other.endedAt === null) {
        state.endSession(other, "password_changed");
      }
    }
    return reply.code(204).send();
  });

  app.get(`/v1${toFastifyPath(routes.listGuards.path)}`, (_request, reply) =>
    reply200(reply, routes.listGuards, {
      activeCount: state.activeGuardCount(),
      activeLimit: ACTIVE_GUARD_LIMIT,
      items: [...state.guards.values()].map((g) => toAccount(state, g)),
    }),
  );

  app.post(`/v1${toFastifyPath(routes.createGuard.path)}`, (request, reply) => {
    const raw = request.body as { initialPassword?: unknown } | null;
    // Identifier problems are VALIDATION_FAILED; a weak initial password is PASSWORD_POLICY.
    const shape = CreateGuardRequest.safeParse({
      ...(raw as object),
      initialPassword: "Valid1234",
    });
    if (!shape.success) {
      return sendProblem(reply, 400, "VALIDATION_FAILED", { fields: fieldsOf(shape.error) });
    }
    if (!checkPassword(reply, raw?.initialPassword, "initialPassword")) return reply;

    const key = identifierKey(shape.data.identifier);
    if (state.guards.has(key)) return sendProblem(reply, 409, "IDENTIFIER_TAKEN");
    if (state.activeGuardCount() >= ACTIVE_GUARD_LIMIT) {
      return sendProblem(reply, 409, "ACTIVE_GUARD_LIMIT");
    }
    const guard: MockGuard = {
      id: globalThis.crypto.randomUUID(),
      identifier: shape.data.identifier,
      password: raw?.initialPassword as string,
      active: true,
      mustChangePassword: true,
      createdAt: state.now(),
      deactivatedAt: null,
    };
    state.guards.set(key, guard);
    return reply200(reply, routes.createGuard, toAccount(state, guard), 201);
  });

  app.put(`/v1${toFastifyPath(routes.resetGuardPassword.path)}`, (request, reply) => {
    const guard = guardFromParams(request.params, reply);
    if (!guard) return reply;
    const body = request.body as { newPassword?: unknown } | null;
    if (typeof body?.newPassword !== "string") return sendProblem(reply, 400, "VALIDATION_FAILED");
    if (!checkPassword(reply, body.newPassword, "newPassword")) return reply;
    guard.password = body.newPassword;
    guard.mustChangePassword = true;
    state.guardAttempts.delete(identifierKey(guard.identifier)); // the lock is cleared
    state.revokeGuard(guard.identifier, "password_changed");
    return reply.code(204).send();
  });

  app.post(`/v1${toFastifyPath(routes.deactivateGuard.path)}`, (request, reply) => {
    const guard = guardFromParams(request.params, reply);
    if (!guard) return reply;
    if (guard.active) {
      guard.active = false;
      guard.deactivatedAt = state.now();
      state.revokeGuard(guard.identifier, "deactivated");
    }
    return reply.code(204).send();
  });

  app.post(`/v1${toFastifyPath(routes.reactivateGuard.path)}`, (request, reply) => {
    const guard = guardFromParams(request.params, reply);
    if (!guard) return reply;
    if (!guard.active) {
      if (state.activeGuardCount() >= ACTIVE_GUARD_LIMIT) {
        return sendProblem(reply, 409, "ACTIVE_GUARD_LIMIT");
      }
      guard.active = true;
      guard.deactivatedAt = null;
    }
    return reply.code(204).send();
  });

  app.post(`/v1${toFastifyPath(routes.unlockGuard.path)}`, (request, reply) => {
    const guard = guardFromParams(request.params, reply);
    if (!guard) return reply;
    state.guardAttempts.delete(identifierKey(guard.identifier));
    return reply.code(204).send();
  });

  app.patch(`/v1${toFastifyPath(routes.updateBloc.path)}`, (request, reply) => {
    const number = BlocNumber.safeParse(Number((request.params as { number?: string }).number));
    if (!number.success) return sendProblem(reply, 404, "NOT_FOUND");
    const body = request.body as { representativePhone?: unknown } | null;
    if (
      typeof body?.representativePhone === "string" &&
      !PHONE_PATTERN.test(normalizePhone(body.representativePhone))
    ) {
      return sendProblem(reply, 400, "PHONE_INVALID");
    }
    const parsed = parseBody(routes.updateBloc.request.json, request, reply);
    if (!parsed) return reply;

    const current = state.representatives.get(number.data) ?? { name: null, phone: null };
    const next = {
      name: parsed.representativeName === undefined ? current.name : parsed.representativeName,
      phone:
        parsed.representativePhone === undefined
          ? current.phone
          : parsed.representativePhone === null
            ? null
            : normalizePhone(parsed.representativePhone),
    };
    state.representatives.set(number.data, next);
    return reply200(reply, routes.updateBloc, {
      number: number.data,
      representativeName: next.name,
      representativePhone: next.phone,
    });
  });
}
