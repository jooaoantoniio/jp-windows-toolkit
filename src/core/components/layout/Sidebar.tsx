import { buildComputer, type InfoView } from "../../summary/computer";
import type { SummarySources } from "../../summary/chips";
import type { PrivilegeState } from "../../summary/privilege";
import type { Section, SectionId } from "../../types";
import { Icon, type IconName } from "../common/Icon";
import "./Sidebar.css";

interface SidebarProps {
  sections: Section[];
  activeId: SectionId;
  /** Privilégios do app (lidos pelo diagnóstico do sistema). */
  privilege: PrivilegeState;
  /** Há conexão de rede informada pelo Windows. */
  online: boolean;
  onSelect: (id: SectionId) => void;
  onRestartClick: () => void;
  /** Segundos que faltam para o reinício agendado; `null` = nenhum reinício agendado. */
  restartSeconds?: number | null;
  /** Leituras do resumo da máquina (as mesmas da faixa de indicadores); sem elas, o painel mostra "Carregando…". */
  machine?: Pick<SummarySources, "snapshot">;
}

const PRIVILEGE: Record<PrivilegeState, { tone: string; text: string }> = {
  admin: { tone: "is-ok", text: "Executando como Administrador" },
  user: { tone: "is-warn", text: "Sem privilégios de admin" },
  checking: { tone: "is-idle", text: "Verificando privilégios…" },
  unknown: { tone: "is-idle", text: "Privilégios não verificados" },
};

const LOADING_MACHINE: Pick<SummarySources, "snapshot"> = { snapshot: { status: "loading" } };

function InfoRow({ icon, label, info }: { icon: IconName; label: string; info: InfoView }) {
  const text = info.state === "ready" ? info.value : info.state === "loading" ? "Carregando…" : "Indisponível";
  const title = info.state === "ready" ? (info.hint ? `${info.value} — ${info.hint}` : info.value) : info.state === "unavailable" ? info.reason : undefined;
  return (
    <div className={`sidebar__pc-row${info.state === "ready" ? "" : " is-muted"}`}>
      <dt>
        <Icon name={icon} size={14} />
        <span className="sr-only">{label}</span>
      </dt>
      <dd title={title}>{text}</dd>
    </div>
  );
}

export function Sidebar({ sections, activeId, privilege, online, onSelect, onRestartClick, restartSeconds = null, machine = LOADING_MACHINE }: SidebarProps) {
  const pending = restartSeconds !== null;
  const pc = buildComputer(machine);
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
              <Icon name={section.icon} size={18} className="sidebar__icon" />
              <span className="sidebar__label">{section.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar__footer">
        <section className="sidebar__pc" aria-labelledby="sidebar-pc-head">
          <h2 id="sidebar-pc-head" className="sidebar__pc-head">
            <Icon name="desktop" size={14} />
            Computador
          </h2>
          <dl className="sidebar__pc-list">
            <InfoRow icon="windows" label="Windows" info={pc.windows} />
            <InfoRow icon="chip" label="Processador" info={pc.cpu} />
            <InfoRow icon="memory" label="Memória RAM" info={pc.ram} />
            <InfoRow icon="disk" label="Disco principal" info={pc.disk} />
          </dl>
          {pc.usage && (
            <div className="sidebar__pc-usage">
              <div
                className={`sidebar__pc-bar tone-${pc.usage.tone}`}
                role="meter"
                aria-label="Uso do disco principal"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pc.usage.percent}
              >
                <span style={{ width: `${pc.usage.percent}%` }} />
              </div>
              <span className="sidebar__pc-usage-text">{pc.usage.text}</span>
            </div>
          )}
        </section>

        <ul className="sidebar__status" aria-label="Estado do computador">
          <li className={PRIVILEGE[privilege].tone}>{PRIVILEGE[privilege].text}</li>
          <li className={online ? "is-ok" : "is-warn"}>{online ? "Internet conectada" : "Sem internet"}</li>
        </ul>

        <button type="button" className={`sidebar__restart${pending ? " is-pending" : ""}`} onClick={onRestartClick} aria-live="polite">
          <Icon name={pending ? "close" : "power"} size={16} />
          {pending ? (restartSeconds > 0 ? `Cancelar reinício (${restartSeconds} s)` : "Reiniciando… (cancelar)") : "Reiniciar PC"}
        </button>
      </div>
    </aside>
  );
}
