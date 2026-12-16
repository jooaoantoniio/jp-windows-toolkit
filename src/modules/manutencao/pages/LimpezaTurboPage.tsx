import { useState } from "react";
import { Icon } from "../../../core/components/common/Icon";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { RulesPanels } from "../../../core/components/feature/RulesPanels";
import { runCleanupScript, type ApiResult } from "../cleanup/api";
import { MAINTENANCE_TOOL_SPECS } from "../../../core/catalog/maintenanceActions";
import { openTool } from "../../../core/lib/navigation";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import "../../../core/styles/pages/sistema.css";
import "../../../core/styles/pages/manutencao.css";

function errorTitle(code: string, fallback: string): string {
  return code === "ELEVATION_REQUIRED" ? "Abra o app como administrador." : fallback;
}

/**
 * C1 — Limpeza Completa (script `limpeza.bat`). A limpeza medida por categoria e a otimização das unidades
 * (TRIM/desfragmentação) ficam só na F4 — Limpeza de Sistema (aba Desempenho), que usa o mesmo backend.
 */
export function LimpezaTurboPage() {
  const logger = useLog();
  const { feature } = useCurrentFeature();
  const spec = MAINTENANCE_TOOL_SPECS[feature.id];
  const prefix = `[${feature.code}]`;

  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [scriptResult, setScriptResult] = useSessionState<ApiResult<null> | { status: "never" }>("c1.script", { status: "never" });

  const runScript = async () => {
    setConfirm(false);
    setBusy(true);
    logger.info(`${prefix} Script de limpeza iniciado.`, { operation: feature.id });
    try {
      const r = await runCleanupScript();
      setScriptResult(r);
      if (r.status === "error") logger.error(`${prefix} Falha no script de limpeza: ${r.message}`, { operation: feature.id });
      else if (r.status === "ok") logger.success(`${prefix} Script de limpeza finalizado.`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <Panel
        title="Limpeza de arquivos (script)"
        icon="broom"
        badge={busy ? <Badge kind="pending">Executando…</Badge> : scriptResult.status === "ok" ? <Badge kind="ok">Concluído</Badge> : <Badge kind="warn">Admin recomendado</Badge>}
        actions={
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirm(true)} disabled={busy} aria-busy={busy}>
            <Icon name="broom" size={13} />
            {busy ? "Executando…" : "Executar limpeza"}
          </button>
        }
      >
        <div className="stack">
          <p className="text-dim text-small" style={{ margin: 0 }}>
            Executa o script de limpeza de temporários (V4.2) em uma janela de console: Lixeira, Temp e logs do Windows, Prefetch, caches de
            navegadores (Edge, Chrome, Firefox, Vivaldi, Brave), Adobe, Spotify, OneDrive e TeamViewer, em todos os perfis de usuário.
            Favoritos, senhas, histórico e cookies dos navegadores não são apagados.
          </p>
          <Notice variant="warn" title="O script também faz estas alterações:">
            <ul className="doc-list">
              <li>Fecha Edge, Chrome, Firefox, Vivaldi, Brave e OneDrive (salve o que estiver aberto).</li>
              <li>Desativa a hibernação (remove o hiberfil.sys).</li>
              <li>Reinicia o Explorer (a tela pode piscar).</li>
              <li>Esvazia a Lixeira e apaga o Prefetch.</li>
            </ul>
          </Notice>
          {busy && (
            <Notice variant="info" title="Executando o script…">
              Acompanhe na janela de console que foi aberta. Ao final, pressione uma tecla nela para fechar.
            </Notice>
          )}
          {scriptResult.status === "error" && (
            <Notice variant="warn" title={errorTitle(scriptResult.code, "Não foi possível executar o script.")}>
              {scriptResult.message}
            </Notice>
          )}
          {scriptResult.status === "unavailable" && (
            <Notice variant="info" title="Disponível apenas no aplicativo desktop.">
              {scriptResult.message}
            </Notice>
          )}
          {scriptResult.status === "ok" && (
            <Notice variant="safe" title="Script de limpeza finalizado.">
              Confira o resultado na janela de console do script.
            </Notice>
          )}
        </div>
      </Panel>

      <Notice variant="info" title="Limpeza por categoria e otimização das unidades: F4 — Limpeza de Sistema.">
        <p style={{ margin: 0 }}>
          Para escolher o que limpar com o tamanho medido antes, esvaziar a Lixeira só com autorização ou fazer TRIM (SSD) e desfragmentação (HD),
          use a F4, na aba Desempenho.
        </p>
        <div className="toolbar" style={{ marginTop: "var(--space-2, 8px)" }}>
          <button type="button" className="btn btn-sm" onClick={() => openTool("desempenho-limpeza")}>
            <Icon name="broom" size={13} />
            Abrir a Limpeza de Sistema (F4)
          </button>
        </div>
      </Notice>

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />

      <Panel title="Pré-requisitos" icon="checkCircle" collapsible>
        <ul className="doc-list">
          {spec.prerequisites.map((p) => (
            <li key={p}>
              <Icon name="check" size={14} />
              {p}
            </li>
          ))}
        </ul>
      </Panel>

      <ConfirmDialog
        open={confirm}
        danger
        icon="broom"
        title="Executar o script de limpeza?"
        message="O script apaga temporários, caches e logs de TODOS os perfis de usuário, esvazia a Lixeira, apaga o Prefetch, fecha navegadores e o OneDrive, desativa a hibernação e reinicia o Explorer. Salve seu trabalho antes. Esta ação não pode ser desfeita."
        confirmLabel="Executar"
        onConfirm={() => void runScript()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
