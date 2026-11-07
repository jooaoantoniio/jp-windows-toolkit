import { useEffect, useState } from "react";
import type { Feature, Section } from "../../types";
import { ToolSearch } from "./ToolSearch";
import { useTheme } from "../../lib/theme";
import { Icon } from "../common/Icon";
import "./TopBar.css";

interface TopBarProps {
  section: Section;
  feature?: Feature | null;
  /** Todos os módulos, para a busca de ferramentas. */
  sections: Section[];
  onPickTool: (section: Section, feature: Feature) => void;
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function TopBar({ section, feature, sections, onPickTool }: TopBarProps) {
  const now = useClock();
  const [theme, toggleTheme] = useTheme();

  return (
    <header className="topbar">
      <nav className="topbar__path" aria-label="Local atual">
        {feature ? (
          <>
            <span className="topbar__root">{section.label}</span>
            <Icon name="chevronRight" size={14} className="topbar__sep" />
            <span className="topbar__current" aria-current="page">
              {feature.title}
            </span>
          </>
        ) : (
          <span className="topbar__current" aria-current="page">
            {section.label}
          </span>
        )}
      </nav>

      <ToolSearch sections={sections} onPick={onPickTool} />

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
        <time className="topbar__clock">
          {now.toLocaleDateString("pt-BR")} · {now.toLocaleTimeString("pt-BR", { hour12: false })}
        </time>
      </div>
    </header>
  );
}
