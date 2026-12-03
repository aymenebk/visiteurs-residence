import { computeResize, PHOTO_MAX_SIDE } from "../../src/capture/compress";

describe("computeResize", () => {
  it("brings the longest side down to 1600 px, keeping the ratio (landscape)", () => {
    expect(computeResize({ width: 4000, height: 3000 })).toEqual({ width: 1600, height: 1200 });
  });

  it("does the same for portrait photos", () => {
    expect(computeResize({ width: 3000, height: 4000 })).toEqual({ width: 1200, height: 1600 });
  });

  it("never upscales", () => {
    expect(computeResize({ width: 1600, height: 900 })).toBeNull();
    expect(computeResize({ width: 800, height: 600 })).toBeNull();
  });

  it("uses the plan's 1600 px limit by default", () => {
    expect(PHOTO_MAX_SIDE).toBe(1600);
  });
});
