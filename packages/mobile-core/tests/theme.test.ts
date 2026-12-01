import { createTheme, MIN_TOUCH_TARGET, resolveScheme } from "../src/theme";

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const [r = 0, g = 0, b = 0] = channels;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

describe("theme", () => {
  it("guarantees touch targets of at least 48 dp", () => {
    expect(MIN_TOUCH_TARGET).toBeGreaterThanOrEqual(48);
    expect(createTheme("light").minTouchTarget).toBe(MIN_TOUCH_TARGET);
  });

  it("falls back to light unless the system says dark", () => {
    expect(resolveScheme("dark")).toBe("dark");
    expect(resolveScheme("light")).toBe("light");
    expect(resolveScheme(null)).toBe("light");
    expect(resolveScheme(undefined)).toBe("light");
  });

  it.each(["light", "dark"] as const)("keeps WCAG AA contrast in %s mode", (scheme) => {
    const { colors } = createTheme(scheme);
    expect(contrast(colors.text, colors.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.text, colors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.onPrimary, colors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.onDanger, colors.danger)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.text, colors.dangerSurface)).toBeGreaterThanOrEqual(4.5);
  });
});
