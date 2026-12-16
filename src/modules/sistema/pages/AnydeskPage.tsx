import { useState } from "react";
import { downloadAnydesk, openAnydeskFolder, type DownloadResult } from "../anydesk/api";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { EmbeddedProgramPanel } from "../../../core/components/feature/EmbeddedProgramPanel";
import { ExternalLinkActions } from "../../../core/components/feature/ExternalLinkActions";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { PendingAction } from "../../../core/components/feature/PendingAction";
import { ANYDESK_PAGE, ANYDESK_SIGNER, INSTALL_DONE, INSTALL_STEPS, validateAnydeskLink } from "../data/anydesk";
import { formatBytes } from "../../../core/lib/format";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import "../../../core/styles/pages/sistema.css";
import "../../../core/styles/pages/manutencao.css";

export function AnydeskPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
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
      <EmbeddedProgramPanel id="anydesk" />

      <Panel
        title="Baixar o AnyDesk (site oficial, versão mais recente)"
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

      <Panel title="Como instalar e usar" icon="list">
        <ol className="source-list">
          {INSTALL_STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="source-list__num">{i + 1}</span>
              <div>
                <div className="source-list__title">
                  <strong>{s.title}</strong>
                </div>
                {s.lines && (
                  <ul className="anydesk-options">
                    {s.lines.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ol>
        <p className="anydesk-done">{INSTALL_DONE}</p>
      </Panel>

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
