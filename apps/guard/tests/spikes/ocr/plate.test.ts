import { extractPlateCandidate, type OcrText } from "../../../spikes/ocr/plate";

function ocr(...blocks: string[][]): OcrText {
  return {
    text: blocks.map((lines) => lines.join("\n")).join("\n"),
    blocks: blocks.map((lines) => ({
      text: lines.join("\n"),
      lines: lines.map((text) => ({ text })),
    })),
  };
}

describe("extractPlateCandidate", () => {
  it("returns a standard plate read on one line", () => {
    expect(extractPlateCandidate(ocr(["1234567 123 16"]))).toEqual({
      plate: "1234567.123.16",
      standard: true,
    });
  });

  it("ignores other text around the plate", () => {
    expect(extractPlateCandidate(ocr(["GARAGE AMINE"], ["DZ", "7654321-456-16"]))).toEqual({
      plate: "7654321.456.16",
      standard: true,
    });
  });

  it("joins a plate split over consecutive lines", () => {
    expect(extractPlateCandidate(ocr(["1234567", "123", "16"]))).toEqual({
      plate: "1234567.123.16",
      standard: true,
    });
  });

  it("falls back to the most digits when nothing is standard (guard corrects it)", () => {
    expect(extractPlateCandidate(ocr(["AB"], ["12345 67"]))).toEqual({
      plate: "12345.67",
      standard: false,
    });
  });

  it("does not fix letter/digit confusions (normalizePlate rule 6)", () => {
    expect(extractPlateCandidate(ocr(["I234567 123 16"]))?.standard).toBe(false);
  });

  it("accepts a serial number of 5 to 7 digits (spike rule)", () => {
    expect(extractPlateCandidate(ocr(["00229 109 31"]))).toEqual({
      plate: "00229.109.31",
      standard: true,
    });
    expect(extractPlateCandidate(ocr(["123456-123-16"]))?.standard).toBe(true);
    expect(extractPlateCandidate(ocr(["1234 123 16"]))?.standard).toBe(false);
    expect(extractPlateCandidate(ocr(["12345678 123 16"]))?.standard).toBe(false);
  });

  it("finds the plate inside a line with other text", () => {
    expect(extractPlateCandidate(ocr(["2W0 00229 109 31"]))).toEqual({
      plate: "00229.109.31",
      standard: true,
    });
  });

  it("returns null when no digit was read", () => {
    expect(extractPlateCandidate(ocr(["STOP"]))).toBeNull();
    expect(extractPlateCandidate(ocr())).toBeNull();
  });
});
