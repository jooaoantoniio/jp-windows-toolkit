import { useEffect, useState } from "react";
import { changeEditionToPro, openActivationSettings, tryOnlineActivation, type ActivationResult, type EditionResult } from "../activation/api";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { PendingAction } from "../../../core/components/feature/PendingAction";
import { RulesPanels } from "../../../core/components/feature/RulesPanels";
import { MAINTENANCE_TOOL_SPECS } from "../../../core/catalog/maintenanceActions";
import { readLicense } from "../../../core/services/license/api";
import { loadLicense, remainingText, statusDetail, STATUS_META, type LicenseReadState } from "../../../core/services/license/view";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import "../../../core/styles/pages/sistema.css";
import "../../../core/styles/pages/manutencao.css";

const NA = <span className="text-dim">—</span>;

const OFFICIAL_PATHS = [
  "Configurações > Sistema > Ativação.",
  "Solução de Problemas de Ativação (na mesma página), útil após troca de hardware.",
  "Entrar com a conta Microsoft vinculada à licença digital.",
  "Inserir uma chave de produto legítima pelo próprio Windows.",
];

export function AtivarWindowsPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const spec = MAINTENANCE_TOOL_SPECS[feature.id];
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  // Compartilha a leitura com o B4 (mesma licença, mesma sessão).
  const [read, setRead] = useSessionState<LicenseReadState>("b4.read", { status: "never" });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<null | "settings" | "activate" | "edition">(null);
  const [confirm, setConfirm] = useState<null | "activate" | "edition">(null);
  const [edition, setEdition] = useSessionState<EditionResult | { status: "never" }>("c4.edition", { status: "never" });
  const [attempt, setAttempt] = useSessionState<ActivationResult | { status: "never" }>("c4.attempt", { status: "never" });

  const refresh = async () => {
    setLoading(true);
    try {
      setRead(await loadLicense(readLicense, logger, prefix));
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
  const activated = l?.status === "licensed";

  const openSettings = async () => {
    setBusy("settings");
    const r = await openActivationSettings();
    setBusy(null);
    if (r.status === "ok") logger.info(`${prefix} Configurações > Ativação aberta.`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  const upgrade = async () => {
    setConfirm(null);
    setBusy("edition");
    logger.warning(`${prefix} Troca de edição Home → Pro solicitada (chave genérica; NÃO ativa o Windows).`, { operation: feature.id });
    try {
      const r = await changeEditionToPro();
      setEdition(r);
      if (r.status === "ok") logger.warning(`${prefix} O assistente de troca de edição do Windows foi iniciado. O computador pode reiniciar; depois, confira a edição e a ativação.`, { operation: feature.id });
      else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(null);
    }
  };

  const activate = async () => {
    setConfirm(null);
    setBusy("activate");
    logger.info(`${prefix} Pedido de ativação online enviado ao Windows.`, { operation: feature.id });
    try {
      const r = await tryOnlineActivation();
      setAttempt(r);
      if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else if (r.status === "unavailable") logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
      // O resultado de verdade é o estado da licença depois do pedido.
      const after = await loadLicense(readLicense, logger, prefix);
      setRead(after);
      if (r.status === "ok") {
        if (after.status === "ok" && after.license.status === "licensed") logger.success(`${prefix} O Windows está ativado.`, { operation: feature.id });
        else logger.warning(`${prefix} O Windows continua sem ativação. Veja a mensagem do Windows na tela.`, { operation: feature.id });
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack">
      <Notice variant="warn" title="Somente ativação oficial.">
        Aqui só existe a ativação oficial da Microsoft: a licença digital vinculada ao hardware ou à conta, ou uma chave legítima
        digitada por você nas Configurações do Windows. Scripts de ativação de terceiros, emuladores KMS e qualquer forma de bypass
        não são e não serão suportados. A chave de produto nunca é lida, exibida ou registrada.
      </Notice>

      <Panel
        title="Estado da licença"
        icon="key"
        badge={meta ? <Badge kind={meta.kind}>{meta.label}</Badge> : <Badge kind="pending">{loading ? "Verificando…" : "Não lida"}</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()} disabled={loading || busy !== null} aria-busy={loading}>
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
          {l && meta && (
            <>
              <Notice variant={activated ? "safe" : "warn"} title={meta.title}>
                {statusDetail(l)}
              </Notice>
              <dl className="kv">
                <dt>Edição</dt>
                <dd>{l.productName ?? NA}</dd>
                <dt>Ativação</dt>
                <dd>
                  <Badge kind={meta.kind}>{meta.label}</Badge>
                  {left && <span className="text-dim text-small"> · restam {left}</span>}
                </dd>
                <dt>Canal da licença</dt>
                <dd>{l.channel ?? NA}</dd>
                <dt>Chave no firmware</dt>
                <dd>{l.firmwareKey === null ? NA : l.firmwareKey ? "Detectada (OEM)" : "Não detectada"}</dd>
                <dt>Chave de produto</dt>
                <dd className="text-dim">Nunca exibida</dd>
              </dl>
            </>
          )}
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="Ações" icon="rocket">
          <div className="stack">
            <ul className="action-list">
              <li className="action-row action-row--stack">
                <div className="action-row__main">
                  <div className="action-row__title">
                    <strong>Abrir Configurações &gt; Ativação</strong>
                    <Badge kind="ok">Consulta</Badge>
                  </div>
                  <p className="action-row__desc">Abre a página oficial do Windows, onde ficam a Solução de Problemas e a entrada de chave.</p>
                </div>
                {desktop ? (
                  <button type="button" className="btn btn-sm" onClick={() => void openSettings()} disabled={busy !== null}>
                    <Icon name="rocket" size={13} />
                    {busy === "settings" ? "Abrindo…" : "Abrir"}
                  </button>
                ) : (
                  <PendingAction size="sm" icon="rocket" label="Abrir" reason="disponível apenas no aplicativo desktop." />
                )}
              </li>
              <li className="action-row action-row--stack kind-alteracao">
                <div className="action-row__main">
                  <div className="action-row__title">
                    <strong>Tentar ativação online oficial</strong>
                    <Badge kind="warn">Alteração</Badge>
                    <Badge kind="warn">Administrador</Badge>
                    <Badge kind="neutral">Confirmação</Badge>
                  </div>
                  <p className="action-row__desc">
                    Pede ao Windows que ative pela internet com a licença que já está neste computador. Não instala chave nem usa KMS.
                  </p>
                </div>
                {desktop ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirm("activate")} disabled={busy !== null || activated}>
                    <Icon name="key" size={13} />
                    {busy === "activate" ? "Ativando…" : activated ? "Já ativado" : "Tentar ativar"}
                  </button>
                ) : (
                  <PendingAction size="sm" icon="key" label="Tentar ativar" reason="disponível apenas no aplicativo desktop." />
                )}
              </li>
              <li className="action-row action-row--stack kind-instalacao">
                <div className="action-row__main">
                  <div className="action-row__title">
                    <strong>Alterar edição: Windows Home → Pro</strong>
                    <Badge kind="error">Alteração do sistema</Badge>
                    <Badge kind="warn">Administrador</Badge>
                    <Badge kind="neutral">Confirmação</Badge>
                  </div>
                  <p className="action-row__desc">
                    Usa a chave genérica de troca de edição publicada pela Microsoft. Ela <strong>não ativa</strong> o Windows: depois da troca é
                    preciso uma licença Pro válida. Só funciona em Windows Home; pode reiniciar o computador.
                  </p>
                </div>
                {desktop ? (
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirm("edition")} disabled={busy !== null || l?.editionId === "Professional"}>
                    <Icon name="alert" size={13} />
                    {busy === "edition" ? "Iniciando…" : l?.editionId === "Professional" ? "Já é Pro" : "Alterar para Pro"}
                  </button>
                ) : (
                  <PendingAction size="sm" icon="alert" label="Alterar para Pro" reason="disponível apenas no aplicativo desktop." />
                )}
              </li>
            </ul>
            {edition.status === "error" && (
              <Notice variant="warn" title={edition.code === "ELEVATION_REQUIRED" ? "Abra o app como administrador." : edition.code === "ALREADY_PRO" ? "Já está no Windows Pro." : "Não foi possível alterar a edição."}>
                {edition.message}
              </Notice>
            )}
            {edition.status === "ok" && (
              <Notice variant="warn" title="Troca de edição iniciada.">
                O assistente do Windows foi aberto e o computador pode reiniciar. Quando voltar, use "Verificar novamente" para conferir a edição e a
                ativação. O Windows Pro continua sem ativação até haver uma licença válida.
              </Notice>
            )}
            {busy === "activate" && (
              <Notice variant="info" title="Ativando…">
                O Windows contata a Microsoft. Pode levar até alguns minutos; não feche o app.
              </Notice>
            )}
            {attempt.status === "error" && (
              <Notice variant="warn" title={attempt.code === "ELEVATION_REQUIRED" ? "Abra o app como administrador." : "Não foi possível pedir a ativação."}>
                {attempt.message}
              </Notice>
            )}
            {attempt.status === "ok" && (
              <Notice variant={activated ? "safe" : "warn"} title={activated ? "O Windows está ativado." : "O Windows continua sem ativação."}>
                {attempt.attempt.message ? `Resposta do Windows: ${attempt.attempt.message}` : "O Windows não enviou mensagem."}
                {!activated && " Confira a conexão com a internet e se a licença é válida para esta edição; depois use a Solução de Problemas de Ativação."}
              </Notice>
            )}
          </div>
        </Panel>

        <Panel title="Caminhos oficiais" icon="checkCircle">
          <ol className="doc-steps">
            {OFFICIAL_PATHS.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        </Panel>
      </div>

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />

      <ConfirmDialog
        open={confirm === "edition"}
        danger
        icon="alert"
        title="Alterar o Windows Home para Pro?"
        message="O Windows iniciará a troca de edição com a chave genérica da Microsoft. Isso NÃO ativa o Windows: será preciso uma licença Pro válida depois. O computador pode reiniciar durante o processo, então salve o trabalho e feche os programas. A troca não é desfeita pelo app."
        confirmLabel="Alterar para Pro"
        onConfirm={() => void upgrade()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "activate"}
        icon="key"
        title="Tentar a ativação online oficial?"
        message="O Windows vai contatar a Microsoft e tentar ativar com a licença que já existe neste computador. Nenhuma chave é instalada. Se não houver licença válida, nada muda."
        confirmLabel="Tentar ativar"
        onConfirm={() => void activate()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
