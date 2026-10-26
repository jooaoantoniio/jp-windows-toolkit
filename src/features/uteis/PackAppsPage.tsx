import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../components/common/ConfirmDialog";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { ExternalLinkActions } from "../../components/feature/ExternalLinkActions";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { RulesPanels } from "../../components/feature/RulesPanels";
import { APP_CATALOG, validateAppLink } from "../../data/appCatalog";
import { findInstalled, PACK_APPS } from "../../data/packApps";
import { UTILITY_TOOLS } from "../../data/utilityTools";
import { cancelPackInstall, installPack, type InstallResult, type InstallStatus } from "../../packapps/api";
import { listPrograms } from "../../programs/api";
import { loadPrograms, type ProgramReadState } from "../../programs/inventory";
import { useSessionState } from "../../lib/sessionState";
import { useLog } from "../../logging/LogProvider";
import "../manutencao/manutencao.css";
import "./uteis.css";

const RESULT_TEXT: Record<InstallStatus, { label: string; kind: "ok" | "real" | "error" | "warn" | "neutral" }> = {
  installed: { label: "Instalado", kind: "ok" },
  "already-installed": { label: "Já estava instalado", kind: "real" },
  failed: { label: "Falhou", kind: "error" },
  cancelled: { label: "Cancelado", kind: "warn" },
  skipped: { label: "Ignorado", kind: "neutral" },
};

export function PackAppsPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const spec = UTILITY_TOOLS[feature.id];
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const [programs, setPrograms] = useSessionState<ProgramReadState>("d1.programs", { status: "never" });
  const [selected, setSelected] = useSessionState<string[]>("d1.selected", PACK_APPS.map((p) => p.appId));
  const [outcome, setOutcome] = useSessionState<InstallResult | { status: "never" }>("d1.outcome", { status: "never" });
  const [loading, setLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      setPrograms(await loadPrograms(listPrograms, logger, prefix));
    } finally {
      setLoading(false);
    }
  };

  // A leitura dos programas instalados é rápida e somente leitura: roda ao abrir a tela (uma vez por sessão).
  useEffect(() => {
    if (desktop && programs.status === "never") void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  const inventory = programs.status === "ok" ? programs.report.programs : null;
  const stateOf = (appId: string) => (inventory ? findInstalled(appId, inventory) : null);
  // Só instala o que está marcado e NÃO está instalado (sem inventário, não se afirma nada: nada é instalado).
  const toInstall = PACK_APPS.filter((p) => selected.includes(p.appId) && stateOf(p.appId)?.installed === false);
  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const nameOf = (id: string) => APP_CATALOG[id]?.name ?? id;

  const install = async () => {
    setConfirm(false);
    setInstalling(true);
    logger.info(`${prefix} Instalação iniciada: ${toInstall.map((p) => nameOf(p.appId)).join(", ")}.`, { operation: feature.id });
    try {
      const r = await installPack(toInstall.map((p) => p.appId));
      setOutcome(r);
      if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else if (r.status === "unavailable") logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
      else {
        const ok = r.result.apps.filter((a) => a.status === "installed").length;
        logger.success(`${prefix} Instalação ${r.result.cancelled ? "cancelada" : "concluída"}: ${ok} de ${r.result.apps.length} programa(s) instalado(s).`, { operation: feature.id });
      }
      setPrograms(await loadPrograms(listPrograms, logger, prefix));
    } finally {
      setInstalling(false);
    }
  };

  const done = outcome.status === "ok" ? outcome.result : null;

  return (
    <div className="stack">
      <Notice variant="warn" title="Instala programas de terceiros, só os marcados e depois de confirmar.">
        A instalação usa o winget, o gerenciador de pacotes da Microsoft: ele baixa o instalador do fabricante e confere o hash antes de
        executar, em modo silencioso. Programas já instalados não são reinstalados. Exige o app aberto como administrador.
      </Notice>

      {spec.warnings.map((w) => (
        <Notice key={w.title} variant={w.variant} title={w.title}>
          {w.body}
        </Notice>
      ))}

      <Panel
        title="Programas do pacote"
        icon="package"
        badge={inventory ? <Badge kind="real">Verificado no sistema</Badge> : <Badge kind="pending">{loading ? "Verificando…" : "Não verificado"}</Badge>}
        actions={
          desktop ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()} disabled={loading || installing} aria-busy={loading}>
                <Icon name="refresh" size={13} />
                {loading ? "Verificando…" : "Verificar instalados"}
              </button>
              {installing ? (
                <button type="button" className="btn btn-sm" onClick={() => void cancelPackInstall()}>
                  <Icon name="xCircle" size={13} />
                  Cancelar restantes
                </button>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirm(true)} disabled={loading || toInstall.length === 0}>
                  <Icon name="download" size={13} />
                  Instalar selecionados{toInstall.length > 0 ? ` (${toInstall.length})` : ""}
                </button>
              )}
            </>
          ) : (
            <PendingAction size="sm" icon="download" label="Instalar selecionados" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {programs.status === "error" && (
            <Notice variant="warn" title="Não foi possível verificar os programas instalados.">
              {programs.message} Sem essa verificação, nenhuma instalação é oferecida.
            </Notice>
          )}
          {programs.status === "unavailable" && (
            <Notice variant="info" title="Verificação indisponível.">
              {programs.message}
            </Notice>
          )}
          {installing && (
            <Notice variant="info" title="Instalando…">
              Um programa por vez; cada um pode levar alguns minutos. Não feche o app. "Cancelar restantes" deixa o programa atual terminar e não instala os próximos.
            </Notice>
          )}
          <ul className="app-list">
            {PACK_APPS.map(({ appId, wingetId }) => {
              const app = APP_CATALOG[appId];
              const st = stateOf(appId);
              const result = done?.apps.find((a) => a.id === appId);
              return (
                <li key={appId} className="app-row">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={selected.includes(appId) && st?.installed !== true}
                    onChange={() => toggle(appId)}
                    disabled={installing || st === null || st.installed}
                    aria-label={`Selecionar ${app.name}`}
                  />
                  <div className="app-row__main">
                    <div className="app-row__title">
                      <strong>{app.name}</strong>
                      <span className="app-row__publisher">{app.publisher}</span>
                    </div>
                    <div className="app-row__meta">
                      {st === null ? (
                        <Badge kind="pending">Não verificado</Badge>
                      ) : st.installed ? (
                        <Badge kind="real">Instalado{st.version ? ` · v${st.version}` : ""}</Badge>
                      ) : (
                        <Badge kind="ok">Não instalado</Badge>
                      )}
                      {result && <Badge kind={RESULT_TEXT[result.status].kind}>{RESULT_TEXT[result.status].label}</Badge>}
                    </div>
                    <div className="app-row__license">Licença: {app.license}</div>
                    <div className="app-row__url mono">winget: {wingetId}</div>
                    {result?.status === "failed" && result.message && <div className="text-small text-dim">{result.message}</div>}
                  </div>
                  <ExternalLinkActions url={app.officialUrl} name={app.name} validate={(url) => validateAppLink(app, url)} desktopLinkId={app.id} />
                </li>
              );
            })}
          </ul>
          {outcome.status === "error" && (
            <Notice
              variant="warn"
              title={outcome.code === "ELEVATION_REQUIRED" ? "Abra o app como administrador." : outcome.code === "WINGET_MISSING" ? "O winget não foi encontrado." : "Não foi possível instalar."}
            >
              {outcome.message}
            </Notice>
          )}
          {done && (
            <Notice variant={done.apps.every((a) => a.status === "installed" || a.status === "already-installed") ? "safe" : "warn"} title={done.cancelled ? "Instalação cancelada." : "Instalação concluída."}>
              {done.apps.filter((a) => a.status === "installed").length} de {done.apps.length} programa(s) instalado(s). Confira o resultado de cada um acima; os programas
              já instalados foram detectados de novo no sistema.
            </Notice>
          )}
        </div>
      </Panel>

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />

      <ConfirmDialog
        open={confirm}
        icon="download"
        title="Instalar os programas selecionados?"
        message={`Serão instalados pelo winget: ${toInstall.map((p) => nameOf(p.appId)).join(", ")}. Cada instalador é baixado do fabricante e verificado pelo winget, e roda em modo silencioso. Feche os programas abertos e mantenha o computador ligado.`}
        confirmLabel="Instalar"
        onConfirm={() => void install()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
