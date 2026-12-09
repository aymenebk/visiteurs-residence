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
  uniqueIndex,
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
export const auditActorRole = pgEnum("audit_actor_role", [
  "guard",
  "supervisor",
  "anonymous",
  /** The server itself: the admin CLI (004 research D-4). */
  "system",
]);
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
    /** 004: set when `active` becomes false, cleared on reactivation. */
    deactivatedAt: tstz("deactivated_at"),
  },
  (t) => [
    check(
      "guards_identifier_normalized",
      sql`${t.identifier} = lower(btrim(${t.identifier})) AND length(${t.identifier}) > 0`,
    ),
    // 004 research D-7: 1–32 letters, digits, `.`, `_`, `-`, stored lower-case.
    check("guards_identifier_format", sql`${t.identifier} ~ '^[a-z0-9._-]{1,32}$'`),
    check("guards_deactivated_at_iff_inactive", sql`${t.active} = (${t.deactivatedAt} IS NULL)`),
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
    /** 004 research D-2: true for a guard who must change the password; only /auth/password etc. work. */
    restricted: boolean("restricted").notNull().default(false),
  },
  (t) => [
    check("sessions_guard_iff_role", sql`(${t.role} = 'guard') = (${t.guardId} IS NOT NULL)`),
    check("sessions_end_reason_iff_ended", sql`(${t.endedAt} IS NULL) = (${t.endReason} IS NULL)`),
    index("sessions_open_by_guard")
      .on(t.guardId)
      .where(sql`${t.endedAt} IS NULL`),
    // 005 attribution check (research D-5): sessions of a guard on a device, recent first.
    index("sessions_device_guard_created").on(t.deviceId, t.guardId, t.createdAt),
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

// ── Feature 002 — specs/002-vehicle-entry-exit/data-model.md ────────────────────────────────────
// No plate is stored outside vehicles.plate (research 002 D-5).

/** Blocs 01–11: reference data inserted by migration 0003; contacts are edited in feature 004. */
export const blocs = pgTable(
  "blocs",
  {
    number: smallint("number").primaryKey(),
    representativeName: text("representative_name"),
    representativePhone: text("representative_phone"),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("blocs_number_range", sql`${t.number} BETWEEN 1 AND 11`),
    // 004 research D-5: normalized phone (no spaces, dots or dashes), no country assumption.
    check(
      "blocs_phone_format",
      sql`${t.representativePhone} IS NULL OR ${t.representativePhone} ~ '^\\+?[0-9]{8,15}$'`,
    ),
    check(
      "blocs_name_length",
      sql`${t.representativeName} IS NULL OR length(${t.representativeName}) <= 80`,
    ),
  ],
);

export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Normalized with normalizePlate (research 002 D-9). */
    plate: text("plate").notNull().unique(),
    plateNonstandard: boolean("plate_nonstandard").notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  // 003: partial-plate search (`plateContains`); the pg_trgm extension is created in migration 0004.
  (t) => [index("vehicles_plate_trgm").using("gin", sql`${t.plate} gin_trgm_ops`)],
);

/** Photo metadata; the file itself lives in the PhotoStore under the same id. */
export const photos = pgTable(
  "photos",
  {
    id: uuid("id").primaryKey(),
    bytes: integer("bytes").notNull(),
    sha256: bytea("sha256").notNull(),
    width: smallint("width"),
    height: smallint("height"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [check("photos_max_2mb", sql`${t.bytes} > 0 AND ${t.bytes} <= 2097152`)],
);

export const visits = pgTable(
  "visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id),
    bloc: smallint("bloc")
      .notNull()
      .references(() => blocs.number),
    apartment: smallint("apartment").notNull(),
    entryGuardId: uuid("entry_guard_id")
      .notNull()
      .references(() => guards.id),
    /** Official time: server time online, capture time offline. */
    enteredAt: tstz("entered_at").notNull(),
    entryCapturedAt: tstz("entry_captured_at").notNull(),
    entrySentAt: tstz("entry_sent_at").notNull(),
    entryOffline: boolean("entry_offline").notNull(),
    entryPhotoId: uuid("entry_photo_id").references(() => photos.id),
    entryWithoutPhoto: boolean("entry_without_photo").notNull(),
    /** 003: photo deleted by the Responsable (history shows « photo supprimée », not « sans photo »). */
    entryPhotoDeleted: boolean("entry_photo_deleted").notNull().default(false),
    exitGuardId: uuid("exit_guard_id").references(() => guards.id),
    exitedAt: tstz("exited_at"),
    exitCapturedAt: tstz("exit_captured_at"),
    exitSentAt: tstz("exit_sent_at"),
    exitOffline: boolean("exit_offline"),
    exitPhotoId: uuid("exit_photo_id").references(() => photos.id),
    exitWithoutPhoto: boolean("exit_without_photo"),
    exitPhotoDeleted: boolean("exit_photo_deleted").notNull().default(false),
    closedOnReentry: boolean("closed_on_reentry").notNull().default(false),
  },
  (t) => [
    check("visits_apartment_range", sql`${t.apartment} BETWEEN 1 AND 42`),
    // 003 data-model: a missing photo is either « sans photo » or « supprimée », never both.
    check(
      "visits_entry_photo_flags",
      sql`(${t.entryPhotoId} IS NULL) = (${t.entryWithoutPhoto} OR ${t.entryPhotoDeleted})
        AND NOT (${t.entryWithoutPhoto} AND ${t.entryPhotoDeleted})`,
    ),
    check(
      "visits_exit_photo_flags",
      sql`(NOT ${t.exitPhotoDeleted} OR ${t.exitedAt} IS NOT NULL)
        AND NOT (COALESCE(${t.exitWithoutPhoto}, false) AND ${t.exitPhotoDeleted})`,
    ),
    check("visits_exit_after_entry", sql`${t.exitedAt} IS NULL OR ${t.exitedAt} >= ${t.enteredAt}`),
    check(
      "visits_exit_fields_together",
      sql`(${t.exitedAt} IS NULL) = (${t.exitGuardId} IS NULL)
        AND (${t.exitedAt} IS NULL) = (${t.exitCapturedAt} IS NULL)
        AND (${t.exitedAt} IS NULL) = (${t.exitSentAt} IS NULL)
        AND (${t.exitedAt} IS NULL) = (${t.exitOffline} IS NULL)
        AND (${t.exitedAt} IS NULL) = (${t.exitWithoutPhoto} IS NULL)`,
    ),
    check(
      "visits_exit_photo_only_when_exited",
      sql`${t.exitPhotoId} IS NULL OR ${t.exitedAt} IS NOT NULL`,
    ),
    // One open visit per vehicle, even under concurrent entries (spec 002 SC-005).
    uniqueIndex("visits_one_open_per_vehicle")
      .on(t.vehicleId)
      .where(sql`${t.exitedAt} IS NULL`),
    // 003: history ordering / keyset cursor and the search filters.
    index("visits_entered_at_id_desc").on(
      t.enteredAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index("visits_exited_at").on(t.exitedAt),
    index("visits_bloc_apartment").on(t.bloc, t.apartment),
    index("visits_entry_guard_id").on(t.entryGuardId),
    index("visits_exit_guard_id").on(t.exitGuardId),
  ],
);

/** « Sortie sans entrée » (spec 002 Q2): opens and closes no visit; flagged for the Responsable. */
export const exitWithoutEntryEvents = pgTable("exit_without_entry_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  vehicleId: uuid("vehicle_id")
    .notNull()
    .references(() => vehicles.id),
  guardId: uuid("guard_id")
    .notNull()
    .references(() => guards.id),
  occurredAt: tstz("occurred_at").notNull(),
  capturedAt: tstz("captured_at").notNull(),
  sentAt: tstz("sent_at").notNull(),
  offline: boolean("offline").notNull(),
  photoId: uuid("photo_id").references(() => photos.id),
});

export const calls = pgTable(
  "calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id),
    guardId: uuid("guard_id")
      .notNull()
      .references(() => guards.id),
    bloc: smallint("bloc")
      .notNull()
      .references(() => blocs.number),
    occurredAt: tstz("occurred_at").notNull(),
    capturedAt: tstz("captured_at").notNull(),
    sentAt: tstz("sent_at").notNull(),
    offline: boolean("offline").notNull(),
    reason: text("reason"),
  },
  (t) => [check("calls_reason_length", sql`${t.reason} IS NULL OR length(${t.reason}) <= 200`)],
);

/** Research 002 D-6: one row per idempotency key, written in the same transaction as the change. */
export const idempotencyRecords = pgTable(
  "idempotency_records",
  {
    key: uuid("key").primaryKey(),
    guardId: uuid("guard_id").notNull(),
    route: text("route").notNull(),
    requestHash: bytea("request_hash").notNull(),
    status: smallint("status").notNull(),
    response: jsonb("response").notNull(),
    /** 003: visit or event created, so a deletion can remove the records holding its plate. */
    resourceId: uuid("resource_id"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("idempotency_records_created_at").on(t.createdAt)],
);

export const quarantineKind = pgEnum("quarantine_kind", ["entry", "exit"]);

/** Offline items that broke a rule (202 Quarantined), kept for the Responsable (005). */
export const quarantinedItems = pgTable("quarantined_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  idempotencyKey: uuid("idempotency_key").notNull().unique(),
  kind: quarantineKind("kind").notNull(),
  payload: jsonb("payload").notNull(),
  photoId: uuid("photo_id").references(() => photos.id),
  reason: text("reason").notNull(),
  madeByGuardId: uuid("made_by_guard_id").references(() => guards.id),
  submittedByGuardId: uuid("submitted_by_guard_id").references(() => guards.id),
  createdAt: tstz("created_at").notNull().defaultNow(),
  resolvedAt: tstz("resolved_at"),
  resolvedBy: text("resolved_by"),
});

// ── Feature 003 — specs/003-monitoring-search-history/data-model.md ─────────────────────────────
// `monitoring_version` (sequence), its triggers and the review_items triggers are plain SQL in
// migration 0004: drizzle cannot express them.

export const reviewItemType = pgEnum("review_item_type", [
  "visit_without_photo",
  "exit_without_entry",
  "nonstandard_plate",
  "closed_on_reentry",
  "offline_clock_drift",
  "sync_quarantined",
]);

/** « À vérifier » list (research 003 D-5), filled by triggers on 002's tables. */
export const reviewItems = pgTable(
  "review_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: reviewItemType("type").notNull(),
    visitId: uuid("visit_id").references(() => visits.id, { onDelete: "cascade" }),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => exitWithoutEntryEvents.id, { onDelete: "cascade" }),
    quarantineId: uuid("quarantine_id").references(() => quarantinedItems.id, {
      onDelete: "cascade",
    }),
    createdAt: tstz("created_at").notNull().defaultNow(),
    resolvedAt: tstz("resolved_at"),
    resolvedNote: text("resolved_note"),
  },
  (t) => [
    // Exactly the reference matching the type is set.
    check(
      "review_items_reference_matches_type",
      sql`num_nonnulls(${t.visitId}, ${t.vehicleId}, ${t.eventId}, ${t.quarantineId}) = 1 AND CASE ${t.type}
        WHEN 'visit_without_photo' THEN ${t.visitId} IS NOT NULL
        WHEN 'closed_on_reentry' THEN ${t.visitId} IS NOT NULL
        WHEN 'offline_clock_drift' THEN num_nonnulls(${t.visitId}, ${t.eventId}, ${t.quarantineId}) = 1
        WHEN 'exit_without_entry' THEN ${t.eventId} IS NOT NULL
        WHEN 'nonstandard_plate' THEN ${t.vehicleId} IS NOT NULL
        WHEN 'sync_quarantined' THEN ${t.quarantineId} IS NOT NULL
      END`,
    ),
    check(
      "review_items_note_length",
      sql`${t.resolvedNote} IS NULL OR length(${t.resolvedNote}) <= 500`,
    ),
    index("review_items_open")
      .on(t.createdAt.desc().nullsFirst())
      .where(sql`${t.resolvedAt} IS NULL`),
  ],
);

/** Files to remove after a deletion commits (research 003 D-4); drained by the outbox worker. */
export const fileDeletionOutbox = pgTable("file_deletion_outbox", {
  /** File name in the PhotoStore (original and thumbnail); no FK, the photos row is already gone. */
  photoId: uuid("photo_id").primaryKey(),
  enqueuedAt: tstz("enqueued_at").notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
});

// ── Feature 006 — specs/006-reports-exports/data-model.md ────────────────────────────────────────

export const exportFormat = pgEnum("export_format", ["csv", "pdf"]);
export const exportStatus = pgEnum("export_status", [
  "queued",
  "running",
  "done",
  "failed",
  "cancelled",
]);

/** Export jobs (research 006 D-2). The id is also the file name; row and file go after 1 hour. */
export const exportJobs = pgTable(
  "export_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    format: exportFormat("format").notNull(),
    /** 003 VisitSearch without cursor/limit; holds the plate fragment, deleted with the job. */
    filters: jsonb("filters").notNull(),
    status: exportStatus("status").notNull().default("queued"),
    totalRows: integer("total_rows"),
    doneRows: integer("done_rows").notNull().default(0),
    bytes: bigint("bytes", { mode: "number" }),
    error: text("error"),
    /** `passages_AAAA-MM-JJ_HHMM.csv`, set when the file is written. */
    fileName: text("file_name"),
    requestedBy: text("requested_by").notNull().default("supervisor"),
    createdAt: tstz("created_at").notNull().defaultNow(),
    startedAt: tstz("started_at"),
    finishedAt: tstz("finished_at"),
    /** finished_at + 1 hour: the purge removes the row and the file after it (FR-011). */
    expiresAt: tstz("expires_at"),
  },
  (t) => [
    check("export_jobs_done_rows", sql`${t.doneRows} >= 0`),
    index("export_jobs_queue")
      .on(t.createdAt)
      .where(sql`${t.status} IN ('queued', 'running')`),
    index("export_jobs_expiry")
      .on(t.expiresAt)
      .where(sql`${t.expiresAt} IS NOT NULL`),
  ],
);
