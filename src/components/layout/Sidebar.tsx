import type { PrivilegeState } from "../../summary/privilege";
import type { Section, SectionId } from "../../types";
import { Icon } from "../common/Icon";
import "./Sidebar.css";

interface SidebarProps {
  sections: Section[];
  activeId: SectionId;
  /** Privilégios do app (lidos pelo diagnóstico do sistema). */
  privilege: PrivilegeState;
  /** Há conexão de rede informada pelo Windows. */
  online: boolean;
  version: string;
  onSelect: (id: SectionId) => void;
  onRestartClick: () => void;
  /** Segundos que faltam para o reinício agendado; `null` = nenhum reinício agendado. */
  restartSeconds?: number | null;
}

const PRIVILEGE: Record<PrivilegeState, { tone: string; text: string }> = {
  admin: { tone: "is-ok", text: "Executando como Administrador" },
  user: { tone: "is-warn", text: "Sem privilégios de admin" },
  checking: { tone: "is-idle", text: "Verificando privilégios…" },
  unknown: { tone: "is-idle", text: "Privilégios não verificados" },
};

export function Sidebar({ sections, activeId, privilege, online, version, onSelect, onRestartClick, restartSeconds = null }: SidebarProps) {
  const pending = restartSeconds !== null;
  return (
    <aside className="sidebar">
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
              <span className="sidebar__count" title={`${section.features.length} ferramentas`} aria-label={`${section.features.length} ferramentas`}>
                {section.features.length}
              </span>
              <kbd className="sidebar__key" aria-hidden="true">
                {section.key}
              </kbd>
            </button>
          );
        })}
      </nav>

      <div className="sidebar__footer">
        <ul className="sidebar__status" aria-label="Estado do computador">
          <li className={PRIVILEGE[privilege].tone}>{PRIVILEGE[privilege].text}</li>
          <li className={online ? "is-ok" : "is-warn"}>{online ? "Internet conectada" : "Sem internet"}</li>
          <li className="is-version">Versão {version}</li>
        </ul>

        <button type="button" className={`sidebar__restart${pending ? " is-pending" : ""}`} onClick={onRestartClick} aria-live="polite">
          <Icon name={pending ? "close" : "power"} size={16} />
          {pending ? (restartSeconds > 0 ? `Cancelar reinício (${restartSeconds} s)` : "Reiniciando… (cancelar)") : "Reiniciar PC"}
        </button>
      </div>
    </aside>
  );
}
