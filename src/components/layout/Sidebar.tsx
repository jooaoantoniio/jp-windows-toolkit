import type { RuntimeKind, Section, SectionId } from "../../types";
import { Icon } from "../common/Icon";
import "./Sidebar.css";

interface SidebarProps {
  sections: Section[];
  activeId: SectionId;
  runtime: RuntimeKind;
  version: string;
  onSelect: (id: SectionId) => void;
  onRestartClick: () => void;
  /** Segundos que faltam para o reinício agendado; `null` = nenhum reinício agendado. */
  restartSeconds?: number | null;
}

export function Sidebar({ sections, activeId, runtime, version, onSelect, onRestartClick, restartSeconds = null }: SidebarProps) {
  const pending = restartSeconds !== null;
  return (
    <aside className="sidebar">
      <div className="sidebar__brand">
        <div className="sidebar__logo" aria-hidden="true">
          <Icon name="terminal" size={18} />
        </div>
        <div className="sidebar__brand-text">
          <div className="sidebar__title">JP Windows</div>
          <div className="sidebar__subtitle">Toolkit</div>
        </div>
      </div>

      <nav className="sidebar__nav" aria-label="Módulos">
        <div className="sidebar__nav-label">Módulos</div>
        {sections.map((section) => {
          const active = section.id === activeId;
          return (
            <button
              key={section.id}
              type="button"
              className={`sidebar__item${active ? " is-active" : ""}`}
              aria-current={active ? "page" : undefined}
              aria-keyshortcuts={section.key}
              onClick={() => onSelect(section.id)}
            >
              <Icon name={section.icon} size={16} className="sidebar__icon" />
              <span className="sidebar__label">{section.label}</span>
              <kbd className="sidebar__key" aria-hidden="true">
                {section.key}
              </kbd>
            </button>
          );
        })}
      </nav>

      <div className="sidebar__footer">
        <dl className="sidebar__status">
          <div>
            <dt>Ambiente</dt>
            <dd className={runtime === "tauri" ? "is-ok" : "is-warn"}>
              {runtime === "tauri" ? "Desktop" : "Navegador"}
            </dd>
          </div>
          <div>
            <dt>Versão</dt>
            <dd>{version}</dd>
          </div>
        </dl>

        <button type="button" className={`sidebar__restart${pending ? " is-pending" : ""}`} onClick={onRestartClick} aria-live="polite">
          <Icon name={pending ? "close" : "power"} size={16} />
          {pending ? (restartSeconds > 0 ? `Cancelar reinício (${restartSeconds} s)` : "Reiniciando… (cancelar)") : "Reiniciar PC"}
        </button>
      </div>
    </aside>
  );
}
