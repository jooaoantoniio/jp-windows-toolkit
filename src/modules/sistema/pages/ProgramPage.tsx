import { useEffect, useState } from "react";
import { checkApp, launchApp, type AppLocation, type AppResult } from "../appkit/api";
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
import { PROGRAM_PAGES } from "../data/programPages";
import { UTILITY_TOOLS } from "../../../core/catalog/utilityTools";
import { installPack, type InstallResult } from "../../../core/services/packapps/api";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import "../../../core/styles/pages/manutencao.css";
import "../../../core/styles/pages/uteis.css";

const LOCATION_TEXT: Record<AppLocation, string> = {
  "program-files": "instalado (Arquivos de Programas)",
  "app-downloads": "baixado pelo app (Downloads\\JP Windows Toolkit)",
  downloads: "pasta Downloads",
};

/** Tela comum dos programas de terceiros localizados e abertos pelo app (HWMonitor). */
export function ProgramPage() {
  const { feature } = useCurrentFeature();
  const config = PROGRAM_PAGES[feature.id];
  if (!config) return <p className="text-dim">Configuração deste programa não encontrada.</p>;
  return <Program key={feature.id} />;
}

function Program() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const config = PROGRAM_PAGES[feature.id];
  const spec = UTILITY_TOOLS[feature.id];
  const app = APP_CATALOG[config.appId];
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const key = (suffix: string) => `${feature.id}.${suffix}`;
  const [found, setFound] = useSessionState<AppResult | { status: "never" }>(key("check"), { status: "never" });
  const [opened, setOpened] = useSessionState<AppResult | { status: "never" }>(key("open"), { status: "never" });
  const [installed, setInstalled] = useSessionState<InstallResult | { status: "never" }>(key("install"), { status: "never" });
  const [busy, setBusy] = useState<null | "check" | "open" | "install">(null);
  const [confirm, setConfirm] = useState<null | "open" | "install">(null);

  const check = async () => {
    setBusy("check");
    try {
      const r = await checkApp(config.appId);
      setFound(r);
      if (r.status === "ok") {
        if (r.check.trusted) logger.success(`${prefix} ${config.name} encontrado${r.check.version ? ` (v${r.check.version})` : ""} com assinatura digital válida.`, { operation: feature.id });
        else if (r.check.found) logger.warning(`${prefix} Arquivo do ${config.name} encontrado, mas não confiável: ${r.check.reason ?? "assinatura não confirmada"}`, { operation: feature.id });
        else logger.info(`${prefix} ${config.name} não foi encontrado neste computador.`, { operation: feature.id });
      } else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(null);
    }
  };

  // A procura é rápida e somente leitura: roda ao abrir a tela (uma vez por sessão).
  useEffect(() => {
    if (desktop && found.status === "never") void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  const open = async () => {
    setConfirm(null);
    setBusy("open");
    try {
      const r = await launchApp(config.appId);
      setOpened(r);
      if (r.status === "ok") logger.info(`${prefix} ${config.name} aberto.`, { operation: feature.id });
      else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(null);
    }
  };

  const install = async () => {
    setConfirm(null);
    setBusy("install");
    logger.info(`${prefix} Instalação do ${config.name} pelo winget iniciada.`, { operation: feature.id });
    try {
      const r = await installPack([config.appId]);
      setInstalled(r);
      if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else if (r.status === "unavailable") logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
      else logger.info(`${prefix} Instalação do ${config.name}: ${r.result.apps[0]?.status ?? "sem resultado"}.`, { operation: feature.id });
      setFound(await checkApp(config.appId));
    } finally {
      setBusy(null);
    }
  };

  const c = found.status === "ok" ? found.check : null;
  const ready = c?.found === true && c.trusted;
  const installResult = installed.status === "ok" ? installed.result.apps[0] : null;

  return (
    <div className="stack">
      {config.danger && (
        <Notice variant="warn" title={`O app só localiza e abre o ${config.name}.`}>
          O arquivo é procurado só em locais fixos e só é aberto se tiver assinatura digital válida de "{config.signerName}". O app não lê, altera ou
          reproduz as informações do programa e nunca altera o BCD: o que o programa mostra ou faz é responsabilidade dele.
        </Notice>
      )}

      {spec.warnings.map((w) => (
        <Notice key={w.title} variant={w.variant} title={w.title}>
          {w.body}
        </Notice>
      ))}

      <Panel
        title={config.name}
        icon={config.icon}
        badge={ready ? <Badge kind="real">Pronto · assinatura válida</Badge> : c?.found ? <Badge kind="error">Arquivo não confiável</Badge> : c ? <Badge kind="ok">Não instalado</Badge> : <Badge kind="pending">{busy === "check" ? "Procurando…" : "Não verificado"}</Badge>}
        actions={
          desktop ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void check()} disabled={busy !== null} aria-busy={busy === "check"}>
                <Icon name="refresh" size={13} />
                {busy === "check" ? "Procurando…" : "Procurar novamente"}
              </button>
              {ready ? (
                <button type="button" className={`btn ${config.danger ? "btn-danger" : "btn-primary"} btn-sm`} onClick={() => setConfirm("open")} disabled={busy !== null}>
                  <Icon name={config.icon} size={13} />
                  {busy === "open" ? "Abrindo…" : `Abrir o ${config.name}`}
                </button>
              ) : (
                c?.found === false &&
                config.wingetInstall && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirm("install")} disabled={busy !== null}>
                    <Icon name="download" size={13} />
                    {busy === "install" ? "Instalando…" : `Instalar o ${config.name}`}
                  </button>
                )
              )}
            </>
          ) : (
            <PendingAction size="sm" icon={config.icon} label={`Abrir o ${config.name}`} reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {found.status === "error" && (
            <Notice variant="warn" title={`Não foi possível procurar o ${config.name}.`}>
              {found.message}
            </Notice>
          )}
          {found.status === "unavailable" && (
            <Notice variant="info" title="Verificação indisponível.">
              {found.message}
            </Notice>
          )}
          {c?.found && (
            <dl className="kv">
              <dt>Arquivo</dt>
              <dd className="mono" style={{ overflowWrap: "anywhere" }}>{c.path}</dd>
              <dt>Local</dt>
              <dd>{c.location ? LOCATION_TEXT[c.location] : "—"}</dd>
              <dt>Versão</dt>
              <dd>{c.version ?? "—"}</dd>
              <dt>Assinatura digital</dt>
              <dd>{c.trusted ? <Badge kind="ok">Válida · {config.signerName}</Badge> : <Badge kind="error">Não confiável</Badge>}</dd>
            </dl>
          )}
          {c?.found && !c.trusted && (
            <Notice variant="warn" title="Por segurança, este arquivo não será aberto.">
              {c.reason} Reinstale o {config.name} a partir da página oficial.
            </Notice>
          )}
          {c && !c.found && (
            <Notice variant="info" title={`O ${config.name} não foi encontrado neste computador.`}>
              Procurei em: {config.searchedIn}.{" "}
              {config.wingetInstall
                ? `Use "Instalar o ${config.name}" (winget, com hash conferido) ou baixe na página oficial abaixo.`
                : "Baixe e instale na página oficial abaixo (este programa não está no winget); depois use \"Procurar novamente\"."}
            </Notice>
          )}
          {busy === "install" && (
            <Notice variant="info" title={`Instalando o ${config.name}…`}>
              O winget baixa e confere o instalador. Pode levar alguns minutos.
            </Notice>
          )}
          {installed.status === "error" && (
            <Notice variant="warn" title={installed.code === "ELEVATION_REQUIRED" ? "Abra o app como administrador." : installed.code === "WINGET_MISSING" ? "O winget não foi encontrado." : `Não foi possível instalar o ${config.name}.`}>
              {installed.message}
            </Notice>
          )}
          {installResult?.status === "failed" && (
            <Notice variant="warn" title={`A instalação do ${config.name} falhou.`}>
              {installResult.message || "O winget não informou o motivo."}
            </Notice>
          )}
          {opened.status === "error" && (
            <Notice variant="warn" title={opened.code === "UNTRUSTED" ? `O ${config.name} não foi aberto.` : `Não foi possível abrir o ${config.name}.`}>
              {opened.message}
            </Notice>
          )}
          <ul className="action-list">
            <li className="action-row action-row--stack">
              <div className="action-row__main">
                <div className="action-row__title">
                  <strong>{app.name}</strong>
                  <span className="app-row__publisher">{app.publisher}</span>
                  <Badge kind="neutral">Página oficial</Badge>
                </div>
                <p className="action-row__desc action-row__url mono">{app.officialUrl}</p>
                <p className="action-row__desc">Licença: {app.license}</p>
              </div>
              <ExternalLinkActions url={app.officialUrl} name={app.name} validate={(url) => validateAppLink(app, url)} desktopLinkId={app.id} />
            </li>
          </ul>
        </div>
      </Panel>

      <Panel title={config.stepsTitle} icon="list">
        <ol className="source-list">
          {config.steps.map((s, i) => (
            <li key={s}>
              <span className="source-list__num">{i + 1}</span>
              <div>
                <div className="source-list__detail">{s}</div>
              </div>
            </li>
          ))}
        </ol>
      </Panel>

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />

      <ConfirmDialog
        open={confirm === "open"}
        danger={config.danger}
        icon={config.icon}
        title={config.openTitle}
        message={config.openMessage}
        confirmLabel={`Abrir o ${config.name}`}
        onConfirm={() => void open()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "install"}
        icon="download"
        title={`Instalar o ${config.name}?`}
        message={`O winget (Microsoft) vai baixar o ${config.name} do repositório oficial e conferir o hash do instalador. Exige o app aberto como administrador.`}
        confirmLabel="Instalar"
        onConfirm={() => void install()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
