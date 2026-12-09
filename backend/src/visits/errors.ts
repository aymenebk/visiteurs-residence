// Rule violations of contracts/rules-and-errors.md. Online they become the matching problem+json;
// for an offline item (capturedOffline = true) they become a 202 Quarantined answer instead.
export type RuleCode =
  | "VEHICLE_NOT_FOUND"
  | "VISIT_ALREADY_OPEN"
  | "NO_OPEN_VISIT"
  | "PLATE_NONSTANDARD_UNCONFIRMED"
  | "ATTRIBUTION_REJECTED"
  | "GUARD_INACTIVE"
  | "EXIT_BEFORE_ENTRY";

const STATUS: Record<RuleCode, number> = {
  VEHICLE_NOT_FOUND: 404,
  VISIT_ALREADY_OPEN: 409,
  NO_OPEN_VISIT: 404,
  PLATE_NONSTANDARD_UNCONFIRMED: 422,
  ATTRIBUTION_REJECTED: 422,
  // Offline only (005): online, madeByGuardId must be the session guard, refused before this.
  GUARD_INACTIVE: 422,
  EXIT_BEFORE_ENTRY: 422,
};

export class RuleViolation extends Error {
  readonly status: number;

  constructor(
    readonly code: RuleCode,
    /** For VISIT_ALREADY_OPEN: the open visit, returned as `openVisit` (online only). */
    readonly openVisitId?: string,
    /** For ATTRIBUTION_REJECTED: false when madeByGuardId names no guard (madeBy stays null). */
    readonly authorKnown = true,
  ) {
    super(code);
    this.name = "RuleViolation";
    this.status = STATUS[code];
  }
}

/** A request field refused after looking at the database (e.g. an unknown vehicleId). */
export class FieldError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(message);
    this.name = "FieldError";
  }
}
