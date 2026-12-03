// Spike 002:T005 — pick the plate out of ML Kit's text result. The final wrapper is 002:T019.
import { isStandardPlate, normalizePlate } from "@visiteurs/contract";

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
 * as several lines), then each block. The first standard plate wins; otherwise the candidate with
 * the most digits (the guard corrects it, FR-003). Null when no digit was read.
 */
export function extractPlateCandidate(result: OcrText): PlateCandidate | null {
  const lines = result.blocks.flatMap((b) => b.lines.map((l) => l.text));
  const raw: string[] = [...lines];
  for (const span of [2, 3]) {
    for (let i = 0; i + span <= lines.length; i++) raw.push(lines.slice(i, i + span).join(" "));
  }
  raw.push(...result.blocks.map((b) => b.text));

  const candidates = raw.map((r) => normalizePlate(r)).filter((p) => p.length > 0);
  const standard = candidates.find((p) => isStandardPlate(p));
  if (standard) return { plate: standard, standard: true };

  let best: string | null = null;
  for (const p of candidates) {
    if (digitCount(p) > 0 && (best === null || digitCount(p) > digitCount(best))) best = p;
  }
  return best === null ? null : { plate: best, standard: false };
}
