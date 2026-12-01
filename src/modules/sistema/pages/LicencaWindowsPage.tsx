import { useEffect, useState } from "react";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { PendingAction } from "../../../core/components/feature/PendingAction";
import { readLicense } from "../../../core/services/license/api";
import { buildLicenseReport, formatTips, hex, licenseFileName, loadLicense, remainingText, statusDetail, STATUS_META, type LicenseReadState } from "../../../core/services/license/view";
import { markChecklistDone } from "../../../core/checklist/store";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import { copyReport, saveReport } from "../../../core/services/system/reportApi";
import { AtivacaoPanels } from "./AtivacaoPanels";
import "../../../core/styles/pages/sistema.css";

const NA = <span className="text-dim">—</span>;

export function LicencaWindowsPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const [read, setRead] = useSessionState<LicenseReadState>("b4.read", { status: "never" });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const next = await loadLicense(readLicense, logger, prefix);
      setRead(next);
      if (next.status === "ok") markChecklistDone("licenca");
    } finally {
      setLoading(false);
    }
  };

  // A leitura é rápida e somente leitura: roda ao abrir a tela (uma vez por sessão).
  useEffect(() => {
    if (desktop && read.status === "never") void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  const l = read.status === "ok" ? read.license : null;
  const meta = l ? STATUS_META[l.status] : null;
  const left = l ? remainingText(l.remainingMinutes) : null;

  const copy = async () => {
    if (!l) return;
    const r = await copyReport(buildLicenseReport(l));
    if (r.ok) logger.success(`${prefix} Resumo da licença copiado para a área de transferência.`, { operation: feature.id });
    else logger.error(`${prefix} ${r.message}`, { operation: feature.id });
  };

  const save = async () => {
    if (!l) return;
    setSaving(true);
    const r = await saveReport(buildLicenseReport(l), licenseFileName(l));
    setSaving(false);
    if (r.status === "saved") logger.success(`${prefix} Resumo da licença salvo em: ${r.path}`, { operation: feature.id });
    else if (r.status === "cancelled") logger.info(`${prefix} Salvamento cancelado.`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} Não foi possível salvar o resumo: ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  return (
    <div className="stack">
      <Panel
        title="Licença do Windows"
        icon="key"
        badge={meta ? <Badge kind={meta.kind}>{meta.label}</Badge> : <Badge kind="pending">{loading ? "Verificando…" : "Não lida"}</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()} disabled={loading} aria-busy={loading}>
              <Icon name="refresh" size={13} />
              {loading ? "Verificando…" : l ? "Verificar novamente" : "Verificar licença"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Verificar licença" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {read.status === "error" && (
            <Notice variant="warn" title="Não foi possível ler a licença do Windows.">
              {read.message}
            </Notice>
          )}
          {read.status === "unavailable" && (
            <Notice variant="info" title="Leitura indisponível.">
              {read.message}
            </Notice>
          )}
          {read.status === "never" && !loading && (
            <p className="text-dim text-small" style={{ margin: 0 }}>
              {desktop ? 'Clique em "Verificar licença" para consultar o Windows.' : "A leitura funciona apenas no aplicativo desktop."}
            </p>
          )}

          {l && meta && (
            <>
              <Notice variant={l.status === "licensed" ? "info" : "warn"} title={meta.title}>
                {statusDetail(l)}
              </Notice>
              <dl className="kv">
                <dt>Edição</dt>
                <dd>
                  {l.productName ?? NA}
                  {l.editionId && <span className="text-dim mono"> ({l.editionId})</span>}
                </dd>
                <dt>Versão / build</dt>
                <dd>
                  {l.displayVersion ?? "—"} · <span className="mono">{l.build ?? "—"}</span>
                </dd>
                <dt>Situação</dt>
                <dd>
                  <Badge kind={meta.kind}>{meta.label}</Badge>
                </dd>
                <dt>Tipo de licença</dt>
                <dd>
                  {l.channel ?? "Não informado"}
                  {l.channelRaw && <span className="text-dim mono"> [{l.channelRaw}]</span>}
                </dd>
                <dt>Validade</dt>
                <dd>{left ? `Restam ${left}` : "Sem prazo informado"}</dd>
                <dt>Chave OEM no firmware</dt>
                <dd>
                  {l.firmwareKey === null ? (
                    <Badge kind="pending">Não verificado</Badge>
                  ) : l.firmwareKey ? (
                    <Badge kind="ok">Presente na placa-mãe</Badge>
                  ) : (
                    <Badge kind="neutral">Não detectada</Badge>
                  )}{" "}
                  <span className="text-dim text-small">(só a existência é verificada; a chave não é lida)</span>
                </dd>
                {l.status !== "licensed" && l.reasonCode !== null && (
                  <>
                    <dt>Código do motivo</dt>
                    <dd className="mono">{hex(l.reasonCode)}</dd>
                  </>
                )}
              </dl>
              <div className="toolbar">
                <span className="text-dim text-small">
                  Lido em {new Date(l.readAtMs).toLocaleString("pt-BR")}
                </span>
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

      {l && (
        <Panel title="Antes de formatar" icon="checkCircle">
          <ul className="legend-list">
            {formatTips(l).map((t) => (
              <li key={t}>
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <AtivacaoPanels read={read} setRead={setRead} disabled={loading} />
    </div>
  );
}
