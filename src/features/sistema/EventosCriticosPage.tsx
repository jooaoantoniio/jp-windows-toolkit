import { Fragment, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { readEvents } from "../../eventlog/api";
import { TOPIC_LABEL } from "../../eventlog/known";
import type { EventChannel, EventLevel, PeriodDays } from "../../eventlog/types";
import {
  buildEventsReport,
  CHANNEL_LABEL,
  emptyHint,
  eventsFileName,
  filterEvents,
  formatTime,
  groupEvents,
  LEVEL_META,
  loadEvents,
  PERIODS,
  summarize,
  type EventGroup,
  type EventReadState,
} from "../../eventlog/view";
import { useSessionState } from "../../lib/sessionState";
import { useLog } from "../../logging/LogProvider";
import { copyReport, saveReport } from "../../system/reportApi";
import "../formatacao/formatacao.css";
import "./sistema.css";

const LEVELS: EventLevel[] = [1, 2, 3];
const CHANNELS: { id: EventChannel | "todos"; label: string }[] = [
  { id: "todos", label: "Todos os logs" },
  { id: "System", label: CHANNEL_LABEL.System },
  { id: "Application", label: CHANNEL_LABEL.Application },
];
const MAX_OCCURRENCES_SHOWN = 8;

export function EventosCriticosPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  // A última leitura e os filtros ficam na sessão; nada é lido automaticamente ao abrir a tela.
  const [read, setRead] = useSessionState<EventReadState>("b6.read", { status: "never" });
  const [days, setDays] = useSessionState<PeriodDays>("b6.days", 7);
  const [warnings, setWarnings] = useSessionState("b6.warnings", false);
  const [levelList, setLevelList] = useSessionState<EventLevel[]>("b6.levels", [1, 2]);
  const [channel, setChannel] = useSessionState<EventChannel | "todos">("b6.channel", "todos");
  const [query, setQuery] = useSessionState("b6.query", "");
  const [hideNoise, setHideNoise] = useSessionState("b6.noise", false);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const seq = useRef(0);

  const refresh = async (d: PeriodDays = days, w: boolean = warnings) => {
    const id = ++seq.current;
    setLoading(true);
    try {
      const state = await loadEvents(readEvents, d, w, logger, prefix);
      if (id !== seq.current) return; // uma leitura mais nova foi iniciada
      setRead(state);
      setOpen(null);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  };

  const changePeriod = (d: PeriodDays) => {
    setDays(d);
    if (desktop) void refresh(d, warnings);
  };

  const changeWarnings = (w: boolean) => {
    setWarnings(w);
    if (w && !levelList.includes(3)) setLevelList([...levelList, 3]);
    if (!w) setLevelList(levelList.filter((l) => l !== 3));
    if (desktop) void refresh(days, w);
  };

  const toggleLevel = (l: EventLevel) => setLevelList(levelList.includes(l) ? levelList.filter((x) => x !== l) : [...levelList, l]);

  const report = read.status === "ok" ? read.report : null;
  const levels = useMemo(() => new Set(levelList), [levelList]);
  const summary = useMemo(() => (report ? summarize(report.events) : null), [report]);
  const visible = useMemo(() => (report ? filterEvents(report.events, { levels, channel, query, hideNoise }) : []), [report, levels, channel, query, hideNoise]);
  const groups = useMemo(() => groupEvents(visible), [visible]);

  const textOf = () => (report ? buildEventsReport(report, visible) : "");

  const copy = async () => {
    const r = await copyReport(textOf());
    if (r.ok) logger.success(`${prefix} Resumo dos eventos copiado para a área de transferência.`, { operation: feature.id });
    else logger.error(`${prefix} ${r.message}`, { operation: feature.id });
  };

  const save = async () => {
    if (!report) return;
    setSaving(true);
    const r = await saveReport(textOf(), eventsFileName(report));
    setSaving(false);
    if (r.status === "saved") logger.success(`${prefix} Resumo dos eventos salvo em: ${r.path}`, { operation: feature.id });
    else if (r.status === "cancelled") logger.info(`${prefix} Salvamento cancelado.`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} Não foi possível salvar o resumo: ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  return (
    <div className="stack">
      <Notice variant="safe" title="Somente leitura.">
        Lê os logs Sistema e Aplicativo do Visualizador de Eventos (eventos Críticos e de Erro; Avisos se você marcar).
        Nada é apagado, exportado ou limpo, o log de Segurança nunca é lido e não é preciso ser administrador. Nomes de
        usuário em caminhos das mensagens são omitidos.
      </Notice>

      <Panel
        title="Eventos críticos e erros"
        icon="alert"
        badge={summary ? <Badge kind={summary.byLevel[1] > 0 ? "error" : "real"}>{summary.byLevel[1]} crítico(s) · {summary.byLevel[2]} erro(s)</Badge> : <Badge kind="pending">{loading ? "Lendo…" : "Não lido"}</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()} disabled={loading} aria-busy={loading}>
              <Icon name="refresh" size={13} />
              {loading ? "Lendo…" : report ? "Atualizar" : "Ler eventos"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Ler eventos" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          <div className="toolbar">
            <div className="dev-chips" role="radiogroup" aria-label="Período">
              {PERIODS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={days === p.id}
                  className={`dev-chip${days === p.id ? " is-active" : ""}`}
                  onClick={() => changePeriod(p.id)}
                  disabled={loading}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <label className="check-label">
              <input type="checkbox" className="checkbox" checked={warnings} onChange={(e) => changeWarnings(e.target.checked)} disabled={loading} />
              Incluir avisos (podem ser muitos)
            </label>
          </div>

          {report && summary && (
            <>
              <p className="text-dim text-small" style={{ margin: 0 }}>
                Lido em {formatTime(report.readAtMs)} · últimos {report.days} dia(s) · {summary.total} evento(s) lidos
              </p>
              {summary.alerts.length > 0 ? (
                <Notice variant="warn" title="Sinais que merecem atenção neste período:">
                  <ul className="doc-steps">
                    {summary.alerts.map((a) => (
                      <li key={a.topic}>
                        <strong>{a.label}</strong>: {a.count} ocorrência(s)
                      </li>
                    ))}
                  </ul>
                </Notice>
              ) : (
                <Notice variant="info" title="Nenhum sinal grave conhecido no período.">
                  Não há reinícios inesperados, telas azuis, erros de disco, erros de hardware ou falhas do driver de vídeo registrados.
                </Notice>
              )}
              {report.truncated.length > 0 && (
                <Notice variant="warn" title="Há mais eventos do que o limite.">
                  O log {report.truncated.map((c) => CHANNEL_LABEL[c as EventChannel] ?? c).join(" e ")} tem mais eventos neste período; foram lidos apenas os mais recentes. Escolha um período menor para ver todos.
                </Notice>
              )}
              {report.errors.map((e) => (
                <Notice key={e.channel} variant="warn" title={`Não foi possível ler o log ${e.channel}.`}>
                  {e.message}
                </Notice>
              ))}
            </>
          )}

          {read.status === "error" && (
            <Notice variant="warn" title="Não foi possível ler o Log de Eventos.">
              {read.message}
            </Notice>
          )}

          {report && summary && (
            <div className="dev-filters">
              <div className="dev-chips" role="group" aria-label="Filtrar por nível">
                {LEVELS.filter((l) => l !== 3 || report.warnings).map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={levels.has(l)}
                    className={`dev-chip${levels.has(l) ? " is-active" : ""}`}
                    onClick={() => toggleLevel(l)}
                  >
                    {LEVEL_META[l].label}
                    <span className="dev-chip__count">{summary.byLevel[l]}</span>
                  </button>
                ))}
                <span className="dev-chips" role="radiogroup" aria-label="Filtrar por log">
                  {CHANNELS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={channel === c.id}
                      className={`dev-chip${channel === c.id ? " is-active" : ""}`}
                      onClick={() => setChannel(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </span>
              </div>
              <div className="toolbar">
                <div className="search-input">
                  <Icon name="search" size={14} />
                  <input
                    className="input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar por origem, ID, texto da mensagem ou explicação"
                    aria-label="Buscar eventos"
                  />
                </div>
                <label className="check-label">
                  <input type="checkbox" className="checkbox" checked={hideNoise} onChange={(e) => setHideNoise(e.target.checked)} />
                  Ocultar eventos geralmente inofensivos
                </label>
              </div>
            </div>
          )}

          <EventTable
            groups={groups}
            report={!!report}
            loading={loading}
            desktop={desktop}
            hint={emptyHint(query, report?.events.length ?? 0)}
            open={open}
            onToggle={(k) => setOpen(open === k ? null : k)}
          />

          {report && (
            <div className="toolbar">
              <span className="text-dim text-small">
                {groups.length} grupo(s) com {visible.length} ocorrência(s). Copiar e salvar usam a lista exibida.
              </span>
              <span className="toolbar__spacer" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy()} disabled={visible.length === 0}>
                <Icon name="file" size={13} />
                Copiar resumo
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={visible.length === 0 || saving}>
                <Icon name="download" size={13} />
                {saving ? "Aguardando…" : "Salvar como .txt"}
              </button>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

interface TableProps {
  groups: EventGroup[];
  report: boolean;
  loading: boolean;
  desktop: boolean;
  hint: { title: string; body: string };
  open: string | null;
  onToggle: (key: string) => void;
}

function EventTable({ groups, report, loading, desktop, hint, open, onToggle }: TableProps) {
  const empty = !report
    ? {
        title: loading ? "Lendo eventos…" : "Eventos não lidos",
        body: desktop ? 'Clique em "Ler eventos" para consultar o Log de Eventos deste computador.' : "A leitura funciona apenas no aplicativo desktop.",
      }
    : hint;

  return (
    <div className="data-table-wrap">
      <table className="data-table dev-table">
        <thead>
          <tr>
            <th>Nível</th>
            <th>Origem</th>
            <th>Ocorrências</th>
            <th>Última</th>
            <th>O que significa</th>
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 ? (
            <tr className="data-table__empty">
              <td colSpan={5}>
                <EmptyState icon="alert" title={empty.title}>
                  {empty.body}
                </EmptyState>
              </td>
            </tr>
          ) : (
            groups.map((g) => {
              const isOpen = open === g.key;
              return (
                <Fragment key={g.key}>
                  <tr className={`dev-row${g.level === 1 ? " is-problem" : g.level === 2 ? " is-disabled" : ""}${isOpen ? " is-open" : ""}`}>
                    <td>
                      <Badge kind={LEVEL_META[g.level].kind}>{LEVEL_META[g.level].label}</Badge>
                    </td>
                    <td>
                      <button type="button" className="dev-name" aria-expanded={isOpen} onClick={() => onToggle(g.key)}>
                        <Icon name="chevronRight" size={12} className="dev-name__chevron" />
                        <span>{g.provider}</span>
                      </button>
                      <div className="text-dim text-small">
                        ID {g.eventId} · {CHANNEL_LABEL[g.channel]}
                      </div>
                    </td>
                    <td>{g.count}</td>
                    <td>{formatTime(g.lastMs)}</td>
                    <td>
                      {g.known ? (
                        <>
                          {g.known.title}
                          <div className="text-dim text-small">{TOPIC_LABEL[g.known.topic]}</div>
                        </>
                      ) : (
                        <span className="text-dim">{g.sample ? g.sample.slice(0, 90) + (g.sample.length > 90 ? "…" : "") : "—"}</span>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="dev-detail-row">
                      <td colSpan={5}>
                        <GroupDetail g={g} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

function GroupDetail({ g }: { g: EventGroup }) {
  return (
    <div className="dev-detail">
      {g.known && (
        <Notice variant={g.known.topic === "ruido" ? "info" : "warn"} title={g.known.title}>
          {g.known.hint}
        </Notice>
      )}
      <dl className="kv">
        <dt>Origem / ID</dt>
        <dd>
          {g.provider} <span className="mono">#{g.eventId}</span>
        </dd>
        <dt>Período</dt>
        <dd>
          {formatTime(g.firstMs)} a {formatTime(g.lastMs)} ({g.count} ocorrência(s))
        </dd>
        <dt>Mensagem do Windows</dt>
        <dd>{g.sample ?? <span className="text-dim">Sem descrição instalada para este provedor.</span>}</dd>
        <dt>Ocorrências recentes</dt>
        <dd>
          <ul className="dev-ids">
            {g.events.slice(0, MAX_OCCURRENCES_SHOWN).map((e) => (
              <li key={`${e.channel}|${e.recordId}`}>
                {formatTime(e.timeMs)} <span className="text-dim">({LEVEL_META[e.level].label})</span>
              </li>
            ))}
          </ul>
          {g.count > MAX_OCCURRENCES_SHOWN && <span className="text-dim text-small">e mais {g.count - MAX_OCCURRENCES_SHOWN} anterior(es).</span>}
        </dd>
      </dl>
    </div>
  );
}
