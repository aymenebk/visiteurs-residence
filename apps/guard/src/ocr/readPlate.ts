// Plate read from ML Kit's text (002:T019; research D-1, spike sign-off T011 option a, D-9).
// Pure: no native module here, so the benchmark (scripts/ocr-bench.mts) and the tests run in Node.
import { isStandardPlate, normalizePlate } from "@visiteurs/contract";

/** The parts of ML Kit's `TextRecognitionResult` read here. */
export interface OcrText {
  text: string;
  blocks: { text: string; lines: { text: string }[] }[];
}

export interface PlateReading {
  /** Normalized with the contract's `normalizePlate`; shown to the guard, who validates it. */
  plate: string;
  /** The contract's `isStandardPlate` (7.3.2); otherwise the guard confirms a non-standard plate. */
  standard: boolean;
  /**
   * `read`: found as ML Kit read it. `suggested`: letter/digit confusions mapped to digits or digit
   * groups restored (T011): the guard must check it. `partial`: no plate shape found, the text with
   * the most digits, for the guard to correct (FR-003).
   */
  source: "read" | "suggested" | "partial";
}

// The shape looked for in the text: a serial of 5 to 7 digits, as on real plates (spike T005).
// Whether it is *standard* is still the contract's 7.3.2 rule, never this one.
const PLATE_SHAPE = /^[0-9]{5,7}\.[0-9]{3}\.[0-9]{2}$/;
// Bounded by a separator or the edge, never by a letter or a digit.
const PLATE_IN_TEXT = /(?<![0-9A-Z])[0-9]{5,7}\.[0-9]{3}\.[0-9]{2}(?![0-9A-Z])/;

/** Usual ML Kit confusions on an all-digit plate (spike failure patterns). */
const DIGIT_FOR: Record<string, string> = {
  O: "0",
  Q: "0",
  D: "0",
  I: "1",
  L: "1",
  "|": "1",
  "!": "1",
  Z: "2",
  S: "5",
  B: "8",
  G: "6",
  T: "7",
};

function toDigits(plate: string): string {
  return plate.replace(/[OQDIL|!ZSBGT]/g, (c) => DIGIT_FOR[c] ?? c);
}

/** Digit groups run together or a lost separator: `1234567123.16` → `1234567.123.16`. */
function regroup(plate: string): string {
  const m = /^([0-9]{5,7})\.?([0-9]{3})\.?([0-9]{2})$/.exec(plate);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : plate;
}

function findPlate(candidates: string[]): string | null {
  const whole = candidates.find((p) => PLATE_SHAPE.test(p));
  if (whole) return whole;
  for (const p of candidates) {
    const inside = PLATE_IN_TEXT.exec(p);
    if (inside) return inside[0];
  }
  return null;
}

function digitCount(value: string): number {
  return value.replace(/\D/g, "").length;
}

/**
 * Candidates, most specific first: each line, then 2 and 3 consecutive lines joined (a plate read
 * on several lines), then each block; a frame edge read as a trailing `|` or `:` is dropped. A plate
 * shape found as read wins; then one found after mapping confusions and restoring groups; otherwise
 * the candidate with the most digits. Null when no digit was read.
 */
export function readPlate(result: OcrText): PlateReading | null {
  const lines = result.blocks.flatMap((b) => b.lines.map((l) => l.text));
  const raw: string[] = [...lines];
  for (const span of [2, 3]) {
    for (let i = 0; i + span <= lines.length; i++) raw.push(lines.slice(i, i + span).join(" "));
  }
  raw.push(...result.blocks.map((b) => b.text));
  const candidates = raw
    .map((r) => normalizePlate(r.replace(/[\s:|]+$/, "")))
    .filter((p) => p.length > 0);

  const read = findPlate(candidates);
  if (read) return { plate: read, standard: isStandardPlate(read), source: "read" };

  const suggested = findPlate(candidates.map((p) => regroup(toDigits(p))));
  if (suggested) {
    return { plate: suggested, standard: isStandardPlate(suggested), source: "suggested" };
  }

  let best: string | null = null;
  for (const p of candidates) {
    if (digitCount(p) > 0 && (best === null || digitCount(p) > digitCount(best))) best = p;
  }
  return best === null ? null : { plate: best, standard: isStandardPlate(best), source: "partial" };
}
