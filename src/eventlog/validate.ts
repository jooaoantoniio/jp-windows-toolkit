/**
 * B6 — validação da resposta do backend. Os objetos são reconstruídos só com os campos conhecidos;
 * formato incoerente descarta a leitura inteira (nada é exibido parcialmente).
 */
import type { EventChannel, EventEntry, EventLevel, EventReport, PeriodDays } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const CHANNELS: readonly EventChannel[] = ["System", "Application"];
const LEVELS: readonly EventLevel[] = [1, 2, 3];
const DAYS: readonly PeriodDays[] = [1, 7, 30];
const DAY_MS = 86_400_000;
/** Tolerância de relógio entre a hora do evento e a da leitura. */
const SKEW_MS = 5 * 60_000;

function parseEvent(v: unknown, readAtMs: number, days: PeriodDays): EventEntry | null {
  if (!isObj(v) || !text(v.provider) || !nonNegInt(v.eventId) || !nonNegInt(v.timeMs) || !nonNegInt(v.recordId)) return null;
  const channel = CHANNELS.find((c) => c === v.channel);
  const level = LEVELS.find((l) => l === v.level);
  if (!channel || !level || !(v.message === null || text(v.message))) return null;
  // Coerência: o evento tem de estar dentro do período pedido.
  if (v.timeMs > readAtMs + SKEW_MS || v.timeMs < readAtMs - (days + 1) * DAY_MS) return null;
  return { channel, provider: v.provider, eventId: v.eventId, level, timeMs: v.timeMs, recordId: v.recordId, message: v.message };
}

export function parseEventReport(v: unknown): EventReport | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !Array.isArray(v.events) || !Array.isArray(v.truncated) || !Array.isArray(v.errors)) return null;
  const days = DAYS.find((d) => d === v.days);
  if (!days || typeof v.warnings !== "boolean" || !(v.computer === null || text(v.computer))) return null;
  if (!v.truncated.every(text)) return null;
  const errors: { channel: string; message: string }[] = [];
  for (const e of v.errors) {
    if (!isObj(e) || !text(e.channel) || !text(e.message)) return null;
    errors.push({ channel: e.channel, message: e.message });
  }
  const events: EventEntry[] = [];
  for (const raw of v.events) {
    const e = parseEvent(raw, v.readAtMs, days);
    if (!e) return null;
    // Avisos só existem se foram pedidos; a lista vem do mais recente para o mais antigo.
    if (e.level === 3 && !v.warnings) return null;
    if (events.length > 0 && e.timeMs > events[events.length - 1].timeMs) return null;
    events.push(e);
  }
  return { readAtMs: v.readAtMs, computer: v.computer, days, warnings: v.warnings, events, truncated: [...(v.truncated as string[])], errors };
}
