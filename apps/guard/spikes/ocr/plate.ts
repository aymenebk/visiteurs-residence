// Spike 002:T005 — pick the plate out of ML Kit's text result. The final wrapper is 002:T019.
import { normalizePlate } from "@visiteurs/contract";

/**
 * Spike only: a plate is "standard" here when its first group (the serial number) has 5 to 7
 * digits, as on real Algerian plates (`00229.109.31`, `1234567.123.16`). The contract's
 * `isStandardPlate` still requires exactly 7 (spec 002, CDC §10); the spike measures the wider rule.
 */
export const SPIKE_PLATE_PATTERN = /^[0-9]{5,7}\.[0-9]{3}\.[0-9]{2}$/;
// Bounded by a separator or the edge, never by a letter: `I234567.123.16` stays a confusion for the
// guard to correct (normalizePlate rule 6), not a 6-digit plate.
const SPIKE_PLATE_IN_TEXT = /(?<![0-9A-Z])[0-9]{5,7}\.[0-9]{3}\.[0-9]{2}(?![0-9A-Z])/;

export function isSpikePlate(normalized: string): boolean {
  return SPIKE_PLATE_PATTERN.test(normalized);
}

/** The parts of ML Kit's `TextRecognitionResult` this spike reads. */
export interface OcrText {
  text: string;
  blocks: { text: string; lines: { text: string }[] }[];
}

export interface PlateCandidate {
  /** Normalized with the contract's `normalizePlate`. */
  plate: string;
  standard: boolean;
}

function digitCount(value: string): number {
  return value.replace(/\D/g, "").length;
}

/**
 * Candidates, most specific first: each line, then 2 and 3 consecutive lines joined (a plate read
 * as several lines), then each block. The first standard plate wins; then a standard plate found
 * inside a candidate with other text around it (a sticker or the frame read on the same line);
 * otherwise the candidate with the most digits (the guard corrects it, FR-003). Null when no digit
 * was read.
 */
export function extractPlateCandidate(result: OcrText): PlateCandidate | null {
  const lines = result.blocks.flatMap((b) => b.lines.map((l) => l.text));
  const raw: string[] = [...lines];
  for (const span of [2, 3]) {
    for (let i = 0; i + span <= lines.length; i++) raw.push(lines.slice(i, i + span).join(" "));
  }
  raw.push(...result.blocks.map((b) => b.text));

  const candidates = raw.map((r) => normalizePlate(r)).filter((p) => p.length > 0);
  const standard = candidates.find((p) => isSpikePlate(p));
  if (standard) return { plate: standard, standard: true };
  for (const p of candidates) {
    const inside = SPIKE_PLATE_IN_TEXT.exec(p);
    if (inside) return { plate: inside[0], standard: true };
  }

  let best: string | null = null;
  for (const p of candidates) {
    if (digitCount(p) > 0 && (best === null || digitCount(p) > digitCount(best))) best = p;
  }
  return best === null ? null : { plate: best, standard: false };
}
