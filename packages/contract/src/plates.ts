// Plate normalization — spec 002 FR-004 and Clarifications, research D-9, decisions OPEN-1 to
// OPEN-10 in specs/002-vehicle-entry-exit/contracts/plate-cases.md (whose tables are the tests).
// Used by the guard app (before lookup), the supervisor app (search input) and the backend.

/** Raw `plate` limit, checked before normalization (OPEN-9). */
export const PLATE_MAX_LENGTH = 32;

/** `XXXXXXX.XXX.XX`, every X a digit (CDC §10, [DECISION] 2026-12-01). */
export const STANDARD_PLATE_PATTERN = /^[0-9]{7}\.[0-9]{3}\.[0-9]{2}$/;

/** Group separators: all become `.` (OPEN-4). `·` is U+00B7. */
const SEPARATOR = /[-_/,·.]/;

function isSeparator(char: string | undefined): boolean {
  return char !== undefined && SEPARATOR.test(char);
}

/**
 * Tidies separators, dots and case. Never turns letters into digits (OPEN-3): the app may suggest
 * a correction, and the guard decides. Idempotent: normalizePlate(normalizePlate(x)) === normalizePlate(x).
 */
export function normalizePlate(raw: string): string {
  // 1. Upper case; trim whitespace at both ends.
  let plate = raw.toUpperCase().trim();

  // 2. Whitespace between two non-separator characters → `.`; next to a separator → removed (OPEN-1).
  plate = plate.replace(/\s+/g, (run: string, offset: number, all: string) => {
    const before = all[offset - 1];
    const after = all[offset + run.length];
    return isSeparator(before) || isSeparator(after) ? "" : ".";
  });

  // 3. Every separator → `.` (OPEN-4).
  plate = plate.replace(/[-_/,·]/g, ".");

  // 4. Runs of dots → one dot; no dot at either end (OPEN-2).
  plate = plate.replace(/\.{2,}/g, ".").replace(/^\.+|\.+$/g, "");

  // 5. Digits only, grouped 12, 7+5 or 10+2 → insert the missing dot(s) (OPEN-5).
  if (/^[0-9.]+$/.test(plate)) {
    const digits = plate.replace(/\./g, "");
    const lengths = plate.split(".").map((group) => group.length);
    const key = lengths.join("+");
    if (key === "12" || key === "7+5" || key === "10+2") {
      plate = `${digits.slice(0, 7)}.${digits.slice(7, 10)}.${digits.slice(10)}`;
    }
  }

  // 6. Anything else (letters, Arabic, `|`…) is kept as typed (OPEN-3, OPEN-7).
  return plate;
}

/** True when an already normalized plate is standard; otherwise explicit confirmation is required. */
export function isStandardPlate(normalized: string): boolean {
  return STANDARD_PLATE_PATTERN.test(normalized);
}
