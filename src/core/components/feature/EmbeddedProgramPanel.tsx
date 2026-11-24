import { useState } from "react";
import { EMBEDDED_PROGRAMS, type EmbeddedId } from "../../embedded/embeddedPrograms";
import { openEmbeddedProgram, type OpenResult } from "../../embedded/api";
import { formatBytes } from "../../lib/format";
import { useLog } from "../../logging/LogProvider";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { Icon } from "../common/Icon";
import { Badge } from "./Badge";
import { useCurrentFeature } from "./FeatureContext";
import { Notice } from "./Notice";
import { Panel } from "./Panel";
import { PendingAction } from "./PendingAction";

/** Painel de um programa incluído no app: um botão que grava a cópia, confere a assinatura e abre. */
export function EmbeddedProgramPanel({ id }: { id: EmbeddedId }) {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const program = EMBEDDED_PROGRAMS[id];
  const desktop = runtime === "tauri";
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<OpenResult | null>(null);

  const open = async () => {
    setConfirm(false);
    setBusy(true);
    try {
      const r = await openEmbeddedProgram(id);
      setResult(r);
      const prefix = `[${feature.code}]`;
      if (r.status === "ok") logger.success(`${prefix} ${program.name} aberto (assinado por ${r.opened.signer}): ${r.opened.path}`, { operation: feature.id });
      else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title={`${program.name} (incluído no programa)`}
      icon="rocket"
      badge={<Badge kind="ok">Offline · v{program.version}</Badge>}
      actions={
        desktop ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirm(true)} disabled={busy} aria-busy={busy}>
            <Icon name="rocket" size={13} />
            {busy ? "Abrindo…" : `Abrir ${program.name}`}
          </button>
        ) : (
          <PendingAction size="sm" icon="rocket" label={`Abrir ${program.name}`} reason="disponível apenas no aplicativo desktop." />
        )
      }
    >
      <div className="stack">
        <p className="text-dim text-small" style={{ margin: 0 }}>
          {program.description} Ao abrir, o app grava a cópia em Downloads\JP Windows Toolkit, confere a assinatura digital de "{program.signer}" e só então abre o programa.
        </p>
        {result?.status === "ok" && (
          <Notice variant="info" title={`${program.name} aberto.`}>
            Assinado por <strong>{result.opened.signer}</strong> ({formatBytes(result.opened.bytes, 1)}
            {result.opened.version ? ` · versão ${result.opened.version}` : ""}). Cópia verificada em: <span className="mono">{result.opened.path}</span>
          </Notice>
        )}
        {result?.status === "error" && (
          <Notice variant="warn" title={result.code === "VERIFICATION_FAILED" ? "O arquivo foi recusado." : `Não foi possível abrir o ${program.name}.`}>
            {result.message}
          </Notice>
        )}
        {result?.status === "unavailable" && (
          <Notice variant="info" title="Disponível apenas no aplicativo desktop.">
            {result.message}
          </Notice>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        icon="rocket"
        title={`Abrir o ${program.name}?`}
        message={`O app vai gravar a cópia incluída (${program.name} ${program.version}) em Downloads\\JP Windows Toolkit, conferir a assinatura digital de "${program.signer}" e abrir o programa. Se a assinatura não for válida, o arquivo é apagado e nada é aberto.`}
        confirmLabel="Abrir"
        onConfirm={() => void open()}
        onCancel={() => setConfirm(false)}
      />
    </Panel>
  );
}
