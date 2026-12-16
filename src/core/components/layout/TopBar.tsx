import { useEffect, useState } from "react";
import type { Feature, Section } from "../../types";
import { ToolSearch } from "./ToolSearch";
import { useTheme } from "../../lib/theme";
import { Icon } from "../common/Icon";
import "./TopBar.css";

interface TopBarProps {
  /** Todos os módulos, para a busca de ferramentas. */
  sections: Section[];
  onPickTool: (section: Section, feature: Feature) => void;
  /** Nome da edição (.exe de um módulo), mostrado ao lado do nome do app; `null` no app completo. */
  edition?: string | null;
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Barra superior: marca à esquerda, busca global no centro, tema e data/hora à direita. */
export function TopBar({ sections, onPickTool, edition = null }: TopBarProps) {
  const now = useClock();
  const [theme, toggleTheme] = useTheme();

  return (
    <header className="topbar">
      <div className="topbar__brand">
        <img className="topbar__logo" src="/logo.png" alt="" width={36} height={36} draggable={false} />
        <div className="topbar__brand-text">
          <span className="topbar__name">
            Toolkit Técnico
            {edition && <span className="topbar__edition">{edition}</span>}
          </span>
          <span className="topbar__tagline">Suporte • Manutenção • Otimização</span>
        </div>
      </div>

      <div className="topbar__search">
        <ToolSearch sections={sections} onPick={onPickTool} />
      </div>

      <div className="topbar__meta">
        <button
          type="button"
          className="topbar__theme"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Mudar para o modo claro" : "Mudar para o modo escuro"}
          title={theme === "dark" ? "Modo claro" : "Modo escuro"}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
        </button>
        <time className="topbar__clock" dateTime={now.toISOString()}>
          <span className="topbar__time">{now.toLocaleTimeString("pt-BR", { hour12: false })}</span>
          <span className="topbar__date">{now.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}</span>
        </time>
      </div>
    </header>
  );
}
