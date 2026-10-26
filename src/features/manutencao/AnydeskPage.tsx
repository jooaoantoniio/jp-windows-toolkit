import { useState } from "react";
import { downloadAnydesk, openAnydeskFolder, type DownloadResult } from "../../anydesk/api";
import { ConfirmDialog } from "../../components/common/ConfirmDialog";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { ExternalLinkActions } from "../../components/feature/ExternalLinkActions";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { RulesPanels } from "../../components/feature/RulesPanels";
import { ANYDESK_PAGE, ANYDESK_SIGNER, INSTALL_STEPS, SAFETY_TIPS, validateAnydeskLink } from "../../data/anydesk";
import { MAINTENANCE_TOOL_SPECS } from "../../data/maintenanceActions";
import { formatBytes } from "../../lib/format";
import { useSessionState } from "../../lib/sessionState";
import { useLog } from "../../logging/LogProvider";
import "../sistema/sistema.css";
import "./manutencao.css";

export function AnydeskPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const spec = MAINTENANCE_TOOL_SPECS[feature.id];
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  // O resultado fica na sessão; o download só acontece quando o técnico pede.
  const [result, setResult] = useSessionState<DownloadResult | { status: "never" }>("c3.download", { status: "never" });
  const [busy, setBusy] = useState<null | "download" | "folder">(null);
  const [confirm, setConfirm] = useState(false);

  const done = result.status === "ok" ? result.download : null;

  const download = async () => {
    setConfirm(false);
    setBusy("download");
    try {
      const r = await downloadAnydesk();
      setResult(r);
      if (r.status === "ok") logger.success(`${prefix} AnyDesk baixado e assinatura conferida (${r.download.signer}): ${r.download.path}`, { operation: feature.id });
      else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(null);
    }
  };

  const openFolder = async () => {
    setBusy("folder");
    const r = await openAnydeskFolder();
    setBusy(null);
    if (r.status === "ok") logger.info(`${prefix} Pasta do instalador aberta: ${r.path}`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  return (
    <div className="stack">
      <Notice variant="safe" title="Baixa só do site oficial e confere a assinatura. Não instala nem executa o AnyDesk.">
        O app baixa o instalador do endereço oficial (download.anydesk.com), confere se a assinatura digital é válida e do assinante "
        {ANYDESK_SIGNER}" e só então guarda o arquivo na pasta Downloads. Qualquer arquivo com assinatura diferente é descartado. Senhas e
        configurações do AnyDesk não são lidas nem alteradas por este app.
      </Notice>

      <Panel
        title="Baixar o AnyDesk"
        icon="download"
        badge={done ? <Badge kind="ok">Baixado e conferido</Badge> : <Badge kind="pending">{busy === "download" ? "Baixando…" : "Não baixado"}</Badge>}
        actions={
          desktop ? (
            <>
              {done && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openFolder()} disabled={busy !== null}>
                  <Icon name="folder" size={13} />
                  Abrir pasta
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirm(true)} disabled={busy !== null} aria-busy={busy === "download"}>
                <Icon name="download" size={13} />
                {busy === "download" ? "Baixando…" : done ? "Baixar novamente" : "Baixar AnyDesk"}
              </button>
            </>
          ) : (
            <PendingAction size="sm" icon="download" label="Baixar AnyDesk" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {busy === "download" && (
            <Notice variant="info" title="Baixando…">
              São cerca de 8 MB. Em seguida o app confere a assinatura digital do arquivo.
            </Notice>
          )}
          {result.status === "error" && (
            <Notice variant="warn" title={result.code === "VERIFICATION_FAILED" ? "O arquivo baixado foi recusado." : "Não foi possível baixar o AnyDesk."}>
              {result.message}
              {result.code !== "VERIFICATION_FAILED" && " Confira a conexão com a internet ou use a página oficial abaixo."}
            </Notice>
          )}
          {result.status === "unavailable" && (
            <Notice variant="info" title="Download indisponível.">
              {result.message} Use a página oficial abaixo.
            </Notice>
          )}
          {done && (
            <>
              <Notice variant="safe" title="Download concluído e assinatura digital válida.">
                Assinado por <strong>{done.signer}</strong>. O instalador ainda não foi executado.
              </Notice>
              <dl className="kv">
                <dt>Arquivo</dt>
                <dd className="mono">{done.path}</dd>
                <dt>Tamanho</dt>
                <dd>{formatBytes(done.bytes, 1)}</dd>
                <dt>SHA-256</dt>
                <dd className="mono" style={{ overflowWrap: "anywhere" }}>{done.sha256}</dd>
              </dl>
            </>
          )}
          <ul className="action-list">
            <li className="action-row action-row--stack">
              <div className="action-row__main">
                <div className="action-row__title">
                  <strong>{ANYDESK_PAGE.name}</strong>
                  <Badge kind="neutral">Alternativa</Badge>
                </div>
                <p className="action-row__desc action-row__url mono">{ANYDESK_PAGE.url}</p>
              </div>
              <ExternalLinkActions url={ANYDESK_PAGE.url} name={ANYDESK_PAGE.name} validate={validateAnydeskLink} desktopLinkId={ANYDESK_PAGE.id} />
            </li>
          </ul>
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="Como instalar e usar" icon="list">
          <ol className="source-list">
            {INSTALL_STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="source-list__num">{i + 1}</span>
                <div>
                  <div className="source-list__title">
                    <strong>{s.title}</strong>
                  </div>
                  <div className="source-list__detail">{s.detail}</div>
                </div>
              </li>
            ))}
          </ol>
        </Panel>

        <Panel title="Segurança no acesso remoto" icon="shield">
          <ul className="doc-list">
            {SAFETY_TIPS.map((t) => (
              <li key={t}>
                <Icon name="shield" size={14} />
                {t}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />

      <ConfirmDialog
        open={confirm}
        icon="download"
        title="Baixar o instalador do AnyDesk?"
        message={`O app vai baixar o instalador (cerca de 8 MB) de download.anydesk.com e salvá-lo em Downloads\\JP Windows Toolkit, conferindo a assinatura digital de "${ANYDESK_SIGNER}". Nada será instalado nem executado.`}
        confirmLabel="Baixar"
        onConfirm={() => void download()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
