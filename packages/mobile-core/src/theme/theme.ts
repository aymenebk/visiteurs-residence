import {
  darkColors,
  fontSizes,
  lightColors,
  MIN_TOUCH_TARGET,
  radii,
  spacing,
  type ColorPalette,
} from "./tokens";

export type ColorScheme = "light" | "dark";

export interface Theme {
  scheme: ColorScheme;
  colors: ColorPalette;
  spacing: typeof spacing;
  fontSizes: typeof fontSizes;
  radii: typeof radii;
  minTouchTarget: number;
}

export function createTheme(scheme: ColorScheme): Theme {
  return {
    scheme,
    colors: scheme === "dark" ? darkColors : lightColors,
    spacing,
    fontSizes,
    radii,
    minTouchTarget: MIN_TOUCH_TARGET,
  };
}

/** Anything other than an explicit "dark" falls back to light (system value may be null). */
export function resolveScheme(system: string | null | undefined): ColorScheme {
  return system === "dark" ? "dark" : "light";
}
