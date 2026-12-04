import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Panel } from "../../../core/components/feature/Panel";
import { formatBytes } from "../../../core/lib/format";
import { useSessionState } from "../../../core/lib/sessionState";
import { cancelOptimize, listenProgress, runOptimize, type OptimizeResult, type Profile, type Progress } from "../api";
import { Bar, ErrorNotice, useFeatureLog } from "../shared";
import { STEP_STATUS, stepLabel } from "../view";

/** Última otimização da sessão (usada também pelo Relatório, F8). */
export const LAST_OPTIMIZE_KEY = "desempenho:ultima-otimizacao";

interface Props {
  profile: Profile;
  steps: readonly string[];
  authorizeRecycle: boolean;
  /** Erro de validação local: desabilita o botão. */
  blocked?: string | null;
  title: string;
}

/** Confirmação, execução com progresso e cancelamento seguro, e o resultado passo a passo. */
export function OptimizeRunner({ profile, steps, authorizeRecycle, blocked, title }: Props) {
  const { runtime } = useCurrentFeature();
  const desktop = runtime === "tauri";
  const log = useFeatureLog();
  const [confirm, setConfirm] = useState(false);
  const [running, setRunning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useSessionState<OptimizeResult | null>(LAST_OPTIMIZE_KEY, null);

  useEffect(() => {
    if (!running) return;
    let stop: (() => void) | null = null;
    let alive = true;
    void listenProgress((p) => alive && setProgress(p)).then((f) => (alive ? (stop = f) : f()));
    return () => {
      alive = false;
      stop?.();
    };
  }, [running]);

  const run = async () => {
    setConfirm(false);
    setRunning(true);
    setCancelling(false);
    setError(null);
    setProgress({ percent: 0, stage: "Iniciando…" });
    log.info(`${title} iniciada: ${steps.map(stepLabel).join(", ")}${authorizeRecycle ? " + esvaziar a Lixeira (autorizado)" : ""}.`);
    const r = await runOptimize(profile, profile === "personalizado" ? [...steps] : [], authorizeRecycle);
    setRunning(false);
    setProgress(null);
    if (r.status !== "ok") return setError(log.failure(title, r));
    setResult(r.value);
    const errors = r.value.steps.filter((s) => s.status === "erro").length;
    const msg = `${title} ${r.value.cancelled ? "cancelada" : "concluída"}: ${formatBytes(r.value.freedBytes)} liberados${errors ? `, ${errors} passo(s) com erro` : ""}.`;
    if (errors || r.value.cancelled) log.warning(msg);
    else log.success(msg);
  };

  const cancel = () => {
    setCancelling(true);
    log.warning("Cancelamento pedido: o passo atual termina com segurança e os seguintes não são executados.");
    void cancelOptimize();
  };

  const shown = result && result.profile === profile ? result : null;

  return (
    <>
      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => setConfirm(true)} disabled={!desktop || running || !!blocked}>
          <Icon name="rocket" size={14} />
          {running ? "Otimizando…" : `Executar (${steps.length + (authorizeRecycle && !steps.includes("esvaziar-lixeira") ? 1 : 0)} passos)`}
        </button>
        {running && (
          <button type="button" className="btn" onClick={cancel} disabled={cancelling}>
            <Icon name="close" size={14} />
            {cancelling ? "Cancelando…" : "Cancelar"}
          </button>
        )}
        {blocked && <span className="text-dim text-small">{blocked}</span>}
      </div>

      {running && progress && (
        <div className="perf-progress" aria-live="polite">
          <div className="perf-meter__row">
            <span>{progress.stage}</span>
            <span className="perf-meter__value">{progress.percent}%</span>
          </div>
          <Bar value={progress.percent} tone="ok" />
        </div>
      )}

      <ErrorNotice message={error} />

      {shown && !running && (
        <Panel
          title="Resultado"
          icon="checkCircle"
          badge={<Badge kind={shown.cancelled ? "warn" : shown.steps.some((s) => s.status === "erro") ? "warn" : "ok"}>{shown.cancelled ? "Cancelada" : `${formatBytes(shown.freedBytes)} liberados`}</Badge>}
        >
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Passo</th>
                  <th>Resultado</th>
                  <th>Detalhe</th>
                </tr>
              </thead>
              <tbody>
                {shown.steps.map((s) => (
                  <tr key={s.id}>
                    <td>{s.label}</td>
                    <td>
                      <Badge kind={STEP_STATUS[s.status].kind}>{STEP_STATUS[s.status].label}</Badge>
                    </td>
                    <td className="text-small">
                      {s.message}
                      {s.freedBytes > 0 && <span className="text-dim"> ({formatBytes(s.freedBytes)})</span>}
                      {s.details.length > 0 && (
                        <ul className="doc-list">
                          {s.details.slice(0, 10).map((x, i) => (
                            <li key={i}>{x}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <ConfirmDialog
        open={confirm}
        title={`Executar: ${title}?`}
        message={`Serão executados ${steps.length} passo(s): ${steps.map(stepLabel).join("; ")}.${authorizeRecycle ? " A Lixeira será esvaziada (os arquivos não voltam)." : ""} Nada desliga Defender, Firewall, Windows Update ou serviços, e nenhum arquivo pessoal é apagado. Cada alteração fica no histórico (F9) para restaurar.`}
        confirmLabel="Executar"
        icon="rocket"
        danger={authorizeRecycle}
        onConfirm={() => void run()}
        onCancel={() => setConfirm(false)}
      />
    </>
  );
}
