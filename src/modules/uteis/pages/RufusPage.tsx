import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { ExternalLinkActions } from "../../../core/components/feature/ExternalLinkActions";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { PendingAction } from "../../../core/components/feature/PendingAction";
import { RulesPanels } from "../../../core/components/feature/RulesPanels";
import { APP_CATALOG, validateAppLink } from "../data/appCatalog";
import { UTILITY_TOOLS } from "../../../core/catalog/utilityTools";
import { installPack, type InstallResult } from "../packapps/api";
import { checkRufus, launchRufus, type RufusResult } from "../rufus/api";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import "../../../core/styles/pages/manutencao.css";
import "../../../core/styles/pages/uteis.css";

const LOCATION_TEXT = { winget: "instalado pelo winget", "app-downloads": "baixado pelo app (Downloads\\JP Windows Toolkit)", downloads: "pasta Downloads" } as const;

const STEPS = [
  "Tenha em mãos uma imagem ISO oficial (use a função A1, Baixar ISOs) e um pendrive de 8 GB ou mais, com o conteúdo já salvo em outro lugar.",
  'No Rufus, confira o campo "Dispositivo": é o pendrive que será APAGADO. Se houver mais de um disco removível, desconecte os que não vão ser usados.',
  'Clique em "SELECIONAR" e escolha a ISO. Confira o esquema de partição: GPT para computadores com UEFI, MBR para BIOS antiga.',
  'Clique em "INICIAR" e confirme os avisos do próprio Rufus. Aguarde o fim e só então remova o pendrive.',
];

export function RufusPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const spec = UTILITY_TOOLS[feature.id];
  const app = APP_CATALOG.rufus;
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const [found, setFound] = useSessionState<RufusResult | { status: "never" }>("d2.check", { status: "never" });
  const [opened, setOpened] = useSessionState<RufusResult | { status: "never" }>("d2.open", { status: "never" });
  const [installed, setInstalled] = useSessionState<InstallResult | { status: "never" }>("d2.install", { status: "never" });
  const [busy, setBusy] = useState<null | "check" | "open" | "install">(null);
  const [confirm, setConfirm] = useState<null | "open" | "install">(null);

  const check = async () => {
    setBusy("check");
    try {
      const r = await checkRufus();
      setFound(r);
      if (r.status === "ok") {
        if (r.check.trusted) logger.success(`${prefix} Rufus encontrado${r.check.version ? ` (v${r.check.version})` : ""} com assinatura válida de Akeo Consulting.`, { operation: feature.id });
        else if (r.check.found) logger.warning(`${prefix} Arquivo do Rufus encontrado, mas não confiável: ${r.check.reason ?? "assinatura não confirmada"}`, { operation: feature.id });
        else logger.info(`${prefix} O Rufus não foi encontrado neste computador.`, { operation: feature.id });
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
      const r = await launchRufus();
      setOpened(r);
      if (r.status === "ok") logger.info(`${prefix} Rufus aberto. A escolha do pendrive é feita dentro do Rufus.`, { operation: feature.id });
      else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(null);
    }
  };

  const install = async () => {
    setConfirm(null);
    setBusy("install");
    logger.info(`${prefix} Instalação do Rufus pelo winget iniciada.`, { operation: feature.id });
    try {
      const r = await installPack(["rufus"]);
      setInstalled(r);
      if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else if (r.status === "unavailable") logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
      else logger.info(`${prefix} Instalação do Rufus: ${r.result.apps[0]?.status ?? "sem resultado"}.`, { operation: feature.id });
      setFound(await checkRufus());
    } finally {
      setBusy(null);
    }
  };

  const c = found.status === "ok" ? found.check : null;
  const ready = c?.found === true && c.trusted;
  const installResult = installed.status === "ok" ? installed.result.apps[0] : null;

  return (
    <div className="stack">
      <Notice variant="warn" title="Gravar um pendrive bootável APAGA todos os dados do pendrive.">
        Este app só localiza e abre o Rufus. Quem escolhe o pendrive, a ISO e inicia a gravação é você, dentro do Rufus: o app nunca
        seleciona, formata ou grava dispositivos. Confira duas vezes o dispositivo antes de iniciar.
      </Notice>

      {spec.warnings.map((w) => (
        <Notice key={w.title} variant={w.variant} title={w.title}>
          {w.body}
        </Notice>
      ))}

      <Panel
        title="Rufus"
        icon="usb"
        badge={ready ? <Badge kind="real">Pronto · assinatura válida</Badge> : c?.found ? <Badge kind="error">Arquivo não confiável</Badge> : c ? <Badge kind="ok">Não instalado</Badge> : <Badge kind="pending">{busy === "check" ? "Procurando…" : "Não verificado"}</Badge>}
        actions={
          desktop ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void check()} disabled={busy !== null} aria-busy={busy === "check"}>
                <Icon name="refresh" size={13} />
                {busy === "check" ? "Procurando…" : "Procurar novamente"}
              </button>
              {ready ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirm("open")} disabled={busy !== null}>
                  <Icon name="usb" size={13} />
                  {busy === "open" ? "Abrindo…" : "Abrir o Rufus"}
                </button>
              ) : (
                c?.found === false && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirm("install")} disabled={busy !== null}>
                    <Icon name="download" size={13} />
                    {busy === "install" ? "Instalando…" : "Instalar o Rufus"}
                  </button>
                )
              )}
            </>
          ) : (
            <PendingAction size="sm" icon="usb" label="Abrir o Rufus" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {found.status === "error" && (
            <Notice variant="warn" title="Não foi possível procurar o Rufus.">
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
              <dd>{c.trusted ? <Badge kind="ok">Válida · Akeo Consulting</Badge> : <Badge kind="error">Não confiável</Badge>}</dd>
            </dl>
          )}
          {c?.found && !c.trusted && (
            <Notice variant="warn" title="Por segurança, este arquivo não será aberto.">
              {c.reason} Baixe o Rufus novamente na página oficial ou instale-o pelo winget.
            </Notice>
          )}
          {c && !c.found && (
            <Notice variant="info" title="O Rufus não foi encontrado neste computador.">
              Procurei no winget, em Downloads\JP Windows Toolkit e em Downloads. Use "Instalar o Rufus" (winget, com hash conferido) ou baixe na página oficial abaixo.
            </Notice>
          )}
          {busy === "install" && (
            <Notice variant="info" title="Instalando o Rufus…">
              O winget baixa e confere o instalador. Pode levar alguns minutos.
            </Notice>
          )}
          {installed.status === "error" && (
            <Notice variant="warn" title={installed.code === "ELEVATION_REQUIRED" ? "Abra o app como administrador." : installed.code === "WINGET_MISSING" ? "O winget não foi encontrado." : "Não foi possível instalar o Rufus."}>
              {installed.message}
            </Notice>
          )}
          {installResult?.status === "failed" && (
            <Notice variant="warn" title="A instalação do Rufus falhou.">
              {installResult.message || "O winget não informou o motivo."}
            </Notice>
          )}
          {opened.status === "error" && (
            <Notice variant="warn" title={opened.code === "UNTRUSTED" ? "O Rufus não foi aberto." : "Não foi possível abrir o Rufus."}>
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

      <Panel title="Passo a passo no Rufus" icon="list">
        <ol className="source-list">
          {STEPS.map((s, i) => (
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
        danger
        icon="usb"
        title="Abrir o Rufus?"
        message="O Rufus abre em uma janela própria. Nele, o pendrive escolhido será APAGADO por completo quando você iniciar a gravação. O app não escolhe nem grava nada: confira o dispositivo dentro do Rufus."
        confirmLabel="Abrir o Rufus"
        onConfirm={() => void open()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "install"}
        icon="download"
        title="Instalar o Rufus?"
        message="O winget (Microsoft) vai baixar o Rufus do repositório oficial e conferir o hash do instalador. Exige o app aberto como administrador."
        confirmLabel="Instalar"
        onConfirm={() => void install()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
