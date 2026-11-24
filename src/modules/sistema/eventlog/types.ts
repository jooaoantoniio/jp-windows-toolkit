/** B6 — formatos recebidos do backend (ver `src-tauri/src/eventlog/mod.rs`). */

export type EventChannel = "System" | "Application";
/** 1 = Crítico, 2 = Erro, 3 = Aviso. */
export type EventLevel = 1 | 2 | 3;
export type PeriodDays = 1 | 7 | 30;

export interface EventEntry {
  channel: EventChannel;
  provider: string;
  eventId: number;
  level: EventLevel;
  /** Milissegundos desde 1970 (UTC). */
  timeMs: number;
  recordId: number;
  /** Descrição do evento (sem nome de usuário); `null` se o provedor não tem descrição instalada. */
  message: string | null;
}

export interface ChannelError {
  channel: string;
  message: string;
}

export interface EventReport {
  readAtMs: number;
  computer: string | null;
  days: PeriodDays;
  warnings: boolean;
  /** Do mais recente para o mais antigo. */
  events: EventEntry[];
  /** Logs com mais eventos do que o limite lido. */
  truncated: string[];
  /** Logs que não puderam ser lidos. */
  errors: ChannelError[];
}
