// Attribution of an offline item to the guard who made it (005 research D-5, FR-014,
// [DECISION 2026-12-01]): that guard must be active and have had an online session on the same
// device within OFFLINE_ATTRIBUTION_DAYS. Otherwise the item is quarantined, never attributed to
// another guard.
import { and, eq, gte, sql } from "drizzle-orm";

import { guards, sessions } from "../db/schema.js";
import type { Tx } from "../idempotency/idempotency.js";
import { RuleViolation } from "../visits/errors.js";

export interface AttributionCheck {
  /** madeByGuardId of the item. */
  authorId: string;
  /** Guard of the session that sends the item. */
  submittedById: string;
  /** Device of the session that sends the item. */
  deviceId: string;
  days: number;
}

/**
 * Throws RuleViolation ATTRIBUTION_REJECTED (unknown author, or no recent session on this device)
 * or GUARD_INACTIVE. An unknown author is marked so the quarantined item keeps madeBy = null.
 */
export async function checkAttribution(tx: Tx, check: AttributionCheck): Promise<void> {
  // The sending session is itself an online session of its guard on this device.
  if (check.authorId === check.submittedById) return;

  const [author] = await tx
    .select({ active: guards.active })
    .from(guards)
    .where(eq(guards.id, check.authorId));
  if (!author) throw new RuleViolation("ATTRIBUTION_REJECTED", undefined, false);
  if (!author.active) throw new RuleViolation("GUARD_INACTIVE");

  const [recent] = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.deviceId, check.deviceId),
        eq(sessions.guardId, check.authorId),
        gte(sessions.createdAt, sql`now() - make_interval(days => ${check.days})`),
      ),
    )
    .limit(1);
  if (!recent) throw new RuleViolation("ATTRIBUTION_REJECTED");
}
