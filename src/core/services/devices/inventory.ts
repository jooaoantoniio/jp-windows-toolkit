/**
 * B2 — regras puras da tela: rótulos de situação, resumo, filtros/ordenação e o fluxo do botão
 * "Atualizar lista" (com registro no console). Separado da tela para ser testado.
 */
import type { BadgeKind } from "../../components/feature/Badge";
import type { LogOptions } from "../../logging/LogProvider";
import type { DeviceResult } from "./api";
import type { DeviceInfo, DeviceReport, DeviceStatus } from "./types";

export const STATUS_META: Record<DeviceStatus, { label: string; kind: BadgeKind; detail: string }> = {
  problem: { label: "Com problema", kind: "error", detail: "O Windows informa um código de problema (ex.: driver ausente, falha ao iniciar)." },
  disabled: { label: "Desativado", kind: "warn", detail: "Desativado pelo usuário (código 22) ou pelo firmware (código 29)." },
  unknown: { label: "Não identificado", kind: "pending", detail: "O Windows não informou o estado deste dispositivo." },
  ok: { label: "Funcionando", kind: "ok", detail: "Presente e sem código de problema, como no Gerenciador de Dispositivos." },
  disconnected: { label: "Desconectado", kind: "neutral", detail: "Já foi instalado, mas não está conectado agora (dispositivo oculto)." },
};

/** Ordem de exibição: o que exige atenção primeiro. */
const ORDER: DeviceStatus[] = ["problem", "disabled", "unknown", "ok", "disconnected"];

export type StatusFilter = "todos" | "atencao" | DeviceStatus;

export interface Summary {
  total: number;
  present: number;
  byStatus: Record<DeviceStatus, number>;
  /** Com problema + desativados + não identificados (presentes). */
  attention: number;
}

export function summarize(devices: DeviceInfo[]): Summary {
  const byStatus = { ok: 0, problem: 0, disabled: 0, disconnected: 0, unknown: 0 } as Record<DeviceStatus, number>;
  for (const d of devices) byStatus[d.status]++;
  return {
    total: devices.length,
    present: devices.filter((d) => d.present).length,
    byStatus,
    attention: byStatus.problem + byStatus.disabled + byStatus.unknown,
  };
}

export const needsAttention = (d: DeviceInfo) => d.status === "problem" || d.status === "disabled" || d.status === "unknown";

export interface FilterOptions {
  query: string;
  status: StatusFilter;
  /** Mostrar dispositivos ocultos e desconectados (como "Mostrar dispositivos ocultos"). */
  showHidden: boolean;
}

/**
 * Aplica busca e filtros. Dispositivos que exigem atenção nunca são escondidos pela opção de ocultos.
 * A busca considera nome, classe, fabricante, fornecedor do driver, versão, INF e ID da instância.
 */
export function filterDevices(devices: DeviceInfo[], { query, status, showHidden }: FilterOptions): DeviceInfo[] {
  const q = query.trim().toLowerCase();
  return devices
    // Escolher "Desconectados" mostra os desconectados mesmo com a opção de ocultos desligada.
    .filter((d) => showHidden || needsAttention(d) || (status === "disconnected" ? !d.hidden : d.present && !d.hidden && d.status !== "disconnected"))
    .filter((d) => (status === "todos" ? true : status === "atencao" ? needsAttention(d) : d.status === status))
    .filter(
      (d) =>
        !q ||
        [d.name, d.className, d.manufacturer, d.driverProvider, d.driverVersion, d.driverInf, d.instanceId].some((v) =>
          v?.toLowerCase().includes(q),
        ),
    )
    .sort(
      (a, b) =>
        ORDER.indexOf(a.status) - ORDER.indexOf(b.status) ||
        (a.className ?? "~").localeCompare(b.className ?? "~", "pt-BR") ||
        a.name.localeCompare(b.name, "pt-BR"),
    );
}

export type DeviceReadState =
  | { status: "never" }
  | { status: "ok"; report: DeviceReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

type Log = (message: string, options?: LogOptions) => void;
export interface DeviceLogger {
  info: Log;
  success: Log;
  warning: Log;
  error: Log;
}

/** Fluxo de "Atualizar lista": consulta e registra início, resumo, cada dispositivo com problema e erros. */
export async function loadDevices(query: () => Promise<DeviceResult>, log: DeviceLogger, prefix: string): Promise<DeviceReadState> {
  const op = { operation: "drivers" };
  log.info(`${prefix} Leitura de dispositivos e drivers iniciada (somente leitura, sem alterar drivers).`, op);
  const r = await query();
  if (r.status === "unavailable") {
    log.warning(`${prefix} Atualizar lista: ${r.message}`, { ...op, tag: "indisponivel" });
    return { status: "unavailable", message: r.message };
  }
  if (r.status === "error") {
    log.error(`${prefix} Falha ao ler os dispositivos: ${r.message}`, op);
    return { status: "error", message: r.message };
  }

  const s = summarize(r.report.devices);
  log.success(
    `${prefix} Leitura concluída: ${s.present} dispositivo(s) presente(s); ${s.byStatus.problem} com problema, ` +
      `${s.byStatus.disabled} desativado(s), ${s.byStatus.disconnected} desconectado(s).`,
    op,
  );
  for (const d of r.report.devices.filter(needsAttention)) {
    const why = d.problemText ?? STATUS_META[d.status].detail;
    const line = `${prefix} ${STATUS_META[d.status].label}: ${d.name} (${d.className ?? "classe não informada"}). ${why}`;
    if (d.status === "problem") log.error(line, op);
    else log.warning(line, op);
  }
  if (r.report.skipped > 0) {
    log.warning(`${prefix} ${r.report.skipped} dispositivo(s) listado(s) pelo Windows não puderam ser lidos e foram ignorados.`, op);
  }
  return { status: "ok", report: r.report };
}

/** Texto da tabela vazia, conforme o que está filtrando. */
export function emptyHint(status: StatusFilter, query: string, showHidden: boolean): { title: string; body: string } {
  if (query.trim()) return { title: "Nenhum dispositivo encontrado", body: `Nenhum resultado para "${query.trim()}" nesta situação.` };
  if (status === "atencao" || status === "problem" || status === "disabled" || status === "unknown") {
    return { title: "Nenhum dispositivo nesta situação", body: "Segundo o Windows, nenhum dispositivo está nesta situação agora." };
  }
  return showHidden
    ? { title: "Nenhum dispositivo nesta situação", body: "O Windows não informou dispositivos nesta situação." }
    : { title: "Nenhum dispositivo visível", body: 'Marque "Mostrar ocultos e desconectados" para ver os demais.' };
}
