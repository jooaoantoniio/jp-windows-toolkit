import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { markChecklistDone } from "../../../core/checklist/store";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { DestinationField } from "../../../core/components/feature/DestinationField";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { PendingAction } from "../../../core/components/feature/PendingAction";
import { checkDriverBackup, exportDrivers, openBackupFolder, pickBackupFolder } from "../../../core/services/drivers/api";
import { driverBackupOperation, startBlockReason } from "../../../core/services/drivers/backup";
import type { BackupCheck, ExportResult } from "../../../core/services/drivers/types";
import { formatBytes } from "../../../core/lib/format";
import { knownDrive, useSystemDrive } from "../../../core/lib/systemDrive";
import { useSessionState, writeSessionState } from "../../../core/lib/sessionState";
import { validateDestinationPath } from "../../../core/lib/validation/destinationPath";
import { useLog } from "../../../core/logging/LogProvider";
import { useOperation } from "../../../core/operations/useOperation";
import { DriverRedeOffPanel } from "./DriverRedeOffPanel";
import { OperationView } from "../../../core/components/feature/OperationView";
import "../../../core/styles/pages/manutencao.css";
import "../../../core/styles/pages/formatacao.css";

const LAST_KEY = "a4.last";
const ELEVATION_STEPS = [
  "Feche o JP Windows Toolkit.",
  'Clique com o botão direito no atalho do app e escolha "Executar como administrador".',
  "Confirme o aviso do Windows e volte a esta tela: a pasta escolhida continua preenchida enquanto o app estiver aberto.",
];

type BackupMode = "dism" | "rede";

const MODES: { id: BackupMode; label: string }[] = [
  { id: "dism", label: "Todos os drivers de terceiros (DISM)" },
  { id: "rede", label: "Somente driver de rede (uso offline)" },
];

/** Escolha do modo de backup: todos os drivers (DISM) ou só o driver de rede (uso offline). */
export function BackupDriversPage() {
  const [mode, setMode] = useSessionState<BackupMode>("a4.mode", "dism");
  return (
    <div className="stack">
      <div className="toolbar" role="group" aria-label="Modo do backup">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`btn btn-sm ${mode === m.id ? "btn-primary" : "btn-ghost"}`}
            aria-pressed={mode === m.id}
            onClick={() => setMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
      {mode === "dism" ? <DismBackup /> : <DriverRedeOffPanel />}
    </div>
  );
}

function DismBackup() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const systemDrive = knownDrive(useSystemDrive());

  const [destination, setDestination] = useSessionState("a4.destination", "");
  const [last, setLast] = useSessionState<ExportResult | null>(LAST_KEY, null);
  const [check, setCheck] = useState<BackupCheck | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [picking, setPicking] = useState(false);
  const seq = useRef(0);

  const textValid = useMemo(
    () => destination.trim() !== "" && validateDestinationPath(destination, { systemDrive }).valid,
    [destination, systemDrive],
  );

  /** Verificação no backend (somente leitura). Respostas antigas são descartadas. */
  const runCheck = useCallback(async () => {
    const id = ++seq.current;
    setChecking(true);
    const r = await checkDriverBackup(textValid ? destination.trim() : null);
    if (id !== seq.current) return;
    setChecking(false);
    if (r.status === "ok") {
      setCheck(r.check);
      setCheckError(null);
    } else {
      setCheck(null);
      setCheckError(r.message);
      if (r.status === "error") logger.error(`${prefix} Falha na verificação do backup: ${r.message}`, { operation: feature.id });
    }
  }, [destination, textValid, logger, prefix, feature.id]);

  // Verifica ao abrir a tela e (com atraso) a cada mudança do destino.
  useEffect(() => {
    if (!desktop) return;
    const t = window.setTimeout(() => void runCheck(), 400);
    return () => window.clearTimeout(t);
  }, [desktop, runCheck]);

  const definition = useMemo(
    () =>
      driverBackupOperation(destination, exportDrivers, (r) => {
        // Gravado direto na sessão: vale mesmo se a tela tiver sido fechada durante a exportação.
        writeSessionState(LAST_KEY, r);
        setLast(r);
        markChecklistDone("drivers");
      }),
    [destination, setLast],
  );
  const op = useOperation(definition);
  const blockReason = startBlockReason(check, destination, textValid);

  // Ao terminar, verifica de novo (o espaço livre mudou e a trava de execução foi liberada).
  const status = op.state.status;
  const runCheckRef = useRef(runCheck);
  runCheckRef.current = runCheck;
  useEffect(() => {
    if (status === "succeeded" || status === "failed") void runCheckRef.current();
  }, [status]);

  const pick = async () => {
    setPicking(true);
    const r = await pickBackupFolder();
    setPicking(false);
    if (r.status === "selected") {
      setDestination(r.path);
      logger.info(`${prefix} Pasta de destino escolhida: ${r.path}`, { operation: feature.id });
    } else if (r.status === "error") {
      logger.error(`${prefix} Seletor de pastas: ${r.message}`, { operation: feature.id });
    } else if (r.status === "unavailable") {
      logger.warning(`${prefix} Seletor de pastas: ${r.message}`, { tag: "indisponivel" });
    }
  };

  const openFolder = async () => {
    const r = await openBackupFolder();
    if (r.ok) logger.info(`${prefix} Pasta do backup aberta no Explorador: ${r.path}`, { operation: feature.id });
    else logger.error(`${prefix} Não foi possível abrir a pasta do backup: ${r.message}`, { operation: feature.id });
  };

  const running = status === "running";
  const failure = status === "failed" ? op.state.error : null;
  const dest = check?.destination ?? null;

  return (
    <div className="stack">
      <Panel
        title="1. Privilégios e drivers de terceiros"
        icon="shield"
        badge={
          !desktop ? (
            <Badge kind="pending">Apenas no desktop</Badge>
          ) : check?.elevated === true ? (
            <Badge kind="ok">Administrador</Badge>
          ) : check?.elevated === false ? (
            <Badge kind="warn">Requer administrador</Badge>
          ) : (
            <Badge kind="pending">{checking ? "Verificando…" : "Não verificado"}</Badge>
          )
        }
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void runCheck()} disabled={checking || running}>
              <Icon name="refresh" size={13} />
              {checking ? "Verificando…" : "Verificar novamente"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Verificar" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          <dl className="kv">
            <dt>Privilégios</dt>
            <dd>
              {check?.elevated === true
                ? "App executado como administrador"
                : check?.elevated === false
                  ? "App sem privilégios de administrador"
                  : <span className="text-dim">Não identificados</span>}
            </dd>
            <dt>Drivers de terceiros</dt>
            <dd>
              {check?.estimate ? (
                `${check.estimate.packages} pacote(s) instalado(s), cerca de ${formatBytes(check.estimate.bytes)} no repositório de drivers`
              ) : (
                <span className="text-dim">{desktop ? "Não foi possível estimar" : "Disponível apenas no aplicativo desktop"}</span>
              )}
            </dd>
          </dl>
          {check?.elevated === false && (
            <Notice variant="warn" title="O DISM só exporta drivers com o app aberto como administrador.">
              O app não solicita elevação por conta própria. Para fazer o backup:
              <ol className="doc-steps">
                {ELEVATION_STEPS.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </Notice>
          )}
          {checkError && desktop && (
            <Notice variant="warn" title="Não foi possível concluir a verificação.">
              {checkError}
            </Notice>
          )}
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="2. Destino" icon="folder">
          <DestinationField
            value={destination}
            onChange={setDestination}
            onPick={desktop ? () => void pick() : undefined}
            picking={picking}
            hint={desktop ? "A pasta, o espaço livre e as permissões são conferidos pelo app antes da exportação." : undefined}
          />
        </Panel>

        <Panel title="Verificação do destino" icon="gauge">
          <dl className="kv">
            <dt>Pasta</dt>
            <dd>
              {!destination.trim() ? (
                <span className="text-dim">Não definida</span>
              ) : !textValid ? (
                <Badge kind="warn">Caminho inválido</Badge>
              ) : !dest ? (
                <span className="text-dim">{checking ? "Verificando…" : "Não verificada"}</span>
              ) : dest.status === "ok" ? (
                <Badge kind="ok">Pasta existente</Badge>
              ) : (
                <>
                  <Badge kind="error">Recusada</Badge> {dest.detail}
                </>
              )}
            </dd>
            <dt>Espaço livre</dt>
            <dd>{dest?.freeBytes != null ? `${formatBytes(dest.freeBytes)} de ${formatBytes(dest.totalBytes ?? 0)}` : <span className="text-dim">—</span>}</dd>
            <dt>Necessário</dt>
            <dd>
              {check?.estimate ? `cerca de ${formatBytes(check.estimate.requiredBytes)} (estimativa com folga)` : <span className="text-dim">Não estimado</span>}{" "}
              {check?.enoughSpace === true && <Badge kind="ok">Suficiente</Badge>}
              {check?.enoughSpace === false && <Badge kind="error">Insuficiente</Badge>}
            </dd>
            <dt>Subpasta</dt>
            <dd>Drivers_&lt;computador&gt;_&lt;data e hora&gt; (sempre nova; nada existente é sobrescrito)</dd>
          </dl>
          {dest?.onSystemDrive && (
            <Notice variant="warn" title="Destino na unidade do Windows.">
              O backup será apagado se esta unidade for formatada. Prefira um pendrive ou disco externo.
            </Notice>
          )}
        </Panel>
      </div>

      <Panel title="3. Exportação" icon="download" badge={desktop ? undefined : <Badge kind="pending">Apenas no desktop</Badge>}>
        <div className="stack">
          <OperationView
            state={op.state}
            available={op.available}
            canCancel={op.canCancel}
            cancelPolicy={definition.cancelPolicy}
            onStart={op.start}
            onCancel={op.cancel}
            onReset={op.reset}
            startLabel="Exportar drivers"
            startDisabledReason={desktop ? blockReason : "disponível apenas no aplicativo desktop."}
          />
          {running && (
            <p className="text-dim text-small" style={{ margin: 0 }}>
              A exportação pode levar alguns minutos e não pode ser interrompida com segurança. A interface continua
              disponível; se sair desta tela, o resultado fica guardado e aparece em "Último backup concluído" quando voltar.
            </p>
          )}
          {failure?.code === "ELEVATION_REQUIRED" && (
            <Notice variant="warn" title="Abra o app como administrador e tente novamente.">
              <ol className="doc-steps">
                {ELEVATION_STEPS.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </Notice>
          )}
        </div>
      </Panel>

      {last && (
        <Panel title="Último backup concluído" icon="checkCircle" badge={<Badge kind="real">Conferido</Badge>}>
          <div className="stack">
            <dl className="kv">
              <dt>Salvo em</dt>
              <dd className="mono">{last.folder}</dd>
              <dt>Pacotes</dt>
              <dd>
                {last.packages} pacote(s) de driver, {last.infFiles} arquivo(s) .inf
                {last.dismTotal !== null && ` (DISM informou ${last.dismTotal})`}
              </dd>
              <dt>Tamanho</dt>
              <dd>{formatBytes(last.bytes)}</dd>
              <dt>Duração</dt>
              <dd>{Math.max(1, Math.round(last.durationMs / 1000))} s</dd>
              <dt>Log do DISM</dt>
              <dd className="mono">{last.logPath}</dd>
            </dl>
            {last.packages === 0 && (
              <Notice variant="info" title="Nenhum driver de terceiros instalado.">
                O DISM terminou sem erro, mas não havia pacotes para exportar.
              </Notice>
            )}
            <div className="toolbar">
              <span className="text-dim text-small">
                Para reinstalar depois da formatação: Gerenciador de Dispositivos → Atualizar driver → Procurar nesta pasta.
              </span>
              <span className="toolbar__spacer" />
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void openFolder()} disabled={!desktop}>
                <Icon name="folder" size={13} />
                Abrir pasta
              </button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
