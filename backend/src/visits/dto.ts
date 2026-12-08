// Builds the contract's `Visit` objects (visits + vehicle plate + entry/exit guards).
import type { PhotoLinks, VisitWithPhotos } from "@visiteurs/contract";
import { asc, eq, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { guards, vehicles, visits } from "../db/schema.js";
import type { Tx } from "../idempotency/idempotency.js";
import type { Db } from "../db/client.js";

export type Queryable = Db | Tx;

const entryGuard = alias(guards, "entry_guard");
const exitGuard = alias(guards, "exit_guard");

/**
 * Without `photoLinks` the result is the guard-facing `Visit`. The supervisor's endpoints pass an
 * issuer, which adds signed links to every photo that still exists and `photoDeleted` where the
 * Responsable removed one (003). Guards never get links.
 */
export async function loadVisits(
  db: Queryable,
  options: {
    where: SQL;
    orderBy: SQL;
    limit?: number;
    photoLinks?: (photoId: string) => PhotoLinks;
  },
): Promise<VisitWithPhotos[]> {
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

  const withPhoto = (photoId: string | null, deleted: boolean) => {
    const links = options.photoLinks;
    if (!links) return {};
    return {
      ...(photoId !== null && { photo: links(photoId) }),
      ...(deleted && { photoDeleted: true }),
    };
  };

  return rows.map(({ visit: v, ...row }) => {
    const entry: VisitWithPhotos["entry"] = {
      at: v.enteredAt.toISOString(),
      guard: { id: v.entryGuardId, identifier: row.entryGuardIdentifier },
      offline: v.entryOffline,
      withoutPhoto: v.entryWithoutPhoto,
      hasPhoto: v.entryPhotoId !== null,
      ...withPhoto(v.entryPhotoId, v.entryPhotoDeleted),
    };
    const exit: VisitWithPhotos["exit"] =
      v.exitedAt && v.exitGuardId
        ? {
            at: v.exitedAt.toISOString(),
            guard: { id: v.exitGuardId, identifier: row.exitGuardIdentifier ?? "" },
            offline: v.exitOffline ?? false,
            withoutPhoto: v.exitWithoutPhoto ?? false,
            hasPhoto: v.exitPhotoId !== null,
            ...withPhoto(v.exitPhotoId, v.exitPhotoDeleted),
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

export async function loadVisit(db: Queryable, id: string): Promise<VisitWithPhotos> {
  const [visit] = await loadVisits(db, {
    where: eq(visits.id, id),
    orderBy: asc(visits.enteredAt),
  });
  if (!visit) throw new Error(`visit ${id} not found`);
  return visit;
}
