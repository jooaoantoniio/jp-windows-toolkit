import { useEffect, useState } from "react";
import type { Feature, Section } from "../../types";
import { Icon } from "../common/Icon";
import "./TopBar.css";

interface TopBarProps {
  section: Section;
  feature?: Feature | null;
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function TopBar({ section, feature }: TopBarProps) {
  const now = useClock();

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

      <div className="topbar__meta">
        <span className="topbar__hint">
          Atalhos <kbd>A</kbd>
          <kbd>B</kbd>
          <kbd>C</kbd>
          <kbd>D</kbd>
        </span>
        <time className="topbar__clock">
          {now.toLocaleDateString("pt-BR")} · {now.toLocaleTimeString("pt-BR", { hour12: false })}
        </time>
      </div>
    </header>
  );
}
