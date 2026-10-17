import { useEffect, useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge, type BadgeKind } from "../../components/feature/Badge";
import type { CancelPolicy, OperationState, OperationStatus } from "../../operations/types";

export const STATUS_META: Record<OperationStatus, { label: string; kind: BadgeKind }> = {
  idle: { label: "Aguardando", kind: "neutral" },
  running: { label: "Em execução", kind: "ok" },
  cancelling: { label: "Cancelando", kind: "warn" },
  succeeded: { label: "Concluída", kind: "real" },
  failed: { label: "Falhou", kind: "error" },
  cancelled: { label: "Cancelada", kind: "neutral" },
};

interface OperationViewProps {
  state: OperationState<unknown>;
  available: boolean;
  canCancel: boolean;
  cancelPolicy: CancelPolicy;
  onStart: () => void;
  onCancel: () => void;
  onReset: () => void;
  /** Exemplo visual: botões inertes e sem relógio real. */
  example?: boolean;
  /** Texto do botão de iniciar (padrão: "Iniciar"). */
  startLabel?: string;
  /** Pré-requisito não atendido: o botão de iniciar fica desabilitado com este motivo. */
  startDisabledReason?: string | null;
}

function useElapsed(startedAt: number | null, finishedAt: number | null, active: boolean): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [active]);
  if (startedAt === null) return null;
  return Math.max(0, (finishedAt ?? now) - startedAt);
}

const EXAMPLE_ELAPSED_MS = 42_000;

function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Apresentação do estado de uma operação. Não executa nada por conta própria. */
export function OperationView({
  state,
  available,
  canCancel,
  cancelPolicy,
  onStart,
  onCancel,
  onReset,
  example = false,
  startLabel = "Iniciar",
  startDisabledReason = null,
}: OperationViewProps) {
  const active = state.status === "running" || state.status === "cancelling";
  const terminal = state.status === "succeeded" || state.status === "failed" || state.status === "cancelled";
  const liveElapsed = useElapsed(state.startedAt, state.finishedAt, active && !example);
  // No exemplo visual o tempo é fixo, sem relógio real.
  const elapsed = example
    ? state.startedAt === null
      ? null
      : (state.finishedAt ?? EXAMPLE_ELAPSED_MS) - state.startedAt
    : liveElapsed;
  const meta = STATUS_META[state.status];
  const { percent, stage } = state.progress;

  return (
    <div className={`op-view is-${state.status}${example ? " is-example" : ""}`}>
      <div className="op-view__top">
        <Badge kind={meta.kind}>{meta.label}</Badge>
        {!available && !example && <Badge kind="pending">Sem implementação</Badge>}
        <span className="op-view__elapsed">{elapsed === null ? "--:--" : formatElapsed(elapsed)}</span>
      </div>

      {(active || terminal) && (
        <div className="op-view__progress">
          <div
            className={`op-progress${percent === null ? " is-indeterminate" : ""}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? undefined}
            aria-label="Progresso da operação"
          >
            <span style={percent === null ? undefined : { width: `${percent}%` }} />
          </div>
          <div className="op-view__stage">
            <span>{stage ?? (percent === null ? "Progresso não informado pela ferramenta" : "")}</span>
            {percent !== null && <span className="op-view__percent">{Math.round(percent)}%</span>}
          </div>
        </div>
      )}

      {state.status === "failed" && state.error && (
        <div className="op-view__error">
          <Icon name="xCircle" size={16} />
          <div>
            <div className="mono">{state.error.code}</div>
            <div>{state.error.message}</div>
            {state.error.recoverable && <div className="op-view__hint">Pode ser possível tentar novamente.</div>}
          </div>
        </div>
      )}

      {state.status === "idle" && !example && (
        <p className="op-view__idle">
          {available
            ? startDisabledReason
              ? startDisabledReason
              : "Pronta para iniciar."
            : "Nenhuma verificação foi executada. Esta ferramenta ainda não tem implementação real autorizada."}
        </p>
      )}

      <div className="op-view__actions">
        {active ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onCancel}
            disabled={example || !canCancel}
            title={cancelPolicy === "unsafe" ? "Cancelamento não é seguro para esta operação" : undefined}
          >
            <Icon name="close" size={13} />
            {state.status === "cancelling" ? "Cancelando…" : cancelPolicy === "unsafe" ? "Cancelamento indisponível" : "Cancelar"}
          </button>
        ) : (
          <>
            {terminal && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onReset} disabled={example}>
                Limpar estado
              </button>
            )}
            {available ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onStart}
                disabled={example || Boolean(startDisabledReason)}
                title={startDisabledReason ?? undefined}
              >
                <Icon name="rocket" size={13} />
                {startLabel}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm pending-action"
                aria-disabled="true"
                title="Desabilitado: sem implementação real autorizada."
                onClick={example ? undefined : onStart}
              >
                <Icon name="rocket" size={13} />
                Iniciar
                <Icon name="lock" size={12} className="pending-action__lock" />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
