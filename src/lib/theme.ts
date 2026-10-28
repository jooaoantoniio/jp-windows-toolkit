/** Tema claro/escuro: guardado no navegador do app e aplicado como data-theme no <html>. */
import { useCallback, useState } from "react";

export type Theme = "light" | "dark";

const KEY = "jp-theme";

export function readTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"));
  const toggle = useCallback(() => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    applyTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // sem armazenamento: o tema vale só até fechar o app
    }
    setTheme(next);
  }, [theme]);
  return [theme, toggle];
}
