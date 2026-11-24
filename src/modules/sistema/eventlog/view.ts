/**
 * B6 — regras puras da tela: agrupamento, filtros, resumo de alertas, texto para copiar/salvar e o fluxo
 * de leitura (com registro no console). Separado da tela para ser testado.
 */
import type { BadgeKind } from "../../../core/components/feature/Badge";
import type { LogOptions } from "../../../core/logging/LogProvider";
import type { EventsResult } from "./api";
import { ALERT_TOPICS, lookupKnown, TOPIC_LABEL, type KnownEvent, type Topic } from "./known";
import type { EventChannel, EventEntry, EventLevel, EventReport, PeriodDays } from "./types";

export const LEVEL_META: Record<EventLevel, { label: string; kind: BadgeKind }> = {
  1: { label: "Crítico", kind: "error" },
  2: { label: "Erro", kind: "warn" },
  3: { label: "Aviso", kind: "neutral" },
};

export const CHANNEL_LABEL: Record<EventChannel, string> = { System: "Sistema", Application: "Aplicativo" };
export const PERIODS: { id: PeriodDays; label: string }[] = [
  { id: 1, label: "Últimas 24 h" },
  { id: 7, label: "7 dias" },
  { id: 30, label: "30 dias" },
];

export interface EventGroup {
  key: string;
  provider: string;
  eventId: number;
  channel: EventChannel;
  /** Nível mais grave entre as ocorrências (1 = Crítico). */
  level: EventLevel;
  count: number;
  firstMs: number;
  lastMs: number;
  known: KnownEvent | null;
  /** Mensagem da ocorrência mais recente que tem descrição. */
  sample: string | null;
  /** Ocorrências, da mais recente para a mais antiga. */
  events: EventEntry[];
}

export interface FilterOptions {
  levels: ReadonlySet<EventLevel>;
  channel: EventChannel | "todos";
  query: string;
  /** Esconde eventos conhecidos como inofensivos (ex.: DCOM 10016). */
  hideNoise: boolean;
}

export function filterEvents(events: EventEntry[], { levels, channel, query, hideNoise }: FilterOptions): EventEntry[] {
  const q = query.trim().toLowerCase();
  return events.filter((e) => {
    if (!levels.has(e.level)) return false;
    if (channel !== "todos" && e.channel !== channel) return false;
    if (hideNoise && lookupKnown(e.provider, e.eventId)?.topic === "ruido") return false;
    if (!q) return true;
    const known = lookupKnown(e.provider, e.eventId);
    return [e.provider, String(e.eventId), e.message, known?.title].some((v) => v?.toLowerCase().includes(q));
  });
}

/** Agrupa por provedor + ID: mais graves primeiro, depois os mais frequentes e, por fim, os mais recentes. */
export function groupEvents(events: EventEntry[]): EventGroup[] {
  const map = new Map<string, EventGroup>();
  for (const e of events) {
    const key = `${e.channel}|${e.provider.toLowerCase()}|${e.eventId}`;
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        provider: e.provider,
        eventId: e.eventId,
        channel: e.channel,
        level: e.level,
        count: 0,
        firstMs: e.timeMs,
        lastMs: e.timeMs,
        known: lookupKnown(e.provider, e.eventId),
        sample: null,
        events: [],
      };
      map.set(key, g);
    }
    g.count++;
    g.level = Math.min(g.level, e.level) as EventLevel;
    g.firstMs = Math.min(g.firstMs, e.timeMs);
    g.lastMs = Math.max(g.lastMs, e.timeMs);
    g.events.push(e);
  }
  const groups = [...map.values()];
  for (const g of groups) {
    g.events.sort((a, b) => b.timeMs - a.timeMs || b.recordId - a.recordId);
    g.sample = g.events.find((e) => e.message !== null)?.message ?? null;
  }
  return groups.sort((a, b) => a.level - b.level || b.count - a.count || b.lastMs - a.lastMs || a.provider.localeCompare(b.provider));
}

export interface Summary {
  total: number;
  byLevel: Record<EventLevel, number>;
  /** Ocorrências por assunto conhecido (só os que têm ocorrências). */
  topics: Partial<Record<Topic, number>>;
  /** Assuntos de destaque presentes, na ordem de importância. */
  alerts: { topic: Topic; label: string; count: number }[];
}

export function summarize(events: EventEntry[]): Summary {
  const byLevel: Record<EventLevel, number> = { 1: 0, 2: 0, 3: 0 };
  const topics: Partial<Record<Topic, number>> = {};
  for (const e of events) {
    byLevel[e.level]++;
    const k = lookupKnown(e.provider, e.eventId);
    if (k) topics[k.topic] = (topics[k.topic] ?? 0) + 1;
  }
  const alerts = ALERT_TOPICS.filter((t) => (topics[t] ?? 0) > 0).map((t) => ({ topic: t, label: TOPIC_LABEL[t], count: topics[t] ?? 0 }));
  return { total: events.length, byLevel, topics, alerts };
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium" });
}

export type EventReadState =
  | { status: "never" }
  | { status: "ok"; report: EventReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

type Log = (message: string, options?: LogOptions) => void;
export interface EventLogger {
  info: Log;
  success: Log;
  warning: Log;
  error: Log;
}

/** Fluxo de "Ler eventos": consulta e registra início, resumo e problemas. */
export async function loadEvents(
  query: (days: PeriodDays, warnings: boolean) => Promise<EventsResult>,
  days: PeriodDays,
  warnings: boolean,
  log: EventLogger,
  prefix: string,
): Promise<EventReadState> {
  const op = { operation: "eventos" };
  log.info(`${prefix} Leitura do Log de Eventos iniciada (somente leitura): últimos ${days} dia(s), logs Sistema e Aplicativo.`, op);
  const r = await query(days, warnings);
  if (r.status === "unavailable") {
    log.warning(`${prefix} Ler eventos: ${r.message}`, { ...op, tag: "indisponivel" });
    return { status: "unavailable", message: r.message };
  }
  if (r.status === "error") {
    log.error(`${prefix} Falha ao ler o Log de Eventos: ${r.message}`, op);
    return { status: "error", message: r.message };
  }
  const s = summarize(r.report.events);
  log.success(`${prefix} Leitura concluída: ${s.byLevel[1]} crítico(s), ${s.byLevel[2]} erro(s)${warnings ? ` e ${s.byLevel[3]} aviso(s)` : ""}.`, op);
  for (const a of s.alerts) log.warning(`${prefix} Atenção: ${a.label} (${a.count} ocorrência(s)).`, op);
  for (const c of r.report.truncated) log.warning(`${prefix} O log ${c} tem mais eventos do que o limite: foram lidos apenas os mais recentes.`, op);
  for (const e of r.report.errors) log.warning(`${prefix} ${e.message}`, op);
  return { status: "ok", report: r.report };
}

export function emptyHint(query: string, total: number): { title: string; body: string } {
  if (total === 0) return { title: "Nenhum evento crítico ou de erro no período", body: "O Windows não registrou eventos graves nos logs Sistema e Aplicativo neste período." };
  return { title: "Nenhum evento encontrado", body: query.trim() ? `Nenhum resultado para "${query.trim()}" com os filtros atuais.` : "Ajuste os filtros de nível ou de log." };
}

const MAX_REPORT_GROUPS = 40;

/** Texto para copiar/salvar (mensagens já vêm sem nome de usuário). */
export function buildEventsReport(report: EventReport, events: EventEntry[]): string {
  const s = summarize(events);
  const groups = groupEvents(events);
  const lines = [
    "JP Windows Toolkit — Eventos críticos do Windows",
    `${report.computer ? `Computador: ${report.computer} | ` : ""}Lido em: ${formatTime(report.readAtMs)} | Período: últimos ${report.days} dia(s)`,
    `Logs: Sistema e Aplicativo | Críticos: ${s.byLevel[1]} | Erros: ${s.byLevel[2]}${report.warnings ? ` | Avisos: ${s.byLevel[3]}` : ""}`,
    "=".repeat(54),
  ];
  if (s.alerts.length) {
    lines.push("", "Sinais de atenção:", ...s.alerts.map((a) => `- ${a.label}: ${a.count} ocorrência(s)`));
  }
  lines.push("", `Eventos agrupados (${Math.min(groups.length, MAX_REPORT_GROUPS)} de ${groups.length}):`);
  for (const g of groups.slice(0, MAX_REPORT_GROUPS)) {
    lines.push(
      "",
      `[${LEVEL_META[g.level].label}] ${g.provider} #${g.eventId} (${CHANNEL_LABEL[g.channel]}) — ${g.count}x, última: ${formatTime(g.lastMs)}`,
    );
    if (g.known) lines.push(`  ${g.known.title}. ${g.known.hint}`);
    if (g.sample) lines.push(`  Mensagem: ${g.sample}`);
  }
  if (groups.length === 0) lines.push("", "Nenhum evento no período.");
  if (report.truncated.length) lines.push("", `Atenção: o log ${report.truncated.join(", ")} tem mais eventos do que o limite; foram lidos só os mais recentes.`);
  for (const e of report.errors) lines.push("", `Aviso: ${e.message}`);
  lines.push("", "Somente os logs Sistema e Aplicativo foram lidos. Nomes de usuário em caminhos foram omitidos.");
  return lines.join("\n");
}

export function eventsFileName(report: EventReport): string {
  const pc = (report.computer ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "PC";
  const d = new Date(report.readAtMs);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `Eventos_${pc}_${date}.txt`;
}
