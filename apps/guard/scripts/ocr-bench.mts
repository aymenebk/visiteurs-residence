/* global process, console -- Node.js script */
// OCR benchmark (002:T019, SC-003 as read at the spike sign-off T011): replays `readPlate` on
// ML Kit texts saved on a phone, and counts the plates accepted without typing.
//
//   npm run ocr:bench -w @visiteurs/guard -- <attempts.json>
//
// <attempts.json>: the spike screen's export (`spike-ocr-attempts.json`), or any array of
// { expected, ocrText, condition?, torch? }. Real plates: keep the file out of the repository.
import { readFileSync } from "node:fs";

import { normalizePlate } from "@visiteurs/contract";

import { readPlate, type OcrText } from "../src/ocr/readPlate";

interface Attempt {
  expected: string;
  ocrText: string;
  condition?: string;
  torch?: boolean;
}

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run ocr:bench -w @visiteurs/guard -- <attempts.json>");
  process.exit(2);
}
const attempts = JSON.parse(readFileSync(file, "utf8")) as Attempt[];

/** ML Kit's `text` only: one block per line is enough for `readPlate` (lines and joins). */
function asOcr(text: string): OcrText {
  const lines = text.split("\n").filter((l) => l.trim() !== "");
  return { text, blocks: lines.map((l) => ({ text: l, lines: [{ text: l }] })) };
}

const groups = new Map<string, Attempt[]>();
for (const a of attempts) {
  const key = `${a.condition ?? "all"}${a.torch === undefined ? "" : a.torch ? " + torch" : ""}`;
  groups.set(key, [...(groups.get(key) ?? []), a]);
}
groups.set("total", attempts);

const pct = (n: number, d: number) => (d === 0 ? "—" : `${Math.round((100 * n) / d)} %`);
console.log("set              attempts  read as is  accepted (read or suggested)");
let accepted = 0;
for (const [name, set] of groups) {
  let read = 0;
  let ok = 0;
  for (const a of set) {
    const r = readPlate(asOcr(a.ocrText));
    const right = r !== null && r.plate === normalizePlate(a.expected);
    if (right && r.source === "read") read++;
    if (right && r.source !== "partial") ok++;
  }
  if (name === "total") accepted = ok;
  console.log(
    `${name.padEnd(16)} ${String(set.length).padStart(8)}  ${pct(read, set.length).padStart(10)}  ${pct(ok, set.length).padStart(10)}`,
  );
}
// SC-003 target, 80 %: exit code 1 below it, for the CI job (T026).
process.exit(attempts.length > 0 && accepted / attempts.length >= 0.8 ? 0 : 1);
