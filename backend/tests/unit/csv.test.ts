import { describe, expect, it } from "vitest";

import { csvDocument, csvField, csvLine } from "../../src/exports/csv.js";
import {
  describeFilters,
  exportFileName,
  localDateTime,
  type ExportRow,
} from "../../src/exports/format.js";

// 006:T002 — byte-level checks of the CSV (research D-3, [DECISION 2026-12-01]).
const TZ = "Africa/Algiers"; // UTC+1, no daylight saving time
const producedAt = new Date("2026-12-09T14:05:00Z");

const row = (over: Partial<ExportRow> = {}): ExportRow => ({
  plate: "1234567.123.16",
  bloc: 5,
  apartment: 7,
  enteredAt: new Date("2026-12-09T07:30:00Z"),
  exitedAt: new Date("2026-12-09T09:00:00Z"),
  entryGuard: "g01",
  exitGuard: "g02",
  ...over,
});

const doc = (rows: ExportRow[], filters = "aucun filtre") =>
  csvDocument({ producedAt, filters, timeZone: TZ }, rows);

describe("CSV file", () => {
  it("starts with the UTF-8 BOM and no sep= line", () => {
    const bytes = doc([]);
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.subarray(3, 8).toString("utf8")).toBe('"Expo');
    expect(bytes.toString("utf8")).not.toContain("sep=");
  });

  it("has the date line, the filter line, an empty line and the French column header", () => {
    const lines = doc([], "Bloc 05").toString("utf8").slice(1).split("\r\n");
    expect(lines.slice(0, 4)).toEqual([
      '"Export du";"2026-12-09 15:05"',
      '"Filtres";"Bloc 05"',
      "",
      '"Matricule";"Bloc";"Appartement";"Entrée";"Sortie";"Gardien entrée";"Gardien sortie";"Statut"',
    ]);
  });

  it("ends every line with CRLF, never a bare LF", () => {
    const text = doc([row(), row({ exitedAt: null, exitGuard: null })]).toString("utf8");
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("writes a visit in the residence's time zone, Bloc and Apartment on 2 digits", () => {
    const lines = doc([row()]).toString("utf8").split("\r\n");
    expect(lines[4]).toBe(
      '"1234567.123.16";"05";"07";"2026-12-09 08:30";"2026-12-09 10:00";"g01";"g02";"sorti"',
    );
  });

  it("writes a vehicle still inside as « présent » with empty exit cells", () => {
    const lines = doc([row({ exitedAt: null, exitGuard: null })])
      .toString("utf8")
      .split("\r\n");
    expect(lines[4]).toBe('"1234567.123.16";"05";"07";"2026-12-09 08:30";"";"g01";"";"présent"');
  });

  it("encodes accents and Arabic as UTF-8", () => {
    const bytes = doc([row({ entryGuard: "حارس", exitGuard: "Rémi" })]);
    expect(bytes.includes(Buffer.from("حارس", "utf8"))).toBe(true);
    expect(bytes.includes(Buffer.from("Rémi", "utf8"))).toBe(true);
    expect(bytes.includes(Buffer.from("Entrée", "utf8"))).toBe(true);
  });

  it("holds a file with only the header lines when nothing matched", () => {
    expect(doc([]).toString("utf8").split("\r\n")).toHaveLength(5); // 4 lines + final CRLF
  });
});

describe("csvField", () => {
  it("quotes every field and doubles quotes", () => {
    expect(csvField("abc")).toBe('"abc"');
    expect(csvField("")).toBe('""');
    expect(csvField('a"b')).toBe('"a""b"');
  });

  it("keeps ; and line breaks inside the quotes", () => {
    expect(csvLine(["a;b", "c\r\nd"])).toBe('"a;b";"c\r\nd"\r\n');
  });

  it.each(["=1+1", "+33", "-2", "@SUM(A1)", "\tx", "\rx"])("guards a formula start: %j", (v) => {
    expect(csvField(v)).toBe(`"'${v.replace(/"/g, '""')}"`);
  });

  it("guards after quoting rules too", () => {
    expect(csvField('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
  });

  it("leaves a value with a formula character inside alone", () => {
    expect(csvField("AB-123")).toBe('"AB-123"');
  });
});

describe("describeFilters and names", () => {
  it("says « aucun filtre » for an empty search", () => {
    expect(describeFilters({}, TZ)).toBe("aucun filtre");
  });

  it("describes every filter in French", () => {
    expect(
      describeFilters(
        {
          plateContains: "1234567",
          bloc: 3,
          apartment: 12,
          status: "exited",
          enteredFrom: "2026-12-01T00:00:00Z",
          exitedTo: "2026-12-08T23:00:00Z",
          guardId: "8a1f1d8e-0000-4000-8000-000000000000",
          presentForMoreThanHours: 4,
          flags: ["without_photo", "offline"],
        },
        TZ,
        "g01",
      ),
    ).toBe(
      "plaque contient 1234567 ; Bloc 03 ; Appartement 12 ; sortis ; entrés depuis le 2026-12-01 01:00 ; " +
        "sortis jusqu'au 2026-12-09 00:00 ; gardien g01 ; présents depuis plus de 4 h ; " +
        "signalements : sans photo, hors ligne",
    );
  });

  it("names the file after the production time in the residence's time zone", () => {
    expect(exportFileName("csv", producedAt, TZ)).toBe("passages_2026-12-09_1505.csv");
    expect(exportFileName("pdf", new Date("2026-12-31T23:30:00Z"), TZ)).toBe(
      "passages_2027-01-01_0030.pdf",
    );
  });

  it("formats midnight as 00, not 24", () => {
    expect(localDateTime(new Date("2026-12-09T23:00:00Z"), TZ)).toBe("2026-12-10 00:00");
  });
});
