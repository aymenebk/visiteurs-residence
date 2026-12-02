// Feature 001 tables — specs/001-auth-rbac/data-model.md. All timestamps are timestamptz (UTC).
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  inet,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const sessionRole = pgEnum("session_role", ["guard", "supervisor"]);
export const sessionEndReason = pgEnum("session_end_reason", [
  "logout",
  "idle_timeout",
  "expired",
  "password_changed",
  "deactivated",
]);
export const auditActorRole = pgEnum("audit_actor_role", ["guard", "supervisor", "anonymous"]);
export const auditOutcome = pgEnum("audit_outcome", ["success", "failure", "denied"]);

export const guards = pgTable(
  "guards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    active: boolean("active").notNull().default(true),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    passwordChangedAt: tstz("password_changed_at").notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "guards_identifier_normalized",
      sql`${t.identifier} = lower(btrim(${t.identifier})) AND length(${t.identifier}) > 0`,
    ),
  ],
);

/** The single Responsable (CDC §2, §5). */
export const supervisor = pgTable(
  "supervisor",
  {
    id: smallint("id").primaryKey(),
    passwordHash: text("password_hash").notNull(),
    passwordChangedAt: tstz("password_changed_at").notNull(),
  },
  (t) => [check("supervisor_single_row", sql`${t.id} = 1`)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: bytea("token_hash").notNull().unique(),
    role: sessionRole("role").notNull(),
    guardId: uuid("guard_id").references(() => guards.id),
    deviceId: text("device_id").notNull(),
    createdAt: tstz("created_at").notNull(),
    lastActivityAt: tstz("last_activity_at").notNull(),
    expiresAt: tstz("expires_at").notNull(),
    endedAt: tstz("ended_at"),
    endReason: sessionEndReason("end_reason"),
  },
  (t) => [
    check("sessions_guard_iff_role", sql`(${t.role} = 'guard') = (${t.guardId} IS NOT NULL)`),
    check("sessions_end_reason_iff_ended", sql`(${t.endedAt} IS NULL) = (${t.endReason} IS NULL)`),
    index("sessions_open_by_guard")
      .on(t.guardId)
      .where(sql`${t.endedAt} IS NULL`),
  ],
);

/** Guard lockout counters (research R-4), keyed by normalized identifier — existing or not. */
export const guardLoginAttempts = pgTable(
  "guard_login_attempts",
  {
    identifierKey: text("identifier_key").primaryKey(),
    failedCount: smallint("failed_count").notNull(),
    lockedUntil: tstz("locked_until"),
    lastFailedAt: tstz("last_failed_at").notNull(),
  },
  (t) => [check("guard_login_attempts_count", sql`${t.failedCount} BETWEEN 0 AND 5`)],
);

/** Responsable throttling (research R-5), keyed by source (client IP + deviceId). */
export const supervisorLoginThrottle = pgTable(
  "supervisor_login_throttle",
  {
    sourceKey: text("source_key").primaryKey(),
    failedCount: integer("failed_count").notNull(),
    nextAllowedAt: tstz("next_allowed_at").notNull(),
  },
  (t) => [check("supervisor_login_throttle_count", sql`${t.failedCount} >= 0`)],
);

/** Append-only audit log (research R-9); UPDATE/DELETE are rejected by a trigger (migration 0001). */
export const auditLog = pgTable("audit_log", {
  id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
  occurredAt: tstz("occurred_at").notNull().defaultNow(),
  actorRole: auditActorRole("actor_role").notNull(),
  actorGuardId: uuid("actor_guard_id").references(() => guards.id),
  attemptedIdentifier: text("attempted_identifier"),
  action: text("action").notNull(),
  outcome: auditOutcome("outcome").notNull(),
  sourceIp: inet("source_ip"),
  deviceId: text("device_id"),
  details: jsonb("details").$type<Record<string, unknown>>(),
});
