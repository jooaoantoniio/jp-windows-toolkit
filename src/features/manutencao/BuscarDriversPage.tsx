import { useMemo, useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import { ExternalLinkActions } from "../../components/feature/ExternalLinkActions";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { RulesPanels } from "../../components/feature/RulesPanels";
import { DRIVER_VENDORS, validateDriverLink } from "../../data/driverSources";
import { MAINTENANCE_TOOL_SPECS } from "../../data/maintenanceActions";
import { listDevices } from "../../devices/api";
import { loadDevices, type DeviceReadState } from "../../devices/inventory";
import { buildDriverSummary, groupDevices, SOURCE_ORDER, suggestedVendors } from "../../driversearch/view";
import { useSessionState } from "../../lib/sessionState";
import { useLog } from "../../logging/LogProvider";
import { copyReport } from "../../system/reportApi";
import "../sistema/sistema.css";
import "./manutencao.css";

const NA = <span className="text-dim">—</span>;
const formatDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR");

export function BuscarDriversPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const spec = MAINTENANCE_TOOL_SPECS[feature.id];
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  // A leitura fica na sessão; nada é lido automaticamente ao abrir a tela.
  const [read, setRead] = useSessionState<DeviceReadState>("c5.read", { status: "never" });
  const [loading, setLoading] = useState(false);

  const report = read.status === "ok" ? read.report : null;
  const groups = useMemo(() => (report ? groupDevices(report.devices) : []), [report]);
  const suggested = useMemo(() => suggestedVendors(groups), [groups]);
  const attention = groups.reduce((n, g) => n + g.attention, 0);

  const identify = async () => {
    setLoading(true);
    try {
      setRead(await loadDevices(listDevices, logger, prefix));
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    if (!report) return;
    const r = await copyReport(buildDriverSummary(groups, null, report.readAtMs));
    if (r.ok) logger.success(`${prefix} Resumo dos drivers copiado para a área de transferência.`, { operation: feature.id });
    else logger.error(`${prefix} ${r.message}`, { operation: feature.id });
  };

  return (
    <div className="stack">
      <Notice variant="safe" title="Somente leitura. Nenhum driver é baixado, instalado ou removido.">
        O app lê os dispositivos de Rede, Vídeo e Áudio e mostra o estado do driver de cada um (mesmas informações do Gerenciador de
        Dispositivos). Para obter o driver, ele só abre a página oficial do fabricante no navegador: o download e a instalação são feitos
        por você, depois de conferir o modelo e a versão.
      </Notice>

      <Panel
        title="Dispositivos de Rede, Vídeo e Áudio"
        icon="chip"
        badge={
          report ? (
            <Badge kind={attention > 0 ? "warn" : "ok"}>{attention > 0 ? `${attention} exigem atenção` : "Nenhum problema informado"}</Badge>
          ) : (
            <Badge kind="pending">{loading ? "Lendo…" : "Não identificados"}</Badge>
          )
        }
        actions={
          desktop ? (
            <>
              {report && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy()}>
                  <Icon name="file" size={13} />
                  Copiar resumo
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void identify()} disabled={loading} aria-busy={loading}>
                <Icon name="refresh" size={13} />
                {loading ? "Lendo…" : report ? "Identificar novamente" : "Identificar dispositivos"}
              </button>
            </>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Identificar dispositivos" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {read.status === "error" && (
            <Notice variant="warn" title="Não foi possível ler os dispositivos.">
              {read.message}
            </Notice>
          )}
          {read.status === "unavailable" && (
            <Notice variant="info" title="Leitura indisponível.">
              {read.message}
            </Notice>
          )}
          {!report ? (
            <EmptyState icon="chip" title={loading ? "Lendo os dispositivos…" : "Dispositivos não identificados"}>
              {desktop ? 'Clique em "Identificar dispositivos". A leitura leva alguns segundos e não precisa de administrador.' : "A leitura funciona apenas no aplicativo desktop."}
            </EmptyState>
          ) : (
            groups.map((g) => (
              <section key={g.id} className="stack">
                <h3 style={{ margin: 0 }}>
                  {g.label} <span className="text-dim text-small">· {g.devices.length} dispositivo(s)</span>
                </h3>
                {g.note && <p className="text-dim text-small" style={{ margin: 0 }}>{g.note}</p>}
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Dispositivo</th>
                        <th>Situação</th>
                        <th>Driver</th>
                        <th>Fabricante do chip</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.devices.length === 0 ? (
                        <tr className="data-table__empty">
                          <td colSpan={4}>Nenhum dispositivo físico de {g.label} encontrado (adaptadores virtuais não são listados).</td>
                        </tr>
                      ) : (
                        g.devices.map(({ device: d, assessment: a, vendor }) => (
                          <tr key={d.instanceId}>
                            <td>
                              <strong>{d.name}</strong>
                              {d.manufacturer && <div className="text-dim text-small">{d.manufacturer}</div>}
                            </td>
                            <td>
                              <Badge kind={a.kind}>{a.label}</Badge>
                              {a.attention && <div className="text-dim text-small">{a.advice}</div>}
                            </td>
                            <td>
                              {d.driverVersion || d.driverProvider ? (
                                <>
                                  <div>{d.driverProvider ?? NA}</div>
                                  <div className="text-dim text-small mono">
                                    {[d.driverVersion, d.driverDate ? formatDate(d.driverDate) : null].filter(Boolean).join(" · ")}
                                  </div>
                                </>
                              ) : (
                                NA
                              )}
                            </td>
                            <td>{vendor ? vendor.name : NA}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            ))
          )}
          {report && <span className="text-dim text-small">Lido em {new Date(report.readAtMs).toLocaleString("pt-BR")}.</span>}
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="Fontes, por prioridade" icon="list">
          <ol className="source-list">
            {SOURCE_ORDER.map((s, i) => (
              <li key={s.title}>
                <span className="source-list__num">{i + 1}</span>
                <div>
                  <div className="source-list__title">
                    <strong>{s.title}</strong> <Badge kind={s.kind}>{s.tag}</Badge>
                  </div>
                  <div className="source-list__detail">{s.detail}</div>
                </div>
              </li>
            ))}
          </ol>
        </Panel>

        <Panel title="Páginas oficiais dos fabricantes" icon="download">
          <div className="stack">
            {suggested.length > 0 && (
              <p className="text-small" style={{ margin: 0 }}>
                Sugeridos pelos dispositivos que exigem atenção: <strong>{suggested.map((v) => v.name).join(", ")}</strong>.
              </p>
            )}
            <ul className="action-list">
              {[...DRIVER_VENDORS]
                .sort((a, b) => Number(suggested.includes(b)) - Number(suggested.includes(a)))
                .map((v) => (
                  <li key={v.id} className="action-row action-row--stack">
                    <div className="action-row__main">
                      <div className="action-row__title">
                        <strong>{v.name}</strong>
                        <Badge kind="neutral">{v.kind === "pc" ? "Fabricante do computador" : "Fabricante do chip"}</Badge>
                        {suggested.includes(v) && <Badge kind="warn">Sugerido</Badge>}
                      </div>
                      <p className="action-row__desc action-row__url mono">{v.url}</p>
                    </div>
                    <ExternalLinkActions url={v.url} name={`Drivers ${v.name}`} validate={(url) => validateDriverLink(v, url)} desktopLinkId={v.id} />
                  </li>
                ))}
            </ul>
          </div>
        </Panel>
      </div>

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />
    </div>
  );
}
