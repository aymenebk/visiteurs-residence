// Opaque keyset cursor for lists ordered newest first: `(timestamp DESC, id DESC)` (003 research D-2).
// Keyset instead of OFFSET so a page never skips or repeats a row when guards add entries meanwhile.
import { sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/** `at` is the column's exact value as UTC text with microseconds (see `timestampText`). */
export interface CursorPosition {
  at: string;
  id: string;
}

/**
 * PostgreSQL keeps microseconds but a JavaScript Date only milliseconds: a cursor built from a Date
 * would skip rows created within the same millisecond. The cursor carries the exact text instead.
 */
export const timestampText = (column: AnyPgColumn): SQL<string> =>
  sql<string>`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export function encodeCursor(position: CursorPosition): string {
  return Buffer.from(JSON.stringify([position.at, position.id])).toString("base64url");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MICROSECOND_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** `undefined` for anything that is not a cursor issued by `encodeCursor`. */
export function decodeCursor(cursor: string): CursorPosition | undefined {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 2) return undefined;
    const [at, id] = parsed as [unknown, unknown];
    if (typeof at !== "string" || !MICROSECOND_ISO.test(at)) return undefined;
    if (typeof id !== "string" || !UUID.test(id)) return undefined;
    return { at, id };
  } catch {
    return undefined;
  }
}

/** Rows strictly after the cursor in `(column DESC, id DESC)` order. */
export const afterCursor = (column: AnyPgColumn, id: AnyPgColumn, cursor: CursorPosition): SQL =>
  sql`(${column}, ${id}) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)`;
