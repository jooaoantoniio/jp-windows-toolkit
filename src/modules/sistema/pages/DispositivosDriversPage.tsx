import { Fragment, useMemo, useState } from "react";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { EmptyState } from "../../../core/components/feature/EmptyState";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { PendingAction } from "../../../core/components/feature/PendingAction";
import { listDevices } from "../../../core/services/devices/api";
import { emptyHint, filterDevices, loadDevices, STATUS_META, summarize, type DeviceReadState, type StatusFilter } from "../../../core/services/devices/inventory";
import type { DeviceInfo } from "../../../core/services/devices/types";
import { openTool } from "../../../core/lib/navigation";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import "../../../core/styles/pages/formatacao.css";
import "../../../core/styles/pages/sistema.css";

const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "atencao", label: "Exigem atenção" },
  { id: "problem", label: "Com problema" },
  { id: "disabled", label: "Desativados" },
  { id: "ok", label: "Funcionando" },
  { id: "disconnected", label: "Desconectados" },
];

const NA = <span className="text-dim">—</span>;
const formatDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR");

export function DispositivosDriversPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  // A última leitura e os filtros ficam na sessão; nada é lido automaticamente ao abrir a tela.
  const [read, setRead] = useSessionState<DeviceReadState>("b2.read", { status: "never" });
  const [query, setQuery] = useSessionState("b2.query", "");
  const [status, setStatus] = useSessionState<StatusFilter>("b2.filter", "todos");
  const [showHidden, setShowHidden] = useSessionState("b2.hidden", false);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      setRead(await loadDevices(listDevices, logger, prefix));
      setOpen(null);
    } finally {
      setLoading(false);
    }
  };

  const report = read.status === "ok" ? read.report : null;
  const summary = useMemo(() => (report ? summarize(report.devices) : null), [report]);
  const rows = useMemo(() => (report ? filterDevices(report.devices, { query, status, showHidden }) : []), [report, query, status, showHidden]);
  // Contagem igual ao que a tabela mostraria com o filtro (respeita "Mostrar ocultos e desconectados").
  const count = (f: StatusFilter) => (report ? filterDevices(report.devices, { query: "", status: f, showHidden }).length : null);

  return (
    <div className="stack">
      <Panel
        title="Dispositivos e drivers"
        icon="device"
        badge={report ? <Badge kind="real">{summary!.present} presente(s)</Badge> : <Badge kind="pending">Não lido</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()} disabled={loading} aria-busy={loading}>
              <Icon name="refresh" size={13} />
              {loading ? "Lendo…" : report ? "Atualizar lista" : "Carregar lista"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Carregar lista" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {report && summary && (
            <>
              <p className="text-dim text-small" style={{ margin: 0 }}>
                Lido em {new Date(report.readAtMs).toLocaleString("pt-BR")} · {summary.total} dispositivo(s) conhecido(s) pelo Windows
                {report.skipped > 0 && ` · ${report.skipped} não puderam ser lidos`}
              </p>
              {summary.attention > 0 ? (
                <Notice variant="warn" title={`${summary.attention} dispositivo(s) exigem atenção.`}>
                  {summary.byStatus.problem} com problema, {summary.byStatus.disabled} desativado(s)
                  {summary.byStatus.unknown > 0 && `, ${summary.byStatus.unknown} sem estado informado`}. Clique no nome para
                  ver o código e a explicação do Windows. Para corrigir, use o Gerenciador de Dispositivos (o app não altera drivers).
                  <div style={{ marginTop: 8 }}>
                    <button type="button" className="btn btn-sm" onClick={() => openTool("buscar-drivers")}>
                      <Icon name="chip" size={13} />
                      Buscar Drivers (C3)
                    </button>
                  </div>
                </Notice>
              ) : (
                <Notice variant="info" title="Nenhum dispositivo presente com problema ou desativado.">
                  Todos os dispositivos conectados estão sem código de problema, segundo o Windows.
                </Notice>
              )}
            </>
          )}

          {read.status === "error" && (
            <Notice variant="warn" title="Não foi possível ler os dispositivos.">
              {read.message}
            </Notice>
          )}

          {report && (
            <div className="dev-filters">
              <div className="dev-chips" role="radiogroup" aria-label="Filtrar por situação">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={status === f.id}
                    className={`dev-chip${status === f.id ? " is-active" : ""}`}
                    onClick={() => setStatus(f.id)}
                  >
                    {f.label}
                    <span className="dev-chip__count">{count(f.id)}</span>
                  </button>
                ))}
              </div>
              <div className="toolbar">
                <div className="search-input">
                  <Icon name="search" size={14} />
                  <input
                    className="input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar por nome, classe, fabricante, versão ou INF"
                    aria-label="Buscar dispositivos"
                  />
                </div>
                <label className="check-label">
                  <input type="checkbox" className="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
                  Mostrar ocultos e desconectados
                </label>
              </div>
            </div>
          )}

          <DeviceTable
            rows={rows}
            report={!!report}
            emptyHint={emptyHint(status, query, showHidden)}
            loading={loading}
            desktop={desktop}
            open={open}
            onToggle={(id) => setOpen(open === id ? null : id)}
          />
          {report && rows.length > 0 && (
            <p className="text-dim text-small" style={{ margin: 0 }}>
              {rows.length} de {summary!.total} exibido(s). Dispositivos com problema ou desativados aparecem sempre, mesmo ocultos.
            </p>
          )}
        </div>
      </Panel>

      <Panel title="Legenda" icon="list">
        <ul className="legend-list">
          {(Object.keys(STATUS_META) as (keyof typeof STATUS_META)[]).map((s) => (
            <li key={s}>
              <Badge kind={STATUS_META[s].kind}>{STATUS_META[s].label}</Badge>
              <span>{STATUS_META[s].detail}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

interface TableProps {
  rows: DeviceInfo[];
  report: boolean;
  emptyHint: { title: string; body: string };
  loading: boolean;
  desktop: boolean;
  open: string | null;
  onToggle: (id: string) => void;
}

function DeviceTable({ rows, report, emptyHint, loading, desktop, open, onToggle }: TableProps) {
  const empty = !report
    ? {
        title: loading ? "Lendo dispositivos…" : "Lista não carregada",
        body: desktop ? 'Clique em "Carregar lista" para ler os dispositivos deste computador.' : "A leitura funciona apenas no aplicativo desktop.",
      }
    : emptyHint;

  return (
    <div className="data-table-wrap">
      <table className="data-table dev-table">
        <thead>
          <tr>
            <th>Situação</th>
            <th>Dispositivo</th>
            <th>Classe</th>
            <th>Fabricante</th>
            <th>Versão do driver</th>
            <th>Data</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className="data-table__empty">
              <td colSpan={6}>
                <EmptyState icon="device" title={empty.title}>
                  {empty.body}
                </EmptyState>
              </td>
            </tr>
          ) : (
            rows.map((d) => {
              const isOpen = open === d.instanceId;
              return (
                <Fragment key={d.instanceId}>
                  <tr className={`dev-row is-${d.status}${isOpen ? " is-open" : ""}`}>
                    <td>
                      <Badge kind={STATUS_META[d.status].kind}>{STATUS_META[d.status].label}</Badge>
                    </td>
                    <td>
                      <button type="button" className="dev-name" aria-expanded={isOpen} onClick={() => onToggle(d.instanceId)}>
                        <Icon name="chevronRight" size={12} className="dev-name__chevron" />
                        <span>{d.name}</span>
                      </button>
                      {d.problemCode !== null && d.status !== "disconnected" && <div className="dev-problem">Código {d.problemCode}</div>}
                    </td>
                    <td>{d.className ?? NA}</td>
                    <td>{d.manufacturer ?? NA}</td>
                    <td className="mono">{d.driverVersion ?? NA}</td>
                    <td>{d.driverDate ? formatDate(d.driverDate) : NA}</td>
                  </tr>
                  {isOpen && (
                    <tr className="dev-detail-row">
                      <td colSpan={6}>
                        <DeviceDetail d={d} />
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

function DeviceDetail({ d }: { d: DeviceInfo }) {
  return (
    <div className="dev-detail">
      {d.problemText && (
        <Notice variant={d.status === "problem" ? "warn" : "info"} title={d.problemText}>
          {d.status === "problem" && "Verifique no Gerenciador de Dispositivos (devmgmt.msc). O app não altera drivers."}
          {d.status === "disabled" && "Para reativar, use o Gerenciador de Dispositivos. O app não altera drivers."}
        </Notice>
      )}
      <dl className="kv">
        <dt>ID da instância</dt>
        <dd className="mono">{d.instanceId}</dd>
        <dt>Classe</dt>
        <dd>
          {d.className ?? NA}
          {d.classId && <span className="text-dim mono"> ({d.classId})</span>}
        </dd>
        <dt>Fabricante</dt>
        <dd>{d.manufacturer ?? NA}</dd>
        <dt>Fornecedor do driver</dt>
        <dd>{d.driverProvider ?? NA}</dd>
        <dt>Versão / data</dt>
        <dd>
          <span className="mono">{d.driverVersion ?? "—"}</span> · {d.driverDate ? formatDate(d.driverDate) : "—"}
        </dd>
        <dt>Arquivo INF</dt>
        <dd className="mono">{d.driverInf ?? NA}</dd>
        <dt>Serviço</dt>
        <dd className="mono">{d.service ?? NA}</dd>
        <dt>Local</dt>
        <dd>{d.location ?? NA}</dd>
        <dt>Presente</dt>
        <dd>{d.present ? "Sim" : "Não (desconectado)"}{d.hidden && " · oculto no Gerenciador de Dispositivos"}</dd>
        <dt>IDs de hardware</dt>
        <dd className="mono">
          {d.hardwareIds.length ? (
            <ul className="dev-ids">
              {d.hardwareIds.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          ) : (
            NA
          )}
        </dd>
      </dl>
    </div>
  );
}
