/**
 * Tema claro/escuro: guardado no navegador do app e aplicado como data-theme no <html>.
 * Padrão: escuro (Dark Professional). O claro vale só quando o usuário o escolheu no botão da barra superior.
 */
import { useCallback, useState } from "react";

export type Theme = "light" | "dark";

const KEY = "jp-theme";

export function readTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (typeof document !== "undefined" && document.documentElement.dataset.theme === "light" ? "light" : "dark"));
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
