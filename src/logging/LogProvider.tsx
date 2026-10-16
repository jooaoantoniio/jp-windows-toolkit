import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LogEntry, LogInput, LogLevel, LogSource, LogTag } from "../types";
import { subscribeBackendLogs } from "./backendBridge";

export type LogOptions = { source?: LogSource; tag?: LogTag; operation?: string };
type LevelLogger = (message: string, options?: LogOptions) => void;

/** Funções para registrar eventos. São estáveis: não mudam entre renderizações. */
export interface LogActions {
  /** Forma genérica: registra um evento a partir de um `LogInput`. */
  log: (input: LogInput) => void;
  info: LevelLogger;
  success: LevelLogger;
  warning: LevelLogger;
  error: LevelLogger;
  /** Limpa SOMENTE a lista exibida na interface. */
  clear: () => void;
}

const LogActionsContext = createContext<LogActions | null>(null);
const LogEntriesContext = createContext<LogEntry[] | null>(null);

interface LogProviderProps {
  children: ReactNode;
  /** Quantidade máxima de linhas mantidas em memória. */
  maxEntries?: number;
}

export function LogProvider({ children, maxEntries = 500 }: LogProviderProps) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const nextId = useRef(0);

  const log = useCallback(
    ({ level, message, source = "ui", tag, operation, time = new Date() }: LogInput) => {
      const entry: LogEntry = { id: ++nextId.current, time, level, source, message, tag, operation };
      setEntries((prev) => {
        const next = [...prev, entry];
        return next.length > maxEntries ? next.slice(-maxEntries) : next;
      });
    },
    [maxEntries],
  );

  const actions = useMemo<LogActions>(() => {
    const byLevel =
      (level: LogLevel): LevelLogger =>
      (message, options) =>
        log({ level, message, ...options });

    return {
      log,
      info: byLevel("info"),
      success: byLevel("success"),
      warning: byLevel("warning"),
      error: byLevel("error"),
      clear: () => {
        setEntries([]);
        log({
          level: "info",
          message: "Console limpo. Apenas a lista exibida foi apagada; nenhum arquivo ou registro do Windows foi alterado.",
        });
      },
    };
  }, [log]);

  // Eventos do backend (só tem efeito dentro do Tauri).
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    subscribeBackendLogs(
      (payload) =>
        log({
          level: payload.level,
          message: payload.message,
          operation: payload.operation,
          source: "backend",
          time: payload.timestamp ? new Date(payload.timestamp) : undefined,
        }),
      () => log({ level: "error", source: "backend", message: "Evento de log do backend em formato inválido foi ignorado." }),
    )
      .then((fn) => {
        if (cancelled) fn();
        else unsubscribe = fn;
      })
      .catch((err) => log({ level: "error", message: `Não foi possível escutar os logs do backend: ${String(err)}` }));

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [log]);

  return (
    <LogActionsContext.Provider value={actions}>
      <LogEntriesContext.Provider value={entries}>{children}</LogEntriesContext.Provider>
    </LogActionsContext.Provider>
  );
}

/** Registrar eventos a partir de qualquer componente. */
export function useLog(): LogActions {
  const ctx = useContext(LogActionsContext);
  if (!ctx) throw new Error("useLog deve ser usado dentro de <LogProvider>.");
  return ctx;
}

/** Ler a lista de eventos (usado pelo console). */
export function useLogEntries(): LogEntry[] {
  const ctx = useContext(LogEntriesContext);
  if (!ctx) throw new Error("useLogEntries deve ser usado dentro de <LogProvider>.");
  return ctx;
}
