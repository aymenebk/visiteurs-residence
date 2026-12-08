// Visit search filters → SQL conditions (003 research D-2). One builder for the search endpoint and,
// later, 006's exports, so both always agree on what a filter means. Callers join `vehicles`.
import { normalizePlate, type VisitSearch } from "@visiteurs/contract";
import { and, eq, gte, ilike, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";

import { vehicles, visits } from "../db/schema.js";

export type SearchFlag = NonNullable<VisitSearch["flags"]>[number];

/** A filter the server refuses (SEARCH_INVALID) rather than answering with nothing. */
export interface FilterProblem {
  path: string;
  message: string;
}

/** `to` before `from` is a mistake, not an empty result. */
export function checkRanges(search: VisitSearch): FilterProblem[] {
  const problems: FilterProblem[] = [];
  const check = (from: string | undefined, to: string | undefined, path: string) => {
    if (from && to && Date.parse(to) < Date.parse(from)) {
      problems.push({ path, message: "Must not be before the start of the period" });
    }
  };
  check(search.enteredFrom, search.enteredTo, "enteredTo");
  check(search.exitedFrom, search.exitedTo, "exitedTo");
  return problems;
}

/** Characters that mean something to LIKE must match literally (`%`, `_`, `\`). */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Each flag narrows the result: `flags` are combined with AND, like every other filter. */
const FLAG_CONDITIONS: Record<SearchFlag, SQL> = {
  without_photo: sql`(${visits.entryWithoutPhoto} OR COALESCE(${visits.exitWithoutPhoto}, false))`,
  nonstandard_plate: sql`${vehicles.plateNonstandard}`,
  closed_on_reentry: sql`${visits.closedOnReentry}`,
  offline: sql`(${visits.entryOffline} OR COALESCE(${visits.exitOffline}, false))`,
};

/** Conditions for every filter present in the search (cursor and limit are not filters). */
export function visitConditions(search: VisitSearch): SQL[] {
  const conditions: (SQL | undefined)[] = [
    search.enteredFrom ? gte(visits.enteredAt, new Date(search.enteredFrom)) : undefined,
    search.enteredTo ? lte(visits.enteredAt, new Date(search.enteredTo)) : undefined,
    search.exitedFrom ? gte(visits.exitedAt, new Date(search.exitedFrom)) : undefined,
    search.exitedTo ? lte(visits.exitedAt, new Date(search.exitedTo)) : undefined,
    search.plateContains
      ? ilike(vehicles.plate, `%${escapeLike(normalizePlate(search.plateContains))}%`)
      : undefined,
    search.bloc !== undefined ? eq(visits.bloc, search.bloc) : undefined,
    search.apartment !== undefined ? eq(visits.apartment, search.apartment) : undefined,
    search.guardId
      ? or(eq(visits.entryGuardId, search.guardId), eq(visits.exitGuardId, search.guardId))
      : undefined,
    search.status === "present" ? isNull(visits.exitedAt) : undefined,
    search.status === "exited" ? isNotNull(visits.exitedAt) : undefined,
    // Present for more than N hours: still inside, and entered more than N hours ago.
    search.presentForMoreThanHours !== undefined
      ? and(
          isNull(visits.exitedAt),
          sql`${visits.enteredAt} < now() - make_interval(hours => ${search.presentForMoreThanHours})`,
        )
      : undefined,
    ...(search.flags ?? []).map((flag) => FLAG_CONDITIONS[flag]),
  ];
  return conditions.filter((c): c is SQL => c !== undefined);
}
