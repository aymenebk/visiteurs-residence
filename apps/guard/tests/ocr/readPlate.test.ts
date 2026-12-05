import { readPlate, type OcrText } from "../../src/ocr/readPlate";

function ocr(...blocks: string[][]): OcrText {
  return {
    text: blocks.map((lines) => lines.join("\n")).join("\n"),
    blocks: blocks.map((lines) => ({
      text: lines.join("\n"),
      lines: lines.map((text) => ({ text })),
    })),
  };
}

describe("readPlate", () => {
  it("returns a standard plate as read", () => {
    expect(readPlate(ocr(["1234567 123 16"]))).toEqual({
      plate: "1234567.123.16",
      standard: true,
      source: "read",
    });
  });

  it("ignores other text around the plate", () => {
    expect(readPlate(ocr(["GARAGE AMINE"], ["DZ", "7654321-456-16"]))?.plate).toBe(
      "7654321.456.16",
    );
  });

  it("joins a plate read over several lines", () => {
    expect(readPlate(ocr(["1234567", "123", "16"]))?.plate).toBe("1234567.123.16");
  });

  it("reads a 5 or 6 digit serial, non-standard for the contract", () => {
    expect(readPlate(ocr(["01234 567 89"]))).toEqual({
      plate: "01234.567.89",
      standard: false,
      source: "read",
    });
    expect(readPlate(ocr(["123456.789.01"]))?.plate).toBe("123456.789.01");
  });

  it("suggests digits for letters ML Kit confused", () => {
    expect(readPlate(ocr(["O12345.6S8.I9"]))).toEqual({
      plate: "012345.658.19",
      standard: false,
      source: "suggested",
    });
    expect(readPlate(ocr(["I234567 I23 I6"]))).toEqual({
      plate: "1234567.123.16",
      standard: true,
      source: "suggested",
    });
  });

  it("restores a lost separator and drops a frame edge", () => {
    // 7+5 is regrouped by normalizePlate itself; a 6-digit serial is regrouped here.
    expect(readPlate(ocr(["123456.78901|"]))).toEqual({
      plate: "123456.789.01",
      standard: false,
      source: "suggested",
    });
  });

  it("prefers a plate read as is over a suggestion", () => {
    expect(readPlate(ocr(["SOS 12"], ["1234567.123.16"]))?.source).toBe("read");
  });

  it("falls back to the text with the most digits", () => {
    expect(readPlate(ocr(["DZ"], ["12345 67"]))).toEqual({
      plate: "12345.67",
      standard: false,
      source: "partial",
    });
  });

  it("returns null when no digit was read", () => {
    expect(readPlate(ocr(["DZ", "ALGERIE"]))).toBeNull();
    expect(readPlate(ocr())).toBeNull();
  });
});
