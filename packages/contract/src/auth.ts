// Feature 001 — specs/001-auth-rbac/contracts/auth.openapi.yaml.
import { z } from "zod";

import { DateTime, openEnum, Uuid } from "./common";

export const ROLES = ["guard", "supervisor"] as const;
export type Role = (typeof ROLES)[number];

/** Random UUID created by the app at first launch, kept in secure storage. */
export const DeviceId = Uuid;

export const GuardLoginRequest = z.strictObject({
  identifier: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
  deviceId: DeviceId,
});
export type GuardLoginRequest = z.infer<typeof GuardLoginRequest>;

export const SupervisorLoginRequest = z.strictObject({
  password: z.string().min(1).max(256),
  deviceId: DeviceId,
});
export type SupervisorLoginRequest = z.infer<typeof SupervisorLoginRequest>;

export const GuardRef = z.object({
  id: Uuid,
  identifier: z.string(),
});
export type GuardRef = z.infer<typeof GuardRef>;

export const SessionInfo = z.object({
  role: openEnum(ROLES, "Role of the signed-in user."),
  /** Present iff role = guard. */
  guard: GuardRef.nullable(),
  expiresAt: DateTime,
  /** Supervisor only (default 900 s); null for guards. */
  idleTimeoutSeconds: z.int().min(1).nullable(),
  /** Always false until feature 004 (first-login change). */
  mustChangePassword: z.boolean(),
});
export type SessionInfo = z.infer<typeof SessionInfo>;

export const LoginResponse = SessionInfo.extend({
  /** Opaque bearer token. Never logged. */
  token: z.string().min(1),
});
export type LoginResponse = z.infer<typeof LoginResponse>;
