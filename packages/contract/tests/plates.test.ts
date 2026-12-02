/// <reference types="node" />
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { isStandardPlate, normalizePlate } from "../src/plates";

// The cases live in specs/002-vehicle-entry-exit/contracts/plate-cases.md (002:T007, decided
// OPEN-1 to OPEN-10). This test reads that file, so the document stays the single source of truth.
const casesFile = fileURLToPath(
  new URL("../../../specs/002-vehicle-entry-exit/contracts/plate-cases.md", import.meta.url),
);

interface PlateCase {
  id: string;
  raw: string;
  normalized: string;
  standard: boolean | undefined;
}

/** Stands in for an escaped `\|` while a table row is split (a private-use character). */
const ESCAPED_PIPE = "";

/** First `code span` of a table cell, with the markdown escapes used in plate-cases.md undone. */
function codeSpan(cell: string): string | undefined {
  const match = /`([^`]*)`/.exec(cell.replace(/\\\|/g, ESCAPED_PIPE));
  if (!match) return undefined;
  let value = (match[1] ?? "")
    .replaceAll(ESCAPED_PIPE, "|")
    .replace(/\\t/g, "\t")
    .replace(/\\n/g, "\n");
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
  return value;
}

function splitRow(line: string): string[] {
  return line
    .replace(/\\\|/g, ESCAPED_PIPE)
    .split("|")
    .slice(1, -1)
    .map((c) => c.replaceAll(ESCAPED_PIPE, "\\|").trim());
}

function readCases(): PlateCase[] {
  const cases: PlateCase[] = [];
  let header: string[] | undefined;
  for (const line of readFileSync(casesFile, "utf8").split(/\r?\n/)) {
    if (!line.startsWith("|")) {
      header = undefined;
      continue;
    }
    const cells = splitRow(line);
    if (!header) {
      header = cells;
      continue;
    }
    if (cells.every((c) => /^-+$/.test(c))) continue;
    const col = (name: string) => cells[header!.findIndex((h) => h.startsWith(name))] ?? "";
    if (!header.some((h) => h.startsWith("Raw input")) || !header.includes("Normalized")) continue;
    const raw = codeSpan(col("Raw input"));
    const normalized = codeSpan(col("Normalized"));
    // Rows such as "as D3", "—" or prose-only raw inputs carry no single expected value.
    if (raw === undefined || normalized === undefined) continue;
    const std = col("Std");
    cases.push({
      id: cells[0] ?? "?",
      raw,
      normalized,
      standard: std.startsWith("✅") ? true : std.startsWith("❌") ? false : undefined,
    });
  }
  return cases;
}

const cases = readCases();

describe("plate-cases.md", () => {
  it("is parsed and has no undecided rows left", () => {
    expect(cases.length).toBeGreaterThan(50);
    for (const c of cases) {
      expect(c.normalized, `${c.id} still shows two readings`).not.toContain(" / ");
    }
  });
});

describe("normalizePlate", () => {
  it.each(cases.map((c) => [c.id, c] as const))("%s", (_id, c) => {
    expect(normalizePlate(c.raw)).toBe(c.normalized);
    if (c.standard !== undefined) {
      expect(isStandardPlate(normalizePlate(c.raw))).toBe(c.standard);
    }
  });

  it("is idempotent for every case", () => {
    for (const c of cases) {
      const once = normalizePlate(c.raw);
      expect(normalizePlate(once), c.id).toBe(once);
    }
  });

  it("maps equivalent spellings to one vehicle (section F)", () => {
    const sameStandard = [
      "1234567.123.16",
      "1234567-123-16",
      "1234567/123/16",
      "1234567_123_16",
      " 1234567.123.16 ",
      "1234567 123 16",
      "1234567,123,16",
      "1234567·123·16",
    ];
    expect(new Set(sameStandard.map(normalizePlate))).toEqual(new Set(["1234567.123.16"]));
    const sameForeign = ["AB-123-CD", "ab-123-cd", "Ab-123-cD", "AB 123 CD"];
    expect(new Set(sameForeign.map(normalizePlate))).toEqual(new Set(["AB.123.CD"]));
    expect(normalizePlate("1234567.12O.16")).not.toBe(normalizePlate("1234567.120.16"));
  });
});

describe("isStandardPlate", () => {
  it("accepts exactly 7.3.2 digits", () => {
    expect(isStandardPlate("1234567.123.16")).toBe(true);
    expect(isStandardPlate("1234567.123.1")).toBe(false);
    expect(isStandardPlate("AB.123.CD")).toBe(false);
    expect(isStandardPlate("1234567.123.16 ")).toBe(false);
  });
});
