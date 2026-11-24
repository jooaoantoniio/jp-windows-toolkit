import { useCallback, useEffect, useReducer, useRef } from "react";
import { useLog } from "../logging/LogProvider";
import type { LogLevel } from "../types";
import { initialOperationState, operationReducer, type OperationAction } from "./state";
import {
  OperationCancelledError,
  toOperationError,
  type OperationDefinition,
  type OperationProgress,
  type OperationState,
} from "./types";

export interface OperationHandle<T> {
  state: OperationState<T>;
  /** Existe implementação real (`run`)? */
  available: boolean;
  /** Cancelar é permitido agora (em execução e política diferente de `unsafe`)? */
  canCancel: boolean;
  start: () => void;
  cancel: () => void;
  reset: () => void;
}

/**
 * Executa uma operação com progresso, cancelamento, logs e tratamento de erros.
 * Sem `run` na definição, `start` apenas registra que a operação está indisponível.
 */
export function useOperation<T>(definition: OperationDefinition<T>): OperationHandle<T> {
  const logger = useLog();
  const [state, dispatch] = useReducer(
    operationReducer as (s: OperationState<T>, a: OperationAction<T>) => OperationState<T>,
    undefined,
    () => initialOperationState<T>(),
  );
  const controller = useRef<AbortController | null>(null);
  const statusRef = useRef(state.status);
  statusRef.current = state.status;

  const { id, code, title, run, cancelPolicy } = definition;
  const prefix = `[${code}]`;

  const start = useCallback(() => {
    if (!run) {
      logger.warning(`${prefix} ${title}: sem implementação real autorizada; nada foi executado.`, {
        tag: "indisponivel",
      });
      return;
    }
    if (statusRef.current === "running" || statusRef.current === "cancelling") return;

    const ac = new AbortController();
    controller.current = ac;
    dispatch({ type: "start", at: Date.now() });
    logger.info(`${prefix} ${title}: iniciada.`, { operation: id });

    const ctx = {
      signal: ac.signal,
      progress: (update: Partial<OperationProgress>) => dispatch({ type: "progress", update }),
      log: (level: LogLevel, message: string) =>
        logger.log({ level, message: `${prefix} ${message}`, operation: id }),
    };

    run(ctx)
      .then((result) => {
        if (ac.signal.aborted) {
          dispatch({ type: "cancelled", at: Date.now() });
          logger.warning(`${prefix} ${title}: cancelada.`, { operation: id });
        } else {
          dispatch({ type: "succeed", result, at: Date.now() });
          logger.success(`${prefix} ${title}: concluída.`, { operation: id });
        }
      })
      .catch((err: unknown) => {
        if (err instanceof OperationCancelledError || ac.signal.aborted) {
          dispatch({ type: "cancelled", at: Date.now() });
          logger.warning(`${prefix} ${title}: cancelada.`, { operation: id });
          return;
        }
        const error = toOperationError(err);
        dispatch({ type: "fail", error, at: Date.now() });
        logger.error(`${prefix} ${title}: falhou (${error.code}) – ${error.message}`, { operation: id });
      })
      .finally(() => {
        if (controller.current === ac) controller.current = null;
      });
  }, [run, id, title, prefix, logger]);

  const canCancel = state.status === "running" && cancelPolicy !== "unsafe";

  const cancel = useCallback(() => {
    if (statusRef.current !== "running") return;
    if (cancelPolicy === "unsafe") {
      logger.warning(`${prefix} Cancelamento bloqueado: interromper ${title} não é seguro.`, { operation: id });
      return;
    }
    dispatch({ type: "cancel" });
    logger.warning(`${prefix} Cancelamento solicitado.`, { operation: id });
    controller.current?.abort();
  }, [cancelPolicy, prefix, title, id, logger]);

  const reset = useCallback(() => dispatch({ type: "reset" }), []);

  // Ao sair da tela, operações canceláveis com segurança são interrompidas.
  // As `unsafe` continuam: no futuro, ficarão a cargo do backend.
  useEffect(
    () => () => {
      if (cancelPolicy !== "unsafe") controller.current?.abort();
    },
    [cancelPolicy],
  );

  return { state, available: Boolean(run), canCancel, start, cancel, reset };
}
