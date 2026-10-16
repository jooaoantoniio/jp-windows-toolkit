/**
 * Modelo genérico de operações assíncronas (verificações, limpezas, reparos).
 *
 * Uma operação só pode ser executada se a sua definição tiver `run`. Enquanto
 * não houver implementação real AUTORIZADA, `run` fica ausente e o botão de
 * iniciar permanece desabilitado: nada é simulado.
 */
import type { LogLevel } from "../types";

export type OperationStatus = "idle" | "running" | "cancelling" | "succeeded" | "failed" | "cancelled";

/** Estados finais (a operação terminou, de um jeito ou de outro). */
export const TERMINAL_STATUSES: readonly OperationStatus[] = ["succeeded", "failed", "cancelled"];

/**
 * Quando é seguro cancelar:
 * - `safe`: a qualquer momento (operações somente leitura);
 * - `between-steps`: entre etapas (o que já foi feito não é desfeito);
 * - `unsafe`: não cancelar (ex.: reparo do sistema em andamento).
 */
export type CancelPolicy = "safe" | "between-steps" | "unsafe";

export type AdminRequirement = "sim" | "nao" | "parcial";

export interface OperationProgress {
  /** 0–100, ou `null` quando a ferramenta não informa percentual (barra indeterminada). */
  percent: number | null;
  /** Etapa atual, ex.: "Verificando volume C:". */
  stage: string | null;
}

export interface OperationError {
  /** Código estável para tratamento, ex.: "ELEVATION_REQUIRED", "TIMEOUT". */
  code: string;
  message: string;
  /** Se tentar novamente pode resolver. */
  recoverable: boolean;
}

/** Recursos entregues à implementação de uma operação. */
export interface OperationContext {
  /** Sinal de cancelamento. A implementação deve verificá-lo entre etapas. */
  signal: AbortSignal;
  progress(update: Partial<OperationProgress>): void;
  log(level: LogLevel, message: string): void;
}

export interface OperationDefinition<T = unknown> {
  id: string;
  /** Código do cartão, usado nos logs (ex.: "C1"). */
  code: string;
  title: string;
  requiresAdmin: AdminRequirement;
  cancelPolicy: CancelPolicy;
  /** Implementação real. Ausente = operação indisponível. */
  run?: (ctx: OperationContext) => Promise<T>;
}

export interface OperationState<T = unknown> {
  status: OperationStatus;
  progress: OperationProgress;
  startedAt: number | null;
  finishedAt: number | null;
  result: T | null;
  error: OperationError | null;
}

/** Lançado pela implementação quando o cancelamento for atendido. */
export class OperationCancelledError extends Error {
  constructor() {
    super("Operação cancelada.");
    this.name = "OperationCancelledError";
  }
}

/** Atalho para implementações: interrompe a operação se o cancelamento foi pedido. */
export function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new OperationCancelledError();
}

/** Converte qualquer erro (inclusive erros vindos do backend) para `OperationError`. */
export function toOperationError(err: unknown): OperationError {
  if (typeof err === "object" && err !== null) {
    const e = err as Record<string, unknown>;
    if (typeof e.code === "string" && typeof e.message === "string") {
      return { code: e.code, message: e.message, recoverable: e.recoverable === true };
    }
    if (err instanceof Error) return { code: "UNEXPECTED", message: err.message, recoverable: false };
  }
  return { code: "UNEXPECTED", message: String(err), recoverable: false };
}
