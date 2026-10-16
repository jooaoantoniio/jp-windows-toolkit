import { useState } from "react";
import { Badge } from "../../components/feature/Badge";
import { Panel } from "../../components/feature/Panel";
import { initialOperationState } from "../../operations/state";
import type { CancelPolicy, OperationState, OperationStatus } from "../../operations/types";
import { OperationView, STATUS_META } from "./OperationView";

const PREVIEW_ORDER: OperationStatus[] = ["idle", "running", "cancelling", "succeeded", "failed", "cancelled"];

/** Estados fixos e fictícios, apenas para mostrar como a operação será exibida. */
function exampleState(status: OperationStatus): OperationState<unknown> {
  const base = initialOperationState<unknown>();
  const startedAt = 0;
  switch (status) {
    case "idle":
      return base;
    case "running":
      return { ...base, status, startedAt, progress: { percent: 42, stage: "Etapa de exemplo 2 de 5" } };
    case "cancelling":
      return { ...base, status, startedAt, progress: { percent: 61, stage: "Aguardando ponto seguro para interromper" } };
    case "succeeded":
      return { ...base, status, startedAt, finishedAt: 95_000, progress: { percent: 100, stage: "Exemplo de conclusão" } };
    case "failed":
      return {
        ...base,
        status,
        startedAt,
        finishedAt: 12_000,
        progress: { percent: 18, stage: "Etapa de exemplo 1 de 5" },
        error: { code: "ELEVATION_REQUIRED", message: "Exemplo: a operação exige privilégios de administrador.", recoverable: true },
      };
    case "cancelled":
      return { ...base, status, startedAt, finishedAt: 30_000, progress: { percent: 33, stage: "Exemplo de cancelamento" } };
  }
}

/** Pré-visualização dos estados de uma operação (dados fictícios, claramente marcados). */
export function OperationStatePreview({ cancelPolicy }: { cancelPolicy: CancelPolicy }) {
  const [status, setStatus] = useState<OperationStatus>("running");
  const noop = () => {};

  return (
    <Panel title="Estados da operação" icon="monitor" badge={<Badge kind="example">Exemplo visual</Badge>}>
      <div className="stack">
        <p className="text-dim text-small" style={{ margin: 0 }}>
          Pré-visualização de como cada estado será exibido. Os valores são fixos e fictícios; não representam uma
          execução.
        </p>
        <div className="mt-chips" role="group" aria-label="Estado de exemplo">
          {PREVIEW_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              className={`mt-chip${s === status ? " is-active" : ""}`}
              aria-pressed={s === status}
              onClick={() => setStatus(s)}
            >
              {STATUS_META[s].label}
            </button>
          ))}
        </div>
        <OperationView
          example
          state={exampleState(status)}
          available
          canCancel={cancelPolicy !== "unsafe"}
          cancelPolicy={cancelPolicy}
          onStart={noop}
          onCancel={noop}
          onReset={noop}
        />
      </div>
    </Panel>
  );
}
