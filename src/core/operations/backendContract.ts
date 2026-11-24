/**
 * Contrato PREVISTO para operações longas executadas pelo backend Rust.
 * Ainda não há implementação nem comandos registrados; este arquivo só fixa
 * os formatos para que frontend e backend sejam desenvolvidos de forma compatível.
 *
 * Fluxo previsto:
 *  1. Frontend chama o comando `start_operation({ operation, params })`
 *     e recebe um `runId`.
 *  2. Backend emite `OP_PROGRESS_EVENT` com `OperationProgressEvent`
 *     (percentual e etapa) e logs pelo evento `toolkit:log` (com `operation`).
 *  3. Cancelamento: `cancel_operation({ runId })`. O backend só atende se a
 *     política da operação permitir e interrompe no próximo ponto seguro.
 *  4. Ao terminar, backend emite `OP_FINISHED_EVENT` com o desfecho.
 *
 * Um `run` de `OperationDefinition` usará esse fluxo, ligando o `signal` de
 * cancelamento ao `cancel_operation` e repassando o progresso ao contexto.
 */
import type { OperationError, OperationProgress } from "./types";

export const OP_PROGRESS_EVENT = "toolkit:op-progress";
export const OP_FINISHED_EVENT = "toolkit:op-finished";

export interface StartOperationRequest {
  operation: string;
  params?: Record<string, unknown>;
}

export interface OperationProgressEvent extends Partial<OperationProgress> {
  runId: string;
}

export type OperationFinishedEvent =
  | { runId: string; outcome: "succeeded"; result: unknown }
  | { runId: string; outcome: "failed"; error: OperationError }
  | { runId: string; outcome: "cancelled" };
