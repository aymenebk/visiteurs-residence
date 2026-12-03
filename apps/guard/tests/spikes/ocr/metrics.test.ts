import {
  isCorrect,
  percentile,
  summarize,
  summarizeByGroup,
  toCsv,
  type Attempt,
} from "../../../spikes/ocr/metrics";

function attempt(over: Partial<Attempt> = {}): Attempt {
  return {
    id: "a",
    at: "2026-12-02T10:00:00.000Z",
    condition: "day",
    torch: false,
    ocrSource: "compressed",
    expected: "1234567.123.16",
    ocrText: "1234567 123 16",
    candidate: "1234567.123.16",
    correct: true,
    captureMs: 100,
    compressMs: 100,
    ocrMs: 100,
    totalMs: 300,
    photoWidth: 1600,
    photoHeight: 1200,
    photoBytes: 300000,
    error: null,
    ...over,
  };
}

describe("isCorrect", () => {
  it("compares with the normalized expected plate", () => {
    expect(isCorrect("1234567 123 16", "1234567.123.16")).toBe(true);
    expect(isCorrect("1234567.123.16", "1234567.123.18")).toBe(false);
    expect(isCorrect("1234567.123.16", null)).toBe(false);
    expect(isCorrect("", "")).toBe(false);
  });
});

describe("percentile (nearest rank)", () => {
  it("gives median and p95", () => {
    const values = Array.from({ length: 20 }, (_, i) => i + 1); // 1..20
    expect(percentile(values, 50)).toBe(10);
    expect(percentile(values, 95)).toBe(19);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 50)).toBeNull();
  });
});

describe("summarize", () => {
  it("counts failed OCR attempts as not read and leaves them out of timings", () => {
    const s = summarize([
      attempt({ ocrMs: 200, totalMs: 400 }),
      attempt({ correct: false, candidate: null, ocrMs: 300, totalMs: 500 }),
      attempt({ correct: false, error: "boom", ocrMs: 9999, totalMs: 9999 }),
    ]);
    expect(s.attempts).toBe(3);
    expect(s.correct).toBe(1);
    expect(s.readRate).toBeCloseTo(1 / 3);
    expect(s.ocrP95Ms).toBe(300);
  });

  it("returns nulls when empty, never invented values", () => {
    expect(summarize([])).toMatchObject({ attempts: 0, readRate: null, totalP95Ms: null });
  });
});

describe("summarizeByGroup", () => {
  it("makes one row per condition, torch and OCR source tested", () => {
    const rows = summarizeByGroup([
      attempt(),
      attempt({ condition: "night", torch: true }),
      attempt({ condition: "night", torch: true, correct: false }),
    ]);
    expect(rows.map((r) => [r.condition, r.torch, r.attempts])).toEqual([
      ["day", false, 1],
      ["night", true, 2],
    ]);
  });
});

describe("toCsv", () => {
  it("writes a header and escapes OCR text with commas, quotes and newlines", () => {
    const csv = toCsv([attempt({ ocrText: 'DZ, "16"\n1234567' })]);
    const [header, row] = csv.split("\n");
    expect(header?.startsWith("id,at,condition")).toBe(true);
    expect(row).toContain('"DZ, ""16""');
  });
});
