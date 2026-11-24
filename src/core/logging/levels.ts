import type { LogEntry, LogLevel, LogTag } from "../types";

/** Metadados de cada nível. Fonte única para rótulos, filtros e cópia em texto. */
export const LOG_LEVELS: Record<LogLevel, { label: string; short: string }> = {
  info: { label: "Informações", short: "INFO" },
  success: { label: "Sucessos", short: "OK" },
  warning: { label: "Avisos", short: "AVISO" },
  error: { label: "Erros", short: "ERRO" },
};

export const LOG_LEVEL_ORDER: LogLevel[] = ["info", "success", "warning", "error"];

export const LOG_TAGS: Record<LogTag, string> = {
  indisponivel: "INDISPONÍVEL",
  demo: "DEMONSTRAÇÃO",
};

export function isLogLevel(value: unknown): value is LogLevel {
  // hasOwnProperty (e não `in`) para não aceitar chaves herdadas como "toString".
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(LOG_LEVELS, value);
}

export function formatLogTime(date: Date): string {
  return date.toLocaleTimeString("pt-BR", { hour12: false });
}

/** Representação de uma linha em texto puro (usada ao copiar o console). */
export function formatLogLine(entry: LogEntry): string {
  const parts = [`[${formatLogTime(entry.time)}]`, LOG_LEVELS[entry.level].short.padEnd(5)];
  if (entry.tag) parts.push(`[${LOG_TAGS[entry.tag]}]`);
  if (entry.operation) parts.push(`(${entry.operation})`);
  parts.push(entry.message);
  return parts.join(" ");
}
