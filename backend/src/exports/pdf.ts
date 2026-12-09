// PDF of an export with the Typst CLI (research 006 D-1): the rows go to a JSON file beside a copy
// of the versioned template in a private work folder, then `typst compile` writes the PDF. Only the
// bundled fonts are used (Noto Sans, Noto Naskh Arabic), so the output does not depend on the host.
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { COLUMNS, localDateTime, rowCells, type ExportRow } from "./format.js";

const run = promisify(execFile);

const TEMPLATES = fileURLToPath(new URL("./templates/", import.meta.url));
const TEMPLATE = join(TEMPLATES, "visits.typ");
const FONTS = join(TEMPLATES, "fonts");

export interface PdfHeading {
  producedAt: Date;
  /** describeFilters() output. */
  filters: string;
  timeZone: string;
}

export interface PdfRenderer {
  /** Writes the PDF of `rows` to `outPath`. */
  render(heading: PdfHeading, rows: readonly ExportRow[], outPath: string): Promise<void>;
}

export class TypstPdfRenderer implements PdfRenderer {
  constructor(
    /** Path or name of the typst binary (TYPST_BIN). */
    private readonly binary = "typst",
    private readonly timeoutMs = 10 * 60_000,
  ) {}

  async render(heading: PdfHeading, rows: readonly ExportRow[], outPath: string): Promise<void> {
    const work = await mkdtemp(join(tmpdir(), "export-pdf-"));
    try {
      await copyFile(TEMPLATE, join(work, "visits.typ"));
      await writeFile(
        join(work, "data.json"),
        JSON.stringify({
          producedAt: localDateTime(heading.producedAt, heading.timeZone),
          filters: heading.filters,
          columns: COLUMNS,
          rows: rows.map((row) => rowCells(row, heading.timeZone)),
        }),
      );
      await run(
        this.binary,
        [
          "compile",
          // Explicit: the output is a temporary name typst cannot infer the format from.
          "--format",
          "pdf",
          "--root",
          work,
          "--font-path",
          FONTS,
          "--ignore-system-fonts",
          // Tags (accessibility structure) cost a structure element per table cell: 119 MB for
          // 75 000 rows with them, a fraction without (measured 2026-12-09).
          "--no-pdf-tags",
          join(work, "visits.typ"),
          outPath,
        ],
        { timeout: this.timeoutMs, maxBuffer: 1024 * 1024 },
      );
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }
}
