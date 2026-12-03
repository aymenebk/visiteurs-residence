// Builds the contract's `Visit` objects (visits + vehicle plate + entry/exit guards).
import type { Movement, Visit } from "@visiteurs/contract";
import { asc, eq, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { guards, vehicles, visits } from "../db/schema.js";
import type { Tx } from "../idempotency/idempotency.js";
import type { Db } from "../db/client.js";

export type Queryable = Db | Tx;

const entryGuard = alias(guards, "entry_guard");
const exitGuard = alias(guards, "exit_guard");

export async function loadVisits(
  db: Queryable,
  options: { where: SQL; orderBy: SQL; limit?: number },
): Promise<Visit[]> {
  const query = db
    .select({
      visit: visits,
      plate: vehicles.plate,
      plateNonstandard: vehicles.plateNonstandard,
      entryGuardIdentifier: entryGuard.identifier,
      exitGuardIdentifier: exitGuard.identifier,
    })
    .from(visits)
    .innerJoin(vehicles, eq(vehicles.id, visits.vehicleId))
    .innerJoin(entryGuard, eq(entryGuard.id, visits.entryGuardId))
    .leftJoin(exitGuard, eq(exitGuard.id, visits.exitGuardId))
    .where(options.where)
    .orderBy(options.orderBy);
  const rows = await (options.limit ? query.limit(options.limit) : query);

  return rows.map(({ visit: v, ...row }) => {
    const entry: Movement = {
      at: v.enteredAt.toISOString(),
      guard: { id: v.entryGuardId, identifier: row.entryGuardIdentifier },
      offline: v.entryOffline,
      withoutPhoto: v.entryWithoutPhoto,
      hasPhoto: v.entryPhotoId !== null,
    };
    const exit: Movement | null =
      v.exitedAt && v.exitGuardId
        ? {
            at: v.exitedAt.toISOString(),
            guard: { id: v.exitGuardId, identifier: row.exitGuardIdentifier ?? "" },
            offline: v.exitOffline ?? false,
            withoutPhoto: v.exitWithoutPhoto ?? false,
            hasPhoto: v.exitPhotoId !== null,
          }
        : null;
    return {
      id: v.id,
      vehicleId: v.vehicleId,
      plate: row.plate,
      plateNonStandard: row.plateNonstandard,
      bloc: v.bloc,
      apartment: v.apartment,
      entry,
      exit,
      closedOnReentry: v.closedOnReentry,
    };
  });
}

export async function loadVisit(db: Queryable, id: string): Promise<Visit> {
  const [visit] = await loadVisits(db, {
    where: eq(visits.id, id),
    orderBy: asc(visits.enteredAt),
  });
  if (!visit) throw new Error(`visit ${id} not found`);
  return visit;
}
