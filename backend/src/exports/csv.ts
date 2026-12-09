// CSV that opens correctly in Excel with French regional settings — research 006 D-3,
// [DECISION 2026-12-01]: UTF-8 with a BOM, `;`, no `sep=` line (Excel would then ignore the BOM),
// CRLF, every field quoted with `"` doubled, formula guard. Lines 1–2 give the production date
// and the filters (FR-008), then an empty line, then the column header.
import { COLUMNS, localDateTime, rowCells, type ExportRow } from "./format.js";

/** EF BB BF once encoded: written as an escape so no invisible character sits in the source. */
export const BOM = "﻿";

const CRLF = "\r\n";

/** A value starting with = + - @ tab or CR is prefixed with `'` (spreadsheet formula injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvField(value: string): string {
  const guarded = FORMULA_START.test(value) ? `'${value}` : value;
  return `"${guarded.replace(/"/g, '""')}"`;
}

export function csvLine(fields: readonly string[]): string {
  return fields.map(csvField).join(";") + CRLF;
}

export interface CsvHeading {
  producedAt: Date;
  /** describeFilters() output. */
  filters: string;
  timeZone: string;
}

/** BOM, `Export du`, `Filtres`, empty line, column header. */
export function csvStart(heading: CsvHeading): string {
  return (
    BOM +
    csvLine(["Export du", localDateTime(heading.producedAt, heading.timeZone)]) +
    csvLine(["Filtres", heading.filters]) +
    CRLF +
    csvLine(COLUMNS)
  );
}

export function csvRow(row: ExportRow, timeZone: string): string {
  return csvLine(rowCells(row, timeZone));
}

/** A whole file in memory (tests, small exports); the worker streams csvStart + csvRow instead. */
export function csvDocument(heading: CsvHeading, rows: Iterable<ExportRow>): Buffer {
  let text = csvStart(heading);
  for (const row of rows) text += csvRow(row, heading.timeZone);
  return Buffer.from(text, "utf8");
}
