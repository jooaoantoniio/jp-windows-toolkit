import { useEffect, useState } from "react";
import { markChecklistDone } from "../../../core/checklist/store";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { ExternalLinkActions } from "../../../core/components/feature/ExternalLinkActions";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { PendingAction } from "../../../core/components/feature/PendingAction";
import { RulesPanels } from "../../../core/components/feature/RulesPanels";
import { APP_CATALOG, validateAppLink } from "../../../core/catalog/appCatalog";
import { findInstalled, PACK_APPS, PACK_INSTALLER_SIGNERS } from "../../../core/services/packapps/packApps";
import { UTILITY_TOOLS } from "../../../core/catalog/utilityTools";
import { formatBytes } from "../../../core/lib/format";
import {
  cancelPackInstall,
  downloadPackInstaller,
  installPack,
  runPackInstaller,
  type InstallResult,
  type InstallStatus,
  type PackDownloadResult,
  type PackRunResult,
} from "../../../core/services/packapps/api";
import { listPrograms } from "../../../core/services/programs/api";
import { loadPrograms, type ProgramReadState } from "../../../core/services/programs/inventory";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import "../../../core/styles/pages/manutencao.css";
import "../../../core/styles/pages/uteis.css";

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
  // Instalador oficial alternativo (só programas de PACK_INSTALLER_SIGNERS): resultado por programa e confirmação pendente.
  const [downloads, setDownloads] = useSessionState<Record<string, PackDownloadResult>>("d1.downloads", {});
  const [runs, setRuns] = useSessionState<Record<string, PackRunResult>>("d1.runs", {});
  const [installerBusy, setInstallerBusy] = useState<null | { kind: "download" | "run"; id: string }>(null);
  const [installerConfirm, setInstallerConfirm] = useState<null | { kind: "download" | "run"; id: string }>(null);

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
        // Checklist da formatação: só quando TODOS os programas escolhidos foram instalados.
        if (!r.result.cancelled && r.result.apps.length > 0 && ok === r.result.apps.length) markChecklistDone("instalar-programas");
      }
      setPrograms(await loadPrograms(listPrograms, logger, prefix));
    } finally {
      setInstalling(false);
    }
  };

  const downloadInstaller = async (id: string) => {
    setInstallerConfirm(null);
    setInstallerBusy({ kind: "download", id });
    try {
      const r = await downloadPackInstaller(id);
      setDownloads({ ...downloads, [id]: r });
      // Um novo download invalida o resultado da execução anterior.
      setRuns(Object.fromEntries(Object.entries(runs).filter(([key]) => key !== id)));
      if (r.status === "ok") logger.success(`${prefix} Instalador oficial de ${nameOf(id)} baixado e assinatura conferida (${r.download.signer}): ${r.download.path}`, { operation: feature.id });
      else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setInstallerBusy(null);
    }
  };

  const runInstaller = async (id: string) => {
    setInstallerConfirm(null);
    setInstallerBusy({ kind: "run", id });
    try {
      const r = await runPackInstaller(id);
      setRuns({ ...runs, [id]: r });
      if (r.status === "ok") logger.info(`${prefix} Instalador de ${nameOf(id)} aberto. Conclua a instalação e use "Verificar instalados".`, { operation: feature.id });
      else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setInstallerBusy(null);
    }
  };

  const done = outcome.status === "ok" ? outcome.result : null;
  const anyBusy = installing || installerBusy !== null;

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
                    {PACK_INSTALLER_SIGNERS[appId] && st?.installed === false && desktop && (
                      <InstallerBlock
                        name={app.name}
                        download={downloads[appId]}
                        run={runs[appId]}
                        busy={installerBusy?.id === appId ? installerBusy.kind : null}
                        disabled={anyBusy || loading}
                        onDownload={() => setInstallerConfirm({ kind: "download", id: appId })}
                        onRun={() => setInstallerConfirm({ kind: "run", id: appId })}
                      />
                    )}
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
      <ConfirmDialog
        open={installerConfirm?.kind === "download"}
        icon="download"
        title={`Baixar o instalador oficial de ${installerConfirm ? nameOf(installerConfirm.id) : ""}?`}
        message="O app vai baixar o instalador completo (cerca de 85 MB) direto do site do fabricante, salvá-lo em Downloads\JP Windows Toolkit e conferir a assinatura digital. Nada será instalado nem executado agora."
        confirmLabel="Baixar"
        onConfirm={() => installerConfirm && void downloadInstaller(installerConfirm.id)}
        onCancel={() => setInstallerConfirm(null)}
      />
      <ConfirmDialog
        open={installerConfirm?.kind === "run"}
        icon="rocket"
        title={`Executar o instalador de ${installerConfirm ? nameOf(installerConfirm.id) : ""}?`}
        message="O app vai reconferir a assinatura do instalador e abri-lo. A instalação continua na janela do próprio instalador, onde você escolhe as opções. Revise cada tela e desmarque ofertas de software adicional."
        confirmLabel="Executar o instalador"
        onConfirm={() => installerConfirm && void runInstaller(installerConfirm.id)}
        onCancel={() => setInstallerConfirm(null)}
      />
    </div>
  );
}

interface InstallerBlockProps {
  name: string;
  download: PackDownloadResult | undefined;
  run: PackRunResult | undefined;
  busy: null | "download" | "run";
  disabled: boolean;
  onDownload: () => void;
  onRun: () => void;
}

/** Instalador oficial alternativo de um programa: usado quando o winget recusa por hash desatualizado. */
function InstallerBlock({ name, download, run, busy, disabled, onDownload, onRun }: InstallerBlockProps) {
  const dl = download?.status === "ok" ? download.download : null;
  return (
    <div className="stack" style={{ marginTop: 8 }}>
      <p className="text-small text-dim" style={{ margin: 0 }}>
        Se o winget recusar a instalação (hash desatualizado no catálogo dele), use o instalador oficial do fabricante: o app baixa, confere a assinatura digital e,
        se você pedir, abre o instalador.
      </p>
      <div className="toolbar">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDownload} disabled={disabled} aria-busy={busy === "download"}>
          <Icon name="download" size={13} />
          {busy === "download" ? "Baixando…" : dl ? "Baixar novamente o instalador oficial" : "Baixar instalador oficial"}
        </button>
        {dl && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onRun} disabled={disabled}>
            <Icon name="rocket" size={13} />
            {busy === "run" ? "Abrindo…" : "Executar o instalador"}
          </button>
        )}
      </div>
      {busy === "download" && (
        <Notice variant="info" title="Baixando o instalador…">
          São cerca de 85 MB, direto do site do fabricante. Em seguida o app confere a assinatura digital.
        </Notice>
      )}
      {download?.status === "error" && (
        <Notice variant="warn" title={download.code === "VERIFICATION_FAILED" ? "O arquivo baixado foi recusado." : `Não foi possível baixar o instalador de ${name}.`}>
          {download.message}
        </Notice>
      )}
      {dl && (
        <Notice variant="safe" title="Instalador baixado e assinatura digital válida.">
          Assinado por <strong>{dl.signer}</strong> ({formatBytes(dl.bytes, 1)}). Ainda não foi executado. Arquivo: <span className="mono">{dl.path}</span>
        </Notice>
      )}
      {run?.status === "ok" && (
        <Notice variant="info" title="Instalador aberto.">
          Conclua a instalação na janela do instalador e depois clique em "Verificar instalados".
        </Notice>
      )}
      {run?.status === "error" && (
        <Notice variant="warn" title={run.code === "UNTRUSTED" ? "O instalador não foi executado." : "Não foi possível abrir o instalador."}>
          {run.message}
        </Notice>
      )}
    </div>
  );
}
