import { useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { readBitlocker } from "../../bitlocker/api";
import {
  bitlockerFileName,
  buildBitlockerReport,
  ELEVATION_STEPS,
  formatTips,
  loadBitlocker,
  PROTECTOR_LABEL,
  stateText,
  STATE_META,
  volumeState,
  type BitlockerReadState,
} from "../../bitlocker/view";
import { useSessionState } from "../../lib/sessionState";
import { knownDrive, useSystemDrive } from "../../lib/systemDrive";
import { useLog } from "../../logging/LogProvider";
import { copyReport, saveReport } from "../../system/reportApi";
import "../sistema/sistema.css";
import "./manutencao.css";

const NA = <span className="text-dim">—</span>;

export function BitlockerPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const systemDrive = knownDrive(useSystemDrive());
  // O resultado fica na sessão; a consulta só roda quando o técnico pede (leva alguns segundos).
  const [read, setRead] = useSessionState<BitlockerReadState>("c2.read", { status: "never" });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const consult = async () => {
    setLoading(true);
    try {
      setRead(await loadBitlocker(readBitlocker, logger, prefix));
    } finally {
      setLoading(false);
    }
  };

  const report = read.status === "ok" ? read.report : null;
  const textOf = () => (report ? buildBitlockerReport(report, systemDrive) : "");

  const copy = async () => {
    const r = await copyReport(textOf());
    if (r.ok) logger.success(`${prefix} Resumo do BitLocker copiado para a área de transferência.`, { operation: feature.id });
    else logger.error(`${prefix} ${r.message}`, { operation: feature.id });
  };

  const save = async () => {
    if (!report) return;
    setSaving(true);
    const r = await saveReport(textOf(), bitlockerFileName(report));
    setSaving(false);
    if (r.status === "saved") logger.success(`${prefix} Resumo do BitLocker salvo em: ${r.path}`, { operation: feature.id });
    else if (r.status === "cancelled") logger.info(`${prefix} Salvamento cancelado.`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} Não foi possível salvar o resumo: ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  const needsAdmin = read.status === "error" && read.code === "ELEVATION_REQUIRED";

  return (
    <div className="stack">
      <Notice variant="safe" title="Somente consulta. Nada é suspenso, ativado, desativado ou alterado.">
        O app lê o estado de cada unidade e os TIPOS dos protetores (por exemplo, TPM ou senha de recuperação).
        Chaves de recuperação e senhas nunca são lidas, exibidas ou registradas no console. O Windows só informa o
        estado do BitLocker a administradores.
      </Notice>

      <Panel
        title="Status por unidade"
        icon="lock"
        badge={report ? <Badge kind="real">{report.volumes.length} unidade(s)</Badge> : <Badge kind="pending">{loading ? "Consultando…" : "Não consultado"}</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void consult()} disabled={loading} aria-busy={loading}>
              <Icon name="refresh" size={13} />
              {loading ? "Consultando…" : report ? "Consultar novamente" : "Consultar BitLocker"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Consultar BitLocker" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {needsAdmin && (
            <Notice variant="warn" title="Abra o app como administrador para consultar o BitLocker.">
              <ol className="doc-steps">
                {ELEVATION_STEPS.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </Notice>
          )}
          {read.status === "error" && !needsAdmin && (
            <Notice variant="warn" title={read.code === "NOT_SUPPORTED" ? "Este Windows não tem o BitLocker." : "Não foi possível consultar o BitLocker."}>
              {read.message}
            </Notice>
          )}
          {read.status === "unavailable" && (
            <Notice variant="info" title="Consulta indisponível.">
              {read.message}
            </Notice>
          )}

          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Unidade</th>
                  <th>Situação</th>
                  <th>Método</th>
                  <th>Tipos de protetor</th>
                </tr>
              </thead>
              <tbody>
                {!report || report.volumes.length === 0 ? (
                  <tr className="data-table__empty">
                    <td colSpan={4}>
                      <EmptyState icon="lock" title={report ? "Nenhuma unidade encontrada" : loading ? "Consultando o Windows…" : "Nenhuma unidade consultada"}>
                        {report
                          ? "O Windows não listou nenhuma unidade com suporte ao BitLocker."
                          : desktop
                            ? 'Clique em "Consultar BitLocker". A consulta leva alguns segundos e precisa do app aberto como administrador.'
                            : "A consulta funciona apenas no aplicativo desktop."}
                      </EmptyState>
                    </td>
                  </tr>
                ) : (
                  report.volumes.map((v) => {
                    const s = volumeState(v);
                    return (
                      <tr key={v.drive}>
                        <td>
                          <strong>{v.drive}</strong>
                          {v.drive === systemDrive && <div className="text-dim text-small">Windows</div>}
                        </td>
                        <td>
                          <Badge kind={STATE_META[s].kind}>{stateText(v)}</Badge>
                          <div className="text-dim text-small">{STATE_META[s].detail}</div>
                        </td>
                        <td>{v.method ?? NA}</td>
                        <td>
                          {v.protectors.length ? (
                            <ul className="dev-ids">
                              {v.protectors.map((p, i) => (
                                <li key={`${p}-${i}`}>{PROTECTOR_LABEL[p]}</li>
                              ))}
                            </ul>
                          ) : (
                            NA
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {report && (
            <>
              {report.failed > 0 && (
                <Notice variant="warn" title={`${report.failed} unidade(s) não puderam ser lidas.`}>
                  O Windows listou essas unidades, mas não informou o estado delas. Elas não aparecem na tabela.
                </Notice>
              )}
              <div className="toolbar">
                <span className="text-dim text-small">Lido em {new Date(report.readAtMs).toLocaleString("pt-BR")}.</span>
                <span className="toolbar__spacer" />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy()}>
                  <Icon name="file" size={13} />
                  Copiar resumo
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={saving}>
                  <Icon name="download" size={13} />
                  {saving ? "Aguardando…" : "Salvar como .txt"}
                </button>
              </div>
            </>
          )}
        </div>
      </Panel>

      {report && (
        <Panel title="Antes de formatar ou trocar hardware" icon="checkCircle">
          <ul className="legend-list">
            {formatTips(report, systemDrive).map((t) => (
              <li key={t}>
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
