// Spike 002:T005 — one record per photo, summaries and exports. Values only come from the phone.
import { normalizePlate } from "@visiteurs/contract";

export type Condition = "day" | "night";
export type OcrSource = "compressed" | "original";

export interface Attempt {
  id: string;
  /** ISO time of the shot. */
  at: string;
  condition: Condition;
  torch: boolean;
  ocrSource: OcrSource;
  /** Plate typed by the tester from the real plate (ground truth). */
  expected: string;
  /** Full text returned by ML Kit. */
  ocrText: string;
  /** Normalized candidate shown to the guard, or null if nothing was read. */
  candidate: string | null;
  /** Candidate equals the normalized expected plate: read without correction (SC-003). */
  correct: boolean;
  captureMs: number;
  compressMs: number;
  ocrMs: number;
  /** Shutter press → plate shown (SC-002, ≤ 2 s p95). */
  totalMs: number;
  photoWidth: number;
  photoHeight: number;
  photoBytes: number | null;
  error: string | null;
}

export function isCorrect(expected: string, candidate: string | null): boolean {
  const truth = normalizePlate(expected);
  return candidate !== null && truth.length > 0 && candidate === truth;
}

/** Nearest-rank percentile; null for an empty list. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

export interface Summary {
  attempts: number;
  correct: number;
  /** correct / attempts, 0–1; null when there is no attempt. */
  readRate: number | null;
  ocrMedianMs: number | null;
  ocrP95Ms: number | null;
  totalMedianMs: number | null;
  totalP95Ms: number | null;
}

export function summarize(attempts: Attempt[]): Summary {
  const ok = attempts.filter((a) => a.error === null);
  const correct = ok.filter((a) => a.correct).length;
  const ocr = ok.map((a) => a.ocrMs);
  const total = ok.map((a) => a.totalMs);
  return {
    attempts: attempts.length,
    correct,
    readRate: attempts.length === 0 ? null : correct / attempts.length,
    ocrMedianMs: percentile(ocr, 50),
    ocrP95Ms: percentile(ocr, 95),
    totalMedianMs: percentile(total, 50),
    totalP95Ms: percentile(total, 95),
  };
}

export interface SummaryRow extends Summary {
  condition: Condition;
  torch: boolean;
  ocrSource: OcrSource;
}

/** One row per (condition, torch, OCR source) actually tested, in a stable order. */
export function summarizeByGroup(attempts: Attempt[]): SummaryRow[] {
  const groups = new Map<string, Attempt[]>();
  for (const a of attempts) {
    const key = `${a.condition}|${a.torch ? 1 : 0}|${a.ocrSource}`;
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return [...groups.keys()].sort().map((key) => {
    const group = groups.get(key) ?? [];
    const first = group[0] as Attempt;
    return {
      condition: first.condition,
      torch: first.torch,
      ocrSource: first.ocrSource,
      ...summarize(group),
    };
  });
}

const CSV_COLUMNS: (keyof Attempt)[] = [
  "id",
  "at",
  "condition",
  "torch",
  "ocrSource",
  "expected",
  "candidate",
  "correct",
  "captureMs",
  "compressMs",
  "ocrMs",
  "totalMs",
  "photoWidth",
  "photoHeight",
  "photoBytes",
  "error",
  "ocrText",
];

function csvCell(value: Attempt[keyof Attempt]): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(attempts: Attempt[]): string {
  const rows = attempts.map((a) => CSV_COLUMNS.map((c) => csvCell(a[c])).join(","));
  return [CSV_COLUMNS.join(","), ...rows].join("\n");
}

export interface DeviceInfo {
  brand: string | null;
  model: string | null;
  androidRelease: string | null;
  apiLevel: number | string;
}

export function toJson(device: DeviceInfo, attempts: Attempt[]): string {
  return JSON.stringify(
    {
      spike: "002:T005 OCR",
      exportedAt: new Date().toISOString(),
      device,
      summary: summarizeByGroup(attempts),
      attempts,
    },
    null,
    2,
  );
}
