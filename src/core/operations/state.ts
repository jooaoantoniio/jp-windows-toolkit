/**
 * Máquina de estados das operações (função pura, testável isoladamente).
 *
 *   idle ──start──▶ running ──succeed──▶ succeeded
 *                     │  ├────fail─────▶ failed
 *                     │  └─cancelled───▶ cancelled
 *                     └─cancel─▶ cancelling ──(succeed | fail | cancelled)──▶ …
 *
 * Estados finais voltam a `idle` com `reset`, ou reiniciam direto com `start`.
 * Transições inválidas são ignoradas (o estado é devolvido sem alteração).
 */
import { TERMINAL_STATUSES, type OperationError, type OperationProgress, type OperationState } from "./types";

export type OperationAction<T> =
  | { type: "start"; at: number }
  | { type: "progress"; update: Partial<OperationProgress> }
  | { type: "cancel" }
  | { type: "succeed"; result: T; at: number }
  | { type: "fail"; error: OperationError; at: number }
  | { type: "cancelled"; at: number }
  | { type: "reset" };

export function initialOperationState<T>(): OperationState<T> {
  return {
    status: "idle",
    progress: { percent: null, stage: null },
    startedAt: null,
    finishedAt: null,
    result: null,
    error: null,
  };
}

const isActive = (s: OperationState<unknown>) => s.status === "running" || s.status === "cancelling";
const isTerminal = (s: OperationState<unknown>) => TERMINAL_STATUSES.includes(s.status);

function clampPercent(p: number | null | undefined): number | null {
  if (p === null || p === undefined || !Number.isFinite(p)) return null;
  return Math.min(100, Math.max(0, p));
}

export function operationReducer<T>(state: OperationState<T>, action: OperationAction<T>): OperationState<T> {
  switch (action.type) {
    case "start":
      if (isActive(state)) return state;
      return { ...initialOperationState<T>(), status: "running", startedAt: action.at };

    case "progress": {
      if (!isActive(state)) return state;
      const { percent, stage } = action.update;
      return {
        ...state,
        progress: {
          percent: percent === undefined ? state.progress.percent : clampPercent(percent),
          stage: stage === undefined ? state.progress.stage : stage,
        },
      };
    }

    case "cancel":
      return state.status === "running" ? { ...state, status: "cancelling" } : state;

    case "succeed":
      if (!isActive(state)) return state;
      return {
        ...state,
        status: "succeeded",
        result: action.result,
        finishedAt: action.at,
        progress: { ...state.progress, percent: 100 },
      };

    case "fail":
      if (!isActive(state)) return state;
      return { ...state, status: "failed", error: action.error, finishedAt: action.at };

    case "cancelled":
      if (!isActive(state)) return state;
      return { ...state, status: "cancelled", finishedAt: action.at };

    case "reset":
      return isTerminal(state) ? initialOperationState<T>() : state;
  }
}
