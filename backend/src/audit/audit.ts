// Audit log writer — research R-9, spec 001 FR-015: who, what, when. The table is append-only.
import type { Db } from "../db/client.js";
import { auditLog } from "../db/schema.js";

/** Audit actions of feature 001 (contracts/rbac-and-errors.md). Later features add theirs. */
export type AuditAction =
  | "auth.login"
  | "auth.lockout"
  | "auth.throttled"
  | "auth.logout"
  | "auth.session_end"
  | "access.denied"
  // 002 (data-model.md "Audit"): ids and flags only, never a plate.
  | "visit.entry"
  | "visit.exit"
  | "visit.closed_on_reentry"
  | "visit.exit_without_entry"
  | "vehicle.lookup"
  | "call.started"
  | "item.quarantined"
  // 005 FR-010: an offline item refused at sync, or resent and answered from its first result.
  | "item.refused"
  | "item.replayed"
  // 003: ids and counts only (spec Q3); `photo.viewed` is deliberately not logged.
  | "review.resolved"
  | "deletion.photo"
  | "deletion.visit"
  | "deletion.vehicle_history"
  // 004: ids and field names only, never a password or a phone number.
  | "auth.password_changed"
  | "admin.guard_created"
  | "admin.guard_password_reset"
  | "admin.guard_deactivated"
  | "admin.guard_reactivated"
  | "admin.guard_unlocked"
  | "admin.bloc_contact_updated"
  | "system.supervisor_password_reset"
  // 006: format, row count and which filters were used — the plate fragment as "(présent)" only.
  | "export.requested"
  | "export.completed"
  | "export.failed"
  | "export.downloaded"
  | "export.deleted";

export interface AuditEvent {
  actorRole: "guard" | "supervisor" | "anonymous" | "system";
  /** Required when actorRole is "guard". */
  actorGuardId?: string;
  /** Only for failed guard logins: the identifier that was typed (may not exist). */
  attemptedIdentifier?: string;
  action: AuditAction;
  outcome: "success" | "failure" | "denied";
  sourceIp?: string;
  deviceId?: string;
  /** Ids and reasons only. Secrets and plates are refused (see FORBIDDEN_KEY). */
  details?: Record<string, unknown>;
}

export type AuditRow = typeof auditLog.$inferInsert;

/**
 * Keys that must never reach the audit log: passwords, tokens and auth headers (FR-015), and
 * plates, which are personal data that a deletion must be able to remove (002 research D-5).
 */
const FORBIDDEN_KEY = /password|token|authorization|secret|phone|^plate$/i;

function assertNoSecrets(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoSecrets(item, `${path}[${i}]`));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_KEY.test(key)) {
        throw new Error(`audit details: "${path}.${key}" must not be logged`);
      }
      assertNoSecrets(child, `${path}.${key}`);
    }
  }
}

/** Validates an event and maps it to an `audit_log` row. Throws on a programming error. */
export function buildAuditRow(event: AuditEvent): AuditRow {
  if (event.actorRole === "guard" && !event.actorGuardId) {
    throw new Error("audit event: actorGuardId is required when actorRole is guard");
  }
  if (event.details !== undefined) {
    assertNoSecrets(event.details, "details");
  }
  return {
    actorRole: event.actorRole,
    actorGuardId: event.actorGuardId ?? null,
    attemptedIdentifier: event.attemptedIdentifier ?? null,
    action: event.action,
    outcome: event.outcome,
    sourceIp: event.sourceIp ?? null,
    deviceId: event.deviceId ?? null,
    details: event.details ?? null,
  };
}

/** Appends one event. Pass a transaction as `db` to log atomically with the change it records. */
export async function writeAudit(db: Pick<Db, "insert">, event: AuditEvent): Promise<void> {
  await db.insert(auditLog).values(buildAuditRow(event));
}
