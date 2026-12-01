import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { createTheme, resolveScheme, type ColorScheme, type Theme } from "./theme";

const ThemeContext = createContext<Theme>(createTheme("light"));

interface ThemeProviderProps {
  children: ReactNode;
  /** Forces a scheme; by default the system setting is followed. */
  scheme?: ColorScheme;
}

export function ThemeProvider({ children, scheme }: ThemeProviderProps) {
  const system = useColorScheme();
  const resolved = scheme ?? resolveScheme(system);
  const theme = useMemo(() => createTheme(resolved), [resolved]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
