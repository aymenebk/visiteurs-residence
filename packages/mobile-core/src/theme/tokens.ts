/** Minimum touch target in dp (constitution VII, FR-019). */
export const MIN_TOUCH_TARGET = 48;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const fontSizes = { body: 18, label: 16, title: 24, button: 20 } as const;

export const radii = { md: 12 } as const;

export interface ColorPalette {
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  border: string;
  danger: string;
  onDanger: string;
  dangerSurface: string;
}

/** High contrast for outdoor use by day (CDC §7). */
export const lightColors: ColorPalette = {
  background: "#FFFFFF",
  surface: "#F2F4F7",
  text: "#101828",
  textMuted: "#475467",
  primary: "#1D4ED8",
  onPrimary: "#FFFFFF",
  border: "#667085",
  danger: "#B42318",
  onDanger: "#FFFFFF",
  dangerSurface: "#FEE4E2",
};

/** Dark mode for night use (CDC §7). */
export const darkColors: ColorPalette = {
  background: "#0B0F19",
  surface: "#1B2233",
  text: "#F9FAFB",
  textMuted: "#B6BDCB",
  primary: "#7AA2FF",
  onPrimary: "#0B0F19",
  border: "#98A2B3",
  danger: "#FDA29B",
  onDanger: "#0B0F19",
  dangerSurface: "#55160C",
};
