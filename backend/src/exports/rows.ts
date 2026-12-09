// The rows of an export: 003's search builder with the same filters (FR-001, SC-001), in the same
// order as the search screen (newest entry first), read in pages of 1 000 by keyset. The caller
// runs these queries inside one REPEATABLE READ transaction, so every page belongs to one snapshot.
import type { ExportSearch } from "@visiteurs/contract";
import { and, count, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { guards, vehicles, visits } from "../db/schema.js";
import { afterCursor, timestampText, type CursorPosition } from "../http/cursor.js";
import type { Tx } from "../idempotency/idempotency.js";
import { visitConditions } from "../search/filter.js";
import type { ExportRow } from "./format.js";

export const PAGE_ROWS = 1000;

const entryGuard = alias(guards, "entry_guard");
const exitGuard = alias(guards, "exit_guard");

export async function countRows(tx: Tx, search: ExportSearch): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(visits)
    .innerJoin(vehicles, eq(vehicles.id, visits.vehicleId))
    .where(and(...visitConditions(search)));
  return row!.total;
}

/** Every matching visit, page by page. */
export async function* readRows(tx: Tx, search: ExportSearch): AsyncGenerator<ExportRow[]> {
  const filters = visitConditions(search);
  let cursor: CursorPosition | undefined;
  for (;;) {
    const page = await tx
      .select({
        id: visits.id,
        at: timestampText(visits.enteredAt),
        plate: vehicles.plate,
        bloc: visits.bloc,
        apartment: visits.apartment,
        enteredAt: visits.enteredAt,
        exitedAt: visits.exitedAt,
        entryGuard: entryGuard.identifier,
        exitGuard: exitGuard.identifier,
      })
      .from(visits)
      .innerJoin(vehicles, eq(vehicles.id, visits.vehicleId))
      .innerJoin(entryGuard, eq(entryGuard.id, visits.entryGuardId))
      .leftJoin(exitGuard, eq(exitGuard.id, visits.exitGuardId))
      .where(and(...filters, cursor ? afterCursor(visits.enteredAt, visits.id, cursor) : undefined))
      .orderBy(desc(visits.enteredAt), desc(visits.id))
      .limit(PAGE_ROWS);
    if (page.length === 0) return;
    yield page.map((r) => ({
      plate: r.plate,
      bloc: r.bloc,
      apartment: r.apartment,
      enteredAt: r.enteredAt,
      exitedAt: r.exitedAt,
      entryGuard: r.entryGuard,
      exitGuard: r.exitGuard,
    }));
    if (page.length < PAGE_ROWS) return;
    const last = page.at(-1)!;
    cursor = { at: last.at, id: last.id };
  }
}
